// Whisper model file downloader (v0.16.2).
//
// Why this exists as its own module: the v0.16.1 downloader lived inside
// main.js, untestable, and classified almost every abort-shaped failure
// as "model download cancelled" — including failures the user never
// cancelled. On a GTX 1650 (no shader-f16) the GPU fp32+q4 variant is
// the only variant that needs a fresh ~590 MB download while the CPU q8
// files are already cached, so GPU captions failed every time with a
// misleading "cancelled" while CPU worked.
//
// Rules here:
// - "cancelled" is reported ONLY when the caller's signal aborted
//   (the user pressed Cancel). Network aborts, stalls, timeouts, HTTP
//   errors and blocked redirects each name the file and the real reason.
// - Redirects are followed manually and every hop must stay on an
//   allowlisted Hugging Face host (model-store). A redirect response
//   Chromium hides from us (opaque redirect, status 0) is detected and
//   retried over the https transport instead of failing as "HTTP 0".
// - Resume is exact: Range requests, 416 (partial already complete or
//   oversize) handled, Content-Range start verified before appending.
// - A body that stops delivering bytes is a named stall, not a hang and
//   not a cancel; the partial file is kept and the next attempt resumes.
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const modelStore = require('./model-store');

const USER_AGENT = 'Glide/0.16.2';
const DEFAULT_STALL_MS = 60000;
const DEFAULT_HEADER_TIMEOUT_MS = 600000;

function dlError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}
function hostOf(url) {
  try { return new URL(String(url)).hostname; } catch (_) { return 'unknown host'; }
}
function relOf(url, opts) {
  if (opts && opts.rel) return opts.rel;
  const m = /\/resolve\/main\/(.+)$/.exec(String(url || ''));
  return m ? m[1] : path.basename(String(url || 'model file'));
}

// ---- transports: each returns {status,total,contentRange,body,host}
// body is a web ReadableStream (fetch) or a Node stream (https).
function makeFetchTransport(fetchImpl) {
  return async function fetchTransport(initialUrl, headers, ctx) {
    let url = initialUrl;
    for (let hop = 0; hop <= 5; hop++) {
      let fetched;
      try {
        fetched = await fetchImpl(url, {
          headers: { 'User-Agent': USER_AGENT, ...(headers || {}) },
          signal: ctx.signal, redirect: 'manual',
        });
      } catch (e) {
        if (ctx.userAborted()) throw dlError('user-cancelled', 'cancelled by user');
        if (ctx.timedOut()) throw dlError('timeout', `timed out waiting for ${hostOf(url)}`);
        throw dlError('network', `${hostOf(url)}: ${(e && e.message) || e}`);
      }
      // Chromium may hand back an opaque redirect (status 0, no headers)
      // for redirect:'manual'. That is not an HTTP failure and not a
      // cancel — the https transport can see the real redirect chain.
      if (fetched.status === 0 || fetched.type === 'opaqueredirect') {
        try { if (fetched.body) await fetched.body.cancel(); } catch (_) {}
        throw dlError('opaque-redirect',
          `${hostOf(url)} redirect was hidden by the fetch layer (opaque redirect)`);
      }
      if (fetched.status >= 300 && fetched.status < 400) {
        const location = fetched.headers.get('location');
        try { if (fetched.body) await fetched.body.cancel(); } catch (_) {}
        if (!location || hop === 5) {
          throw dlError('http', `HTTP ${fetched.status} from ${hostOf(url)} with no usable redirect`);
        }
        const next = new URL(location, url).toString();
        if (!modelStore.isAllowedModelRedirectUrl(next)) {
          throw dlError('blocked-redirect',
            `blocked redirect to ${hostOf(next)} (not an allowlisted Hugging Face host)`);
        }
        url = next;
        continue;
      }
      return {
        status: fetched.status,
        total: parseInt(fetched.headers.get('content-length') || '0', 10) || 0,
        contentRange: fetched.headers.get('content-range'),
        body: fetched.body, host: hostOf(url),
      };
    }
    throw dlError('http', 'too many redirects');
  };
}

