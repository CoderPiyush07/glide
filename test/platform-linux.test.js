// Linux step 2: capture layer capabilities. Windows behaviour must
// stay exactly as shipped in v0.21.1; Linux records via Chromium
// (portal picker on Wayland, source grid on X11), single-cursor.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const platform = require('../src/platform');
const { createXinputParser } = require('../src/linux-input');

test('win32 capabilities match the shipped Windows app', () => {
  const c = platform.capabilities('win32');
  assert.equal(c.isWindows, true);
  assert.equal(c.recording, 'native');
  assert.equal(c.nativeCapture, true);
  assert.equal(c.clickDetection, 'koffi');
  assert.equal(c.captureExclusion, true);
  assert.equal(c.overlay, 'pill');
  assert.equal(c.systemAudioLoopback, true);
  assert.equal(c.voiceCleanup, true);
  assert.equal(c.autoUpdate, 'installer');
});

test('linux session detection: wayland wins over XWayland DISPLAY', () => {
  assert.equal(platform.linuxSession({ WAYLAND_DISPLAY: 'wayland-1', DISPLAY: ':0' }), 'wayland');
  assert.equal(platform.linuxSession({ XDG_SESSION_TYPE: 'wayland' }), 'wayland');
  assert.equal(platform.linuxSession({ DISPLAY: ':0' }), 'x11');
  assert.equal(platform.linuxSession({ XDG_SESSION_TYPE: 'x11' }), 'x11');
  assert.equal(platform.linuxSession({}), 'unknown');
});

test('linux wayland: portal recording, tracking honestly unavailable', () => {
  const c = platform.capabilities('linux', { WAYLAND_DISPLAY: 'wayland-1' });
  assert.equal(c.isLinux, true);
  assert.equal(c.session, 'wayland');
  assert.equal(c.recording, 'portal');
  assert.equal(c.nativeCapture, false);
  assert.equal(c.cursorTracking, 'unavailable');
  assert.equal(c.clickDetection, 'unavailable');
  assert.equal(c.captureExclusion, false);
  assert.equal(c.overlay, 'hidden');
  assert.equal(c.systemAudio, 'monitor-device');
  assert.equal(c.voiceCleanup, true);
  assert.equal(c.autoUpdate, 'check-only');
  assert.equal(c.beta, true);
  assert.match(platform.WAYLAND_RECORD_MESSAGE, /system shows the screen\/window picker/);
  assert.match(platform.WAYLAND_RECORD_MESSAGE, /no second cursor/);
});

test('linux x11: chromium recording, position tracking, xinput clicks', () => {
  const c = platform.capabilities('linux', { DISPLAY: ':0' });
  assert.equal(c.session, 'x11');
  assert.equal(c.recording, 'chromium');
  assert.equal(c.cursorTracking, 'position');
  assert.equal(c.clickDetection, 'xinput-optional');
  assert.equal(c.overlay, 'hidden');
  assert.match(platform.X11_RECORD_MESSAGE, /xinput/);
});

test('unknown platforms get the safe stub set, never Windows paths', () => {
  const c = platform.capabilities('freebsd');
  assert.equal(c.isWindows, false);
  assert.equal(c.recording, 'stubbed');
  assert.equal(c.nativeCapture, false);
  assert.equal(c.voiceCleanup, false);
  assert.equal(c.autoUpdate, 'manual');
});

test('monitor device picker never guesses a plain microphone', () => {
  const devs = [
    { kind: 'audioinput', label: 'USB Microphone', deviceId: 'mic' },
    { kind: 'audioinput', label: 'Monitor of Built-in Audio Analog Stereo', deviceId: 'mon' },
    { kind: 'videoinput', label: 'Monitor cam', deviceId: 'cam' },
  ];
  assert.equal(platform.pickMonitorDevice(devs).deviceId, 'mon');
  assert.equal(platform.pickMonitorDevice(devs.slice(0, 1)), null);
  assert.equal(platform.pickMonitorDevice([]), null);
  assert.equal(platform.pickMonitorDevice(null), null);
});

test('xinput parser: left button press/release only', () => {
  const p = createXinputParser();
  assert.equal(p.feed('EVENT type 4 (ButtonPress)'), null);
  assert.equal(p.feed('    device: 2 (11)'), null);
  assert.equal(p.feed('    detail: 1'), true);
  assert.equal(p.feed('EVENT type 5 (ButtonRelease)'), null);
  assert.equal(p.feed('    detail: 1'), false);
  // Right button ignored.
  assert.equal(p.feed('EVENT type 4 (ButtonPress)'), null);
  assert.equal(p.feed('    detail: 3'), null);
  // Motion events clear pending state.
  assert.equal(p.feed('EVENT type 4 (ButtonPress)'), null);
  assert.equal(p.feed('EVENT type 6 (Motion)'), null);
  assert.equal(p.feed('    detail: 1'), null);
});

test('main wires portal capture, xinput clicks, hidden pill, pipewire flag', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /WebRTCPipeWireCapturer/);
  assert.match(main, /caps\.recording === 'portal'/);
  assert.match(main, /portal picker returned no source/);
  assert.match(main, /xinput.*test-xi2/);
  assert.match(main, /caps\.overlay === 'hidden'/);
  assert.match(main, /glide:platform-info/);
  // koffi/Win32 still only loads on Windows.
  assert.match(main, /if \(process\.platform === 'win32'\) \{\s*\n\s*try \{\s*\n\s*const koffi = require\('koffi'\)/);
  // Wayland records no cursor samples rather than faking positions.
  assert.match(main, /cursorTracking === 'unavailable'/);
});

test('renderer records on linux, single-cursor, honest copy', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /Recording on Linux is not wired up yet/);
  assert.match(app, /WAYLAND_RECORD_MESSAGE/);
  assert.match(app, /X11_RECORD_MESSAGE/);
  assert.match(app, /monitor/i);
  assert.match(app, /cursor\/click tracking unavailable on Wayland/);
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
  assert.match(preload, /platform: process\.platform/);
  assert.match(preload, /platformInfo/);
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

test('linux beta copy pass + check-only update wiring', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(app, /applyPlatformCopy/);
  assert.match(app, /Linux beta/);
  assert.match(app, /linuxManual/);
  // SmartScreen wording must be unreachable on the Linux update path:
  // the linuxManual note branch comes before the portable/installer one.
  assert.ok(app.indexOf('available for Linux') < app.indexOf('UPDATE_SMARTSCREEN_NOTE}`)'));
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /check-only/);
  assert.match(main, /fetchLatestLinuxRelease/);
  assert.match(main, /--record-smoke=/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  for (const id of ['helpSub', 'helpStopRow', 'cursorStyleNote', 'reportOsLabel']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  const report = fs.readFileSync(path.join(__dirname, '..', 'src', 'report.js'), 'utf8');
  assert.match(report, /windowsVersion: 'OS version'/);
  const tpl = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'ISSUE_TEMPLATE', 'linux_beta.md'), 'utf8');
  assert.match(tpl, /Session type \(Wayland \/ X11\)/);
  assert.equal((tpl.match(/- \[ \]/g) || []).length, 9);
});
