// Canonical Whisper model cache shared by Electron main (downloads) and
// renderer/transformers.js (localModelPath). One directory, one manifest,
// exact byte sizes recorded after each verified download. Existing valid
// files are adopted into the manifest instead of being downloaded again.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MODEL_COMMON = [
  'config.json', 'generation_config.json', 'preprocessor_config.json',
  'tokenizer.json', 'tokenizer_config.json',
];
const MODEL_FILES_BY_VARIANT = {
  cpu: MODEL_COMMON.concat(['onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']),
  gpu: MODEL_COMMON.concat(['onnx/encoder_model_fp16.onnx', 'onnx/decoder_model_merged_q4.onnx']),
  'gpu-fp32': MODEL_COMMON.concat(['onnx/encoder_model.onnx', 'onnx/decoder_model_merged_q4.onnx']),
  'gpu-fp32full': MODEL_COMMON.concat(['onnx/encoder_model.onnx', 'onnx/decoder_model_merged.onnx']),
};
const VARIANTS = Object.keys(MODEL_FILES_BY_VARIANT);
const MODELS = [
  'Xenova/whisper-tiny', 'Xenova/whisper-base',
  'Xenova/whisper-small', 'Xenova/whisper-medium',
];
// Approximate one-time download totals (MB, decimal) by exact variant.
// Used only for the first progress denominator / confirmation copy; the
// manifest stores exact bytes after download and progress switches to the
// server's Content-Length as soon as each file starts.
const ESTIMATED_MB = {
  'Xenova/whisper-tiny': { cpu: 42, gpu: 40, 'gpu-fp32': 61, 'gpu-fp32full': 76 },
  'Xenova/whisper-base': { cpu: 80, gpu: 90, 'gpu-fp32': 164, 'gpu-fp32full': 210 },
  'Xenova/whisper-small': { cpu: 252, gpu: 320, 'gpu-fp32': 590, 'gpu-fp32full': 760 },
  'Xenova/whisper-medium': { cpu: 740, gpu: 1035, 'gpu-fp32': 1900, 'gpu-fp32full': 2450 },
};
const MANIFEST_NAME = '.glide-model-manifest.json';

// v0.16.1: the model id is an exact allowlist, never a pattern — a crafted
// id ('../../x', another HF repo) must not turn the cache dir or the
// download URL into an arbitrary path/repo.
function validModelId(id) { return MODELS.indexOf(id) !== -1; }
function isValidVariant(variant) { return VARIANTS.indexOf(variant) !== -1; }
function normalizeVariant(variant) {
  return MODEL_FILES_BY_VARIANT[variant] ? variant : 'cpu';
}
function modelDir(base, modelId) {
  if (!validModelId(modelId)) return null;
  const dir = path.resolve(base, modelId);
  const root = path.resolve(base);
  return dir.startsWith(root + path.sep) ? dir : null;
}
// Download URL is built only from the allowlisted id + allowlisted file.
const ALL_MODEL_FILES = Array.from(new Set(
  VARIANTS.flatMap((v) => MODEL_FILES_BY_VARIANT[v])));
