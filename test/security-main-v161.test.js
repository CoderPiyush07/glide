// v0.16.1 security fix (main/preload/model/project-media scope):
// IPC sender validation, approved-path registry, navigation/permission
// guards, model allowlist+caps+sha256, project media confinement,
// malformed-project atomicity, native-helper crash safety.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const PM = require('../src/project-media.js');
const Store = require('../src/model-store.js');
const { glidePathFromArgv, isGlideProjectPath } = require('../src/file-assoc.js');

const src = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');
function tmpDir(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }

// ---------- project media confinement ----------
test('resolveProjectMediaPath: relative refs confined to project dir', () => {
  const base = 'C:\\Users\\p\\Videos\\Glide Projects';
  const ok = PM.resolveProjectMediaPath(base, 'demo-media/clip.webm');
  assert.equal(ok.path, 'C:/Users/p/Videos/Glide Projects/demo-media/clip.webm');
  assert.equal(ok.rel, 'demo-media/clip.webm');
  assert.ok(PM.resolveProjectMediaPath(base, 'demo-media\\clip.webm'));
  assert.ok(PM.resolveProjectMediaPath('/home/p/projects', 'a-media/clip.webm'));
});

test('resolveProjectMediaPath: traversal, UNC, remote, absolute-outside rejected', () => {
  const base = 'C:/Users/p/Projects';
  for (const ref of [
    '../secret.webm', 'a-media/../../secret.webm', '..\\secret.webm',
    '\\\\evil-host\\share\\clip.webm', '//evil-host/share/clip.webm',
    'https://evil.example/clip.webm', 'file:///C:/Windows/win.ini',
    'C:/Windows/System32/config.webm', 'D:/other/clip.webm',
    '/etc/passwd', '', '   ', null, 42, 'a-media/clip.webm\u0000.png',
  ]) {
    assert.equal(PM.resolveProjectMediaPath(base, ref), null, JSON.stringify(ref));
  }
});

test('resolveProjectMediaPath: absolute inside project dir allowed (legacy)', () => {
  const base = 'C:/Users/p/Projects';
  const ok = PM.resolveProjectMediaPath(base, 'c:\\users\\p\\projects\\demo-media\\clip.webm');
  assert.ok(ok);
  assert.equal(ok.rel, 'demo-media/clip.webm');
  // autosave base = userData: same confinement applies
  assert.equal(PM.resolveProjectMediaPath('C:/Users/p/AppData/Roaming/Glide',
    '../OtherApp/secret.webm'), null);
  assert.ok(PM.resolveProjectMediaPath('C:/Users/p/AppData/Roaming/Glide',
    'autosave-media/clip.webm'));
});

test('isPathWithinDir / isUncOrRemotePath', () => {
  assert.equal(PM.isPathWithinDir('C:/a/b', 'c:\\A\\B\\c.webm'), true);
  assert.equal(PM.isPathWithinDir('C:/a/b', 'C:/a/bc.webm'), false);
  assert.equal(PM.isUncOrRemotePath('\\\\host\\share\\x'), true);
  assert.equal(PM.isUncOrRemotePath('https://x/y'), true);
  assert.equal(PM.isUncOrRemotePath('C:\\Users\\p\\x.webm'), false);
});

// ---------- malformed project schema + bg sanitize ----------
const VALID = { app: 'glide', version: 1, name: 'Demo',
  media: { kind: 'recording', file: 'demo-media/clip.webm', voiceoverFiles: [] },
  edit: { bgCustomImage: null, bgCustomColor: '#5b3df0' } };

test('validateProjectObject accepts Glide projects, rejects malformed', () => {
  assert.equal(PM.validateProjectObject(VALID).ok, true);
  assert.equal(PM.validateProjectObject({ ...VALID, extraFutureField: 1 }).ok, true);
  for (const bad of [null, [], 'x', { app: 'other', version: 1 },
    { app: 'glide', version: 2 }, { app: 'glide' },
    { ...VALID, media: 'nope' }, { ...VALID, edit: [1] },
    { ...VALID, media: { kind: 'hologram' } },
    { ...VALID, media: { file: 42 } },
    { ...VALID, media: { voiceoverFiles: [{ id: 'a', file: 'x'.repeat(2000) }] } },
    { ...VALID, name: 'x'.repeat(501) }]) {
    const v = PM.validateProjectObject(bad);
    assert.equal(v.ok, false, JSON.stringify(bad).slice(0, 80));
    assert.match(v.error, /Invalid Glide project file/);
  }
  assert.ok(PM.MAX_PROJECT_BYTES >= 8 * 1024 * 1024);
});

