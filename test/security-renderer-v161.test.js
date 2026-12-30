// Glide v0.16.1 renderer security: crafted project payloads must stay inert.
// Unit tests for the pure normalizers + static checks on app.js/HTML sinks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const Tracks = require('../src/tracks.js');
const Ann = require('../src/annotations.js');
const Presets = require('../src/presets.js');
const Caps = require('../src/captions-core.js');
const Proj = require('../src/project.js');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const PAYLOAD = '"><svg onload=alert(1)>';
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

test('track id quote/script payload is regenerated to a safe id', () => {
  const tracks = Tracks.normalizeTracks([
    { id: PAYLOAD, kind: 'zoom', name: PAYLOAD },
    { id: 'track-annotation', kind: 'annotation', name: 'Notes' },
    { id: '__proto__', kind: 'music', name: 'M' },
  ]);
  for (const t of tracks) assert.match(t.id, SAFE_ID);
  assert.ok(tracks.some((t) => t.id === 'track-annotation')); // legit id kept
  assert.equal({}.polluted, undefined);
});

test('tracks are capped and names control-stripped/capped', () => {
  const many = Array.from({ length: 500 }, (_, i) => (
    { id: 't' + i, kind: 'zoom', name: 'x'.repeat(200) + '\u0000' }));
  const tracks = Tracks.normalizeTracks(many);
  assert.ok(tracks.length <= Tracks.MAX_TRACKS + 1); // + forced video track
  for (const t of tracks) assert.ok(t.name.length <= 40 && !t.name.includes('\u0000'));
});

test('annotation id/trackId payloads regenerated; text/color/entry normalized', () => {
  const a = Ann.normalize({
    id: PAYLOAD, trackId: 'x" data-x="1', type: 'text',
    text: '<img src=x onerror=alert(1)>', color: 'red;}</style><script>',
    entry: PAYLOAD, start: 'x', end: null,
  }, 14000);
  assert.match(a.id, SAFE_ID);
  assert.match(a.trackId, SAFE_ID);
  assert.equal(a.color, '#ffffff');
  assert.ok(Ann.ENTRIES.includes(a.entry));
  assert.ok(a.text.length <= 120); // kept as inert text, rendered via textContent
});

test('preset id/name payload inert; custom background scheme allowlist', () => {
  const p = Presets.normalizePreset({
    id: PAYLOAD, name: PAYLOAD,
    look: { bgCustomImage: 'https://evil.example/x.png', bgCustomColor: PAYLOAD },
  });
  assert.match(p.id, SAFE_ID);
  assert.equal(p.look.bgCustomImage, null);
  assert.equal(p.look.bgCustomColor, '#5b3df0');
  for (const bad of [
    'http://evil/x.png', 'file:///C:/secret.png', '\\\\server\\share\\x.png',
    'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/png;base64,not*base64!', 'blob:file:///abc',
    'data:image/png;base64,' + 'A'.repeat(Presets.MAX_CUSTOM_IMAGE_CHARS),
  ]) assert.equal(Presets.normalizeCustomImage(bad), null, bad.slice(0, 40));
  const good = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(Presets.normalizeCustomImage(good), good);
  assert.equal(Presets.normalizeLook({ bgCustomImage: good }).bgCustomImage, good);
});

test('caption model id allowlist: tiny/base/small/medium only', () => {
  assert.equal(Caps.normalizeCaptionModelId('tiny'), 'Xenova/whisper-tiny');
  assert.equal(Caps.normalizeCaptionModelId('small'), 'Xenova/whisper-small');
  assert.equal(Caps.normalizeCaptionModelId('Xenova/whisper-medium'),
    'Xenova/whisper-medium');
  for (const bad of ['../../etc/passwd', 'https://evil/model', 'evil/whisper-base',
    PAYLOAD, '', null, 42]) {
    assert.equal(Caps.normalizeCaptionModelId(bad), Caps.DEFAULT_MODEL, String(bad));
  }
});

test('caption segments capped in count and text length', () => {
  const chunks = Array.from({ length: 20000 }, (_, i) => (
    { start: i * 1000, end: i * 1000 + 500, text: '<script>' + 'x'.repeat(5000) }));
  const segs = Caps.normalizeSegments(chunks, 20000000);
  assert.ok(segs.length <= 10000);
  for (const s of segs.slice(0, 5)) assert.ok(s.text.length <= 4000);
});

test('project deserialize: caps, dangerous keys, cursor/name normalization', () => {
  const edit = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"x":1}}');
  edit.captionSegments = Array.from({ length: 20000 },
    () => ({ start: 0, end: 1, text: PAYLOAD }));
  edit.annotations = Array.from({ length: 5000 }, () => ({ type: 'text' }));
  edit.tracks = Array.from({ length: 500 }, () => ({ kind: 'zoom' }));
  edit.note = 'B'.repeat(50000);
  edit.bgCustomImage = 'A'.repeat(13000000);
  const d = Proj.deserializeProject({
    app: 'glide', version: 1, name: PAYLOAD,
    media: { kind: 'demo', cursorMode: PAYLOAD, originalName: 'x'.repeat(5000) },
    edit,
  });
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.ok(!Object.hasOwn(d.edit, '__proto__') && !Object.hasOwn(d.edit, 'constructor'));
  assert.equal(d.edit.captionSegments.length, 10000);
  assert.equal(d.edit.annotations.length, 2000);
  assert.equal(d.edit.tracks.length, 64);
  assert.equal(d.edit.note.length, 20000);
  assert.equal(d.edit.bgCustomImage.length, 12000000);
  assert.equal(d.media.cursorMode, 'native');
  assert.ok(d.name.length <= 200);
});

