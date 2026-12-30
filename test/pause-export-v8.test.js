const { test } = require('node:test');
const assert = require('node:assert');
const { createPauseClock, adjustSamples } = require('../src/pause-clock.js');
const E = require('../src/export-options.js');

// ---------- pause clock ----------

test('no pauses: elapsed and mapEpoch are plain offsets from start', () => {
  const c = createPauseClock(10000);
  assert.equal(c.isPaused(), false);
  assert.equal(c.elapsedMs(10000), 0);
  assert.equal(c.elapsedMs(13500), 3500);
  assert.equal(c.mapEpoch(13500), 3500);
  assert.equal(c.mapEpoch(10000), 0);
  assert.equal(c.mapEpoch(9000), 0); // before start clamps to 0
  assert.equal(c.pausedTotalMs(99999), 0);
  assert.equal(c.wasPaused(12000), false);
  assert.deepEqual(c.intervals(), []);
});

test('single pause is excluded from elapsed, mapEpoch and pausedTotalMs', () => {
  const c = createPauseClock(0);
  c.pause(2000);
  assert.equal(c.isPaused(), true);
  // frozen while paused, however far wall-clock runs
  assert.equal(c.elapsedMs(2000), 2000);
  assert.equal(c.elapsedMs(5000), 2000);
  assert.equal(c.elapsedMs(60000), 2000);
  assert.equal(c.pausedTotalMs(5000), 3000);
  c.resume(5000);
  assert.equal(c.isPaused(), false);
  assert.equal(c.pausedTotalMs(9000), 3000);
  assert.equal(c.elapsedMs(9000), 6000); // 9000 wall - 3000 paused
  assert.equal(c.mapEpoch(9000), 6000);
  assert.equal(c.mapEpoch(6000), 3000);
  assert.deepEqual(c.intervals(), [{ start: 2000, end: 5000 }]);
});

test('times during a pause map to the pause-start elapsed (frozen)', () => {
  const c = createPauseClock(1000);
  c.pause(3000); // elapsed 2000 at pause
  c.resume(8000);
  assert.equal(c.mapEpoch(3000), 2000);
  assert.equal(c.mapEpoch(4500), 2000);
  assert.equal(c.mapEpoch(7999), 2000);
  assert.equal(c.mapEpoch(8000), 2000); // resume instant, still 2000
  assert.equal(c.mapEpoch(9000), 3000);
  // same while the pause is still open
  const open = createPauseClock(1000);
  open.pause(3000);
  assert.equal(open.mapEpoch(999999), 2000);
});

test('multiple pauses accumulate; mapping stays monotonic across them', () => {
  const c = createPauseClock(0);
  c.pause(1000); c.resume(3000); // 2000 paused
  c.pause(5000); c.resume(5500); // 500 paused
  c.pause(9000); c.resume(14000); // 5000 paused
  assert.equal(c.pausedTotalMs(20000), 7500);
  assert.equal(c.elapsedMs(20000), 12500);
  assert.equal(c.mapEpoch(500), 500);
  assert.equal(c.mapEpoch(2000), 1000); // inside pause 1 -> frozen at 1000
  assert.equal(c.mapEpoch(4000), 2000);
  assert.equal(c.mapEpoch(5250), 3000); // inside pause 2 -> frozen at 3000
  assert.equal(c.mapEpoch(6000), 3500);
  assert.equal(c.mapEpoch(12000), 6500); // inside pause 3 -> frozen at 6500
  assert.equal(c.mapEpoch(15000), 7500);
  let prev = -1;
  for (let t = 0; t <= 20000; t += 137) {
    const m = c.mapEpoch(t);
    assert.ok(m >= prev, `mapEpoch(${t})=${m} went backwards from ${prev}`);
    prev = m;
  }
  assert.deepEqual(c.intervals(), [
    { start: 1000, end: 3000 },
    { start: 5000, end: 5500 },
    { start: 9000, end: 14000 },
  ]);
});

