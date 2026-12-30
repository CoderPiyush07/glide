// v0.15.4: delete voiceover = audio + captions gone; project menu clicks
// (header stacking covered the menu with the preview canvas).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Caps = require('../src/captions-core.js');

const vo1 = { id: 'voice-1', start: 1000, end: 3000 };
const vo2 = { id: 'voice-2', start: 6000, end: 8000 };

test('legacy captions: overlapping deleted voiceover removed, others kept', () => {
  const segs = [
    { id: 0, start: 1000, end: 2900, text: 'first line' },
    { id: 1, start: 6000, end: 7900, text: 'second line' },
    { id: 2, start: 10000, end: 11500, text: 'clip line' },
  ];
  const out = Caps.removeCaptionsForVoiceover(segs, vo1, [vo2]);
  assert.deepStrictEqual(out.kept.map((s) => s.text), ['second line', 'clip line']);
  assert.deepStrictEqual(out.removed.map((s) => s.text), ['first line']);
  assert.deepStrictEqual(out.kept.map((s) => s.id), [0, 1]);
});

test('legacy captions: line mostly outside deleted range stays', () => {
  const segs = [{ id: 0, start: 2500, end: 5500, text: 'spans out' }];
  const out = Caps.removeCaptionsForVoiceover(segs, vo1, []);
  assert.strictEqual(out.kept.length, 1);
  assert.strictEqual(out.removed.length, 0);
});

test('provenance: clip-sourced line stays, voiceover-only line goes', () => {
  const segs = Caps.tagCaptionSources([
    { id: 0, start: 1000, end: 2900, text: 'voice only' },
    { id: 1, start: 6000, end: 7900, text: 'second voice' },
  ], [vo1, vo2], false);
  assert.deepStrictEqual(segs[0].srcVoiceIds, ['voice-1']);
  assert.strictEqual(segs[0].srcClip, false);
  const out = Caps.removeCaptionsForVoiceover(segs, vo1, [vo2]);
  assert.deepStrictEqual(out.kept.map((s) => s.text), ['second voice']);

  const withClip = Caps.tagCaptionSources([
    { id: 0, start: 1000, end: 2900, text: 'also in clip' },
  ], [vo1], true);
  const out2 = Caps.removeCaptionsForVoiceover(withClip, vo1, []);
  assert.strictEqual(out2.kept.length, 1, 'clip speech line survives voiceover delete');
});

test('header stacks above preview canvas so project menu receives clicks', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  const header = css.match(/header \{[^}]*\}/)[0];
  assert.ok(/position:\s*relative/.test(header));
  assert.ok(/z-index:\s*15/.test(header), 'header z-index above canvas, below sheets');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(app.includes("querySelectorAll('[data-project-action]')"));
  assert.ok(app.includes('removeCaptionsForVoiceover'));
  assert.ok(app.includes('manualCaptionSuppressed'));
});
