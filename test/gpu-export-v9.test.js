// v0.9: GPU/CPU caption device resolution + export dialog estimates.
const test = require('node:test');
const assert = require('node:assert/strict');
const Caps = require('../src/captions-core.js');
const X = require('../src/export-options.js');

test('caption device preference normalizes, default auto', () => {
  assert.equal(Caps.normalizeCaptionDevice('gpu'), 'gpu');
  assert.equal(Caps.normalizeCaptionDevice(' CPU '), 'cpu');
  assert.equal(Caps.normalizeCaptionDevice('banana'), 'auto');
  assert.equal(Caps.normalizeCaptionDevice(null), 'auto');
});

test('auto/gpu use WebGPU when adapter exists, fall back to CPU otherwise', () => {
  assert.deepEqual(Caps.resolveCaptionDevice('auto', true).device, 'webgpu');
  assert.equal(Caps.resolveCaptionDevice('gpu', true).fellBack, false);
  const fb = Caps.resolveCaptionDevice('gpu', false);
  assert.equal(fb.device, 'wasm');
  assert.equal(fb.fellBack, true);
  assert.match(fb.reason, /no WebGPU adapter/);
  assert.equal(Caps.resolveCaptionDevice('auto', false).device, 'wasm');
  assert.equal(Caps.resolveCaptionDevice('cpu', true).device, 'wasm');
  assert.equal(Caps.resolveCaptionDevice('cpu', true).fellBack, false);
});

test('whisper backend dtypes: GPU fp16+q4, CPU q8', () => {
  const gpu = Caps.whisperBackend('webgpu');
  assert.equal(gpu.device, 'webgpu');
  assert.equal(gpu.variant, 'gpu');
  assert.deepEqual(gpu.dtype, { encoder_model: 'fp16', decoder_model_merged: 'q4' });
  const cpu = Caps.whisperBackend('wasm');
  assert.equal(cpu.device, 'wasm');
  assert.equal(cpu.variant, 'cpu');
  assert.equal(cpu.dtype, 'q8');
});

test('medium model catalogued with honest CPU/GPU sizes', () => {
  const m = Caps.modelInfo('Xenova/whisper-medium');
  assert.equal(m.label, 'Medium');
  assert.ok(m.sizeMB >= 700 && m.sizeMB <= 800, `cpu ${m.sizeMB}`);
  assert.ok(m.gpuSizeMB >= 950 && m.gpuSizeMB <= 1150, `gpu ${m.gpuSizeMB}`);
  assert.match(m.note, /GPU recommended/);
});

test('export estimate: exact dims, fps, size grows with quality/fps', () => {
  const a = X.estimateExport({ format: '16:9', quality: '720', fps: 30, durationMs: 60000 });
  assert.equal(a.width, 1280); assert.equal(a.height, 720); assert.equal(a.fps, 30);
  const b = X.estimateExport({ format: '16:9', quality: '1080', fps: 60, durationMs: 60000 });
  assert.equal(b.width, 1920); assert.equal(b.height, 1080);
  assert.ok(b.estBytes > a.estBytes * 2, `${b.estBytes} vs ${a.estBytes}`);
  const reel = X.estimateExport({ format: '9:16', quality: '1080', fps: 30, durationMs: 30000 });
  assert.equal(reel.width, 1080); assert.equal(reel.height, 1920);
});

test('export estimate: GIF dims/frames/size + byte formatting', () => {
  const g = X.estimateExport({ kind: 'gif', format: '16:9', gifWidth: 640, gifFps: 15, durationMs: 4000 });
  assert.equal(g.width, 640); assert.equal(g.height, 360); assert.equal(g.frames, 60);
  assert.ok(g.estBytes > 0);
  assert.equal(X.formatBytes(512), '512 B');
  assert.match(X.formatBytes(5 * 1048576), /5\.0 MB/);
  assert.match(X.formatBytes(2 * 1073741824), /2\.00 GB/);
});
