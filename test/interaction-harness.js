// Headless Electron interaction harness: loads the real editor, dispatches
// real pointer/click/input events (test/interaction-inpage.js) and asserts
// state changes. Usage: xvfb-run -a npx electron test/interaction-harness.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

app.disableHardwareAcceleration();
const ipcCalls = []; // [channel, arg] for v0.7.2 fullscreen/overlay asserts
// Stub every glide:* IPC channel the renderer may call (record sheet etc.)
for (const ch of ['glide:sources','glide:displays','glide:set-capture','glide:native-start',
  'glide:native-stop','glide:track-start','glide:track-stop','glide:minimize',
  'glide:win-maximize-toggle','glide:win-close','glide:win-is-maximized','glide:restore',
  'glide:set-busy','glide:save-dialog','glide:save-to','glide:save-export','glide:open-exports-folder',
  'glide:win-fullscreen-set','glide:win-is-fullscreen','glide:overlay-show','glide:overlay-hide',
  'glide:overlay-update','glide:native-pause','glide:project-save','glide:project-open',
  'glide:project-open-path','glide:project-recent','glide:autosave-write','glide:autosave-read',
  'glide:autosave-clear','glide:confirm','glide:model-ensure','glide:model-status','glide:model-delete','glide:model-cancel','glide:exports-dir',
  'glide:update-state','glide:update-check','glide:update-install']) {
  ipcMain.handle(ch, (_e, arg) => {
    ipcCalls.push([ch, arg]);
    if (ch === 'glide:win-fullscreen-set') return { ok: true, fullscreen: !!arg };
    if (ch === 'glide:win-is-fullscreen') return false;
    if (ch === 'glide:overlay-show') return { ok: true, contentProtection: true };
    if (ch === 'glide:overlay-hide') return { ok: true };
    if (ch === 'glide:sources' || ch === 'glide:displays') return [];
    if (ch === 'glide:open-exports-folder') return { ok: true, path: '/tmp/Glide Exports', error: null };
    if (ch === 'glide:save-export') return { saved: true, path: '/tmp/Glide Exports/glide-16x9.mp4', folder: '/tmp/Glide Exports' };
    if (ch === 'glide:project-save') return { saved: true, path: '/tmp/Glide Projects/test.glide',
      media: { file: 'test-media/clip.webm', camFile: null, audioFile: null }, recent: [{ path: '/tmp/Glide Projects/test.glide', name: 'test' }] };
    if (ch === 'glide:project-recent') return [];
    if (ch === 'glide:autosave-write') return { ok: true, savedAt: Date.now() };
    if (ch === 'glide:autosave-read') return { ok: false };
    if (ch === 'glide:confirm') return true;
    if (ch === 'glide:model-ensure') return { ok: true, path: '/tmp/models', downloaded: 0, cached: true, variant: arg && arg.variant };
    if (ch === 'glide:model-status') {
      const mk = (modelId) => ({ ok: true, modelId, path: '/tmp/models', downloadedBytes: modelId.endsWith('base') ? 80000000 : 0,
        completeVariants: modelId.endsWith('base') ? ['gpu-fp32'] : [],
        variants: Object.fromEntries(['cpu','gpu','gpu-fp32','gpu-fp32full'].map((v) => [v, {
          variant: v, complete: modelId.endsWith('base') && v === 'gpu-fp32',
          presentBytes: modelId.endsWith('base') && v === 'gpu-fp32' ? 80000000 : 0,
          partialBytes: modelId.endsWith('medium') && v === 'gpu-fp32' ? 612000000 : 0,
          estimatedBytes: 100000000, missingBytes: modelId.endsWith('base') && v === 'gpu-fp32' ? 0 : 100000000,
        }])) });
      if (arg && arg.modelId) return mk(arg.modelId);
      return { ok: true, path: '/tmp/models', models: ['Xenova/whisper-tiny','Xenova/whisper-base','Xenova/whisper-small','Xenova/whisper-medium'].map(mk) };
    }
    if (ch === 'glide:model-delete') return { ok: true, modelId: arg && arg.modelId, deletedBytes: 80000000 };
    if (ch === 'glide:model-cancel') return { ok: true, cancelled: 1 };
    if (ch === 'glide:exports-dir') return { ok: true, path: '/tmp/Glide Exports' };
    if (ch === 'glide:update-state') return { status: 'idle', currentVersion: '0.16.3',
      latestVersion: null, installKind: 'portable', packaged: false, stage: null, error: null, progress: null };
    if (ch === 'glide:update-check') return { status: 'available', currentVersion: '0.16.3',
      latestVersion: '0.99.0', installKind: 'portable', packaged: false, stage: null, error: null,
      progress: null, assetName: 'Glide-Setup-0.99.0.exe', assetSize: 180000000,
      releaseUrl: 'https://github.com/CoderPiyush07/glide/releases/tag/v0.99.0', checkedAt: Date.now() };
    if (ch === 'glide:update-install') return { ok: true, openedReleasePage: true, portable: true,
      latestVersion: '0.99.0', state: { status: 'available', currentVersion: '0.16.3',
        latestVersion: '0.99.0', installKind: 'portable', packaged: false, stage: 'install',
        error: null, progress: null } };
    if (ch === 'glide:native-pause') return { ok: true, paused: !!arg };
    if (ch === 'glide:overlay-update') return { ok: true };
    return { ok: false, saved: false };
  });
}
ipcMain.on('glide:export-test-done', () => {});
ipcMain.on('glide:overlay-stop', () => ipcCalls.push(['glide:overlay-stop', null]));
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280, height: 840, show: false, frame: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    },
  });
  const pageErrors = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) pageErrors.push(message);
  });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await new Promise((r) => setTimeout(r, 900));
  const script = fs.readFileSync(path.join(__dirname, 'interaction-inpage.js'), 'utf8');
  let out;
  try {
    out = await win.webContents.executeJavaScript(script, true);
  } catch (e) {
    console.log('INTERACTION_RESULT ' + JSON.stringify({ passed: 0, total: 0, fatal: String(e && e.message || e), pageErrors }));
    app.exit(2);
    return;
  }
  // v0.7.2 main-side asserts: renderer must drive fullscreen + overlay via IPC
  const fsArgs = ipcCalls.filter(([c]) => c === 'glide:win-fullscreen-set').map(([, a]) => a);
  const extra = [
    { name: 'fullscreen IPC called enter then exit (window-level, not element)',
      pass: fsArgs.length >= 2 && fsArgs[0] === true && fsArgs.includes(false),
      detail: `calls=${JSON.stringify(fsArgs)}` },
    { name: 'overlay show IPC called with mic state',
      pass: ipcCalls.some(([c, a]) => c === 'glide:overlay-show' && a && a.micOn === true && a.startedAt > 0),
      detail: JSON.stringify(ipcCalls.filter(([c]) => c.startsWith('glide:overlay'))) },
    { name: 'overlay hide IPC called',
      pass: ipcCalls.some(([c]) => c === 'glide:overlay-hide'), detail: '' },
    { name: 'overlay stop not exposed to main renderer (least privilege)',
      pass: !ipcCalls.some(([c]) => c === 'glide:overlay-stop'), detail: '' },
    { name: 'project save IPC called with .glide project + media',
      pass: ipcCalls.some(([c, a]) => c === 'glide:project-save' && a && a.project && a.project.app === 'glide' && Array.isArray(a.mediaFiles)),
      detail: JSON.stringify(ipcCalls.filter(([c]) => c.startsWith('glide:project')).map(([c]) => c)) },
    { name: 'autosave write IPC called',
      pass: ipcCalls.some(([c]) => c === 'glide:autosave-write'), detail: '' },
    { name: 'update check + install IPC called (no renderer URL)',
      pass: ipcCalls.some(([c]) => c === 'glide:update-check') &&
        ipcCalls.filter(([c]) => c === 'glide:update-install').every(([, a]) => a === undefined),
      detail: JSON.stringify(ipcCalls.filter(([c]) => c.startsWith('glide:update')).map(([c]) => c)) },
  ];
  out.results.push(...extra);
  out.total = out.results.length;
  out.passed = out.results.filter((r) => r.pass).length;
  for (const r of out.results) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
  }
  console.log(`INTERACTION_RESULT ${out.passed}/${out.total} passed` +
    (pageErrors.length ? ` pageErrors=${JSON.stringify(pageErrors)}` : ''));
  app.exit(out.passed === out.total && !pageErrors.length ? 0 : 1);
});
setTimeout(() => { console.error('interaction harness timeout'); app.exit(3); }, 300000); // slow VM: harness legitimately takes >120s
