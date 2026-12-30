const test = require('node:test');
const assert = require('node:assert');
const Tracks = require('../src/tracks.js');
const ClipSegs = require('../src/clip-segments.js');
const Aud = require('../src/audio-tracks.js');
const Ann = require('../src/annotations.js');

test('v15 default tracks cover all kinds, main video first', () => {
  const t = Tracks.defaultTracks();
  assert.equal(t.length, 7); // v0.15.3: no caption track
  assert.equal(t[0].kind, 'video');
  assert.ok(t.every((x) => x.builtin && !x.hidden && !x.muted && !x.locked));
});
test('v15 add track names sequentially, normalize keeps extras + reinserts video', () => {
  let tracks = Tracks.defaultTracks();
  const r1 = Tracks.addTrack(tracks, 'voiceover'); tracks = r1.tracks;
  const r2 = Tracks.addTrack(tracks, 'voiceover'); tracks = r2.tracks;
  assert.equal(r1.track.name, 'Voiceover 2');
  assert.equal(r2.track.name, 'Voiceover 3');
  const norm = Tracks.normalizeTracks(tracks.filter((t) => t.kind !== 'video'));
  assert.equal(norm[0].kind, 'video');
  assert.equal(norm.filter((t) => t.kind === 'voiceover').length, 3);
  assert.equal(Tracks.addTrack(tracks, 'bogus'), null);
});
test('v15 blockTrackId falls back for old projects, respects assignment', () => {
  const tracks = Tracks.addTrack(Tracks.defaultTracks(), 'video').tracks;
  const extra = tracks[tracks.length - 1];
  assert.equal(Tracks.blockTrackId(tracks, {}, 'video'), 'track-video');
  assert.equal(Tracks.blockTrackId(tracks, { trackId: extra.id }, 'video'), extra.id);
  assert.equal(Tracks.blockTrackId(tracks, { trackId: 'gone' }, 'video'), 'track-video');
  extra.muted = true;
  assert.ok(Tracks.isMuted(tracks, { trackId: extra.id }, 'video'));
  extra.locked = true;
  assert.ok(Tracks.isLocked(tracks, { trackId: extra.id }, 'video'));
});
test('v15 clip move reorders playlist, segmentAt finds playhead target', () => {
  let segs = ClipSegs.normalizeClipSegments(null, 14000);
  segs = ClipSegs.splitAt(segs, segs[0].id, 7000).segments;
  const moved = ClipSegs.move(segs, segs[0].id, 1);
  assert.deepEqual(moved.segments.map((s) => s.sourceStart), [7000, 0]);
  assert.equal(ClipSegs.segmentAt(segs, 0, 14000, 0, 9000).sourceStart, 7000);
  assert.equal(ClipSegs.segmentAt(moved.segments, 0, 14000, 1, 3000).sourceStart, 0);
});
test('v15 trackId preserved in clip/audio/annotation normalize', () => {
  assert.equal(ClipSegs.normalizeSegment({ sourceStart: 0, sourceEnd: 5000, trackId: 'track-video-9' }, 14000).trackId, 'track-video-9');
  assert.equal(Aud.normalizeVoiceover({ durationMs: 2000, trackId: 'v2' }, 14000).trackId, 'v2');
  assert.equal(Aud.normalizeMusic({ durationMs: 2000, trackId: 'm2' }, 14000).trackId, 'm2');
  assert.equal(Ann.normalize({ type: 'text', start: 0, end: 2000, trackId: 'a2' }, 14000).trackId, 'a2');
});
test('v15 voiceovers on different tracks may overlap in time', () => {
  const list = Aud.normalizeVoiceovers([
    { id: 'a', start: 1000, durationMs: 3000, trackId: 'track-voiceover' },
    { id: 'b', start: 2000, durationMs: 3000, trackId: 'track-voiceover-2' },
  ], 14000);
  assert.equal(list.length, 2);
  assert.equal(list[0].end, 4000);
});
