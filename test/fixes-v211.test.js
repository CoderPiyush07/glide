const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');

test('wireModelProgress is defined before captions use it (v0.21.0 crash)', () => {
  assert.match(app, /function wireModelProgress\(\) \{/);
  assert.match(app, /window\.glideAPI\.onModelProgress/);
  assert.ok(app.indexOf('function wireModelProgress') < app.indexOf('wireModelProgress();'),
    'definition must precede the ensureTinyAsrPack call site');
  // wired once only, progress mapped into downloading stage
  assert.match(app, /modelProgressWired/);
  assert.match(app, /setCaptionStage\('downloading', pct, text\)/);
});

test('preview cursor visible when paused, hidden only while playing', () => {
  assert.doesNotMatch(css, /^#stageWrap, #stage \{ cursor: none/m,
    'blanket cursor:none on preview must not return');
  assert.match(css, /#stageWrap, #stage \{ cursor: default; \}/);
  assert.match(css, /body\.playing #stageWrap, body\.playing #stage:not\(\.ann-drag\):not\(\.pos-drag\):not\(\.focus-pick\) \{ cursor: none; \}/);
  assert.match(app, /document\.body\.classList\.add\('playing'\)/);
  assert.match(app, /document\.body\.classList\.remove\('playing'\)/);
});
