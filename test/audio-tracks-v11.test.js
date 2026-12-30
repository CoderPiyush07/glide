'use strict';
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/audio-tracks.js');

test('audio file detection: mp3/wav/m4a/ogg + mime, rejects video', () => {
  for (const n of ['song.mp3', 'beat.WAV', 'voice.m4a', 'loop.ogg']) {
    assert.equal(A.isAudioFile({ name: n, type: '' }), true, n);
  }
  assert.equal(A.isAudioFile({ name: 'clip.mp4', type: 'video/mp4' }), false);
  assert.equal(A.isAudioFile({ name: 'x', type: 'audio/mpeg' }), true);
  assert.equal(A.isAudioFile(null), false);
});

test('normalize music/voiceover/ducking clamps and defaults', () => {
  const m = A.normalizeMusic({ name: 'Song', durationMs: 5000, volume: 9, fadeInMs: -5 }, 14000);
  assert.equal(m.volume, 1); assert.equal(m.fadeInMs, 0);
  assert.equal(m.start, 0); assert.equal(m.end, 5000); assert.equal(m.loop, false);
  const loop = A.normalizeMusic({ durationMs: 3000, loop: true }, 14000);
  assert.equal(loop.end, 14000, 'looping music spans the clip');
  assert.equal(A.normalizeMusic({ durationMs: 0 }, 14000), null);
  assert.equal(A.normalizeVoiceover(null, 14000), null);
  const d = A.normalizeDucking({ amount: 2, thresholdDb: -99 });
  assert.equal(d.amount, 0.95); assert.equal(d.thresholdDb, -60); assert.equal(d.enabled, true);
});

test('musicTimeAt: offset, end, loop wrap', () => {
  const m = A.normalizeMusic({ durationMs: 4000, start: 1000, offsetMs: 500 }, 14000);
  assert.equal(A.musicTimeAt(m, 500), null);
  assert.equal(A.musicTimeAt(m, 1000), 500);
  assert.equal(A.musicTimeAt(m, 4499), 3999);
  assert.equal(A.musicTimeAt(m, 4500), null);
  const loop = A.normalizeMusic({ durationMs: 4000, start: 0, offsetMs: 1000, loop: true }, 14000);
  assert.equal(A.musicTimeAt(loop, 3000), 1000, 'wraps back to offset');
  assert.equal(A.musicTimeAt(loop, 4500), 2500);
});

test('fade gain ramps in/out, zero outside block', () => {
  const m = A.normalizeMusic({ durationMs: 10000, fadeInMs: 1000, fadeOutMs: 2000 }, 14000);
  assert.equal(A.fadeGainAt(m, -1), 0);
  assert.equal(A.fadeGainAt(m, 0), 0);
  assert.equal(A.fadeGainAt(m, 500), 0.5);
  assert.equal(A.fadeGainAt(m, 5000), 1);
  assert.equal(A.fadeGainAt(m, 9000), 0.5);
  assert.equal(A.fadeGainAt(m, 10000), 0);
});

test('speech regions merge captions + voiceover with padding', () => {
  const regions = A.speechRegions(
    [{ start: 1000, end: 2000 }, { start: 2300, end: 3000 }, { start: 8000, end: 9000 }],
    { start: 8500, end: 9500, muted: false });
  assert.equal(regions.length, 2);
  assert.equal(regions[0].start, 880);
  assert.ok(regions[1].end >= 9500);
  const muted = A.speechRegions([], { start: 0, end: 1000, muted: true });
  assert.equal(muted.length, 0, 'muted voiceover does not duck');
});

test('regions from peaks respect threshold', () => {
  const peaks = new Array(100).fill(0.001);
  for (let i = 20; i < 40; i++) peaks[i] = 0.5;
  const regions = A.regionsFromPeaks(peaks, 10000, -38);
  assert.equal(regions.length, 1);
  assert.ok(regions[0].start >= 1900 && regions[0].start <= 2100);
  assert.equal(A.regionsFromPeaks(peaks, 10000, -7).length, 1, '0.5 peak is about -6dB');
  assert.equal(A.regionsFromPeaks(new Array(100).fill(0.001), 10000, -38).length, 0);
});

test('duck gain: full dip in speech, smooth attack/release, off = 1', () => {
  const regions = [{ start: 2000, end: 4000 }];
  const duck = { enabled: true, amount: 0.6, thresholdDb: -38 };
  assert.equal(A.duckGainAt(1000, regions, duck), 1);
  assert.ok(Math.abs(A.duckGainAt(3000, regions, duck) - 0.4) < 0.001);
  const attack = A.duckGainAt(1910, regions, duck);
  assert.ok(attack < 1 && attack > 0.4, `attack mid ${attack}`);
  const release = A.duckGainAt(4190, regions, duck);
  assert.ok(release < 1 && release > 0.4, `release mid ${release}`);
  assert.equal(A.duckGainAt(5000, regions, duck), 1);
  assert.equal(A.duckGainAt(3000, regions, { enabled: false, amount: 0.6 }), 1);
});

test('music gain combines volume, fade, duck, mute', () => {
  const m = A.normalizeMusic({ durationMs: 10000, volume: 0.5, fadeInMs: 1000, fadeOutMs: 0 }, 14000);
  const regions = [{ start: 2000, end: 4000 }];
  const duck = { enabled: true, amount: 0.6, thresholdDb: -38 };
  assert.ok(Math.abs(A.musicGainAt(m, 500, regions, duck) - 0.25) < 0.001, 'fade half');
  assert.ok(Math.abs(A.musicGainAt(m, 3000, regions, duck) - 0.2) < 0.001, 'ducked');
  assert.ok(Math.abs(A.musicGainAt(m, 6000, regions, duck) - 0.5) < 0.001, 'full');
  m.muted = true;
  assert.equal(A.musicGainAt(m, 6000, regions, duck), 0);
});

test('voice gain + position', () => {
  const v = A.normalizeVoiceover({ durationMs: 3000, start: 2000, volume: 0.8 }, 14000);
  assert.equal(A.voiceTimeAt(v, 2500), 500);
  assert.equal(A.voiceGainAt(v, 2500), 0.8);
  assert.equal(A.voiceGainAt(v, 1000), 0);
  v.muted = true;
  assert.equal(A.voiceGainAt(v, 2500), 0);
});
