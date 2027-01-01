// TinyASR English only: pack cache/download store,
// pack cache/download store, and the exact download-URL allowlist.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const Caps = require('../src/captions-core');
const store = require('../src/tinyasr-store');
const modelStore = require('../src/model-store');

test('TinyASR English is the only captions engine/pack', () => {
  assert.strictEqual(Caps.TINYASR_PACK.lang, 'en');
  assert.strictEqual(Caps.normalizeCaptionEngine, undefined);
  assert.deepStrictEqual(Object.keys(store.PACKS), ['en']);
});

test('English pack agrees between captions-core and store; Hindi rejected', () => {
  assert.strictEqual(Caps.TINYASR_PACK.file, store.PACKS.en.file);
  assert.strictEqual(store.validLang('en'), true);
  assert.strictEqual(store.validLang('hi'), false);
  assert.strictEqual(store.packFor('hi'), null);
});

test('download allowlist is exact: 2 TinyASR URLs, nothing else', () => {
  for (const url of modelStore.TINYASR_DOWNLOAD_URLS) {
    assert.strictEqual(modelStore.isAllowedModelDownloadUrl(url), true, url);
    assert.strictEqual(store.isAllowedDownloadUrl(url), true, url);
  }
  assert.strictEqual(modelStore.TINYASR_DOWNLOAD_URLS.length, 2);
  const blocked = [
    'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/fr.tzf.gz',
    'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-ru-uk.tzf.gz?x=1',
    'https://evil.example/models/en-ru-uk.tzf.gz',
    'http://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-ru-uk.tzf.gz',
  ];
  for (const url of blocked) {
    assert.strictEqual(modelStore.isAllowedModelDownloadUrl(url), false, url);
    assert.strictEqual(store.isAllowedDownloadUrl(url), false, url);
  }
  assert.strictEqual(store.downloadUrl('../../etc/passwd'), null);
  assert.strictEqual(store.validLang('fr'), false);
  assert.strictEqual(store.validLang('__proto__'), false);
});

function gz(size, seed) { // stored (level 0) so size survives gzip
  return zlib.gzipSync(Buffer.alloc(size, seed), { level: 0 });
}
function tmpBase() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'glide-tinyasr-'));
}
function fakeDownload(payloads, calls) {
  return async (url, dest, opts) => {
    calls.push({ url, rel: opts.rel, maxBytes: opts.maxBytes });
    const body = payloads[opts.rel];
    assert.ok(body, 'unexpected download ' + opts.rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, body);
    if (opts.onProgress) opts.onProgress(body.length, body.length);
    return { bytes: body.length, total: body.length, resumedFrom: 0 };
  };
}

test('ensurePack downloads pack+VAD once, then serves from cache', async () => {
  const base = tmpBase();
  const payloads = {
    'en-ru-uk.tzf.gz': gz(200000, 7),
    'silero_vad.onnx.gz': gz(50000, 3),
  };
  const calls = [];
  const progress = [];
  const first = await store.ensurePack(base, 'en', {
    download: fakeDownload(payloads, calls),
    onProgress: (p) => progress.push(p),
  });
  assert.strictEqual(first.ok, true);
  assert.strictEqual(first.cached, false);
  assert.strictEqual(calls.length, 2);
  assert.ok(calls.every((c) => c.maxBytes > 0 && c.maxBytes <= 64 * 1024 * 1024));
  assert.ok(progress.length && progress[progress.length - 1].overall <= 1);
  assert.ok(fs.existsSync(first.packPath) && fs.existsSync(first.vadPath));

  const second = await store.ensurePack(base, 'en', {
    download: async () => { throw new Error('must not download'); },
  });
  assert.strictEqual(second.ok, true);
  assert.strictEqual(second.cached, true);
  assert.strictEqual((await store.ensurePack(base, 'hi', { download: async () => { throw new Error('must not download'); } })).ok, false);
});

test('tampered cached pack is invalidated and re-downloaded', async () => {
  const base = tmpBase();
  const payloads = {
    'en-ru-uk.tzf.gz': gz(150000, 5),
    'silero_vad.onnx.gz': gz(40000, 2),
  };
  await store.ensurePack(base, 'en', { download: fakeDownload(payloads, []) });
  const packPath = store.inspectPack(base, 'en').packPath;
  const bytes = fs.readFileSync(packPath);
  bytes[bytes.length - 10] ^= 0xff; // same size, different hash
  fs.writeFileSync(packPath, bytes);
  const calls = [];
  const again = await store.ensurePack(base, 'en', {
    download: fakeDownload(payloads, calls),
  });
  assert.strictEqual(again.ok, true);
  assert.deepStrictEqual(calls.map((c) => c.rel), ['en-ru-uk.tzf.gz']);
});

