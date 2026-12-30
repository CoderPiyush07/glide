const { app, BrowserWindow } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const configUrl = pathToFileURL(path.join(__dirname, '..', '.scratch', '.cache', 'Xenova', 'whisper-tiny', 'config.json')).href;
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 900, height: 600, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false } });
  win.webContents.on('console-message', (_e, _l, m) => console.log('[page]', m));
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await new Promise((r) => setTimeout(r, 600));
  const out = await win.webContents.executeJavaScript(`(async () => {
    const log = [];
    try {
      log.push('importing transformers');
      const mod = await import('./vendor/transformers.web.min.js');
      log.push('imported keys=' + Object.keys(mod).slice(0,8).join(','));
      const { env } = mod;
      log.push('env backends=' + JSON.stringify(Object.keys(env.backends || {})));
      env.allowLocalModels = false; env.useBrowserCache = true;
      if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
        env.backends.onnx.wasm.wasmPaths = {
          mjs: new URL('./vendor/ort-wasm-simd-threaded.asyncify.mjs', location.href).href,
          wasm: new URL('./vendor/ort-wasm-simd-threaded.asyncify.wasm', location.href).href,
        };
        env.backends.onnx.wasm.numThreads = 1;
        log.push('wasmPaths set');
      } else log.push('no onnx wasm backend object');
      log.push('fetching local model config');
      const r = await fetch('${configUrl}');
      log.push('config status=' + r.status + ' len=' + (await r.text()).length);
      const r2 = await fetch('./vendor/ort-wasm-simd-threaded.asyncify.mjs');
      log.push('vendor fetch status=' + r2.status);
      log.push('caches=' + (typeof caches !== 'undefined'));
      if (typeof caches !== 'undefined') {
        const c = await caches.open('glide-test');
        await c.put('https://example.com/x', new Response('hi'));
        log.push('cache put ok');
      }
    } catch (e) { log.push('ERROR ' + (e && e.stack || e)); }
    return log;
  })()`, true);
  console.log(out.join('\n'));
  app.exit(0);
});
setTimeout(() => { console.error('debug timeout'); app.exit(3); }, 90000);
