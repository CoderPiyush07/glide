// v0.10 annotations + style presets: pure module tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const Ann = require('../src/annotations.js');
const Presets = require('../src/presets.js');

test('annotation create defaults per type at playhead', () => {
  const text = Ann.create('text', 2000, 14000);
  assert.equal(text.type, 'text');
  assert.equal(text.start, 2000);
  assert.equal(text.end, 4500);
  assert.ok(text.text.length > 0);
  assert.equal(text.bg, true);
  const arrow = Ann.create('arrow', 0, 14000);
  assert.equal(arrow.direction, 'upRight');
  assert.ok(arrow.x2 > arrow.x && arrow.y2 < arrow.y);
  const blur = Ann.create('blur', 13000, 14000);
  assert.equal(blur.end, 14000);
  assert.equal(blur.shape, 'rect');
  assert.equal(blur.blurStyle, 'blur');
});

test('annotation normalize clamps geometry, timing, enums, colors', () => {
  const a = Ann.normalize({
    type: 'nope', start: -500, end: 999999, x: 2, y: -1, w: 5, h: 0,
    fontSize: 500, color: 'red', entry: 'spin', shape: 'star', blurStyle: 'smudge',
    direction: 'sideways', blur: 999, width: 0,
  }, 10000);
  assert.equal(a.type, 'text');
  assert.equal(a.start, 0);
  assert.equal(a.end, 10000);
  assert.ok(a.x >= 0 && a.x + a.w <= 1.0001);
  assert.ok(a.y >= 0 && a.y + a.h <= 1.0001);
  assert.equal(a.fontSize, 96);
  assert.equal(a.color, '#ffffff');
  assert.equal(a.entry, 'pop');
  assert.equal(a.blur, 48);
  assert.equal(a.width, 2);
  const ok = Ann.normalize({ type: 'blur', color: '#FFD23C', shape: 'oval', blurStyle: 'mosaic' }, 10000);
  assert.equal(ok.color, '#ffd23c');
  assert.equal(ok.shape, 'oval');
  assert.equal(ok.blurStyle, 'mosaic');
});

test('entry animation fade/pop/none', () => {
  const fade = Ann.normalize({ type: 'text', start: 1000, end: 4000, entry: 'fade' }, 10000);
  assert.equal(Ann.entryState(fade, 1000).alpha, 0);
  assert.ok(Ann.entryState(fade, 1175).alpha > 0.5);
  assert.deepEqual(Ann.entryState(fade, 2000), { alpha: 1, scale: 1 });
  const pop = Ann.normalize({ type: 'text', start: 1000, end: 4000, entry: 'pop' }, 10000);
  assert.ok(Ann.entryState(pop, 1000).scale < 0.8);
  assert.ok(Ann.entryState(pop, 1350).scale >= 0.99);
  const none = Ann.normalize({ type: 'text', start: 1000, end: 4000, entry: 'none' }, 10000);
  assert.deepEqual(Ann.entryState(none, 1000), { alpha: 1, scale: 1 });
});

test('arrow 8 directions set endpoint, keep length', () => {
  const a = Ann.create('arrow', 0, 10000);
  const len = Math.hypot(a.x2 - a.x, a.y2 - a.y);
  for (const dir of Object.keys(Ann.DIRECTIONS)) {
    Ann.applyDirection(a, dir);
    assert.equal(a.direction, dir);
    const v = Ann.DIRECTIONS[dir];
    assert.ok(Math.sign(a.x2 - a.x) === Math.sign(v[0]) || v[0] === 0, dir);
    assert.ok(Math.sign(a.y2 - a.y) === Math.sign(v[1]) || v[1] === 0, dir);
    assert.ok(Math.abs(Math.hypot(a.x2 - a.x, a.y2 - a.y) - len) < 0.05, dir);
  }
  assert.equal(Object.keys(Ann.DIRECTIONS).length, 8);
});

