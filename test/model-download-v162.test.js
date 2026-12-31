// Pack download "cancelled" bug class: failures must never be reported
// as "download cancelled" when the user never cancelled. These tests
// pin: exact allowlist, opaque-redirect fallback, blocked-host naming,
// user-cancel-only classification, 416 resume, stall naming.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const Store = require('../src/model-store');
const { createDownloader, parseContentRange } = require('../src/model-download');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'glide-dl-')); }
const ENC = 'en-ru-uk.tzf.gz';
const ENC_URL = Store.TINYASR_DOWNLOAD_URLS[0];

function fakeResponse({ status = 200, body = Buffer.alloc(0), headers = {}, type } = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    status, type, ok: status >= 200 && status < 300,
    headers: { get: (k) => map.get(String(k).toLowerCase()) || null },
    body: new ReadableStream({
      start(controller) {
        if (body.length) controller.enqueue(new Uint8Array(body));
        controller.close();
      },
    }),
  };
}
function fakeHttps(routes) {
  // routes: url -> {status, headers, body}
  return (url, _opts, cb) => {
    const route = routes[url];
    const req = new Readable({ read() {} });
    req.setTimeout = () => {};
    req.destroy = (e) => { if (e) req.emit('error', e); };
    process.nextTick(() => {
      if (!route) { req.emit('error', new Error('ENOTFOUND ' + url)); return; }
      const res = Readable.from(route.body && route.body.length ? [route.body] : []);
      res.statusCode = route.status || 200;
      res.headers = route.headers || {};
      cb(res);
    });
    return req;
  };
}

test('TinyASR English pack + VAD are the only allowlisted downloads', () => {
  assert.equal(Store.TINYASR_DOWNLOAD_URLS.length, 2);
  for (const url of Store.TINYASR_DOWNLOAD_URLS) {
    assert.ok(Store.isAllowedModelDownloadUrl(url), url);
  }
  assert.equal(Store.isAllowedModelDownloadUrl(
    'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/hi-mr-ur.tzf.gz'), false);
  for (const host of ['us.aws.cdn.hf.co', 'eu.aws.cdn.hf.co',
    'cdn-lfs.huggingface.co', 'cas-bridge.xethub.hf.co', 'huggingface.co']) {
    assert.equal(Store.isAllowedModelRedirectUrl(`https://${host}/x`), true, host);
  }
  assert.equal(Store.isAllowedModelRedirectUrl('https://evil.example/x'), false);
});

test('opaque redirect from fetch falls back to https and succeeds', async () => {
  const dir = tmpDir();
  const dest = path.join(dir, 'en-ru-uk.tzf.gz');
  const payload = Buffer.alloc(2048, 9);
  const dl = createDownloader({
    fetchImpl: async () => fakeResponse({ status: 0, type: 'opaqueredirect' }),
    httpsGet: fakeHttps({
      [ENC_URL]: { status: 302, headers: { location: 'https://us.aws.cdn.hf.co/xet-bridge-us/abc' } },
      'https://us.aws.cdn.hf.co/xet-bridge-us/abc': {
        status: 200, headers: { 'content-length': payload.length }, body: payload },
    }),
  });
  const res = await dl.downloadFile(ENC_URL, dest, { rel: ENC, maxBytes: 10 * 1024 * 1024 });
  assert.equal(res.bytes, payload.length);
  assert.equal(fs.statSync(dest).size, payload.length);
});

test('blocked redirect host is named, never called cancelled', async () => {
  const dir = tmpDir();
  const dl = createDownloader({
    fetchImpl: async () => fakeResponse({
      status: 302, headers: { location: 'https://evil.example/steal' } }),
    httpsGet: fakeHttps({}),
  });
  await assert.rejects(
    dl.downloadFile(ENC_URL, path.join(dir, 'x.onnx'), { rel: ENC }),
    (e) => e.code === 'blocked-redirect' &&
      /en-ru-uk\.tzf\.gz/.test(e.message) && /evil\.example/.test(e.message) &&
      !/cancelled/.test(e.message));
});

test('network abort is not mislabelled cancelled; error names file + both transports', async () => {
  const dir = tmpDir();
  const dl = createDownloader({
    fetchImpl: async () => { throw new Error('The operation was aborted'); },
    httpsGet: fakeHttps({}),
  });
  await assert.rejects(
    dl.downloadFile(ENC_URL, path.join(dir, 'x.onnx'), { rel: ENC }),
    (e) => e.code === 'download-failed' &&
      /en-ru-uk\.tzf\.gz/.test(e.message) &&
      /net\.fetch: huggingface\.co: The operation was aborted/.test(e.message) &&
      /https:/.test(e.message) && !/cancelled/.test(e.message));
});

