// Built-in demo recording: synthetic screen + cursor path + clicks,
// so zoom feel can be judged instantly without recording anything.
(function () {
  'use strict';
  const W = 1920, H = 1080, DURATION = 14000;

  // Cursor keyframes [t, x, y] normalized. Clicks land on UI targets.
  const KEYS = [
    [0, 0.50, 0.55], [1400, 0.42, 0.44], [2600, 0.52, 0.57], // -> Valhalla card
    [3400, 0.52, 0.57], [4800, 0.40, 0.425], [5600, 0.40, 0.425], // -> search box
    [7200, 0.66, 0.68], [8200, 0.795, 0.815], [9000, 0.795, 0.815], // -> Export btn
    [10800, 0.50, 0.60], [12200, 0.50, 0.60], [14000, 0.55, 0.66],
  ];
  const CLICKS = [
    { t: 2750, x: 0.52, y: 0.57 },
    { t: 5750, x: 0.40, y: 0.425 },
    { t: 8350, x: 0.795, y: 0.815 },
    { t: 12350, x: 0.50, y: 0.60 },
  ];

  function ease(t) { return t * t * (3 - 2 * t); }
  function posAt(t) {
    if (t <= KEYS[0][0]) return { x: KEYS[0][1], y: KEYS[0][2] };
    for (let i = 1; i < KEYS.length; i++) {
      if (t <= KEYS[i][0]) {
        const [t0, x0, y0] = KEYS[i - 1], [t1, x1, y1] = KEYS[i];
        const k = ease((t - t0) / Math.max(1, t1 - t0));
        return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k };
      }
    }
    const last = KEYS[KEYS.length - 1];
    return { x: last[1], y: last[2] };
  }

  // 60Hz samples with a little hand jitter, so smoothing has something to do.
  function samples() {
    const out = [];
    let seed = 42;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
    for (let t = 0; t <= DURATION; t += 16) {
      const p = posAt(t);
      const moving = Math.hypot(posAt(t + 50).x - p.x, posAt(t + 50).y - p.y) > 0.002;
      const j = moving ? 0.0016 : 0.0006;
      out.push({ t, x: p.x + rnd() * j, y: p.y + rnd() * j });
    }
    return out;
  }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  // Draw the fake desktop/app at time t into ctx sized w x h.
  function draw(ctx, w, h, t) {
    const sx = w / W, sy = h / H;
    ctx.save();
    ctx.scale(sx, sy);
    // desktop
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#e8e4f5'); g.addColorStop(1, '#dfe9f2');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // app window
    ctx.shadowColor = 'rgba(20,16,40,.25)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24;
    ctx.fillStyle = '#ffffff'; rr(ctx, 300, 130, 1320, 820, 28); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    // title bar dots
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(352 + i * 34, 178, 10, 0, 7); ctx.fill();
    });
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 26px Manrope, sans-serif';
    ctx.fillText('Ableton Live — my new beat', 480, 188);
    // headline
    ctx.fillStyle = '#0a0a0b';
    ctx.font = '800 64px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Find any plugin', 380, 300);
    ctx.fillText('in 2 seconds.', 380, 372);
    // search box (click 2 target ~0.40,0.30 -> 768,324)... place box under headline
    const searching = t > 5750;
    ctx.fillStyle = searching ? '#f4f2ff' : '#f4f4f5';
    rr(ctx, 380, 420, 760, 76, 18); ctx.fill();
    if (searching) { ctx.strokeStyle = '#7c6cff'; ctx.lineWidth = 3; rr(ctx, 380, 420, 760, 76, 18); ctx.stroke(); }
    ctx.fillStyle = searching ? '#27272a' : '#a1a1aa';
    ctx.font = '600 32px Manrope, sans-serif';
    const typed = searching ? 'valhalla'.slice(0, Math.min(8, Math.floor((t - 5900) / 160))) : 'Search plugins…';
    ctx.fillText(typed + (searching && t < 7600 ? '|' : ''), 416, 470);
    // plugin cards (Valhalla card center ~0.615,0.475 -> 1181,513)
    const cards = [
      { name: 'Serum 2', sub: 'Synth', x: 380 },
      { name: 'Valhalla', sub: 'Reverb', x: 830 },
      { name: 'Pro-Q 4', sub: 'EQ', x: 1280 },
    ];
    cards.forEach((c, i) => {
      const active = i === 1 && t > 2750;
      ctx.fillStyle = active ? '#0a0a0b' : '#f4f4f5';
      rr(ctx, c.x, 540, 340, 150, 20); ctx.fill();
      ctx.fillStyle = active ? '#ffffff' : '#0a0a0b';
      ctx.font = '700 36px Manrope, sans-serif';
      ctx.fillText(c.name, c.x + 32, 606);
      ctx.fillStyle = active ? '#c9c9d1' : '#a1a1aa';
      ctx.font = '500 27px Manrope, sans-serif';
      ctx.fillText(c.sub, c.x + 32, 650);
    });
    // timeline strip
    ctx.fillStyle = '#f4f4f5'; rr(ctx, 380, 740, 1160, 64, 14); ctx.fill();
    ctx.fillStyle = '#d9d2ff';
    const prog = Math.min(1, Math.max(0, (t - 8350) / 3200));
    if (t > 8350) { rr(ctx, 380, 740, 1160 * prog, 64, 14); ctx.fill(); }
    ctx.fillStyle = '#71717a'; ctx.font = '500 25px Manrope, sans-serif';
    ctx.fillText(t > 11550 ? 'Exported  reel-final.mp4' : t > 8350 ? 'Exporting…' : 'Ctrl + Shift + Space', 404, 782);
    // Export button (target 0.795,0.815 -> 1526,880)
    ctx.fillStyle = '#0a0a0b'; rr(ctx, 1420, 838, 212, 84, 42); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '700 31px Manrope, sans-serif';
    ctx.textAlign = 'center'; ctx.fillText('Export', 1526, 892); ctx.textAlign = 'left';
    ctx.restore();
  }

  window.GlideDemo = { W, H, DURATION, CLICKS, samples, draw };
})();
