// Glide motion core v2: spring zoom track + smart zoom decisions + cursor.
// Pure functions, shared by renderer (window.GlideMotion) and node tests.
// All times in milliseconds, positions normalized 0..1 over the recorded source.
//
// Design (what separates 7/10 from 9.2/10):
// - Zoom is a critically-damped spring (scale + pan) precomputed at a fixed
//   120Hz timestep, so preview, scrubbing and export are bit-identical and
//   retargets mid-flight keep velocity (no pops when clicks interrupt).
// - Anticipation lead + spring stiffness are tuned together so the zoom is
//   ~95% arrived AT the click moment (timing error target < 50ms), not after.
// - Clicks are scored (dwell, travel, repeats, distance from current focus)
//   and zoom level/framing adapt per click instead of one blind zoom.
// - Cursor smoothing is true zero-lag (forward+backward), speed-adaptive
//   (fast flicks stay fast, slow moves get steady), and snaps to the exact
//   click point at click time so the drawn cursor is where the click landed.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlideMotion = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  function easeInOut(t) {
    t = clamp(t, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10); // smootherstep
  }

  const DEFAULTS = {
    zoom: 1.8,           // base target scale (preset: Subtle 1.45 / Normal 1.8 / Strong 2.2)
    // Spring stiffness (rad/s). Critically damped: 95% arrival at wt~=4.74.
    omegaIn: 7.0,        // zoom-in / pan-in
    omegaOut: 4.2,       // release is slower/graceful
    omegaDrift: 7.4,     // retarget while already zoomed
    leadBaseMs: 1010,     // anticipation before click, grows with travel
    leadTravelMs: -40,   // + this * travel distance (normalized)
    holdMs: 1250,        // stay zoomed after last click if nothing follows
    holdNextMs: 4200,    // if next click within this, stay zoomed and drift
    mergeGapMs: 1700,    // clicks closer than this share one zoom...
    mergeDist: 0.5,      // ...if also within this distance
    framingPull: 0.03,   // rule-of-thirds: focus pulled 5% toward center
    lookAhead: 0.35,     // seconds of cursor velocity added to framing
    lookAheadMax: 0.012, // cap look-ahead offset (normalized)
    trackHz: 120,
  };

  // ---------- click scoring ----------
  // Enrich clicks with context from cursor samples (optional) and score them.
  // Score is informational for clustering/zoom level; we almost never skip a
  // click entirely (a tutorial click the viewer can't see is worse than a
  // slightly unnecessary zoom) — spam/repeats collapse into one zoom instead.
  function scoreClicks(clicks, samples) {
    const sorted = (clicks || []).slice().sort((a, b) => a.t - b.t);
    return sorted.map((c, i) => {
      const prev = sorted[i - 1];
      const travel = prev ? Math.hypot(c.x - prev.x, c.y - prev.y) : 0.35;
      const gapMs = prev ? c.t - prev.t : Infinity;
      // Cursor speed just before the click (dwell = deliberate target).
      let speedBefore = null, vx = 0, vy = 0;
      if (samples && samples.length > 2) {
        const a = cursorAt(samples, c.t - 220), b = cursorAt(samples, c.t - 20);
        if (a && b) { vx = (b.x - a.x) / 0.2; vy = (b.y - a.y) / 0.2; speedBefore = Math.hypot(vx, vy); }
        const d = cursorAt(samples, c.t + 260);
        if (d) { vx = (d.x - c.x) / 0.26; vy = (d.y - c.y) / 0.26; }
      }
      const dwell = speedBefore == null ? 0.5 : clamp(1 - speedBefore / 0.9, 0, 1);
      const repeat = gapMs < 700 && travel < 0.06;
      const score = clamp(0.35 + dwell * 0.35 + clamp(travel, 0, 0.8) * 0.3 - (repeat ? 0.25 : 0), 0, 1);
      // IMPORTANT: enrich the click object IN PLACE and return the same
      // reference. Segment.clicks must be the editor's own click objects:
      // timeline edits (drag timing, lead/hold, strength, focus, disable,
      // delete) mutate seg.clicks and then rebuild segments from the source
      // list — with copies here every one of those edits was silently lost
      // on rebuild (the v0.5 "can't move it / options not working" bug).
      return Object.assign(c, { travel, gapMs, dwell, repeat, score, vx, vy });
    });
  }

  // Adaptive zoom level: precise nearby clicks zoom a bit more (small target),
  // far jumps zoom a bit less (keep context while the eye re-orients).
  // A per-zoom strength override (set in the zoom list) wins exactly.
  function adaptiveZoom(base, click) {
    if (click && click.zoomOverride) return clamp(click.zoomOverride, 1.15, 3);
    const travelK = clamp((click.travel - 0.08) / 0.7, 0, 1); // 0 near .. 1 far
    const dwellK = click.dwell == null ? 0.5 : click.dwell;
    const factor = lerp(1.07, 0.88, travelK) * lerp(0.96, 1.04, dwellK);
    return clamp(1 + (base - 1) * factor, 1.15, 3);
  }

  // Framing focus for a click: thirds pull toward center + capped look-ahead
  // in the direction the cursor heads next. Kept small so the click stays
  // within ~2% of frame center-width at arrival.
  function framingFocus(click, o, zoom) {
    // Explicit user focus (timeline editor) wins exactly: no thirds pull,
    // no look-ahead. Clamped below so the crop never leaves the source.
    if (click.focusX != null || click.focusY != null) {
      const vis0 = 1 / Math.max(1.05, zoom || o.zoom || 1.8);
      return {
        x: clamp(click.focusX != null ? click.focusX : click.x, vis0 / 2, 1 - vis0 / 2),
        y: clamp(click.focusY != null ? click.focusY : click.y, vis0 / 2, 1 - vis0 / 2),
      };
    }
    let fx = click.x + (0.5 - click.x) * o.framingPull;
    let fy = click.y + (0.5 - click.y) * o.framingPull;
    if (click.vx || click.vy) {
      let lx = click.vx * o.lookAhead, ly = click.vy * o.lookAhead;
      const m = Math.hypot(lx, ly);
      if (m > o.lookAheadMax) { lx *= o.lookAheadMax / m; ly *= o.lookAheadMax / m; }
      fx += lx; fy += ly;
    }
    const vis = 1 / Math.max(1.05, zoom || o.zoom || 1.8);
    return { x: clamp(fx, vis / 2, 1 - vis / 2), y: clamp(fy, vis / 2, 1 - vis / 2) };
  }

  // ---------- zoom segments + spring track ----------
  // Returns segments (for timeline dots / UI) each carrying a shared sampled
  // spring `track`. zoomAt() interpolates the track, so any t is exact.
  function buildZoomSegments(clicks, duration, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    if (!clicks || clicks.length === 0 || duration <= 0) return [];
    const scored = scoreClicks(clicks, o.samples);

    // Cluster: close in time+space share a zoom; rapid far clicks also stay
    // in one segment (drift) if the gap is short enough that zooming out
    // and back in would thrash.
    const clusters = [];
    let cur = [scored[0]];
    for (let i = 1; i < scored.length; i++) {
      const c = scored[i], prev = cur[cur.length - 1];
      const dist = Math.hypot(c.x - prev.x, c.y - prev.y);
      const gap = c.t - prev.t;
      // Disabled zooms stay as their own timeline blocks (visible, editable,
      // re-enableable) but never merge into an enabled zoom's spring track.
      // Manual zooms stay their own blocks (never swallowed by a nearby auto
      // zoom) so duplicate/add-at-playhead always shows as a draggable block.
      // User-edited zooms carry a pinned zoomGroup (set on drag/resize/
      // duplicate/add): they NEVER re-merge with a neighbour, even when
      // dragged right up against it. Without this, shifting click times
      // next to another zoom made the clusterer (gap <= 2400ms) fuse both
      // blocks into one bigger block and the dragged one "vanished"
      // (v0.9.0 bug). Pinned clicks only cluster with their own group.
      const sameGroup = (c.zoomGroup || null) === (prev.zoomGroup || null);
      if (sameGroup && !!c.disabled === !!prev.disabled && !!c.manual === !!prev.manual &&
          ((gap <= o.mergeGapMs && dist <= o.mergeDist) || gap <= 2400)) cur.push(c);
      else { clusters.push(cur); cur = [c]; }
    }
    clusters.push(cur);

    // Build target keyframes for the spring: [{t, scale, x, y, omega, rampMs}]
    // Target changes are ramped (smoothstep) into the spring to bound jerk.
    const targets = [{ t: 0, scale: 1, x: 0.5, y: 0.5, omega: o.omegaOut, rampMs: 1 }];
    const segments = [];

    clusters.forEach((group, gi) => {
      const first = group[0], last = group[group.length - 1];
      const nextGroup = clusters[gi + 1];
      const lead = first.leadMs != null ? clamp(first.leadMs, 150, 3500) : clamp(o.leadBaseMs + first.travel * o.leadTravelMs, 880, 1120);
      const start = Math.max(0, first.t - lead);
      // Hold until next action if it comes soon; else release after holdMs.
      let holdEnd = last.t + o.holdMs;
      if (nextGroup && !nextGroup[0].disabled && nextGroup[0].t - last.t <= o.holdNextMs) {
        holdEnd = Math.max(holdEnd, nextGroup[0].t - clamp(o.leadBaseMs + nextGroup[0].travel * o.leadTravelMs, 880, 1120));
      }
      const pinnedBoundary = !!(first.zoomGroup || (nextGroup && nextGroup[0].zoomGroup));
      const holdOverride = Math.max(...group.map((c) => c.holdEndMs || 0));
      // Explicit user resize wins exactly when pinned, even if it shrinks
      // the block end to before click+hold (grip shrink must respond).
      if (holdOverride > 0 && (pinnedBoundary || holdOverride > last.t)) holdEnd = holdOverride;
      holdEnd = Math.min(duration, Math.max(pinnedBoundary ? start + 100 : last.t + 200, holdEnd));
      // Pinned (user-edited) zooms keep their edited bounds: the hold-until-
      // next-action extension above must not stretch the block back over
      // its neighbour after a clamped drag/resize (v0.9.1 collision fix).
      const nextStartCap = nextGroup
        ? nextGroup[0].t - (nextGroup[0].leadMs != null ? clamp(nextGroup[0].leadMs, 150, 3500) : clamp(o.leadBaseMs + nextGroup[0].travel * o.leadTravelMs, 880, 1120))
        : Infinity;
      if (pinnedBoundary && isFinite(nextStartCap)) {
        holdEnd = Math.max(start + 100, Math.min(holdEnd, nextStartCap - 1460));
      }

      const disabled = !!first.disabled;
      let segZoom = 1;
      group.forEach((c, ci) => {
        const z = adaptiveZoom(o.zoom, c);
        const f = framingFocus(c, o, z);
        segZoom = Math.max(segZoom, z);
        if (disabled) return;
        if (ci === 0) {
          targets.push({ t: start, scale: z, x: f.x, y: f.y, omega: o.omegaIn, rampMs: 560 });
        } else {
          // Retarget at anticipation point before this click; spring keeps
          // velocity, so interrupted zooms glide instead of popping.
          const cLead = clamp(800 + c.travel * 200, 800, 1020);
          targets.push({
            t: Math.max(start, c.t - cLead), scale: z, x: f.x, y: f.y,
            omega: o.omegaDrift, rampMs: 480,
          });
        }
      });
      let end = Math.min(duration, holdEnd + 1400);
      if (pinnedBoundary && isFinite(nextStartCap)) end = Math.min(end, Math.max(start + 300, nextStartCap - 60));
      segments.push({
        start, inEnd: Math.min(duration, first.t), holdEnd, end,
        x: framingFocus(last, o, segZoom).x, y: framingFocus(last, o, segZoom).y,
        zoom: segZoom, disabled, clicks: group.slice(),
        score: Math.max(...group.map((c) => c.score)),
      });
      // Release target (unless next cluster starts before we would release;
      // its zoom-in target then simply overrides — velocity continuity kept).
      const nextStart = nextGroup
        ? nextGroup[0].t - (nextGroup[0].leadMs != null ? clamp(nextGroup[0].leadMs, 150, 3500) : clamp(o.leadBaseMs + nextGroup[0].travel * o.leadTravelMs, 880, 1120))
        : Infinity;
      if (!disabled && holdEnd < nextStart - 50) {
        targets.push({ t: holdEnd, scale: 1, x: 0.5, y: 0.5, omega: o.omegaOut, rampMs: 420 });
      }
    });

    targets.sort((a, b) => a.t - b.t);
    const track = sampleSpring(targets, duration, o.trackHz);
    for (const s of segments) s.track = track;
    return segments;
  }

  // Critically-damped spring toward ramped targets, fixed timestep.
  // State: scale, x, y + velocities. Deterministic: same input, same track.
  function sampleSpring(targets, duration, hz) {
    const dtMs = 1000 / hz, dt = dtMs / 1000;
    const n = Math.max(2, Math.ceil(duration / dtMs) + 1);
    const track = new Array(n);
    let scale = 1, x = 0.5, y = 0.5, vs = 0, vx = 0, vy = 0;
    // Ramped target state (what the spring chases).
    let ts = 1, tx = 0.5, ty = 0.5;
    let ti = 0;
    for (let i = 0; i < n; i++) {
      const t = i * dtMs;
      while (ti < targets.length - 1 && targets[ti + 1].t <= t) ti++;
      const cur = targets[ti];
      const next = targets[ti + 1];
      // If a target change is inside its ramp window, blend prev->cur.
      let gs = cur.scale, gx = cur.x, gy = cur.y, omega = cur.omega;
      const prev = targets[ti - 1];
      if (prev && t - cur.t < cur.rampMs) {
        const k = easeInOut((t - cur.t) / cur.rampMs);
        gs = lerp(prev.scale, cur.scale, k);
        gx = lerp(prev.x, cur.x, k);
        gy = lerp(prev.y, cur.y, k);
        omega = lerp(prev.omega, cur.omega, k);
      }
      ts = gs; tx = gx; ty = gy;
      // Semi-implicit Euler at 120Hz is stable for omega <= ~12.
      const w2 = omega * omega, c = 2 * omega;
      vs += (w2 * (ts - scale) - c * vs) * dt;
      vx += (w2 * (tx - x) - c * vx) * dt;
      vy += (w2 * (ty - y) - c * vy) * dt;
      scale += vs * dt; x += vx * dt; y += vy * dt;
      track[i] = { t, scale, x, y, vs, vx, vy };
      void next;
    }
    return track;
  }

  // Zoom state at time t. Uses the precomputed spring track when present.
  function zoomAt(segments, t) {
    if (!segments || segments.length === 0) return { scale: 1, x: 0.5, y: 0.5, k: 0, vs: 0, vx: 0, vy: 0 };
    const track = segments[0].track;
    if (track && track.length) {
      if (t <= 0) { const s = track[0]; return { scale: s.scale, x: s.x, y: s.y, k: kOf(s.scale, segments), vs: s.vs, vx: s.vx, vy: s.vy }; }
      const last = track[track.length - 1];
      if (t >= last.t) return { scale: last.scale, x: last.x, y: last.y, k: kOf(last.scale, segments), vs: last.vs, vx: last.vx, vy: last.vy };
      const dtMs = track[1].t - track[0].t;
      const idx = Math.min(track.length - 2, Math.floor(t / dtMs));
      const a = track[idx], b = track[idx + 1];
      const k = (t - a.t) / Math.max(1e-9, b.t - a.t);
      // Cubic Hermite with spring velocities: exact-ish between samples.
      const h = (b.t - a.t) / 1000;
      const hermite = (p0, p1, v0, v1) => {
        const k2 = k * k, k3 = k2 * k;
        return (2 * k3 - 3 * k2 + 1) * p0 + (k3 - 2 * k2 + k) * h * v0 +
               (-2 * k3 + 3 * k2) * p1 + (k3 - k2) * h * v1;
      };
      const scale = hermite(a.scale, b.scale, a.vs, b.vs);
      return {
        scale,
        x: hermite(a.x, b.x, a.vx, b.vx),
        y: hermite(a.y, b.y, a.vy, b.vy),
        k: kOf(scale, segments),
        vs: lerp(a.vs, b.vs, k), vx: lerp(a.vx, b.vx, k), vy: lerp(a.vy, b.vy, k),
      };
    }
    return { scale: 1, x: 0.5, y: 0.5, k: 0, vs: 0, vx: 0, vy: 0 };
  }
  function kOf(scale, segments) {
    const z = Math.max(...segments.filter((s) => !s.disabled).map((s) => s.zoom), 1.0001);
    return clamp((scale - 1) / (z - 1), 0, 1);
  }

  // Source crop rect (normalized) for a zoom state, clamped inside source.
  function cropRect(zoom, srcAspect, dstAspect) {
    let visW = 1 / zoom.scale, visH = 1 / zoom.scale;
    if (srcAspect > dstAspect) visW *= dstAspect / srcAspect;
    else visH *= srcAspect / dstAspect;
    visW = Math.min(1, visW); visH = Math.min(1, visH);
    const x = clamp(zoom.x - visW / 2, 0, 1 - visW);
    const y = clamp(zoom.y - visH / 2, 0, 1 - visH);
    return { x, y, w: visW, h: visH };
  }

  // Map normalized source point -> stage pixels. Exact inverse of the crop
  // drawImage in the renderer; cursor hotspot (arrow tip) lands on this point.
  function stagePoint(pos, crop, vx, vy, vw, vh) {
    return {
      x: vx + ((pos.x - crop.x) / crop.w) * vw,
      y: vy + ((pos.y - crop.y) / crop.h) * vh,
    };
  }

  // Cursor drawn size: counter-scale during zoom so it stays readable
  // instead of growing with the crop (Screen Studio behaviour).
  function cursorSize(basePx, zoomScale) {
    return basePx / Math.pow(Math.max(1, zoomScale), 0.62);
  }

  // Press-down animation: 1 -> 0.86 quickly on click, spring back after.
  // dtMs = t - clickT. Returns scale factor around the hotspot tip.
  function pressScale(dtMs) {
    if (dtMs < 0 || dtMs > 420) return 1;
    if (dtMs < 90) return lerp(1, 0.86, easeInOut(dtMs / 90));
    const k = (dtMs - 90) / 330;
    // Slight overshoot on release, like a real button spring.
    return 0.86 + 0.14 * (1 - Math.pow(1 - k, 3)) + Math.sin(k * Math.PI) * 0.02 * (1 - k);
  }

  // ---------- cursor smoothing ----------
  // True zero-lag: forward exponential pass + backward pass (iterating in
  // reverse with positive dt), averaged. Tau adapts to local speed: slow =
  // steady (large tau), fast flick = responsive (small tau). Optional click
  // snap pulls the drawn cursor onto the exact click point at click time.
  function smoothCursor(samples, tauOrOpts, clicks) {
    if (!samples || samples.length === 0) return [];
    const opts = typeof tauOrOpts === 'object' && tauOrOpts !== null ? tauOrOpts : { tau: tauOrOpts };
    const baseTau = opts.tau == null ? 65 : opts.tau;
    const snapClicks = clicks || opts.clicks || null;
    const n = samples.length;
    // Local speed (normalized/sec) via central difference over ~64ms.
    const speed = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const a = samples[Math.max(0, i - 2)], b = samples[Math.min(n - 1, i + 2)];
      const dt = Math.max(1, b.t - a.t) / 1000;
      speed[i] = Math.hypot(b.x - a.x, b.y - a.y) / dt;
    }
    const tauAt = (i) => {
      // 0.05/s (precise) -> ~1.35*base; 1.5/s+ (flick) -> ~0.32*base.
      const k = clamp((speed[i] - 0.05) / 0.8, 0, 1);
      return baseTau * lerp(1.5, 0.16, Math.pow(k, 0.7));
    };
    const fwd = new Array(n), bwd = new Array(n);
    let x = samples[0].x, y = samples[0].y;
    fwd[0] = { t: samples[0].t, x, y };
    for (let i = 1; i < n; i++) {
      const dt = Math.max(0, samples[i].t - samples[i - 1].t);
      const a = 1 - Math.exp(-dt / tauAt(i));
      x += (samples[i].x - x) * a;
      y += (samples[i].y - y) * a;
      fwd[i] = { t: samples[i].t, x, y };
    }
    x = samples[n - 1].x; y = samples[n - 1].y;
    bwd[n - 1] = { t: samples[n - 1].t, x, y };
    for (let i = n - 2; i >= 0; i--) {
      const dt = Math.max(0, samples[i + 1].t - samples[i].t);
      const a = 1 - Math.exp(-dt / tauAt(i));
      x += (samples[i].x - x) * a;
      y += (samples[i].y - y) * a;
      bwd[i] = { t: samples[i].t, x, y };
    }
    const out = fwd.map((p, i) => ({ t: p.t, x: (p.x + bwd[i].x) / 2, y: (p.y + bwd[i].y) / 2 }));
    if (snapClicks && snapClicks.length) {
      for (const p of out) {
        for (const c of snapClicks) {
          const dt = p.t - c.t;
          if (Math.abs(dt) > 220) continue;
          const w = 0.92 * Math.exp(-(dt * dt) / (2 * 75 * 75));
          p.x = lerp(p.x, c.x, w);
          p.y = lerp(p.y, c.y, w);
        }
      }
    }
    return out;
  }

  // Interpolated cursor position at t: Catmull-Rom through samples so 60Hz
  // polling doesn't cut corners on curved paths. Overshoot is clamped.
  function cursorAt(samples, t) {
    if (!samples || samples.length === 0) return null;
    if (t <= samples[0].t) return { x: samples[0].x, y: samples[0].y };
    const last = samples[samples.length - 1];
    if (t >= last.t) return { x: last.x, y: last.y };
    let lo = 0, hi = samples.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].t <= t) lo = mid; else hi = mid;
    }
    const p1 = samples[lo], p2 = samples[hi];
    const p0 = samples[Math.max(0, lo - 1)], p3 = samples[Math.min(samples.length - 1, hi + 1)];
    const k = (t - p1.t) / Math.max(1, p2.t - p1.t);
    const cr = (a, b, c, d) => {
      const k2 = k * k, k3 = k2 * k;
      return 0.5 * ((2 * b) + (-a + c) * k + (2 * a - 5 * b + 4 * c - d) * k2 + (-a + 3 * b - 3 * c + d) * k3);
    };
    const x = cr(p0.x, p1.x, p2.x, p3.x), y = cr(p0.y, p1.y, p2.y, p3.y);
    // Clamp to segment bbox + small margin: no wild overshoot on reversals.
    const mx = 0.01, my = 0.01;
    return {
      x: clamp(x, Math.min(p1.x, p2.x) - mx, Math.max(p1.x, p2.x) + mx),
      y: clamp(y, Math.min(p1.y, p2.y) - my, Math.max(p1.y, p2.y) + my),
    };
  }

  // Cursor position + velocity (normalized/sec) at t.
  function cursorStateAt(samples, t) {
    const p = cursorAt(samples, t);
    if (!p) return null;
    const a = cursorAt(samples, t - 24), b = cursorAt(samples, t + 24);
    const vx = a && b ? (b.x - a.x) / 0.048 : 0;
    const vy = a && b ? (b.y - a.y) / 0.048 : 0;
    return { x: p.x, y: p.y, vx, vy, speed: Math.hypot(vx, vy) };
  }

  // Extract clicks from polled samples with sub-sample timestamp/position:
  // the down-transition happened between the last up sample and first down
  // sample; midpoint estimate halves the polling quantization error.
  function extractClicks(samples) {
    const clicks = [];
    let wasDown = false;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      if (s.down && !wasDown) {
        const prev = samples[i - 1];
        if (prev && !prev.down && s.t - prev.t <= 40) {
          clicks.push({
            t: (prev.t + s.t) / 2,
            x: (prev.x + s.x) / 2,
            y: (prev.y + s.y) / 2,
          });
        } else clicks.push({ t: s.t, x: s.x, y: s.y });
      }
      wasDown = !!s.down;
    }
    return clicks;
  }

  // Single-cursor guarantee: ONLY the native DXGI helper provably produces
  // cursor-free frames, so only nativeCapture may redraw our smoothed
  // cursor. Chromium on Windows ignores cursor:'never' and bakes the real
  // cursor in (confirmed on hardware) yet may still echo 'never' back from
  // getSettings() — trusting that report was the double-cursor bug, so
  // trackCursorSetting is accepted for diagnostics but NEVER enables redraw.
  function decideCursorMode({ nativeCapture = false, trackCursorSetting = null } = {}) {
    void trackCursorSetting; // untrusted: Chromium may report 'never' while baking the cursor in
    if (nativeCapture) return 'native';       // no real cursor in frames -> redraw smoothed
    return 'single';                          // real cursor baked in -> draw nothing extra
  }

  // ---------- editing helpers (trim / speed / waveform) ----------
  const MIN_TRIM_MS = 500;
  // Clamp a trim range into [0, duration], keeping at least MIN_TRIM_MS.
  // Which handle moved decides which side yields when they collide.
  function clampTrim(start, end, duration, moved) {
    duration = Math.max(0, duration || 0);
    start = clamp(start || 0, 0, duration);
    end = clamp(end == null ? duration : end, 0, duration);
    if (duration <= MIN_TRIM_MS) return { start: 0, end: duration };
    if (end - start < MIN_TRIM_MS) {
      if (moved === 'start') start = Math.max(0, end - MIN_TRIM_MS);
      else end = Math.min(duration, start + MIN_TRIM_MS);
      if (end - start < MIN_TRIM_MS) { start = 0; end = MIN_TRIM_MS; }
    }
    return { start, end };
  }

  // Real duration of the exported file for a trim range at a speed.
  function exportDurationMs(trimStart, trimEnd, speed) {
    const span = Math.max(0, (trimEnd || 0) - (trimStart || 0));
    return span / (speed > 0 ? speed : 1);
  }

  // Downsample mono samples (Float32Array-ish) to `buckets` peak amplitudes 0..1.
  function waveformPeaks(samples, buckets) {
    const out = new Array(Math.max(1, buckets | 0)).fill(0);
    if (!samples || !samples.length) return out;
    const per = samples.length / out.length;
    for (let i = 0; i < out.length; i++) {
      const a = Math.floor(i * per), b = Math.max(a + 1, Math.floor((i + 1) * per));
      let peak = 0;
      for (let j = a; j < b && j < samples.length; j++) {
        const v = Math.abs(samples[j]);
        if (v > peak) peak = v;
      }
      out[i] = clamp(peak, 0, 1);
    }
    return out;
  }


  // ---------- speed segments ----------
  // segments: [{start,end,speed}] in source ms; fallback = global speed.
  // Later segments win where they overlap.
  function speedAt(segments, t, fallback) {
    let speed = fallback > 0 ? fallback : 1;
    for (const seg of segments || []) {
      if (t >= seg.start && t < seg.end && seg.speed > 0) speed = seg.speed;
    }
    return speed;
  }
  // Output ms for source range [from,to] under piecewise speed.
  function outputDurationMs(from, to, segments, fallback) {
    from = Math.max(0, from || 0); to = Math.max(from, to || 0);
    const cuts = new Set([from, to]);
    for (const seg of segments || []) {
      if (seg.end > from && seg.start < to) {
        cuts.add(clamp(seg.start, from, to)); cuts.add(clamp(seg.end, from, to));
      }
    }
    const pts = [...cuts].sort((a, b) => a - b);
    let out = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      out += (pts[i + 1] - pts[i]) / speedAt(segments, (pts[i] + pts[i + 1]) / 2, fallback);
    }
    return out;
  }
  // Clamp a draggable timeline block (move/resize) inside [0,duration].
  function clampBlock(start, end, duration, minMs) {
    const min = minMs || 300;
    duration = Math.max(min, duration || min);
    start = clamp(start || 0, 0, duration - min);
    end = clamp(end == null ? start + min : end, start + min, duration);
    if (end - start < min) start = Math.max(0, end - min);
    return { start, end };
  }
  // Clamp a dragged block so it can never cross, merge into, or vanish
  // into a neighbouring block on the same track. Neighbours that already
  // overlapped the block at drag start (lane-stacked zooms) are ignored —
  // they were coexisting before the drag. Separate neighbours form walls:
  // move keeps its length and stops gapMs before the wall; left/right
  // grip resizes stop at the wall. Returns a fresh {start,end}.
  function clampBlockAgainstNeighbors(next, orig, neighbors, duration, mode, gapMs, minMs) {
    const gap = gapMs == null ? 60 : gapMs;
    const min = minMs || 300;
    let leftWall = 0, rightWall = duration;
    for (const n of neighbors || []) {
      if (!n || !isFinite(n.start) || !isFinite(n.end)) continue;
      if (n.end <= orig.start + 1) leftWall = Math.max(leftWall, n.end + gap);
      else if (n.start >= orig.end - 1) rightWall = Math.min(rightWall, n.start - gap);
      // else: already overlapping at drag start -> lane-stacked, not a wall
    }
    let { start, end } = next;
    if (mode === 'move') {
      const len = orig.end - orig.start;
      if (rightWall - leftWall < len) return { start: orig.start, end: orig.end };
      start = clamp(start, leftWall, rightWall - len);
      end = start + len;
    } else if (mode === 'left') {
      start = clamp(start, leftWall, Math.max(leftWall, end - min));
      end = clamp(end, start + min, duration);
    } else if (mode === 'right') {
      end = clamp(end, Math.min(rightWall, start + min), rightWall);
      start = clamp(start, 0, Math.max(0, end - min));
    }
    return { start: Math.round(start), end: Math.round(end) };
  }
  function segmentVisibleAt(segments, t) {
    return (segments || []).some((s) => s.enabled !== false && t >= s.start && t < s.end);
  }
  // The enabled camera segment covering t (later segment wins on overlap),
  // so per-segment bubble size/corner can be applied in render/export.
  function cameraSegmentAt(segments, t) {
    let found = null;
    for (const s of segments || []) {
      if (s.enabled !== false && t >= s.start && t < s.end) found = s;
    }
    return found;
  }
  // Snap a dragged time to the nearest point within thresholdMs (playhead,
  // clicks, trim bounds, other block edges). Returns t unchanged if none near.
  function snapTime(t, points, thresholdMs) {
    let best = t, bestD = thresholdMs == null ? 120 : thresholdMs;
    for (const p of points || []) {
      if (p == null || !isFinite(p)) continue;
      const d = Math.abs(p - t);
      if (d <= bestD) { bestD = d; best = p; }
    }
    return best;
  }
  // Split a {start,end,...} segment at t. Both halves keep the segment's
  // other fields (speed, enabled, camScale, camCorner); caller assigns ids.
  // Returns null when t is too close to either edge to form two real parts.
  function splitSegment(seg, t, minMs) {
    const min = minMs || 300;
    if (!seg || t - seg.start < min || seg.end - t < min) return null;
    return [
      Object.assign({}, seg, { start: seg.start, end: Math.round(t) }),
      Object.assign({}, seg, { start: Math.round(t), end: seg.end }),
    ];
  }
  // Deep-clone an editable-state snapshot (plain JSON data only) for the
  // Reset-defaults snapshot and undo/redo stacks.
  function cloneSnapshot(obj) {
    return obj == null ? obj : JSON.parse(JSON.stringify(obj));
  }
  function snapshotsEqual(a, b, ignoreKeys) {
    const strip = (o) => {
      if (!o || typeof o !== 'object') return o;
      const out = Array.isArray(o) ? [] : {};
      for (const k of Object.keys(o)) {
        if (ignoreKeys && ignoreKeys.includes(k)) continue;
        out[k] = strip(o[k]);
      }
      return out;
    };
    return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
  }

  // ---------- v0.12 cursor polish ----------
  const CURSOR_STYLES = ['arrow', 'ring', 'dot'];
  const CLICK_SOUND_STYLES = ['soft', 'pop', 'tick'];
  function normalizeCursorPolish(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
      cursorStyle: CURSOR_STYLES.includes(r.cursorStyle) ? r.cursorStyle : 'arrow',
      cursorAutoHide: r.cursorAutoHide !== false,
      cursorHideDelayMs: clamp(Math.round(r.cursorHideDelayMs == null ? 2000 : r.cursorHideDelayMs), 500, 6000),
      cursorFadeMs: clamp(Math.round(r.cursorFadeMs == null ? 350 : r.cursorFadeMs), 80, 1000),
      clickSoundOn: r.clickSoundOn === true,
      clickSoundVolume: clamp(r.clickSoundVolume == null ? 0.5 : r.clickSoundVolume, 0, 1),
      clickSoundStyle: CLICK_SOUND_STYLES.includes(r.clickSoundStyle) ? r.clickSoundStyle : 'soft',
    };
  }
  // Alpha for the drawn cursor at source time t. Movement (or a click)
  // resets the still timer; after delayMs it fades over fadeMs to 0.
  // Walking backwards is bounded to delay+fade+slack, so long recordings
  // do not turn every frame into an O(n) scan.
  function cursorAlphaAt(samples, t, opts, clicks) {
    const o = normalizeCursorPolish(opts);
    if (!o.cursorAutoHide || !samples || !samples.length) return 1;
    for (const c of clicks || []) {
      if (Math.abs(t - c.t) <= 450) return 1;
    }
    const cur = cursorAt(samples, t);
    if (!cur) return 1;
    const windowMs = o.cursorHideDelayMs + o.cursorFadeMs + 120;
    // Sample the interpolated path backwards (bounded steps) so sparse
    // samples still register movement at the right moment.
    let stillSince = Math.max(0, t - windowMs);
    for (let back = 50; back <= windowMs; back += 50) {
      const p = cursorAt(samples, t - back);
      if (p && Math.hypot(p.x - cur.x, p.y - cur.y) > 0.0035) {
        stillSince = t - back + 50;
        break;
      }
      if (t - back <= 0) { stillSince = 0; break; }
    }
    const stillMs = Math.max(0, t - stillSince);
    if (stillMs <= o.cursorHideDelayMs) return 1;
    return clamp(1 - (stillMs - o.cursorHideDelayMs) / o.cursorFadeMs, 0, 1);
  }
  // Synthesized click-sound recipe shared by preview + export scheduling.
  // Pure data: oscillator type/frequency glide + duration + peak gain.
  function clickSoundRecipe(style, volume) {
    const v = clamp(volume == null ? 0.5 : volume, 0, 1);
    const recipes = {
      soft: { type: 'sine', fromHz: 210, toHz: 95, durationMs: 75, peak: 0.32 },
      pop: { type: 'sine', fromHz: 560, toHz: 175, durationMs: 95, peak: 0.42 },
      tick: { type: 'triangle', fromHz: 1500, toHz: 950, durationMs: 42, peak: 0.26 },
    };
    const r = recipes[style] || recipes.soft;
    return Object.assign({}, r, { style: recipes[style] ? style : 'soft', gain: r.peak * v });
  }
  // Output ms for a source instant under trim + speed segments. Export
  // renders in real time, so this is when a click sound must fire.
  function outputTimeMs(sourceT, trimStart, speedSegments, fallbackSpeed) {
    let t = Math.max(trimStart || 0, 0), out = 0;
    const end = Math.max(t, sourceT || 0);
    const cuts = new Set([t, end]);
    for (const seg of speedSegments || []) {
      if (seg.start > t && seg.start < end) cuts.add(seg.start);
      if (seg.end > t && seg.end < end) cuts.add(seg.end);
    }
    const points = Array.from(cuts).sort((a, b) => a - b);
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], b = points[i + 1];
      let speed = fallbackSpeed > 0 ? fallbackSpeed : 1;
      for (const seg of speedSegments || []) if (a >= seg.start && a < seg.end && seg.speed > 0) speed = seg.speed;
      out += (b - a) / speed;
    }
    return out;
  }
  // Clicks whose source time is crossed moving prevT -> t (preview) or
  // inside an export range. Seeks backwards never retrigger.
  function clicksCrossed(clicks, prevT, t) {
    if (!(t > prevT)) return [];
    return (clicks || []).filter((c) => c.t > prevT && c.t <= t);
  }


  // ---------- v0.13 timeline view / loop / frame step / positions ----------
  const TIMELINE_ZOOM_MIN = 1, TIMELINE_ZOOM_MAX = 12, FRAME_FPS = 30;
  function normalizeTimelineZoom(z) {
    return clamp(isFinite(z) && z > 0 ? z : 1, TIMELINE_ZOOM_MIN, TIMELINE_ZOOM_MAX);
  }
  // Zoom around an anchor time: returns {zoom, scrollFrac} where scrollFrac
  // is the viewport-left as a fraction of the full (zoomed) content width,
  // chosen so anchorMs stays at anchorViewportFrac of the visible width.
  function timelineZoomAround(zoom, durationMs, anchorMs, anchorViewportFrac) {
    const z = normalizeTimelineZoom(zoom);
    const d = Math.max(1, durationMs || 1);
    const anchor = clamp(anchorMs || 0, 0, d);
    const frac = clamp(anchorViewportFrac == null ? 0.5 : anchorViewportFrac, 0, 1);
    // content width = z viewport widths; anchor content-x frac = anchor/d.
    // scrollLeft frac of content = anchor/d - frac/z, clamped to scrollable range.
    const maxScroll = Math.max(0, 1 - 1 / z);
    return { zoom: z, scrollFrac: clamp(anchor / d - frac / z, 0, maxScroll) };
  }
  function timelineTimeAtX(xPx, contentWidthPx, durationMs) {
    if (!(contentWidthPx > 0)) return 0;
    return clamp((xPx / contentWidthPx) * Math.max(1, durationMs || 1), 0, Math.max(1, durationMs || 1));
  }
  function timelineXAtTime(tMs, contentWidthPx, durationMs) {
    return (clamp(tMs || 0, 0, Math.max(1, durationMs || 1)) / Math.max(1, durationMs || 1)) * Math.max(0, contentWidthPx || 0);
  }
  // Ruler tick interval: smallest step whose on-screen spacing >= ~64px.
  function rulerIntervalMs(durationMs, contentWidthPx) {
    const steps = [100, 250, 500, 1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000];
    const pxPerMs = contentWidthPx > 0 && durationMs > 0 ? contentWidthPx / durationMs : 0;
    for (const step of steps) if (step * pxPerMs >= 64) return step;
    return steps[steps.length - 1];
  }
  function normalizeLoopRange(range, trimStart, trimEnd, durationMs) {
    const d = Math.max(1, durationMs || 1);
    let a = range && isFinite(range.start) ? range.start : (trimStart || 0);
    let b = range && isFinite(range.end) ? range.end : (trimEnd == null ? d : trimEnd);
    a = clamp(Math.round(a), 0, d); b = clamp(Math.round(b), 0, d);
    if (b - a < 200) { // too small to loop: fall back to trim, then full clip
      a = clamp(Math.round(trimStart || 0), 0, d);
      b = clamp(Math.round(trimEnd == null ? d : trimEnd), 0, d);
    }
    if (b - a < 200) { a = 0; b = d; }
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }
  // Where playback goes when it reaches/passes the loop end.
  function loopWrapTime(tMs, range) {
    if (!range || tMs < range.end) return null;
    const len = Math.max(1, range.end - range.start);
    return range.start + ((tMs - range.start) % len);
  }
  function frameStepTime(tMs, frames, durationMs, fps) {
    const frameMs = 1000 / (fps > 0 ? fps : FRAME_FPS);
    const snapped = Math.round((tMs || 0) / frameMs) * frameMs + (frames || 0) * frameMs;
    return clamp(Math.round(snapped), 0, Math.max(0, durationMs || 0));
  }
  function formatTimecode(tMs, fps) {
    const f = fps > 0 ? fps : FRAME_FPS;
    const totalFrames = Math.max(0, Math.round((tMs || 0) / 1000 * f));
    const frames = totalFrames % f;
    const totalSec = Math.floor(totalFrames / f);
    const sec = totalSec % 60, min = Math.floor(totalSec / 60);
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
  }
  // Normalized center position {x,y} in 0..1, or null when unset/invalid.
  function normalizePosition(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (!isFinite(raw.x) || !isFinite(raw.y)) return null;
    return { x: clamp(raw.x, 0, 1), y: clamp(raw.y, 0, 1) };
  }
  // Snap a normalized coordinate to guide values within threshold.
  function snapPositionValue(v, guides, threshold) {
    let best = v, bestD = threshold == null ? 0.018 : threshold, guide = null;
    for (const g of guides || []) {
      const d = Math.abs(g - v);
      if (d <= bestD) { bestD = d; best = g; guide = g; }
    }
    return { value: best, guide };
  }
  function cameraErrorNote(err) {
    const name = err && err.name ? err.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError')
      return 'Camera permission denied — recording without the webcam bubble. Allow camera access in Windows/browser settings to use it.';
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError')
      return 'No camera found — recording without the webcam bubble.';
    if (name === 'NotReadableError' || name === 'TrackStartError')
      return 'Camera is busy in another app — recording without the webcam bubble.';
    return 'Camera unavailable — recording without the webcam bubble.';
  }


  return {
    clamp, lerp, easeInOut, buildZoomSegments, zoomAt, cropRect, decideCursorMode,
    smoothCursor, cursorAt, cursorStateAt, extractClicks,
    scoreClicks, adaptiveZoom, framingFocus, stagePoint, cursorSize, pressScale,
    clampTrim, exportDurationMs, waveformPeaks, MIN_TRIM_MS,
    speedAt, outputDurationMs, clampBlock, segmentVisibleAt, cameraSegmentAt,
    snapTime, splitSegment, cloneSnapshot, snapshotsEqual, clampBlockAgainstNeighbors,
    CURSOR_STYLES, CLICK_SOUND_STYLES, normalizeCursorPolish, cursorAlphaAt,
    clickSoundRecipe, clicksCrossed, outputTimeMs,
    TIMELINE_ZOOM_MIN, TIMELINE_ZOOM_MAX, FRAME_FPS, normalizeTimelineZoom,
    timelineZoomAround, timelineTimeAtX, timelineXAtTime, rulerIntervalMs,
    normalizeLoopRange, loopWrapTime, frameStepTime, formatTimecode,
    normalizePosition, snapPositionValue, cameraErrorNote,
    DEFAULTS,
  };
});
