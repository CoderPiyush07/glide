// v0.16.3: caption timing (word timestamps grouped) + uninstaller data options.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Caps = require('../src/captions-core.js');

test('word chunks group into lines, lead-in applied, pause breaks', () => {
  const segs = Caps.groupWordChunks([
    { timestamp: [5.64, 6.04], text: 'And' },
    { timestamp: [6.04, 6.34], text: 'so' },
    { timestamp: [6.34, 6.72], text: 'my' },
    { timestamp: [8.80, 9.68], text: 'asked' },
  ], 14000);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].text, 'And so my');
  // onset was 5.30s in the real-Whisper fixture; start must be within 0.3s
  assert.ok(Math.abs(segs[0].start - 5300) <= 300, `start ${segs[0].start}`);
  assert.equal(segs[1].start, 8800 - Caps.CAPTION_LEAD_IN_MS);
});

test('segment-level fallback chunks pass through; long lines break at 42 chars', () => {
  const seg = Caps.groupWordChunks([{ timestamp: [1, 3], text: 'hello world again' }], 10000);
  assert.deepEqual(seg.map((s) => s.text), ['hello world again']);
  const words = Array.from({ length: 20 }, (_, i) => ({
    timestamp: [i * 0.3, i * 0.3 + 0.25], text: 'word' + i,
  }));
  const grouped = Caps.groupWordChunks(words, 10000);
  assert.ok(grouped.length > 1);
  grouped.forEach((s) => assert.ok(s.text.length <= 48, s.text));
});

test('caption offset normalizes to -2..+2s in 50ms steps', () => {
  assert.equal(Caps.normalizeCaptionOffsetMs(0), 0);
  assert.equal(Caps.normalizeCaptionOffsetMs(1234), 1250);
  assert.equal(Caps.normalizeCaptionOffsetMs(99999), 2000);
  assert.equal(Caps.normalizeCaptionOffsetMs(-99999), -2000);
  assert.equal(Caps.normalizeCaptionOffsetMs('junk'), 0);
});

test('worker requests word timestamps; app groups them + offset slider wired', () => {
  const worker = fs.readFileSync(path.join(__dirname, '..', 'src', 'whisper-worker.js'), 'utf8');
  assert.match(worker, /return_timestamps: 'word'/);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(app, /groupWordChunks\(allChunks/);
  assert.match(app, /captionOffsetMs/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.match(html, /id="captionOffset" min="-2" max="2"/);
});

test('uninstaller deletes models/app data by default, projects only explicit', () => {
  const nsi = fs.readFileSync(path.join(__dirname, '..', 'installer', 'glide.nsi'), 'utf8');
  assert.match(nsi, /StrCpy \$UnDeleteModels 1/); // default on (incl. silent)
  assert.match(nsi, /StrCpy \$UnDeleteProjects 0/); // default off
  assert.match(nsi, /\/KEEPMODELS/);
  assert.match(nsi, /\/DELETEPROJECTS/);
  assert.match(nsi, /UninstPage custom un\.OptionsPageCreate/);
  assert.match(nsi, /RMDir \/r "\$APPDATA\\glide"/);
  assert.match(nsi, /RMDir \/r "\$LOCALAPPDATA\\glide"/);
  assert.match(nsi, /\$\{If\} \$UnDeleteProjects == 1[\s\S]*Glide Projects/);
  assert.doesNotMatch(nsi, /models in app data are intentionally left untouched/);
});
