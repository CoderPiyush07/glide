// v0.15.3 screenshot: timeline WITHOUT caption lane, captions in panel list.
// xvfb-run -a npx electron --no-sandbox test/screenshot-v153.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path'); const fs = require('fs');
app.disableHardwareAcceleration();
for (const ch of ['glide:sources','glide:displays','glide:win-is-maximized','glide:project-recent',
  'glide:autosave-read','glide:exports-dir','glide:model-status','glide:win-is-fullscreen']) {
  ipcMain.handle(ch, () => ch.endsWith('recent') || ch.endsWith('sources') ? [] : { ok: true, downloadedBytes: 0, completeVariants: [], variants: {} });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 900, show: true,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await sleep(1600);
  await win.webContents.executeJavaScript(`(() => {
    const G = window.__glide, S = G.state;
    S.captionSegments = [
      { id: 'c1', start: 400, end: 3400, text: 'As you can see I am searching the plugin' },
      { id: 'c2', start: 3400, end: 6400, text: 'and if I go here there are five things' },
      { id: 'c3', start: 6400, end: 9800, text: 'and then we will export it together' },
    ];
    G.renderCaptionSegList();
    document.querySelector('[data-rail="captions"]').click();
    const panel = document.getElementById('panel');
    const list = document.getElementById('captionSegList');
    if (panel && list) panel.scrollTop = list.offsetTop - 120;
    G.seek(2000);
  })()`);
  await sleep(800);
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-timeline-v153.png'),
    (await win.webContents.capturePage()).toPNG());
  console.log('SCREENSHOT_DONE');
  app.exit(0);
});
setTimeout(() => app.exit(3), 60000);
