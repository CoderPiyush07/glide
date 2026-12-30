const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../src/captions-core.js');

const { LANGUAGES, normalizeSegments, captionAt, splitLongSegments, mixToMono16k, formatTimestamp } = C;

// ---------- UMD / LANGUAGES ----------

test('UMD: exposes window.GlideCaptions without CommonJS', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'captions-core.js'), 'utf8');
  const sandbox = {};
  sandbox.self = sandbox; // browser-like global
  vm.runInNewContext(src, sandbox);
  assert.equal(typeof sandbox.GlideCaptions.normalizeSegments, 'function');
  assert.equal(sandbox.GlideCaptions.formatTimestamp(61000), '01:01');
});

test('LANGUAGES: auto/hi/en with transformers.js whisper names', () => {
  assert.deepEqual(LANGUAGES, [
    { id: 'auto', label: 'Auto detect', whisper: null },
    { id: 'hi', label: 'Hindi / Hinglish', whisper: 'hindi' },
    { id: 'en', label: 'English', whisper: 'english' },
  ]);
});

// ---------- normalizeSegments ----------

test('normalize: whisper timestamp chunks (seconds) become integer ms', () => {
  const segs = normalizeSegments([
    { timestamp: [0, 1.5], text: ' Hello there' },
    { timestamp: [1.5, 3.25], text: 'general  kenobi' },
  ], 10000);
  assert.deepEqual(segs, [
    { id: 0, start: 0, end: 1500, text: 'Hello there' },
    { id: 1, start: 1500, end: 3250, text: 'general kenobi' },
  ]);
});

test('normalize: {start,end} chunks are assumed ms, even small ones', () => {
  const segs = normalizeSegments([
    { start: 500, end: 900, text: 'half second in' },
    { start: 1200, end: 2000, text: 'later' },
  ], 5000);
  assert.deepEqual(segs.map((s) => [s.start, s.end]), [[500, 900], [1200, 2000]]);
});

test('normalize: sorts by start, drops empty/invalid, reassigns ids', () => {
  const segs = normalizeSegments([
    { timestamp: [4, 5], text: 'third' },
    { timestamp: [0, 1], text: '   ' },
    { timestamp: [2, 3], text: 'second' },
    { timestamp: [null, 1], text: 'no start' },
    null,
    { timestamp: [0.5, 1.5], text: 'first' },
    { text: 'no times at all' },
  ], 10000);
  assert.deepEqual(segs, [
    { id: 0, start: 500, end: 1500, text: 'first' },
    { id: 1, start: 2000, end: 3000, text: 'second' },
    { id: 2, start: 4000, end: 5000, text: 'third' },
  ]);
  assert.deepEqual(normalizeSegments(null, 1000), []);
  assert.deepEqual(normalizeSegments([], 1000), []);
  assert.deepEqual(normalizeSegments('nope', 1000), []);
});

test('normalize: clamps to [0, duration], drops segments outside', () => {
  const segs = normalizeSegments([
    { timestamp: [-2, 1], text: 'starts early' },
    { timestamp: [8, 99], text: 'ends late' },
    { timestamp: [20, 21], text: 'past the end' },
  ], 10000);
  assert.deepEqual(segs, [
    { id: 0, start: 0, end: 1000, text: 'starts early' },
    { id: 1, start: 8000, end: 10000, text: 'ends late' },
  ]);
});

test('normalize: null end runs to duration, or +800ms without duration', () => {
  assert.deepEqual(
    normalizeSegments([{ timestamp: [2, null], text: 'tail' }], 9000),
    [{ id: 0, start: 2000, end: 9000, text: 'tail' }],
  );
  assert.deepEqual(
    normalizeSegments([{ timestamp: [2, null], text: 'tail' }]),
    [{ id: 0, start: 2000, end: 2800, text: 'tail' }],
  );
  // A null end mid-list is trimmed back by the next segment (overlap rule).
  assert.deepEqual(
    normalizeSegments([
      { timestamp: [0, null], text: 'first' },
      { timestamp: [3, 4], text: 'second' },
    ], 9000).map((s) => [s.start, s.end]),
    [[0, 3000], [3000, 4000]],
  );
});

