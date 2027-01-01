const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/project.js');

const FULL_MEDIA = {
  kind: 'recording',
  file: 'screen.webm',
  camFile: 'cam.webm',
  audioFile: 'mic.webm', musicFile: null, voiceoverFile: null, voiceoverFiles: [],
  originalName: null,
  durationMs: 42123,
  srcW: 2560,
  srcH: 1440,
  cursorMode: 'native',
  hasCam: true,
  hasAudio: true,
};

const FULL_EDIT = {
  trimStart: 500,
  trimEnd: 40000,
  format: '16:9',
  zoomOn: true,
  manualZooms: [{ t: 3000, x: 0.5, y: 0.25, zoomOverride: 2.2, manual: true }],
  captions: { on: true, text: 'hello world', words: [{ w: 'hello', t: 0 }] },
  excludedClicks: [1200, 8400],
  zoomOverrides: { 1200: 1.45, 8400: 2.2 },
  bgCustomImage: null,
};

test('serializeProject: envelope shape, ISO savedAt, JSON-safe', () => {
  const saved = P.serializeProject({ name: 'Launch demo', media: FULL_MEDIA, edit: FULL_EDIT });
  assert.equal(P.PROJECT_VERSION, 1);
  assert.equal(saved.app, 'glide');
  assert.equal(saved.version, 1);
  assert.equal(saved.name, 'Launch demo');
  assert.match(saved.savedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(!Number.isNaN(Date.parse(saved.savedAt)));
  assert.deepEqual(saved.media, FULL_MEDIA);
  assert.deepEqual(saved.edit, FULL_EDIT);
  // Whole object survives a JSON round-trip unchanged (it IS the file).
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), saved);
});

test('round-trip: serialize -> JSON string -> deserialize is identity', () => {
  const input = { name: 'Launch demo', media: FULL_MEDIA, edit: FULL_EDIT };
  const fromString = P.deserializeProject(JSON.stringify(P.serializeProject(input)));
  assert.deepEqual(fromString, input);
  const fromObject = P.deserializeProject(P.serializeProject(input));
  assert.deepEqual(fromObject, input);
});

test('round-trip: imported media with originalName, no cam/audio', () => {
  const input = {
    name: 'Imported clip',
    media: {
      kind: 'imported', file: 'source.mp4', camFile: null, audioFile: null, musicFile: null, voiceoverFile: null, voiceoverFiles: [],
      originalName: 'My Screen Recording (2).mp4', durationMs: 9000,
      srcW: 1920, srcH: 1080, cursorMode: 'single', hasCam: false, hasAudio: false,
    },
    edit: { trimStart: 0, trimEnd: 9000 },
  };
  assert.deepEqual(P.deserializeProject(JSON.stringify(P.serializeProject(input))), input);
});

test('serializeProject: defaults for missing/invalid name, kind, media, edit', () => {
  const saved = P.serializeProject({});
  assert.equal(saved.name, 'Untitled');
  assert.deepEqual(saved.media, {
    kind: 'demo', file: null, camFile: null, audioFile: null, musicFile: null, voiceoverFile: null, voiceoverFiles: [],
    originalName: null, durationMs: 0, srcW: 0, srcH: 0,
    cursorMode: 'native', hasCam: false, hasAudio: false,
  });
  assert.deepEqual(saved.edit, {});

  assert.equal(P.serializeProject().name, 'Untitled');
  assert.equal(P.serializeProject(null).media.kind, 'demo');
  assert.equal(P.serializeProject({ name: '   ' }).name, 'Untitled');
  assert.equal(P.serializeProject({ name: 42 }).name, 'Untitled');
  assert.equal(P.serializeProject({ name: '  Padded  ' }).name, 'Padded');
  assert.equal(P.serializeProject({ media: { kind: 'hologram' } }).media.kind, 'demo');
  assert.equal(P.serializeProject({ media: 'nope' }).media.kind, 'demo');
  assert.deepEqual(P.serializeProject({ edit: [1, 2] }).edit, {});
  assert.deepEqual(P.serializeProject({ edit: 'nope' }).edit, {});

  // hasCam/hasAudio inferred from file presence when not stated.
  const inferred = P.serializeProject({
    media: { kind: 'recording', file: 's.webm', camFile: 'c.webm' },
  }).media;
  assert.equal(inferred.hasCam, true);
  assert.equal(inferred.hasAudio, false);
  // Bad numbers clamp to 0, fractional ms/dims round.
  const nums = P.serializeProject({
    media: { durationMs: -5, srcW: '1920', srcH: 1079.6 },
  }).media;
  assert.deepEqual([nums.durationMs, nums.srcW, nums.srcH], [0, 0, 1080]);
});