function modelDownloadUrl(modelId, rel) {
  if (!validModelId(modelId) || ALL_MODEL_FILES.indexOf(rel) === -1) return null;
  return `https://huggingface.co/${modelId}/resolve/main/${rel}`;
}
function isAllowedModelDownloadUrl(url) {
  if (typeof url !== 'string') return false;
  return MODELS.some((id) => ALL_MODEL_FILES.some(
    (rel) => url === modelDownloadUrl(id, rel)));
}
// Redirect targets HF actually uses (LFS / xet bridge). https only.
function isAllowedModelRedirectUrl(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return false;
    return u.hostname === 'huggingface.co' ||
      u.hostname.endsWith('.huggingface.co') || u.hostname.endsWith('.hf.co');
  } catch (_) { return false; }
}
// Size caps from the variant estimate with headroom: a hostile/compromised
// response cannot fill the disk. JSON sidecars are tiny; tokenizer.json is
// a few MB. One .onnx can be most of the variant total, so its cap is the
// variant cap. Total = estimate * 1.5 + 64 MB.
function variantCapBytes(modelId, variant) {
  return Math.round(estimatedBytes(modelId, variant) * 1.5) + 64 * 1024 * 1024;
}
function fileCapBytes(modelId, variant, rel) {
  if (rel === 'tokenizer.json') return 32 * 1024 * 1024;
  if (rel.endsWith('.json')) return 4 * 1024 * 1024;
  return variantCapBytes(modelId, variant);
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
function estimatedBytes(modelId, variant) {
  const byVariant = ESTIMATED_MB[modelId] || ESTIMATED_MB['Xenova/whisper-base'];
  return Math.round((byVariant[normalizeVariant(variant)] || byVariant.cpu) * 1e6);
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
function saneFile(rel, dest, size) {
  if (!size || size <= 0) return false;
  if (rel.endsWith('.onnx')) return size > 1024 * 1024;
  if (rel === 'tokenizer.json') return size > 100 * 1024;
  if (rel.endsWith('.json')) {
    try { JSON.parse(fs.readFileSync(dest, 'utf8')); return true; } catch (_) { return false; }
  }
  return true;
}
function inspectModel(base, modelId) {
  const id = String(modelId || '');
  if (!validModelId(id)) {
    return { ok: false, error: 'unknown model id', modelId: id, path: base,
      modelDir: null, downloadedBytes: 0, variants: {}, completeVariants: [] };
  }
  const dir = modelDir(base, id);
  const manifest = readManifest(dir);
  const variants = {};
  let downloadedBytes = 0;
  const counted = new Set();
  for (const variant of VARIANTS) {
    const files = MODEL_FILES_BY_VARIANT[variant].map((rel) => {
      const dest = path.join(dir, rel);
      let size = 0, partialBytes = 0;
      try { size = fs.statSync(dest).size; } catch (_) {}
      try { partialBytes = fs.statSync(dest + '.part').size; } catch (_) {}
      const entry = manifest.files && manifest.files[rel];
      const expected = entry && entry.size;
      const cap = fileCapBytes(id, variant, rel);
      // Hash is verified in ensureModel (async); inspect stays cheap and
      // only reports whether a recorded hash exists to verify against.
      const valid = !!size && size <= cap && saneFile(rel, dest, size) &&
        (!expected || expected === size);
      if (valid && !counted.has(rel)) { counted.add(rel); downloadedBytes += size; }
      return { rel, size, partialBytes, expectedBytes: expected || null,
        capBytes: cap, hasSha256: !!(entry && /^[0-9a-f]{64}$/.test(entry.sha256 || '')), valid };
    });
    const complete = files.every((f) => f.valid);
    const presentBytes = files.reduce((sum, f) => sum + (f.valid ? f.size : 0), 0);
    const partialBytes = files.reduce((sum, f) => sum + (!f.valid ? Math.max(f.size, f.partialBytes) : 0), 0);
    variants[variant] = {
      variant, complete, files, presentBytes, partialBytes,
      estimatedBytes: estimatedBytes(id, variant),
      missingBytes: complete ? 0 : Math.max(0, estimatedBytes(id, variant) - presentBytes - partialBytes),
    };
  }
  return {
    ok: validModelId(id), modelId: id, path: base, modelDir: dir,
    downloadedBytes, variants,
    completeVariants: VARIANTS.filter((v) => variants[v].complete),
  };
}
function inspectAll(base) {
  return { ok: true, path: base, models: MODELS.map((id) => inspectModel(base, id)) };
}
function adoptValidFiles(base, modelId) {
  if (!validModelId(modelId)) return inspectModel(base, modelId);
  const status = inspectModel(base, modelId);
  const manifest = readManifest(status.modelDir);
  manifest.files = manifest.files || {};
  let changed = false;
  for (const variant of VARIANTS) {
    for (const file of status.variants[variant].files) {
      if (!file.valid) continue;
      const old = manifest.files[file.rel];
      if (!old || old.size !== file.size) {
        manifest.files[file.rel] = { size: file.size, variant, verifiedAt: new Date().toISOString() };
        changed = true;
      } // same size: keep any recorded sha256 untouched
    }
  }
  if (changed) writeManifest(status.modelDir, manifest);
  return inspectModel(base, modelId);
}

// Verify (or first-record) sha256 for the chosen variant's present files.
// A recorded hash that no longer matches means the cached file changed
// under us: delete it + its manifest entry so ensure re-downloads it
// instead of feeding transformers.js a tampered model. Files adopted from
// pre-v0.16.1 caches have no hash yet; recording one now is trust-on-first
// -use for bytes already on the user's disk (nothing better exists without
// pinned upstream hashes). Returns true if anything was invalidated.
async function verifyOrRecordHashes(base, id, chosen) {
  const dir = modelDir(base, id);
  const manifest = readManifest(dir);
  manifest.files = manifest.files || {};
  let changed = false;
  let invalidated = false;
  for (const rel of MODEL_FILES_BY_VARIANT[chosen]) {
    const dest = path.join(dir, rel);
    let size = 0;
    try { size = fs.statSync(dest).size; } catch (_) { continue; }
    if (!size || size > fileCapBytes(id, chosen, rel) || !saneFile(rel, dest, size)) continue;
    const entry = manifest.files[rel];
    if (entry && entry.size && entry.size !== size) continue; // size gate handles it
    const digest = await sha256File(dest);
    if (entry && /^[0-9a-f]{64}$/.test(entry.sha256 || '')) {
      if (entry.sha256 !== digest) {
        try { fs.unlinkSync(dest); } catch (_) {}
        delete manifest.files[rel];
        changed = true; invalidated = true;
      }
    } else {
      manifest.files[rel] = { size, sha256: digest, variant: chosen,
        verifiedAt: new Date().toISOString() };
      changed = true;
    }
  }
  if (changed) writeManifest(dir, manifest);
  return invalidated;
}

// deps.download(url, dest, {signal, resumeFrom, maxBytes, onProgress}) -> {bytes,total}
// deps.onProgress(event) receives aggregate byte progress.
async function ensureModel(base, modelId, variant, deps) {
  const id = String(modelId || '');
  if (!validModelId(id)) return { ok: false, error: 'unknown model id' };
  if (variant !== undefined && variant !== null && variant !== '' && !isValidVariant(variant)) {
    return { ok: false, error: 'unknown model variant' };
  }
  const chosen = normalizeVariant(variant);
  const files = MODEL_FILES_BY_VARIANT[chosen];
  const totalCap = variantCapBytes(id, chosen);
  let status = adoptValidFiles(base, id);
  await verifyOrRecordHashes(base, id, chosen);
  status = inspectModel(base, id);
  let info = status.variants[chosen];
  if (info.complete) {
    return { ok: true, path: base, modelDir: status.modelDir, downloaded: 0,
      downloadedBytes: 0, cached: true, variant: chosen, status };
  }

  const manifest = readManifest(status.modelDir);
  manifest.files = manifest.files || {};
  let completedBytes = info.presentBytes;
  let totalBytes = Math.max(info.estimatedBytes, completedBytes + info.partialBytes);
  let downloadedFiles = 0;
  let downloadedBytes = 0;
  const startedAt = Date.now();
  let lastProgressAt = startedAt;
  let lastLoaded = completedBytes;
  let speedBps = 0;

  const emit = (rel, loadedForFile, fileTotal, phase) => {
    const loaded = Math.min(totalBytes, completedBytes + Math.max(0, loadedForFile || 0));
    const now = Date.now();
    const dt = (now - lastProgressAt) / 1000;
    if (dt >= 0.25 && loaded > lastLoaded) {
      const instant = (loaded - lastLoaded) / dt;
      speedBps = speedBps ? speedBps * 0.7 + instant * 0.3 : instant;
      lastProgressAt = now; lastLoaded = loaded;
    }
    if (deps && deps.onProgress) deps.onProgress({
      modelId: id, variant: chosen, file: rel, phase: phase || 'downloading',
      loaded, total: totalBytes, fileLoaded: loadedForFile || 0, fileTotal: fileTotal || 0,
      overall: totalBytes ? loaded / totalBytes : 0,
      speedBps, etaSeconds: speedBps > 0 ? Math.max(0, (totalBytes - loaded) / speedBps) : null,
      elapsedSeconds: (now - startedAt) / 1000,
    });
  };

  for (const rel of files) {
    status = inspectModel(base, id);
    const file = status.variants[chosen].files.find((f) => f.rel === rel);
    if (file.valid) continue;
    const dest = path.join(status.modelDir, rel);
    // A complete-looking but manifest-mismatched/oversize file is corrupt;
    // a .part is kept and resumed. Never delete partial progress on
    // cancel/error (oversize partials are dropped by the downloader cap).
    if (file.size && !file.valid) { try { fs.unlinkSync(dest); } catch (_) {} }
    const resumeFrom = file.partialBytes || 0;
    const url = modelDownloadUrl(id, rel);
    if (!url) return { ok: false, error: 'model file is not allowlisted' };
    const maxBytes = Math.min(fileCapBytes(id, chosen, rel),
      Math.max(0, totalCap - completedBytes));
    if (!maxBytes) throw new Error(`model download exceeds the size cap for ${id} (${chosen})`);
    downloadedFiles++;
    const result = await deps.download(url, dest, {
      signal: deps.signal, resumeFrom, maxBytes, rel,
      onProgress: (loaded, total) => {
        if (total) {
          // Replace this file's estimate with the server's exact total.
          const otherEstimate = Math.max(0, totalBytes - completedBytes - Math.max(resumeFrom, loaded));
          totalBytes = completedBytes + total + Math.min(otherEstimate, Math.max(0, info.estimatedBytes - completedBytes - total));
          totalBytes = Math.max(totalBytes, completedBytes + total);
        }
        emit(rel, loaded, total);
      },
    });
    const size = fs.statSync(dest).size;
    if (size > maxBytes || completedBytes + size > totalCap) {
      try { fs.unlinkSync(dest); } catch (_) {}
      throw new Error(`downloaded ${rel} exceeds the size cap for ${id} (${chosen}) — file discarded`);
    }
    if (!saneFile(rel, dest, size) || (result && result.total && size !== result.total)) {
      throw new Error(`downloaded ${rel} failed validation — partial file kept for resume`);
    }
    const sha256 = await sha256File(dest);
    manifest.files[rel] = { size, sha256, variant: chosen, verifiedAt: new Date().toISOString() };
    writeManifest(status.modelDir, manifest);
    completedBytes += size;
    downloadedBytes += Math.max(0, size - resumeFrom);
    totalBytes = Math.max(totalBytes, completedBytes);
    emit(rel, 0, size, 'file-complete');
  }
  status = adoptValidFiles(base, id);
  return { ok: true, path: base, modelDir: status.modelDir, downloaded: downloadedFiles,
    downloadedBytes, cached: downloadedFiles === 0, variant: chosen, status };
}

function deleteModel(base, modelId) {
  const id = String(modelId || '');
  if (!validModelId(id)) return { ok: false, error: 'unknown model id' };
  const dir = modelDir(base, id);
  if (!dir) return { ok: false, error: 'model path escapes the models folder' };
  const before = inspectModel(base, id);
  // Confined delete: resolve symlinks on both sides; a model dir (or its
  // Xenova parent) linked outside the models base must not take the
  // target with it — remove only the link in that case.
  let target = dir;
  try {
    const realBase = fs.realpathSync(base);
    const realDir = fs.realpathSync(dir);
    if (realDir !== realBase && !realDir.startsWith(realBase + path.sep)) {
      const linkStat = fs.lstatSync(dir);
      if (linkStat.isSymbolicLink()) fs.unlinkSync(dir);
      else return { ok: false, error: 'model path escapes the models folder' };
      return { ok: true, modelId: id, deletedBytes: 0, status: inspectModel(base, id) };
    }
    target = realDir;
  } catch (_) { /* not downloaded yet: rmSync force below is a no-op */ }
  fs.rmSync(target, { recursive: true, force: true });
  return { ok: true, modelId: id, deletedBytes: before.downloadedBytes, status: inspectModel(base, id) };
}

module.exports = {
  MODEL_COMMON, MODEL_FILES_BY_VARIANT, VARIANTS, MODELS, ESTIMATED_MB,
  MANIFEST_NAME, validModelId, isValidVariant, normalizeVariant, estimatedBytes,
  modelDir, modelDownloadUrl, isAllowedModelDownloadUrl,
  isAllowedModelRedirectUrl, variantCapBytes, fileCapBytes, sha256File,
  inspectModel, inspectAll, adoptValidFiles, ensureModel, deleteModel,
};
