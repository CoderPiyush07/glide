'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Caps = require('../src/captions-core');
const M = require('../src/motion');
const Presets = require('../src/presets');

test('caption style normalization: fonts, colors, clamps, defaults', () => {
  assert.deepEqual(Caps.normalizeCaptionStyle(null), {
    font: 'jakarta', color: '#ffffff', bgColor: '#0a0a0b', bgOpacity: 0.92,
    bold: true, wordsPerLine: 7, maxWidth: 0.86,
  });
  const s = Caps.normalizeCaptionStyle({
    font: 'mono', color: '#FFD23C', bgColor: 'nope', bgOpacity: 2,
    bold: false, wordsPerLine: 99, maxWidth: 0.1,
  });
  assert.equal(s.font, 'mono');
  assert.equal(s.color, '#ffd23c');
  assert.equal(s.bgColor, '#0a0a0b');
  assert.equal(s.bgOpacity, 1);
  assert.equal(s.bold, false);
  assert.equal(s.wordsPerLine, 12);
  assert.equal(s.maxWidth, 0.45);
  assert.match(Caps.captionFontFamily('manrope'), /Manrope/);
  assert.equal(Caps.hexToRgba('#ff8000', 0.5), 'rgba(255,128,0,0.5)');
});

test('captionLines groups by words per line', () => {
  assert.deepEqual(Caps.captionLines('one two three four five', 2),
    ['one two', 'three four', 'five']);
  assert.deepEqual(Caps.captionLines('  ', 7), []);
  assert.deepEqual(Caps.captionLines('hello world', 7), ['hello world']);
});

test('mixCaptionAudio places voiceover at offset with volume, clip kept', () => {
  const clip = new Float32Array(16000 * 4).fill(0.1); // 4s
  const voice = new Float32Array(16000).fill(0.4); // 1s file
  const mixed = Caps.mixCaptionAudio({
    clipAudio: clip, voiceAudio: voice,
    voiceover: { start: 2000, end: 3000, offsetMs: 0, volume: 0.5, muted: false },
    durationMs: 4000,
  });
  assert.deepEqual(mixed.sources, ['clip', 'voiceover']);
  assert.ok(Math.abs(mixed.audio[1000] - 0.1) < 0.001); // clip only
  assert.ok(Math.abs(mixed.audio[2500 * 16] - 0.3) < 0.001); // 0.1 + 0.4*0.5
  assert.ok(Math.abs(mixed.audio[3500 * 16] - 0.1) < 0.001); // after VO
});

test('mixCaptionAudio: voiceover-only, muted excluded, offset honoured', () => {
  const voice = new Float32Array(16000 * 2);
  voice.fill(0.2, 0, 16000); voice.fill(0.6, 16000); // second half louder
  const mixed = Caps.mixCaptionAudio({
    clipAudio: null, voiceAudio: voice,
    voiceover: { start: 1000, end: 2000, offsetMs: 1000, volume: 1, muted: false },
    durationMs: 4000,
  });
  assert.deepEqual(mixed.sources, ['voiceover']);
  assert.equal(mixed.audio[500 * 16], 0);
  assert.ok(Math.abs(mixed.audio[1500 * 16] - 0.6) < 0.001); // offset picks loud half
  const muted = Caps.mixCaptionAudio({
    clipAudio: null, voiceAudio: voice,
    voiceover: { start: 0, end: 2000, offsetMs: 0, volume: 1, muted: true },
    durationMs: 4000,
  });
  assert.deepEqual(muted.sources, []);
  assert.equal(muted.peak, 0);
});

test('mixCaptionAudio speed segment advances voiceover file position', () => {
  // Voice file: first second quiet, second second loud. Inside a 2x
  // segment, 500ms of source time consumes 1000ms of voice file.
  const voice = new Float32Array(16000 * 3);
  voice.fill(0.1, 0, 16000); voice.fill(0.8, 16000);
  const mixed = Caps.mixCaptionAudio({
    clipAudio: null, voiceAudio: voice,
    voiceover: { start: 0, end: 2000, offsetMs: 0, volume: 1, muted: false },
    durationMs: 2000, speed: 1,
    speedSegments: [{ start: 0, end: 2000, speed: 2 }],
  });
  assert.ok(Math.abs(mixed.audio[250 * 16] - 0.1) < 0.01); // file 500ms
  assert.ok(Math.abs(mixed.audio[750 * 16] - 0.8) < 0.01); // file 1500ms
});

