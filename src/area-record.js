// Glide Area + Facecam geometry (pure, shared renderer + node tests).
// Coordinates: selector works in DIP (CSS px) inside one display; capture
// frames are physical pixels. Conversion uses that display's scaleFactor
// and the actual capture size, so mixed-DPI multi-monitor setups map right.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideArea = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN_W = 64, MIN_H = 64;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const even = (v) => Math.max(2, Math.floor(v / 2) * 2); // floor: never exceed crop

  // Normalize a drag (any direction) into a rect clamped to the display.
  function normalizeRect(x0, y0, x1, y1, boundsW, boundsH) {
    let x = Math.min(x0, x1), y = Math.min(y0, y1);
    let w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    x = clamp(x, 0, Math.max(0, boundsW - MIN_W));
    y = clamp(y, 0, Math.max(0, boundsH - MIN_H));
    w = clamp(w, MIN_W, boundsW - x);
    h = clamp(h, MIN_H, boundsH - y);
    return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
  }
  function moveRect(r, dx, dy, boundsW, boundsH) {
    return { x: Math.round(clamp(r.x + dx, 0, boundsW - r.width)),
      y: Math.round(clamp(r.y + dy, 0, boundsH - r.height)),
      width: r.width, height: r.height };
  }
  // handle: 'nw','n','ne','e','se','s','sw','w'
  function resizeRect(r, handle, dx, dy, boundsW, boundsH) {
    let { x, y, width: w, height: h } = r;
    if (handle.includes('e')) w += dx;
    if (handle.includes('s')) h += dy;
    if (handle.includes('w')) { x += dx; w -= dx; }
    if (handle.includes('n')) { y += dy; h -= dy; }
    if (w < MIN_W) { if (handle.includes('w')) x -= (MIN_W - w); w = MIN_W; }
    if (h < MIN_H) { if (handle.includes('n')) y -= (MIN_H - h); h = MIN_H; }
    x = clamp(x, 0, boundsW - MIN_W); y = clamp(y, 0, boundsH - MIN_H);
    w = clamp(w, MIN_W, boundsW - x); h = clamp(h, MIN_H, boundsH - y);
    return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
  }
  // DIP rect on a display -> capture-pixel crop. captureW/H are the real
  // frame size; ratio vs DIP bounds absorbs scaling + any capture resize.
  function toCaptureCrop(rect, display, captureW, captureH) {
    const sx = captureW / display.bounds.width;
    const sy = captureH / display.bounds.height;
    let x = Math.round(rect.x * sx), y = Math.round(rect.y * sy);
    let w = even(rect.width * sx), h = even(rect.height * sy);
    x = clamp(x, 0, Math.max(0, captureW - 2));
    y = clamp(y, 0, Math.max(0, captureH - 2));
    if (x + w > captureW) w = even(captureW - x);
    if (y + h > captureH) h = even(captureH - y);
    return { x, y, width: Math.max(2, w), height: Math.max(2, h),
      scaleX: sx, scaleY: sy };
  }
  const PRESETS = {
    '9:16': { width: 1080, height: 1920, axis: 'y' },
    '16:9': { width: 1920, height: 1080, axis: 'x' },
    '1:1': { width: 1080, height: 1080, axis: 'y' },
  };
  const clampRatio = (r) => clamp(Number.isFinite(r) ? r : 0.5, 0.2, 0.8);
  // Output canvas size. Camera on: orientation preset. Off: exact crop.
  function outputSize(crop, cameraOn, preset) {
    if (cameraOn) { const p = PRESETS[preset] || PRESETS['9:16'];
      return { width: p.width, height: p.height }; }
    return { width: even(crop.width), height: even(crop.height) };
  }
  // Facecam + screen layout for a preset; ratio = facecam share (0.2-0.8)
  // along the split axis. Portrait/square: face top. Landscape: face left.
  function layout(crop, preset, ratio) {
    const p = PRESETS[preset] || PRESETS['9:16'];
    const r = clampRatio(ratio), W = p.width, H = p.height;
    let faceBox, screenBox;
    if (p.axis === 'x') {
      const split = Math.round(W * r);
      faceBox = { x: 0, y: 0, width: split, height: H };
      screenBox = { x: split, y: 0, width: W - split, height: H };
    } else {
      const split = Math.round(H * r);
      faceBox = { x: 0, y: 0, width: W, height: split };
      screenBox = { x: 0, y: split, width: W, height: H - split };
    }
    return { canvas: { width: W, height: H }, axis: p.axis, ratio: r,
      faceBox, screenBox,
      screenDest: containFit(crop.width, crop.height, screenBox) };
  }
  // Contain-fit src into box (never stretch, never cut). Returns dest rect.
  function containFit(srcW, srcH, box) {
    const s = Math.min(box.width / srcW, box.height / srcH);
    const w = srcW * s, h = srcH * s;
    return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2,
      width: w, height: h };
  }
  // Cover-fit src into box (facecam only: fills its half, crops edges).
  function coverCrop(srcW, srcH, box) {
    const s = Math.max(box.width / srcW, box.height / srcH);
    const w = box.width / s, h = box.height / s;
    return { x: (srcW - w) / 2, y: (srcH - h) / 2, width: w, height: h };
  }
  function verticalLayout(crop, ratio) { return layout(crop, '9:16', ratio); }
  // Zoom-ins (this mode only): source sub-rect of the crop around a focus
  // point (0..1 in crop space) at scale>=1, clamped inside the crop.
  function zoomSourceRect(crop, focus, scale) {
    const s = clamp(scale || 1, 1, 2.5);
    const w = crop.width / s, h = crop.height / s;
    const cx = clamp((focus ? focus.x : 0.5) * crop.width, w / 2, crop.width - w / 2);
    const cy = clamp((focus ? focus.y : 0.5) * crop.height, h / 2, crop.height - h / 2);
    return { x: crop.x + cx - w / 2, y: crop.y + cy - h / 2, width: w, height: h };
  }
  // Fraction-of-frame rect (window crop: coords relative to the window
  // frame itself, so window position/scaling never enter the math).
  function clampFrac(f) {
    const w = clamp(f.width, 0.02, 1), h = clamp(f.height, 0.02, 1);
    return { x: clamp(f.x, 0, 1 - w), y: clamp(f.y, 0, 1 - h), width: w, height: h };
  }
  function fracCrop(frac, captureW, captureH) {
    const f = clampFrac(frac);
    let x = Math.round(f.x * captureW), y = Math.round(f.y * captureH);
    let w = even(f.width * captureW), h = even(f.height * captureH);
    x = clamp(x, 0, Math.max(0, captureW - 2));
    y = clamp(y, 0, Math.max(0, captureH - 2));
    if (x + w > captureW) w = even(captureW - x);
    if (y + h > captureH) h = even(captureH - y);
    return { x, y, width: Math.max(2, w), height: Math.max(2, h) };
  }
  function rectToFrac(rect, boundsW, boundsH) {
    return clampFrac({ x: rect.x / boundsW, y: rect.y / boundsH,
      width: rect.width / boundsW, height: rect.height / boundsH });
  }
  function sourceKind(id) {
    return String(id || '').startsWith('screen') ? 'screen' : 'window';
  }
  // Cursor (global DIP) -> focus 0..1 inside selected rect, or null outside.
  function cursorFocus(point, display, rect) {
    const lx = point.x - display.bounds.x, ly = point.y - display.bounds.y;
    if (lx < rect.x || ly < rect.y || lx > rect.x + rect.width ||
        ly > rect.y + rect.height) return null;
    return { x: (lx - rect.x) / rect.width, y: (ly - rect.y) / rect.height };
  }
  return { MIN_W, MIN_H, normalizeRect, moveRect, resizeRect, toCaptureCrop,
    outputSize, containFit, coverCrop, verticalLayout, layout, PRESETS, clampRatio, zoomSourceRect,
    cursorFocus, even, clampFrac, fracCrop, rectToFrac, sourceKind };
});