test('serializeProject: Set/Map in edit become array/object, functions stripped', () => {
  const saved = P.serializeProject({
    name: 'Sets',
    media: { kind: 'demo' },
    edit: {
      excludedClicks: new Set([1200, 8400]),
      zoomOverrides: new Map([[1200, 1.45], [8400, 2.2]]),
      nested: { tags: new Set(['a']), lookup: new Map([['k', new Set([1])]]) },
      onClick: () => {},
      missing: undefined,
      list: [1, undefined, () => {}, Number.NaN, Infinity],
      when: new Date('2026-12-29T00:00:00.000Z'),
    },
  });
  assert.deepEqual(saved.edit, {
    excludedClicks: [1200, 8400],
    zoomOverrides: { 1200: 1.45, 8400: 2.2 },
    nested: { tags: ['a'], lookup: { k: [1] } },
    list: [1, null, null, null, null],
    when: '2026-12-29T00:00:00.000Z',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), saved);
});

test('serializeProject: circular edit refs are dropped, shared refs duplicated', () => {
  const segment = { t: 1000 };
  const edit = { segments: [segment], selected: segment };
  edit.self = edit;
  const saved = P.serializeProject({ edit });
  assert.deepEqual(saved.edit, { segments: [{ t: 1000 }], selected: { t: 1000 } });
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), saved);
});

test('mutate-after-serialize does not affect the saved project', () => {
  const input = {
    name: 'Before',
    media: { ...FULL_MEDIA },
    edit: {
      manualZooms: [{ t: 3000, x: 0.5 }],
      captions: { text: 'hi' },
      excludedClicks: new Set([1200]),
    },
  };
  const saved = P.serializeProject(input);
  const snapshot = JSON.stringify(saved);

  input.name = 'After';
  input.media.file = 'other.webm';
  input.media.durationMs = 1;
  input.edit.manualZooms[0].t = 9999;
  input.edit.manualZooms.push({ t: 1 });
  input.edit.captions.text = 'changed';
  input.edit.excludedClicks.add(5555);
  input.edit.brandNew = true;

  assert.equal(JSON.stringify(saved), snapshot);
  assert.equal(saved.name, 'Before');
  assert.deepEqual(saved.edit.excludedClicks, [1200]);
});

test('deserializeProject: fills defaults for a minimal valid file', () => {
  const out = P.deserializeProject({ app: 'glide', version: 1 });
  assert.equal(out.name, 'Untitled');
  assert.deepEqual(out.media, {
    kind: 'demo', file: null, camFile: null, audioFile: null, musicFile: null, voiceoverFile: null, voiceoverFiles: [],
    originalName: null, durationMs: 0, srcW: 0, srcH: 0,
    cursorMode: 'native', hasCam: false, hasAudio: false,
  });
  assert.deepEqual(out.edit, {});
  // Partial media keeps what is there, defaults the rest.
  const partial = P.deserializeProject(
    '{"app":"glide","version":1,"name":"X","media":{"kind":"imported","file":"a.mp4"},"edit":{"trimStart":10}}'
  );
  assert.equal(partial.media.kind, 'imported');
  assert.equal(partial.media.file, 'a.mp4');
  assert.equal(partial.media.cursorMode, 'single'); // safe default, no double cursor
  assert.deepEqual(partial.edit, { trimStart: 10 });
});

