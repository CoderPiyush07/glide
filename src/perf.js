// Glide performance helpers (v0.15.3): preview sizing + lightweight mode.
// Pure functions so the sizing/lag decisions are unit-testable. Export
// always renders at the exact chosen dimensions — preview size only
// affects the editor canvas, never the exported file.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlidePerf = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Lightweight preview: fewer pixels to composite every frame. Auto-on
  // for low-core / low-memory machines; manual override wins.
  function lightweightDecision(opts) {
    opts = opts || {};
    if (opts.override === 'on') return { lightweight: true, reason: 'manual on' };
    if (opts.override === 'off') return { lightweight: false, reason: 'manual off' };
    var cores = Number(opts.hardwareConcurrency) || 0;
    var mem = Number(opts.deviceMemory) || 0; // GB, Chromium caps at 8
    if (cores && cores <= 4) return { lightweight: true, reason: cores + ' CPU threads' };
    if (mem && mem <= 4) return { lightweight: true, reason: mem + ' GB device memory' };
    return { lightweight: false, reason: 'auto: capable machine' };
  }
  // Preview canvas size for a format: fit the on-screen stage (CSS px x
  // dpr, capped), never above the format's full size, even dimensions.
  // Normal cap 960 long edge (stage displays <=860 CSS px); lightweight
  // cap 720. A 1280x720 canvas composited at 60fps was the main lag
  // source on 16 GB / integrated-GPU machines.
  function previewSize(formatW, formatH, stageCssW, stageCssH, dpr, lightweight) {
    var cap = lightweight ? 720 : 960;
    var scale = Math.min(1, cap / Math.max(formatW, formatH));
    var dispW = (Number(stageCssW) || 0) * Math.min(Number(dpr) || 1, 1.5);
    var dispH = (Number(stageCssH) || 0) * Math.min(Number(dpr) || 1, 1.5);
    if (dispW > 80 && dispH > 80) {
      scale = Math.min(scale, Math.max(dispW / formatW, dispH / formatH));
      // Never go below lightweight floor just because the window is tiny
      // mid-resize; the stage CSS scales it down anyway.
      scale = Math.max(scale, (lightweight ? 480 : 640) / Math.max(formatW, formatH));
    }
    var w = Math.max(160, Math.round(formatW * scale / 2) * 2);
    var h = Math.max(160, Math.round(formatH * scale / 2) * 2);
    return { width: w, height: h, scale: scale, pixels: w * h };
  }
  // Should the preview redraw this rAF? Playing/exporting/dragging: yes
  // (capped in lightweight). Paused: only when something changed (dirty)
  // or a slow heartbeat so async loads still appear.
  function shouldRender(opts) {
    if (opts.hidden && !opts.exporting) return false;
    if (opts.exporting || opts.dragging) return true;
    if (opts.playing) {
      var minGap = opts.lightweight ? 1000 / 30 : 0;
      return (opts.now - opts.lastRenderAt) >= minGap;
    }
    if (opts.dirty) return true;
    return (opts.now - opts.lastRenderAt) >= 500;
  }
  // Cap a blob cache (undo restore) by count + total bytes, evicting
  // oldest non-live entries first. Returns keys to evict.
  function cacheEvictions(entries, liveKeys, maxCount, maxBytes) {
    var live = {};
    (liveKeys || []).forEach(function (k) { live[k] = true; });
    var total = entries.reduce(function (a, e) { return a + (e.size || 0); }, 0);
    var evict = [];
    for (var i = 0; i < entries.length; i++) {
      if (entries.length - evict.length <= maxCount && total <= maxBytes) break;
      if (live[entries[i].key]) continue;
      evict.push(entries[i].key);
      total -= entries[i].size || 0;
    }
    return evict;
  }
  return { lightweightDecision: lightweightDecision, previewSize: previewSize,
    shouldRender: shouldRender, cacheEvictions: cacheEvictions };
});