test('normalize: explicit end <= start is fixed to start + 800ms, clamped', () => {
  assert.deepEqual(
    normalizeSegments([{ start: 1000, end: 1000, text: 'zero' }], 10000),
    [{ id: 0, start: 1000, end: 1800, text: 'zero' }],
  );
  assert.deepEqual(
    normalizeSegments([{ start: 1000, end: 500, text: 'backwards' }], 10000),
    [{ id: 0, start: 1000, end: 1800, text: 'backwards' }],
  );
  // +800ms would overshoot the duration: clamp to duration.
  assert.deepEqual(
    normalizeSegments([{ start: 9700, end: 9700, text: 'edge' }], 10000),
    [{ id: 0, start: 9700, end: 10000, text: 'edge' }],
  );
});

test('normalize: overlaps trim the previous end; same-start drops previous', () => {
  const segs = normalizeSegments([
    { start: 0, end: 5000, text: 'long' },
    { start: 2000, end: 3000, text: 'inside' },
    { start: 2500, end: 4000, text: 'overlaps inside' },
  ], 10000);
  assert.deepEqual(segs.map((s) => [s.start, s.end, s.text]), [
    [0, 2000, 'long'],
    [2000, 2500, 'inside'],
    [2500, 4000, 'overlaps inside'],
  ]);

  const dup = normalizeSegments([
    { start: 1000, end: 2000, text: 'first at t' },
    { start: 1000, end: 3000, text: 'second at t' },
  ], 10000);
  assert.deepEqual(dup, [{ id: 0, start: 1000, end: 3000, text: 'second at t' }]);
});

test('normalize: fractional seconds round to integer ms', () => {
  const [seg] = normalizeSegments([{ timestamp: [0.1234, 0.9876], text: 'x' }], 5000);
  assert.equal(seg.start, 123);
  assert.equal(seg.end, 988);
  assert.ok(Number.isInteger(seg.start) && Number.isInteger(seg.end));
});

// ---------- captionAt ----------

test('captionAt: [start, end) lookup, gaps and edges return null', () => {
  const segs = normalizeSegments([
    { start: 1000, end: 2000, text: 'one' },
    { start: 2000, end: 3000, text: 'two' },
    { start: 5000, end: 6000, text: 'three' },
  ], 10000);
  assert.equal(captionAt(segs, 0), null);
  assert.equal(captionAt(segs, 999), null);
  assert.equal(captionAt(segs, 1000).text, 'one'); // start inclusive
  assert.equal(captionAt(segs, 1999).text, 'one');
  assert.equal(captionAt(segs, 2000).text, 'two'); // end exclusive, hands over
  assert.equal(captionAt(segs, 3000), null);       // gap
  assert.equal(captionAt(segs, 5999).text, 'three');
  assert.equal(captionAt(segs, 6000), null);
  assert.equal(captionAt(segs, 99999), null);
  assert.equal(captionAt([], 1000), null);
  assert.equal(captionAt(null, 1000), null);
  assert.equal(captionAt(segs, NaN), null);
});

// ---------- splitLongSegments ----------

test('split: short segments pass through, ids reassigned, input untouched', () => {
  const input = [{ id: 7, start: 0, end: 2000, text: 'short one' }];
  const out = splitLongSegments(input);
  assert.deepEqual(out, [{ id: 0, start: 0, end: 2000, text: 'short one' }]);
  assert.equal(input[0].id, 7);
  assert.deepEqual(splitLongSegments(null), []);
  assert.deepEqual(splitLongSegments([{ id: 0, start: 0, end: 0, text: 'zero' }]), []);
  assert.deepEqual(splitLongSegments([{ id: 0, start: 0, end: 1000, text: '  ' }]), []);
});

