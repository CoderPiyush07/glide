// Glide annotations (v0.10): text / arrow / blur-mosaic privacy mask.
// Pure data helpers shared by renderer (window.GlideAnnotations) and node
// tests. Geometry is normalized to the stage (0..1) so preview, video
// export and GIF render identically at any resolution/format.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideAnnotations = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TYPES = ['text', 'arrow', 'blur'];
  var ENTRIES = ['fade', 'pop', 'none'];
  var SHAPES = ['rect', 'oval'];
  var BLUR_STYLES = ['blur', 'mosaic'];
  // 8 arrow directions: name -> unit vector (screen coords, y down).
  var DIRECTIONS = {
    right: [1, 0], downRight: [0.7071, 0.7071], down: [0, 1], downLeft: [-0.7071, 0.7071],
    left: [-1, 0], upLeft: [-0.7071, -0.7071], up: [0, -1], upRight: [0.7071, -0.7071],
  };
  var seq = 0;
  var SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  function safeId(v, fallback) {
    return (typeof v === 'string' && SAFE_ID.test(v)) ? v : fallback;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, dflt) { return (typeof v === 'number' && isFinite(v)) ? v : dflt; }
  function color(v, dflt) {
    return (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim())) ? v.trim().toLowerCase() : dflt;
  }

  function defaults(type) {
    if (type === 'arrow') return {
      type: 'arrow', x: 0.34, y: 0.62, x2: 0.58, y2: 0.42, w: 0.24, h: 0.2,
      color: '#ffd23c', width: 7, direction: 'upRight', entry: 'pop',
    };
    if (type === 'blur') return {
      type: 'blur', x: 0.58, y: 0.16, w: 0.3, h: 0.2, x2: 0.88, y2: 0.36,
      color: '#ffffff', blur: 18, shape: 'rect', blurStyle: 'blur', entry: 'fade',
    };
    return {
      type: 'text', x: 0.3, y: 0.68, w: 0.4, h: 0.13, x2: 0.7, y2: 0.81,
      text: 'Look at this', fontSize: 34, color: '#ffffff', bg: true, entry: 'pop',
    };
  }

  // Normalize any stored/loaded annotation into a safe, complete object.
  function normalize(raw, duration) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    var type = TYPES.indexOf(r.type) !== -1 ? r.type : 'text';
    var d = defaults(type);
    var dur = Math.max(300, num(duration, 14000));
    var start = clamp(Math.round(num(r.start, 0)), 0, Math.max(0, dur - 300));
    var end = clamp(Math.round(num(r.end, start + 2500)), start + 300, dur);
    var a = {
      id: safeId(r.id, 'ann-' + (++seq) + '-' + start),
      type: type, start: start, end: end, enabled: r.enabled !== false,
      x: clamp(num(r.x, d.x), 0, 0.98), y: clamp(num(r.y, d.y), 0, 0.98),
      w: clamp(num(r.w, d.w), 0.04, 1), h: clamp(num(r.h, d.h), 0.03, 1),
      x2: clamp(num(r.x2, d.x2), 0, 1), y2: clamp(num(r.y2, d.y2), 0, 1),
      text: (typeof r.text === 'string' && r.text.trim()) ? r.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, 120) : (d.text || ''),
      fontSize: clamp(Math.round(num(r.fontSize, d.fontSize || 34)), 14, 96),
      color: color(r.color, d.color || '#ffffff'),
      bg: typeof r.bg === 'boolean' ? r.bg : !!d.bg,
      width: clamp(Math.round(num(r.width, d.width || 7)), 2, 24),
      direction: DIRECTIONS[r.direction] ? r.direction : (d.direction || 'upRight'),
      blur: clamp(Math.round(num(r.blur, d.blur || 18)), 2, 48),
      shape: SHAPES.indexOf(r.shape) !== -1 ? r.shape : (d.shape || 'rect'),
      blurStyle: BLUR_STYLES.indexOf(r.blurStyle) !== -1 ? r.blurStyle : (d.blurStyle || 'blur'),
      entry: ENTRIES.indexOf(r.entry) !== -1 ? r.entry : (d.entry || 'fade'),
      trackId: safeId(r.trackId, 'track-annotation'),
      privacy: r.privacy === true,
      privacyKind: ['email','api_key','token','phone','password','otp'].indexOf(r.privacyKind) !== -1 ? r.privacyKind : null,
      keyframes: Array.isArray(r.keyframes) ? r.keyframes.slice(0, 20000).map(function (k) {
        return { t: clamp(Math.round(num(k && k.t, start)), 0, dur),
          x: clamp(num(k && k.x, d.x), 0, 1), y: clamp(num(k && k.y, d.y), 0, 1),
          w: clamp(num(k && k.w, d.w), 0.01, 1), h: clamp(num(k && k.h, d.h), 0.01, 1) };
      }).sort(function (a, b) { return a.t - b.t; }) : [],
    };
    if (a.x + a.w > 1) { a.w = Math.max(0.04, 1 - a.x); a.x = Math.min(a.x, 1 - a.w); }
    if (a.y + a.h > 1) { a.h = Math.max(0.03, 1 - a.y); a.y = Math.min(a.y, 1 - a.h); }
    return a;
  }

  function create(type, startMs, duration) {
    var dur = Math.max(300, num(duration, 14000));
    var start = clamp(Math.round(num(startMs, 0)), 0, Math.max(0, dur - 300));
    return normalize(Object.assign(defaults(type), {
      id: 'ann-' + Date.now().toString(36) + '-' + (++seq),
      start: start, end: Math.min(dur, start + 2500),
    }), dur);
  }

  function visibleAt(list, t) {
    return (list || []).filter(function (a) { return a && a.enabled !== false && t >= a.start && t < a.end; });
  }

  // Entry animation: first 350ms. fade -> alpha only; pop -> alpha + scale
  // overshoot around the annotation centre; none -> fully present.
  function entryState(a, t) {
    if (!a || a.entry === 'none') return { alpha: 1, scale: 1 };
    var k = clamp((t - a.start) / 350, 0, 1);
    if (k >= 1) return { alpha: 1, scale: 1 };
    var ease = 1 - Math.pow(1 - k, 3);
    if (a.entry === 'pop') return { alpha: ease, scale: 0.72 + 0.34 * ease - 0.06 * Math.max(0, ease - 0.82) / 0.18 };
    return { alpha: ease, scale: 1 };
  }

  // Set an arrow's endpoint from one of 8 directions, keeping its length.
  function applyDirection(a, direction) {
    var v = DIRECTIONS[direction];
    if (!a || !v) return a;
    var len = Math.hypot(a.x2 - a.x, a.y2 - a.y) || 0.28;
    len = clamp(len, 0.08, 0.7);
    a.direction = direction;
    a.x2 = clamp(a.x + v[0] * len, 0.01, 0.99);
    a.y2 = clamp(a.y + v[1] * len, 0.01, 0.99);
    syncBox(a);
    return a;
  }
  function syncBox(a) {
    if (a.type === 'arrow') {
      a.w = Math.max(0.04, Math.abs(a.x2 - a.x));
      a.h = Math.max(0.03, Math.abs(a.y2 - a.y));
    }
    return a;
  }
  // Hit box in normalized coords (arrow uses endpoint bounds + padding).
  function bounds(a) {
    if (a.type === 'arrow') {
      var pad = 0.035;
      return {
        x: clamp(Math.min(a.x, a.x2) - pad, 0, 1), y: clamp(Math.min(a.y, a.y2) - pad, 0, 1),
        w: Math.abs(a.x2 - a.x) + pad * 2, h: Math.abs(a.y2 - a.y) + pad * 2,
      };
    }
    return { x: a.x, y: a.y, w: a.w, h: a.h };
  }
  function contains(a, nx, ny) {
    var b = bounds(a);
    return nx >= b.x && nx <= b.x + b.w && ny >= b.y && ny <= b.y + b.h;
  }
  function label(a) {
    if (!a) return 'Annotation';
    if (a.privacy) return 'Privacy: ' + ({email:'Email',api_key:'API key',token:'Token',phone:'Phone',password:'Password',otp:'OTP'}[a.privacyKind] || 'Blur');
    if (a.type === 'text') return (a.text || 'Text').slice(0, 22);
    if (a.type === 'arrow') return 'Arrow';
    return a.blurStyle === 'mosaic' ? 'Mosaic mask' : 'Blur mask';
  }
  // Lane assignment for the timeline: overlapping annotations stack into
  // lanes (like zoom blocks) so every block stays grabbable and a drag
  // only clamps against same-lane neighbours — never merge/vanish.
  function lanes(list) {
    var sorted = (list || []).slice().sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    var laneEnds = [], out = {};
    sorted.forEach(function (a) {
      var lane = laneEnds.findIndex(function (end) { return a.start >= end - 60; });
      if (lane < 0) { laneEnds.push(a.end); lane = laneEnds.length - 1; }
      else laneEnds[lane] = a.end;
      Object.defineProperty(out, a.id, { value: lane, enumerable: true, writable: true, configurable: true });
    });
    return { laneOf: out, count: Math.max(1, laneEnds.length) };
  }

  return {
    TYPES: TYPES, ENTRIES: ENTRIES, SHAPES: SHAPES, BLUR_STYLES: BLUR_STYLES,
    DIRECTIONS: DIRECTIONS, defaults: defaults, normalize: normalize, create: create,
    visibleAt: visibleAt, entryState: entryState, applyDirection: applyDirection,
    syncBox: syncBox, bounds: bounds, contains: contains, label: label, lanes: lanes,
  };
});
