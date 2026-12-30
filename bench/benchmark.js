// Glide motion benchmark: synthetic scenarios, numeric metrics.
// Usage: node bench/benchmark.js [path-to-motion.js]
// Metrics per scenario:
//  focusErr%   max |zoom focus - click| at click moments, % of frame width
//  maxJerk     max |d3(scale)/dt3| (1/s^3), sampled 240Hz
//  velPop      max change in scale velocity between adjacent 60fps frames (1/s)
//  panPop      max change in pan velocity between adjacent 60fps frames (frame/s)
//  zooms       zoom segment count
//  cursorLagMs effective lag of smoothed cursor on a constant-velocity move
//  flickKeep%  peak smoothed cursor speed / peak raw speed on a fast flick
'use strict';
const path = require('path');
const M = require(path.resolve(process.argv[2] || path.join(__dirname, '..', 'src', 'motion.js')));

const ease = (t) => t * t * (3 - 2 * t);
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };

// Cursor samples: glide between click points, dwell 300ms before each click.
function makeSamples(clicks, duration, start) {
  const keys = [[0, start.x, start.y]];
  let prev = start, prevT = 0;
  for (const c of clicks) {
    const arrive = Math.max(prevT + 200, c.t - 300);
    keys.push([arrive, c.x, c.y], [c.t + 250, c.x, c.y]);
    prev = c; prevT = c.t + 250;
  }
  keys.push([duration, prev.x + 0.03, prev.y + 0.02]);
  const posAt = (t) => {
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        const [t0, x0, y0] = keys[i - 1], [t1, x1, y1] = keys[i];
        const k = ease(Math.min(1, Math.max(0, (t - t0) / Math.max(1, t1 - t0))));
        return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k };
      }
    }
    const l = keys[keys.length - 1]; return { x: l[1], y: l[2] };
  };
  const out = [];
  for (let t = 0; t <= duration; t += 16) {
    const p = posAt(t);
    out.push({ t, x: p.x + rnd() * 0.0016, y: p.y + rnd() * 0.0016 });
  }
  return out;
}

const SCENARIOS = [
  { name: 'single click', duration: 12000, start: { x: 0.5, y: 0.55 },
    clicks: [{ t: 5000, x: 0.7, y: 0.3 }] },
  { name: 'rapid far clicks', duration: 16000, start: { x: 0.5, y: 0.5 },
    clicks: [{ t: 3000, x: 0.15, y: 0.2 }, { t: 5200, x: 0.85, y: 0.8 },
             { t: 7400, x: 0.2, y: 0.75 }, { t: 9600, x: 0.8, y: 0.25 }] },
  { name: 'click spam same spot', duration: 12000, start: { x: 0.4, y: 0.5 },
    clicks: Array.from({ length: 8 }, (_, i) => ({ t: 3000 + i * 350, x: 0.55, y: 0.5 })) },
  { name: 'edge/corner clicks', duration: 15000, start: { x: 0.5, y: 0.5 },
    clicks: [{ t: 4000, x: 0.98, y: 0.02 }, { t: 9000, x: 0.02, y: 0.98 }] },
  { name: 'slow precise', duration: 13000, start: { x: 0.42, y: 0.52 },
    clicks: [{ t: 4000, x: 0.45, y: 0.5 }, { t: 7500, x: 0.52, y: 0.48 }] },
  { name: 'fast flick + click', duration: 9000, start: { x: 0.15, y: 0.6 },
    clicks: [{ t: 2600, x: 0.85, y: 0.4 }] },
];

