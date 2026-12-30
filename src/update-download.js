// Glide installer download for auto-update (v0.17.3).
//
// Why this exists: v0.17.1's updater died on Piyush's PC with
// "could not download Glide-Setup-0.17.2.exe (Redirect was cancelled)".
// Electron net.fetch with redirect:'manual' does NOT hand back an
// opaque-redirect response the way Chromium fetch does — it rejects
// with that exact error when GitHub 302s github.com ->
// release-assets.githubusercontent.com. The old code only fell back
// to the https transport on status 0 / opaqueredirect, so the throw
// killed the update. Here that rejection (and opaque redirects) fall
// back to https, where every hop is visible and allowlist-checked
// (update.js isValidAssetRedirectUrl: github.com asset path,
// release-assets.githubusercontent.com, objects.githubusercontent.com).
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const updateCore = require('./update');

function plainText(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 200);
}
function isRedirectHiddenError(e) {
  return /redirect was cancelled|opaqueredirect|redirect.*cancel/i
    .test(String((e && e.message) || e || ''));
}

// https transport: follow GitHub's redirect manually, validating
// every hop. Returns { status, declared, body } (Node stream).
function httpsInstallerStream(initialUrl, opts) {
  const get = (opts && opts.httpsGet) || https.get;
  const userAgent = (opts && opts.userAgent) || 'Glide';
  return new Promise((resolve, reject) => {
    const attempt = (url, hops) => {
      if (!updateCore.isValidAssetRedirectUrl(url)) {
        reject(updateCore.updateError('download',
          'blocked installer download redirect to a non-GitHub host.'));
        return;
      }
      let req;
      try {
        req = get(url, { headers: { 'User-Agent': userAgent } }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            if (hops >= 5) {
              reject(updateCore.updateError('download',
                'GitHub redirected the installer download too many times.'));
              return;
            }
            let next;
            try { next = new URL(res.headers.location, url).toString(); }
            catch (_) {
              reject(updateCore.updateError('download',
                'GitHub sent an invalid installer download redirect.'));
              return;
            }
            attempt(next, hops + 1);
            return;
          }
          resolve({ status: res.statusCode,
            declared: parseInt(res.headers['content-length'] || '0', 10) || 0,
            body: res });
        });
      } catch (e) {
        reject(updateCore.updateError('download',
          `could not download the installer (${plainText(e && e.message, 160) || 'network error'})`));
        return;
      }
      if (req.setTimeout) {
        req.setTimeout(120000, () => req.destroy(new Error('timed out waiting for GitHub')));
      }
      req.on('error', (e) => reject(e && e.stage ? e : updateCore.updateError('download',
        `could not download the installer (${plainText(e && e.message, 160) || 'network error'})`)));
    };
    attempt(initialUrl, 0);
  });
}

