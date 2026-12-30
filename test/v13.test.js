'use strict';
// v0.13: timeline zoom/pan math, loop range/wrap, frame stepping,
// timecode, draggable caption/webcam positions, optional-webcam errors,
// preset capture of positions.
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/motion.js');
const Presets = require('../src/presets.js');

test('timeline zoom clamps and anchors around cursor/playhead', () => {
  assert.strictEqual(M.normalizeTimelineZoom(0), 1);
  assert.strictEqual(M.normalizeTimelineZoom(99), 12);
  assert.strictEqual(M.normalizeTimelineZoom(NaN), 1);
  // Zoom 4x anchored mid-clip at viewport center: anchor content frac .5,
  // scroll frac = .5 - .5/4 = .375 (viewport shows 37.5%..62.5% of content)
  const v = M.timelineZoomAround(4, 14000, 7000, 0.5);
  assert.strictEqual(v.zoom, 4);
  assert.ok(Math.abs(v.scrollFrac - 0.375) < 1e-9);
  // Anchor at start / end clamps scroll into range
  assert.strictEqual(M.timelineZoomAround(4, 14000, 0, 0.5).scrollFrac, 0);
  assert.ok(Math.abs(M.timelineZoomAround(4, 14000, 14000, 0.5).scrollFrac - 0.75) < 1e-9);
  // Fit: zoom 1, no scroll
  assert.deepStrictEqual(M.timelineZoomAround(1, 14000, 7000, 0.5), { zoom: 1, scrollFrac: 0 });
});

test('timeline x<->time mapping is exact at any zoom width', () => {
  for (const w of [800, 2000, 9600]) {
    assert.strictEqual(M.timelineTimeAtX(0, w, 14000), 0);
    assert.strictEqual(M.timelineTimeAtX(w, w, 14000), 14000);
    assert.ok(Math.abs(M.timelineTimeAtX(M.timelineXAtTime(3400, w, 14000), w, 14000) - 3400) < 1e-6);
  }
  assert.strictEqual(M.timelineTimeAtX(-50, 800, 14000), 0);
  assert.strictEqual(M.timelineTimeAtX(99999, 800, 14000), 14000);
});

test('ruler interval adapts to zoom', () => {
  assert.strictEqual(M.rulerIntervalMs(14000, 800), 2000);   // ~57px/s -> 2s ticks
  assert.strictEqual(M.rulerIntervalMs(14000, 3200), 500);   // zoomed 4x
  assert.strictEqual(M.rulerIntervalMs(600000, 800), 60000); // 10min clip
});

test('loop range: selection, trim fallback, tiny range fallback', () => {
  assert.deepStrictEqual(M.normalizeLoopRange({ start: 2000, end: 9000 }, 0, 14000, 14000),
    { start: 2000, end: 9000 });
  assert.deepStrictEqual(M.normalizeLoopRange(null, 1500, 11000, 14000),
    { start: 1500, end: 11000 });
  assert.deepStrictEqual(M.normalizeLoopRange({ start: 5000, end: 5050 }, 1500, 11000, 14000),
    { start: 1500, end: 11000 });
  assert.deepStrictEqual(M.normalizeLoopRange({ start: -100, end: 99999 }, 0, 14000, 14000),
    { start: 0, end: 14000 });
});

test('loop wrap wraps overshoot, null before end', () => {
  const r = { start: 2000, end: 9000 };
  assert.strictEqual(M.loopWrapTime(8999, r), null);
  assert.strictEqual(M.loopWrapTime(9000, r), 2000);
  assert.strictEqual(M.loopWrapTime(9500, r), 2500);
  assert.strictEqual(M.loopWrapTime(2000 + 7000 * 3 + 100, r), 2100);
});

test('frame stepping snaps to 30fps grid, shift = 10 frames, clamps', () => {
  assert.strictEqual(M.frameStepTime(0, 1, 14000), 33);
  assert.strictEqual(M.frameStepTime(1000, 1, 14000), 1033);
  assert.strictEqual(M.frameStepTime(1000, -1, 14000), 967);
  assert.strictEqual(M.frameStepTime(1000, 10, 14000), 1333);
  assert.strictEqual(M.frameStepTime(100, -10, 14000), 0);
  assert.strictEqual(M.frameStepTime(13990, 10, 14000), 14000);
});

test('timecode mm:ss:ff at 30fps', () => {
  assert.strictEqual(M.formatTimecode(0), '00:00:00');
  assert.strictEqual(M.formatTimecode(1000), '00:01:00');
  assert.strictEqual(M.formatTimecode(3723), '00:03:22');
  assert.strictEqual(M.formatTimecode(61500), '01:01:15');
});

test('positions normalize/clamp, invalid -> null, snap guides', () => {
  assert.deepStrictEqual(M.normalizePosition({ x: 0.2, y: 1.4 }), { x: 0.2, y: 1 });
  assert.strictEqual(M.normalizePosition(null), null);
  assert.strictEqual(M.normalizePosition({ x: 'a', y: 0.5 }), null);
  assert.deepStrictEqual(M.snapPositionValue(0.505, [0.5]), { value: 0.5, guide: 0.5 });
  assert.deepStrictEqual(M.snapPositionValue(0.7, [0.5]), { value: 0.7, guide: null });
  assert.strictEqual(M.snapPositionValue(0.91, [0.08, 0.5, 0.92]).value, 0.92);
});

test('optional webcam error notes are clear and non-blocking', () => {
  assert.match(M.cameraErrorNote({ name: 'NotAllowedError' }), /permission denied.*without/i);
  assert.match(M.cameraErrorNote({ name: 'NotFoundError' }), /No camera found.*without/i);
  assert.match(M.cameraErrorNote({ name: 'NotReadableError' }), /busy.*without/i);
  assert.match(M.cameraErrorNote(new Error('x')), /unavailable.*without/i);
  assert.match(M.cameraErrorNote(null), /without/i);
});

test('presets capture caption + webcam positions, old presets load', () => {
  const look = Presets.capture({
    captionPosition: { x: 0.3, y: 0.4 }, camPosition: { x: 0.85, y: 0.15 },
    camCorner: 'tr', camScale: 1.3, faceOn: true, captionPos: 'center',
  });
  assert.deepStrictEqual(look.captionPosition, { x: 0.3, y: 0.4 });
  assert.deepStrictEqual(look.camPosition, { x: 0.85, y: 0.15 });
  assert.strictEqual(look.camCorner, 'tr');
  assert.strictEqual(look.camScale, 1.3);
  const old = Presets.normalizeLook({ format: '16:9' });
  assert.strictEqual(old.captionPosition, null);
  assert.strictEqual(old.camPosition, null);
  assert.strictEqual(old.camCorner, 'br');
  const reel = Presets.builtins().find((p) => p.id === 'builtin-reel');
  assert.deepStrictEqual(reel.look.captionPosition, { x: 0.5, y: 0.9 });
});
