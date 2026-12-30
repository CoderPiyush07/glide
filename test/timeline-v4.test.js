'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/motion');

test('speedAt: segment wins, fallback outside, later segment wins overlap', () => {
  const segs = [{ start: 2000, end: 6000, speed: 2 }, { start: 4000, end: 5000, speed: 0.5 }];
  assert.strictEqual(M.speedAt(segs, 1000, 1), 1);
  assert.strictEqual(M.speedAt(segs, 3000, 1), 2);
  assert.strictEqual(M.speedAt(segs, 4500, 1), 0.5);
  assert.strictEqual(M.speedAt([], 0, 1.5), 1.5);
});

test('outputDurationMs: piecewise speed segment math', () => {
  // 10s clip, 2-6s at 2x => 2 + 2 + 4 = 8s out.
  assert.strictEqual(M.outputDurationMs(0, 10000, [{ start: 2000, end: 6000, speed: 2 }], 1), 8000);
  // Trim inside segment + global fallback 0.5.
  assert.strictEqual(M.outputDurationMs(3000, 5000, [{ start: 2000, end: 6000, speed: 2 }], 0.5), 1000);
  // No segments = old global behaviour.
  assert.strictEqual(M.outputDurationMs(1000, 9000, [], 2), 4000);
  assert.strictEqual(M.outputDurationMs(5000, 5000, [], 1), 0);
});

test('clampBlock: move/resize stays in duration with min length', () => {
  assert.deepStrictEqual(M.clampBlock(-500, 1500, 10000, 300), { start: 0, end: 1500 });
  assert.deepStrictEqual(M.clampBlock(9800, 12000, 10000, 300), { start: 9700, end: 10000 });
  const b = M.clampBlock(4000, 4100, 10000, 300);
  assert.ok(b.end - b.start >= 300);
});

test('segmentVisibleAt: camera segments enabled window only', () => {
  const segs = [{ start: 1000, end: 3000, enabled: true }, { start: 4000, end: 6000, enabled: false }];
  assert.strictEqual(M.segmentVisibleAt(segs, 2000), true);
  assert.strictEqual(M.segmentVisibleAt(segs, 3500), false);
  assert.strictEqual(M.segmentVisibleAt(segs, 5000), false);
  assert.strictEqual(M.segmentVisibleAt([], 0), false);
});

test('zoom lead/hold overrides from block edge drags', () => {
  const clicks = [{ t: 5000, x: 0.5, y: 0.5, leadMs: 400, holdEndMs: 9000 }];
  const segs = M.buildZoomSegments(clicks, 14000, { zoom: 1.8 });
  assert.strictEqual(segs.length, 1);
  assert.strictEqual(segs[0].start, 4600);
  assert.strictEqual(segs[0].holdEnd, 9000);
  assert.strictEqual(segs[0].end, 10400);
});

test('zoom block move: shifted click shifts segment', () => {
  const a = M.buildZoomSegments([{ t: 5000, x: 0.5, y: 0.5 }], 14000, {})[0];
  const b = M.buildZoomSegments([{ t: 7000, x: 0.5, y: 0.5 }], 14000, {})[0];
  assert.strictEqual(b.start - a.start, 2000);
  assert.strictEqual(b.holdEnd - a.holdEnd, 2000);
});