test('only a real user signal abort reports cancelled', async () => {
  const dir = tmpDir();
  const ctrl = new AbortController();
  const dl = createDownloader({
    fetchImpl: async () => fakeResponse({
      status: 200, headers: { 'content-length': 100000 },
      body: Buffer.alloc(10, 1) }),
    httpsGet: fakeHttps({}),
  });
  ctrl.abort();
  await assert.rejects(
    dl.downloadFile(ENC_URL, path.join(dir, 'x.onnx'), { rel: ENC, signal: ctrl.signal }),
    (e) => e.code === 'user-cancelled' && /cancelled/.test(e.message));
});

test('416 with complete partial promotes it without re-download', async () => {
  const dir = tmpDir();
  const dest = path.join(dir, 'en-ru-uk.tzf.gz');
  const payload = Buffer.alloc(4096, 3);
  fs.writeFileSync(dest + '.part', payload);
  let calls = 0;
  const dl = createDownloader({
    fetchImpl: async (_url, opts) => {
      calls++;
      assert.equal(opts.headers.Range, `bytes=${payload.length}-`);
      return fakeResponse({ status: 416,
        headers: { 'content-range': `bytes */${payload.length}` } });
    },
    httpsGet: fakeHttps({}),
  });
  const res = await dl.downloadFile(ENC_URL, dest, { rel: ENC });
  assert.equal(calls, 1);
  assert.equal(res.bytes, payload.length);
  assert.equal(fs.statSync(dest).size, payload.length);
  assert.equal(fs.existsSync(dest + '.part'), false);
});

test('416 with oversize partial discards it and restarts clean', async () => {
  const dir = tmpDir();
  const dest = path.join(dir, 'en-ru-uk.tzf.gz');
  fs.writeFileSync(dest + '.part', Buffer.alloc(9999, 4));
  const payload = Buffer.alloc(1024, 5);
  let calls = 0;
  const dl = createDownloader({
    fetchImpl: async () => {
      calls++;
      if (calls === 1) {
        return fakeResponse({ status: 416,
          headers: { 'content-range': `bytes */${payload.length}` } });
      }
      return fakeResponse({ status: 200,
        headers: { 'content-length': payload.length }, body: payload });
    },
    httpsGet: fakeHttps({}),
  });
  const res = await dl.downloadFile(ENC_URL, dest, { rel: ENC });
  assert.equal(res.bytes, payload.length);
  assert.deepEqual(fs.readFileSync(dest), payload);
});

test('resume appends only at the verified offset', async () => {
  const dir = tmpDir();
  const dest = path.join(dir, 'en-ru-uk.tzf.gz');
  const full = Buffer.alloc(3000, 7);
  fs.writeFileSync(dest + '.part', full.subarray(0, 1000));
  const dl = createDownloader({
    fetchImpl: async (_url, opts) => {
      assert.equal(opts.headers.Range, 'bytes=1000-');
      return fakeResponse({ status: 206, body: full.subarray(1000),
        headers: { 'content-length': 2000, 'content-range': 'bytes 1000-2999/3000' } });
    },
    httpsGet: fakeHttps({}),
  });
  const res = await dl.downloadFile(ENC_URL, dest, { rel: ENC });
  assert.equal(res.bytes, 3000);
  assert.equal(res.resumedFrom, 1000);
  assert.deepEqual(fs.readFileSync(dest), full);
});

test('stalled body is named stalled, partial kept, not cancelled', async () => {
  const dir = tmpDir();
  const dest = path.join(dir, 'en-ru-uk.tzf.gz');
  const dl = createDownloader({
    fetchImpl: async () => ({
      status: 200, ok: true,
      headers: { get: (k) => (k === 'content-length' ? '100000' : null) },
      body: new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(100)); /* then silence */ },
      }),
    }),
    httpsGet: fakeHttps({}),
  });
  await assert.rejects(
    dl.downloadFile(ENC_URL, dest, { rel: ENC, stallMs: 150 }),
    (e) => /stalled/.test(e.message) && !/cancelled/.test(e.message));
  assert.equal(fs.statSync(dest + '.part').size, 100);
});

test('parseContentRange handles 206 and 416 forms', () => {
  assert.deepEqual(parseContentRange('bytes 1000-2999/3000'),
    { start: 1000, end: 2999, total: 3000 });
  assert.deepEqual(parseContentRange('bytes */3000'),
    { start: null, end: null, total: 3000 });
  assert.equal(parseContentRange(''), null);
});