function makeHttpsTransport(httpsGet) {
  const get = httpsGet || https.get;
  return function httpsTransport(initialUrl, headers, ctx) {
    return new Promise((resolve, reject) => {
      const attempt = (url, redirects) => {
        if (!modelStore.isAllowedModelRedirectUrl(url)) {
          reject(dlError('blocked-redirect',
            `blocked redirect to ${hostOf(url)} (not an allowlisted Hugging Face host)`));
          return;
        }
        let req;
        try {
          req = get(url, { headers: { 'User-Agent': USER_AGENT, ...(headers || {}) } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              res.resume();
              if (redirects >= 5) {
                reject(dlError('http', `HTTP ${res.statusCode} from ${hostOf(url)} (too many redirects)`));
                return;
              }
              let next;
              try { next = new URL(res.headers.location, url).toString(); }
              catch (_) { reject(dlError('http', `bad redirect from ${hostOf(url)}`)); return; }
              attempt(next, redirects + 1);
              return;
            }
            resolve({
              status: res.statusCode,
              total: parseInt(res.headers['content-length'] || '0', 10) || 0,
              contentRange: res.headers['content-range'] || null,
              body: res, host: hostOf(url),
            });
          });
        } catch (e) {
          reject(dlError('network', `${hostOf(url)}: ${e.message}`));
          return;
        }
        const onAbort = () => req.destroy(dlError('user-cancelled', 'cancelled by user'));
        if (ctx.signal) {
          if (ctx.signal.aborted) { req.destroy(dlError('user-cancelled', 'cancelled by user')); return; }
          ctx.signal.addEventListener('abort', onAbort, { once: true });
          req.on('close', () => ctx.signal.removeEventListener('abort', onAbort));
        }
        req.on('error', (e) => {
          if (e && e.code === 'user-cancelled') reject(e);
          else if (ctx.userAborted()) reject(dlError('user-cancelled', 'cancelled by user'));
          else reject(dlError('network', `${hostOf(url)}: ${(e && e.message) || e}`));
        });
        req.setTimeout(ctx.headerTimeoutMs, () =>
          req.destroy(dlError('timeout', `timed out waiting for ${hostOf(url)}`)));
      };
      attempt(initialUrl, 0);
    });
  };
}

// Stream body -> .part file with stall watchdog + user-cancel race.
// Returns bytes loaded including the resumed prefix.
async function streamToPart(res, tmp, startAt, ctx) {
  const out = fs.createWriteStream(tmp, { flags: startAt > 0 ? 'a' : 'w' });
  // A WriteStream with no 'error' listener crashes the whole main
  // process when destroyed with a write in flight (real bug found by
  // the v0.16.2 fresh-download test: cancel mid-encoder ->
  // ERR_STREAM_DESTROYED unhandled). Capture instead of crashing.
  let outError = null;
  out.on('error', (e) => { outError = outError || e; });
  let loaded = startAt;
  const body = res.body;
  const reader = body && typeof body.getReader === 'function' ? body.getReader() : null;
  const iterator = !reader && body && body[Symbol.asyncIterator]
    ? body[Symbol.asyncIterator]() : null;
  if (!reader && !iterator) {
    out.destroy();
    throw dlError('network', `${res.host}: response had no readable body`);
  }
  const destroyBody = () => {
    try { if (reader) reader.cancel(); } catch (_) {}
    try { if (body && body.destroy) body.destroy(); } catch (_) {}
  };
  try {
    for (;;) {
      if (ctx.userAborted()) throw dlError('user-cancelled', 'cancelled by user');
      let timer = null;
      let onAbort = null;
      let stallError = null;
      const next = reader ? reader.read() : iterator.next();
      const guarded = Promise.race([
        next,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            // Record before destroying: cancelling the reader resolves
            // the pending read as {done:true}, which would otherwise
            // win the race and misreport the stall as "incomplete".
            stallError = dlError('stalled',
              `no bytes from ${res.host} for ${Math.round(ctx.stallMs / 1000)}s (connection stalled)`);
            destroyBody();
            reject(stallError);
          }, ctx.stallMs);
          if (ctx.signal) {
            onAbort = () => { destroyBody(); reject(dlError('user-cancelled', 'cancelled by user')); };
            if (ctx.signal.aborted) onAbort();
            else ctx.signal.addEventListener('abort', onAbort, { once: true });
          }
        }),
      ]);
      let step;
      try { step = await guarded; }
      finally {
        if (timer) clearTimeout(timer);
        if (ctx.signal && onAbort) ctx.signal.removeEventListener('abort', onAbort);
      }
      if (stallError) throw stallError;
      if (ctx.userAborted()) throw dlError('user-cancelled', 'cancelled by user');
      if (step.done) break;
      const chunk = Buffer.from(step.value);
      loaded += chunk.length;
      if (ctx.maxBytes && loaded > ctx.maxBytes) {
        destroyBody();
        throw dlError('size-cap',
          `exceeds its size cap (${ctx.maxBytes} bytes) — download discarded`);
      }
      // Await the write callback: partial size on disk then always
      // matches progress, and no write is in flight when we destroy.
      await new Promise((resolve, reject) => {
        out.write(chunk, (e) => (e || outError ? reject(e || outError) : resolve()));
      });
      if (ctx.onProgress) ctx.onProgress(loaded, ctx.total || 0);
    }
    await new Promise((resolve, reject) => {
      out.end((e) => (e || outError ? reject(e || outError) : resolve()));
    });
    return loaded;
  } catch (e) {
    out.destroy();
    await new Promise((r) => { if (out.closed) r(); else out.once('close', r); });
    if (e && e.code === 'size-cap') {
      // Oversize is not resumable progress; drop it so a retry does not
      // loop on the same bogus partial.
      try { fs.unlinkSync(tmp); } catch (_) {}
    }
    // Otherwise keep .part: cancel/stall/network failure resumes instead
    // of restarting a several-hundred-MB download from zero.
    if (ctx.userAborted() && (!e || e.code !== 'user-cancelled')) {
      throw dlError('user-cancelled', 'cancelled by user');
    }
    throw e;
  }
}

