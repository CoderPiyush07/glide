// Website-theme preview: editor + record sheet (dashboard/empty state).
// xvfb-run -a npx electron --no-sandbox test/screenshot-website-theme.js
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
  'glide:model-cancel','glide:exports-dir','glide:check-update','glide:download-update',
  'glide:install-update','glide:report-submit']) {
  ipcMain.handle(ch, () => {
    if (ch === 'glide:model-status') return { ok: true, downloadedBytes: 0, completeVariants: [], variants: {} };
    if (ch === 'glide:project-recent') return [];
    if (ch === 'glide:sources') return [];
    if (ch === 'glide:displays') return [];
    if (ch === 'glide:exports-dir') return '/tmp/Glide Exports';
    return { ok: true };
  });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: true,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'), { query: { shot: '1' } });
  await sleep(2500);
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-website-theme-editor.png'),
    (await win.webContents.capturePage()).toPNG());
  const cls = await win.webContents.executeJavaScript(
    "const el=document.getElementById('recordSheet'); el.classList.remove('hidden'); el.className + '|' + getComputedStyle(el).display");
  console.log('RECORD_SHEET', cls);
  await sleep(700);
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-website-theme-dashboard.png'),
    (await win.webContents.capturePage()).toPNG());
  console.log('SCREENSHOTS_DONE');
  app.exit(0);
});
setTimeout(() => app.exit(3), 60000);
