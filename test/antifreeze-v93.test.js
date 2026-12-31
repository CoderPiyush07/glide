// Glide v0.9.3 anti-freeze: VRAM guard, stall timeout, failure memory,
// Medium labelling, Base default. (Worker/cancel/responsiveness are
// covered in the interaction harness.)
const test = require('node:test');
const assert = require('node:assert/strict');
const Caps = require('../src/captions-core.js');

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

