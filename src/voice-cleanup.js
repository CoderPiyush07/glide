// Voice Cleanup: DeepFilterNet3 (MIT OR Apache-2.0) full-strength
// offline denoise. The official binary (model embedded) is
// downloaded once on first use from the pinned GitHub release, SHA-256
// verified before it is ever run, then cached in userData/models.
// Windows: msvc exe. Linux x64: static musl build (no glibc coupling).
// Audio never leaves the PC. Renderer sends only a WAV buffer +
// strength; URL/path/args are owned here.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const https = require('https');
const { spawn } = require('child_process');

const VERSION = '0.5.6';
const PINS = {
  win32: {
    exeName: 'deep-filter.exe',
    url: 'https://github.com/Rikorose/DeepFilterNet/releases/download/v' +
      VERSION + '/deep-filter-' + VERSION + '-x86_64-pc-windows-msvc.exe',
    sha256: '75e11fa16445f560cb6b021521ddb89e89270d13b83089705d98776f58fd7915',
    size: 26912256,
  },
  linux: {
    exeName: 'deep-filter',
    url: 'https://github.com/Rikorose/DeepFilterNet/releases/download/v' +
      VERSION + '/deep-filter-' + VERSION + '-x86_64-unknown-linux-musl',
    sha256: '70775e251eee44c0f2451a1e833326cf8bcbbe304d3e7cd12851e6fce72ef7da',
    size: 36417296,
  },
};
function pinFor(platform, arch) {
  const p = platform || process.platform;
  const a = arch || process.arch;
  if (a !== 'x64') return null;
  return PINS[p] || null;
}
const EXE_NAME = (pinFor() || PINS.win32).exeName;
const DOWNLOAD_URL = (pinFor() || PINS.win32).url;
const EXPECTED_SHA256 = (pinFor() || PINS.win32).sha256;
const EXPECTED_SIZE = (pinFor() || PINS.win32).size;
const MAX_WAV_BYTES = 512 * 1024 * 1024;
const ALLOWED_HOSTS = ['github.com', 'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'];

