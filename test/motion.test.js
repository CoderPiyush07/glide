const { test } = require('node:test');
const assert = require('node:assert');
const M = require('../src/motion.js');

test('easing is 0..1, monotonic, flat at ends', () => {
  assert.equal(M.easeInOut(0), 0);
  assert.equal(M.easeInOut(1), 1);
  assert.ok(Math.abs(M.easeInOut(0.5) - 0.5) < 1e-9);
  let prev = -1;
  for (let i = 0; i <= 20; i++) { const v = M.easeInOut(i / 20); assert.ok(v >= prev); prev = v; }
  // near-zero slope at start/end (no jerk)
  assert.ok(M.easeInOut(0.02) < 0.001);
  assert.ok(1 - M.easeInOut(0.98) < 0.001);
});

test('single click makes one segment, zoomed at click time', () => {
  const segs = M.buildZoomSegments([{ t: 5000, x: 0.7, y: 0.3 }], 20000);
  assert.equal(segs.length, 1);
  const at = M.zoomAt(segs, 5000);
  assert.ok(at.scale > 1.6, `scale at click ${at.scale}`);
  assert.ok(Math.abs(at.x - 0.7) < 0.05);
  assert.ok(Math.abs(M.zoomAt(segs, 1000).scale - 1) < 0.01);
  assert.ok(Math.abs(M.zoomAt(segs, 19000).scale - 1) < 0.01);
});

test('close clicks merge into one zoom, far clicks do not', () => {
  const close = M.buildZoomSegments([
    { t: 3000, x: 0.5, y: 0.5 }, { t: 3800, x: 0.55, y: 0.52 }, { t: 4600, x: 0.52, y: 0.48 },
  ], 20000);
  assert.equal(close.length, 1);
  assert.equal(close[0].clicks.length, 3);
  const far = M.buildZoomSegments([
    { t: 3000, x: 0.2, y: 0.2 }, { t: 12000, x: 0.8, y: 0.8 },
  ], 20000);
  assert.equal(far.length, 2);
});

test('rapid far-apart clicks do not thrash zoom out/in', () => {
  // Two clicks 2.2s apart at opposite corners: gap after hold < minGap -> merged drift.
  const segs = M.buildZoomSegments([
    { t: 3000, x: 0.15, y: 0.2 }, { t: 5200, x: 0.85, y: 0.8 },
  ], 20000);
  assert.equal(segs.length, 1);
  // Scale never returns to 1 between the clicks.
  for (let t = 3000; t <= 5200; t += 100) assert.ok(M.zoomAt(segs, t).scale > 1.3, `t=${t}`);
  // Focus ends at the achievable crop center nearest the second click
  // (edge clicks cannot be centered; crop clamps at the source edge).
  const end = M.zoomAt(segs, 5600);
  const crop = M.cropRect(end, 16 / 9, 16 / 9);
  assert.ok(crop.x + crop.w / 2 > 0.65 && crop.y + crop.h / 2 > 0.6,
    `crop center ${crop.x + crop.w / 2},${crop.y + crop.h / 2}`);
});

test('focus clamped away from edges, crop never leaves source', () => {
  const segs = M.buildZoomSegments([{ t: 4000, x: 0.99, y: 0.01 }], 15000, { zoom: 2.4 });
  assert.ok(segs[0].x <= 0.80 && segs[0].y >= 0.20);
  for (const aspect of [16 / 9, 9 / 16, 1]) {
    for (let t = 0; t <= 15000; t += 137) {
      const z = M.zoomAt(segs, t);
      const c = M.cropRect(z, 16 / 9, aspect);
      assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1.0001 && c.y + c.h <= 1.0001, `t=${t} aspect=${aspect}`);
      assert.ok(c.w > 0 && c.h > 0);
    }
  }
});

test('zoom scale is continuous (no jumps)', () => {
  const segs = M.buildZoomSegments([
    { t: 3000, x: 0.3, y: 0.4 }, { t: 9000, x: 0.7, y: 0.6 }, { t: 14000, x: 0.5, y: 0.5 },
  ], 20000);
  let prev = M.zoomAt(segs, 0).scale;
  for (let t = 16; t <= 20000; t += 16) {
    const s = M.zoomAt(segs, t).scale;
    assert.ok(Math.abs(s - prev) < 0.05, `jump at ${t}: ${prev} -> ${s}`);
    prev = s;
  }
});

test('cursor smoothing reduces jitter and keeps endpoints sane', () => {
  const samples = [];
  for (let i = 0; i <= 120; i++) {
    const t = i * 16;
    samples.push({ t, x: 0.2 + 0.005 * t / 16 + (i % 2 ? 0.02 : -0.02), y: 0.5 + (i % 2 ? 0.015 : -0.015) });
  }
  const sm = M.smoothCursor(samples, 65);
  const jitter = (arr) => arr.reduce((s, p, i) => i ? s + Math.abs(p.y - arr[i - 1].y) : s, 0);
  assert.ok(jitter(sm) < jitter(samples) * 0.4, `${jitter(sm)} vs ${jitter(samples)}`);
  assert.ok(Math.abs(sm[sm.length - 1].x - samples[samples.length - 1].x) < 0.03);
});

test('cursorAt interpolates and clamps', () => {
  const s = [{ t: 0, x: 0, y: 0 }, { t: 1000, x: 1, y: 0.5 }];
  assert.deepEqual(M.cursorAt(s, -100), { x: 0, y: 0 });
  assert.deepEqual(M.cursorAt(s, 5000), { x: 1, y: 0.5 });
  const mid = M.cursorAt(s, 500);
  assert.ok(Math.abs(mid.x - 0.5) < 1e-9 && Math.abs(mid.y - 0.25) < 1e-9);
  assert.equal(M.cursorAt([], 0), null);
});

test('empty clicks -> no segments, flat zoom', () => {
  assert.deepEqual(M.buildZoomSegments([], 10000), []);
  assert.equal(M.zoomAt([], 5000).scale, 1);
});
