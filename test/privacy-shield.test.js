const test = require('node:test');
const assert = require('node:assert');
const Privacy = require('../src/privacy-shield');
const Ann = require('../src/annotations');

const line = (text, x, y, w = 0.3, h = 0.04) => ({ text, x, y, w, h });

test('detect email/api/phone + label password/otp', () => {
  const dets = Privacy.detect([
    line('Email piyush.demo@example.com', 0.1, 0.1, 0.6),
    line('sk-abcdefgh12345678', 0.3, 0.2, 0.4),
    line('+91 98765 43210', 0.3, 0.3, 0.3),
    line('Password', 0.1, 0.4, 0.15), line('hunter2secret', 0.3, 0.4, 0.25),
    line('OTP Code', 0.1, 0.5, 0.15), line('482913', 0.3, 0.5, 0.12),
    line('Name Demo User', 0.1, 0.6, 0.4),
  ]);
  assert.deepStrictEqual(dets.map(d => d.kind).sort(),
    ['api_key', 'email', 'otp', 'password', 'phone']);
});

test('buildTracks interpolates + temporal union, boxAt follows scroll', () => {
  const samples = [0, 100, 200].map((t, i) => ({
    t, dets: [{ kind: 'email', text: 'a@b.com',
      box: { x: 0.3, y: 0.2 + i * 0.1, w: 0.3, h: 0.04 } }],
  }));
  const tracks = Privacy.buildTracks(samples, 1000);
  assert.strictEqual(tracks.length, 1);
  const mid = Privacy.boxAt(tracks[0].keyframes, 150);
  assert.ok(mid.y >= 0.2 && mid.y < 0.4, 'interpolated y ' + mid.y);
  assert.ok(tracks[0].keyframes[0].h > 0.04, 'temporal union expands');
});

test('annotation normalize keeps privacy keyframes, label', () => {
  const a = Ann.normalize({ type: 'blur', start: 0, end: 1000, privacy: true,
    privacyKind: 'email', keyframes: [{ t: 0, x: .1, y: .1, w: .2, h: .05 }] }, 5000);
  assert.strictEqual(a.privacy, true);
  assert.strictEqual(a.keyframes.length, 1);
  assert.strictEqual(Ann.label(a), 'Privacy: Email');
});

test('windows OCR JSON parse: BOM, warnings, utf16 NULs, garbage', () => {
  const { parseOcrJson, PS_SCRIPT } = require('../src/windows-ocr');
  assert.strictEqual(parseOcrJson('\ufeff{"width":10,"lines":[]}').width, 10);
  assert.strictEqual(parseOcrJson('WARNING: host\n{"width":11,"lines":[]}\n').width, 11);
  assert.strictEqual(parseOcrJson('{"width":12,"lines":[]}'.split('').join('\u0000')).width, 12);
  assert.strictEqual(parseOcrJson('not json'), null);
  assert.match(PS_SCRIPT, /WriteAllText\(\$OutPath/); // JSON to file, not stdout
});

test('captions: pack bytes via IPC buffers, no worker file fetch', () => {
  const fs = require('fs');
  const worker = fs.readFileSync('src/tinyasr-worker.js', 'utf8');
  const app = fs.readFileSync('src/app.js', 'utf8');
  const main = fs.readFileSync('src/main.js', 'utf8');
  assert.doesNotMatch(worker, /fetch\(|DecompressionStream\(/);
  assert.match(app, /tinyAsrPackBytes/);
  assert.match(main, /glide:tinyasr-pack-bytes/);
  assert.match(main, /gunzipSync/);
});
