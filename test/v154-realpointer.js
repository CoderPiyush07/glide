// Real-pointer regression v0.15.4:
//  1) Project menu items (New/Open/Save/Save As/Recent) must work on a
//     real mouse click, not only via Ctrl+N/O/S shortcuts.
//  2) Deleting a voiceover segment removes its AUDIO (preview element +
//     export graph) and its CAPTIONS (preview burn-in, panel, export).
// Electron sendInputEvent hit-testing, natural flows only.
// Usage: xvfb-run -a npx electron --no-sandbox test/v154-realpointer.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
app.disableHardwareAcceleration();
const ipcCalls = [];
for (const ch of ['glide:sources', 'glide:displays', 'glide:project-recent',
  'glide:autosave-read', 'glide:win-is-fullscreen', 'glide:win-is-maximized',
  'glide:exports-dir', 'glide:model-status', 'glide:autosave-write',
  'glide:autosave-clear', 'glide:confirm', 'glide:project-save',
  'glide:project-open', 'glide:project-open-path', 'glide:save-export'])
  ipcMain.handle(ch, (_e, arg) => {
    ipcCalls.push([ch, arg && arg.saveAs !== undefined ? { saveAs: arg.saveAs } : arg]);
    if (ch === 'glide:project-recent')
      return [{ path: '/tmp/Glide Projects/recent-one.glide', name: 'recent-one' }];
    if (ch === 'glide:project-save')
      return { saved: true, path: '/tmp/Glide Projects/test.glide',
        media: { file: null, camFile: null, audioFile: null, musicFile: null, voiceoverFiles: [] },
        recent: [{ path: '/tmp/Glide Projects/test.glide', name: 'test' }] };
    if (ch === 'glide:project-open' || ch === 'glide:project-open-path')
      return { ok: false, cancelled: true };
    if (ch === 'glide:confirm') return true;
    if (ch === 'glide:save-export')
      return { saved: true, path: '/tmp/Glide Exports/glide-16x9.webm', folder: '/tmp/Glide Exports' };
    if (ch === 'glide:autosave-write') return { ok: true, savedAt: Date.now() };
    if (ch.endsWith('recent') || ch.endsWith('sources') || ch.endsWith('displays')) return [];
    return { ok: false };
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass: !!pass, detail: detail || '' });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`);
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 840, show: true, frame: false,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true } });
  await win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
  await sleep(1200);
  const ev = (expr) => win.webContents.executeJavaScript(expr);
  const click = async (x, y) => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
    await sleep(40);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await sleep(70);
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    await sleep(320);
  };
  const key = async (code, mods = []) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers: mods });
    await sleep(50);
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers: mods });
    await sleep(320);
  };
  const rect = (sel, idx = 0) => ev(`(()=>{const e=document.querySelectorAll(${JSON.stringify(sel)})[${idx}];
    if(!e)return null;const r=e.getBoundingClientRect();
    return {x:r.x,y:r.y,w:r.width,h:r.height,disabled:e.disabled,cls:e.className,
      hit:(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)||{}).className||''}})()`);
  const clickSel = async (sel, idx = 0) => {
    const b = await rect(sel, idx);
    if (!b) throw new Error('missing ' + sel);
    await click(b.x + b.w / 2, b.y + b.h / 2);
    return b;
  };
  const status = () => ev(`document.getElementById('status').textContent`);
  const menuHidden = () => ev(`document.getElementById('projectMenu').classList.contains('hidden')`);
  const callsFor = (ch) => ipcCalls.filter((c) => c[0] === ch).length;

  // ---------- 1) Project menu real clicks ----------
  await clickSel('#projectBtn');
  check('menu opens on real click', !(await menuHidden()));
  const saveRect = await rect('[data-project-action="save"]');
  check('save item is topmost hit target', /menu-key|BUTTON|button/.test(saveRect.hit) || saveRect.hit === '',
    JSON.stringify(saveRect));
  await clickSel('[data-project-action="save"]');
  check('Save click runs save + menu closes + status',
    callsFor('glide:project-save') === 1 && await menuHidden() &&
    /Project saved/.test(await status()), await status());

  await clickSel('#projectBtn');
  await clickSel('[data-project-action="saveAs"]');
  const saveAsCall = ipcCalls.filter((c) => c[0] === 'glide:project-save').pop();
  check('Save As click runs saveAs + menu closes',
    callsFor('glide:project-save') === 2 && saveAsCall[1].saveAs === true &&
    await menuHidden() && /Project saved/.test(await status()), await status());

  await clickSel('#projectBtn');
  await clickSel('[data-project-action="open"]');
  check('Open click runs open dialog IPC + menu closes + status',
    callsFor('glide:project-open') === 1 && await menuHidden() &&
    /Open cancelled/.test(await status()), await status());

  await clickSel('#projectBtn');
  await sleep(200); // recent list refresh
  const recentRect = await rect('.recent-item');
  check('recent item rendered', !!recentRect, JSON.stringify(recentRect));
  if (recentRect) {
    await clickSel('.recent-item');
    check('Recent click opens that path + menu closes',
      callsFor('glide:project-open-path') === 1 && await menuHidden(), await status());
  }

  await clickSel('#projectBtn');
  await clickSel('[data-project-action="new"]');
  check('New click resets to demo + menu closes + status',
    await menuHidden() && /New project/.test(await status()) &&
    await ev(`window.__glide.state.voiceovers.length === 0`), await status());

  // screenshot: menu open
  await clickSel('#projectBtn');
  await sleep(250);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(__dirname, '..', 'screenshot-project-menu-v154.png'), img.toPNG());
  await key('Escape');
  await click(700, 300); // close menu if Escape did not

  // ---------- 2) Delete voiceover = audio + captions gone ----------
  await ev(`(async () => {
    const makeWav = (seconds, freq) => {
      const rate = 22050, n = Math.floor(rate * seconds);
      const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const wstr = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
      wstr(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); wstr(8, 'WAVEfmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
      v.setUint16(32, 2, true); v.setUint16(34, 16, true); wstr(36, 'data');
      v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++)
        v.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 12000), true);
      return new Blob([buf], { type: 'audio/wav' });
    };
    window.__makeWav154 = makeWav;
    const s = window.__glide.state;
    s.captionAuto = false; s.captionsOn = true;
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 220), 1000, 'Voiceover 1');
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 330), 6000, 'Voiceover 2');
    s.captionSegments = [
      { id: 0, start: 1000, end: 2900, text: 'first voiceover line' },
      { id: 1, start: 6000, end: 7900, text: 'second voiceover line' },
      { id: 2, start: 10000, end: 11500, text: 'clip speech line' },
    ];
    s.captionStale = false;
    window.__glide.renderCaptionSegList();
    window.__glide.seek(1900);
  })()`);
  await sleep(400);
  let st = await ev(`(()=>{const g=window.__glide,s=g.state;g.render(1900);
    return {vos:s.voiceovers.length,caps:s.captionSegments.map(c=>c.text),
    rect:!!g.lastCaptionRect,els:[...g.voiceEls.values()].map(e=>!!e.getAttribute('src'))}})()`);
  check('setup: 2 voiceovers + captions visible at first segment',
    st.vos === 2 && st.caps.length === 3 && st.rect, JSON.stringify(st));

  // select first voiceover block with real click, Delete key
  await clickSel('.audio-block.voiceover', 0);
  await key('Delete');
  await sleep(600);
  st = await ev(`(()=>{const g=window.__glide,s=g.state;g.render(1900);
    return {vos:s.voiceovers.map(v=>v.start),caps:s.captionSegments.map(c=>c.text),
    rect:!!g.lastCaptionRect,status:document.getElementById('status').textContent,
    panel:document.getElementById('captionSegList').textContent,
    els:[...g.voiceEls.entries()].map(([id,e])=>[id,!!e.getAttribute('src'),e.paused])}})()`);
  check('Delete key: voiceover segment gone, other kept',
    st.vos.length === 1 && st.vos[0] === 6000, JSON.stringify(st.vos));
  check('Delete key: its captions gone from state + panel, others kept',
    !st.caps.includes('first voiceover line') &&
    st.caps.includes('second voiceover line') &&
    st.caps.includes('clip speech line') &&
    !/first voiceover line/.test(st.panel), JSON.stringify(st.caps));
  check('Delete key: no caption burned at deleted range + status confirms',
    !st.rect && /caption/i.test(st.status), st.status);
  check('Delete key: preview audio element released',
    st.els.length === 1, JSON.stringify(st.els));

  // undo restores audio + captions
  await key('z', ['control']);
  await sleep(400);
  st = await ev(`(()=>{const g=window.__glide,s=g.state;g.render(1900);
    return {vos:s.voiceovers.length,caps:s.captionSegments.map(c=>c.text),rect:!!g.lastCaptionRect}})()`);
  check('Undo restores voiceover + its captions',
    st.vos === 2 && st.caps.includes('first voiceover line') && st.rect, JSON.stringify(st));

  // panel delete button path (Audio panel Delete)
  await ev(`document.querySelector('[data-rail="audio"]').click()`);
  await sleep(200);
  await clickSel('.audio-block.voiceover', 0);
  await ev(`document.getElementById('voiceDelete').scrollIntoView({block:'center'})`);
  await sleep(200);
  const vdRect = await rect('#voiceDelete');
  check('panel Delete button hit target is itself', vdRect && /chip/.test(vdRect.hit),
    JSON.stringify(vdRect));
  await clickSel('#voiceDelete');
  await sleep(600);
  st = await ev(`(()=>{const g=window.__glide,s=g.state;g.render(1900);
    return {vos:s.voiceovers.length,caps:s.captionSegments.map(c=>c.text),rect:!!g.lastCaptionRect}})()`);
  check('Panel Delete: voiceover + its captions gone',
    st.vos === 1 && !st.caps.includes('first voiceover line') && !st.rect, JSON.stringify(st));

  // delete the LAST voiceover too: no manual caption line may resurrect
  await clickSel('.audio-block.voiceover', 0);
  await key('Delete');
  await sleep(600);
  st = await ev(`(()=>{const g=window.__glide,s=g.state;g.render(6900);
    return {vos:s.voiceovers.length,caps:s.captionSegments.map(c=>c.text),rect:!!g.lastCaptionRect,
    els:g.voiceEls.size,status:document.getElementById('status').textContent}})()`);
  check('Last voiceover deleted: its captions gone, clip caption kept',
    st.vos === 0 && !st.caps.includes('second voiceover line') &&
    st.caps.includes('clip speech line') && !st.rect && st.els === 0, JSON.stringify(st));

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  app.exit(failed.length ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(2); });
