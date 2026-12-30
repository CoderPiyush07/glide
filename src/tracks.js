// Glide user tracks (v0.15): named lanes the user can add, rename, hide,
// mute, lock and delete. Built-in lanes (video/zoom/speed/camera/
// annotation/music/voiceover) are tracks too.
// Captions are NOT a timeline track (v0.15.3 revert): they are edited in
// the Captions panel list. Old projects' caption tracks are dropped by
// normalizeTracks, and caption segments keep working in preview/export.; extra tracks of a
// kind hold blocks dragged between compatible lanes. Pure helpers.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideTracks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KINDS = ['video', 'zoom', 'speed', 'camera', 'annotation', 'music', 'voiceover'];
  var LABELS = { video: 'Video', zoom: 'Zoom', speed: 'Speed', camera: 'Camera',
    annotation: 'Annotation', music: 'Music', voiceover: 'Voiceover' };
  var seq = 0;
  var MAX_TRACKS = 64;
  // v0.16.1: ids from a project file reach DOM dataset/selectors, so only a
  // strict id alphabet survives; anything else is regenerated.
  var SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  function safeId(v, fallback) {
    return (typeof v === 'string' && SAFE_ID.test(v)) ? v : fallback;
  }
  function cleanName(v, fallback) {
    if (typeof v !== 'string') return fallback;
    var n = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40);
    return n || fallback;
  }
  function defaultTracks() {
    return KINDS.map(function (kind) {
      return { id: 'track-' + kind, kind: kind, name: LABELS[kind],
        hidden: false, muted: false, locked: false, builtin: true };
    });
  }
  function normalizeTrack(raw) {
    if (!raw || typeof raw !== 'object' || KINDS.indexOf(raw.kind) < 0) return null;
    return {
      id: safeId(raw.id, 'track-' + raw.kind + '-' + (++seq) + '-' + Date.now().toString(36)),
      kind: raw.kind,
      name: cleanName(raw.name, LABELS[raw.kind]),
      hidden: raw.hidden === true, muted: raw.muted === true, locked: raw.locked === true,
      builtin: raw.builtin === true,
    };
  }
  function normalizeTracks(raw) {
    var list = (Array.isArray(raw) ? raw.slice(0, MAX_TRACKS) : []).map(normalizeTrack).filter(Boolean);
    if (!list.length) return defaultTracks();
    var seen = {};
    list.forEach(function (t) { if (seen[t.id]) t.id = t.id + '-' + (++seq); seen[t.id] = true; });
    // Main video track must always exist (clip playlist lives there by default).
    if (!list.some(function (t) { return t.kind === 'video'; })) {
      list.unshift({ id: 'track-video', kind: 'video', name: 'Video', hidden: false, muted: false, locked: false, builtin: true });
    }
    return list;
  }
  function addTrack(tracks, kind) {
    if (KINDS.indexOf(kind) < 0) return null;
    var n = tracks.filter(function (t) { return t.kind === kind; }).length + 1;
    var track = { id: 'track-' + kind + '-' + (++seq) + '-' + Date.now().toString(36),
      kind: kind, name: LABELS[kind] + ' ' + n, hidden: false, muted: false, locked: false, builtin: false };
    return { tracks: tracks.concat([track]), track: track };
  }
  function trackById(tracks, id) {
    return (tracks || []).find(function (t) { return t.id === id; }) || null;
  }
  function firstOfKind(tracks, kind) {
    return (tracks || []).find(function (t) { return t.kind === kind; }) || null;
  }
  // Which track a block belongs to: its trackId if that track still exists
  // and matches kind, else the first track of the kind (old projects).
  function blockTrackId(tracks, block, kind) {
    var t = block && block.trackId ? trackById(tracks, block.trackId) : null;
    if (t && t.kind === kind) return t.id;
    var first = firstOfKind(tracks, kind);
    return first ? first.id : 'track-' + kind;
  }
  function isHidden(tracks, block, kind) {
    var t = trackById(tracks, blockTrackId(tracks, block, kind));
    return !!(t && t.hidden);
  }
  function isMuted(tracks, block, kind) {
    var t = trackById(tracks, blockTrackId(tracks, block, kind));
    return !!(t && (t.muted || t.hidden));
  }
  function isLocked(tracks, block, kind) {
    var t = trackById(tracks, blockTrackId(tracks, block, kind));
    return !!(t && t.locked);
  }
  return { KINDS: KINDS, LABELS: LABELS, MAX_TRACKS: MAX_TRACKS, safeId: safeId,
    defaultTracks: defaultTracks,
    normalizeTracks: normalizeTracks, addTrack: addTrack, trackById: trackById,
    firstOfKind: firstOfKind, blockTrackId: blockTrackId,
    isHidden: isHidden, isMuted: isMuted, isLocked: isLocked };
});
