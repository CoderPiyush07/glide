// Glide export options: output dimensions, bitrate and ETA for video/GIF
// export. Pure, no deps. Shared by renderer (window.GlideExportOptions)
// and node tests.
//
// Formats are aspect canvases ('16:9' | '9:16' | '1:1'). Qualities:
//   '720' / '1080' — fixed canvas, the number is the short edge
//                    (16:9 1280x720 / 1920x1080, 9:16 720x1280 / 1080x1920,
//                     1:1 720x720 / 1080x1080)
//   'source'       — format canvas scaled so its long edge matches the
//                    source long edge, capped at 2560, even dimensions.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideExportOptions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EXPORT_QUALITIES = Object.freeze(['720', '1080', 'source']);
  const EXPORT_FPS = Object.freeze([24, 30, 60]);
  const GIF_FPS = Object.freeze([12, 15, 20]);
  const GIF_WIDTHS = Object.freeze([480, 640, 800]);

  const SOURCE_LONG_EDGE_CAP = 2560;
  const ASPECTS = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1 }; // width / height
  const FIXED = {
    '16:9': { '720': [1280, 720], '1080': [1920, 1080] },
    '9:16': { '720': [720, 1280], '1080': [1080, 1920] },
    '1:1': { '720': [720, 720], '1080': [1080, 1080] },
  };

  function checkFormat(format) {
    if (!Object.prototype.hasOwnProperty.call(ASPECTS, format)) {
      throw new RangeError("format must be '16:9', '9:16' or '1:1', got " + JSON.stringify(format));
    }
    return format;
  }

  function normalizeQuality(quality) {
    // Accept 720 / '720p' spellings alongside the canonical strings.
    const q = String(quality).trim().toLowerCase().replace(/p$/, '');
    if (EXPORT_QUALITIES.indexOf(q) === -1) {
      throw new RangeError("quality must be '720', '1080' or 'source', got " + JSON.stringify(quality));
    }
    return q;
  }

  function positive(value, name) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) throw new TypeError(name + ' must be a positive finite number');
    return n;
  }

  // Nearest even integer, at least 2 (video encoders want even dimensions).
  function evenDim(value) {
    return Math.max(2, Math.round(value / 2) * 2);
  }

  // -> {width, height}. srcW/srcH only consulted for quality 'source'.
  function exportDimensions(format, quality, srcW, srcH) {
    checkFormat(format);
    const q = normalizeQuality(quality);
    if (q !== 'source') {
      const d = FIXED[format][q];
      return { width: d[0], height: d[1] };
    }
    const longEdge = Math.min(
      Math.max(positive(srcW, 'srcW'), positive(srcH, 'srcH')),
      SOURCE_LONG_EDGE_CAP
    );
    const aspect = ASPECTS[format];
    if (aspect >= 1) return { width: evenDim(longEdge), height: evenDim(longEdge / aspect) };
    return { width: evenDim(longEdge * aspect), height: evenDim(longEdge) };
  }

  // Video bitrate in Mbps (integer), ~0.14 bits/pixel/frame, clamped 4..32.
  // e.g. 1920x1080@30 -> 9, 1280x720@30 -> 4 (floor), 3840x2160@60 -> 32 (cap).
  function bitrateFor(w, h, fps) {
    const width = positive(w, 'w');
    const height = positive(h, 'h');
    const rate = fps === undefined || fps === null ? 30 : positive(fps, 'fps');
    const mbps = (width * height * rate * 0.14) / 1e6;
    return Math.min(32, Math.max(4, Math.round(mbps)));
  }

  // GIF canvas for a target width (one of GIF_WIDTHS, or any positive width):
  // height follows the format aspect. Both dimensions even, at least 2.
  function gifDimensions(format, width) {
    checkFormat(format);
    const w = evenDim(positive(width, 'width'));
    return { width: w, height: evenDim(w / ASPECTS[format]) };
  }

  // Estimated remaining export time in ms from real elapsed time and the
  // fraction done (0..1), assuming a steady rate. Null when there is not
  // enough signal yet (fraction <= 0 / invalid); 0 once fraction >= 1.
  function etaMs(elapsedRealMs, fractionDone) {
    const elapsed = Number(elapsedRealMs);
    const fraction = Number(fractionDone);
    if (!Number.isFinite(elapsed) || elapsed < 0) return null;
    if (!Number.isFinite(fraction) || fraction <= 0) return null;
    if (fraction >= 1) return 0;
    return Math.round((elapsed * (1 - fraction)) / fraction);
  }

  // Estimated export size. Video: bitrateFor() Mbps + 192 kbps audio over
  // the output duration. GIF: rough 0.12 bytes/pixel/frame (median-cut
  // palette GIFs of screen content land near this; label it approximate).
  function estimateExport(opts) {
    const o = opts || {};
    const durationMs = Math.max(0, Number(o.durationMs) || 0);
    if (o.kind === 'gif') {
      const gd = gifDimensions(o.format || '16:9', o.gifWidth || 640);
      const fps = positive(o.gifFps || 12, 'gifFps');
      const frames = Math.max(1, Math.round((durationMs / 1000) * fps));
      return { kind: 'gif', width: gd.width, height: gd.height, fps,
        durationMs, frames, estBytes: Math.round(frames * gd.width * gd.height * 0.12) };
    }
    const dims = exportDimensions(o.format || '16:9', o.quality || '1080', o.srcW || 1920, o.srcH || 1080);
    const fps = positive(o.fps || 30, 'fps');
    const mbps = bitrateFor(dims.width, dims.height, fps);
    const estBytes = Math.round(((mbps * 1e6) + 192000) * (durationMs / 1000) / 8);
    return { kind: 'video', width: dims.width, height: dims.height, fps,
      durationMs, mbps, estBytes };
  }
  // Export filename with local date/time, e.g.
  // glide-16x9-2026-12-31-0359.mp4 — exports sort by name and never
  // silently pile up as glide-16x9-2, -3, ... (issue #3).
  function exportFileName(format, ext, date) {
    checkFormat(format);
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    if (['mp4', 'webm', 'gif'].indexOf(e) === -1) {
      throw new RangeError("ext must be 'mp4', 'webm' or 'gif', got " + JSON.stringify(ext));
    }
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      '-' + pad(d.getHours()) + pad(d.getMinutes());
    return 'glide-' + format.replace(':', 'x') + '-' + stamp + '.' + e;
  }

  function formatBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
    if (b < 1024 * 1024 * 1024) return (b / 1048576).toFixed(1) + ' MB';
    return (b / 1073741824).toFixed(2) + ' GB';
  }

  return {
    EXPORT_QUALITIES,
    EXPORT_FPS,
    GIF_FPS,
    GIF_WIDTHS,
    exportDimensions,
    bitrateFor,
    gifDimensions,
    etaMs,
    estimateExport,
    exportFileName,
    formatBytes,
  };
});
