// Manual verification: Whisper tiny in the real Electron renderer (WASM),
// JFK sample -> transcript with timestamps. Not part of unit suite (network
// model download ~42MB first run, cached after).
const { app, BrowserWindow } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const cacheUrl = pathToFileURL(path.join(__dirname, '..', '.scratch', '.cache')).href + '/';
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 900, height: 600, show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  win.webContents.on('console-message', (_e, _l, m) => console.log('[page]', m));
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await new Promise((r) => setTimeout(r, 800));
  const audioPath = path.join(__dirname, '..', '.scratch', 'jfk.raw');
  const out = await win.webContents.executeJavaScript(`(async () => {
    const mod = await import('./vendor/transformers.web.min.js');
    const { pipeline, env } = mod;
    env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = '${cacheUrl}';
    env.backends.onnx.wasm.wasmPaths = {
      mjs: new URL('./vendor/ort-wasm-simd-threaded.asyncify.mjs', location.href).href,
      wasm: new URL('./vendor/ort-wasm-simd-threaded.asyncify.wasm', location.href).href,
    };
    env.backends.onnx.wasm.numThreads = 1;
    const t0 = Date.now();
    const asr = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
      dtype: 'q8', device: 'wasm',
      progress_callback: (p) => { if (p.status === 'progress' && Math.round(p.progress) % 50 === 0) console.log('dl', p.file, Math.round(p.progress)); },
    });
    const loadMs = Date.now() - t0;
    const buf = await (await fetch('file://${audioPath}')).arrayBuffer();
    const audio = new Float32Array(buf);
    const t1 = Date.now();
    const res = await asr(audio, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5, language: 'english', task: 'transcribe' });
    return { loadMs, inferMs: Date.now() - t1, text: res.text, chunks: res.chunks };
  })()`, true);
  console.log('WHISPER_ELECTRON_RESULT', JSON.stringify(out));
  app.exit(out.text && out.text.toLowerCase().includes('fellow americans') ? 0 : 1);
});
setTimeout(() => { console.error('whisper electron timeout'); app.exit(3); }, 600000);