test('split: long text splits by words into <=42 chars, covering the span', () => {
  const text = 'this is a fairly long caption that definitely needs splitting up';
  const out = splitLongSegments([{ id: 0, start: 1000, end: 7000, text }]);
  assert.ok(out.length >= 2);
  assert.equal(out[0].start, 1000);
  assert.equal(out[out.length - 1].end, 7000);
  out.forEach((seg, i) => {
    assert.ok(seg.text.length <= 42, seg.text);
    assert.equal(seg.id, i);
    if (i > 0) assert.equal(seg.start, out[i - 1].end); // contiguous
  });
  assert.equal(out.map((s) => s.text).join(' '), text); // no words lost
});

test('split: time is allocated proportionally to character count', () => {
  // Two groups of 10 and 30 chars over 4000ms -> 1000ms / 3000ms.
  const out = splitLongSegments(
    [{ id: 0, start: 0, end: 4000, text: 'aaaaaaaaaa bbbbbbbbbb cccccccccc dddddddddd' }],
    10,
  );
  // Greedy grouping at limit 10 gives four 10-char groups of 1000ms each.
  assert.deepEqual(out.map((s) => s.end - s.start), [1000, 1000, 1000, 1000]);

  const uneven = splitLongSegments(
    [{ id: 0, start: 0, end: 4000, text: 'aaaa bbbb cccc dddd eeee ffff gggg hhhh' }],
    19, // groups: "aaaa bbbb cccc dddd" (19) + "eeee ffff gggg hhhh" (19)
  );
  assert.deepEqual(uneven.map((s) => s.end - s.start), [2000, 2000]);

  const skewed = splitLongSegments(
    [{ id: 0, start: 0, end: 4000, text: 'aaaaaaaaaa ' + 'b'.repeat(30) }],
    30, // groups: 10 chars + 30 chars
  );
  assert.deepEqual(skewed.map((s) => [s.text.length, s.end - s.start]),
    [[10, 1000], [30, 3000]]);
});

test('split: pieces are at least 600ms when duration allows', () => {
  // Proportional share of the tiny first group would be ~50ms; the 600ms
  // floor tops it up from the long second group.
  const out = splitLongSegments(
    [{ id: 0, start: 0, end: 4000, text: 'hi ' + 'x'.repeat(40) + ' ' + 'y'.repeat(40) }],
    42,
  );
  assert.ok(out.length >= 2);
  out.forEach((seg) => assert.ok(seg.end - seg.start >= 600, `${seg.text}: ${seg.end - seg.start}ms`));
  assert.equal(out[out.length - 1].end, 4000);
});

test('split: too-short duration falls back to proportional (no merging)', () => {
  const text = 'one two three four five six seven eight nine ten eleven';
  const out = splitLongSegments([{ id: 0, start: 0, end: 900, text }], 20);
  assert.ok(out.length >= 3);
  out.forEach((seg) => {
    assert.ok(seg.text.length <= 20, seg.text);
    assert.ok(seg.end > seg.start); // still positive length
  });
  assert.equal(out[0].start, 0);
  assert.equal(out[out.length - 1].end, 900);
  assert.equal(out.map((s) => s.text).join(' '), text);
});

test('split: a single word longer than maxChars stays whole; extra fields copied', () => {
  const longWord = 'x'.repeat(60);
  const out = splitLongSegments(
    [{ id: 0, start: 0, end: 3000, text: `say ${longWord} now`, speaker: 'Piyush' }],
    42,
  );
  assert.ok(out.some((s) => s.text === longWord));
  out.forEach((seg) => assert.equal(seg.speaker, 'Piyush'));
  assert.equal(out.map((s) => s.text).join(' '), `say ${longWord} now`);
});

test('split: invalid maxChars falls back to 42', () => {
  const seg = { id: 0, start: 0, end: 6000, text: 'word '.repeat(20).trim() };
  assert.deepEqual(splitLongSegments([seg], 0), splitLongSegments([seg], 42));
  assert.deepEqual(splitLongSegments([seg], NaN), splitLongSegments([seg]));
});

