const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');

test('v152 deleted area is totally blank (no hatch, no text)', () => {
  assert.ok(!app.includes('deleted footage, not in export'));
  const gap = css.slice(css.indexOf('/* Deleted area: totally blank'));
  assert.match(gap, /\.clip-gap \{[^}]*background: #101012; border: 0;/);
  assert.ok(!/\.clip-gap \{[^}]*repeating-linear-gradient/.test(gap));
});

test('v152 drags are rAF-coalesced transform drags with cached layout', () => {
  assert.match(app, /snapPts = state\.snapOn \? snapPoints\(\) : null/);
  assert.match(app, /requestAnimationFrame\(applyMove\)/);
  assert.match(app, /el\.style\.transform = `translate\(\$\{dxPx\}px/);
  assert.match(css, /will-change: transform; transition: none !important/);
  // trim drag must not rebuild clip blocks per move
  assert.match(app, /updateTrimUI\(true\)/);
});

test('v152 playhead drag-scrub only by its head', () => {
  assert.match(app, /\$\('playheadHandle'\)\.addEventListener\('pointerdown'/);
  assert.match(css, /#playheadHandle \{[^}]*pointer-events: auto; cursor: grab;/);
  assert.match(css, /width: 24px; height: 24px/);
  // timeline/ruler: click seeks, travel does not scrub
  assert.match(app, /Math\.hypot\(uv\.clientX - x0, uv\.clientY - y0\) <= 5/);
  assert.ok(html.includes('Drag to scrub the playhead'));
});

test('v152 clip bar endings calmer', () => {
  const tail = css.slice(css.indexOf('Clip bar endings, less busy'));
  assert.match(tail, /\.trim-handle \{[^}]*width: 5px/);
  assert.match(tail, /#wavePlaceholder \{ opacity: \.38; \}/);
});
