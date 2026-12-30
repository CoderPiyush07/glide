const test = require('node:test');
const assert = require('node:assert');
const CS = require('../src/clip-segments.js');

test('v151 deleting right half leaves fixed-scale gap (block does not refill lane)', () => {
  let segs = CS.normalizeClipSegments(null, 14000);
  segs = CS.splitAt(segs, segs[0].id, 7000).segments;
  assert.equal(segs.length, 2);
  const out = CS.remove(segs, segs[1].id);
  assert.equal(out.length, 1);
  const layout = CS.laneLayout(out, 0, 14000, 14000);
  assert.ok(Math.abs(layout[0].widthFrac - 0.5) < 1e-9,
    `remaining block must stay half width, got ${layout[0].widthFrac}`);
  assert.ok(Math.abs(CS.playheadFrac(out, 0, 14000, 0, 7000, 14000) - 0.5) < 1e-9);
});

test('v151 deleting left half: right block half width at lane start', () => {
  let segs = CS.normalizeClipSegments(null, 14000);
  segs = CS.splitAt(segs, segs[0].id, 7000).segments;
  const out = CS.remove(segs, segs[0].id);
  assert.deepEqual(out.map((s) => [s.sourceStart, s.sourceEnd]), [[7000, 14000]]);
  const layout = CS.laneLayout(out, 0, 14000, 14000);
  assert.ok(Math.abs(layout[0].widthFrac - 0.5) < 1e-9);
  assert.equal(layout[0].leftFrac, 0);
});

test('v151 duplicate grows past source scale, remove duplicate restores', () => {
  let segs = CS.normalizeClipSegments(null, 14000);
  segs = CS.splitAt(segs, segs[0].id, 7000).segments;
  const dup = CS.duplicate(segs, segs[1].id);
  assert.equal(dup.segments.length, 3);
  const layout = CS.laneLayout(dup.segments, 0, 14000, 14000);
  const used = layout.reduce((s, e) => s + e.widthFrac, 0);
  assert.ok(Math.abs(used - 1) < 1e-9, 'playlist longer than source fills lane');
  const out = CS.remove(dup.segments, dup.copy.id);
  assert.equal(out.length, 2);
  assert.equal(CS.remove(out.slice(0, 1), out[0].id), null, 'only segment guard');
});
