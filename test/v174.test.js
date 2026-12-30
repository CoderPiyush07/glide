'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('v0.17.4 gradient presets: 18 total incl dark metallic set', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const block = app.match(/const GRADIENT_BGS = \[([\s\S]*?)\];/)[1];
  const pairs = [...block.matchAll(/\['(#[0-9a-f]{6})',\s*'(#[0-9a-f]{6})'\]/gi)];
  assert.strictEqual(pairs.length, 18);
  assert.ok(block.includes("'#0a0a0c', '#c0c4cc'"), 'black-white metallic present');
});
