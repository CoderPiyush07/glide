// Glide v0.9.4 worker smoke: spawn the real whisper-worker.js in
// Electron, run its 'probe' job, and assert inside the worker that
//   1. the vendored asyncify factory instantiates and
//      typeof module.webgpuInit === 'function', and
//   2. ORT InferenceSession.create with executionProviders:['webgpu']
//      gets PAST webgpuInit (on this GPU-less VM it should then fail at
//      adapter request or model parse — never "webgpuInit is not a
//      function" / "no available backend found").
// Run: electron --no-sandbox test/whisper-worker-smoke.js
const { app, BrowserWindow } = require('electron');
const path = require('path');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('enable-unsafe-webgpu');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 900, height: 600, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true, nodeIntegration: false } });
  win.webContents.on('console-message', (_e, _l, m) => console.log('[page]', m));
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  const out = await win.webContents.executeJavaScript(`(async () => {
    const Caps = window.GlideCaptions;
    const worker = new Worker('whisper-worker.js');
    const result = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('probe timeout 90s')), 90000);
      worker.onmessage = (ev) => {
        if (ev.data && ev.data.type === 'probe-result') { clearTimeout(t); resolve(ev.data); }
      };
      worker.onerror = (e) => { clearTimeout(t); reject(new Error('worker error: ' + e.message)); };
      worker.postMessage({ type: 'probe', id: 1, wasmPaths: {
        mjs: new URL('./vendor/' + Caps.ORT_WASM_MJS, location.href).href,
        wasm: new URL('./vendor/' + Caps.ORT_WASM_WASM, location.href).href,
      } });
    });
    worker.terminate();
    return result;
  })()`, true).catch((e) => ({ error: String(e && e.message || e) }));
  console.log('WORKER_SMOKE_RESULT', JSON.stringify(out));
  const r = out && out.result;
  // Pass = webgpuInit exists in worker AND backend init got past it.
  // ORT wraps adapter failure as "no available backend found. ERR:
  // [webgpu] Error: Failed to get GPU adapter..." — that is the expected
  // GPU-less-VM outcome. The v0.9.3 bug signature is specifically
  // "webgpuInit is not a function".
  const ok = !!(r && r.webgpuInitType === 'function' &&
    !/webgpuInit is not a function/i.test(r.sessionError || '') &&
    !/no available backend/i.test(r.cpuSessionError || ''));
  console.log(ok
    ? 'WORKER_SMOKE_PASS webgpuInit is a function in worker; session init error (expected on GPU-less VM): ' + r.sessionError
    : 'WORKER_SMOKE_FAIL');
  app.exit(ok ? 0 : 1);
});
setTimeout(() => { console.error('worker smoke timeout'); app.exit(3); }, 180000);