// opts: { asset:{name,size,url}, destDir, fetchImpl, httpsGet,
//         userAgent, onProgress(pct) } -> dest path
async function downloadInstallerAsset(opts) {
  const asset = opts && opts.asset;
  if (!asset || !updateCore.isValidReleaseAssetUrl(asset.url, asset.name)) {
    throw updateCore.updateError('check',
      'the GitHub release has no valid Glide-Setup installer asset.');
  }
  const fetchImpl = opts.fetchImpl || null;
  const userAgent = opts.userAgent || 'Glide';
  fs.mkdirSync(opts.destDir, { recursive: true });
  const dest = path.join(opts.destDir, asset.name);
  const part = dest + '.part';
  try { fs.unlinkSync(part); } catch (_) {}

  let res = null; // { status, declared, body } body: web or Node stream
  if (fetchImpl) {
    let url = asset.url;
    for (let hop = 0; hop <= 5 && !res; hop++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 120000);
      let fetched;
      try {
        fetched = await fetchImpl(url, {
          headers: { 'User-Agent': userAgent },
          redirect: 'manual', signal: ctrl.signal,
        });
      } catch (e) {
        // Electron net.fetch manual-redirect rejection (the v0.17.1
        // bug): not a network failure — retry over https from the
        // original asset URL, hops validated there.
        if (isRedirectHiddenError(e)) {
          res = await httpsInstallerStream(asset.url, opts);
          break;
        }
        throw updateCore.updateError('download',
          `could not download ${asset.name} (${plainText(e && e.message, 160) || 'network error'})`);
      } finally { clearTimeout(timer); }
      if (fetched.status === 0 || fetched.type === 'opaqueredirect') {
        try { if (fetched.body) await fetched.body.cancel(); } catch (_) {}
        res = await httpsInstallerStream(asset.url, opts);
        break;
      }
      if (fetched.status >= 300 && fetched.status < 400) {
        const location = fetched.headers.get('location');
        try { if (fetched.body) await fetched.body.cancel(); } catch (_) {}
        if (!location) {
          throw updateCore.updateError('download',
            `GitHub redirected the installer download without a destination (HTTP ${fetched.status}).`);
        }
        let next;
        try { next = new URL(location, url).toString(); }
        catch (_) {
          throw updateCore.updateError('download', 'GitHub sent an invalid installer download redirect.');
        }
        if (!updateCore.isValidAssetRedirectUrl(next)) {
          throw updateCore.updateError('download',
            'blocked installer download redirect to a non-GitHub host.');
        }
        url = next;
        continue;
      }
      res = { status: fetched.status,
        declared: parseInt(fetched.headers.get('content-length') || '0', 10) || 0,
        body: fetched.body };
    }
  } else {
    res = await httpsInstallerStream(asset.url, opts);
  }
  if (!res || res.status < 200 || res.status >= 300 || !res.body) {
    throw updateCore.updateError('download',
      `GitHub installer download failed (HTTP ${res ? res.status : 'no response'}).`);
  }
  if (res.declared && res.declared !== asset.size) {
    try { if (res.body.cancel) await res.body.cancel(); } catch (_) {}
    try { if (res.body.destroy) res.body.destroy(); } catch (_) {}
    throw updateCore.updateError('download',
      `installer size mismatch before download (GitHub asset ${asset.size} bytes, server ${res.declared} bytes) — nothing was installed.`);
  }
  const out = fs.createWriteStream(part);
  let outError = null;
  out.on('error', (e) => { outError = outError || e; });
  let loaded = 0;
  let lastPct = -1;
  let head = Buffer.alloc(0);
  const reader = typeof res.body.getReader === 'function' ? res.body.getReader() : null;
  const iterator = !reader && res.body[Symbol.asyncIterator]
    ? res.body[Symbol.asyncIterator]() : null;
  if (!reader && !iterator) {
    out.destroy();
    throw updateCore.updateError('download', 'GitHub installer download had no readable body.');
  }
  const destroyBody = () => {
    try { if (reader) reader.cancel(); } catch (_) {}
    try { if (res.body.destroy) res.body.destroy(); } catch (_) {}
  };
  try {
    for (;;) {
      let stallTimer = null;
      const step = await Promise.race([
        reader ? reader.read() : iterator.next(),
        new Promise((_, reject) => {
          stallTimer = setTimeout(() => {
            destroyBody();
            reject(updateCore.updateError('download',
              'installer download stalled (no bytes from GitHub for 60s) — nothing was installed.'));
          }, 60000);
        }),
      ]).finally(() => { if (stallTimer) clearTimeout(stallTimer); });
      if (step.done) break;
      const chunk = Buffer.from(step.value);
      if (head.length < 2) head = Buffer.concat([head, chunk]).subarray(0, 2);
      loaded += chunk.length;
      if (loaded > asset.size) {
        destroyBody();
        throw updateCore.updateError('download',
          `installer download exceeded its expected size (${asset.size} bytes) — discarded, nothing was installed.`);
      }
      await new Promise((resolve, reject) =>
        out.write(chunk, (e) => (e || outError ? reject(e || outError) : resolve())));
      const pct = Math.floor((loaded / asset.size) * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        if (opts.onProgress) opts.onProgress(pct);
      }
    }
    await new Promise((resolve, reject) =>
      out.end((e) => (e || outError ? reject(e || outError) : resolve())));
  } catch (e) {
    out.destroy();
    await new Promise((r) => { if (out.closed) r(); else out.once('close', r); });
    try { fs.unlinkSync(part); } catch (_) {}
    if (e && e.stage) throw e;
    throw updateCore.updateError('download',
      `installer download failed (${plainText(e && e.message, 160) || 'write error'}) — nothing was installed.`);
  }
  let onDisk = 0;
  try { onDisk = fs.statSync(part).size; } catch (_) {}
  if (onDisk !== asset.size || loaded !== asset.size) {
    try { fs.unlinkSync(part); } catch (_) {}
    throw updateCore.updateError('download',
      `installer download incomplete (${onDisk}/${asset.size} bytes) — discarded, nothing was installed.`);
  }
  if (head.length < 2 || head[0] !== 0x4d || head[1] !== 0x5a) { // 'MZ'
    try { fs.unlinkSync(part); } catch (_) {}
    throw updateCore.updateError('download',
      'downloaded installer is not a Windows executable — discarded, nothing was installed.');
  }
  fs.renameSync(part, dest);
  return dest;
}

module.exports = { downloadInstallerAsset, httpsInstallerStream, isRedirectHiddenError };
