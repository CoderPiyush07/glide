'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/motion');

test('explicit zoom focus wins exactly over framing pull/look-ahead', () => {
  const clicks = [{ t: 5000, x: 0.2, y: 0.8, focusX: 0.72, focusY: 0.31, zoomOverride: 2 }];
  const seg = M.buildZoomSegments(clicks, 14000, { zoom: 1.8 })[0];
  assert.ok(Math.abs(seg.x - 0.72) < 1e-9, `x=${seg.x}`);
  assert.ok(Math.abs(seg.y - 0.31) < 1e-9, `y=${seg.y}`);
  const at = M.zoomAt([seg], 5000);
  assert.ok(at.scale > 1.8, `scale=${at.scale}`);
  assert.ok(Math.abs(at.x - 0.72) < 0.03, `zoomAt x=${at.x}`);
});

test('disabled zoom stays as a block but never zooms; re-enable restores', () => {
  const clicks = [
    { t: 3000, x: 0.4, y: 0.4, disabled: true },
    { t: 10000, x: 0.6, y: 0.6 },
  ];
  const segs = M.buildZoomSegments(clicks, 16000, { zoom: 1.8 });
  assert.strictEqual(segs.length, 2);
  assert.strictEqual(segs[0].disabled, true);
  assert.ok(M.zoomAt(segs, 3000).scale < 1.05, 'disabled zoom must not scale');
  assert.ok(M.zoomAt(segs, 10000).scale > 1.5, 'enabled zoom still scales');
  clicks[0].disabled = false;
  const again = M.buildZoomSegments(clicks, 16000, { zoom: 1.8 });
  assert.ok(M.zoomAt(again, 3000).scale > 1.5, 're-enabled zoom scales again');
});

test('splitSegment: halves keep fields, edge splits rejected', () => {
  const seg = { id: 7, start: 1000, end: 9000, enabled: true, camScale: 1.3, camCorner: 'tl', speed: 2 };
  const parts = M.splitSegment(seg, 5000, 300);
  assert.strictEqual(parts.length, 2);
  assert.deepStrictEqual([parts[0].start, parts[0].end, parts[1].start, parts[1].end], [1000, 5000, 5000, 9000]);
  assert.strictEqual(parts[1].camScale, 1.3);
  assert.strictEqual(parts[1].camCorner, 'tl');
  assert.strictEqual(parts[0].speed, 2);
  assert.strictEqual(M.splitSegment(seg, 1100, 300), null);
  assert.strictEqual(M.splitSegment(seg, 8900, 300), null);
  // Visibility follows the halves independently.
  parts[1].enabled = false;
  assert.strictEqual(M.segmentVisibleAt(parts, 3000), true);
  assert.strictEqual(M.segmentVisibleAt(parts, 7000), false);
});

test('snapTime: nearest point within threshold only', () => {
  assert.strictEqual(M.snapTime(5050, [0, 5000, 9000], 120), 5000);
  assert.strictEqual(M.snapTime(5300, [0, 5000, 9000], 120), 5300);
  assert.strictEqual(M.snapTime(5000, [], 120), 5000);
  assert.strictEqual(M.snapTime(5000, [null, undefined, NaN], 120), 5000);
});

test('cameraSegmentAt: per-segment size/corner, later wins, disabled skipped', () => {
  const segs = [
    { start: 0, end: 6000, enabled: true, camScale: 1, camCorner: 'br' },
    { start: 4000, end: 9000, enabled: true, camScale: 1.4, camCorner: 'tl' },
    { start: 9000, end: 12000, enabled: false, camScale: 0.7, camCorner: 'tr' },
  ];
  assert.strictEqual(M.cameraSegmentAt(segs, 2000).camCorner, 'br');
  assert.strictEqual(M.cameraSegmentAt(segs, 5000).camScale, 1.4);
  assert.strictEqual(M.cameraSegmentAt(segs, 10000), null);
});

test('reset snapshot: clone is independent, equality ignores selection', () => {
  const defaults = {
    clicks: [{ t: 3000, x: 0.4, y: 0.4 }],
    trimStart: 0, trimEnd: 14000, speedSegments: [],
    cameraSegments: [{ id: 1, start: 0, end: 14000, enabled: true }],
    padding: 18, bg: 0, selZoomT: null, selectedKind: null,
  };
  const snap = M.cloneSnapshot(defaults);
  // Simulate edits after capture.
  defaults.clicks[0].t = 6000;
  defaults.clicks[0].focusX = 0.9;
  defaults.trimStart = 2000;
  defaults.speedSegments.push({ start: 1000, end: 3000, speed: 2 });
  assert.strictEqual(snap.clicks[0].t, 3000, 'snapshot must not see later edits');
  assert.strictEqual(snap.trimStart, 0);
  assert.strictEqual(M.snapshotsEqual(defaults, snap, ['selZoomT', 'selectedKind']), false);
  // Restoring the snapshot reproduces the original auto-made timeline.
  const restored = M.cloneSnapshot(snap);
  restored.selZoomT = 3000; restored.selectedKind = 'zoom';
  assert.strictEqual(M.snapshotsEqual(restored, snap, ['selZoomT', 'selectedKind']), true);
});
