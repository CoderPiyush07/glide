const { test } = require('node:test');
const assert = require('node:assert');
const M = require('../src/motion.js');

// Zoom arrival = first t where scale >=95% of plateau AND focus within 2%.
function arrivalErr(clicks, duration, click, samples) {
  const segs = M.buildZoomSegments(clicks, duration, { zoom: 1.8, samples });
  let plateau = 1;
  for (let t = click.t; t <= click.t + 900; t += 8) plateau = Math.max(plateau, M.zoomAt(segs, t).scale);
  const thresh = 1 + 0.95 * (plateau - 1);
  for (let t = Math.max(0, click.t - 1600); t <= click.t + 1600; t += 4) {
    const z = M.zoomAt(segs, t);
    if (z.scale < thresh) continue;
    const vis = 1 / z.scale;
    const ix = Math.min(1 - vis / 2, Math.max(vis / 2, click.x));
    const iy = Math.min(1 - vis / 2, Math.max(vis / 2, click.y));
    if (Math.hypot(z.x - ix, (z.y - iy) * 9 / 16) <= 0.02) return t - click.t;
  }
  return null;
}

test('zoom timing: arrived within ~60ms of click (not after)', () => {
  const single = [{ t: 5000, x: 0.7, y: 0.3 }];
  const err = arrivalErr(single, 12000, single[0]);
  assert.ok(Math.abs(err) <= 60, `single arrival err ${err}ms`);
  const rapid = [
    { t: 3000, x: 0.15, y: 0.2 }, { t: 5200, x: 0.85, y: 0.8 },
    { t: 7400, x: 0.2, y: 0.75 }, { t: 9600, x: 0.8, y: 0.25 },
  ];
  for (const c of rapid.slice(1)) {
    const e = arrivalErr(rapid, 16000, c);
    assert.ok(e != null && e <= 80, `rapid click ${c.t} arrival err ${e}ms`);
  }
});

test('focus error at click moment < 2.5% of frame width', () => {
  const clicks = [{ t: 4000, x: 0.98, y: 0.02 }, { t: 9000, x: 0.02, y: 0.98 }];
  const segs = M.buildZoomSegments(clicks, 15000, { zoom: 1.8 });
  for (const c of clicks) {
    const z = M.zoomAt(segs, c.t);
    const vis = 1 / z.scale;
    const ix = Math.min(1 - vis / 2, Math.max(vis / 2, c.x));
    const iy = Math.min(1 - vis / 2, Math.max(vis / 2, c.y));
    assert.ok(Math.hypot(z.x - ix, (z.y - iy) * 9 / 16) < 0.025, `click ${c.t}`);
    assert.ok(z.scale > 1.6, `scale at click ${z.scale}`);
  }
});

test('spring track deterministic + velocity continuous across retargets', () => {
  const clicks = [{ t: 3000, x: 0.2, y: 0.3 }, { t: 4300, x: 0.85, y: 0.7 }, { t: 5600, x: 0.3, y: 0.8 }];
  const a = M.buildZoomSegments(clicks, 12000, { zoom: 1.8 });
  const b = M.buildZoomSegments(clicks, 12000, { zoom: 1.8 });
  assert.deepEqual(a[0].track, b[0].track); // scrub/export == preview
  let prevV = null, maxPop = 0;
  for (let t = 0; t <= 12000; t += 1000 / 60) {
    const v = M.zoomAt(a, t).vs;
    if (prevV != null) maxPop = Math.max(maxPop, Math.abs(v - prevV));
    prevV = v;
  }
  assert.ok(maxPop < 0.25, `scale velocity pop ${maxPop}`);
});

test('click spam collapses to one zoom; adaptive zoom far < near', () => {
  const spam = Array.from({ length: 8 }, (_, i) => ({ t: 3000 + i * 350, x: 0.55, y: 0.5 }));
  assert.equal(M.buildZoomSegments(spam, 12000).length, 1);
  const near = M.adaptiveZoom(1.8, { travel: 0.05, dwell: 0.9 });
  const far = M.adaptiveZoom(1.8, { travel: 0.9, dwell: 0.2 });
  assert.ok(far < near, `${far} !< ${near}`);
});

