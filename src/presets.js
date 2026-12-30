// Glide style presets (v0.10): one-click saved look.
// Pure helpers shared by renderer (window.GlidePresets) and node tests.
// A preset captures ONLY look fields: background kind/value, frame
// padding/radius/blur/shadow, cursor size + style toggles, caption
// size/position/on, format, zoom strength/on. Timeline edits, media,
// speed, volume and export settings are never touched by a preset.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlidePresets = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var FIELDS = ['format', 'bg', 'bgKind', 'bgAnim', 'bgSolid', 'bgGradient',
    'bgCustomColor', 'bgCustomImage', 'padding', 'radius', 'bgBlur', 'shadow',
    'removeBg', 'zoomOn', 'zoomStrength', 'cursorSmooth', 'cursorShow',
    'cursorScale', 'rippleOn', 'highlightOn', 'trailOn',
    'captionsOn', 'captionSize', 'captionPos', 'captionStyle',
    'cursorStyle', 'cursorAutoHide', 'cursorHideDelayMs', 'cursorFadeMs',
    'clickSoundOn', 'clickSoundVolume', 'clickSoundStyle',
    'captionPosition', 'faceOn', 'camScale', 'camCorner', 'camPosition'];
  var FORMATS = ['16:9', '9:16', '1:1'];
  var BG_KINDS = ['wallpaper', 'animated', 'solid', 'gradient', 'none', 'custom'];
  var seq = 0;
  var SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
  function safeId(v, fallback) {
    return (typeof v === 'string' && SAFE_ID.test(v)) ? v : fallback;
  }
  // v0.16.1: custom background may only be an embedded raster image.
  // http(s)/file/UNC/javascript/blob and SVG (script-bearing) are rejected,
  // so a crafted project/preset cannot make Glide fetch or read a path.
  var MAX_CUSTOM_IMAGE_CHARS = 12000000; // ~9 MB decoded
  var CUSTOM_IMAGE_RE = /^data:image\/(?:png|jpeg|gif|webp|bmp|avif);base64,[A-Za-z0-9+/]+={0,2}$/;
  function normalizeCustomImage(v) {
    return (typeof v === 'string' && v.length <= MAX_CUSTOM_IMAGE_CHARS &&
      CUSTOM_IMAGE_RE.test(v)) ? v : null;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function int(v, d, lo, hi) { return clamp(Math.round(num(v, d)), lo, hi); }
  function bool(v, d) { return typeof v === 'boolean' ? v : d; }

  function hex(v, d) { return (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) ? v.toLowerCase() : d; }
  function normalizePosition(raw) {
    if (!raw || typeof raw !== 'object' || !isFinite(raw.x) || !isFinite(raw.y)) return null;
    return { x: clamp(raw.x, 0, 1), y: clamp(raw.y, 0, 1) };
  }
  function normalizeCaptionStyle(raw) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    return {
      font: ['jakarta', 'manrope', 'mono'].indexOf(r.font) !== -1 ? r.font : 'jakarta',
      color: hex(r.color, '#ffffff'), bgColor: hex(r.bgColor, '#0a0a0b'),
      bgOpacity: clamp(num(r.bgOpacity, 0.92), 0, 1), bold: bool(r.bold, true),
      wordsPerLine: int(r.wordsPerLine, 7, 2, 12),
      maxWidth: clamp(num(r.maxWidth, 0.86), 0.45, 0.96),
    };
  }
  function normalizeLook(raw) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    return {
      format: FORMATS.indexOf(r.format) !== -1 ? r.format : '16:9',
      bg: int(r.bg, 0, 0, 22), bgKind: BG_KINDS.indexOf(r.bgKind) !== -1 ? r.bgKind : 'wallpaper',
      bgAnim: int(r.bgAnim, 0, 0, 7), bgSolid: int(r.bgSolid, 0, 0, 11),
      bgGradient: int(r.bgGradient, 0, 0, 11),
      bgCustomColor: (typeof r.bgCustomColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.bgCustomColor))
        ? r.bgCustomColor.toLowerCase() : '#5b3df0',
      bgCustomImage: normalizeCustomImage(r.bgCustomImage),
      padding: clamp(num(r.padding, 18), 0, 40), radius: clamp(num(r.radius, 0), 0, 40),
      bgBlur: clamp(num(r.bgBlur, 0), 0, 30), shadow: clamp(num(r.shadow, 35), 0, 100),
      removeBg: bool(r.removeBg, false),
      zoomOn: bool(r.zoomOn, true), zoomStrength: clamp(num(r.zoomStrength, 1.8), 1.3, 2.6),
      cursorSmooth: bool(r.cursorSmooth, true), cursorShow: bool(r.cursorShow, true),
      cursorScale: clamp(num(r.cursorScale, 1), 0.6, 2),
      rippleOn: bool(r.rippleOn, true), highlightOn: bool(r.highlightOn, false),
      trailOn: bool(r.trailOn, true),
      captionsOn: bool(r.captionsOn, true),
      captionSize: clamp(num(r.captionSize, 1), 0.7, 1.5),
      captionPos: r.captionPos === 'top' ? 'top' : 'bottom',
      captionStyle: normalizeCaptionStyle(r.captionStyle),
      cursorStyle: ['arrow', 'ring', 'dot'].indexOf(r.cursorStyle) !== -1 ? r.cursorStyle : 'arrow',
      cursorAutoHide: bool(r.cursorAutoHide, true),
      cursorHideDelayMs: int(r.cursorHideDelayMs, 2000, 500, 6000),
      cursorFadeMs: int(r.cursorFadeMs, 350, 80, 1000),
      clickSoundOn: bool(r.clickSoundOn, false),
      clickSoundVolume: clamp(num(r.clickSoundVolume, 0.5), 0, 1),
      clickSoundStyle: ['soft', 'pop', 'tick'].indexOf(r.clickSoundStyle) !== -1 ? r.clickSoundStyle : 'soft',
      captionPosition: normalizePosition(r.captionPosition),
      faceOn: bool(r.faceOn, true),
      camScale: clamp(num(r.camScale, 1), 0.6, 1.6),
      camCorner: ['tl', 'tr', 'bl', 'br'].indexOf(r.camCorner) !== -1 ? r.camCorner : 'br',
      camPosition: normalizePosition(r.camPosition),
    };
  }
  function capture(state) {
    var look = {};
    FIELDS.forEach(function (f) { look[f] = state ? state[f] : undefined; });
    return normalizeLook(look);
  }
  function normalizePreset(raw) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    var name = (typeof r.name === 'string') ? r.name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40) || 'My preset' : 'My preset';
    return {
      id: safeId(r.id, 'preset-' + (++seq)),
      name: name, builtin: !!r.builtin, look: normalizeLook(r.look || r),
    };
  }
  function builtins() {
    return [
      normalizePreset({ id: 'builtin-reel', name: 'Reel', builtin: true, look: {
        format: '9:16', bg: 0, bgKind: 'wallpaper', padding: 14, radius: 18, bgBlur: 0,
        shadow: 45, removeBg: false, zoomOn: true, zoomStrength: 2.0,
        cursorSmooth: true, cursorShow: true, cursorScale: 1.15,
        rippleOn: true, highlightOn: false, trailOn: true,
        captionsOn: true, captionSize: 1.2, captionPos: 'bottom',
        captionStyle: { font: 'jakarta', color: '#ffffff', bgColor: '#160b2e', bgOpacity: 0.88, bold: true, wordsPerLine: 5, maxWidth: 0.9 },
        cursorStyle: 'arrow', cursorAutoHide: true, clickSoundOn: false,
        captionPosition: { x: 0.5, y: 0.9 }, faceOn: true, camScale: 1, camCorner: 'br', camPosition: null } }),
      normalizePreset({ id: 'builtin-tutorial', name: 'Tutorial', builtin: true, look: {
        format: '16:9', bg: 1, bgKind: 'wallpaper', padding: 10, radius: 12, bgBlur: 0,
        shadow: 30, removeBg: false, zoomOn: true, zoomStrength: 1.6,
        cursorSmooth: true, cursorShow: true, cursorScale: 1,
        rippleOn: true, highlightOn: true, trailOn: true,
        captionsOn: true, captionSize: 1, captionPos: 'bottom',
        captionStyle: { font: 'manrope', color: '#ffffff', bgColor: '#0a0a0b', bgOpacity: 0.92, bold: true, wordsPerLine: 8, maxWidth: 0.84 },
        cursorStyle: 'ring', cursorAutoHide: true, clickSoundOn: false,
        captionPosition: { x: 0.5, y: 0.92 }, faceOn: true, camScale: 1, camCorner: 'br', camPosition: null } }),
      normalizePreset({ id: 'builtin-minimal', name: 'Minimal', builtin: true, look: {
        format: '16:9', bgKind: 'none', padding: 0, radius: 0, bgBlur: 0,
        shadow: 0, removeBg: true, zoomOn: true, zoomStrength: 1.45,
        cursorSmooth: true, cursorShow: true, cursorScale: 0.9,
        rippleOn: false, highlightOn: false, trailOn: false,
        captionsOn: false, captionSize: 1, captionPos: 'bottom',
        captionStyle: { font: 'jakarta', color: '#111114', bgColor: '#ffffff', bgOpacity: 0.9, bold: false, wordsPerLine: 7, maxWidth: 0.8 },
        cursorStyle: 'dot', cursorAutoHide: true, clickSoundOn: false,
        captionPosition: null, faceOn: false, camScale: 1, camCorner: 'br', camPosition: null } }),
    ];
  }
  // Stored shape: { presets: [user presets], defaultId, activeId }.
  // Builtins are never stored; they are always prepended at runtime.
  function normalizeStore(raw) {
    var r = (raw && typeof raw === 'object') ? raw : {};
    var presets = (Array.isArray(r.presets) ? r.presets : [])
      .filter(function (p) { return p && typeof p === 'object' && !Array.isArray(p); })
      .map(normalizePreset).filter(function (p) { return !p.builtin; }).slice(0, 40);
    var ids = builtins().map(function (p) { return p.id; })
      .concat(presets.map(function (p) { return p.id; }));
    return {
      presets: presets,
      defaultId: ids.indexOf(r.defaultId) !== -1 ? r.defaultId : null,
      activeId: ids.indexOf(r.activeId) !== -1 ? r.activeId : null,
    };
  }
  function parseStore(json) {
    try { return normalizeStore(JSON.parse(json || 'null')); }
    catch (_) { return normalizeStore(null); }
  }
  function all(store) { return builtins().concat((store && store.presets) || []); }
  function find(store, id) {
    return all(store).find(function (p) { return p.id === id; }) || null;
  }
  function makePreset(name, state) {
    return normalizePreset({
      id: 'preset-' + Date.now().toString(36) + '-' + (++seq),
      name: name, builtin: false, look: capture(state),
    });
  }
  function describe(p) {
    if (!p) return '';
    var l = p.look;
    return l.format + ' · ' + l.bgKind + ' · pad ' + Math.round(l.padding) + '% · zoom ' +
      l.zoomStrength.toFixed(1) + '× · captions ' + (l.captionsOn ? 'on' : 'off');
  }
  return {
    FIELDS: FIELDS, normalizeCustomImage: normalizeCustomImage,
    MAX_CUSTOM_IMAGE_CHARS: MAX_CUSTOM_IMAGE_CHARS, normalizeLook: normalizeLook, normalizeCaptionStyle: normalizeCaptionStyle, capture: capture,
    normalizePreset: normalizePreset, normalizePosition: normalizePosition, builtins: builtins,
    normalizeStore: normalizeStore, parseStore: parseStore,
    all: all, find: find, makePreset: makePreset, describe: describe,
  };
});
