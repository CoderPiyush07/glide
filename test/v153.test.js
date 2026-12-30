// v0.15.3: caption lane revert + lag/RAM optimization helpers.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Tracks = require('../src/tracks.js');
const Perf = require('../src/perf.js');

test('caption is not a track kind; old caption tracks dropped on load', () => {
  assert.ok(!Tracks.KINDS.includes('caption'));
  assert.strictEqual(Tracks.addTrack(Tracks.defaultTracks(), 'caption'), null);
  const loaded = Tracks.normalizeTracks([
    ...Tracks.defaultTracks(),
    { id: 'track-caption', kind: 'caption', name: 'Captions', hidden: true, muted: true, builtin: true },
    { id: 'track-caption-2', kind: 'caption', name: 'Captions 2', builtin: false },
  ]);
  assert.ok(!loaded.some((t) => t.kind === 'caption'));
  assert.ok(loaded.some((t) => t.kind === 'video'));
});

test('no caption lane markup or block rendering in the app', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(!html.includes('captionTrack'));
  assert.ok(!app.includes('renderCaptionBlocks'));
  assert.ok(!app.includes('caption-block'));
  // Panel list is the caption editor: timing + duplicate/delete per row.
  assert.ok(app.includes('cap-start') && app.includes('cap-dup') && app.includes('cap-del'));
});

test('lightweight auto-on for low-end, override wins', () => {
  assert.strictEqual(Perf.lightweightDecision({ hardwareConcurrency: 4, deviceMemory: 8 }).lightweight, true);
  assert.strictEqual(Perf.lightweightDecision({ hardwareConcurrency: 12, deviceMemory: 4 }).lightweight, true);
  assert.strictEqual(Perf.lightweightDecision({ hardwareConcurrency: 12, deviceMemory: 8 }).lightweight, false);
  assert.strictEqual(Perf.lightweightDecision({ override: 'on', hardwareConcurrency: 16 }).lightweight, true);
  assert.strictEqual(Perf.lightweightDecision({ override: 'off', hardwareConcurrency: 2 }).lightweight, false);
});

test('preview canvas capped near display size, export dims untouched', () => {
  const normal = Perf.previewSize(1280, 720, 860, 520, 1, false);
  assert.ok(normal.width <= 960 && normal.height <= 540, JSON.stringify(normal));
  assert.ok(normal.pixels < 1280 * 720 * 0.6);
  const lite = Perf.previewSize(1280, 720, 860, 520, 1, true);
  assert.ok(lite.width <= 720 && lite.pixels < normal.pixels);
  const reel = Perf.previewSize(720, 1280, 500, 700, 1, false);
  assert.ok(Math.max(reel.width, reel.height) <= 960);
  assert.strictEqual(reel.width % 2, 0); assert.strictEqual(reel.height % 2, 0);
});

test('paused rendering is dirty/heartbeat only; playing capped in lightweight', () => {
  const base = { hidden: false, exporting: false, dragging: false, playing: false,
    dirty: false, lightweight: false, now: 10000, lastRenderAt: 9900 };
  assert.strictEqual(Perf.shouldRender(base), false);
  assert.strictEqual(Perf.shouldRender({ ...base, dirty: true }), true);
  assert.strictEqual(Perf.shouldRender({ ...base, now: 10600 }), true); // heartbeat
  assert.strictEqual(Perf.shouldRender({ ...base, hidden: true, dirty: true }), false);
  assert.strictEqual(Perf.shouldRender({ ...base, playing: true, lightweight: true, now: 9910 }), false);
  assert.strictEqual(Perf.shouldRender({ ...base, playing: true, lightweight: true, now: 9940 }), true);
  assert.strictEqual(Perf.shouldRender({ ...base, playing: true, now: 9901 }), true);
});

test('blob cache evictions respect live tracks and caps', () => {
  const entries = [
    { key: 'old1', size: 100 }, { key: 'live', size: 100 },
    { key: 'old2', size: 100 }, { key: 'new', size: 100 },
  ];
  assert.deepStrictEqual(Perf.cacheEvictions(entries, ['live'], 2, 10000), ['old1', 'old2']);
  assert.deepStrictEqual(Perf.cacheEvictions(entries, ['live', 'new'], 24, 250), ['old1', 'old2']);
  assert.deepStrictEqual(Perf.cacheEvictions(entries, [], 24, 10000), []);
});

test('per-frame slider repaint removed from the loop', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const loop = app.slice(app.indexOf('function loop(now)'), app.indexOf('function play()'));
  assert.ok(!/^\s*paintAllRanges\(\);/m.test(loop));
  assert.ok(loop.includes('Perf.shouldRender'));
});
