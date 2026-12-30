// Glide audio tracks (v0.11): music + ducking + voiceover.
// Pure data/gain helpers shared by renderer (window.GlideAudioTracks) and
// node tests. All times are source-timeline milliseconds; preview and
// export use the same gain functions so what you hear is what exports.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideAudioTracks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var AUDIO_EXTS = ['mp3', 'wav', 'm4a', 'ogg', 'oga', 'opus', 'webm', 'aac', 'flac'];
  var DUCK_ATTACK_MS = 180;
  var DUCK_RELEASE_MS = 380;
  var seq = 0;
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, dflt) { return (typeof v === 'number' && isFinite(v)) ? v : dflt; }
  function peaks(v) {
    if (!Array.isArray(v)) return [];
    return v.slice(0, 440).map(function (p) { return clamp(num(p, 0), 0, 1); });
  }
  function extOf(name) {
    var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }
  function isAudioFile(file) {
    if (!file) return false;
    if (AUDIO_EXTS.indexOf(extOf(file.name)) !== -1) return true;
    return typeof file.type === 'string' && file.type.indexOf('audio/') === 0;
  }

  function normalizeMusic(raw, clipDuration) {
    if (!raw || typeof raw !== 'object') return null;
    var dur = Math.max(300, num(clipDuration, 14000));
    var trackDur = Math.round(num(raw.durationMs, 0));
    if (!(trackDur > 0)) return null;
    trackDur = Math.max(100, trackDur);
    var start = clamp(Math.round(num(raw.start, 0)), 0, Math.max(0, dur - 100));
    var offset = clamp(Math.round(num(raw.offsetMs, 0)), 0, Math.max(0, trackDur - 100));
    var naturalEnd = raw.loop ? dur : Math.min(dur, start + (trackDur - offset));
    var end = clamp(Math.round(num(raw.end, naturalEnd)), start + 100, dur);
    return {
      id: (typeof raw.id === 'string' && raw.id) ? raw.id : 'music-' + (++seq),
      name: (typeof raw.name === 'string' && raw.name.trim()) ? raw.name.slice(0, 120) : 'Music',
      durationMs: trackDur, start: start, end: end, offsetMs: offset,
      volume: clamp(num(raw.volume, 0.35), 0, 1),
      fadeInMs: clamp(Math.round(num(raw.fadeInMs, 800)), 0, 10000),
      fadeOutMs: clamp(Math.round(num(raw.fadeOutMs, 1200)), 0, 10000),
      loop: raw.loop === true, muted: raw.muted === true,
      peaks: peaks(raw.peaks), trackId: (typeof raw.trackId==='string'&&raw.trackId)?raw.trackId:'track-music',
    };
  }
  function normalizeVoiceover(raw, clipDuration) {
    if (!raw || typeof raw !== 'object') return null;
    var dur = Math.max(300, num(clipDuration, 14000));
    var trackDur = Math.round(num(raw.durationMs, 0));
    if (!(trackDur > 0)) return null;
    trackDur = Math.max(100, trackDur);
    var start = clamp(Math.round(num(raw.start, 0)), 0, Math.max(0, dur - 100));
    var offset = clamp(Math.round(num(raw.offsetMs, 0)), 0, Math.max(0, trackDur - 100));
    var end = clamp(Math.round(num(raw.end, Math.min(dur, start + trackDur - offset))), start + 100, dur);
    return {
      id: (typeof raw.id === 'string' && raw.id) ? raw.id : 'voice-' + (++seq),
      name: (typeof raw.name === 'string' && raw.name.trim()) ? raw.name.slice(0, 120) : 'Voiceover',
      durationMs: trackDur, start: start, end: end, offsetMs: offset,
      volume: clamp(num(raw.volume, 1), 0, 1.5),
      muted: raw.muted === true,
      peaks: peaks(raw.peaks), trackId: (typeof raw.trackId==='string'&&raw.trackId)?raw.trackId:'track-voiceover',
    };
  }
  // v0.14 multi-voiceover: array of segments, sorted, overlaps trimmed
  // (later segment wins its start; previous end is pulled back). Old
  // single-object shape migrates via normalizeVoiceovers([raw]).
  function normalizeVoiceovers(raw, clipDuration) {
    var list = (Array.isArray(raw) ? raw : (raw ? [raw] : []))
      .map(function (v) { return normalizeVoiceover(v, clipDuration); })
      .filter(Boolean)
      .sort(function (a, b) { return a.start - b.start; });
    var seen = {};
    list.forEach(function (v) { if (seen[v.id]) v.id = 'voice-' + (++seq) + '-' + Date.now().toString(36); seen[v.id] = true; });
    for (var i = 1; i < list.length; i++) {
      if (list[i].trackId === list[i - 1].trackId && list[i].start < list[i - 1].end) list[i - 1].end = list[i].start;
    }
    return list.filter(function (v) { return v.end > v.start + 50; });
  }
  function voiceoverAt(voiceovers, t) {
    var list = Array.isArray(voiceovers) ? voiceovers : (voiceovers ? [voiceovers] : []);
    for (var i = 0; i < list.length; i++) {
      if (t >= list[i].start && t < list[i].end) return list[i];
    }
    return null;
  }
  // Recording may not start inside an existing segment; returns the
  // blocking segment or null, plus where recording must stop.
  function voiceoverRecordWindow(voiceovers, startMs, trimEnd) {
    var list = normalizeVoiceovers(voiceovers, Math.max(trimEnd || 0, startMs + 1000));
    var blocking = voiceoverAt(list, startMs);
    var stopAt = trimEnd;
    list.forEach(function (v) { if (v.start > startMs && v.start < stopAt) stopAt = v.start; });
    return { blocking: blocking, stopAt: stopAt };
  }
  function normalizeDucking(raw) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    return {
      enabled: r.enabled !== false,
      amount: clamp(num(r.amount, 0.65), 0, 0.95),
      thresholdDb: clamp(Math.round(num(r.thresholdDb, -38)), -60, -12),
    };
  }

  // Position inside the music file at timeline time t, or null when the
  // music block is not active. Loop wraps inside the file (from offset).
  function musicTimeAt(music, t) {
    if (!music || t < music.start || t >= music.end) return null;
    var pos = music.offsetMs + (t - music.start);
    if (music.loop) {
      var span = Math.max(100, music.durationMs - music.offsetMs);
      return music.offsetMs + ((pos - music.offsetMs) % span);
    }
    return pos < music.durationMs ? pos : null;
  }
  function voiceTimeAt(voice, t) {
    if (!voice || t < voice.start || t >= voice.end) return null;
    var pos = voice.offsetMs + (t - voice.start);
    return pos < voice.durationMs ? pos : null;
  }
  // Fade envelope over the block (not the file): 0 outside, ramps at edges.
  function fadeGainAt(track, t) {
    if (!track || t < track.start || t >= track.end) return 0;
    var g = 1;
    var fadeIn = num(track.fadeInMs, 0), fadeOut = num(track.fadeOutMs, 0);
    if (fadeIn > 0) g = Math.min(g, (t - track.start) / fadeIn);
    if (fadeOut > 0) g = Math.min(g, (track.end - t) / fadeOut);
    return clamp(g, 0, 1);
  }

  // Speech regions from caption segments + voiceover range, padded and
  // merged. Caption timing is the most reliable voice signal we have.
  function speechRegions(captionSegments, voiceover, padMs) {
    var pad = num(padMs, 120);
    var raw = [];
    (captionSegments || []).forEach(function (s) {
      if (s && isFinite(s.start) && isFinite(s.end) && s.end > s.start) {
        raw.push({ start: Math.max(0, s.start - pad), end: s.end + pad });
      }
    });
    (Array.isArray(voiceover) ? voiceover : (voiceover ? [voiceover] : [])).forEach(function (v) {
      if (v && !v.muted) raw.push({ start: Math.max(0, v.start - pad), end: v.end + pad });
    });
    raw.sort(function (a, b) { return a.start - b.start; });
    var merged = [];
    raw.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (last && r.start <= last.end + 250) last.end = Math.max(last.end, r.end);
      else merged.push({ start: r.start, end: r.end });
    });
    return merged;
  }
  // Speech regions from waveform peaks above a dB threshold (used when
  // there are no captions yet). Peaks are linear 0..1 across the clip.
  function regionsFromPeaks(peakList, durationMs, thresholdDb) {
    var list = peaks(peakList);
    if (!list.length || !(durationMs > 0)) return [];
    var thresh = Math.pow(10, clamp(num(thresholdDb, -38), -60, -6) / 20);
    var step = durationMs / list.length;
    var raw = [], open = null;
    list.forEach(function (p, i) {
      var loud = p >= thresh;
      if (loud && open === null) open = i * step;
      if (!loud && open !== null) { raw.push({ start: open, end: i * step }); open = null; }
    });
    if (open !== null) raw.push({ start: open, end: durationMs });
    // Merge gaps under 400ms, drop blips under 120ms.
    var merged = [];
    raw.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (last && r.start - last.end <= 400) last.end = r.end;
      else merged.push({ start: r.start, end: r.end });
    });
    return merged.filter(function (r) { return r.end - r.start >= 120; });
  }
  // Duck envelope: smooth trapezoid dip per speech region. Attack starts
  // just before speech, release trails after it — no pumping clicks.
  function duckGainAt(t, regions, ducking) {
    var duck = normalizeDucking(ducking);
    if (!duck.enabled || duck.amount <= 0) return 1;
    var dip = 0;
    (regions || []).forEach(function (r) {
      var a0 = r.start - DUCK_ATTACK_MS, a1 = r.start;
      var r0 = r.end, r1 = r.end + DUCK_RELEASE_MS;
      var d = 0;
      if (t >= a1 && t <= r0) d = 1;
      else if (t > a0 && t < a1) d = (t - a0) / DUCK_ATTACK_MS;
      else if (t > r0 && t < r1) d = 1 - (t - r0) / DUCK_RELEASE_MS;
      // Smoothstep the ramps.
      d = d * d * (3 - 2 * d);
      if (d > dip) dip = d;
    });
    return clamp(1 - duck.amount * dip, 0, 1);
  }
  // Full music gain at timeline t (before master volume/mute).
  function musicGainAt(music, t, regions, ducking) {
    if (!music || music.muted) return 0;
    if (musicTimeAt(music, t) === null) return 0;
    return clamp(music.volume * fadeGainAt(music, t) * duckGainAt(t, regions, ducking), 0, 1);
  }
  function voiceGainAt(voice, t) {
    if (!voice || voice.muted) return 0;
    return voiceTimeAt(voice, t) === null ? 0 : clamp(voice.volume, 0, 1.5);
  }

  return {
    AUDIO_EXTS: AUDIO_EXTS, DUCK_ATTACK_MS: DUCK_ATTACK_MS, DUCK_RELEASE_MS: DUCK_RELEASE_MS,
    isAudioFile: isAudioFile, extOf: extOf,
    normalizeMusic: normalizeMusic, normalizeVoiceover: normalizeVoiceover,
    normalizeVoiceovers: normalizeVoiceovers, voiceoverAt: voiceoverAt,
    voiceoverRecordWindow: voiceoverRecordWindow,
    normalizeDucking: normalizeDucking,
    musicTimeAt: musicTimeAt, voiceTimeAt: voiceTimeAt, fadeGainAt: fadeGainAt,
    speechRegions: speechRegions, regionsFromPeaks: regionsFromPeaks,
    duckGainAt: duckGainAt, musicGainAt: musicGainAt, voiceGainAt: voiceGainAt,
  };
});
