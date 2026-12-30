const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { isGlideProjectPath, glidePathFromArgv } = require('../src/file-assoc');

test('double-click argv: absolute .glide path', () => {
  assert.strictEqual(
    glidePathFromArgv(['C:\\Users\\p\\Videos\\Glide Projects\\My-recording.glide']),
    'C:\\Users\\p\\Videos\\Glide Projects\\My-recording.glide');
});
test('flags and exe paths ignored, first .glide wins', () => {
  assert.strictEqual(glidePathFromArgv(['--screenshot=/tmp/x.png', '/a/b.glide', '/c/d.glide']), '/a/b.glide');
  assert.strictEqual(glidePathFromArgv(['Glide.exe']), null);
  assert.strictEqual(glidePathFromArgv([]), null);
  assert.strictEqual(glidePathFromArgv(null), null);
});
test('relative path resolves against cwd, case-insensitive ext', () => {
  assert.strictEqual(glidePathFromArgv(['proj.GLIDE'], '/home/p'), path.join('/home/p', 'proj.GLIDE'));
  assert.strictEqual(isGlideProjectPath('x.glide.bak'), false);
  assert.strictEqual(isGlideProjectPath('x.glide'), true);
});
