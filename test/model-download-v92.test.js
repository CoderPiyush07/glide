// v0.9.2: one canonical model cache, exact variant only, resume/cancel,
// cache-hit zero network, confirmation before fallback downloads.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Store = require('../src/model-store.js');
const Caps = require('../src/captions-core.js');

function tmpBase() { return fs.mkdtempSync(path.join(os.tmpdir(), 'glide-models-')); }
function fileBytes(rel) {
  if (rel.endsWith('.onnx')) return Buffer.alloc(1024 * 1024 + 123, 7);
  if (rel === 'tokenizer.json') return Buffer.from(JSON.stringify({ pad: 'x'.repeat(120000) }));
  return Buffer.from(JSON.stringify({ ok: true, rel }));
}
function writeVariant(base, modelId, variant) {
  for (const rel of Store.MODEL_FILES_BY_VARIANT[variant]) {
    const dest = path.join(base, modelId, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, fileBytes(rel));
  }
}

test('cache hit: complete gpu-fp32 variant makes zero download calls', async () => {
  const base = tmpBase();
  writeVariant(base, 'Xenova/whisper-medium', 'gpu-fp32');
  let calls = 0;
  const res = await Store.ensureModel(base, 'Xenova/whisper-medium', 'gpu-fp32', {
    download: async () => { calls++; throw new Error('network should not run'); },
  });
  assert.equal(res.ok, true);
  assert.equal(res.cached, true);
  assert.equal(res.downloaded, 0);
  assert.equal(calls, 0);
  const status = Store.inspectModel(base, 'Xenova/whisper-medium');
  assert.deepEqual(status.completeVariants, ['gpu-fp32']);
  assert.equal(status.variants.cpu.complete, false);
});

test('exact variant only: gpu-fp32 ensure never requests CPU quantized files', async () => {
  const base = tmpBase();
  const urls = [];
  const res = await Store.ensureModel(base, 'Xenova/whisper-medium', 'gpu-fp32', {
    download: async (url, dest, opts) => {
      urls.push(url);
      const rel = url.split('/resolve/main/')[1];
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const bytes = fileBytes(rel);
      fs.writeFileSync(dest, bytes);
      opts.onProgress(bytes.length, bytes.length);
      return { bytes: bytes.length, total: bytes.length };
    },
  });
  assert.equal(res.ok, true);
  assert.ok(urls.some((u) => u.endsWith('onnx/encoder_model.onnx')));
  assert.ok(urls.some((u) => u.endsWith('onnx/decoder_model_merged_q4.onnx')));
  assert.equal(urls.some((u) => /quantized/.test(u)), false, urls.join(','));
  // second ensure is a pure cache hit
  let calls = 0;
  const again = await Store.ensureModel(base, 'Xenova/whisper-medium', 'gpu-fp32', {
    download: async () => { calls++; },
  });
  assert.equal(again.cached, true);
  assert.equal(calls, 0);
});

test('manifest exact sizes: truncated cached file is not trusted', async () => {
  const base = tmpBase();
  writeVariant(base, 'Xenova/whisper-base', 'cpu');
  await Store.ensureModel(base, 'Xenova/whisper-base', 'cpu', {
    download: async () => { throw new Error('cache hit expected'); },
  });
  const encoder = path.join(base, 'Xenova/whisper-base', 'onnx/encoder_model_quantized.onnx');
  fs.truncateSync(encoder, 1024 * 1024 + 10); // still >1MB, but not manifest size
  const status = Store.inspectModel(base, 'Xenova/whisper-base');
  assert.equal(status.variants.cpu.complete, false);
  assert.equal(status.variants.cpu.files.find((f) => f.rel.endsWith('encoder_model_quantized.onnx')).valid, false);
});

test('resume: partial .part byte count is passed to downloader', async () => {
  const base = tmpBase();
  const modelId = 'Xenova/whisper-base';
  // complete everything except encoder, leave encoder partial
  writeVariant(base, modelId, 'gpu-fp32');
  const encoder = path.join(base, modelId, 'onnx/encoder_model.onnx');
  fs.unlinkSync(encoder);
  fs.writeFileSync(encoder + '.part', Buffer.alloc(500000, 3));
  const seen = [];
  const res = await Store.ensureModel(base, modelId, 'gpu-fp32', {
    download: async (url, dest, opts) => {
      seen.push({ url, resumeFrom: opts.resumeFrom });
      const rel = url.split('/resolve/main/')[1];
      const bytes = fileBytes(rel);
      fs.writeFileSync(dest, bytes);
      try { fs.unlinkSync(dest + '.part'); } catch (_) {}
      opts.onProgress(bytes.length, bytes.length);
      return { bytes: bytes.length, total: bytes.length };
    },
  });
  assert.equal(res.ok, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].resumeFrom, 500000);
});

test('aggregate progress reports MB total, speed and ETA fields', async () => {
  const base = tmpBase();
  const events = [];
  await Store.ensureModel(base, 'Xenova/whisper-tiny', 'cpu', {
    onProgress: (p) => events.push(p),
    download: async (url, dest, opts) => {
      const rel = url.split('/resolve/main/')[1];
      const bytes = fileBytes(rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, bytes);
      opts.onProgress(Math.floor(bytes.length / 2), bytes.length);
      opts.onProgress(bytes.length, bytes.length);
      return { bytes: bytes.length, total: bytes.length };
    },
  });
  assert.ok(events.length > 0);
  const last = events[events.length - 1];
  assert.ok(last.loaded > 0 && last.total >= last.loaded);
  assert.ok('speedBps' in last && 'etaSeconds' in last);
  assert.equal(last.variant, 'cpu');
});

test('delete model removes cache and reports bytes', async () => {
  const base = tmpBase();
  writeVariant(base, 'Xenova/whisper-small', 'gpu-fp32');
  const before = Store.inspectModel(base, 'Xenova/whisper-small');
  assert.ok(before.downloadedBytes > 0);
  const res = Store.deleteModel(base, 'Xenova/whisper-small');
  assert.equal(res.ok, true);
  assert.equal(res.deletedBytes, before.downloadedBytes);
  assert.equal(fs.existsSync(path.join(base, 'Xenova/whisper-small')), false);
});

test('variant choice + fallback confirmation decision', () => {
  assert.equal(Caps.initialWhisperVariant('webgpu', false), 'gpu-fp32');
  assert.equal(Caps.initialWhisperVariant('webgpu', true), 'gpu');
  assert.equal(Caps.initialWhisperVariant('wasm', false), 'cpu');
  assert.equal(Caps.modelVariantSizeMB('Xenova/whisper-medium', 'gpu-fp32'), 1900);
  assert.equal(Caps.modelVariantSizeMB('Xenova/whisper-medium', 'cpu'), 740);
  assert.deepEqual(
    Caps.fallbackDownloadDecision({ variants: { cpu: { complete: true } } }, 'cpu'),
    { action: 'use-cached', variant: 'cpu', missingBytes: 0 });
  const confirm = Caps.fallbackDownloadDecision(
    { variants: { cpu: { complete: false, missingBytes: 740000000 } } }, 'cpu');
  assert.equal(confirm.action, 'confirm-download');
  assert.equal(confirm.missingBytes, 740000000);
});
