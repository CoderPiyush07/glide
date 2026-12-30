// Export duration fixer: Chromium MediaRecorder writes files with no usable
// duration metadata — WebM without a Duration element (and no Cues), and
// fragmented MP4 with mvhd/tkhd/mdhd duration 0. Players then show no total
// time and scrubbing breaks (confirmed in Windows Media Player).
// We know the exact rendered duration, so we patch it into the container:
//  - WebM/Matroska: insert/replace Info > Duration (float, in TimestampScale
//    units), fixing the Info size vint (and Segment size if it was known).
//  - MP4: set mvhd, every tkhd and mdhd duration from their timescales.
// Pure byte surgery, no re-encode. UMD: renderer + node tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideFixDuration = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function fixDuration(buffer, durationMs, mime) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (!bytes.length || !(durationMs > 0)) return { buffer: bytes, fixed: false, reason: 'empty' };
    const isWebm = (mime && mime.includes('webm')) ||
      (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3);
    try {
      if (isWebm) return fixWebm(bytes, durationMs);
      return fixMp4(bytes, durationMs);
    } catch (e) {
      return { buffer: bytes, fixed: false, reason: String(e && e.message || e) };
    }
  }

  // ---------- WebM / EBML ----------
  // Read an EBML variable-length int at pos. Returns {value, length, unknown}
  // where value excludes the marker bit (for sizes) — ids keep marker bits,
  // handled by readId.
  function readVint(b, pos) {
    if (pos >= b.length) throw new Error('eof in vint');
    const first = b[pos];
    let len = 1, mask = 0x80;
    while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
    if (len > 8 || pos + len > b.length) throw new Error('bad vint');
    let value = first & (mask - 1);
    let unknown = value === mask - 1;
    for (let i = 1; i < len; i++) {
      value = value * 256 + b[pos + i];
      if (b[pos + i] !== 0xff) unknown = false;
    }
    return { value, length: len, unknown };
  }
  function readId(b, pos) {
    const v = readVint(b, pos);
    let id = 0;
    for (let i = 0; i < v.length; i++) id = id * 256 + b[pos + i];
    return { id, length: v.length };
  }
  // Encode a size vint using exactly `len` bytes.
  function writeVint(value, len) {
    const out = new Uint8Array(len);
    let v = value;
    for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
    out[0] |= 0x80 >> (len - 1);
    return out;
  }
  function vintLenFor(value) {
    for (let len = 1; len <= 8; len++) {
      if (value < Math.pow(2, 7 * len) - 1) return len;
    }
    throw new Error('size too large');
  }

  const ID = { Segment: 0x18538067, Info: 0x1549a966, TimestampScale: 0x2ad7b1, Duration: 0x4489 };

  function fixWebm(b, durationMs) {
    // Walk top-level: EBML header, then Segment.
    let pos = 0;
    let seg = null;
    while (pos < b.length) {
      const { id, length: idLen } = readId(b, pos);
      const size = readVint(b, pos + idLen);
      const dataStart = pos + idLen + size.length;
      if (id === ID.Segment) {
        seg = { headerStart: pos, sizePos: pos + idLen, sizeLen: size.length, sizeUnknown: size.unknown, sizeValue: size.value, dataStart };
        break;
      }
      if (size.unknown) throw new Error('unknown-size element before Segment');
      pos = dataStart + size.value;
    }
    if (!seg) throw new Error('no Segment');

    // Walk Segment children until Info (Info comes before Tracks/Cluster in
    // MediaRecorder output; stop at first Cluster-sized element we can't skip).
    pos = seg.dataStart;
    let info = null;
    while (pos < b.length) {
      const { id, length: idLen } = readId(b, pos);
      const size = readVint(b, pos + idLen);
      const dataStart = pos + idLen + size.length;
      if (id === ID.Info) {
        info = { headerStart: pos, sizePos: pos + idLen, sizeLen: size.length, sizeValue: size.value, dataStart, dataEnd: dataStart + size.value };
        break;
      }
      if (size.unknown) throw new Error('Info not found before unknown-size element');
      pos = dataStart + size.value;
    }
    if (!info) throw new Error('no Info element');

    // Inside Info: TimestampScale (default 1_000_000 ns) + existing Duration.
    let scale = 1000000;
    let durEl = null;
    pos = info.dataStart;
    while (pos < info.dataEnd) {
      const { id, length: idLen } = readId(b, pos);
      const size = readVint(b, pos + idLen);
      const dataStart = pos + idLen + size.length;
      if (id === ID.TimestampScale) {
        let v = 0;
        for (let i = 0; i < size.value; i++) v = v * 256 + b[dataStart + i];
        if (v > 0) scale = v;
      } else if (id === ID.Duration) {
        durEl = { start: pos, dataStart, sizeValue: size.value, end: dataStart + size.value };
      }
      pos = dataStart + size.value;
    }

    const durationUnits = (durationMs * 1e6) / scale; // ms -> ns -> scale units
    const durBytes = new Uint8Array(11); // 4489 88 <float64>
    durBytes[0] = 0x44; durBytes[1] = 0x89; durBytes[2] = 0x88;
    new DataView(durBytes.buffer).setFloat64(3, durationUnits, false);

    if (durEl && durEl.sizeValue === 8) {
      const out = Uint8Array.from(b);
      out.set(durBytes.subarray(3), durEl.dataStart);
      return { buffer: out, fixed: true, kind: 'webm-replace' };
    }
    // Insert (or replace a non-float64 Duration) at end of Info.
    const removeStart = durEl ? durEl.start : info.dataEnd;
    const removeEnd = durEl ? durEl.end : info.dataEnd;
    const delta = durBytes.length - (removeEnd - removeStart);
    const newInfoSize = info.sizeValue + delta;
    const newInfoSizeLen = Math.max(info.sizeLen, vintLenFor(newInfoSize));
    const headerDelta = newInfoSizeLen - info.sizeLen;
    const totalDelta = delta + headerDelta;

    const out = new Uint8Array(b.length + totalDelta);
    out.set(b.subarray(0, info.sizePos), 0);
    out.set(writeVint(newInfoSize, newInfoSizeLen), info.sizePos);
    const afterSize = info.sizePos + newInfoSizeLen;
    out.set(b.subarray(info.dataStart, removeStart), afterSize);
    const durPos = afterSize + (removeStart - info.dataStart);
    out.set(durBytes, durPos);
    out.set(b.subarray(removeEnd), durPos + durBytes.length);

    if (!seg.sizeUnknown) {
      // Segment size was known: grow it too (same vint length if it fits).
      const newSegSize = seg.sizeValue + totalDelta;
      if (vintLenFor(newSegSize) <= seg.sizeLen) {
        out.set(writeVint(newSegSize, seg.sizeLen), seg.sizePos);
      } else {
        // Rare: would need a wider vint and another shift. Mark unknown-size
        // instead, which every Matroska reader accepts for Segment.
        const unk = new Uint8Array(seg.sizeLen).fill(0xff);
        out.set(unk, seg.sizePos);
      }
    }
    return { buffer: out, fixed: true, kind: 'webm-insert' };
  }

  // ---------- MP4 ----------
  function readU32(b, pos) {
    return ((b[pos] << 24) | (b[pos + 1] << 16) | (b[pos + 2] << 8) | b[pos + 3]) >>> 0;
  }
  function writeU32(b, pos, v) {
    b[pos] = (v >>> 24) & 0xff; b[pos + 1] = (v >>> 16) & 0xff;
    b[pos + 2] = (v >>> 8) & 0xff; b[pos + 3] = v & 0xff;
  }
  function writeU64(b, pos, v) {
    writeU32(b, pos, Math.floor(v / 4294967296));
    writeU32(b, pos + 4, v % 4294967296);
  }
  function boxType(b, pos) {
    return String.fromCharCode(b[pos + 4], b[pos + 5], b[pos + 6], b[pos + 7]);
  }
  // Iterate child boxes in [start,end). cb(type, boxStart, dataStart, boxEnd)
  function eachBox(b, start, end, cb) {
    let pos = start;
    while (pos + 8 <= end) {
      let size = readU32(b, pos);
      const type = boxType(b, pos);
      let header = 8;
      if (size === 1) { // 64-bit largesize
        size = readU32(b, pos + 8) * 4294967296 + readU32(b, pos + 12);
        header = 16;
      } else if (size === 0) size = end - pos; // extends to EOF (mdat)
      if (size < header || pos + size > end + 8) break;
      cb(type, pos, pos + header, Math.min(end, pos + size));
      pos += size;
    }
  }

  function fixMp4(b, durationMs) {
    const out = Uint8Array.from(b);
    let patched = 0;
    let movieTimescale = 1000;

    // mvhd/tkhd/mdhd share layout: version(1)+flags(3), then
    // v1: ctime(8) mtime(8) timescale(4) duration(8)
    // v0: ctime(4) mtime(4) timescale(4) duration(4)
    // tkhd has extra trackID(4)+reserved(4) before duration, and its
    // duration is in *movie* timescale units (no timescale field of its own).
    function patchHeader(dataStart, kind) {
      const version = out[dataStart];
      const base = dataStart + 4 + (version === 1 ? 16 : 8);
      if (kind === 'tkhd') {
        const durPos = base + 8; // trackID + reserved
        const units = Math.round((durationMs / 1000) * movieTimescale);
        if (version === 1) writeU64(out, durPos, units); else writeU32(out, durPos, units);
        patched++;
        return;
      }
      const timescale = readU32(out, base);
      if (!timescale) return;
      if (kind === 'mvhd') movieTimescale = timescale;
      const units = Math.round((durationMs / 1000) * timescale);
      if (version === 1) writeU64(out, base + 4, units); else writeU32(out, base + 4, units);
      patched++;
    }

    let moov = null;
    eachBox(out, 0, out.length, (type, s, d, e) => { if (type === 'moov') moov = { d, e }; });
    if (!moov) throw new Error('no moov box');
    // mvhd first so movieTimescale is known before tkhd patching.
    eachBox(out, moov.d, moov.e, (type, s, d) => { if (type === 'mvhd') patchHeader(d, 'mvhd'); });
    eachBox(out, moov.d, moov.e, (type, s, d, e) => {
      if (type !== 'trak') return;
      eachBox(out, d, e, (t2, s2, d2, e2) => {
        if (t2 === 'tkhd') patchHeader(d2, 'tkhd');
        if (t2 === 'mdia') {
          eachBox(out, d2, e2, (t3, s3, d3) => { if (t3 === 'mdhd') patchHeader(d3, 'mdhd'); });
        }
      });
    });
    if (!patched) throw new Error('no duration headers found');
    return { buffer: out, fixed: true, kind: 'mp4', patched };
  }

  return { fixDuration };
});
