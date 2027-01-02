'use strict';
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/area-record.js');

test('normalizeRect handles any drag direction + clamps + min size', () => {
  assert.deepStrictEqual(A.normalizeRect(500, 400, 100, 100, 1920, 1080),
    { x: 100, y: 100, width: 400, height: 300 });
  const r = A.normalizeRect(1900, 1060, 2000, 1200, 1920, 1080);
  assert.ok(r.x + r.width <= 1920 && r.y + r.height <= 1080);
  assert.ok(r.width >= 64 && r.height >= 64);
});
test('move + resize keep rect inside display', () => {
  const r = { x: 100, y: 100, width: 400, height: 300 };
  assert.deepStrictEqual(A.moveRect(r, 5000, -500, 1920, 1080),
    { x: 1520, y: 0, width: 400, height: 300 });
  const se = A.resizeRect(r, 'se', 100, 50, 1920, 1080);
  assert.deepStrictEqual(se, { x: 100, y: 100, width: 500, height: 350 });
  const nw = A.resizeRect(r, 'nw', 50, 50, 1920, 1080);
  assert.deepStrictEqual(nw, { x: 150, y: 150, width: 350, height: 250 });
  const tiny = A.resizeRect(r, 'se', -1000, -1000, 1920, 1080);
  assert.strictEqual(tiny.width, 64); assert.strictEqual(tiny.height, 64);
});
test('capture crop: 150% scaling display', () => {
  // 2560x1440 physical at 150% => 1707x960 DIP bounds (approx)
  const display = { bounds: { x: 0, y: 0, width: 1707, height: 960 }, scaleFactor: 1.5 };
  const crop = A.toCaptureCrop({ x: 100, y: 100, width: 800, height: 450 },
    display, 2560, 1440);
  assert.strictEqual(crop.x, 150); assert.strictEqual(crop.y, 150);
  assert.ok(Math.abs(crop.width - 1200) <= 2); assert.ok(Math.abs(crop.height - 675) <= 2);
});
test('capture crop: secondary monitor offset does not leak into crop', () => {
  const display = { bounds: { x: 1920, y: -200, width: 1920, height: 1080 }, scaleFactor: 1 };
  const crop = A.toCaptureCrop({ x: 200, y: 100, width: 640, height: 360 },
    display, 1920, 1080);
  assert.deepStrictEqual([crop.x, crop.y, crop.width, crop.height], [200, 100, 640, 360]);
  // cursor focus uses global coords minus display origin
  assert.deepStrictEqual(
    A.cursorFocus({ x: 1920 + 520, y: -200 + 280 }, display,
      { x: 200, y: 100, width: 640, height: 360 }), { x: 0.5, y: 0.5 });
  assert.strictEqual(A.cursorFocus({ x: 10, y: 10 }, display,
    { x: 200, y: 100, width: 640, height: 360 }), null);
});
test('output dims: camera on 1080x1920, off exact even crop shape', () => {
  assert.deepStrictEqual(A.outputSize({ width: 801, height: 451 }, true),
    { width: 1080, height: 1920 });
  assert.deepStrictEqual(A.outputSize({ width: 801, height: 451 }, false),
    { width: 800, height: 450 });
});
test('vertical layout contain-fits screen, never cuts or stretches', () => {
  for (const crop of [{ width: 1920, height: 1080 }, { width: 600, height: 900 },
    { width: 1000, height: 1000 }, { width: 3440, height: 1440 }]) {
    const l = A.verticalLayout(crop);
    assert.strictEqual(l.faceBox.y, 0); assert.strictEqual(l.screenBox.y, 960);
    const d = l.screenDest;
    assert.ok(d.x >= 0 && d.y >= 960 && d.x + d.width <= 1080 && d.y + d.height <= 1920);
    assert.ok(Math.abs(d.width / d.height - crop.width / crop.height) < 0.01);
  }
});
test('cover crop for facecam fills top half', () => {
  const c = A.coverCrop(1280, 720, { x: 0, y: 0, width: 1080, height: 960 });
  assert.ok(Math.abs(c.width / c.height - 1080 / 960) < 0.01);
  assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.width <= 1280 && c.y + c.height <= 720);
});
test('zoom source rect stays inside crop, scale 1 = full crop', () => {
  const crop = { x: 100, y: 50, width: 800, height: 450 };
  assert.deepStrictEqual(A.zoomSourceRect(crop, { x: 0.5, y: 0.5 }, 1),
    { x: 100, y: 50, width: 800, height: 450 });
  const z = A.zoomSourceRect(crop, { x: 0, y: 1 }, 1.6);
  assert.ok(z.x >= crop.x && z.y >= crop.y);
  assert.ok(z.x + z.width <= crop.x + crop.width + 0.001);
  assert.ok(z.y + z.height <= crop.y + crop.height + 0.001);
  assert.ok(Math.abs(z.width - 500) < 0.001);
});