function scenarioMetrics(sc) {
  seed = 7;
  const samples = makeSamples(sc.clicks, sc.duration, sc.start);
  const segs = M.buildZoomSegments(sc.clicks, sc.duration, { zoom: 1.8, samples });
  // focus error at click moments (only clicks that got a zoom)
  let focusErr = 0, scaleAtClick = Infinity;
  for (const c of sc.clicks) {
    const z = M.zoomAt(segs, c.t);
    if (z.scale > 1.05) {
      // Ideal focus = click clamped to what the crop can actually center
      // (edge clicks physically cannot be centered; they sit near frame edge).
      const visW = 1 / z.scale, visH = 1 / z.scale;
      const ix = Math.min(1 - visW / 2, Math.max(visW / 2, c.x));
      const iy = Math.min(1 - visH / 2, Math.max(visH / 2, c.y));
      focusErr = Math.max(focusErr, Math.hypot(z.x - ix, (z.y - iy) * 9 / 16));
      scaleAtClick = Math.min(scaleAtClick, z.scale);
    }
  }
  // jerk + velocity pops at 240Hz / 60fps
  const dt = 1000 / 240;
  let prev = null, prevV = null, prevA = null, maxJerk = 0;
  let prev60 = null, prevV60 = null, velPop = 0, panPop = 0, prevPanV = null;
  for (let t = 0; t <= sc.duration; t += dt) {
    const z = M.zoomAt(segs, t);
    if (prev) {
      const v = (z.scale - prev.scale) / (dt / 1000);
      if (prevV != null) {
        const a = (v - prevV) / (dt / 1000);
        if (prevA != null) maxJerk = Math.max(maxJerk, Math.abs((a - prevA) / (dt / 1000)));
        prevA = a;
      }
      prevV = v;
    }
    prev = z;
    if (Math.round(t / dt) % 4 === 0) {
      if (prev60) {
        const v = (z.scale - prev60.scale) / (1 / 60);
        const pv = Math.hypot(z.x - prev60.x, z.y - prev60.y) / (1 / 60);
        if (prevV60 != null) velPop = Math.max(velPop, Math.abs(v - prevV60));
        if (prevPanV != null) panPop = Math.max(panPop, Math.abs(pv - prevPanV));
        prevV60 = v; prevPanV = pv;
      }
      prev60 = z;
    }
  }
  // Timing error: zoom arrival (95% of plateau scale) minus click time.
  // Negative = arrived early, positive = late (the "inaccurate" feel).
  let timingErrMs = null;
  sc.clicks.forEach((c, ci) => {
    let plateau = 1;
    for (let t = c.t; t <= Math.min(sc.duration, c.t + 900); t += 8)
      plateau = Math.max(plateau, M.zoomAt(segs, t).scale);
    if (plateau < 1.1) return;
    const thresh = 1 + 0.95 * (plateau - 1);
    const winStart = Math.max(0, c.t - 1600, ci ? sc.clicks[ci - 1].t + 100 : 0);
    const arrivedAt = (t) => {
      const z = M.zoomAt(segs, t);
      if (z.scale < thresh) return false;
      const visW = 1 / z.scale, visH = 1 / z.scale;
      const ix = Math.min(1 - visW / 2, Math.max(visW / 2, c.x));
      const iy = Math.min(1 - visH / 2, Math.max(visH / 2, c.y));
      return Math.hypot(z.x - ix, (z.y - iy) * 9 / 16) <= 0.02;
    };
    let err = null;
    if (arrivedAt(winStart)) err = 0; // already zoomed+focused (merged/spam)
    else {
      for (let t = winStart; t <= Math.min(sc.duration, c.t + 1600); t += 4) {
        if (arrivedAt(t)) { err = t - c.t; break; }
      }
    }
    if (err != null && (timingErrMs == null || Math.abs(err) > Math.abs(timingErrMs))) timingErrMs = err;
  });
  return {
    name: sc.name, zooms: segs.length, clicks: sc.clicks.length,
    timingErrMs,
    focusErrPct: +(focusErr * 100).toFixed(2),
    minScaleAtClick: scaleAtClick === Infinity ? null : +scaleAtClick.toFixed(2),
    maxJerk: Math.round(maxJerk), velPop: +velPop.toFixed(3), panPop: +panPop.toFixed(3),
  };
}