test('non-gzip download is rejected; delete frees only that pack', async () => {
  const base = tmpBase();
  await assert.rejects(
    store.ensurePack(base, 'en', {
      download: fakeDownload({
        'en-ru-uk.tzf.gz': Buffer.alloc(100000, 1), // not gzip
        'silero_vad.onnx.gz': gz(40000, 2),
      }, []),
    }),
    /failed validation/);
  assert.strictEqual(store.inspectPack(base, 'en').complete, false);

  const payloads = {
    'en-ru-uk.tzf.gz': gz(120000, 4),
    'silero_vad.onnx.gz': gz(40000, 2),
  };
  await store.ensurePack(base, 'en', { download: fakeDownload(payloads, []) });
  const del = store.deletePack(base, 'en');
  assert.strictEqual(del.ok, true);
  assert.ok(del.deletedBytes > 0);
  assert.strictEqual(store.inspectPack(base, 'en').complete, false);
  // shared VAD survives the delete
  assert.ok(fs.existsSync(path.join(store.packDir(base), store.VAD_FILE)));
  assert.strictEqual(store.deletePack(base, 'fr').ok, false);
});

test('worker + UI wiring present, no Whisper/language picker', () => {
  const root = path.join(__dirname, '..');
  const worker = fs.readFileSync(path.join(root, 'src/tinyasr-worker.js'), 'utf8');
  assert.match(worker, /tinyasr_load/);
  assert.match(worker, /tinyasr_file_push/);
  assert.ok(fs.existsSync(path.join(root, 'src/vendor/tinyasr.wasm')));
  assert.ok(fs.existsSync(path.join(root, 'src/vendor/LICENSE-tinyasr')));
  assert.ok(!fs.existsSync(path.join(root, 'src/whisper-worker.js')));
  const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  assert.match(html, /English captions on-device with TinyASR/);
  assert.doesNotMatch(html, /id="captionEngine"|id="captionLang"|id="captionModel"|id="captionDevice"/);
  const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  assert.match(app, /new Worker\('tinyasr-worker\.js'\)/);
  assert.doesNotMatch(app, /whisper/i);
});

test('TinyASR accuracy: beam 4 + context biasing wired in worker', () => {
  const worker = fs.readFileSync(path.join(__dirname, '..', 'src', 'tinyasr-worker.js'), 'utf8');
  assert.match(worker, /tinyasr_file_new\(model, langPtr\[0\], 4,/);
  assert.match(worker, /tinyasr_file_set_context\(session, ctx\[0\], 0, 0, 2\.0\)/);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(app, /prepareAudioForTinyAsr\(decoded\.audio\)/);
  assert.match(app, /applyVocabCorrections\(segments,/);
});

test('vocab post-correction fixes near-misses, keeps punctuation', () => {
  const segs = [
    { id: 0, start: 0, end: 1000, text: 'welcome to glid, open abletonn now' },
    { id: 1, start: 1000, end: 2000, text: 'the glide path is smooth' },
    { id: 2, start: 2000, end: 3000, text: 'totally unrelated words here' },
  ];
  const out = Caps.applyVocabCorrections(segs, 'Glide, Ableton');
  assert.strictEqual(out[0].text, 'welcome to Glide, open Ableton now');
  assert.strictEqual(out[1].text, 'the Glide path is smooth');
  assert.strictEqual(out[2].text, 'totally unrelated words here');
  assert.strictEqual(Caps.applyVocabCorrections(segs, ''), segs);
});

test('TinyASR audio prep normalizes without gating quiet onsets', () => {
  const n = 16000;
  const input = new Float32Array(n);
  for (let i = 0; i < n; i++) input[i] = 0.02 * Math.sin(2 * Math.PI * 200 * i / 16000);
  const prep = Caps.prepareAudioForTinyAsr(input);
  assert.ok(prep.rmsAfter > 0.08 && prep.rmsAfter < 0.14, 'rms ' + prep.rmsAfter);
  assert.ok(prep.peakAfter <= 0.95);
  // second half at same level: no gate ducking (ratio stays ~1)
  const half = (a, b) => Math.sqrt(prep.audio.slice(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
  assert.ok(Math.abs(half(0, 8000) / half(8000, 16000) - 1) < 0.1);
});

test('double cursor guard: stage hides OS cursor, redraw only for native frames', () => {
  const root = path.join(__dirname, '..');
  const css = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
  // OS cursor hidden only while playing (drawn cursor visible then);
  // paused hover must show the real cursor (v0.21.1 boss report).
  assert.match(css, /body\.playing #stage:not\(\.ann-drag\):not\(\.pos-drag\):not\(\.focus-pick\) \{ cursor: none; \}/);
  assert.doesNotMatch(css, /^#stageWrap, #stage \{ cursor: none/m);
  const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  assert.match(app, /setCursorMode\(recMode === 'native' \? 'native' : 'single'\)/);
  assert.match(app, /state\.sourceKind === 'imported' \? 'none'/);
  assert.match(app, /state\.cursorShow && state\.cursorMode === 'native'/);
});