test('double pause / double resume are no-ops', () => {
  const c = createPauseClock(0);
  assert.equal(c.resume(100), false); // resume while live
  assert.equal(c.pause(1000), true);
  assert.equal(c.pause(2000), false); // already paused, start unchanged
  assert.equal(c.elapsedMs(4000), 1000);
  assert.equal(c.resume(4000), true);
  assert.equal(c.resume(5000), false);
  assert.deepEqual(c.intervals(), [{ start: 1000, end: 4000 }]);
  assert.equal(c.elapsedMs(6000), 3000);
});

test('wasPaused is half-open: pause instant in, resume instant out', () => {
  const c = createPauseClock(0);
  c.pause(2000); c.resume(5000);
  assert.equal(c.wasPaused(1999), false);
  assert.equal(c.wasPaused(2000), true);
  assert.equal(c.wasPaused(4999), true);
  assert.equal(c.wasPaused(5000), false);
  // open pause covers everything from its start on
  c.pause(7000);
  assert.equal(c.wasPaused(6999), false);
  assert.equal(c.wasPaused(7000), true);
  assert.equal(c.wasPaused(10 ** 9), true);
});

test('intervals() is a copy, open pause has end null', () => {
  const c = createPauseClock(0);
  c.pause(1000); c.resume(2000);
  c.pause(3000);
  const iv = c.intervals();
  assert.deepEqual(iv, [{ start: 1000, end: 2000 }, { start: 3000, end: null }]);
  iv[0].start = -999;
  iv.push({ start: 0, end: 1 });
  assert.deepEqual(c.intervals(), [{ start: 1000, end: 2000 }, { start: 3000, end: null }]);
});

test('pausedTotalMs(now) only counts paused time up to now', () => {
  const c = createPauseClock(0);
  c.pause(2000); c.resume(5000);
  assert.equal(c.pausedTotalMs(1000), 0); // before the pause
  assert.equal(c.pausedTotalMs(3500), 1500); // mid-pause
  assert.equal(c.pausedTotalMs(9000), 3000);
  assert.equal(c.elapsedMs(3500), 2000);
});

test('adjustSamples maps t, drops paused samples, keeps other fields, no mutation', () => {
  const c = createPauseClock(10000);
  c.pause(12000); c.resume(17000); // 5s pause, elapsed frozen at 2000
  const samples = [
    { t: 10000, x: 0.1, kind: 'move' },
    { t: 11500, x: 0.2, kind: 'move' },
    { t: 12000, x: 0.3, kind: 'click' }, // pause instant: dropped
    { t: 15000, x: 0.4, kind: 'move' }, // during pause: dropped
    { t: 17000, x: 0.5, kind: 'move' }, // resume instant: kept, t=2000
    { t: 19500, x: 0.6, kind: 'click' },
  ];
  const out = adjustSamples(samples, c);
  assert.deepEqual(out, [
    { t: 0, x: 0.1, kind: 'move' },
    { t: 1500, x: 0.2, kind: 'move' },
    { t: 2000, x: 0.5, kind: 'move' },
    { t: 4500, x: 0.6, kind: 'click' },
  ]);
  // input untouched, output entries are copies
  assert.equal(samples[5].t, 19500);
  assert.notEqual(out[0], samples[0]);
  assert.deepEqual(adjustSamples([], c), []);
  assert.throws(() => adjustSamples('nope', c), TypeError);
  assert.throws(() => adjustSamples([{ x: 1 }], c), TypeError);
});

test('adjustSamples drops samples in a still-open pause', () => {
  const c = createPauseClock(0);
  c.pause(1000);
  const out = adjustSamples([{ t: 500 }, { t: 1000 }, { t: 5000 }], c);
  assert.deepEqual(out, [{ t: 500 }]);
});

