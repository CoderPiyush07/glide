// TinyASR English pack cache: the Telegram TinyASR English pack is
// downloaded once from Hugging Face into userData/models/tinyasr and
// reused offline. Exact allowlist only — renderer sends 'en',
// never a URL or path. Downloads reuse model-download.js (resume,
// stall/cancel naming, HF redirect allowlist); this module owns pack
// layout, manifest + sha256 verification and size caps.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HF_BASE = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/';
const VAD_FILE = 'silero_vad.onnx.gz';
const PACKS = {
  en: { lang: 'en', label: 'English', file: 'en-ru-uk.tzf.gz', estimatedBytes: 35 * 1000 * 1000 },
};
const VAD_ESTIMATED_BYTES = 2 * 1000 * 1000;
const MANIFEST_NAME = '.glide-tinyasr-manifest.json';
// Hard caps: a hostile/compromised response cannot fill the disk.
const FILE_CAPS = { [VAD_FILE]: 8 * 1024 * 1024 };
for (const p of Object.values(PACKS)) FILE_CAPS[p.file] = 64 * 1024 * 1024;

function validLang(lang) { return Object.prototype.hasOwnProperty.call(PACKS, lang); }
function packFor(lang) { return validLang(lang) ? PACKS[lang] : null; }
function filesFor(lang) {
  const pack = packFor(lang);
  return pack ? [pack.file, VAD_FILE] : [];
}
function downloadUrl(file) {
  return Object.prototype.hasOwnProperty.call(FILE_CAPS, file) ? HF_BASE + file : null;
}
function isAllowedDownloadUrl(url) {
  return Object.keys(FILE_CAPS).some((f) => url === HF_BASE + f);
}
function packDir(base) { return path.join(base, 'tinyasr'); }
function estimatedBytes(lang) {
  const pack = packFor(lang);
  return pack ? pack.estimatedBytes + VAD_ESTIMATED_BYTES : 0;
}
function readManifest(dir) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST_NAME), 'utf8'));
    return data && typeof data === 'object' ? data : { version: 1, files: {} };
  } catch (_) { return { version: 1, files: {} }; }
}
function writeManifest(dir, manifest) {
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, MANIFEST_NAME);
  const tmp = dest + '.part';
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, files: manifest.files || {} }, null, 2));
  fs.renameSync(tmp, dest);
}
function sha256File(dest) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const input = fs.createReadStream(dest);
    input.on('error', reject);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', () => resolve(hash.digest('hex')));
  });
}
// Downloaded packs are gzip streams; anything else is not a pack.
function saneGzip(dest, size) {
  if (!size || size < 1024) return false;
  try {
    const fd = fs.openSync(dest, 'r');
    const buf = Buffer.alloc(2);
    fs.readSync(fd, buf, 0, 2, 0);
    fs.closeSync(fd);
    return buf[0] === 0x1f && buf[1] === 0x8b;
  } catch (_) { return false; }
}
function inspectPack(base, lang) {
  const pack = packFor(lang);
  const dir = packDir(base);
  if (!pack) return { ok: false, error: 'unknown TinyASR language', lang: String(lang || ''), dir, complete: false, files: [], downloadedBytes: 0, partialBytes: 0 };
  const manifest = readManifest(dir);
  let downloadedBytes = 0, partialBytes = 0;
  const files = filesFor(lang).map((rel) => {
    const dest = path.join(dir, rel);
    let size = 0, part = 0;
    try { size = fs.statSync(dest).size; } catch (_) {}
    try { part = fs.statSync(dest + '.part').size; } catch (_) {}
    const entry = manifest.files && manifest.files[rel];
    const valid = !!size && size <= FILE_CAPS[rel] && saneGzip(dest, size) &&
      (!entry || !entry.size || entry.size === size);
    if (valid) downloadedBytes += size;
    else partialBytes += Math.max(size, part);
    return { rel, size, partialBytes: part, valid, capBytes: FILE_CAPS[rel],
      hasSha256: !!(entry && /^[0-9a-f]{64}$/.test(entry.sha256 || '')) };
  });
  return { ok: true, lang, label: pack.label, file: pack.file, vadFile: VAD_FILE,
    dir, packPath: path.join(dir, pack.file), vadPath: path.join(dir, VAD_FILE),
    complete: files.every((f) => f.valid), files, downloadedBytes, partialBytes,
    estimatedBytes: estimatedBytes(lang) };
}
function inspectAll(base) {
  return { ok: true, dir: packDir(base), packs: Object.keys(PACKS).map((l) => inspectPack(base, l)) };
}
// Verify recorded hashes; a changed cached file is deleted so ensure
// re-downloads instead of feeding the worker tampered bytes. First-seen
// valid files get their hash recorded (trust on first use).
async function verifyOrRecordHashes(base, lang) {
  const dir = packDir(base);
  const manifest = readManifest(dir);
  manifest.files = manifest.files || {};
  let changed = false;
  for (const rel of filesFor(lang)) {
    const dest = path.join(dir, rel);
    let size = 0;
    try { size = fs.statSync(dest).size; } catch (_) { continue; }
    if (!size || size > FILE_CAPS[rel] || !saneGzip(dest, size)) continue;
    const entry = manifest.files[rel];
    if (entry && entry.size && entry.size !== size) continue;
    const digest = await sha256File(dest);
    if (entry && /^[0-9a-f]{64}$/.test(entry.sha256 || '')) {
      if (entry.sha256 !== digest) {
        try { fs.unlinkSync(dest); } catch (_) {}
        delete manifest.files[rel];
        changed = true;
      }
    } else {
      manifest.files[rel] = { size, sha256: digest, verifiedAt: new Date().toISOString() };
      changed = true;
    }
  }
  if (changed) writeManifest(dir, manifest);
}
// deps.download(url, dest, {signal, maxBytes, rel, onProgress})
// deps.onProgress({lang, file, loaded, total, overall, speedBps, etaSeconds})
async function ensurePack(base, lang, deps) {
  const pack = packFor(lang);
  if (!pack) return { ok: false, error: 'unknown TinyASR language' };
  const dir = packDir(base);
  fs.mkdirSync(dir, { recursive: true });
  await verifyOrRecordHashes(base, lang);
  let status = inspectPack(base, lang);
  if (status.complete) {
    return { ok: true, cached: true, downloadedBytes: 0, dir, lang,
      packPath: status.packPath, vadPath: status.vadPath, status };
  }
  const manifest = readManifest(dir);
  manifest.files = manifest.files || {};
  const totalEstimate = estimatedBytes(lang);
  let completedBytes = status.downloadedBytes;
  let totalBytes = Math.max(totalEstimate, completedBytes + status.partialBytes);
  let downloadedBytes = 0;
  const startedAt = Date.now();
  let lastProgressAt = startedAt, lastLoaded = completedBytes, speedBps = 0;
  const emit = (rel, loadedForFile, fileTotal) => {
    const loaded = Math.min(totalBytes, completedBytes + Math.max(0, loadedForFile || 0));
    const now = Date.now();
    const dt = (now - lastProgressAt) / 1000;
    if (dt >= 0.25 && loaded > lastLoaded) {
      const instant = (loaded - lastLoaded) / dt;
      speedBps = speedBps ? speedBps * 0.7 + instant * 0.3 : instant;
      lastProgressAt = now; lastLoaded = loaded;
    }
    if (deps && deps.onProgress) deps.onProgress({
      modelId: 'tinyasr-' + lang, variant: 'cpu', lang, file: rel,
      loaded, total: totalBytes, fileLoaded: loadedForFile || 0,
      fileTotal: fileTotal || 0, overall: totalBytes ? loaded / totalBytes : 0,
      speedBps, etaSeconds: speedBps > 0 ? Math.max(0, (totalBytes - loaded) / speedBps) : null,
      elapsedSeconds: (now - startedAt) / 1000,
    });
  };
  for (const rel of filesFor(lang)) {
    status = inspectPack(base, lang);
    const file = status.files.find((f) => f.rel === rel);
    if (file.valid) continue;
    const dest = path.join(dir, rel);
    if (file.size && !file.valid) { try { fs.unlinkSync(dest); } catch (_) {} }
    const resumeFrom = file.partialBytes || 0;
    const result = await deps.download(downloadUrl(rel), dest, {
      signal: deps.signal, maxBytes: FILE_CAPS[rel], rel,
      onProgress: (loaded, total) => {
        if (total) totalBytes = Math.max(totalBytes, completedBytes + total);
        emit(rel, loaded, total);
      },
    });
    const size = fs.statSync(dest).size;
    if (size > FILE_CAPS[rel] || !saneGzip(dest, size) ||
        (result && result.total && size !== result.total)) {
      throw new Error(`downloaded ${rel} failed validation — partial file kept for resume`);
    }
    manifest.files[rel] = { size, sha256: await sha256File(dest), verifiedAt: new Date().toISOString() };
    writeManifest(dir, manifest);
    completedBytes += size;
    downloadedBytes += Math.max(0, size - resumeFrom);
    totalBytes = Math.max(totalBytes, completedBytes);
    emit(rel, 0, size);
  }
  status = inspectPack(base, lang);
  return { ok: status.complete, cached: downloadedBytes === 0, downloadedBytes,
    dir, lang, packPath: status.packPath, vadPath: status.vadPath, status,
    error: status.complete ? undefined : 'TinyASR pack download incomplete' };
}
function deletePack(base, lang) {
  const pack = packFor(lang);
  if (!pack) return { ok: false, error: 'unknown TinyASR language' };
  const dir = packDir(base);
  const before = inspectPack(base, lang);
  // Delete the English pack only; the shared VAD stays cached.
  for (const suffix of ['', '.part']) {
    try { fs.unlinkSync(path.join(dir, pack.file + suffix)); } catch (_) {}
  }
  const manifest = readManifest(dir);
  if (manifest.files && manifest.files[pack.file]) {
    delete manifest.files[pack.file];
    writeManifest(dir, manifest);
  }
  return { ok: true, lang, deletedBytes: before.downloadedBytes, status: inspectPack(base, lang) };
}

module.exports = { PACKS, VAD_FILE, HF_BASE, FILE_CAPS, validLang, packFor,
  filesFor, downloadUrl, isAllowedDownloadUrl, packDir, estimatedBytes,
  inspectPack, inspectAll, ensurePack, deletePack, saneGzip };