test('window crop: fraction of window frame, scaling independent', () => {
  // Ableton window captured at 1920x1080 physical (150% scaling etc.):
  // drag covered right-bottom quarter of the window frame.
  const c = A.fracCrop({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, 1920, 1080);
  assert.deepStrictEqual([c.x, c.y, c.width, c.height], [960, 540, 960, 540]);
  // Same fraction on a resized window frame maps proportionally.
  const c2 = A.fracCrop({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, 1280, 720);
  assert.deepStrictEqual([c2.x, c2.y, c2.width, c2.height], [640, 360, 640, 360]);
  // Whole window = full frame, even dims.
  const whole = A.fracCrop({ x: 0, y: 0, width: 1, height: 1 }, 1365, 767);
  assert.deepStrictEqual([whole.x, whole.y, whole.width, whole.height], [0, 0, 1364, 766]);
  // Out-of-range fractions clamp inside the frame.
  const cl = A.fracCrop({ x: 0.9, y: -1, width: 0.5, height: 2 }, 1000, 800);
  assert.ok(cl.x + cl.width <= 1000 && cl.y + cl.height <= 800 && cl.y >= 0);
});
test('rectToFrac + sourceKind', () => {
  assert.deepStrictEqual(A.rectToFrac({ x: 480, y: 270, width: 960, height: 540 }, 1920, 1080),
    { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
  assert.strictEqual(A.sourceKind('screen:0:0'), 'screen');
  assert.strictEqual(A.sourceKind('window:12345:0'), 'window');
});

test('orientation presets + resizable divider ratio', () => {
  assert.deepStrictEqual(A.outputSize({width:800,height:450}, true, '9:16'), {width:1080,height:1920});
  assert.deepStrictEqual(A.outputSize({width:800,height:450}, true, '16:9'), {width:1920,height:1080});
  assert.deepStrictEqual(A.outputSize({width:800,height:450}, true, '1:1'), {width:1080,height:1080});
  assert.deepStrictEqual(A.outputSize({width:801,height:451}, false, '16:9'), {width:800,height:450});
  const crop={width:1600,height:900};
  for (const preset of ['9:16','16:9','1:1']) {
    for (const ratio of [0.2,0.5,0.8,2,-1]) {
      const l=A.layout(crop,preset,ratio);
      assert.ok(l.ratio>=0.2&&l.ratio<=0.8);
      assert.ok(l.faceBox.width>0&&l.faceBox.height>0&&l.screenBox.width>0&&l.screenBox.height>0);
      const d=l.screenDest;
      assert.ok(d.x>=l.screenBox.x-0.01&&d.y>=l.screenBox.y-0.01);
      assert.ok(d.x+d.width<=l.screenBox.x+l.screenBox.width+0.01);
      assert.ok(d.y+d.height<=l.screenBox.y+l.screenBox.height+0.01);
      assert.ok(Math.abs(d.width/d.height-crop.width/crop.height)<0.01);
    }
  }
  assert.strictEqual(A.layout(crop,'16:9',0.5).faceBox.width,960);
  assert.strictEqual(A.layout(crop,'9:16',0.25).faceBox.height,480);
  assert.strictEqual(A.layout(crop,'1:1',0.75).screenBox.y,810);
});
