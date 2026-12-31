// v0.9: GPU/CPU caption device resolution + export dialog estimates.
const test = require('node:test');
const assert = require('node:assert/strict');
const Caps = require('../src/captions-core.js');
const X = require('../src/export-options.js');

test('export estimate: exact dims, fps, size grows with quality/fps', () => {
  const a = X.estimateExport({ format: '16:9', quality: '720', fps: 30, durationMs: 60000 });
  assert.equal(a.width, 1280); assert.equal(a.height, 720); assert.equal(a.fps, 30);
  const b = X.estimateExport({ format: '16:9', quality: '1080', fps: 60, durationMs: 60000 });
  assert.equal(b.width, 1920); assert.equal(b.height, 1080);
  assert.ok(b.estBytes > a.estBytes * 2, `${b.estBytes} vs ${a.estBytes}`);
  const reel = X.estimateExport({ format: '9:16', quality: '1080', fps: 30, durationMs: 30000 });
  assert.equal(reel.width, 1080); assert.equal(reel.height, 1920);
});

test('export estimate: GIF dims/frames/size + byte formatting', () => {
  const g = X.estimateExport({ kind: 'gif', format: '16:9', gifWidth: 640, gifFps: 15, durationMs: 4000 });
  assert.equal(g.width, 640); assert.equal(g.height, 360); assert.equal(g.frames, 60);
  assert.ok(g.estBytes > 0);
  assert.equal(X.formatBytes(512), '512 B');
  assert.match(X.formatBytes(5 * 1048576), /5\.0 MB/);
  assert.match(X.formatBytes(2 * 1073741824), /2\.00 GB/);
});