function cursorMetrics() {
  // Constant velocity ramp 0.2 -> 0.8 over 1.5s: lag = offset / speed.
  const ramp = [];
  for (let t = 0; t <= 2000; t += 16) ramp.push({ t, x: 0.2 + 0.4 * Math.min(1, t / 1500), y: 0.5 });
  const smRamp = M.smoothCursor(ramp, 65);
  const mid = smRamp[Math.floor(smRamp.length / 2)];
  const lagMs = Math.abs((0.2 + 0.4 * (mid.t / 1500)) - mid.x) / (0.4 / 1500);
  // Fast flick: 0.15 -> 0.85 in 280ms with ease-out, then dwell.
  const flick = [];
  for (let t = 0; t <= 1600; t += 16) {
    const k = Math.min(1, t / 280), e = 1 - Math.pow(1 - k, 3);
    flick.push({ t, x: 0.15 + 0.7 * e, y: 0.6 - 0.2 * e });
  }
  const smFlick = M.smoothCursor(flick, 65);
  const peak = (arr) => Math.max(...arr.slice(1).map((p, i) =>
    Math.hypot(p.x - arr[i].x, p.y - arr[i].y) / ((p.t - arr[i].t) / 1000)));
  const flickKeep = peak(smFlick) / peak(flick);
  // Jitter while still: RMS deviation from true point.
  seed = 99;
  const still = [];
  for (let t = 0; t <= 2000; t += 16) still.push({ t, x: 0.5 + rnd() * 0.004, y: 0.5 + rnd() * 0.004 });
  const smStill = M.smoothCursor(still, 65);
  const rms = (arr) => Math.sqrt(arr.reduce((s, p) => s + (p.x - 0.5) ** 2 + (p.y - 0.5) ** 2, 0) / arr.length);
  // Drawn-vs-true cursor error in px at 1920x1080, jittered 60Hz samples
  // vs jitter-free ground truth, slow / fast / edge paths.
  const errPx = (truthFn, dur, clicks) => {
    seed = 1234;
    const raw = [], truth = [];
    for (let t = 0; t <= dur; t += 16) {
      const p = truthFn(t);
      truth.push({ t, x: p.x, y: p.y });
      raw.push({ t, x: p.x + rnd() * 0.0016, y: p.y + rnd() * 0.0016 });
    }
    const sm = M.smoothCursor(raw, 65, clicks);
    const errs = truth.map((p) => {
      const d = M.cursorAt(sm, p.t);
      return Math.hypot((d.x - p.x) * 1920, (d.y - p.y) * 1080);
    }).sort((a, b) => a - b);
    return {
      mean: +(errs.reduce((s, e) => s + e, 0) / errs.length).toFixed(1),
      p95: +errs[Math.floor(errs.length * 0.95)].toFixed(1),
      max: +errs[errs.length - 1].toFixed(1),
    };
  };
  const slow = errPx((t) => ({ x: 0.3 + 0.25 * ease(Math.min(1, t / 3000)), y: 0.5 + 0.08 * Math.sin(t / 700) }), 3600);
  const fast = errPx((t) => {
    const k = Math.min(1, Math.max(0, (t - 400) / 320)), e = 1 - Math.pow(1 - k, 3);
    return { x: 0.15 + 0.7 * e, y: 0.65 - 0.3 * e };
  }, 1600, [{ t: 780, x: 0.85, y: 0.35 }]);
  const edge = errPx((t) => ({ x: 0.55 + 0.43 * ease(Math.min(1, t / 1400)), y: 0.5 - 0.46 * ease(Math.min(1, t / 1400)) }), 2200);
  return {
    cursorErrPx: { slow, fast, edge },
    cursorLagMs: +lagMs.toFixed(1),
    flickKeepPct: Math.round(flickKeep * 100),
    stillJitterPct: +(rms(smStill) * 100).toFixed(3),
    stillJitterRawPct: +(rms(still) * 100).toFixed(3),
  };
}

const rows = SCENARIOS.map(scenarioMetrics);
const cursor = cursorMetrics();
console.log(JSON.stringify({ rows, cursor }, null, 1));
console.log('\nscenario               zooms timingErrMs focusErr% scale@click maxJerk velPop panPop');
for (const r of rows) {
  console.log(r.name.padEnd(22), String(r.zooms).padStart(5), String(r.timingErrMs).padStart(11), String(r.focusErrPct).padStart(9),
    String(r.minScaleAtClick).padStart(11), String(r.maxJerk).padStart(7),
    String(r.velPop).padStart(6), String(r.panPop).padStart(6));
}
console.log('cursor:', JSON.stringify(cursor));
