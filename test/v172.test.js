// v0.17.2: export filename includes local date/time (issue #3).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const X = require('../src/export-options.js');

test('exportFileName stamps local date and time', () => {
  const d = new Date(2026, 11, 31, 3, 59); // local time
  assert.strictEqual(X.exportFileName('16:9', 'mp4', d), 'glide-16x9-2026-12-31-0359.mp4');
  assert.strictEqual(X.exportFileName('9:16', 'gif', d), 'glide-9x16-2026-12-31-0359.gif');
  assert.strictEqual(X.exportFileName('1:1', '.webm', new Date(2027, 0, 5, 9, 5)),
    'glide-1x1-2027-01-05-0905.webm');
});

test('exportFileName rejects bad format/ext, defaults date', () => {
  assert.throws(() => X.exportFileName('4:3', 'mp4'), RangeError);
  assert.throws(() => X.exportFileName('16:9', 'exe'), RangeError);
  assert.match(X.exportFileName('16:9', 'mp4'), /^glide-16x9-\d{4}-\d{2}-\d{2}-\d{4}\.mp4$/);
  assert.match(X.exportFileName('16:9', 'mp4', new Date('junk')),
    /^glide-16x9-\d{4}-\d{2}-\d{2}-\d{4}\.mp4$/);
});

test('app export path uses dated filename', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(app.includes('XOpts.exportFileName(state.format, ext, new Date())'));
});
