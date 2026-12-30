// Glide main-clip segments (v0.14): the main clip is a sequential
// playlist of source ranges. Split divides a range, duplicate replays a
// range, delete drops it from the playlist. All other tracks (zooms,
// captions, annotations, music, voiceover) stay anchored to SOURCE time,
// so a duplicated section replays its overlays and a deleted section's
// overlays are skipped. Pure helpers shared by renderer + node tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideClipSegments = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var seq = 0;
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function newId() { return 'clip-' + (++seq) + '-' + Date.now().toString(36); }

  function normalizeSegment(raw, duration) {
    if (!raw || typeof raw !== 'object') return null;
    var dur = Math.max(300, num(duration, 14000));
    var start = clamp(Math.round(num(raw.sourceStart, num(raw.start, 0))), 0, Math.max(0, dur - 100));
    var end = clamp(Math.round(num(raw.sourceEnd, num(raw.end, dur))), start + 100, dur);
    return {
      id: (typeof raw.id === 'string' && raw.id) ? raw.id : newId(),
      sourceStart: start, sourceEnd: end,
      speed: clamp(num(raw.speed, 1), 0.25, 3),
      trackId: (typeof raw.trackId === 'string' && raw.trackId) ? raw.trackId : 'track-video',
    };
  }
  // Always returns at least one segment covering the whole source, so old
  // projects/snapshots (no clipSegments) behave exactly as before.
  function normalizeClipSegments(raw, duration) {
    var dur = Math.max(300, num(duration, 14000));
    var list = (Array.isArray(raw) ? raw : [])
      .map(function (s) { return normalizeSegment(s, dur); })
      .filter(Boolean);
    if (!list.length) list = [{ id: 'clip-1', sourceStart: 0, sourceEnd: dur, speed: 1 }];
    // De-duplicate ids (duplicated segments must stay individually selectable).
    var seen = {};
    list.forEach(function (s) { if (seen[s.id]) s.id = newId(); seen[s.id] = true; });
    return list;
  }
  function isDefaultPlaylist(segments, duration) {
    return Array.isArray(segments) && segments.length === 1 &&
      segments[0].sourceStart <= 0 && segments[0].sourceEnd >= duration - 1 &&
      (segments[0].speed || 1) === 1;
  }
  // Effective (trim-intersected) range of one segment, or null.
  function effectiveRange(seg, trimStart, trimEnd) {
    if (!seg) return null;
    var start = Math.max(seg.sourceStart, num(trimStart, 0));
    var end = Math.min(seg.sourceEnd, num(trimEnd, seg.sourceEnd));
    return end > start + 20 ? { start: start, end: end } : null;
  }
  // Playlist entries that actually play, in order: [{seg, index, start, end}]
  function playlist(segments, trimStart, trimEnd) {
    var out = [];
    (segments || []).forEach(function (seg, index) {
      var r = effectiveRange(seg, trimStart, trimEnd);
      if (r) out.push({ seg: seg, index: index, start: r.start, end: r.end });
    });
    return out;
  }
  function splitAt(segments, segId, t, minMs) {
    var min = minMs || 300;
    var idx = (segments || []).findIndex(function (s) { return s.id === segId; });
    if (idx < 0) return null;
    var seg = segments[idx];
    t = Math.round(num(t, NaN));
    if (!isFinite(t) || t < seg.sourceStart + min || t > seg.sourceEnd - min) return null;
    var left = Object.assign({}, seg, { sourceEnd: t });
    var right = Object.assign({}, seg, { id: newId(), sourceStart: t });
    var out = segments.slice();
    out.splice(idx, 1, left, right);
    return { segments: out, left: left, right: right };
  }
  function duplicate(segments, segId) {
    var idx = (segments || []).findIndex(function (s) { return s.id === segId; });
    if (idx < 0) return null;
    var copy = Object.assign({}, segments[idx], { id: newId() });
    var out = segments.slice();
    out.splice(idx + 1, 0, copy);
    return { segments: out, copy: copy };
  }
  function remove(segments, segId) {
    if (!Array.isArray(segments) || segments.length <= 1) return null;
    var out = segments.filter(function (s) { return s.id !== segId; });
    return out.length === segments.length ? null : out;
  }
  // Output duration of the whole playlist. outputRangeMs(from,to) is the
  // caller's piecewise-speed integrator (motion.outputDurationMs bound to
  // global speed + speed segments); segment speed divides on top.
  function outputDuration(segments, trimStart, trimEnd, outputRangeMs) {
    return playlist(segments, trimStart, trimEnd).reduce(function (sum, e) {
      return sum + outputRangeMs(e.start, e.end) / (e.seg.speed || 1);
    }, 0);
  }
  // Output ms elapsed when playback is at source time t inside playlist
  // entry `entryIndex` (index into playlist(), not segments).
  function outputElapsed(segments, trimStart, trimEnd, entryIndex, t, outputRangeMs) {
    var list = playlist(segments, trimStart, trimEnd);
    var out = 0;
    for (var i = 0; i < list.length && i < entryIndex; i++) {
      out += outputRangeMs(list[i].start, list[i].end) / (list[i].seg.speed || 1);
    }
    var e = list[entryIndex];
    if (e) out += outputRangeMs(e.start, clamp(t, e.start, e.end)) / (e.seg.speed || 1);
    return out;
  }
  // Fraction across the clip lane (output/source-length weighted) for the
  // playhead + segment block widths. Widths use source length so blocks
  // stay proportional to footage; speed changes duration, not width.
  function laneLayout(segments, trimStart, trimEnd, scaleMs) {
    var list = playlist(segments, trimStart, trimEnd);
    // Fixed scale (v0.15.1): never shrink below the source duration, so
    // deleting the right half leaves a visible empty gap instead of the
    // remaining block re-expanding to full lane width (which looked
    // exactly like "delete did nothing"). Duplicates grow past it.
    var total = Math.max(
      list.reduce(function (s, e) { return s + (e.end - e.start); }, 0),
      num(scaleMs, 0), 1);
    var acc = 0;
    return list.map(function (e) {
      var left = acc / total;
      acc += e.end - e.start;
      return { seg: e.seg, index: e.index, start: e.start, end: e.end,
        leftFrac: left, widthFrac: (e.end - e.start) / total };
    });
  }
  function playheadFrac(segments, trimStart, trimEnd, entryIndex, t, scaleMs) {
    var layout = laneLayout(segments, trimStart, trimEnd, scaleMs);
    var e = layout[entryIndex] || layout[0];
    if (!e) return 0;
    var within = clamp((t - e.start) / Math.max(1, e.end - e.start), 0, 1);
    return clamp(e.leftFrac + within * e.widthFrac, 0, 1);
  }
  // First playlist entry containing source t (for seek), else nearest.
  function entryIndexAt(segments, trimStart, trimEnd, t) {
    var list = playlist(segments, trimStart, trimEnd);
    for (var i = 0; i < list.length; i++) {
      if (t >= list[i].start && t < list[i].end) return i;
    }
    for (var j = 0; j < list.length; j++) if (t < list[j].start) return j;
    return Math.max(0, list.length - 1);
  }

  function move(segments, segId, toIndex) {
    var idx = (segments || []).findIndex(function (s) { return s.id === segId; });
    if (idx < 0) return null;
    var out = segments.slice();
    var seg = out.splice(idx, 1)[0];
    var to = clamp(Math.round(num(toIndex, idx)), 0, out.length);
    out.splice(to, 0, seg);
    return { segments: out, from: idx, to: to };
  }
  // Segment occurrence playing at source time t in playlist entry entryIndex,
  // else first segment containing t (split/duplicate fallback target).
  function segmentAt(segments, trimStart, trimEnd, entryIndex, t) {
    var list = playlist(segments, trimStart, trimEnd);
    var e = list[entryIndex];
    if (e && t >= e.start - 1 && t <= e.end + 1) return e.seg;
    for (var i = 0; i < list.length; i++) if (t >= list[i].start && t < list[i].end) return list[i].seg;
    return list.length ? list[Math.min(Math.max(entryIndex||0,0), list.length-1)].seg : null;
  }
  return {
    move: move, segmentAt: segmentAt,
    normalizeSegment: normalizeSegment,
    normalizeClipSegments: normalizeClipSegments,
    isDefaultPlaylist: isDefaultPlaylist,
    effectiveRange: effectiveRange, playlist: playlist,
    splitAt: splitAt, duplicate: duplicate, remove: remove,
    outputDuration: outputDuration, outputElapsed: outputElapsed,
    laneLayout: laneLayout, playheadFrac: playheadFrac,
    entryIndexAt: entryIndexAt,
  };
});
