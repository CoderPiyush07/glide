// Real-pointer regression: split clip, delete RIGHT segment (Piyush's exact
// bug). Electron sendInputEvent hit-testing at 1280 + 1024, natural flows
// only — no programmatic seek/selection between click and Delete.
// Usage: xvfb-run -a npx electron --no-sandbox test/timeline-delete-v151.js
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
  results.push({ name, pass: !!pass, detail: detail || '' });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`);
};

async function run(width, shot) {
  const win = new BrowserWindow({ width, height: 840, show: true, frame: false,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true } });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await sleep(1100);
  const ev = (expr) => win.webContents.executeJavaScript(expr);
  const click = async (x, y) => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await sleep(70);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await sleep(230);
  };
  const key = async (code, mods = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers: mods });
    await sleep(50);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers: mods });
    await sleep(230);
  };
  const rect = (sel, idx = 0) => ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${idx}];
    if(!e)return null;const r=e.getBoundingClientRect();
    return {x:r.x,y:r.y,w:r.width,h:r.height,disabled:e.disabled,cls:e.className}})()`);
  const st = () => ev(`(()=>{const s=window.__glide.state;const lane=document.getElementById('timeline').getBoundingClientRect();
    return {time:Math.round(s.time),kind:s.selectedKind,selId:s.selectedClipSeg&&s.selectedClipSeg.id,
    segs:s.clipSegments.map(c=>[c.sourceStart,c.sourceEnd]),
    status:document.getElementById('status').textContent,
    blocks:[...document.querySelectorAll('.clip-block')].map(b=>({cls:b.className,wFrac:b.getBoundingClientRect().width/lane.width})),
    gap:!!document.querySelector('.clip-gap')}})()`);
  const clickBlock = async (idx, frac = 0.5) => {
    const b = await rect('.clip-block', idx);
    await click(b.x + b.w * frac, b.y + b.h / 2);
  };
  const clickBtn = async (sel) => { const b = await rect(sel); await click(b.x + b.w / 2, b.y + b.h / 2); };
  const reset = async () => { await ev(`window.__glide.resetTimeline()`); await sleep(260); };
  const splitMiddle = async () => { await clickBlock(0); await clickBtn('#splitBtn'); };

  // A: click middle -> Split -> click RIGHT -> Delete key
  await splitMiddle();
  let s = await st();
  check(`[${width}] A split into 2`, s.segs.length === 2, JSON.stringify(s.segs));
  await clickBlock(1);
  s = await st();
  check(`[${width}] A right segment visibly selected`, s.kind === 'clip' &&
    s.blocks[1] && /sel/.test(s.blocks[1].cls), JSON.stringify(s.blocks));
  await key('Delete');
  s = await st();
  check(`[${width}] A Delete key removes right segment`, s.segs.length === 1 &&
    s.segs[0][1] === 7000, JSON.stringify(s.segs) + ' ' + s.status);
  check(`[${width}] A remaining block stays half width + gap shown`,
    s.blocks.length === 1 && s.blocks[0].wFrac < 0.6 && s.gap,
    JSON.stringify(s.blocks) + ' gap=' + s.gap);
  check(`[${width}] A playhead moved out of deleted footage + status count`,
    s.time < 7000 && /1 segment left/.test(s.status), `time=${s.time} ${s.status}`);
  if (shot) {
    await sleep(400);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, '..', 'screenshot-delete-right-v151.png'), img.toPNG());
  }
  await key('z', ['control']);
  s = await st();
  check(`[${width}] A Ctrl+Z undo restores deleted segment`, s.segs.length === 2,
    JSON.stringify(s.segs));

  // B: Delete BUTTON
  await reset(); await splitMiddle(); await clickBlock(1); await clickBtn('#delBtn');
  s = await st();
  check(`[${width}] B Delete button removes right segment`,
    s.segs.length === 1 && s.segs[0][1] === 7000, JSON.stringify(s.segs));

  // C: Delete key immediately after split (right auto-selected, no click)
  await reset(); await splitMiddle(); await key('Delete');
  s = await st();
  check(`[${width}] C Delete right after Split removes right half`,
    s.segs.length === 1 && s.segs[0][1] === 7000, JSON.stringify(s.segs));

  // D: no selection at all -> Delete key still acts on segment under playhead
  await reset(); await splitMiddle(); await clickBlock(1);
  await ev(`(()=>{const s=window.__glide.state;s.selectedKind=null;s.selectedClipSeg=null;})()`);
  await key('Delete');
  s = await st();
  check(`[${width}] D Delete key with no selection deletes segment under playhead`,
    s.segs.length === 1 && s.segs[0][1] === 7000, JSON.stringify(s.segs) + ' ' + s.status);

  // E: delete LEFT segment
  await reset(); await splitMiddle(); await clickBlock(0); await key('Delete');
  s = await st();
  check(`[${width}] E Delete left segment, right remains half width`,
    s.segs.length === 1 && s.segs[0][0] === 7000 && s.blocks[0].wFrac < 0.6 && s.gap,
    JSON.stringify(s.segs) + ' ' + JSON.stringify(s.blocks));

  // F: duplicate right (Ctrl+D), click duplicate, delete it
  await reset(); await splitMiddle(); await clickBlock(1);
  await key('d', ['control']);
  s = await st();
  check(`[${width}] F Ctrl+D duplicates right segment`, s.segs.length === 3,
    JSON.stringify(s.segs));
  await clickBlock(2); await key('Delete');
  s = await st();
  check(`[${width}] F Delete duplicate leaves 2`, s.segs.length === 2,
    JSON.stringify(s.segs));

  // G: reorder by drag, then delete the moved segment
  await reset(); await splitMiddle();
  const b0 = await rect('.clip-block', 0);
  const x0 = b0.x + b0.w / 2, y0 = b0.y + b0.h / 2;
  win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x0), y: Math.round(y0), button: 'left', clickCount: 1 });
  for (let i = 1; i <= 10; i++) {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x0 + b0.w * 0.9 * i / 10), y: Math.round(y0), button: 'left' });
    await sleep(30);
  }
  win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x0 + b0.w * 0.9), y: Math.round(y0), button: 'left', clickCount: 1 });
  await sleep(260);
  s = await st();
  check(`[${width}] G drag reorders segments`, s.segs.length === 2 && s.segs[0][0] === 7000,
    JSON.stringify(s.segs));
  await clickBlock(1); await key('Delete');
  s = await st();
  check(`[${width}] G Delete after reorder removes clicked segment`,
    s.segs.length === 1 && s.segs[0][0] === 7000, JSON.stringify(s.segs) + ' ' + s.status);

  win.close();
}
app.whenReady().then(async () => {
  await run(1280, true);
  await run(1024, false);
  const passed = results.filter((r) => r.pass).length;
  console.log(`DELETE_REGRESSION ${passed}/${results.length} passed`);
  app.exit(passed === results.length ? 0 : 1);
});
setTimeout(() => { console.error('timeout'); app.exit(3); }, 120000);
