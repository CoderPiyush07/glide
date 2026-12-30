'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/motion.js');
const { fixDuration } = require('../src/fix-duration.js');
const { encodeGif } = require('../src/gif.js');

// Minimal MediaRecorder-style WebM: EBML + Segment(unknown size) +
// Info(TimestampScale=1e6, MuxingApp) + Tracks stub. No Duration element.
function fakeWebm() {
  const bytes = [
    0x1a, 0x45, 0xdf, 0xa3, 0x9f, // EBML, size 31
    0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81, 0x04,
    0x42, 0xf3, 0x81, 0x08, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d, // "webm"
    0x42, 0x87, 0x81, 0x02, 0x42, 0x85, 0x81, 0x02,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, // Segment unknown size
    0x15, 0x49, 0xa9, 0x66, 0x99, // Info, size 25
    0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40, // TimestampScale 1000000
    0x4d, 0x80, 0x86, 0x43, 0x68, 0x72, 0x6f, 0x6d, 0x65, // MuxingApp "Chrome"
    0x57, 0x41, 0x86, 0x43, 0x68, 0x72, 0x6f, 0x6d, 0x65, // WritingApp
    0x16, 0x54, 0xae, 0x6b, 0x80, // Tracks, size 0 (stub)
  ];
  return new Uint8Array(bytes);
}

test('webm duration: inserts Duration element with exact value', () => {
  const r = fixDuration(fakeWebm(), 12345, 'video/webm;codecs=vp9,opus');
  assert.strictEqual(r.fixed, true);
  assert.strictEqual(r.kind, 'webm-insert');
  assert.strictEqual(r.buffer.length, fakeWebm().length + 11);
  // Duration element 44 89 88 <float64 12345> must be present (scale 1e6 => ms units)
  const idx = r.buffer.findIndex((v, i) => v === 0x44 && r.buffer[i + 1] === 0x89 && r.buffer[i + 2] === 0x88);
  assert.ok(idx > 0, 'duration element present');
  const val = new DataView(r.buffer.buffer, r.buffer.byteOffset + idx + 3, 8).getFloat64(0, false);
  assert.strictEqual(val, 12345);
  // Info size grew 25 -> 36 (0x99 -> 0xa4)
  const infoIdx = r.buffer.findIndex((v, i) => v === 0x15 && r.buffer[i + 1] === 0x49);
  assert.strictEqual(r.buffer[infoIdx + 4], 0xa4);
});

test('webm duration: replacing existing duration keeps size', () => {
  const once = fixDuration(fakeWebm(), 4000, 'video/webm');
  const twice = fixDuration(once.buffer, 9000, 'video/webm');
  assert.strictEqual(twice.kind, 'webm-replace');
  assert.strictEqual(twice.buffer.length, once.buffer.length);
});

// Minimal fragmented-MP4 moov with zeroed mvhd/tkhd/mdhd durations.
function box(type, payload) {
  const out = new Uint8Array(8 + payload.length);
  new DataView(out.buffer).setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(payload, 8);
  return out;
}
function headerBox(type, timescale, extra) {
  const p = new Uint8Array(4 + 8 + 4 + 4 + (extra || 0)); // ver/flags, ctime, mtime, timescale, duration
  new DataView(p.buffer).setUint32(12, timescale);
  return box(type, p);
}
function fakeMp4() {
  const mvhd = headerBox('mvhd', 1000);
  const tkhdPayload = new Uint8Array(4 + 8 + 4 + 4 + 4); // ver, times, trackID, reserved, duration
  const tkhd = box('tkhd', tkhdPayload);
  const mdhd = headerBox('mdhd', 15360);
  const mdia = box('mdia', mdhd);
  const trak = box('trak', new Uint8Array([...tkhd, ...mdia]));
  const moov = box('moov', new Uint8Array([...mvhd, ...trak]));
  const ftyp = box('ftyp', new Uint8Array([0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]));
  return new Uint8Array([...ftyp, ...moov]);
}
function readDur(b, type, skip) {
  for (let i = 0; i < b.length - 4; i++) {
    if (String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]) === type) {
      return new DataView(b.buffer, b.byteOffset + i + 4 + skip, 4).getUint32(0);
    }
  }
  return null;
}

test('mp4 duration: mvhd/tkhd/mdhd patched from timescales', () => {
  const r = fixDuration(fakeMp4(), 3000, 'video/mp4;codecs=avc1');
  assert.strictEqual(r.fixed, true);
  assert.strictEqual(r.patched, 3);
  assert.strictEqual(readDur(r.buffer, 'mvhd', 16), 3000);       // 3s * 1000
  assert.strictEqual(readDur(r.buffer, 'tkhd', 20), 3000);       // movie timescale
  assert.strictEqual(readDur(r.buffer, 'mdhd', 16), 46080);      // 3s * 15360
});