test('sanitizeProjectEdit: bg image/color cannot be remote or CSS injection', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const edit = { bgCustomImage: png, bgCustomColor: '#112233' };
  PM.sanitizeProjectEdit(edit);
  assert.equal(edit.bgCustomImage, png);
  assert.equal(edit.bgCustomColor, '#112233');
  for (const evil of ['https://evil.example/x.png', 'file:///C:/x.png',
    'x);background:url(https://evil.example)', 'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,' + 'A'.repeat(PM.MAX_BG_IMAGE_CHARS)]) {
    const e = { bgCustomImage: evil, bgCustomColor: 'red;evil' };
    PM.sanitizeProjectEdit(e);
    assert.equal(e.bgCustomImage, null, evil.slice(0, 40));
    assert.equal(e.bgCustomColor, '#5b3df0');
  }
  const polluted = JSON.parse('{"a":{"__proto__":{"x":1}},"constructor":{"y":2}}');
  PM.sanitizeProjectEdit(polluted);
  assert.equal({}.x, undefined);
  assert.equal(Object.keys(polluted.a).includes('__proto__'), false);
});

test('plainDialogText caps and strips control/newline spoofing', () => {
  assert.equal(PM.plainDialogText('hi\nthere\u0007 you', 100), 'hi there you');
  assert.equal(PM.plainDialogText('x'.repeat(500), 40).length, 40);
  assert.equal(PM.plainDialogText(null, 40), '');
  assert.equal(PM.plainDialogText({ toString: () => 'evil' }, 40), '');
});

test('media role/ext allowlists', () => {
  for (const r of ['clip', 'cam', 'audio', 'music', 'voiceover', 'voiceover-voice-abc-1']) {
    assert.equal(PM.isValidMediaRole(r), true, r);
  }
  for (const r of ['../evil', 'clip/../../x', 'voiceover-../x', '', 'exe']) {
    assert.equal(PM.isValidMediaRole(r), false, r);
  }
  assert.equal(PM.isValidMediaExt('webm'), true);
  assert.equal(PM.isValidMediaExt('exe'), false);
  assert.equal(PM.isValidMediaExt('glide'), false);
});

// ---------- model store ----------
test('model allowlist is exact: traversal and other repos rejected', async () => {
  for (const id of Store.MODELS) assert.equal(Store.validModelId(id), true);
  for (const id of ['../../etc', 'Xenova/whisper-base/../../x', 'evil/whisper-base',
    'Xenova/whisper-huge', 'Xenova\\whisper-base', '', null]) {
    assert.equal(Store.validModelId(id), false, String(id));
    assert.equal(Store.modelDir('/tmp/models', id), null);
    assert.equal(Store.inspectModel('/tmp/models', id).ok, false);
    assert.equal(Store.deleteModel('/tmp/models', id).ok, false);
    assert.equal((await Store.ensureModel('/tmp/models', id, 'cpu',
      { download: async () => { throw new Error('must not download'); } })).ok, false);
  }
  assert.equal(Store.isValidVariant('cpu'), true);
  assert.equal(Store.isValidVariant('../../x'), false);
  const badVariant = await Store.ensureModel(tmpDir('glide-m-'),
    'Xenova/whisper-base', 'evil-variant', { download: async () => {} });
  assert.equal(badVariant.ok, false);
});

test('model download URL + redirect allowlists', () => {
  assert.equal(Store.modelDownloadUrl('Xenova/whisper-base', 'onnx/encoder_model.onnx'),
    'https://huggingface.co/Xenova/whisper-base/resolve/main/onnx/encoder_model.onnx');
  assert.equal(Store.modelDownloadUrl('Xenova/whisper-base', '../../etc/passwd'), null);
  assert.equal(Store.modelDownloadUrl('evil/model', 'config.json'), null);
  assert.equal(Store.isAllowedModelDownloadUrl(
    'https://huggingface.co/Xenova/whisper-tiny/resolve/main/config.json'), true);
  assert.equal(Store.isAllowedModelDownloadUrl(
    'https://huggingface.co/evil/model/resolve/main/config.json'), false);
  assert.equal(Store.isAllowedModelRedirectUrl('https://cdn-lfs.huggingface.co/x'), true);
  assert.equal(Store.isAllowedModelRedirectUrl('https://cas-bridge.xethub.hf.co/x'), true);
  assert.equal(Store.isAllowedModelRedirectUrl('https://evil.example/x'), false);
  assert.equal(Store.isAllowedModelRedirectUrl('http://huggingface.co/x'), false);
});