test('visibleAt respects timing + enabled; bounds/contains hit-test', () => {
  const list = [
    Ann.normalize({ id: 'a', type: 'text', start: 1000, end: 3000, x: 0.2, y: 0.2, w: 0.3, h: 0.2 }, 10000),
    Ann.normalize({ id: 'b', type: 'blur', start: 2000, end: 4000, enabled: false }, 10000),
    Ann.normalize({ id: 'c', type: 'arrow', start: 5000, end: 7000 }, 10000),
  ];
  assert.deepEqual(Ann.visibleAt(list, 2500).map((x) => x.id), ['a']);
  assert.deepEqual(Ann.visibleAt(list, 6000).map((x) => x.id), ['c']);
  assert.equal(Ann.contains(list[0], 0.35, 0.3), true);
  assert.equal(Ann.contains(list[0], 0.9, 0.9), false);
  const b = Ann.bounds(list[2]);
  assert.ok(b.w > Math.abs(list[2].x2 - list[2].x));
});

test('lanes stack overlaps, separate neighbours share a lane', () => {
  const list = [
    Ann.normalize({ id: 'a', start: 0, end: 3000 }, 20000),
    Ann.normalize({ id: 'b', start: 1000, end: 4000 }, 20000),
    Ann.normalize({ id: 'c', start: 5000, end: 7000 }, 20000),
    Ann.normalize({ id: 'd', start: 2000, end: 6000 }, 20000),
  ];
  const { laneOf, count } = Ann.lanes(list);
  assert.equal(count, 3);
  assert.notEqual(laneOf.a, laneOf.b);
  assert.equal(laneOf.a, laneOf.c);
});

test('preset builtins Reel/Tutorial/Minimal with expected looks', () => {
  const [reel, tutorial, minimal] = Presets.builtins();
  assert.equal(reel.name, 'Reel');
  assert.equal(reel.look.format, '9:16');
  assert.equal(reel.look.captionsOn, true);
  assert.equal(tutorial.look.format, '16:9');
  assert.equal(minimal.look.bgKind, 'none');
  assert.equal(minimal.look.captionsOn, false);
  assert.equal(minimal.look.padding, 0);
  assert.ok(reel.builtin && tutorial.builtin && minimal.builtin);
});

test('preset capture takes only look fields, normalize clamps', () => {
  const look = Presets.capture({
    format: '9:16', bgKind: 'solid', bgSolid: 99, padding: 99, radius: -5,
    zoomStrength: 9, cursorScale: 0.1, captionSize: 3, captionPos: 'top',
    speed: 3, volume: 0.2, annotations: [{ id: 'x' }], duration: 5000,
  });
  assert.equal(look.format, '9:16');
  assert.equal(look.bgSolid, 11);
  assert.equal(look.padding, 40);
  assert.equal(look.radius, 0);
  assert.equal(look.zoomStrength, 2.6);
  assert.equal(look.cursorScale, 0.6);
  assert.equal(look.captionSize, 1.5);
  assert.equal(look.captionPos, 'top');
  assert.equal('speed' in look, false);
  assert.equal('annotations' in look, false);
  assert.deepEqual(Object.keys(look).sort(), Presets.FIELDS.slice().sort());
});

test('preset store round-trip, builtin default allowed, junk rejected', () => {
  const mine = Presets.makePreset('My look', { format: '1:1', bgKind: 'gradient', bgGradient: 3 });
  assert.equal(mine.builtin, false);
  assert.equal(mine.look.format, '1:1');
  const store = Presets.normalizeStore({
    presets: [mine, { id: 'builtin-reel', name: 'Fake', builtin: true }, 'junk', null],
    defaultId: 'builtin-reel', activeId: mine.id,
  });
  assert.equal(store.presets.length, 1); // only mine; builtin + junk dropped
  assert.equal(store.defaultId, 'builtin-reel');
  assert.equal(store.activeId, mine.id);
  assert.equal(Presets.find(store, 'builtin-tutorial').name, 'Tutorial');
  assert.equal(Presets.find(store, mine.id).name, 'My look');
  assert.equal(Presets.find(store, 'missing'), null);
  assert.deepEqual(Presets.parseStore('{not json'), { presets: [], defaultId: null, activeId: null });
  const badDefault = Presets.normalizeStore({ presets: [], defaultId: 'nope', activeId: 'nah' });
  assert.equal(badDefault.defaultId, null);
  assert.match(Presets.describe(mine), /1:1/);
});