test('invalid clock inputs throw', () => {
  assert.throws(() => createPauseClock(NaN), TypeError);
  const c = createPauseClock(0);
  assert.throws(() => c.pause(Infinity), TypeError);
  assert.throws(() => c.mapEpoch('soon'), TypeError);
});

// ---------- export options ----------

test('option constants', () => {
  assert.deepEqual(E.EXPORT_QUALITIES, ['720', '1080', 'source']);
  assert.deepEqual(E.EXPORT_FPS, [24, 30, 60]);
  assert.deepEqual(E.GIF_FPS, [12, 15, 20]);
  assert.deepEqual(E.GIF_WIDTHS, [480, 640, 800]);
});

test('exportDimensions fixed qualities, all format combos', () => {
  const expected = {
    '16:9': { '720': [1280, 720], '1080': [1920, 1080] },
    '9:16': { '720': [720, 1280], '1080': [1080, 1920] },
    '1:1': { '720': [720, 720], '1080': [1080, 1080] },
  };
  for (const format of Object.keys(expected)) {
    for (const quality of ['720', '1080']) {
      const [w, h] = expected[format][quality];
      // source size is irrelevant for fixed qualities
      assert.deepEqual(E.exportDimensions(format, quality, 3840, 2160), { width: w, height: h });
      assert.deepEqual(E.exportDimensions(format, quality), { width: w, height: h });
    }
  }
  // numeric / p-suffixed quality spellings accepted
  assert.deepEqual(E.exportDimensions('16:9', 1080), { width: 1920, height: 1080 });
  assert.deepEqual(E.exportDimensions('16:9', '720p'), { width: 1280, height: 720 });
});