test('cursor smoothing zero-lag: ramp lag < 10ms, slow error < 4px mean', () => {
  const ramp = [];
  for (let t = 0; t <= 2000; t += 16) ramp.push({ t, x: 0.2 + 0.4 * Math.min(1, t / 1500), y: 0.5 });
  const sm = M.smoothCursor(ramp, 65);
  const mid = sm[Math.floor(sm.length / 2)];
  const lagMs = Math.abs((0.2 + 0.4 * (mid.t / 1500)) - mid.x) / (0.4 / 1500);
  assert.ok(lagMs < 10, `lag ${lagMs}ms`);
  // Slow move with jitter vs ground truth, px at 1920 wide.
  let seed = 5; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
  const raw = [], truth = [];
  for (let t = 0; t <= 3600; t += 16) {
    const k = Math.min(1, t / 3000), e = k * k * (3 - 2 * k);
    const p = { t, x: 0.3 + 0.25 * e, y: 0.5 };
    truth.push(p); raw.push({ t, x: p.x + rnd() * 0.0016, y: p.y + rnd() * 0.0016 });
  }
  const sm2 = M.smoothCursor(raw, 65);
  const meanErr = truth.reduce((s, p) => {
    const d = M.cursorAt(sm2, p.t);
    return s + Math.hypot((d.x - p.x) * 1920, (d.y - p.y) * 1080);
  }, 0) / truth.length;
  assert.ok(meanErr < 4, `slow cursor mean err ${meanErr}px`);
});

test('cursor snaps to exact click point at click time', () => {
  const raw = [];
  for (let t = 0; t <= 2000; t += 16) raw.push({ t, x: 0.2 + 0.5 * Math.min(1, t / 900), y: 0.4 });
  const click = { t: 1000, x: 0.7, y: 0.4 };
  const sm = M.smoothCursor(raw, 65, [click]);
  const at = M.cursorAt(sm, 1000);
  assert.ok(Math.hypot((at.x - 0.7) * 1920, (at.y - 0.4) * 1080) < 4, JSON.stringify(at));
});

test('extractClicks interpolates sub-sample timing/position', () => {
  const samples = [
    { t: 1000, x: 0.40, y: 0.50, down: false },
    { t: 1008, x: 0.42, y: 0.50, down: true },
    { t: 1016, x: 0.42, y: 0.50, down: true },
    { t: 1100, x: 0.42, y: 0.50, down: false },
  ];
  const clicks = M.extractClicks(samples);
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].t, 1004);
  assert.ok(Math.abs(clicks[0].x - 0.41) < 1e-9);
});

test('stagePoint hotspot mapping exact under zoom/pan/padding', () => {
  const zoom = { scale: 2, x: 0.7, y: 0.3 };
  const crop = M.cropRect(zoom, 16 / 9, 16 / 9);
  const p = M.stagePoint({ x: 0.7, y: 0.3 }, crop, 100, 60, 1080, 607.5);
  // Focus point maps to exact center of the padded video rect.
  assert.ok(Math.abs(p.x - (100 + 540)) < 0.01 && Math.abs(p.y - (60 + 303.75)) < 0.01, JSON.stringify(p));
  // Cursor counter-scaling + press animation sanity.
  assert.ok(M.cursorSize(28, 2) < 28 && M.cursorSize(28, 2) > 16);
  assert.equal(M.pressScale(-10), 1);
  assert.ok(M.pressScale(90) < 0.9);
  assert.ok(Math.abs(M.pressScale(420) - 1) < 0.03);
});

test('cursor mode: never redraw over a baked-in real cursor (two-cursor guard)', () => {
  assert.equal(M.decideCursorMode({ nativeCapture: true }), 'native');
  // Regression: Chromium may echo cursor:'never' from getSettings() while
  // still baking the real cursor in — that report must never enable redraw.
  assert.equal(M.decideCursorMode({ trackCursorSetting: 'never' }), 'single');
  assert.equal(M.decideCursorMode({ nativeCapture: false, trackCursorSetting: 'never' }), 'single');
  assert.equal(M.decideCursorMode({ nativeCapture: true, trackCursorSetting: 'never' }), 'native');
  assert.equal(M.decideCursorMode({ trackCursorSetting: 'always' }), 'single');
  assert.equal(M.decideCursorMode({ trackCursorSetting: 'motion' }), 'single');
  assert.equal(M.decideCursorMode({ trackCursorSetting: null }), 'single');
  assert.equal(M.decideCursorMode({}), 'single');
});
