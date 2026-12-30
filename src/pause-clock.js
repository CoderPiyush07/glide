// Glide pause clock: recording timeline that excludes paused time.
// Pure, no deps. Shared by renderer (window.GlidePause) and node tests.
//
// All inputs are epoch milliseconds (Date.now()-style). Mapped/elapsed
// outputs are milliseconds since recording start with every paused interval
// removed, so a sample taken after a 10s pause lands 10s earlier on the
// recording timeline than its wall-clock offset. A time inside a pause maps
// to the elapsed time at the moment that pause began (the timeline freezes).
// Pause intervals are half-open [start, end): the resume instant itself is
// live again, the pause instant is already frozen.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlidePause = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // undefined/null mean "now"; anything else must coerce to a finite number.
  function epochMs(value, name) {
    if (value === undefined || value === null) return Date.now();
    const n = Number(value);
    if (!Number.isFinite(n)) throw new TypeError(name + ' must be a finite epoch-ms number');
    return n;
  }

  function createPauseClock(startEpoch) {
    const start = epochMs(startEpoch, 'startEpoch');
    const done = []; // completed {start, end} epoch-ms intervals, in order
    let openStart = null; // epoch ms the current pause began, or null if live

    // Paused milliseconds that fall at or before `epoch`. Works for epochs
    // inside a pause (counts up to the epoch) and before later pauses
    // (counts nothing from them), which is what makes mapEpoch freeze.
    function pausedBefore(epoch) {
      let total = 0;
      for (const iv of done) {
        if (epoch <= iv.start) break;
        total += Math.min(iv.end, epoch) - iv.start;
      }
      if (openStart !== null && epoch > openStart) total += epoch - openStart;
      return total;
    }

    function mapEpoch(epoch) {
      const t = epochMs(epoch, 'epochMs');
      if (t <= start) return 0;
      return Math.max(0, t - start - pausedBefore(t));
    }

    const clock = {
      startEpoch: start,

      // Returns true if this call actually paused; double-pause is a no-op.
      pause(now) {
        if (openStart !== null) return false;
        let t = epochMs(now, 'now');
        // Guard against clock skew / out-of-order calls keeping intervals
        // sorted and non-overlapping.
        if (t < start) t = start;
        const last = done[done.length - 1];
        if (last && t < last.end) t = last.end;
        openStart = t;
        return true;
      },

      // Returns true if this call actually resumed; resume while live is a no-op.
      resume(now) {
        if (openStart === null) return false;
        const t = Math.max(epochMs(now, 'now'), openStart);
        done.push({ start: openStart, end: t });
        openStart = null;
        return true;
      },

      isPaused() {
        return openStart !== null;
      },

      // Total paused ms up to `now` (defaults to Date.now()), including the
      // in-progress pause if currently paused.
      pausedTotalMs(now) {
        return pausedBefore(epochMs(now, 'now'));
      },

      // Recording-timeline ms at `now` (defaults to Date.now()): wall time
      // since start minus paused time. Frozen while paused.
      elapsedMs(now) {
        return mapEpoch(epochMs(now, 'now'));
      },

      mapEpoch,

      // True if `epoch` falls inside a pause interval [start, end), or at/after
      // the start of the current open pause.
      wasPaused(epoch) {
        const t = epochMs(epoch, 'epochMs');
        for (const iv of done) {
          if (t < iv.start) return false;
          if (t < iv.end) return true;
        }
        return openStart !== null && t >= openStart;
      },

      // Copy of pause intervals as {start, end} epoch ms; the in-progress
      // pause (if any) is last with end: null. Mutating the copy is safe.
      intervals() {
        const copy = done.map((iv) => ({ start: iv.start, end: iv.end }));
        if (openStart !== null) copy.push({ start: openStart, end: null });
        return copy;
      },
    };
    return clock;
  }

  // Map recorded samples [{t: epochMs, ...}] onto the pause-free timeline:
  // returns a new array of shallow copies with t replaced by
  // clock.mapEpoch(t), dropping samples taken while paused. Input untouched.
  function adjustSamples(samples, clock) {
    if (!Array.isArray(samples)) throw new TypeError('samples must be an array');
    if (!clock || typeof clock.mapEpoch !== 'function' || typeof clock.wasPaused !== 'function') {
      throw new TypeError('clock must be a pause clock from createPauseClock');
    }
    const out = [];
    for (const s of samples) {
      if (!s || typeof s !== 'object' || typeof s.t !== 'number' || !Number.isFinite(s.t)) {
        throw new TypeError('each sample must be an object with a finite numeric t (epoch ms)');
      }
      if (clock.wasPaused(s.t)) continue;
      out.push(Object.assign({}, s, { t: clock.mapEpoch(s.t) }));
    }
    return out;
  }

  return { createPauseClock, adjustSamples };
});
