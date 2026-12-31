// v0.8.1 regression guards: captions error surfacing + overlay exclusion.
// Behaviour is covered by the interaction harness; these pin the main-
// process/native wiring that headless Linux cannot execute (Win32 affinity,
// Electron net model download, helper exclude-rect).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

test('overlay uses direct SetWindowDisplayAffinity WDA_EXCLUDEFROMCAPTURE + verify', () => {
  const main = read('src/main.js');
  assert.match(main, /SetWindowDisplayAffinity\(uintptr_t hwnd, uint32_t affinity\)/);
  assert.match(main, /GetWindowDisplayAffinity/);
  assert.match(main, /WDA_EXCLUDEFROMCAPTURE = 0x11/);
  assert.match(main, /applyCaptureExclusion\(overlayWin, true, 'overlay'\)/);
  assert.match(main, /overlay-after-show/);
  assert.match(main, /applyCaptureExclusion\(win, true, 'main'\)/);
  assert.match(main, /freezeFallback/);
});

test('native helper supports exclude-rect freeze fallback', () => {
  const cpp = read('native/glide-capture.cpp');
  assert.match(cpp, /exclude %d %d %d %d/);
  assert.match(cpp, /frozenRect/);
});

test('TinyASR pack download uses Electron net + hash verification', () => {
  const main = read('src/main.js');
  assert.match(main, /net\.fetch\(url/);
  // v0.16.2: downloader extracted to src/model-download.js
  const dl = read('src/model-download.js');
  assert.match(dl, /makeHttpsTransport/); // direct-https fallback attempt
  assert.match(dl, /incomplete download/);
  assert.match(main, /createDownloader/);
  assert.match(main, /tinyAsrStore\.ensurePack/);
  assert.match(read('src/tinyasr-store.js'), /MANIFEST_NAME/);
  assert.match(read('src/tinyasr-store.js'), /sha256/);
});

test('captions panel has auto toggle, audio diagnostic, error + retry', () => {
  const html = read('src/index.html');
  assert.match(html, /id="captionAuto" checked/);
  assert.match(html, /id="captionAudioStatus"/);
  assert.match(html, /id="captionError"/);
  assert.match(html, /id="captionRetryBtn"/);
  const app = read('src/app.js');
  assert.match(app, /maybeAutoGenerateCaptions\('recording'/);
  assert.match(app, /maybeAutoGenerateCaptions\('import'/);
  assert.match(app, /peak level/);
});