test('deserializeProject: returned edit is a copy, not the source object', () => {
  const fileObj = P.serializeProject({ name: 'X', media: FULL_MEDIA, edit: FULL_EDIT });
  const out = P.deserializeProject(fileObj);
  out.edit.manualZooms[0].t = -1;
  out.media.file = 'tampered.webm';
  assert.equal(fileObj.edit.manualZooms[0].t, 3000);
  assert.equal(fileObj.media.file, 'screen.webm');
});

test('deserializeProject: corrupt / wrong app / wrong version throws clearly', () => {
  assert.throws(() => P.deserializeProject('not json {'), /Invalid Glide project file: not valid JSON/);
  assert.throws(() => P.deserializeProject(''), /not valid JSON/);
  assert.throws(() => P.deserializeProject('null'), /expected a project object/);
  assert.throws(() => P.deserializeProject('[1,2]'), /expected a project object/);
  assert.throws(() => P.deserializeProject(42), /expected a project object/);
  assert.throws(() => P.deserializeProject(null), /expected a project object/);
  assert.throws(
    () => P.deserializeProject({ app: 'other', version: 1 }),
    /expected app "glide", got "other"/
  );
  assert.throws(
    () => P.deserializeProject({ version: 1 }),
    /expected app "glide", got no app field/
  );
  assert.throws(
    () => P.deserializeProject({ app: 'glide', version: 2 }),
    /Unsupported Glide project version: 2/
  );
  assert.throws(
    () => P.deserializeProject({ app: 'glide' }),
    /Unsupported Glide project version: missing/
  );
  assert.throws(
    () => P.deserializeProject({ app: 'glide', version: '1' }),
    /Unsupported Glide project version/
  );
  assert.throws(
    () => P.deserializeProject({ app: 'glide', version: 1, media: { kind: 'hologram' } }),
    /unknown media kind "hologram"/
  );
  assert.throws(
    () => P.deserializeProject({ app: 'glide', version: 1, media: 'x' }),
    /media must be an object/
  );
  assert.throws(
    () => P.deserializeProject({ app: 'glide', version: 1, edit: [1] }),
    /edit must be an object/
  );
});

test('projectFileName: hyphens, illegal/path chars stripped, .glide appended once', () => {
  assert.equal(P.projectFileName('Launch demo'), 'Launch-demo.glide');
  assert.equal(P.projectFileName('My  Cool   Project'), 'My-Cool-Project.glide');
  assert.equal(P.projectFileName('already.glide'), 'already.glide');
  assert.equal(P.projectFileName('already.GLIDE'), 'already.glide');
  assert.equal(P.projectFileName('double.glide.glide'), 'double.glide');
  assert.equal(P.projectFileName('a/b\\c:d*e?f"g<h>i|j'), 'a-b-c-d-e-f-g-h-i-j.glide');
  assert.equal(P.projectFileName('../../etc/passwd'), 'etc-passwd.glide');
  assert.equal(P.projectFileName('..\\..\\evil'), 'evil.glide');
  assert.equal(P.projectFileName('trailing dots...'), 'trailing-dots.glide');
  assert.equal(P.projectFileName('  spaced out  '), 'spaced-out.glide');
  assert.equal(P.projectFileName('v1.2 demo'), 'v1.2-demo.glide');
  assert.equal(P.projectFileName('keep_underscores'), 'keep_underscores.glide');
  assert.equal(P.projectFileName('café launch'), 'café-launch.glide');
  // Windows reserved device names get a suffix.
  assert.equal(P.projectFileName('CON'), 'CON-project.glide');
  assert.equal(P.projectFileName('nul'), 'nul-project.glide');
  assert.equal(P.projectFileName('com1'), 'com1-project.glide');
  // Length capped, no dangling hyphen/dot at the cut.
  const long = P.projectFileName('x'.repeat(200));
  assert.equal(long, 'x'.repeat(80) + '.glide');
});

test('projectFileName: fallback for empty/illegal-only/non-string names', () => {
  for (const bad of ['', '   ', '///', '...', '***', null, undefined, 42, {}]) {
    assert.equal(P.projectFileName(bad), 'untitled.glide', JSON.stringify(bad));
  }
  assert.equal(P.projectFileName('untitled'), 'untitled.glide');
});

