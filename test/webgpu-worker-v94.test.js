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

test('ORT wasm files are the asyncify (JSEP) pair, vendored, with webgpuInit', () => {
  assert.equal(Caps.ORT_WASM_MJS, 'ort-wasm-simd-threaded.asyncify.mjs');
  assert.equal(Caps.ORT_WASM_WASM, 'ort-wasm-simd-threaded.asyncify.wasm');
  const mjs = read('src/vendor/' + Caps.ORT_WASM_MJS);
  assert.match(mjs, /webgpuInit/, 'asyncify factory must contain webgpuInit glue');
  const wasm = fs.statSync(path.join(root, 'src/vendor', Caps.ORT_WASM_WASM));
  assert.ok(wasm.size > 20 * 1024 * 1024, `asyncify wasm suspiciously small: ${wasm.size}`);
  // The plain pair (no webgpuInit) must not be shipped or referenced.
  assert.equal(fs.existsSync(path.join(root, 'src/vendor/ort-wasm-simd-threaded.mjs')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/vendor/ort-wasm-simd-threaded.wasm')), false);
});

test('app + worker point wasmPaths at asyncify, never the plain factory', () => {
  const app = read('src/app.js');
  assert.match(app, /Caps\.ORT_WASM_MJS/);
  assert.match(app, /Caps\.ORT_WASM_WASM/);
  assert.doesNotMatch(app, /vendor\/ort-wasm-simd-threaded\.(mjs|wasm)/);
  const worker = read('src/whisper-worker.js');
  assert.match(worker, /env\.backends\.onnx\.wasm\.proxy = false/);
  assert.match(worker, /probeWebGpuBackend/);
  assert.doesNotMatch(worker, /ort-wasm-simd-threaded\.(mjs|wasm)/);
});

test('friendlyCaptionError translates the exact error Piyush saw', () => {
  const raw = 'no available backend found. ERR: [webgpu] TypeError: $(...).webgpuInit is not a function';
  const fe = Caps.friendlyCaptionError(raw);
  assert.match(fe.friendly, /GPU captions could not start/);
  assert.match(fe.friendly, /Use CPU/);
  assert.doesNotMatch(fe.friendly, /webgpuInit|TypeError/);
  assert.equal(fe.raw, raw); // preserved for Details
});

test('friendlyCaptionError: fp16 / adapter / VRAM / network / generic TypeError', () => {
  assert.match(Caps.friendlyCaptionError('The device (webgpu) does not support fp16.').friendly,
    /does not support fp16/);
  assert.match(Caps.friendlyCaptionError('Failed to get GPU adapter. You may need to enable flag "--enable-unsafe-webgpu"').friendly,
    /No usable GPU/);
  assert.match(Caps.friendlyCaptionError('WebGPU device lost: out of memory').friendly,
    /out of GPU memory/);
  assert.match(Caps.friendlyCaptionError('model download failed: Failed to fetch').friendly,
    /download failed/);
  assert.match(Caps.friendlyCaptionError('TypeError: x.y is not a function').friendly,
    /inside the captions engine/);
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