test('duration fix: garbage input is left untouched', () => {
  const junk = new Uint8Array([1, 2, 3, 4, 5]);
  const r = fixDuration(junk, 1000, 'video/mp4');
  assert.strictEqual(r.fixed, false);
  assert.deepStrictEqual([...r.buffer], [1, 2, 3, 4, 5]);
});

test('trim clamp: handles stay in range with minimum span', () => {
  assert.deepStrictEqual(M.clampTrim(0, 14000, 14000), { start: 0, end: 14000 });
  assert.deepStrictEqual(M.clampTrim(-500, 99999, 14000), { start: 0, end: 14000 });
  const a = M.clampTrim(13800, 14000, 14000, 'start');
  assert.strictEqual(a.end - a.start, M.MIN_TRIM_MS);
  const b = M.clampTrim(0, 200, 14000, 'end');
  assert.strictEqual(b.end - b.start, M.MIN_TRIM_MS);
  assert.deepStrictEqual(M.clampTrim(100, 200, 300), { start: 0, end: 300 });
});

test('export duration: trim span divided by speed', () => {
  assert.strictEqual(M.exportDurationMs(2000, 12000, 1), 10000);
  assert.strictEqual(M.exportDurationMs(2000, 12000, 2), 5000);
  assert.strictEqual(M.exportDurationMs(0, 10000, 0.5), 20000);
  assert.strictEqual(M.exportDurationMs(5000, 5000, 1), 0);
});

test('waveform peaks: bucketed max amplitude 0..1', () => {
  const samples = new Float32Array(1000);
  samples[10] = 0.5; samples[510] = -1; samples[999] = 0.25;
  const peaks = M.waveformPeaks(samples, 10);
  assert.strictEqual(peaks.length, 10);
  assert.strictEqual(peaks[0], 0.5);
  assert.strictEqual(peaks[5], 1);
  assert.strictEqual(peaks[9], 0.25);
  assert.deepStrictEqual(M.waveformPeaks([], 4), [0, 0, 0, 0]);
});

test('zoom list logic: per-zoom override wins, deleted clicks make no segment', () => {
  const clicks = [
    { t: 3000, x: 0.3, y: 0.4 },
    { t: 11000, x: 0.7, y: 0.6 },
  ];
  const segs = M.buildZoomSegments(clicks, 16000, { zoom: 1.8 });
  assert.strictEqual(segs.length, 2);
  const overridden = clicks.map((c, i) => i === 0 ? { ...c, zoomOverride: 2.6 } : c);
  const segs2 = M.buildZoomSegments(overridden, 16000, { zoom: 1.8 });
  assert.ok(Math.abs(segs2[0].zoom - 2.6) < 0.01, `override zoom ${segs2[0].zoom}`);
  assert.ok(segs2[1].zoom < 2.1, 'other zoom stays adaptive');
  // Deleting a zoom = excluding its clicks from the effective list.
  const remaining = M.buildZoomSegments(clicks.slice(1), 16000, { zoom: 1.8 });
  assert.strictEqual(remaining.length, 1);
  assert.strictEqual(remaining[0].clicks[0].t, 11000);
  // Manual zoom is just an extra click point at the playhead.
  const manual = M.buildZoomSegments(
    [...clicks, { t: 7000, x: 0.5, y: 0.5, manual: true, zoomOverride: 2.0 }], 16000, { zoom: 1.8 });
  assert.ok(manual.some((s) => s.clicks.some((c) => c.manual)));
});

test('gif encoder: valid header, frames, trailer', () => {
  const W = 32, H = 18, frames = [];
  for (let f = 0; f < 3; f++) {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      d[i * 4] = (i + f * 40) % 256; d[i * 4 + 1] = 128; d[i * 4 + 2] = 200; d[i * 4 + 3] = 255;
    }
    frames.push({ width: W, height: H, data: d });
  }
  const gif = encodeGif(frames, 8);
  assert.strictEqual(String.fromCharCode(...gif.subarray(0, 6)), 'GIF89a');
  assert.strictEqual(gif[gif.length - 1], 0x3b);
  let imageDescriptors = 0;
  for (let i = 0; i < gif.length; i++) if (gif[i] === 0x2c) imageDescriptors++;
  assert.ok(imageDescriptors >= 3);
});
