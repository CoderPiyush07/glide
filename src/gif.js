// Minimal GIF89a encoder, no dependencies: median-cut palette (256 colors)
// per frame + LZW. Good enough for short creator GIFs at ~12fps, 640px wide.
// UMD: renderer (window.GlideGif) + node tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideGif = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // frames: [{width, height, data: Uint8ClampedArray RGBA}], delayCs per frame.
  function encodeGif(frames, delayCs) {
    if (!frames.length) throw new Error('no frames');
    const { width, height } = frames[0];
    const out = [];
    const push = (...bs) => { for (const b of bs) out.push(b & 0xff); };
    const pushStr = (s) => { for (let i = 0; i < s.length; i++) push(s.charCodeAt(i)); };
    const push16 = (v) => push(v & 0xff, (v >> 8) & 0xff);

    pushStr('GIF89a');
    push16(width); push16(height);
    push(0x70, 0, 0); // no global color table, 8-bit color res
    // NETSCAPE2.0 loop forever
    push(0x21, 0xff, 11); pushStr('NETSCAPE2.0'); push(3, 1, 0, 0, 0);

    for (const frame of frames) {
      const { palette, indices } = quantize(frame.data, width * height);
      // Graphic Control Extension: delay, no transparency/disposal
      push(0x21, 0xf9, 4, 0); push16(delayCs || 8); push(0, 0);
      // Image descriptor + local color table (256 entries)
      push(0x2c); push16(0); push16(0); push16(width); push16(height); push(0x87);
      for (let i = 0; i < 256; i++) {
        const c = palette[i] || [0, 0, 0];
        push(c[0], c[1], c[2]);
      }
      const compressed = lzwEncode(indices, 8);
      push(8); // LZW minimum code size
      for (let i = 0; i < compressed.length; i += 255) {
        const chunk = compressed.subarray(i, i + 255);
        push(chunk.length);
        for (const b of chunk) push(b);
      }
      push(0); // block terminator
    }
    push(0x3b); // trailer
    return new Uint8Array(out);
  }

  // Median-cut quantization to <=256 colors. Samples pixels for speed.
  function quantize(rgba, pixelCount) {
    const step = Math.max(1, Math.floor(pixelCount / 65536));
    const samples = [];
    for (let i = 0; i < pixelCount; i += step) {
      const o = i * 4;
      samples.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    let boxes = [samples];
    while (boxes.length < 256) {
      // Split the box with the largest channel range.
      let best = -1, bestRange = 0, bestCh = 0;
      boxes.forEach((box, bi) => {
        if (box.length < 2) return;
        for (let ch = 0; ch < 3; ch++) {
          let lo = 255, hi = 0;
          for (const p of box) { if (p[ch] < lo) lo = p[ch]; if (p[ch] > hi) hi = p[ch]; }
          if (hi - lo > bestRange) { bestRange = hi - lo; best = bi; bestCh = ch; }
        }
      });
      if (best < 0 || bestRange === 0) break;
      const box = boxes.splice(best, 1)[0].sort((a, b) => a[bestCh] - b[bestCh]);
      const mid = box.length >> 1;
      boxes.push(box.slice(0, mid), box.slice(mid));
    }
    const palette = boxes.map((box) => {
      const avg = [0, 0, 0];
      for (const p of box) { avg[0] += p[0]; avg[1] += p[1]; avg[2] += p[2]; }
      return avg.map((v) => Math.round(v / Math.max(1, box.length)));
    });
    // Nearest-color mapping with a 15-bit cache (5 bits/channel).
    const cache = new Int16Array(32768).fill(-1);
    const indices = new Uint8Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      const o = i * 4;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let idx = cache[key];
      if (idx < 0) {
        let bestD = Infinity;
        for (let pi = 0; pi < palette.length; pi++) {
          const p = palette[pi];
          const d = (r - p[0]) * (r - p[0]) + (g - p[1]) * (g - p[1]) + (b - p[2]) * (b - p[2]);
          if (d < bestD) { bestD = d; idx = pi; }
        }
        cache[key] = idx;
      }
      indices[i] = idx;
    }
    return { palette, indices };
  }

  // GIF LZW compression. Returns packed bytes.
  function lzwEncode(indices, minCodeSize) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    const out = [];
    let bitBuf = 0, bitLen = 0;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let dict = new Map();
    const emit = (code) => {
      bitBuf |= code << bitLen;
      bitLen += codeSize;
      while (bitLen >= 8) { out.push(bitBuf & 0xff); bitBuf >>= 8; bitLen -= 8; }
    };
    const reset = () => { dict = new Map(); nextCode = eoiCode + 1; codeSize = minCodeSize + 1; };
    emit(clearCode);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = prefix * 256 + k;
      const existing = dict.get(key);
      if (existing !== undefined) { prefix = existing; continue; }
      emit(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        reset();
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoiCode);
    if (bitLen > 0) out.push(bitBuf & 0xff);
    return new Uint8Array(out);
  }

  return { encodeGif };
});