test('mediaFolderName: lowercase ASCII slug with fallback', () => {
  assert.equal(P.mediaFolderName('Launch Demo'), 'launch-demo');
  assert.equal(P.mediaFolderName('My_Cool Project!'), 'my-cool-project');
  assert.equal(P.mediaFolderName('café déjà vu'), 'cafe-deja-vu');
  assert.equal(P.mediaFolderName('../../etc/passwd'), 'etc-passwd');
  assert.equal(P.mediaFolderName('already.glide'), 'already');
  assert.equal(P.mediaFolderName('CON'), 'con-project');
  assert.equal(P.mediaFolderName('x'.repeat(200)), 'x'.repeat(60));
  for (const bad of ['', '   ', '///', '...', null, undefined, 42]) {
    assert.equal(P.mediaFolderName(bad), 'untitled', JSON.stringify(bad));
  }
});

test('stableStringify: key order ignored at every depth, array order kept', () => {
  assert.equal(
    P.stableStringify({ b: 1, a: { d: [1, 2], c: 3 } }),
    P.stableStringify({ a: { c: 3, d: [1, 2] }, b: 1 })
  );
  assert.equal(P.stableStringify({ a: 1, b: 2 }), '{"a":1,"b":2}');
  assert.notEqual(P.stableStringify([1, 2]), P.stableStringify([2, 1]));
  assert.equal(P.stableStringify({ a: undefined, b: () => {} }), '{}');
  assert.equal(P.stableStringify(undefined), undefined);
});

test('isDirty: clean when deep-equal regardless of key order', () => {
  const saved = { name: 'X', edit: { trimStart: 0, zooms: [{ t: 1, x: 0.5 }] } };
  const current = { edit: { zooms: [{ x: 0.5, t: 1 }], trimStart: 0 }, name: 'X' };
  assert.equal(P.isDirty(current, saved), false);
  assert.equal(P.isDirty(saved, saved), false);
  assert.equal(P.isDirty(null, null), false);
  assert.equal(P.isDirty(undefined, undefined), false);
  // undefined-valued keys are not a change (JSON drops them too).
  assert.equal(P.isDirty({ a: 1, b: undefined }, { a: 1 }), false);
});

test('isDirty: dirty on any real change', () => {
  const saved = { name: 'X', edit: { trimStart: 0, zooms: [{ t: 1 }] } };
  assert.equal(P.isDirty({ ...saved, name: 'Y' }, saved), true);
  assert.equal(P.isDirty({ name: 'X', edit: { trimStart: 5, zooms: [{ t: 1 }] } }, saved), true);
  assert.equal(P.isDirty({ name: 'X', edit: { trimStart: 0, zooms: [{ t: 1 }, { t: 2 }] } }, saved), true);
  assert.equal(P.isDirty({ name: 'X', edit: { trimStart: 0 } }, saved), true);
  assert.equal(P.isDirty([1, 2], [2, 1]), true);
  assert.equal(P.isDirty({}, null), true);
  assert.equal(P.isDirty({ a: 1 }, undefined), true);
});

test('isDirty: live Set/Map snapshot matches its saved array/object form', () => {
  const live = {
    excludedClicks: new Set([8400, 1200]),
    zoomOverrides: new Map([[1200, 1.45], [8400, 2.2]]),
  };
  const savedForm = {
    excludedClicks: [1200, 8400],
    zoomOverrides: { 8400: 2.2, 1200: 1.45 },
  };
  assert.equal(P.isDirty(live, savedForm), false);
  live.excludedClicks.add(9999);
  assert.equal(P.isDirty(live, savedForm), true);
});

test('cursorMode: single survives round-trip, recording default is single (no double cursor)', () => {
  const rec = { name: 'R', media: { kind: 'recording', file: 'c.mp4', cursorMode: 'single' }, edit: {} };
  assert.equal(P.deserializeProject(JSON.stringify(P.serializeProject(rec))).media.cursorMode, 'single');
  assert.equal(P.serializeProject({ media: { kind: 'recording' } }).media.cursorMode, 'single');
  assert.equal(P.serializeProject({ media: { kind: 'recording', cursorMode: 'chromium' } }).media.cursorMode, 'single');
});
