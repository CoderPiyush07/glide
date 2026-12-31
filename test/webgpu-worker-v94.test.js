// Glide v0.9.4: WebGPU worker init fix + friendly caption errors.
// Piyush hit: "no available backend found. ERR: [webgpu] TypeError:
// $(...).webgpuInit is not a function" — wasmPaths pointed at the plain
// (non-JSEP) wasm factory, which has no webgpuInit glue. The asyncify
// pair is now the only vendored/pointed-at wasm build.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Caps = require('../src/captions-core.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('friendlyCaptionError: download failure is plain English', () => {
  const fe = Caps.friendlyCaptionError('failed to fetch pack');
  assert.match(fe.friendly, /TinyASR English pack download failed/);
  assert.equal(fe.raw, 'failed to fetch pack');
});

test('friendlyCaptionError: network / generic TypeError', () => {
  assert.match(Caps.friendlyCaptionError('network error').friendly, /download failed/);
  assert.match(Caps.friendlyCaptionError('TypeError: x is not a function').friendly, /captions engine/);
});

test('friendlyCaptionError: Glide plain messages pass through, raw == friendly', () => {
  const msg = 'audio is too short (0.2s) to transcribe — record a longer clip with speech.';
  const fe = Caps.friendlyCaptionError(msg);
  assert.equal(fe.friendly, msg);
  assert.equal(fe.raw, msg);
  assert.equal(Caps.friendlyCaptionError(null).friendly, 'unknown error');
  assert.equal(Caps.friendlyCaptionError('').raw, 'unknown error');
});

test('panel has collapsible Details for the raw error', () => {
  const html = read('src/index.html');
  assert.match(html, /id="captionErrorDetails"/);
  assert.match(html, /<summary>Details<\/summary>/);
  assert.match(html, /id="captionErrorRaw"/);
  const app = read('src/app.js');
  assert.match(app, /Caps\.friendlyCaptionError\(e\.message\)/);
  assert.match(app, /captionErrorRaw/);
});
