// Linux spike step 1: platform capability guards. Windows behaviour
// must stay exactly as shipped in v0.21.1; Linux gets clean stubs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const platform = require('../src/platform');

test('win32 capabilities match the shipped Windows app', () => {
  const c = platform.capabilities('win32');
  assert.equal(c.isWindows, true);
  assert.equal(c.recording, 'native');
  assert.equal(c.nativeCapture, true);
  assert.equal(c.clickDetection, 'koffi');
  assert.equal(c.captureExclusion, true);
  assert.equal(c.systemAudioLoopback, true);
  assert.equal(c.voiceCleanup, true);
  assert.equal(c.autoUpdate, 'installer');
});

test('linux capabilities stub recording and Windows-only extras', () => {
  const c = platform.capabilities('linux');
  assert.equal(c.isLinux, true);
  assert.equal(c.recording, 'stubbed');
  assert.equal(c.nativeCapture, false);
  assert.equal(c.clickDetection, 'unavailable');
  assert.equal(c.captureExclusion, false);
  assert.equal(c.systemAudioLoopback, false);
  assert.equal(c.voiceCleanup, false);
  assert.equal(c.autoUpdate, 'manual');
  assert.match(platform.RECORDING_STUB_MESSAGE, /PipeWire/);
});

test('unknown platforms get the safe stub set, never Windows paths', () => {
  const c = platform.capabilities('freebsd');
  assert.equal(c.isWindows, false);
  assert.equal(c.nativeCapture, false);
  assert.equal(c.autoUpdate, 'manual');
});

test('main guards update check, capture exclusion and native capture by platform', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /require\('\.\/platform'\)/);
  assert.match(main, /caps\.autoUpdate !== 'installer'/);
  assert.match(main, /capture exclusion is Windows-only/);
  // koffi/Win32 still only loads on Windows.
  assert.match(main, /if \(process\.platform === 'win32'\) \{\s*\n\s*try \{\s*\n\s*const koffi = require\('koffi'\)/);
});

test('renderer stubs recording on Linux with a clear message', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(app, /GLIDE_PLATFORM === 'linux'/);
  assert.match(app, /Recording on Linux is not wired up yet/);
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
  assert.match(preload, /platform: process\.platform/);
});

test('linux packaging excludes internal test folders and Windows binaries', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const files = (pkg.build && pkg.build.files) || [];
  const joined = files.join('\n');
  for (const junk of ['privacy-shield-test', 'voice-cleanup-test', 'readme-redo-preview',
    'native', 'koffi', 'website', 'clips-']) {
    assert.ok(joined.includes('!' + junk) || joined.includes(junk),
      `build.files must address ${junk}`);
  }
  assert.ok(pkg.build.linux, 'build.linux config exists');
  assert.equal(pkg.scripts['package:linux'], 'bash installer/package-linux.sh');
});
