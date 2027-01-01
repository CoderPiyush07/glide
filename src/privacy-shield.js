// Privacy Shield: offline OCR line -> sensitive detection + tracking.
// Pure helpers (renderer + node tests). Boxes normalized to source frame.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlidePrivacy = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var LABELS = { email: 'Email', api_key: 'API key', token: 'Token', phone: 'Phone', password: 'Password', otp: 'OTP' };
  var PATTERNS = [
    ['email', /[\w.+-]+@[\w-]+\.[\w.]+/i],
    ['api_key', /\b(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{10,}|AKIA[A-Z0-9]{12,})\b/],
    ['token', /\b(ghp_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|xox[baprs]-[A-Za-z0-9-]{8,}|Bearer\s+[A-Za-z0-9._-]{12,})\b/i],
    ['phone', /(\+\d{1,3}[\s-]?)?(\(?\d{3,5}\)?[\s-])\d{3,5}[\s-]\d{4}\b|\+\d{1,3}[\d\s-]{8,}\d/],
  ];
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function padBox(b, px, py) {
    var x = clamp(b.x - px, 0, 1), y = clamp(b.y - py, 0, 1);
    return { x: x, y: y, w: clamp(b.x + b.w + px, 0, 1) - x, h: clamp(b.y + b.h + py, 0, 1) - y };
  }
  function union(a, b) {
    var x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x: x, y: y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  }
  // lines: [{text,x,y,w,h}] normalized. Word boxes optional: words same shape.
  function detect(lines) {
    var out = [], seen = {};
    function add(kind, box, text) {
      var key = kind + ':' + Math.round(box.x * 50) + ':' + Math.round(box.y * 50);
      if (seen[key]) return; seen[key] = 1;
      out.push({ kind: kind, label: LABELS[kind], box: padBox(box, 0.017, 0.022), text: String(text || '').slice(0, 80) });
    }
    (lines || []).forEach(function (ln) {
      if (!ln || !ln.text) return;
      PATTERNS.forEach(function (p) {
        var m = String(ln.text).match(p[1]); if (!m) return;
        var box = { x: ln.x, y: ln.y, w: ln.w, h: ln.h };
        // Tighten to matched substring share of the line when no word boxes.
        if (ln.text.length > m[0].length + 2) {
          var at = ln.text.indexOf(m[0]) / ln.text.length;
          box = { x: ln.x + ln.w * at, y: ln.y, w: Math.max(0.03, ln.w * m[0].length / ln.text.length), h: ln.h };
        }
        add(p[0], box, m[0]);
      });
    });
    // Label context: password / OTP value on same row right of label, or below.
    (lines || []).forEach(function (ln) {
      var low = String(ln.text || '').trim().toLowerCase();
      var kind = /\b(password|passwd|pwd)\b/.test(low) ? 'password'
        : /\b(otp|one[- ]time|verification code)\b/.test(low) ? 'otp' : null;
      if (!kind) return;
      var cands = (lines || []).filter(function (o) {
        return o !== ln && o.text && o.text.trim().length >= 3 &&
          ((o.x > ln.x + ln.w * 0.5 && Math.abs((o.y + o.h / 2) - (ln.y + ln.h / 2)) < Math.max(0.035, ln.h)) ||
           (o.y > ln.y && o.y < ln.y + 0.09 && Math.abs(o.x - ln.x) < 0.08));
      }).sort(function (a, b) { return Math.hypot(a.x - ln.x, a.y - ln.y) - Math.hypot(b.x - ln.x, b.y - ln.y); });
      if (cands.length) add(kind, cands[0], cands[0].text);
      else if (kind === 'password' && /[:*•]/.test(ln.text)) add(kind, ln, ln.text);
    });
    return out;
  }
  function center(b) { return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; }
  // samples: [{t, dets:[{kind,box,text}]}] every 100ms -> tracks with keyframes.
  // Temporal union +-80ms (neighbour samples) prevents entry/exit leaks.
  function buildTracks(samples, duration) {
    var tracks = [];
    (samples || []).forEach(function (s) {
      (s.dets || []).forEach(function (d) {
        var best = null, bestScore = 1e9;
        tracks.forEach(function (tr) {
          if (tr.kind !== d.kind || s.t - tr.lastT > 600) return;
          var c1 = center(tr.lastBox), c2 = center(d.box);
          var dist = Math.hypot(c1.x - c2.x, c1.y - c2.y);
          var sameText = tr.text && d.text && tr.text === d.text;
          var score = dist - (sameText ? 0.2 : 0);
          if (dist < 0.35 && score < bestScore) { best = tr; bestScore = score; }
        });
        if (!best) {
          best = { kind: d.kind, label: LABELS[d.kind] || d.kind, text: d.text || '',
            start: Math.max(0, s.t - 100), end: s.t + 200, lastT: s.t, lastBox: d.box, keyframes: [] };
          tracks.push(best);
        }
        best.lastT = s.t; best.lastBox = d.box;
        best.end = Math.min(duration || s.t + 200, s.t + 200);
        best.keyframes.push({ t: s.t, x: d.box.x, y: d.box.y, w: d.box.w, h: d.box.h });
      });
    });
    tracks.forEach(function (tr) {
      tr.keyframes = tr.keyframes.map(function (k, i, arr) {
        var b = { x: k.x, y: k.y, w: k.w, h: k.h };
        [arr[i - 1], arr[i + 1]].forEach(function (n) {
          if (n && Math.abs(n.t - k.t) <= 150) b = union(b, n);
        });
        return { t: k.t, x: b.x, y: b.y, w: b.w, h: b.h };
      });
      if (tr.end - tr.start < 300) tr.end = Math.min(duration || tr.end, tr.start + 300);
      delete tr.lastT; delete tr.lastBox;
    });
    return tracks.filter(function (tr) { return tr.keyframes.length; })
      .sort(function (a, b) { return a.start - b.start; });
  }
  function boxAt(keyframes, t) {
    if (!keyframes || !keyframes.length) return null;
    if (t <= keyframes[0].t) return keyframes[0];
    var last = keyframes[keyframes.length - 1];
    if (t >= last.t) return last;
    for (var i = 1; i < keyframes.length; i++) {
      if (t <= keyframes[i].t) {
        var a = keyframes[i - 1], b = keyframes[i], k = (t - a.t) / Math.max(1, b.t - a.t);
        return { t: t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k,
          w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k };
      }
    }
    return last;
  }
  return { LABELS: LABELS, detect: detect, buildTracks: buildTracks, boxAt: boxAt, padBox: padBox, union: union };
});