test('model size caps derive from estimates with headroom', () => {
  for (const id of Store.MODELS) {
    for (const v of Store.VARIANTS) {
      assert.ok(Store.variantCapBytes(id, v) > Store.estimatedBytes(id, v), `${id} ${v}`);
      assert.ok(Store.fileCapBytes(id, v, 'config.json') <= 4 * 1024 * 1024);
      assert.ok(Store.fileCapBytes(id, v, 'tokenizer.json') <= 32 * 1024 * 1024);
    }
  }
});

function fileBytes(rel) {
  if (rel.endsWith('.onnx')) return Buffer.alloc(1024 * 1024 + 123, 7);
  if (rel === 'tokenizer.json') return Buffer.from(JSON.stringify({ pad: 'x'.repeat(120000) }));
  return Buffer.from(JSON.stringify({ ok: true, rel }));
}
function fakeDownload(counter) {
  return async (url, dest, opts) => {
    if (counter) counter.calls++;
    assert.ok(Store.isAllowedModelDownloadUrl(url), url);
    assert.ok(opts.maxBytes > 0, 'downloader receives a size cap');
    const rel = url.split('/resolve/main/')[1];
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const bytes = fileBytes(rel);
    fs.writeFileSync(dest, bytes);
    if (opts.onProgress) opts.onProgress(bytes.length, bytes.length);
    return { bytes: bytes.length, total: bytes.length };
  };
}

test('manifest records sha256 after download; same-size tamper re-downloads', async () => {
  const base = tmpDir('glide-models-');
  const id = 'Xenova/whisper-tiny';
  const counter = { calls: 0 };
  const res = await Store.ensureModel(base, id, 'cpu', { download: fakeDownload(counter) });
  assert.equal(res.ok, true);
  const dir = Store.modelDir(base, id);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, Store.MANIFEST_NAME), 'utf8'));
  for (const rel of Store.MODEL_FILES_BY_VARIANT.cpu) {
    const entry = manifest.files[rel];
    assert.ok(entry && /^[0-9a-f]{64}$/.test(entry.sha256), rel);
    const digest = crypto.createHash('sha256')
      .update(fs.readFileSync(path.join(dir, rel))).digest('hex');
    assert.equal(entry.sha256, digest, rel);
  }
  // cache hit: zero downloads while hashes verify
  counter.calls = 0;
  const again = await Store.ensureModel(base, id, 'cpu', { download: fakeDownload(counter) });
  assert.equal(again.cached, true);
  assert.equal(counter.calls, 0);
  // tamper one byte, same size: hash mismatch must invalidate + re-download
  const encoder = path.join(dir, 'onnx/encoder_model_quantized.onnx');
  const buf = fs.readFileSync(encoder);
  buf[10] ^= 0xff;
  fs.writeFileSync(encoder, buf);
  counter.calls = 0;
  const healed = await Store.ensureModel(base, id, 'cpu', { download: fakeDownload(counter) });
  assert.equal(healed.ok, true);
  assert.equal(counter.calls, 1, 'only the tampered file re-downloads');
});

test('oversize downloaded file is discarded, not adopted', async () => {
  const base = tmpDir('glide-models-');
  await assert.rejects(
    Store.ensureModel(base, 'Xenova/whisper-tiny', 'cpu', {
      download: async (url, dest) => {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.alloc(5 * 1024 * 1024, 1)); // config.json cap is 4 MB
        return { bytes: 5 * 1024 * 1024, total: 5 * 1024 * 1024 };
      },
    }),
    /size cap/);
  const dir = Store.modelDir(base, 'Xenova/whisper-tiny');
  assert.equal(fs.existsSync(path.join(dir, 'config.json')), false);
});

