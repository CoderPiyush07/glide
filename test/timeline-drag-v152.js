// Real-pointer regression v0.15.2: blank deleted lane, live drag
// (block tracks pointer + frame times), playhead head-only scrub,
// clip-edge drag visual. Electron sendInputEvent at 1280px.
// Usage: xvfb-run -a npx electron --no-sandbox test/timeline-drag-v152.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
app.disableHardwareAcceleration();
for (const ch of ['glide:sources', 'glide:displays', 'glide:project-recent',
  'glide:autosave-read', 'glide:win-is-fullscreen', 'glide:win-is-maximized',
  'glide:exports-dir', 'glide:model-status', 'glide:autosave-write', 'glide:confirm'])
  ipcMain.handle(ch, () => (ch.endsWith('recent') || ch.endsWith('sources') ||
    ch.endsWith('displays')) ? [] : { ok: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`);
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 900, show: true, frame: false,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true } });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await sleep(1300);
  const ev = (expr) => win.webContents.executeJavaScript(expr);
  const mouse = (type, x, y) => win.webContents.sendInputEvent(
    { type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
  const click = async (x, y) => { mouse('mouseMove', x, y); mouse('mouseDown', x, y);
    await sleep(70); mouse('mouseUp', x, y); await sleep(260); };
  const drag = async (x0, y0, x1, y1, steps = 14, stepMs = 22, sample) => {
    mouse('mouseMove', x0, y0); mouse('mouseDown', x0, y0); await sleep(60);
    for (let i = 1; i <= steps; i++) {
      const x = x0 + (x1 - x0) * i / steps, y = y0 + (y1 - y0) * i / steps;
      mouse('mouseMove', x, y); await sleep(stepMs);
      if (sample) await sample(x, y, i);
    }
    mouse('mouseUp', x1, y1); await sleep(300);
  };
  const rect = (sel, idx = 0) => ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${idx}];
    if(!e)return null;const r=e.getBoundingClientRect();
    return {x:r.x,y:r.y,w:r.width,h:r.height}})()`);
  const st = () => ev(`(()=>{const s=window.__glide.state;return {
    time:Math.round(s.time),segs:s.clipSegments.map(c=>[c.sourceStart,c.sourceEnd]),
    status:document.getElementById('status').textContent}})()`);

  // --- 1. blank deleted lane ---
  const tl = await rect('#timeline');
  await click(tl.x + tl.w * 0.5, tl.y + tl.h * 0.72);
  const split = await rect('#splitBtn');
  await click(split.x + split.w / 2, split.y + split.h / 2);
  let s = await st();
  check('split into 2', s.segs.length === 2, JSON.stringify(s.segs));
  const right = await rect('.clip-block', 1);
  await click(right.x + right.w / 2, right.y + right.h / 2);
  const del = await rect('#delBtn');
  await click(del.x + del.w / 2, del.y + del.h / 2);
  s = await st();
  const gap = await ev(`(()=>{const g=document.querySelector('.clip-gap');if(!g)return null;
    const cs=getComputedStyle(g);return {text:g.textContent,bg:cs.backgroundColor,
    img:cs.backgroundImage,border:cs.borderTopWidth}})()`);
  check('right segment deleted', s.segs.length === 1 && s.segs[0][1] === 7000, JSON.stringify(s.segs));
  check('deleted area totally blank (no text/hatch/border)',
    gap && gap.text === '' && gap.img === 'none' && gap.border === '0px',
    JSON.stringify(gap));
  await ev(`window.__glide.resetTimeline()`); await sleep(300);

  // --- 2. live drag: zoom block tracks pointer, frame times ---
  const sampleFrames = async (fn) => {
    await ev(`(()=>{window.__frames=[];window.__sampling=true;
      const loop=(t)=>{if(window.__sampling){window.__frames.push(t);requestAnimationFrame(loop);}};
      requestAnimationFrame(loop);})()`);
    await fn();
    return ev(`(()=>{window.__sampling=false;const f=window.__frames;
      const d=[];for(let i=1;i<f.length;i++)d.push(f[i]-f[i-1]);
      d.sort((a,b)=>a-b);return {n:d.length,avg:d.reduce((a,b)=>a+b,0)/Math.max(1,d.length),
      p95:d[Math.floor(d.length*0.95)]||0,max:d[d.length-1]||0}})()`);
  };
  const baseline = await sampleFrames(async () => { await sleep(700); });
  const zb = await rect('.zoom-block', 0);
  const samples = [];
  await drag(zb.x + zb.w / 2, zb.y + zb.h / 2, zb.x + zb.w / 2 - 90, zb.y + zb.h / 2,
    12, 26, async (x) => {
      const r = await rect('.zoom-block', 0);
      if (r) samples.push(Math.abs((r.x + r.w / 2) - x));
    });
  const maxErr = Math.max(...samples.slice(2));
  check('zoom block follows pointer 1:1 during drag (err < 26px, snap slack)',
    samples.length > 8 && maxErr < 26, `samples=${samples.length} maxErr=${maxErr.toFixed(1)}px`);
  s = await st();
  check('zoom drag committed on drop', /Zoom moved/.test(s.status), s.status);
  await ev(`window.__glide.resetTimeline()`); await sleep(300);
  const zb2 = await rect('.zoom-block', 0);
  const frames = await sampleFrames(async () => {
    await drag(zb2.x + zb2.w / 2, zb2.y + zb2.h / 2, zb2.x + zb2.w / 2 - 90, zb2.y + zb2.h / 2, 16, 24);
  });
  check('drag frame times no worse than idle baseline (headless pacing)',
    frames.p95 <= Math.max(50, baseline.p95 * 1.6),
    `baseline avg=${baseline.avg.toFixed(1)}ms p95=${baseline.p95.toFixed(1)}ms | drag n=${frames.n} avg=${frames.avg.toFixed(1)}ms p95=${frames.p95.toFixed(1)}ms max=${frames.max.toFixed(1)}ms`);
  await ev(`window.__glide.resetTimeline()`); await sleep(300);

  // --- 3. clip right-edge drag: width follows grip before drop ---
  const tlE = await rect('#timeline');
  await click(tlE.x + tlE.w * 0.5, tlE.y + tlE.h * 0.72);
  const spE = await rect('#splitBtn');
  await click(spE.x + spE.w / 2, spE.y + spE.h / 2);
  const cb0 = await rect('.clip-block', 0);
  await click(cb0.x + cb0.w / 2, cb0.y + cb0.h / 2); // select -> edge on top
  const cb = await rect('.clip-block', 0);
  let midW = 0;
  await drag(cb.x + cb.w - 6, cb.y + cb.h / 2, cb.x + cb.w - 96, cb.y + cb.h / 2,
    10, 22, async (x, y, i) => {
      if (i === 6) { const r = await rect('.clip-block', 0); midW = r ? r.w : 0; }
    });
  check('clip edge drag shrinks block live (before drop)',
    midW > 0 && midW < cb.w - 30, `origW=${cb.w.toFixed(0)} midDragW=${midW.toFixed(0)}`);
  await ev(`window.__glide.resetTimeline()`); await sleep(300);

  // --- 4. playhead head only ---
  const ruler = await rect('#ruler');
  const tl2 = await rect('#timeline');
  await click(tl2.x + tl2.w * 0.25, ruler.y + ruler.h / 2);
  s = await st();
  check('ruler click seeks (~25%)', Math.abs(s.time - 3500) < 700, `time=${s.time}`);
  // drag across ruler: must NOT scrub
  await drag(tl2.x + tl2.w * 0.38, ruler.y + ruler.h / 2,
    tl2.x + tl2.w * 0.75, ruler.y + ruler.h / 2, 12, 20);
  s = await st();
  check('dragging ruler does not move playhead', Math.abs(s.time - 3500) < 700, `time=${s.time}`);
  // drag across clip head: must NOT scrub
  await drag(tl2.x + tl2.w * 0.3, tl2.y + 9, tl2.x + tl2.w * 0.8, tl2.y + 9, 12, 20);
  s = await st();
  check('dragging clip head does not move playhead', Math.abs(s.time - 3500) < 700, `time=${s.time}`);
  // drag the head itself: scrubs
  const head = await rect('#playheadHandle');
  check('playhead head hit area >= 22px', head && head.w >= 22 && head.h >= 22,
    head ? `${head.w}x${head.h}` : 'missing');
  await drag(head.x + head.w / 2, head.y + head.h / 2,
    tl2.x + tl2.w * 0.75, head.y + head.h / 2, 14, 22);
  s = await st();
  check('dragging playhead head scrubs to ~75%', Math.abs(s.time - 10500) < 900, `time=${s.time}`);
  // plain click on clip head still seeks
  await click(tl2.x + tl2.w * 0.4, tl2.y + 9);
  s = await st();
  check('clip head click seeks (~40%)', Math.abs(s.time - 5600) < 800, `time=${s.time}`);

  // --- screenshots: full + clip-bar close-up (split, right deleted = blank) ---
  await ev(`window.__glide.resetTimeline()`); await sleep(250);
  const tl3 = await rect('#timeline');
  await click(tl3.x + tl3.w * 0.5, tl3.y + tl3.h * 0.72);
  const sp2 = await rect('#splitBtn');
  await click(sp2.x + sp2.w / 2, sp2.y + sp2.h / 2);
  const r2 = await rect('.clip-block', 1);
  await click(r2.x + r2.w / 2, r2.y + r2.h / 2);
  const d2 = await rect('#delBtn');
  await click(d2.x + d2.w / 2, d2.y + d2.h / 2);
  await ev(`window.__glide.seek(3200)`); await sleep(450);
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-timeline-v152.png'),
    (await win.webContents.capturePage()).toPNG());
  const area = await rect('#timelineArea');
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-clipbar-v152.png'),
    (await win.webContents.capturePage({ x: Math.max(0, area.x - 4),
      y: Math.max(0, area.y - 4), width: Math.min(1280, area.w + 8),
      height: area.h + 8 })).toPNG());
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  app.exit(failed.length ? 1 : 0);
});
setTimeout(() => app.exit(3), 90000);
