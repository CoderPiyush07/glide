// Glide captions core v8: pure caption segment + audio-prep helpers.
// Shared by renderer (window.GlideCaptions) and node tests (module.exports).
// No dependencies. All segment times are integer milliseconds.
//
// Input chunks for normalizeSegments come in two explicit shapes:
//   { timestamp: [startSec, endSec], text }  — TinyASR word output,
//                                              seconds, endSec may be null
//   { start, end, text }                     — already in milliseconds
// The presence of a timestamp array selects seconds; otherwise ms is assumed.
// (No magnitude guessing: a 500ms caption and a 0.5s caption stay distinct.)

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideCaptions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TARGET_SAMPLE_RATE = 16000;
  var FALLBACK_DURATION_MS = 800; // for chunks with a missing/invalid end
  var MIN_SPLIT_MS = 600;         // shortest piece splitLongSegments aims for
  var DEFAULT_MAX_CHARS = 42;

  // TinyASR English only (Telegram): one ~35 MB pack, CPU-only, word
  // timestamps built in. No language picker, no other engine.
  var TINYASR_PACK = Object.freeze({ lang: 'en', label: 'English', file: 'en-ru-uk.tzf.gz', sizeMB: 35 });
  function tinyAsrPackForLang() { return TINYASR_PACK; }

  function isFiniteNumber(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  function cleanText(text) {
    if (text == null) return '';
    return String(text).slice(0, 4000).replace(/\s+/g, ' ').trim();
  }

  // chunks -> [{ id, start, end, text }] with integer ms times.
  // Sorted by start, clamped to [0, durationMs] (when durationMs is a
  // positive finite number), empty/invalid chunks dropped, overlaps resolved
  // by trimming the previous segment's end to the next segment's start
  // (a previous segment trimmed to zero length is dropped).
  // End handling: a null/missing/non-finite end means "runs to the end" and
  // becomes durationMs (or start + 800ms when duration is unknown); an
  // explicit end <= start is invalid and becomes start + 800ms, clamped to
  // durationMs. Ids are reassigned 0..n-1 in final order.
  function normalizeSegments(chunks, durationMs) {
    if (!Array.isArray(chunks)) return [];
    var hasDuration = isFiniteNumber(durationMs) && durationMs > 0;
    var duration = hasDuration ? Math.round(durationMs) : null;

    var segs = [];
    for (var i = 0; i < chunks.length && i < 10000; i++) {
      var chunk = chunks[i];
      if (!chunk || typeof chunk !== 'object') continue;
      var text = cleanText(chunk.text);
      if (!text) continue;

      var rawStart, rawEnd;
      if (Array.isArray(chunk.timestamp)) {
        rawStart = isFiniteNumber(chunk.timestamp[0]) ? chunk.timestamp[0] * 1000 : NaN;
        rawEnd = isFiniteNumber(chunk.timestamp[1]) ? chunk.timestamp[1] * 1000 : null;
      } else {
        rawStart = isFiniteNumber(chunk.start) ? chunk.start : NaN;
        rawEnd = isFiniteNumber(chunk.end) ? chunk.end : null;
      }
      if (!Number.isFinite(rawStart)) continue;

      var start = Math.round(rawStart);
      if (start < 0) start = 0;
      if (duration !== null && start >= duration) continue;

      var end;
      if (rawEnd === null) {
        end = duration !== null ? duration : start + FALLBACK_DURATION_MS;
      } else {
        end = Math.round(rawEnd);
        if (end <= start) end = start + FALLBACK_DURATION_MS;
      }
      if (duration !== null && end > duration) end = duration;
      if (end <= start) continue; // e.g. fallback end clamped away at duration edge

      segs.push({ start: start, end: end, text: text });
    }

    segs.sort(function (a, b) { return a.start - b.start || a.end - b.end; });

    var out = [];
    for (var j = 0; j < segs.length; j++) {
      var seg = segs[j];
      var prev = out[out.length - 1];
      if (prev && prev.end > seg.start) {
        prev.end = seg.start;
        if (prev.end <= prev.start) out.pop();
      }
      out.push(seg);
    }

    return out.map(function (s, idx) {
      return { id: idx, start: s.start, end: s.end, text: s.text };
    });
  }

  // Segment active at tMs, or null. Intervals are [start, end): a caption is
  // shown from its start up to but not including its end, so back-to-back
  // segments hand over cleanly. Assumes segments sorted by start (as
  // normalizeSegments / splitLongSegments return); binary search for the
  // last segment starting at or before tMs.
  function captionAt(segments, tMs) {
    if (!Array.isArray(segments) || !segments.length || !isFiniteNumber(tMs)) return null;
    var lo = 0, hi = segments.length - 1, found = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (segments[mid].start <= tMs) { found = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    if (found < 0) return null;
    var seg = segments[found];
    return tMs < seg.end ? seg : null;
  }

  // Split segment texts longer than maxChars into word groups of at most
  // maxChars (a single word longer than maxChars stays whole), allocating
  // the segment's duration proportionally to each group's character count.
  // When the duration allows, every piece is at least 600ms (short pieces
  // are topped up from longer ones); when it does not, pieces stay purely
  // proportional rather than merging back over the character limit.
  // Pieces are contiguous and exactly cover [start, end]. Extra fields on a
  // segment are copied to each piece; ids are reassigned 0..n-1 across the
  // whole result. Segments with empty text or end <= start are dropped.
  function splitLongSegments(segments, maxChars) {
    if (!Array.isArray(segments)) return [];
    var limit = isFiniteNumber(maxChars) && maxChars >= 1
      ? Math.floor(maxChars) : DEFAULT_MAX_CHARS;

    var out = [];
    segments.forEach(function (seg) {
      if (!seg || typeof seg !== 'object') return;
      var text = cleanText(seg.text);
      if (!text || !isFiniteNumber(seg.start) || !isFiniteNumber(seg.end)) return;
      var start = Math.round(seg.start);
      var end = Math.round(seg.end);
      if (end <= start) return;

      var groups = groupWords(text, limit);
      // Never emit more pieces than there are milliseconds to give them.
      while (groups.length > end - start) {
        groups[groups.length - 2] += ' ' + groups.pop();
      }

      var durations = allocateDurations(end - start, groups);
      var cursor = start;
      groups.forEach(function (groupText, gi) {
        var pieceEnd = gi === groups.length - 1 ? end : cursor + durations[gi];
        var piece = Object.assign({}, seg, {
          start: cursor, end: pieceEnd, text: groupText,
        });
        out.push(piece);
        cursor = pieceEnd;
      });
    });

    out.forEach(function (seg, idx) { seg.id = idx; });
    return out;
  }

  function groupWords(text, limit) {
    if (text.length <= limit) return [text];
    var groups = [];
    var current = '';
    text.split(' ').forEach(function (word) {
      if (!current) current = word;
      else if (current.length + 1 + word.length <= limit) current += ' ' + word;
      else { groups.push(current); current = word; }
    });
    if (current) groups.push(current);
    return groups;
  }

  // Integer durations summing to totalMs, proportional to group lengths,
  // each >= MIN_SPLIT_MS when totalMs allows, each >= 1ms otherwise.
  function allocateDurations(totalMs, groups) {
    var n = groups.length;
    if (n === 1) return [totalMs];
    var weights = groups.map(function (g) { return g.length; });
    var minMs = totalMs >= n * MIN_SPLIT_MS ? MIN_SPLIT_MS : 1;

    // Water-filling: proportional shares, pinning any below-min piece at
    // the minimum and redistributing what remains among the rest.
    var floats = new Array(n).fill(0);
    var open = groups.map(function (_, i) { return i; });
    var remaining = totalMs;
    while (open.length) {
      var weightSum = open.reduce(function (s, i) { return s + weights[i]; }, 0);
      var pinned = open.filter(function (i) {
        return remaining * weights[i] / weightSum < minMs;
      });
      if (!pinned.length) {
        open.forEach(function (i) { floats[i] = remaining * weights[i] / weightSum; });
        break;
      }
      pinned.forEach(function (i) { floats[i] = minMs; remaining -= minMs; });
      open = open.filter(function (i) { return pinned.indexOf(i) === -1; });
    }

    // Round to integers preserving the sum (largest remainders first);
    // flooring a float >= minMs can never drop below the integer minimum.
    var ints = floats.map(function (v) { return Math.floor(v); });
    var leftover = totalMs - ints.reduce(function (s, v) { return s + v; }, 0);
    var byRemainder = groups.map(function (_, i) { return i; }).sort(function (a, b) {
      return (floats[b] - ints[b]) - (floats[a] - ints[a]);
    });
    for (var k = 0; k < leftover; k++) ints[byRemainder[k % n]]++;

    // Proportional fallback (minMs = 1) can still floor a tiny share to 0;
    // steal 1ms from the longest piece for each such piece.
    for (var m = 0; m < n; m++) {
      if (ints[m] >= minMs) continue;
      var donor = ints.indexOf(Math.max.apply(null, ints));
      if (ints[donor] <= minMs) break;
      ints[donor]--; ints[m]++;
    }
    return ints;
  }

  // Mix channels down to mono and resample to 16kHz (what TinyASR expects)
  // with linear interpolation. Channels are averaged sample-wise (shorter
  // channels are zero-padded to the longest), NaN samples count as silence,
  // and output is clamped to [-1, 1]. Note linear interpolation has no
  // anti-alias filter; that is the specified trade-off and TinyASR is
  // tolerant of it. Returns an empty Float32Array for no/invalid input.
  function mixToMono16k(channels, sampleRate) {
    if (!Array.isArray(channels) || !channels.length) return new Float32Array(0);
    if (!isFiniteNumber(sampleRate) || sampleRate <= 0) return new Float32Array(0);

    var inputLen = 0;
    channels.forEach(function (ch) {
      if (ch && isFiniteNumber(ch.length)) inputLen = Math.max(inputLen, ch.length);
    });
    if (!inputLen) return new Float32Array(0);

    var mono = new Float64Array(inputLen);
    channels.forEach(function (ch) {
      if (!ch || !isFiniteNumber(ch.length)) return;
      for (var i = 0; i < ch.length; i++) {
        var v = Number(ch[i]);
        if (!Number.isNaN(v)) mono[i] += v;
      }
    });
    for (var j = 0; j < inputLen; j++) mono[j] /= channels.length;

    var outputLen = Math.max(1, Math.round(inputLen * TARGET_SAMPLE_RATE / sampleRate));
    var ratio = sampleRate / TARGET_SAMPLE_RATE;
    var out = new Float32Array(outputLen);
    for (var k = 0; k < outputLen; k++) {
      var pos = Math.min(k * ratio, inputLen - 1);
      var idx = Math.floor(pos);
      var frac = pos - idx;
      var next = Math.min(idx + 1, inputLen - 1);
      var value = mono[idx] * (1 - frac) + mono[next] * frac;
      out[k] = Math.min(1, Math.max(-1, value));
    }
    return out;
  }

  // mm:ss, floored to whole seconds. Minutes keep counting past 59
  // (a 61-minute recording reads "61:00", not "01:00"). Negative or
  // non-finite input reads "00:00".
  function formatTimestamp(ms) {
    var totalSec = isFiniteNumber(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
    var minutes = Math.floor(totalSec / 60);
    var seconds = totalSec % 60;
    return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
  }

  // Audio prep for TinyASR: it has its own Silero VAD, so no noise gate
  // (a gate ducks quiet word onsets and hurt it).
  // Just an 80Hz high-pass + loudness normalize to the same target.
  function formatModelBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n >= 1e9) return (n / 1e9).toFixed(2) + ' GB';
    if (n >= 1e6) return Math.round(n / 1e6) + ' MB';
    if (n >= 1e3) return Math.round(n / 1e3) + ' KB';
    return Math.round(n) + ' B';
  }
  function prepareAudioForTinyAsr(input) {
    if (!input || !input.length) {
      return { audio: new Float32Array(0), peakBefore: 0, rmsBefore: 0, peakAfter: 0, rmsAfter: 0, gainDb: 0 };
    }
    var n = input.length, out = new Float32Array(n);
    var a = 0.969, prevX = 0, prevY = 0, peakBefore = 0, sumBefore = 0;
    for (var i = 0; i < n; i++) {
      var x = Number(input[i]) || 0;
      var y = a * (prevY + x - prevX);
      prevX = x; prevY = y; out[i] = y;
      var ax = Math.abs(x);
      if (ax > peakBefore) peakBefore = ax;
      sumBefore += x * x;
    }
    var rmsBefore = Math.sqrt(sumBefore / n);
    var sum = 0, peak = 0;
    for (var m = 0; m < n; m++) { sum += out[m] * out[m]; var am = Math.abs(out[m]); if (am > peak) peak = am; }
    var rms = Math.sqrt(sum / n), scale = 1;
    if (rms > 1e-6) {
      scale = Math.min(0.11 / rms, 15.8);
      if (peak * scale > 0.95) scale = 0.95 / peak;
      if (scale < 0.2) scale = 0.2;
    }
    var sumAfter = 0, peakAfter = 0;
    for (var q = 0; q < n; q++) {
      out[q] = Math.max(-1, Math.min(1, out[q] * scale));
      sumAfter += out[q] * out[q];
      var aq = Math.abs(out[q]); if (aq > peakAfter) peakAfter = aq;
    }
    return { audio: out, peakBefore: peakBefore, rmsBefore: rmsBefore,
      peakAfter: peakAfter, rmsAfter: Math.sqrt(sumAfter / n),
      gainDb: 20 * Math.log10(scale || 1) };
  }

  // Post-correction toward the user's custom vocabulary: a word that
  // is a near-miss of a vocab term (edit distance 1, or 2 for long
  // terms, same first letter) is replaced by the term's spelling,
  // keeping trailing punctuation. Exact-case fixes included.
  function editDistance(a, b, cap) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > cap) return cap + 1;
    var prev = [], cur = [];
    for (var j = 0; j <= lb; j++) prev[j] = j;
    for (var i = 1; i <= la; i++) {
      cur[0] = i; var best = cur[0];
      for (var k = 1; k <= lb; k++) {
        cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1,
          prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
        if (cur[k] < best) best = cur[k];
      }
      if (best > cap) return cap + 1;
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[lb];
  }
  function applyVocabCorrections(segments, vocab) {
    var terms = String(vocab || '').split(/[,;\n]/)
      .map(function (t) { return t.trim(); })
      .filter(function (t) { return t.length >= 3 && t.length <= 40 && !/\s/.test(t); });
    if (!terms.length || !Array.isArray(segments)) return segments;
    return segments.map(function (seg) {
      if (!seg || typeof seg.text !== 'string') return seg;
      var text = seg.text.replace(/[^\s]+/g, function (word) {
        var m = word.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}'-]+)([^\p{L}\p{N}]*)$/u);
        if (!m) return word;
        var core = m[2], lower = core.toLowerCase();
        for (var i = 0; i < terms.length; i++) {
          var term = terms[i], tl = term.toLowerCase();
          if (lower === tl) return m[1] + term + m[3];
          var cap = tl.length >= 7 ? 2 : 1;
          if (core.length >= 4 && lower[0] === tl[0] &&
              editDistance(lower, tl, cap) <= cap) {
            return m[1] + term + m[3];
          }
        }
        return word;
      });
      return text === seg.text ? seg : Object.assign({}, seg, { text: text });
    });
  }

  // Collapse repetition loops inside one text: a phrase of 1-6
  // words repeated 3+ times back-to-back becomes one instance.
  function cleanRepetitions(text) {
    var words = cleanText(text).split(' ').filter(Boolean);
    if (words.length < 3) return words.join(' ');
    var changed = true, guard = 0;
    while (changed && guard++ < 20) {
      changed = false;
      for (var size = 6; size >= 1 && !changed; size--) {
        for (var i = 0; i + size * 3 <= words.length; i++) {
          var phrase = words.slice(i, i + size).join(' ').toLowerCase();
          var reps = 1;
          while (i + size * (reps + 1) <= words.length &&
                 words.slice(i + size * reps, i + size * (reps + 1)).join(' ').toLowerCase() === phrase) reps++;
          if (reps >= 3) {
            words.splice(i + size, size * (reps - 1));
            changed = true;
            break;
          }
        }
      }
    }
    return words.join(' ');
  }

  // Merge chunk results: clean repetitions, drop consecutive duplicate
  // segments, and strip duplicated leading words where overlapping chunks
  // re-transcribed the same speech. Input segments are ms-shaped.
  function dedupeSegments(segments) {
    if (!Array.isArray(segments)) return [];
    var out = [];
    segments.forEach(function (seg) {
      if (!seg) return;
      var text = cleanRepetitions(seg.text || '');
      if (!text) return;
      var prev = out[out.length - 1];
      if (prev) {
        if (prev.text.toLowerCase() === text.toLowerCase()) {
          prev.end = Math.max(prev.end, seg.end);
          return;
        }
        // Overlap dedup: longest suffix of prev == prefix of this (words).
        var prevWords = prev.text.split(' ');
        var words = text.split(' ');
        var maxK = Math.min(12, prevWords.length, words.length);
        for (var k = maxK; k >= 3; k--) {
          var suffix = prevWords.slice(-k).join(' ').toLowerCase().replace(/[.,!?]+$/, '');
          var prefix = words.slice(0, k).join(' ').toLowerCase().replace(/[.,!?]+$/, '');
          if (suffix === prefix) { words = words.slice(k); text = words.join(' '); break; }
        }
        if (!text) { prev.end = Math.max(prev.end, seg.end); return; }
      }
      out.push(Object.assign({}, seg, { text: text }));
    });
    out.forEach(function (seg, idx) { seg.id = idx; });
    return out;
  }

  // Heuristic "please check this line" flag. This is NOT a confidence
  // score: it flags repetition, mostly-non-letter text, and
  // implausible characters-per-second for a human to eyeball.
  function flagLowConfidence(segments) {
    if (!Array.isArray(segments)) return [];
    return segments.map(function (seg) {
      var text = cleanText(seg.text);
      var durS = Math.max(0.1, (seg.end - seg.start) / 1000);
      var cps = text.length / durS;
      var letters = (text.match(/[A-Za-z\u0900-\u097F]/g) || []).length;
      var repeated = cleanRepetitions(text) !== text;
      var low = repeated || cps > 28 || (text.length > 3 && letters / text.length < 0.5);
      var copy = Object.assign({}, seg);
      if (low) copy.lowConf = true; else delete copy.lowConf;
      return copy;
    });
  }

  // Word error rate (Levenshtein over normalized words), 0..1+.
  function wordErrorRate(reference, hypothesis) {
    function norm(s) {
      return cleanText(String(s || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097F ]+/g, ' '))
        .split(' ').filter(Boolean);
    }
    var ref = norm(reference), hyp = norm(hypothesis);
    if (!ref.length) return hyp.length ? 1 : 0;
    var prev = [];
    for (var j = 0; j <= hyp.length; j++) prev[j] = j;
    for (var i = 1; i <= ref.length; i++) {
      var cur = [i];
      for (var k = 1; k <= hyp.length; k++) {
        cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1,
          prev[k - 1] + (ref[i - 1] === hyp[k - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[hyp.length] / ref.length;
  }

  var LOAD_STALL_TIMEOUT_MS = 120000;
  // True when a stage has made no progress for longer than its budget.
  // Downloading is exempt (main-process progress + cancel + resume);
  // loading gets 120s, transcribing scales with audio length (CPU Medium
  // is legitimately slow) but is never infinite.
  function stageStalled(stage, msSinceProgress, audioSeconds) {
    if (stage === 'downloading') return false;
    if (stage === 'loading') return msSinceProgress > LOAD_STALL_TIMEOUT_MS;
    if (stage === 'transcribing') {
      var budget = Math.max(180000, (audioSeconds || 0) * 6000);
      return msSinceProgress > budget;
    }
    return msSinceProgress > LOAD_STALL_TIMEOUT_MS;
  }
  // Raw engine errors -> plain English for the panel. Returns
  // { friendly, raw }: raw is the original message, shown only under a
  // collapsible Details toggle when it differs from friendly. Glide's
  // own already-plain messages pass through unchanged.
  function friendlyCaptionError(message) {
    var raw = String(message == null ? 'unknown error' : message).trim() || 'unknown error';
    var m = raw.toLowerCase();
    var friendly = null;
    if (m.indexOf('stalled') !== -1 || m.indexOf('cancelled') !== -1) {
      friendly = raw; // Glide's own plain-English stage errors pass through
    } else if (/failed to fetch|network|download failed|err_internet|enotfound|econnreset/.test(m)) {
      friendly = 'The TinyASR English pack download failed — check your internet for the first ' +
        'download, then Retry. Partial downloads are kept and resume.';
    } else if (/out of memory|oom|allocation failed|memory allocation/.test(m)) {
      friendly = 'Captions ran out of memory. Your recording is safe — Retry, or split the clip and caption it in pieces.';
    } else if (m.indexOf('typeerror') !== -1 || m.indexOf('is not a function') !== -1 ||
               m.indexOf('is not defined') !== -1) {
      friendly = 'Something went wrong inside the captions engine. Your recording is safe — Retry.';
    }
    return { friendly: friendly || raw, raw: raw };
  }


  // ---------- v0.12 caption style + voiceover mix ----------
  var CAPTION_FONTS = Object.freeze([
    Object.freeze({ id: 'jakarta', label: 'Plus Jakarta Sans', family: '"Plus Jakarta Sans", Manrope, sans-serif' }),
    Object.freeze({ id: 'manrope', label: 'Manrope', family: 'Manrope, "Segoe UI", sans-serif' }),
    Object.freeze({ id: 'mono', label: 'Mono', family: 'ui-monospace, Consolas, monospace' }),
  ]);
  function validHex(v, dflt) {
    return (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) ? v.toLowerCase() : dflt;
  }
  function normalizeCaptionStyle(raw) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    var font = CAPTION_FONTS.some(function (f) { return f.id === r.font; }) ? r.font : 'jakarta';
    return {
      font: font,
      color: validHex(r.color, '#ffffff'),
      bgColor: validHex(r.bgColor, '#0a0a0b'),
      bgOpacity: Math.max(0, Math.min(1, isFiniteNumber(r.bgOpacity) ? r.bgOpacity : 0.92)),
      bold: r.bold !== false,
      wordsPerLine: Math.max(2, Math.min(12, Math.round(isFiniteNumber(r.wordsPerLine) ? r.wordsPerLine : 7))),
      maxWidth: Math.max(0.45, Math.min(0.96, isFiniteNumber(r.maxWidth) ? r.maxWidth : 0.86)),
    };
  }
  function captionFontFamily(fontId) {
    var f = CAPTION_FONTS.find(function (x) { return x.id === fontId; }) || CAPTION_FONTS[0];
    return f.family;
  }
  function hexToRgba(hex, alpha) {
    var h = validHex(hex, '#0a0a0b');
    var r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
    var a = Math.max(0, Math.min(1, isFiniteNumber(alpha) ? alpha : 1));
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  // Group caption words into display lines. The renderer additionally
  // wraps any line that still measures wider than maxWidth.
  function captionLines(text, wordsPerLine) {
    var words = cleanText(text).split(' ').filter(Boolean);
    if (!words.length) return [];
    var per = Math.max(1, Math.round(isFiniteNumber(wordsPerLine) ? wordsPerLine : 7));
    var lines = [];
    for (var i = 0; i < words.length; i += per) lines.push(words.slice(i, i + per).join(' '));
    return lines;
  }
  function speedAtMs(segments, t, fallback) {
    var speed = isFiniteNumber(fallback) && fallback > 0 ? fallback : 1;
    (segments || []).forEach(function (seg) {
      if (seg && t >= seg.start && t < seg.end && seg.speed > 0) speed = seg.speed;
    });
    return speed;
  }
  // v0.15.4: deleting a voiceover must delete ITS captions too — audio
  // gone but burned-in lines staying was Piyush's bug. Provenance first:
  // segments generated since v0.15.4 carry srcVoiceIds (voiceover segment
  // ids overlapping them at generation) + srcClip; a line sourced only
  // from the deleted voiceover goes, a line also sourced from clip speech
  // or a remaining voiceover stays. Legacy segments (no provenance) fall
  // back to overlap: removed when the deleted range covers at least half
  // the line or its centre, unless a remaining voiceover covers it just
  // as much. Returns { kept, removed } (new arrays, ids reassigned).
  function removeCaptionsForVoiceover(segments, deleted, remaining) {
    var segs = Array.isArray(segments) ? segments : [];
    if (!deleted) return { kept: segs.slice(), removed: [] };
    var rest = Array.isArray(remaining) ? remaining : [];
    var overlapMs = function (a, b) {
      return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
    };
    var kept = [], removed = [];
    segs.forEach(function (seg) {
      if (!seg || !isFiniteNumber(seg.start) || !isFiniteNumber(seg.end)) { kept.push(seg); return; }
      var drop = false;
      if (Array.isArray(seg.srcVoiceIds)) {
        var fromDeleted = seg.srcVoiceIds.indexOf(deleted.id) !== -1;
        var fromRest = seg.srcVoiceIds.some(function (id) {
          return rest.some(function (v) { return v.id === id; });
        });
        drop = fromDeleted && !fromRest && !seg.srcClip;
      } else {
        var len = Math.max(1, seg.end - seg.start);
        var centre = (seg.start + seg.end) / 2;
        var delOverlap = overlapMs(seg, deleted);
        var restOverlap = rest.reduce(function (m, v) {
          return Math.max(m, overlapMs(seg, v));
        }, 0);
        drop = delOverlap > 0 && delOverlap >= restOverlap &&
          (delOverlap >= len / 2 || (centre >= deleted.start && centre < deleted.end));
      }
      (drop ? removed : kept).push(seg);
    });
    kept.forEach(function (seg, i) { if (seg) seg.id = i; });
    return { kept: kept, removed: removed };
  }
  // Tag freshly generated segments with where their speech came from, so
  // a later voiceover delete knows exactly which lines were its.
  function tagCaptionSources(segments, voiceovers, hasClip) {
    var vos = Array.isArray(voiceovers) ? voiceovers : [];
    (segments || []).forEach(function (seg) {
      seg.srcVoiceIds = vos.filter(function (v) {
        return !v.muted && Math.min(seg.end, v.end) > Math.max(seg.start, v.start);
      }).map(function (v) { return v.id; });
      seg.srcClip = !!hasClip;
    });
    return segments;
  }
  // Mix clip speech + voiceover into one 16kHz mono timeline for TinyASR.
  // Music is deliberately never an input, so lyrics cannot pollute the
  // transcript. Times stay in SOURCE timeline ms: trim only decides what
  // is audible in the final edit, and speed segments change playback rate,
  // not where words sit on the source timeline. Voiceover file position
  // advances by the speed at each source instant (matching preview/export
  // playbackRate), honours offset/end/volume/mute, and is placed at its
  // block start. Returns peak/rms + which sources actually contributed.
  function mixCaptionAudio(opts) {
    var o = opts || {};
    var clip = o.clipAudio || null;
    // v0.14: voiceTracks = [{audio, track}] for multi-voiceover; legacy
    // single voiceAudio+voiceover still accepted.
    var voiceTracks = Array.isArray(o.voiceTracks) ? o.voiceTracks.filter(function (x) {
      return x && x.audio && x.audio.length && x.track && !x.track.muted;
    }) : ((o.voiceAudio && o.voiceover && !o.voiceover.muted)
      ? [{ audio: o.voiceAudio, track: o.voiceover }] : []);
    var durationMs = Math.max(0, Math.round(isFiniteNumber(o.durationMs) ? o.durationMs : 0));
    var clipMs = clip ? Math.round(clip.length / 16) : 0;
    var voiceEndMs = voiceTracks.reduce(function (m, x) { return Math.max(m, Math.round(x.track.end || 0)); }, 0);
    if (!durationMs) durationMs = Math.max(clipMs, voiceEndMs);
    var n = Math.max(0, Math.round(durationMs * 16));
    var out = new Float32Array(n);
    var sources = [];
    if (clip && clip.length) {
      var clipGain = isFiniteNumber(o.clipGain) ? o.clipGain : 1;
      var cn = Math.min(n, clip.length);
      for (var i = 0; i < cn; i++) out[i] += (Number(clip[i]) || 0) * clipGain;
      if (clipGain !== 0) sources.push('clip');
    }
    voiceTracks.forEach(function (vt) {
      var voice = vt.audio, vo = vt.track;
      var startMs = Math.max(0, Math.round(vo.start || 0));
      var endMs = Math.min(durationMs, Math.round(vo.end || startMs));
      var offsetMs = Math.max(0, vo.offsetMs || 0);
      var gain = Math.max(0, Math.min(1.5, isFiniteNumber(vo.volume) ? vo.volume : 1));
      if (gain > 0 && endMs > startMs) {
        var fileMs = offsetMs;
        var startSample = Math.round(startMs * 16);
        var endSample = Math.min(n, Math.round(endMs * 16));
        for (var s2 = startSample; s2 < endSample; s2++) {
          var tMs = s2 / 16;
          var pos = fileMs * 16;
          var idx = Math.floor(pos);
          if (idx >= voice.length) break;
          var frac = pos - idx;
          var next = Math.min(idx + 1, voice.length - 1);
          out[s2] += ((Number(voice[idx]) || 0) * (1 - frac) + (Number(voice[next]) || 0) * frac) * gain;
          fileMs += speedAtMs(o.speedSegments, tMs, o.speed) / 16;
        }
        if (sources.indexOf('voiceover') === -1) sources.push('voiceover');
      }
    });
    var peak = 0, sum = 0;
    for (var k = 0; k < n; k++) {
      out[k] = Math.max(-1, Math.min(1, out[k]));
      var a = Math.abs(out[k]); if (a > peak) peak = a; sum += out[k] * out[k];
    }
    return { audio: out, peak: peak, rms: n ? Math.sqrt(sum / n) : 0,
      durationMs: durationMs, sources: sources };
  }


  // TinyASR returns word-level timestamps; words are grouped back into
  // caption lines here: break on a >650ms
  // pause, >42 chars, >4.5s line, or sentence end. A 120ms lead-in is
  // applied so the line is on screen as the word lands. Chunks whose
  // text contains spaces (segment-level fallback / mocks) pass through
  // as their own segment. Input timestamps are seconds (worker shape)
  // or ms ({start,end}); output ms segments.
  var CAPTION_LEAD_IN_MS = 120;
  function groupWordChunks(chunks, durationMs) {
    var words = normalizeSegments(chunks, durationMs);
    var out = [];
    var cur = null;
    function flush() { if (cur) { out.push(cur); cur = null; } }
    words.forEach(function (w) {
      var isSegmentChunk = w.text.indexOf(' ') !== -1;
      if (isSegmentChunk) {
        flush();
        out.push({ start: w.start, end: w.end, text: w.text, _seg: true });
        return;
      }
      if (cur) {
        var gap = w.start - cur.end;
        var tooLong = (cur.text.length + 1 + w.text.length) > 42;
        var tooSlow = (w.end - cur.start) > 4500;
        var sentenceEnd = /[.!?]$/.test(cur.text) && (cur.end - cur.start) > 1200;
        if (gap > 650 || tooLong || tooSlow || sentenceEnd) flush();
      }
      if (!cur) cur = { start: w.start, end: w.end, text: w.text };
      else { cur.text += ' ' + w.text; cur.end = Math.max(cur.end, w.end); }
    });
    flush();
    var prevEnd = 0;
    out.forEach(function (seg, i) {
      if (!seg._seg) seg.start = Math.max(prevEnd, seg.start - CAPTION_LEAD_IN_MS);
      delete seg._seg;
      if (seg.end <= seg.start) seg.end = seg.start + 400;
      prevEnd = seg.end;
      seg.id = i;
    });
    return out;
  }
  // Manual timing fine-tune (slider -2..+2s): positive = captions later.
  function normalizeCaptionOffsetMs(v) {
    var n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(-2000, Math.min(2000, Math.round(n / 50) * 50));
  }

  return {
    groupWordChunks: groupWordChunks,
    normalizeCaptionOffsetMs: normalizeCaptionOffsetMs,
    CAPTION_LEAD_IN_MS: CAPTION_LEAD_IN_MS,
    TINYASR_PACK: TINYASR_PACK,
    tinyAsrPackForLang: tinyAsrPackForLang,
    formatModelBytes: formatModelBytes,
    prepareAudioForTinyAsr: prepareAudioForTinyAsr,
    applyVocabCorrections: applyVocabCorrections,
    cleanRepetitions: cleanRepetitions,
    dedupeSegments: dedupeSegments,
    flagLowConfidence: flagLowConfidence,
    wordErrorRate: wordErrorRate,
    normalizeSegments: normalizeSegments,
    captionAt: captionAt,
    splitLongSegments: splitLongSegments,
    mixToMono16k: mixToMono16k,
    formatTimestamp: formatTimestamp,
    stageStalled: stageStalled,
    LOAD_STALL_TIMEOUT_MS: LOAD_STALL_TIMEOUT_MS,
    friendlyCaptionError: friendlyCaptionError,
    CAPTION_FONTS: CAPTION_FONTS,
    normalizeCaptionStyle: normalizeCaptionStyle,
    captionFontFamily: captionFontFamily,
    hexToRgba: hexToRgba,
    captionLines: captionLines,
    mixCaptionAudio: mixCaptionAudio,
    removeCaptionsForVoiceover: removeCaptionsForVoiceover,
    tagCaptionSources: tagCaptionSources,
  };
});