test('cursorAlphaAt fades when still, movement/click restores', () => {
  const still = [{ t: 0, x: 0.5, y: 0.5 }, { t: 5000, x: 0.5, y: 0.5 }];
  assert.equal(M.cursorAlphaAt(still, 1000, {}), 1);
  const mid = M.cursorAlphaAt(still, 2175, {}); // delay 2000 + half fade
  assert.ok(mid > 0.4 && mid < 0.6, `mid=${mid}`);
  assert.equal(M.cursorAlphaAt(still, 3000, {}), 0);
  assert.equal(M.cursorAlphaAt(still, 3000, { cursorAutoHide: false }), 1);
  assert.equal(M.cursorAlphaAt(still, 3000, {}, [{ t: 2900 }]), 1); // click
  const moved = [{ t: 0, x: 0.5, y: 0.5 }, { t: 2900, x: 0.8, y: 0.5 }, { t: 3000, x: 0.8, y: 0.5 }];
  assert.equal(M.cursorAlphaAt(moved, 3000, {}), 1);
});

test('click sound recipes + crossed clicks + output time mapping', () => {
  for (const style of ['soft', 'pop', 'tick']) {
    const r = M.clickSoundRecipe(style, 0.5);
    assert.equal(r.style, style);
    assert.ok(r.gain > 0 && r.durationMs > 0 && r.fromHz > r.toHz);
  }
  assert.equal(M.clickSoundRecipe('bogus', 1).style, 'soft');
  assert.equal(M.clickSoundRecipe('pop', 0).gain, 0);
  const clicks = [{ t: 100 }, { t: 500 }, { t: 900 }];
  assert.deepEqual(M.clicksCrossed(clicks, 100, 900).map((c) => c.t), [500, 900]);
  assert.deepEqual(M.clicksCrossed(clicks, 900, 100), []); // seek back: silent
  // trim 1s, 2x segment 2-3s: source 4s -> 1 + 0.5 + 1 = 2.5s output
  assert.equal(M.outputTimeMs(4000, 1000, [{ start: 2000, end: 3000, speed: 2 }], 1), 2500);
  assert.equal(M.outputTimeMs(500, 1000, [], 1), 0); // before trim
});

test('cursor polish normalization clamps and defaults', () => {
  assert.deepEqual(M.normalizeCursorPolish(null), {
    cursorStyle: 'arrow', cursorAutoHide: true, cursorHideDelayMs: 2000,
    cursorFadeMs: 350, clickSoundOn: false, clickSoundVolume: 0.5,
    clickSoundStyle: 'soft',
  });
  const p = M.normalizeCursorPolish({
    cursorStyle: 'ring', cursorHideDelayMs: 99999, clickSoundOn: true,
    clickSoundVolume: 4, clickSoundStyle: 'tick',
  });
  assert.equal(p.cursorStyle, 'ring');
  assert.equal(p.cursorHideDelayMs, 6000);
  assert.equal(p.clickSoundVolume, 1);
});

test('presets capture caption style + cursor polish, old presets load', () => {
  const look = Presets.capture({
    captionStyle: { font: 'mono', color: '#ffd23c', bgColor: '#160b2e', bgOpacity: 0.7, bold: false, wordsPerLine: 4, maxWidth: 0.6 },
    cursorStyle: 'dot', cursorAutoHide: false, cursorHideDelayMs: 3000,
    clickSoundOn: true, clickSoundVolume: 0.8, clickSoundStyle: 'pop',
  });
  assert.equal(look.captionStyle.font, 'mono');
  assert.equal(look.captionStyle.wordsPerLine, 4);
  assert.equal(look.cursorStyle, 'dot');
  assert.equal(look.clickSoundStyle, 'pop');
  const old = Presets.normalizeLook({ format: '9:16', captionSize: 1.2 });
  assert.equal(old.captionStyle.font, 'jakarta');
  assert.equal(old.cursorStyle, 'arrow');
  assert.equal(old.clickSoundOn, false);
  for (const b of Presets.builtins()) {
    assert.ok(b.look.captionStyle && b.look.cursorStyle, b.name);
  }
});
