// v0.16.2 real-network proof: fresh Small GPU fp32+q4 download from
// Hugging Face through the production downloader + model-store, with a
// deliberate user-cancel mid-encoder to prove partial resume.
// Run: node test/model-download-real-v162.js [baseDir]
// Not part of `npm test` (downloads ~590 MB once, cached afterwards).
'use strict';
const fs = require('fs');
const path = require('path');
const Store = require('../src/model-store');
const { createDownloader } = require('../src/model-download');

async function main() {
  const base = process.argv[2] || '/tmp/glide-models-real-v162';
  const id = 'Xenova/whisper-small';
  const variant = 'gpu-fp32';
  const dl = createDownloader({ fetchImpl: (u, o) => fetch(u, o) });
  const before = Store.inspectModel(base, id).variants[variant];
  console.log('before complete=', before.complete, 'present=', before.presentBytes,
    'partial=', before.partialBytes);

  if (!before.complete) {
    // Phase 1: cancel mid-encoder like a user pressing Cancel.
    const ctrl = new AbortController();
    let cancelledAt = 0;
    try {
      await Store.ensureModel(base, id, variant, {
        signal: ctrl.signal, download: dl.downloadFile,
        onProgress: (p) => {
          if (p.file === 'onnx/encoder_model.onnx' && p.fileLoaded > 8 * 1024 * 1024 &&
              !cancelledAt) {
            cancelledAt = p.fileLoaded;
            console.log('cancelling at encoder bytes', cancelledAt);
            ctrl.abort();
          }
        },
      });
      console.log('phase1 unexpectedly completed without cancel');
    } catch (e) {
      console.log('phase1 error code=', e.code, 'message=', e.message);
      if (e.code !== 'user-cancelled') throw e;
    }
    const part = path.join(Store.modelDir(base, id), 'onnx/encoder_model.onnx.part');
    const partSize = fs.existsSync(part) ? fs.statSync(part).size : 0;
    console.log('partial kept bytes=', partSize);
    // A resumed cache may complete in phase 1 (encoder already done);
    // only a fresh cache must leave a partial after the cancel.
    const nowComplete = Store.inspectModel(base, id).variants[variant].complete;
    if (!nowComplete && !(partSize > 8 * 1024 * 1024)) {
      throw new Error('partial not kept for resume');
    }

    // Phase 2: resume to completion; first encoder progress must start
    // at/above the partial size (no restart from zero).
    let firstEncoderLoaded = null;
    const t0 = Date.now();
    const res = await Store.ensureModel(base, id, variant, {
      download: dl.downloadFile,
      onProgress: (p) => {
        if (p.file === 'onnx/encoder_model.onnx' && firstEncoderLoaded === null) {
          firstEncoderLoaded = p.fileLoaded;
        }
        if (p.phase === 'file-complete') {
          console.log('file complete', p.file, p.fileTotal);
        }
      },
    });
    console.log('phase2 ok=', res.ok, 'downloadedFiles=', res.downloaded,
      'seconds=', Math.round((Date.now() - t0) / 1000),
      'firstEncoderLoaded=', firstEncoderLoaded, 'partialWas=', partSize);
    if (!res.ok) throw new Error('ensure failed');
    if (firstEncoderLoaded !== null && firstEncoderLoaded < partSize) {
      throw new Error('resume restarted from zero');
    }
  }

  const status = Store.inspectModel(base, id);
  const info = status.variants[variant];
  console.log('final complete=', info.complete, 'presentBytes=', info.presentBytes);
  for (const f of info.files) {
    console.log(' ', f.rel, f.size, 'valid=', f.valid, 'sha256=', f.hasSha256);
    if (!f.valid || !f.hasSha256) throw new Error('invalid/unhashed ' + f.rel);
  }
  // Cache hit: second ensure downloads nothing.
  const again = await Store.ensureModel(base, id, variant, {
    download: async () => { throw new Error('must not download on cache hit'); },
  });
  console.log('cache hit ok=', again.ok, 'cached=', again.cached);
  console.log('REAL_DOWNLOAD_PASS');
}
main().catch((e) => { console.error('REAL_DOWNLOAD_FAIL', e); process.exit(1); });