// ---------- mixToMono16k ----------

test('mix: stereo at 16kHz averages channels, returns a fresh array', () => {
  const left = new Float32Array([1, 0.5, -1, 0]);
  const right = new Float32Array([0, 0.5, 1, 0]);
  const out = mixToMono16k([left, right], 16000);
  assert.ok(out instanceof Float32Array);
  assert.deepEqual([...out], [0.5, 0.5, 0, 0]);
  assert.notEqual(out, left);
});

test('mix: 48kHz downsamples 3:1 with linear interpolation', () => {
  const input = new Float32Array(4800);
  for (let i = 0; i < input.length; i++) input[i] = i / input.length; // ramp 0..1
  const out = mixToMono16k([input], 48000);
  assert.equal(out.length, 1600);
  // Output sample k reads source position 3k exactly.
  assert.ok(Math.abs(out[0] - 0) < 1e-6);
  assert.ok(Math.abs(out[100] - 300 / 4800) < 1e-6);
  assert.ok(Math.abs(out[1599] - 4797 / 4800) < 1e-6);
});

test('mix: 8kHz upsamples 1:2 interpolating midpoints', () => {
  const out = mixToMono16k([new Float32Array([0, 1, 0, -1])], 8000);
  assert.equal(out.length, 8);
  assert.deepEqual([...out], [0, 0.5, 1, 0.5, 0, -0.5, -1, -1]);
});

test('mix: 44.1kHz length rounds, values stay in range', () => {
  const input = new Float32Array(44100).fill(0.25);
  const out = mixToMono16k([input, input], 44100);
  assert.equal(out.length, 16000);
  assert.ok([...out].every((v) => Math.abs(v - 0.25) < 1e-6));
});

test('mix: clamps to [-1, 1] and treats NaN samples as silence', () => {
  const out = mixToMono16k(
    [new Float32Array([2, -3, NaN, 0.5]), new Float32Array([2, -3, 0.5, NaN])],
    16000,
  );
  assert.deepEqual([...out], [1, -1, 0.25, 0.25]);
});

test('mix: unequal channel lengths zero-pad the shorter channel', () => {
  const out = mixToMono16k(
    [new Float32Array([1, 1, 1, 1]), new Float32Array([1, 1])],
    16000,
  );
  assert.deepEqual([...out], [1, 1, 0.5, 0.5]);
});

test('mix: empty/invalid input returns empty Float32Array', () => {
  for (const bad of [[], null, undefined, [new Float32Array(0)]]) {
    const out = mixToMono16k(bad, 48000);
    assert.ok(out instanceof Float32Array && out.length === 0);
  }
  assert.equal(mixToMono16k([new Float32Array([1])], 0).length, 0);
  assert.equal(mixToMono16k([new Float32Array([1])], NaN).length, 0);
  // A single sample still yields one output sample, not zero.
  assert.deepEqual([...mixToMono16k([new Float32Array([0.5])], 48000)], [0.5]);
});

// ---------- formatTimestamp ----------

test('formatTimestamp: mm:ss, floored, minutes past 59 keep counting', () => {
  assert.equal(formatTimestamp(0), '00:00');
  assert.equal(formatTimestamp(999), '00:00');
  assert.equal(formatTimestamp(1000), '00:01');
  assert.equal(formatTimestamp(59999), '00:59');
  assert.equal(formatTimestamp(60000), '01:00');
  assert.equal(formatTimestamp(61000), '01:01');
  assert.equal(formatTimestamp(9 * 60000 + 5000), '09:05');
  assert.equal(formatTimestamp(59 * 60000 + 59000), '59:59');
  assert.equal(formatTimestamp(60 * 60000), '60:00');
  assert.equal(formatTimestamp(125 * 60000 + 7000), '125:07');
  assert.equal(formatTimestamp(-5000), '00:00');
  assert.equal(formatTimestamp(NaN), '00:00');
  assert.equal(formatTimestamp(undefined), '00:00');
});