function parseContentRange(value) {
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/.exec(String(value || '').trim());
  if (m) return { start: Number(m[1]), end: Number(m[2]),
    total: m[3] === '*' ? 0 : Number(m[3]) };
  const m416 = /^bytes\s+\*\/(\d+)$/.exec(String(value || '').trim());
  if (m416) return { start: null, end: null, total: Number(m416[1]) };
  return null;
}

// deps: { fetchImpl } — Electron main passes net.fetch (system proxy +
// certs); tests pass Node fetch / fakes. https transport is the fallback.
function createDownloader(deps) {
  const options = deps || {};
  const transports = [];
  if (options.fetchImpl) transports.push({ name: 'net.fetch', run: makeFetchTransport(options.fetchImpl) });
  transports.push({ name: 'https', run: makeHttpsTransport(options.httpsGet) });

  async function downloadFile(initialUrl, dest, opts) {
    const o = opts || {};
    const rel = relOf(initialUrl, o);
    if (!modelStore.isAllowedModelDownloadUrl(initialUrl)) {
      throw dlError('blocked-url', `${rel}: blocked model download URL`);
    }
    const maxBytes = Number.isFinite(o.maxBytes) && o.maxBytes > 0 ? o.maxBytes : null;
    const stallMs = o.stallMs || DEFAULT_STALL_MS;
    const headerTimeoutMs = o.headerTimeoutMs || DEFAULT_HEADER_TIMEOUT_MS;
    const failures = [];

    for (const transport of transports) {
      // One restart per transport for resume-state surprises (416 with an
      // oversize partial, Content-Range start mismatch).
      for (let restart = 0; restart <= 1; restart++) {
        if (o.signal && o.signal.aborted) {
          throw dlError('user-cancelled',
            `${rel}: model download cancelled — partial file kept, Generate resumes it`);
        }
        const tmp = dest + '.part';
        let resumeFrom = 0;
        try { resumeFrom = fs.statSync(tmp).size; } catch (_) {}
        if (maxBytes && resumeFrom > maxBytes) {
          try { fs.unlinkSync(tmp); } catch (_) {}
          resumeFrom = 0;
        }
        if (o.onProgress) o.onProgress(resumeFrom, 0);
        const headers = resumeFrom > 0 ? { Range: `bytes=${resumeFrom}-` } : {};

        // Internal timeout controller for the fetch transport only; the
        // user signal is forwarded so user-cancel stays distinguishable
        // from our own header timeout.
        const ctrl = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, headerTimeoutMs);
        const forwardAbort = () => ctrl.abort();
        if (o.signal) {
          if (o.signal.aborted) ctrl.abort();
          else o.signal.addEventListener('abort', forwardAbort, { once: true });
        }
        const ctx = {
          signal: transport.name === 'net.fetch' ? ctrl.signal : o.signal,
          userAborted: () => !!(o.signal && o.signal.aborted),
          timedOut: () => timedOut,
          stallMs, headerTimeoutMs, maxBytes, total: 0,
          onProgress: o.onProgress,
        };
        try {
          const res = await transport.run(initialUrl, headers, ctx);
          const range = parseContentRange(res.contentRange);

          if (res.status === 416 && resumeFrom > 0) {
            try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (_) {}
            try { if (res.body && res.body.destroy) res.body.destroy(); } catch (_) {}
            const total = range && range.total;
            if (total && resumeFrom === total) {
              // Partial was already the whole file (app closed between
              // download finish and rename): promote it, no re-download.
              fs.mkdirSync(path.dirname(dest), { recursive: true });
              fs.renameSync(tmp, dest);
              if (o.onProgress) o.onProgress(total, total);
              return { bytes: total, total, resumedFrom: resumeFrom };
            }
            // Partial is longer than the real file: it cannot be trusted.
            try { fs.unlinkSync(tmp); } catch (_) {}
            if (restart === 0) continue;
            throw dlError('http', `HTTP 416 from ${res.host} for a ${resumeFrom}-byte partial`);
          }
          if (res.status !== 200 && res.status !== 206) {
            try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (_) {}
            try { if (res.body && res.body.destroy) res.body.destroy(); } catch (_) {}
            throw dlError('http', `HTTP ${res.status} from ${res.host}`);
          }
          const resumed = resumeFrom > 0 && res.status === 206;
          if (resumed && range && range.start !== null && range.start !== resumeFrom) {
            try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (_) {}
            try { if (res.body && res.body.destroy) res.body.destroy(); } catch (_) {}
            try { fs.unlinkSync(tmp); } catch (_) {}
            if (restart === 0) continue;
            throw dlError('network',
              `${res.host}: resume offset mismatch (asked ${resumeFrom}, got ${range.start})`);
          }
          const startAt = resumed ? resumeFrom : 0;
          let total = 0;
          if (range && range.total) total = range.total;
          else if (res.total) total = startAt + res.total;
          ctx.total = total;
          if (maxBytes && total > maxBytes) {
            try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (_) {}
            try { if (res.body && res.body.destroy) res.body.destroy(); } catch (_) {}
            throw dlError('size-cap',
              `exceeds its size cap (${total} > ${maxBytes} bytes) — download discarded`);
          }
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          const loaded = await streamToPart(res, tmp, startAt, ctx);
          if (total && loaded !== total) {
            throw dlError('incomplete',
              `incomplete download (${loaded}/${total} bytes; partial kept for resume)`);
          }
          fs.renameSync(tmp, dest);
          return { bytes: loaded, total: total || loaded, resumedFrom: startAt };
        } catch (e) {
          if (e && e.code === 'user-cancelled') {
            throw dlError('user-cancelled',
              `${rel}: model download cancelled — partial file kept, Generate resumes it`);
          }
          if (e && (e.code === 'blocked-redirect' || e.code === 'blocked-url' ||
              e.code === 'size-cap')) {
            e.message = `${rel}: ${e.message}`;
            throw e;
          }
          failures.push(`${transport.name}: ${(e && e.message) || e}`);
          break; // next transport (it resumes from the .part we kept)
        } finally {
          clearTimeout(timer);
          if (o.signal) o.signal.removeEventListener('abort', forwardAbort);
        }
      }
      // Brief pause before the fallback transport, unless user cancelled.
      if (transport !== transports[transports.length - 1]) {
        if (o.signal && o.signal.aborted) {
          throw dlError('user-cancelled',
            `${rel}: model download cancelled — partial file kept, Generate resumes it`);
        }
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    throw dlError('download-failed',
      `${rel}: download failed (${failures.join('; ')}) — partial file kept, Generate resumes it`);
  }

  return { downloadFile };
}

module.exports = { createDownloader, dlError, parseContentRange };
