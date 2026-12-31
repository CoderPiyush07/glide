const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/captions-core.js');

test('prepareAudio: quiet speech normalized up, peak capped, silence stays silent', () => {
  const quiet = new Float32Array(16000);
  for (let i = 0; i < quiet.length; i++) quiet[i] = Math.sin(i / 10) * 0.01;
  const r = C.prepareAudioForTinyAsr(quiet);
  assert.ok(r.rmsAfter > r.rmsBefore * 3, `${r.rmsBefore} -> ${r.rmsAfter}`);
  assert.ok(r.peakAfter <= 0.95);
  const loud = new Float32Array(16000).fill(0.9);
  assert.ok(C.prepareAudioForTinyAsr(loud).peakAfter <= 0.95);
  assert.equal(C.prepareAudioForTinyAsr(new Float32Array(16000)).peakAfter, 0);
});

test('cleanRepetitions + dedupeSegments kill loops and overlap dupes', () => {
  assert.equal(C.cleanRepetitions('thank you thank you thank you thank you'), 'thank you');
  assert.equal(C.cleanRepetitions('yeh bahut sahi hai'), 'yeh bahut sahi hai');
  const segs = C.dedupeSegments([
    { start: 0, end: 2000, text: 'pehle track ko mute karo' },
    { start: 1500, end: 3500, text: 'track ko mute karo phir export kar do' },
    { start: 3500, end: 4000, text: 'phir export kar do' },
  ]);
  assert.equal(segs.length, 2);
  assert.equal(segs[1].text, 'phir export kar do');
});

test('flagLowConfidence flags repetition/implausible, leaves normal lines', () => {
  const out = C.flagLowConfidence([
    { start: 0, end: 2000, text: 'yeh caption bilkul sahi hai' },
    { start: 2000, end: 2100, text: 'this is way too much text for a tenth of a second honestly' },
  ]);
  assert.equal(out[0].lowConf, undefined);
  assert.equal(out[1].lowConf, true);
});

test('wordErrorRate', () => {
  assert.equal(C.wordErrorRate('hello boss', 'hello boss'), 0);
  assert.ok(Math.abs(C.wordErrorRate('hello boss', 'hello boss ji') - 0.5) < 1e-9);
  assert.equal(C.wordErrorRate('', ''), 0);
});