function normalizeVoiceCleanup(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  let strength = Number(r.strength);
  if (!isFinite(strength)) strength = 100;
  return { enabled: r.enabled === true,
    strength: Math.max(0, Math.min(100, Math.round(strength))) };
}
// Slider % -> DeepFilterNet attenuation limit dB. 100% = full (100 dB,
// boss-approved default); lower mixes noisy signal back in.
function attenLimDb(strength) {
  const s = normalizeVoiceCleanup({ strength }).strength;
  if (s >= 100) return 100;
  return Math.round(6 + (s / 100) * 34); // 6..40 dB
}
function isWav(buf) {
  return Buffer.isBuffer(buf) && buf.length > 44 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE';
}
function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const input = fs.createReadStream(file);
    input.on('error', reject);
    input.on('data', (c) => h.update(c));
    input.on('end', () => resolve(h.digest('hex')));
  });
}
async function exeReady(exe, pin) {
  const p = pin || pinFor() || PINS.win32;
  try {
    if (fs.statSync(exe).size !== p.size) return false;
    return (await sha256File(exe)) === p.sha256;
  } catch (_) { return false; }
}
function download(url, dest, redirects, maxBytes) {
  return new Promise((resolve, reject) => {
    let host;
    try { host = new URL(url).hostname; } catch (_) { reject(new Error('bad download URL')); return; }
    if (ALLOWED_HOSTS.indexOf(host) === -1) {
      reject(new Error('blocked download host ' + host)); return;
    }
    const req = https.get(url, { headers: { 'User-Agent': 'Glide' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if ((redirects || 0) >= 5) { reject(new Error('too many redirects')); return; }
        download(new URL(res.headers.location, url).toString(), dest, (redirects || 0) + 1, maxBytes)
          .then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume(); reject(new Error('download HTTP ' + res.statusCode)); return;
      }
      const out = fs.createWriteStream(dest);
      let bytes = 0;
      res.on('data', (c) => {
        bytes += c.length;
        if (bytes > (maxBytes || EXPECTED_SIZE)) { req.destroy(new Error('download too large')); }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(bytes)));
      out.on('error', reject);
    });
    req.setTimeout(120000, () => req.destroy(new Error('download timed out')));
    req.on('error', reject);
  });
}
let ensurePromise = null;
async function ensureExe(modelsBase) {
  const pin = pinFor();
  if (!pin) throw new Error('Voice Cleanup is not available on this platform yet.');
  const dir = path.join(modelsBase, 'deepfilter');
  const exe = path.join(dir, pin.exeName);
  if (await exeReady(exe, pin)) {
    if (process.platform !== 'win32') { try { fs.chmodSync(exe, 0o755); } catch (_) {} }
    return exe;
  }
  if (!ensurePromise) {
    ensurePromise = (async () => {
      fs.mkdirSync(dir, { recursive: true });
      const part = exe + '.part';
      try { fs.unlinkSync(part); } catch (_) {}
      await download(pin.url, part, 0, pin.size);
      if (!(await exeReady(part, pin))) {
        try { fs.unlinkSync(part); } catch (_) {}
        throw new Error('Voice Cleanup pack failed verification — try again.');
      }
      try { fs.unlinkSync(exe); } catch (_) {}
      fs.renameSync(part, exe);
      if (process.platform !== 'win32') fs.chmodSync(exe, 0o755);
      return exe;
    })().finally(() => { ensurePromise = null; });
  }
  return ensurePromise;
}
// wavBuffer: 48 kHz mono WAV from renderer. Returns cleaned WAV Buffer.
async function cleanWav(modelsBase, wavBuffer, strength, deps) {
  const buf = Buffer.isBuffer(wavBuffer) ? wavBuffer : Buffer.from(wavBuffer || []);
  if (!isWav(buf)) return { ok: false, error: 'Voice Cleanup got unreadable audio.' };
  if (buf.length > MAX_WAV_BYTES) return { ok: false, error: 'Recording too long for Voice Cleanup.' };
  const run = deps && deps.run ? deps.run : null;
  let exe = null;
  if (!run) {
    if (!pinFor()) {
      return { ok: false, error: 'Voice Cleanup is not available on this platform yet.' };
    }
    try { exe = await ensureExe(modelsBase); }
    catch (e) { return { ok: false, error: 'Voice Cleanup pack download failed: ' + e.message }; }
  }
  const id = crypto.randomBytes(6).toString('hex');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'glide-voice-'));
  const input = path.join(work, 'in.wav');
  const outDir = path.join(work, 'out');
  try {
    fs.writeFileSync(input, buf);
    const args = ['-D', '-a', String(attenLimDb(strength)), '-o', outDir, input];
    if (run) await run(exe, args);
    else await new Promise((resolve, reject) => {
      const child = spawn(exe, args, { windowsHide: true });
      let err = '';
      const timer = setTimeout(() => { child.kill(); reject(new Error('timed out')); }, 30 * 60 * 1000);
      child.stderr.on('data', (c) => { err = (err + c).slice(-2000); });
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error('DeepFilterNet exited ' + code + (err ? ': ' + err.trim().slice(-300) : '')));
      });
    });
    const out = path.join(outDir, 'in.wav');
    const cleaned = fs.readFileSync(out);
    if (!isWav(cleaned)) return { ok: false, error: 'Voice Cleanup produced unreadable audio.' };
    return { ok: true, wav: new Uint8Array(cleaned), attenLimDb: attenLimDb(strength) };
  } catch (e) {
    return { ok: false, error: 'Voice Cleanup failed: ' + e.message };
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) {}
  }
}
module.exports = { VERSION, PINS, pinFor, DOWNLOAD_URL, EXPECTED_SHA256, EXPECTED_SIZE,
  normalizeVoiceCleanup, attenLimDb, isWav, ensureExe, cleanWav };
