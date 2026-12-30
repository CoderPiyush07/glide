// Real Whisper (tiny, CPU) through Glide's own generateCaptions with a
// voiceover-only segment (JFK speech at 1s offset). Manual: needs
// .scratch/jfk.wav + .scratch/models/Xenova/whisper-tiny (downloaded once).
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
app.disableHardwareAcceleration();
const modelsBase = path.join(__dirname, '..', '.scratch', 'models');
for (const ch of ['glide:sources','glide:displays','glide:set-busy','glide:project-recent',
  'glide:autosave-read','glide:confirm','glide:model-status','glide:exports-dir']) {
  ipcMain.handle(ch, () => ch === 'glide:model-status' ? null : ch === 'glide:confirm' ? true : []);
}
ipcMain.handle('glide:model-ensure', () => ({ ok: true, path: modelsBase, cached: true }));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 840, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  win.webContents.on('console-message', (_e, l, m) => { if (l >= 2) console.log('[page]', m); });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await new Promise((r) => setTimeout(r, 900));
  const jfk = 'file://' + path.join(__dirname, '..', '.scratch', 'jfk.wav');
  const out = await win.webContents.executeJavaScript(`(async () => {
    const G = window.__glide, S = G.state;
    S.captionModel = 'Xenova/whisper-tiny';
    S.captionDevice = 'cpu';
    S.captionLang = 'en';
    S.captionAuto = false; S.captionsOn = true;
    const blob = await (await fetch('${jfk}')).blob();
    const seg = await G.setVoiceoverFromBlob(blob, 1000, 'Voiceover 1');
    const ok = await G.generateCaptions();
    const segs = S.captionSegments.map((s) => ({ start: s.start, end: s.end, text: s.text }));
    let rect = null;
    if (segs.length) { G.render(Math.round((segs[0].start + segs[0].end) / 2)); rect = G.lastCaptionRect; }
    return { segAdded: !!seg, ok, segs, rect: !!rect,
      status: document.getElementById('status').textContent,
      error: S.captionError };
  })()`, true);
  console.log('WHISPER_V14_RESULT', JSON.stringify(out, null, 1));
  const pass = out.ok && out.segs.length && out.rect &&
    /fellow|americans|country/i.test(out.segs.map((s) => s.text).join(' '));
  app.exit(pass ? 0 : 1);
});
setTimeout(() => { console.error('whisper v14 timeout'); app.exit(3); }, 420000);
