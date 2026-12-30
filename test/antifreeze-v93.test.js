// Glide v0.9.3 anti-freeze: VRAM guard, stall timeout, failure memory,
// Medium labelling, Base default. (Worker/cancel/responsiveness are
// covered in the interaction harness.)
const test = require('node:test');
const assert = require('node:assert/strict');
const Caps = require('../src/captions-core.js');

test('Medium labelled expert/heavy, Base stays default', () => {
  assert.equal(Caps.DEFAULT_MODEL, 'Xenova/whisper-base');
  const m = Caps.modelInfo('Xenova/whisper-medium');
  assert.match(m.note, /expert\/heavy/);
  assert.match(m.note, /VRAM/);
});

test('VRAM guard warns strong for Medium GPU fp32 (GTX 1650 case)', () => {
  const g = Caps.vramGuard('Xenova/whisper-medium', 'gpu-fp32', null);
  assert.equal(g.warn, true);
  assert.equal(g.level, 'strong');
  assert.ok(g.estimateMB >= 2000, `estimate ${g.estimateMB}`);
  assert.equal(g.suggestModel, 'Xenova/whisper-small');
  assert.match(g.message, /GB\+ VRAM/);
  assert.match(g.message, /4 GB card/);
  assert.match(g.message, /Small is recommended/);
});

test('VRAM guard: low adapter limits escalate, CPU/small models do not warn', () => {
  const low = Caps.vramGuard('Xenova/whisper-small', 'gpu-fp32full',
    { maxBufferSize: 1024 * 1024 * 1024 });
  assert.equal(low.warn, true);
  assert.equal(low.level, 'strong');
  assert.equal(Caps.vramGuard('Xenova/whisper-medium', 'cpu', null).warn, false);
  assert.equal(Caps.vramGuard('Xenova/whisper-base', 'gpu-fp32', null).warn, false);
  assert.equal(Caps.vramGuard('Xenova/whisper-tiny', 'gpu', null).warn, false);
  assert.equal(Caps.vramEstimateMB('Xenova/whisper-medium', 'cpu'), 0);
});

test('stall timeout: loading capped, downloading exempt, transcribing scales', () => {
  assert.equal(Caps.LOAD_STALL_TIMEOUT_MS, 120000);
  assert.equal(Caps.stageStalled('loading', 119000, 30), false);
  assert.equal(Caps.stageStalled('loading', 121000, 30), true);
  assert.equal(Caps.stageStalled('downloading', 9999999, 30), false);
  // transcribing: at least 3min, then 6s of budget per audio second
  assert.equal(Caps.stageStalled('transcribing', 179000, 10), false);
  assert.equal(Caps.stageStalled('transcribing', 181000, 10), true);
  assert.equal(Caps.stageStalled('transcribing', 500000, 120), false);
  assert.equal(Caps.stageStalled('transcribing', 800000, 120), true);
});

test('failure memory suggests Small only for remembered Medium failure', () => {
  const rec = Caps.makeFailureRecord('Xenova/whisper-medium', 'webgpu',
    'loading stalled — no progress', 123);
  assert.equal(rec.at, 123);
  const sugg = Caps.failureSuggestion(rec, 'Xenova/whisper-medium');
  assert.equal(sugg.suggestModel, 'Xenova/whisper-small');
  assert.match(sugg.message, /Medium failed last time/);
  assert.match(sugg.message, /Small is recommended/);
  // Already switched away, or a different model failed: no nagging.
  assert.equal(Caps.failureSuggestion(rec, 'Xenova/whisper-small'), null);
  assert.equal(Caps.failureSuggestion(
    Caps.makeFailureRecord('Xenova/whisper-base', 'wasm', 'boom', 1),
    'Xenova/whisper-base'), null);
  assert.equal(Caps.failureSuggestion(null, 'Xenova/whisper-medium'), null);
  // Long messages truncated for storage.
  assert.ok(Caps.makeFailureRecord('Xenova/whisper-medium', 'webgpu',
    'x'.repeat(1000), 0).message.length <= 300);
});
