// v0.9.1: GPU fp16 fallback chain + zoom/speed/camera collision clamping.
const test = require('node:test');
const assert = require('node:assert/strict');
const Caps = require('../src/captions-core.js');
const M = require('../src/motion.js');

test('gpu variant chain: no shader-f16 skips fp16 entirely', () => {
  assert.deepEqual(Caps.gpuVariantChain(false), ['gpu-fp32', 'gpu-fp32full']);
  assert.deepEqual(Caps.gpuVariantChain(true), ['gpu', 'gpu-fp32', 'gpu-fp32full']);
  assert.deepEqual(Caps.gpuVariantChain(null), ['gpu', 'gpu-fp32', 'gpu-fp32full']);
});

test('whisper backend dtype resolution per variant + files', () => {
  const fp16 = Caps.whisperBackend('webgpu', true);
  assert.equal(fp16.variant, 'gpu');
  assert.deepEqual(fp16.dtype, { encoder_model: 'fp16', decoder_model_merged: 'q4' });
  const noF16 = Caps.whisperBackend('webgpu', false);
  assert.equal(noF16.variant, 'gpu-fp32');
  assert.deepEqual(noF16.dtype, { encoder_model: 'fp32', decoder_model_merged: 'q4' });
  assert.deepEqual(noF16.files, ['onnx/encoder_model.onnx', 'onnx/decoder_model_merged_q4.onnx']);
  assert.match(noF16.label, /fp32 encoder/);
  const full = Caps.whisperBackendForVariant('gpu-fp32full');
  assert.deepEqual(full.dtype, { encoder_model: 'fp32', decoder_model_merged: 'fp32' });
  assert.deepEqual(full.files, ['onnx/encoder_model.onnx', 'onnx/decoder_model_merged.onnx']);
  assert.equal(Caps.whisperBackendForVariant('banana').variant, 'cpu');
  assert.equal(Caps.whisperBackend('wasm', false).dtype, 'q8');
});

test('fp16 error detection matches the GTX 1650 message', () => {
  assert.equal(Caps.isFp16Error('The device (webgpu) does not support fp16.'), true);
  assert.equal(Caps.isFp16Error('shader-f16 feature missing'), true);
  assert.equal(Caps.isFp16Error('network timeout'), false);
});

test('clamp move: block stops at neighbour edge, length preserved', () => {
  const orig = { start: 1000, end: 3000 };
  const nb = [{ start: 5000, end: 7000 }];
  const next = M.clampBlockAgainstNeighbors({ start: 4500, end: 6500 }, orig, nb, 10000, 'move', 60, 300);
  assert.equal(next.end, 5000 - 60);
  assert.equal(next.end - next.start, 2000);
  const left = M.clampBlockAgainstNeighbors({ start: -500, end: 1500 }, { start: 5000, end: 7000 },
    [{ start: 1000, end: 3000 }], 10000, 'move', 60, 300);
  assert.equal(left.start, 3000 + 60);
  assert.equal(left.end - left.start, 2000);
});

test('clamp resize: grips stop at neighbour, never cross', () => {
  const orig = { start: 1000, end: 3000 };
  const r = M.clampBlockAgainstNeighbors({ start: 1000, end: 9000 }, orig,
    [{ start: 5000, end: 7000 }], 10000, 'right', 60, 300);
  assert.equal(r.end, 4940); assert.equal(r.start, 1000);
  const l = M.clampBlockAgainstNeighbors({ start: 0, end: 7000 }, { start: 5000, end: 7000 },
    [{ start: 1000, end: 3000 }], 10000, 'left', 60, 300);
  assert.equal(l.start, 3060); assert.equal(l.end, 7000);
});

test('clamp: already-overlapping lane neighbour is not a wall; no room = stay', () => {
  const orig = { start: 1000, end: 4000 };
  const next = M.clampBlockAgainstNeighbors({ start: 2000, end: 5000 }, orig,
    [{ start: 3000, end: 6000 }], 10000, 'move', 60, 300);
  assert.deepEqual(next, { start: 2000, end: 5000 });
  const stuck = M.clampBlockAgainstNeighbors({ start: 4000, end: 5900 }, { start: 3050, end: 4950 },
    [{ start: 0, end: 3000 }, { start: 5000, end: 9000 }], 10000, 'move', 60, 300);
  assert.deepEqual(stuck, { start: 3050, end: 4950 });
});

test('pinned zoomGroup never merges into neighbour when dragged adjacent', () => {
  const a = { t: 2000, x: 0.5, y: 0.5, zoomGroup: 'user-1' };
  const b = { t: 3200, x: 0.52, y: 0.5 }; // 1.2s later: old clusterer merged these
  const segs = M.buildZoomSegments([a, b], 10000, {});
  assert.equal(segs.length, 2, `segs=${segs.map((s) => s.start + '-' + s.end)}`);
  assert.ok(segs.some((s) => s.clicks.includes(a)));
  assert.ok(segs.some((s) => s.clicks.includes(b)));
  // unpinned close clicks still cluster as before (auto behaviour intact)
  const c = { t: 2000, x: 0.5, y: 0.5 }, d = { t: 3200, x: 0.52, y: 0.5 };
  assert.equal(M.buildZoomSegments([c, d], 10000, {}).length, 1);
  // same pinned group multi-click stays one block
  const e = { t: 2000, x: 0.5, y: 0.5, zoomGroup: 'g' }, f = { t: 3200, x: 0.52, y: 0.5, zoomGroup: 'g' };
  assert.equal(M.buildZoomSegments([e, f], 10000, {}).length, 1);
});
