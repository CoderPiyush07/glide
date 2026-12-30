// v0.13.1: universal shortcuts support + voiceover restore bug.
// Root cause: autosave copied music/voiceover files but never stored refs.
const test = require('node:test');
const assert = require('node:assert');
const PM = require('../src/project-media');

test('applyWrittenMedia stores music + voiceover refs (autosave bug)', () => {
  const proj = { media: {}, edit: { music: { id: 'm' }, voiceover: { id: 'v' } } };
  PM.applyWrittenMedia(proj, {
    clip: 'autosave-media/clip.webm',
    music: 'autosave-media/music.mp3',
    voiceover: 'autosave-media/voiceover.webm',
  });
  assert.equal(proj.media.file, 'autosave-media/clip.webm');
  assert.equal(proj.media.musicFile, 'autosave-media/music.mp3');
  assert.equal(proj.media.voiceoverFile, 'autosave-media/voiceover.webm');
});

test('applyWrittenMedia clears refs for deleted tracks', () => {
  const proj = {
    media: { musicFile: 'x/music.mp3', voiceoverFile: 'x/voiceover.webm' },
    edit: { music: null, voiceover: { id: 'v' } },
  };
  PM.applyWrittenMedia(proj, {});
  assert.equal(proj.media.musicFile, null);
  assert.equal(proj.media.voiceoverFile, 'x/voiceover.webm');
});

test('missingTrackRoles flags track without resolved file only', () => {
  const proj = { edit: { music: { id: 'm' }, voiceover: { id: 'v' } } };
  assert.deepEqual(PM.missingTrackRoles(proj, { music: '/p/music.mp3', voiceover: null }), ['voiceover']);
  assert.deepEqual(PM.missingTrackRoles(proj, { music: '/p/m.mp3', voiceover: '/p/v.webm' }), []);
  assert.deepEqual(PM.missingTrackRoles({ edit: {} }, {}), []);
});

test('healFileName relinks copied-but-unreferenced voiceover/music', () => {
  const names = ['clip.webm', 'voiceover.webm', 'music.mp3', 'audio.webm'];
  assert.equal(PM.healFileName(names, 'voiceover'), 'voiceover.webm');
  assert.equal(PM.healFileName(names, 'music'), 'music.mp3');
  assert.equal(PM.healFileName(names, 'cam'), null);
  assert.equal(PM.healFileName(['voiceover.txt', 'voiceover.wav'], 'voiceover'), 'voiceover.wav');
  assert.equal(PM.healFileName([], 'voiceover'), null);
});