test('exportDimensions source: long edge from source, capped 2560, even', () => {
  // 1080p source in every format
  assert.deepEqual(E.exportDimensions('16:9', 'source', 1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(E.exportDimensions('9:16', 'source', 1920, 1080), { width: 1080, height: 1920 });
  assert.deepEqual(E.exportDimensions('1:1', 'source', 1920, 1080), { width: 1920, height: 1920 });
  // portrait source: long edge is its height
  assert.deepEqual(E.exportDimensions('9:16', 'source', 1080, 1920), { width: 1080, height: 1920 });
  assert.deepEqual(E.exportDimensions('16:9', 'source', 1080, 1920), { width: 1920, height: 1080 });
  // 4K source caps at 2560 long edge
  assert.deepEqual(E.exportDimensions('16:9', 'source', 3840, 2160), { width: 2560, height: 1440 });
  assert.deepEqual(E.exportDimensions('9:16', 'source', 3840, 2160), { width: 1440, height: 2560 });
  assert.deepEqual(E.exportDimensions('1:1', 'source', 3840, 2160), { width: 2560, height: 2560 });
  // odd source dims round to even, aspect preserved
  assert.deepEqual(E.exportDimensions('16:9', 'source', 1366, 768), { width: 1366, height: 768 });
  const odd = E.exportDimensions('16:9', 'source', 1365, 767);
  assert.equal(odd.width % 2, 0);
  assert.equal(odd.height % 2, 0);
  assert.ok(Math.abs(odd.width / odd.height - 16 / 9) < 0.01);
  // small source stays small (no upscale to 720)
  assert.deepEqual(E.exportDimensions('16:9', 'source', 640, 360), { width: 640, height: 360 });
});

test('exportDimensions rejects bad format / quality / source', () => {
  assert.throws(() => E.exportDimensions('4:3', '720'), RangeError);
  assert.throws(() => E.exportDimensions('16:9', '4k'), RangeError);
  assert.throws(() => E.exportDimensions('16:9', 'source'), TypeError);
  assert.throws(() => E.exportDimensions('16:9', 'source', 0, 1080), TypeError);
  assert.throws(() => E.exportDimensions('16:9', 'source', 1920, NaN), TypeError);
});

test('bitrateFor: ~0.14 bpp, integer Mbps, clamped 4..32', () => {
  assert.equal(E.bitrateFor(1920, 1080, 30), 9); // 8.71 -> 9
  assert.equal(E.bitrateFor(1920, 1080, 60), 17); // 17.42 -> 17
  assert.equal(E.bitrateFor(1280, 720, 30), 4); // 3.87 -> floor clamp
  assert.equal(E.bitrateFor(720, 720, 24), 4);
  assert.equal(E.bitrateFor(3840, 2160, 60), 32); // 69.7 -> cap
  assert.equal(E.bitrateFor(2560, 1440, 60), 31);
  assert.equal(E.bitrateFor(1920, 1080), 9); // fps defaults to 30
  assert.throws(() => E.bitrateFor(0, 1080, 30), TypeError);
  assert.throws(() => E.bitrateFor(1920, 1080, 0), TypeError);
});

test('bitrateFor is monotonic in pixels and fps, always int in 4..32', () => {
  const sizes = [[640, 360], [1280, 720], [1920, 1080], [2560, 1440], [3840, 2160]];
  for (const fps of E.EXPORT_FPS) {
    let prev = 0;
    for (const [w, h] of sizes) {
      const b = E.bitrateFor(w, h, fps);
      assert.ok(Number.isInteger(b) && b >= 4 && b <= 32, `${w}x${h}@${fps} -> ${b}`);
      assert.ok(b >= prev, `bitrate dropped at ${w}x${h}@${fps}: ${prev} -> ${b}`);
      prev = b;
    }
  }
  for (const [w, h] of sizes) {
    const byFps = E.EXPORT_FPS.map((fps) => E.bitrateFor(w, h, fps));
    assert.ok(byFps[0] <= byFps[1] && byFps[1] <= byFps[2], `${w}x${h}: ${byFps}`);
  }
  // strictly increasing where neither clamp bites
  assert.ok(E.bitrateFor(1920, 1080, 60) > E.bitrateFor(1920, 1080, 30));
  assert.ok(E.bitrateFor(2560, 1440, 30) > E.bitrateFor(1920, 1080, 30));
});

test('gifDimensions for every format and GIF width', () => {
  const expected = {
    '16:9': { 480: 270, 640: 360, 800: 450 },
    '9:16': { 480: 854, 640: 1138, 800: 1422 }, // even-rounded
    '1:1': { 480: 480, 640: 640, 800: 800 },
  };
  for (const format of Object.keys(expected)) {
    for (const width of E.GIF_WIDTHS) {
      assert.deepEqual(
        E.gifDimensions(format, width),
        { width, height: expected[format][width] },
        `${format} @ ${width}`
      );
    }
  }
  assert.throws(() => E.gifDimensions('4:3', 480), RangeError);
  assert.throws(() => E.gifDimensions('16:9', 0), TypeError);
});

test('etaMs: steady-rate estimate, null without signal, 0 when done', () => {
  assert.equal(E.etaMs(10000, 0.25), 30000);
  assert.equal(E.etaMs(10000, 0.5), 10000);
  assert.equal(E.etaMs(9000, 0.9), 1000);
  assert.equal(E.etaMs(3000, 1 / 3), 6000);
  assert.equal(E.etaMs(0, 0.5), 0);
  assert.equal(E.etaMs(10000, 1), 0);
  assert.equal(E.etaMs(10000, 1.5), 0); // over-complete clamps
  assert.equal(E.etaMs(10000, 0), null);
  assert.equal(E.etaMs(10000, -0.2), null);
  assert.equal(E.etaMs(10000, NaN), null);
  assert.equal(E.etaMs(NaN, 0.5), null);
  assert.equal(E.etaMs(-5, 0.5), null);
  // shrinking as progress advances at a steady rate (10s total job)
  let prev = Infinity;
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const eta = E.etaMs(10000 * f, f);
    assert.equal(eta, Math.round(10000 * (1 - f)));
    assert.ok(eta < prev);
    prev = eta;
  }
});
