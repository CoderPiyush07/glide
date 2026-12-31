// v0.13.2 layout-fit screenshots at 1280x800 and 1024x768.
// xvfb-run -a npx electron --no-sandbox test/screenshot-v132.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path'); const fs = require('fs');
app.disableHardwareAcceleration();
for (const ch of ['glide:sources','glide:displays','glide:set-capture','glide:native-start',
  'glide:native-stop','glide:track-start','glide:track-stop','glide:minimize',
  'glide:win-maximize-toggle','glide:win-close','glide:win-is-maximized','glide:restore',
  'glide:set-busy','glide:save-dialog','glide:save-to','glide:save-export','glide:open-exports-folder',
  'glide:win-fullscreen-set','glide:win-is-fullscreen','glide:overlay-show','glide:overlay-hide',
  'glide:overlay-update','glide:native-pause','glide:project-save','glide:project-open',
  'glide:project-open-path','glide:project-recent','glide:autosave-write','glide:autosave-read',
  'glide:autosave-clear','glide:confirm','glide:model-ensure','glide:model-status','glide:model-delete',
  'glide:model-cancel','glide:exports-dir']) {
  ipcMain.handle(ch, () => {
    if (ch === 'glide:model-status') return { ok: true, downloadedBytes: 0, completeVariants: [], variants: {} };
    if (ch === 'glide:project-recent') return [];
    if (ch === 'glide:exports-dir') return '/tmp/Glide Exports';
    return { ok: true };
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 800, show: true,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'),
    { query: { shot: '1', shotMultiVoice: '1' } });
  await sleep(1800);
  await win.webContents.executeJavaScript(`window.__glide.fitTimeline()`);
  await sleep(600);
  const check = await win.webContents.executeJavaScript(`(() => {
    const r = document.getElementById('resetTimelineBtn').getBoundingClientRect();
    const a = document.getElementById('timelineArea').getBoundingClientRect();
    const bar = document.getElementById('timelineBar');
    return { resetRight: r.right, areaRight: a.right, barScroll: bar.scrollWidth,
      barClient: bar.clientWidth, fit: document.getElementById('timelineScroll').classList.contains('at-fit') };
  })()`);
  console.log('LAYOUT1280 ' + JSON.stringify(check));
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-multivoice-v14.png'),
    (await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript(`(() => {
    const G = window.__glide, S = G.state, CS = window.GlideClipSegments;
    let segs = CS.splitAt(S.clipSegments, S.clipSegments[0].id, 4600).segments;
    segs = CS.splitAt(segs, segs[1].id, 9200).segments;
    segs[1].speed = 1.5;
    S.clipSegments = segs; S.selectedClipSeg = segs[1]; S.selectedKind = 'clip';
    S.muted = true;
    G.seek(5200, 1); G.renderClipBlocks(); G.fitTimeline();
    document.getElementById('status').textContent =
      'Clip split into 3 segments — middle plays at 1.5x. Clip muted, voiceovers still play.';
  })()`);
  await sleep(700);
  await sleep(600);
  const check2 = await win.webContents.executeJavaScript(`(() => {
    const r = document.getElementById('resetTimelineBtn').getBoundingClientRect();
    const a = document.getElementById('timelineArea').getBoundingClientRect();
    const sel = document.getElementById('tinyAsrStatus').getBoundingClientRect();
    const panel = document.getElementById('panel').getBoundingClientRect();
    return { resetRight: r.right, areaRight: a.right, selRight: sel.right, panelRight: panel.right };
  })()`);
  console.log('LAYOUT1024 ' + JSON.stringify(check2));
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-splitclip-v14.png'),
    (await win.webContents.capturePage()).toPNG());
  console.log('SCREENSHOTS_DONE');
  app.exit(0);
});
setTimeout(() => app.exit(3), 60000);