test('project deserialize rejects structurally malformed files', () => {
  assert.throws(() => Proj.deserializeProject('{not json'));
  assert.throws(() => Proj.deserializeProject({ app: 'evil', version: 1 }));
  assert.throws(() => Proj.deserializeProject(
    { app: 'glide', version: 1, media: 'x', edit: {} }));
  assert.throws(() => Proj.deserializeProject(
    { app: 'glide', version: 1, media: {}, edit: [] }));
});

test('app.js: no project field is interpolated into innerHTML/selectors', () => {
  const app = src('app.js');
  // The exact pre-fix sinks:
  assert.ok(!app.includes('data-blocks-for="${t.id}"'));
  assert.ok(!app.includes('<img src="${s.thumbnail}">'));
  assert.ok(!app.includes('${seg.speed}×</span>'));
  assert.ok(!app.includes("Ann.label(a).replace(/</g"));
  assert.ok(!app.includes('[data-clip-id="${e.seg.id}"]'));
  assert.ok(!app.includes('[data-blocks-for="${trackId}"]'));
  assert.ok(!app.includes('${Presets.describe(p)}'));
  // Safe replacements present:
  assert.ok(app.includes('dataset.blocksFor = t.id'));
  assert.ok(app.includes("querySelector('.zb-label-text').textContent = Ann.label(a)"));
  assert.ok(app.includes('fmtSpeed(seg.speed)'));
  assert.ok(app.includes('Caps.normalizeCaptionModelId(localStorage'));
  assert.ok(app.includes('Caps.normalizeCaptionModelId(raw.captionModel)'));
  assert.ok(app.includes('Presets.normalizeCustomImage(raw.bgCustomImage)'));
  // Every remaining innerHTML interpolation is an internal icon, a numeric
  // formatter, or a boolean ternary — never a restored string field.
  for (const line of app.split('\n')) {
    if (!line.includes('innerHTML') || !line.includes('${')) continue;
    for (const expr of line.matchAll(/\$\{([^}]*)\}/g)) {
      assert.match(expr[1],
        /GlideIcons\.svg|fmtTime|fmtZoom|manual \?|seg\.disabled \?|seg\.enabled \?/,
        `unsafe innerHTML interpolation: ${line.trim()}`);
    }
  }
});

test('app.js: atomic project load + global error handler present', () => {
  const app = src('app.js');
  const load = app.slice(app.indexOf('async function applyLoadedProject'),
    app.indexOf('async function openProject'));
  // Validation/build happens before the first state mutation / pause().
  assert.ok(load.indexOf('sanitizeSnapshot(proj.edit') < load.indexOf('pause();'));
  assert.ok(load.indexOf('deserializeProject') < load.indexOf('pause();'));
  assert.ok(load.includes('Your current project is unchanged'));
  assert.ok(load.includes('Your previous project was restored'));
  assert.ok(app.includes("window.addEventListener('error'"));
  assert.ok(app.includes("window.addEventListener('unhandledrejection'"));
  assert.ok(app.includes('lastGlobalErrorAt')); // throttle / no error loop
  // Sanitizer clamps speed/zoom numerics (string payload -> default).
  assert.ok(app.includes('speed: sNum(x.speed, 1, 0.25, 3)'));
  assert.ok(app.includes('zoomOverride = sNum(c.zoomOverride, 1.8, 1, 3)'));
  assert.ok(app.includes('throw new Error(`Invalid Glide project: edit.${key} must be a list.`)'));
});

test('CSP meta present and compatible in index.html and overlay.html', () => {
  const index = src('index.html');
  const overlay = src('overlay.html');
  const cspOf = (html) => {
    const m = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
    assert.ok(m, 'CSP meta missing');
    return m[1];
  };
  const csp = cspOf(index);
  assert.ok(csp.includes("default-src 'none'"));
  assert.ok(csp.includes("script-src 'self' 'wasm-unsafe-eval'"));
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp), 'no unsafe-inline scripts');
  assert.ok(!/script-src[^;]*'unsafe-eval'(?!-)/.test(csp.replace('wasm-unsafe-eval', '')));
  assert.ok(csp.includes("style-src 'self'"));
  assert.ok(csp.includes("worker-src 'self' blob:"));
  assert.ok(csp.includes('media-src') && csp.includes('blob:') && csp.includes('file:'));
  assert.ok(csp.includes("object-src 'none'"));
  // Importmap is allowed by exact hash, and the hash matches the file.
  const importmap = index.match(/<script type="importmap">(.*?)<\/script>/s)[1];
  const hash = crypto.createHash('sha256').update(importmap).digest('base64');
  assert.ok(csp.includes(`'sha256-${hash}'`), 'importmap hash in CSP');
  // No inline style attributes or event handlers for CSP to break.
  assert.ok(!/ style="/.test(index));
  assert.ok(!/ on\w+="/.test(index));
  const ocsp = cspOf(overlay);
  assert.ok(ocsp.includes("default-src 'none'"));
  assert.ok(ocsp.includes("script-src 'self'"));
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(ocsp));
});