test('deleteModel is confined to the models base (symlink escape)', async () => {
  const base = tmpDir('glide-models-');
  const outside = tmpDir('glide-outside-');
  const sentinel = path.join(outside, 'keep.txt');
  fs.writeFileSync(sentinel, 'keep');
  const dir = Store.modelDir(base, 'Xenova/whisper-tiny');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  try { fs.symlinkSync(outside, dir, 'junction'); } catch (_) { return; }
  const res = Store.deleteModel(base, 'Xenova/whisper-tiny');
  assert.equal(res.ok, true);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'keep', 'target contents untouched');
});

// ---------- file association ----------
test('file-assoc rejects control chars and overlong paths', () => {
  assert.equal(isGlideProjectPath('C:\\a\\b.glide'), true);
  assert.equal(isGlideProjectPath('C:\\a\\b.glide\n--evil'), false);
  assert.equal(isGlideProjectPath('x'.repeat(5000) + '.glide'), false);
  assert.equal(glidePathFromArgv(['--screenshot=x.png', 'C:\\a\\b.glide']), 'C:\\a\\b.glide');
});

// ---------- main / preload wiring (static) ----------
test('main: every IPC channel is sender-validated', () => {
  const main = src('main.js');
  const raw = main.match(/ipcMain\.(handle|on)\(/g) || [];
  assert.equal(raw.length, 3, 'raw ipcMain only inside handleMain/onMain/onOverlay helpers');
  assert.match(main, /function handleMain\(channel, fn\)/);
  assert.match(main, /event\.sender === win\.webContents/);
  assert.match(main, /event\.sender === overlayWin\.webContents/);
  assert.match(main, /frameIsAppFile\(event\.senderFrame, 'index\.html'\)/);
  assert.match(main, /frameIsAppFile\(event\.senderFrame, 'overlay\.html'\)/);
  assert.match(main, /onOverlay\('glide:overlay-stop'/);
  assert.match(main, /onOverlay\('glide:overlay-pause'/);
  // overlay channels are the ONLY onOverlay registrations
  assert.equal((main.match(/onOverlay\('glide:/g) || []).length, 2);
});

test('main: navigation, window-open, permission, display-media guards', () => {
  const main = src('main.js');
  assert.match(main, /setWindowOpenHandler/);
  assert.match(main, /will-navigate/);
  assert.match(main, /will-attach-webview/);
  assert.match(main, /setPermissionRequestHandler/);
  assert.match(main, /setPermissionCheckHandler/);
  assert.match(main, /sandbox: true/);
  assert.doesNotMatch(main, /sources\[0\]/, 'no fallback to first screen');
  assert.match(main, /frame !== win\.webContents\.mainFrame/);
});

test('main: path gates for save-to, existingPath, open-path, sourcePath', () => {
  const main = src('main.js');
  assert.match(main, /GLIDE_EXPORT_TEST_PATH/);
  assert.match(main, /save-to is only available for the export-test target/);
  assert.match(main, /isApprovedProjectPath\(existingPath\)/);
  assert.match(main, /isApprovedProjectPath\(filePath\)/);
  assert.match(main, /isApprovedMediaSource\(mf\.sourcePath\)/);
  assert.match(main, /resolveProjectMediaPath/);
  assert.match(main, /MAX_PROJECT_BYTES/);
  assert.match(main, /validateProjectObject/);
  assert.match(main, /plainText\(message, 1000\)/, 'confirm dialog text capped/plain');
});

test('main: native helper crash safety + global error handlers', () => {
  const main = src('main.js');
  assert.match(main, /process\.on\('uncaughtException'/);
  assert.match(main, /process\.on\('unhandledRejection'/);
  assert.match(main, /proc\.stdin\.on\('error'/);
  assert.match(main, /writeNativeCommand/);
  assert.match(main, /did not stop in time/, 'native-stop timeout resolves');
  assert.match(main, /proc\.exitCode !== null/, 'already-exited helper resolves');
});

test('preload split: overlay gets stop/pause/state only', () => {
  const overlay = src('preload-overlay.js');
  const keys = [...overlay.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(keys.sort(), ['onOverlayState', 'overlayPause', 'overlayStop']);
  const main = src('preload.js');
  assert.doesNotMatch(main, /overlayStop:|overlayPause:|onOverlayState:/);
  assert.match(src('main.js'), /preload-overlay\.js/);
});
