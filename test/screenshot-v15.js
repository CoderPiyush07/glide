// v0.15 screenshots: split/duplicate result + Add track menu.
// xvfb-run -a npx electron --no-sandbox test/screenshot-v15.js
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
  // Real flow: click clip at 1/3, Split, Duplicate, add Video+Voiceover tracks
  await win.webContents.executeJavaScript(`(() => {
    const G = window.__glide, S = G.state;
    G.fitTimeline(); G.seek(4600);
    S.selectedClipSeg = S.clipSegments[0]; S.selectedKind = 'clip';
    G.splitSelected();
    G.seek(9200); G.splitSelected();
    G.duplicateSelected();
    G.addUserTrack('video'); G.addUserTrack('voiceover');
    S.captionSegments = [{ id: 'shot-cap', start: 1200, end: 8200, text: 'captions live on their own track now' }];
    G.renderCaptionSegList(); G.renderAllLanes(); G.seek(5200);
  })()`);
  await sleep(700);
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-timeline-v15.png'),
    (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`document.getElementById('addTrackBtn').click()`);
  await sleep(500);
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-addtrack-v15.png'),
    (await win.webContents.capturePage()).toPNG());
  console.log('SCREENSHOTS_DONE');
  app.exit(0);
});
setTimeout(() => app.exit(3), 60000);
