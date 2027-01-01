const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const VC = require('../src/voice-cleanup');
function wav() { const b = Buffer.alloc(44 + 960); b.write('RIFF',0); b.write('WAVE',8); return b; }
test('normalize defaults full strength, clamps', () => {
  assert.deepStrictEqual(VC.normalizeVoiceCleanup(null), { enabled: false, strength: 100 });
  assert.deepStrictEqual(VC.normalizeVoiceCleanup({ enabled: true, strength: 250 }), { enabled: true, strength: 100 });
  assert.strictEqual(VC.attenLimDb(100), 100);
  assert.ok(VC.attenLimDb(50) < VC.attenLimDb(100));
});
test('pinned pack url/hash', () => {
  assert.match(VC.DOWNLOAD_URL, /Rikorose\/DeepFilterNet\/releases\/download\/v0\.5\.6\/.*windows-msvc\.exe$/);
  assert.match(VC.EXPECTED_SHA256, /^[0-9a-f]{64}$/);
});
test('cleanWav runs engine with -D full atten, returns wav', async () => {
  let argsSeen;
  const res = await VC.cleanWav(os.tmpdir(), wav(), 100, { run: async (exe, args) => {
    argsSeen = args;
    const out = args[args.indexOf('-o') + 1];
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'in.wav'), wav());
  }});
  assert.strictEqual(res.ok, true);
  assert.ok(argsSeen.includes('-D'));
  assert.strictEqual(argsSeen[argsSeen.indexOf('-a') + 1], '100');
});
test('cleanWav rejects non-wav', async () => {
  const res = await VC.cleanWav(os.tmpdir(), Buffer.from('nope'), 100, { run: async () => {} });
  assert.strictEqual(res.ok, false);
});
