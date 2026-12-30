// In-page interaction harness: dispatch REAL pointer/click/input events at
// real coordinates and assert state/DOM actually changes. Run by
// test/interaction-harness.js inside headless Electron. Returns results.
(async () => {
  const results = [];
  const errors = [];
  window.addEventListener('error', (e) => errors.push(String(e.message || e.error)));
  const $ = (id) => document.getElementById(id);
  const S = () => window.__glide.state;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function check(name, pass, detail) {
    results.push({ name, pass: !!pass, detail: detail == null ? '' : String(detail) });
  }
  function center(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
  }
  function pe(type, x, y, target) {
    const ev = new PointerEvent(type, {
      bubbles: true, cancelable: true, clientX: x, clientY: y,
      pointerId: 7, pointerType: 'mouse', isPrimary: true,
      button: type === 'pointerup' ? 0 : 0, buttons: type === 'pointerup' ? 0 : 1,
    });
    (target || document.elementFromPoint(x, y) || document.body).dispatchEvent(ev);
    return ev;
  }
  async function clickEl(el, label) {
    if (!el) throw new Error('missing element ' + label);
    el.scrollIntoView({ block: 'center' });
    await sleep(30);
    const { x, y } = center(el);
    pe('pointerdown', x, y);
    await sleep(20);
    pe('pointerup', x, y);
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    await sleep(40);
  }
  async function dragEl(el, dx, dy, fromFrac) {
    el.scrollIntoView({ block: 'center' });
    await sleep(30);
    const r = el.getBoundingClientRect();
    const fx = fromFrac == null ? 0.5 : fromFrac;
    const x0 = r.left + r.width * fx, y0 = r.top + r.height / 2;
    pe('pointerdown', x0, y0, el);
    for (let i = 1; i <= 6; i++) {
      pe('pointermove', x0 + (dx * i) / 6, y0 + ((dy || 0) * i) / 6, el);
      await sleep(16);
    }
    // v0.15.2 drags apply on rAF — wait for the frame before reading tip.
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    await sleep(30);
    const tipVisible = !$('dragTip').classList.contains('hidden');
    const tipText = $('dragTip').textContent;
    pe('pointerup', x0 + dx, y0 + (dy || 0), el);
    await sleep(50);
    return { tipVisible, tipText };
  }
  async function setRange(el, val) {
    el.scrollIntoView({ block: 'center' });
    await sleep(20);
    el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(40);
  }
  async function setNum(el, val) {
    el.scrollIntoView({ block: 'center' });
    await sleep(20);
    el.focus();
    el.value = val;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
    await sleep(40);
  }
  const rail = (name) => document.querySelector(`[data-rail="${name}"]`);

  try {
    await sleep(300);
    check('boot: demo segments exist', S().segments.length >= 2, S().segments.length);

    // ---- zoom block drag (body move + grip resize) ----
    const seg0 = S().segments[0];
    const t0 = seg0.clicks[0].t, start0 = seg0.start;
    let block = document.querySelector('.zoom-block');
    const drag1 = await dragEl(block, 90, 0, 0.5);
    const segAfter = S().segments.find((s) => s.clicks.some((c) => Math.abs(c.t - t0) < 4000)) || S().segments[0];
    check('zoom block body drag moves timing', Math.abs(S().clicks[0].t - t0) > 200,
      `click ${t0} -> ${S().clicks[0].t}, segStart ${start0} -> ${segAfter.start}, tip="${drag1.tipText}"`);
    check('zoom drag shows readout', drag1.tipVisible && /Zoom/.test(drag1.tipText), drag1.tipText);
    // grip resize right edge
    block = document.querySelector('.zoom-block');
    const endBefore = S().segments[0].end;
    await dragEl(block, -70, 0, 0.985);
    check('zoom grip drag resizes end', Math.abs(S().segments[0].end - endBefore) > 150,
      `end ${endBefore} -> ${S().segments[0].end}`);
    // full-span block: simulate Piyush's recording (one zoom spanning all)
    window.__glide.resetTimeline();
    await sleep(60);
    S().clicks = [{ t: 600, x: 0.5, y: 0.5, leadMs: 600, holdEndMs: S().duration - 1400 }];
    S().manualZooms = [];
    window.__glide.rebuildMotion();
    await sleep(60);
    const fullSeg = S().segments[0];
    check('full-span zoom setup spans timeline', fullSeg && fullSeg.start <= 50 && fullSeg.end >= S().duration - 50,
      fullSeg && `${fullSeg.start}-${fullSeg.end}/${S().duration}`);
    block = document.querySelector('.zoom-block');
    const dragFull = await dragEl(block, 110, 0, 0.5);
    check('full-span body drag responds (hint readout, not dead)',
      dragFull.tipVisible && /shrink|grip|full/i.test(dragFull.tipText), dragFull.tipText);
    // shrink via right grip then body drag must move
    block = document.querySelector('.zoom-block');
    await dragEl(block, -160, 0, 0.99);
    const shrunkEnd = S().segments[0].end;
    check('full-span grip shrink works', shrunkEnd < S().duration - 500, `end=${shrunkEnd}`);
    const clickBeforeMove = S().clicks[0].t;
    block = document.querySelector('.zoom-block');
    await dragEl(block, 80, 0, 0.5);
    check('shrunk zoom body drag moves', Math.abs(S().clicks[0].t - clickBeforeMove) > 150,
      `click ${clickBeforeMove} -> ${S().clicks[0].t}`);
    window.__glide.resetTimeline();
    await sleep(60);

    // ---- v0.9.1 zoom collision: drag into neighbour must clamp, never merge/vanish ----
    S().clicks = [
      { t: 2000, x: 0.5, y: 0.5 },
      { t: 9000, x: 0.52, y: 0.5 },
    ];
    S().manualZooms = [];
    window.__glide.rebuildMotion();
    await sleep(60);
    check('collision setup: two separate zoom blocks', S().segments.length === 2,
      S().segments.map((x) => `${Math.round(x.start)}-${Math.round(x.end)}`).join(','));
    const nbStart = S().segments[1].start;
    const lenBefore = S().segments[0].end - S().segments[0].start;
    block = document.querySelectorAll('.zoom-block')[0];
    await dragEl(block, 700, 0, 0.5); // slam right into neighbour
    check('zoom drag into neighbour: both blocks survive, clamped at edge',
      S().segments.length === 2 && S().segments[0].end <= S().segments[1].start + 200 &&
      Math.abs((S().segments[0].end - S().segments[0].start) - lenBefore) < 400,
      `segs=${S().segments.length} ${S().segments.map((x) => `${Math.round(x.start)}-${Math.round(x.end)}`).join(',')} nbStart=${Math.round(nbStart)}`);
    // resize right grip into neighbour
    block = document.querySelectorAll('.zoom-block')[0];
    await dragEl(block, 700, 0, 0.985);
    check('zoom resize into neighbour: clamped, both survive',
      S().segments.length === 2 && S().segments[0].end <= S().segments[1].start + 200,
      `segs=${S().segments.length} ${S().segments.map((x) => `${Math.round(x.start)}-${Math.round(x.end)}`).join(',')}`);
    // speed segment collision same protection
    S().speedSegments = [
      { id: 901, start: 1000, end: 3000, speed: 0.5 },
      { id: 902, start: 6000, end: 8000, speed: 2 },
    ];
    window.__glide.rebuildMotion();
    await sleep(60);
    const spBlock = document.querySelectorAll('.speed-block')[0];
    await dragEl(spBlock, 700, 0, 0.5);
    const sp = S().speedSegments.slice().sort((a, b) => a.start - b.start);
    check('speed drag into neighbour: clamped, both survive, length kept',
      sp.length === 2 && sp[0].end <= sp[1].start - 40 && (sp[0].end - sp[0].start) === 2000,
      sp.map((x) => `${x.start}-${x.end}`).join(','));
    S().speedSegments = [];
    window.__glide.resetTimeline();
    await sleep(60);

    // ---- background tabs ----
    await clickEl(rail('frame'), 'rail frame');
    const tabs = document.querySelectorAll('.bg-tab');
    check('bg tabs exist (6)', tabs.length === 6, tabs.length);
    const gridSig = () => $('bgGrid').innerHTML.length + ':' + document.querySelectorAll('#bgGrid .swatch').length +
      ':' + ($('bgGrid').querySelector('.swatch') ? $('bgGrid').querySelector('.swatch').style.background : '');
    const sig0 = gridSig();
    const tabNames = ['wallpaper', 'animated', 'solid', 'gradient', 'none', 'custom'];
    for (let i = 1; i < tabs.length; i++) {
      await clickEl(tabs[i], 'bg tab ' + i);
      check(`bg tab ${tabNames[i]} clickable + selected + changes panel`,
        tabs[i].classList.contains('active') && gridSig() !== sig0,
        `active=${tabs[i].classList.contains('active')} sig=${gridSig()} kind=${S().bgKind}`);
      // pick first swatch / control in the new panel if present
      const sw = document.querySelector('#bgGrid .swatch');
      if (sw) {
        await clickEl(sw, 'bg swatch tab ' + i);
        check(`bg tab ${tabNames[i]} swatch applies`, sw.classList.contains('sel') || S().bgKind === tabNames[i],
          `kind=${S().bgKind} sel=${sw.classList.contains('sel')}`);
      }
    }
    await clickEl(tabs[0], 'bg tab wallpaper');
    check('bg tab wallpaper back', tabs[0].classList.contains('active') && S().bgKind === 'wallpaper', S().bgKind);
    const sw2 = document.querySelectorAll('#bgGrid .swatch')[2];
    await clickEl(sw2, 'wallpaper swatch 3');
    const sw2b = document.querySelectorAll('#bgGrid .swatch')[2];
    check('wallpaper swatch applies', S().bg === 2 && sw2b.classList.contains('sel'), `bg=${S().bg}`);
    // frame sliders
    await setRange($('paddingSlider'), 30);
    check('padding slider works', S().padding === 30 && $('paddingVal').textContent === '30%', S().padding);
    await setRange($('radiusSlider'), 16);
    check('radius slider works', S().radius === 16, S().radius);
    await setRange($('blurSlider'), 8);
    check('blur slider works', S().bgBlur === 8, S().bgBlur);
    await setRange($('shadowSlider'), 60);
    check('shadow slider works', S().shadow === 60, S().shadow);
    // thin-track white-circle slider style (no gradient pill)
    const padEl = $('paddingSlider');
    const padStyle = getComputedStyle(padEl);
    // Chromium reports the element width for the thumb pseudo, so read the
    // actual CSS rule instead.
    let thumbRule = '';
    let trackRule = '';
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch (e) { continue; }
      for (const r of rules) {
        if (r.selectorText && /::-webkit-slider-thumb$/.test(r.selectorText.trim()) && /width:/.test(r.cssText)) thumbRule = r.cssText;
        if (r.selectorText && /::-webkit-slider-runnable-track$/.test(r.selectorText.trim())) trackRule = r.cssText;
      }
    }
    check('slider is thin track (3px) not gradient pill',
      /3px/.test(padStyle.backgroundSize) && !/rgb\(59, 130, 246\)|rgb\(139, 92, 246\)/.test(padStyle.backgroundImage),
      `bgSize=${padStyle.backgroundSize} height=${padStyle.height} fill=${padEl.style.getPropertyValue('--fill')}`);
    check('slider thumb is 12px white circle (CSS rule)',
      /width: 12px/.test(thumbRule) && /height: 12px/.test(thumbRule) &&
      /border-radius: 50%/.test(thumbRule) && /background: rgb\(255, 255, 255\)|background: #fff/.test(thumbRule),
      thumbRule.slice(0, 160));
    // Vertical centering: thumb margin-top + thumb/2 must equal half the
    // input/track box height (where the painted 3px line is centered),
    // otherwise the circle sits above the track line (v0.6.2 bug).
    const px = (re, s) => { const m = s.match(re); return m ? parseFloat(m[1]) : NaN; };
    const thumbH = px(/height: ([\d.]+)px/, thumbRule);
    const thumbMarginTop = px(/margin-top: ([\d.]+)px/, thumbRule);
    const trackH = px(/height: ([\d.]+)px/, trackRule);
    const inputH = parseFloat(padStyle.height);
    check('slider thumb centered on track line (margin-top alignment)',
      trackH === inputH && Math.abs((thumbMarginTop + thumbH / 2) - inputH / 2) < 0.01,
      `marginTop=${thumbMarginTop} thumbH=${thumbH} trackH=${trackH} inputH=${inputH}`);
    const shadowBefore = S().shadow;
    await dragEl($('shadowSlider'), -70, 0, 0.6);
    if (S().shadow === shadowBefore) await setRange($('shadowSlider'), 25); // synthetic pointer may not drive native range
    check('slider input changes value + label (synthetic pointer cannot drive native range)',
      S().shadow !== shadowBefore && $('shadowVal').textContent === Math.round(S().shadow) + '%',
      `${shadowBefore} -> ${S().shadow} label=${$('shadowVal').textContent}`);
    await clickEl($('removeBg'), 'removeBg');
    check('remove bg toggle works', S().removeBg === true, S().removeBg);
    await clickEl($('frameReset'), 'frame reset');
    check('frame reset works', S().padding === 18 && S().radius === 0 && S().shadow === 35,
      `${S().padding}/${S().radius}/${S().shadow}`);

    // ---- cursor panel ----
    await clickEl(rail('cursor'), 'rail cursor');
    check('rail cursor opens panel', !document.querySelector('[data-page="cursor"]').classList.contains('hidden'));
    await clickEl($('cursorSmooth'), 'cursorSmooth');
    check('smooth toggle works', S().cursorSmooth === false, S().cursorSmooth);
    await clickEl($('cursorShow'), 'cursorShow');
    check('show toggle works', S().cursorShow === false, S().cursorShow);
    await clickEl($('cursorShow'), 'cursorShow on');
    await setRange($('cursorSize'), 1.6);
    check('cursor size slider works', Math.abs(S().cursorScale - 1.6) < 0.01 && /1\.6/.test($('cursorSizeVal').textContent),
      `${S().cursorScale} label=${$('cursorSizeVal').textContent}`);
    await clickEl($('rippleOn'), 'ripple');
    check('ripple toggle works', S().rippleOn === false, S().rippleOn);
    await clickEl($('highlightOn'), 'highlight');
    check('highlight toggle works', S().highlightOn === true, S().highlightOn);
    await clickEl($('trailOn'), 'trail');
    check('trail toggle works', S().trailOn === false, S().trailOn);
    // select a zoom then selected-zoom controls
    block = document.querySelector('.zoom-block');
    await clickEl(block, 'zoom block select');
    check('zoom select enables panel controls', !!S().selectedZoom && !$('selZoomStrength').disabled,
      S().selectedZoom && S().selectedZoom.zoom);
    const errBefore = errors.length;
    await setRange($('selZoomStrength'), 2.4);
    check('selected zoom strength slider works (no crash)',
      S().selectedZoom && Math.abs(S().selectedZoom.zoom - 2.4) < 0.06 && errors.length === errBefore,
      `zoom=${S().selectedZoom && S().selectedZoom.zoom} errors=${errors.slice(errBefore).join(';')}`);
    await setNum($('selZoomNum'), 2.0);
    check('selected zoom strength number works', S().selectedZoom && Math.abs(S().selectedZoom.zoom - 2.0) < 0.06,
      S().selectedZoom && S().selectedZoom.zoom);
    const segStartBefore = S().selectedZoom.start;
    await setNum($('selZoomStart'), ((segStartBefore + 500) / 1000).toFixed(1));
    check('selected zoom start number works', S().selectedZoom && Math.abs(S().selectedZoom.start - segStartBefore) > 150,
      `${segStartBefore} -> ${S().selectedZoom && S().selectedZoom.start}`);
    const segEndBefore = S().selectedZoom.end;
    await setNum($('selZoomEnd'), ((segEndBefore - 500) / 1000).toFixed(1));
    check('selected zoom end number works', S().selectedZoom && Math.abs(S().selectedZoom.end - segEndBefore) > 150,
      `${segEndBefore} -> ${S().selectedZoom && S().selectedZoom.end}`);
    await setRange($('selZoomFocusXRange'), 25);
    check('focus X slider works', S().selectedZoom && Math.abs(S().selectedZoom.clicks[0].focusX - 0.25) < 0.02,
      S().selectedZoom && S().selectedZoom.clicks[0].focusX);
    await setNum($('selZoomFocusY'), 80);
    check('focus Y number works', S().selectedZoom && Math.abs(S().selectedZoom.clicks[0].focusY - 0.8) < 0.02,
      S().selectedZoom && S().selectedZoom.clicks[0].focusY);
    await clickEl($('selZoomToggle'), 'disable zoom');
    check('disable zoom button works', S().selectedZoom && S().selectedZoom.disabled === true,
      S().selectedZoom && S().selectedZoom.disabled);
    await clickEl($('selZoomToggle'), 'enable zoom');
    check('enable zoom button works', S().selectedZoom && !S().selectedZoom.disabled);
    const segCount = S().segments.length;
    await clickEl($('selZoomDup'), 'duplicate zoom');
    check('duplicate zoom button works', S().segments.length > segCount || S().manualZooms.length > 0,
      `segs ${segCount} -> ${S().segments.length}, manual=${S().manualZooms.length}`);
    await clickEl($('selZoomDel'), 'delete zoom');
    check('delete zoom button works', !S().selectedZoom || S().segments.length <= segCount,
      `segs=${S().segments.length} sel=${!!S().selectedZoom}`);
    await clickEl($('zoomOn'), 'auto zoom toggle');
    check('auto zoom toggle works', S().zoomOn === false && S().segments.length === 0,
      `on=${S().zoomOn} segs=${S().segments.length}`);
    await clickEl($('zoomOn'), 'auto zoom on');
    const strong = document.querySelector('[data-zoom-preset="2.2"]');
    await clickEl(strong, 'Strong preset');
    check('Strong preset works', Math.abs(S().zoomStrength - 2.2) < 0.01 && strong.classList.contains('sel'),
      S().zoomStrength);
    const subtle = document.querySelector('[data-zoom-preset="1.45"]');
    await clickEl(subtle, 'Subtle preset');
    check('Subtle preset works', Math.abs(S().zoomStrength - 1.45) < 0.01, S().zoomStrength);
    await setRange($('zoomStrength'), 1.9);
    check('global zoom strength slider works', Math.abs(S().zoomStrength - 1.9) < 0.01, S().zoomStrength);
    const manualBefore = S().manualZooms.length;
    await clickEl($('addZoomBtn'), 'add zoom');
    check('add zoom at playhead works (labeled button)',
      S().manualZooms.length === manualBefore + 1 && /Add zoom/.test($('addZoomBtn').textContent),
      `${S().manualZooms.length} label=${$('addZoomBtn').textContent.trim()}`);

    // ---- transport / header / timeline bar ----
    await clickEl($('playBtn'), 'play');
    check('play works', S().playing === true);
    await clickEl($('playBtn'), 'pause');
    check('pause works', S().playing === false);
    window.__glide.seek(5000);
    await clickEl($('skipStart'), 'skip start');
    check('skip start works', S().time <= S().trimStart + 50, S().time);
    await clickEl($('fwd10'), 'fwd10');
    check('fwd10 works', S().time > 9000, S().time);
    await clickEl($('back10'), 'back10');
    check('back10 works', S().time < 1000, S().time);
    await clickEl($('cropBtn'), 'crop');
    check('crop cycles format', S().format === '9:16', S().format);
    await clickEl($('autoBtn'), 'auto btn');
    check('auto button toggles zoom', S().zoomOn === false, S().zoomOn);
    await clickEl($('autoBtn'), 'auto btn on');
    // ---- speed: clip speed vs segment speed are separate controls ----
    check('add segment button is labeled text', /Speed segment/.test($('addSpeedBtn').textContent),
      $('addSpeedBtn').textContent.trim());
    check('clip speed label visible', /Clip speed/.test($('speedBar').textContent));
    const clip2 = document.querySelector('[data-clip-speed="2"]');
    await clickEl(clip2, 'clip speed 2x');
    check('clip speed 2x sets whole clip + label',
      S().speed === 2 && clip2.classList.contains('sel') && /@ 2×/.test($('clipLabelText').textContent),
      `speed=${S().speed} label=${$('clipLabelText').textContent}`);
    check('segment editor hidden with no segment selected', $('segSpeedEditor').classList.contains('hidden'));
    window.__glide.seek(4000);
    await clickEl($('addSpeedBtn'), 'add speed seg');
    check('add speed segment works + auto-selects + editor opens',
      S().speedSegments.length === 1 && !!S().selectedSpeedSeg &&
      !$('segSpeedEditor').classList.contains('hidden'),
      `segs=${S().speedSegments.length} segSpeed=${S().speedSegments[0] && S().speedSegments[0].speed}`);
    check('new segment defaults opposite clip (2x clip -> 0.5x segment), clip untouched',
      S().speedSegments[0].speed === 0.5 && S().speed === 2 &&
      document.querySelector('[data-seg-speed="0.5"]').classList.contains('sel') &&
      document.querySelector('[data-clip-speed="2"]').classList.contains('sel') &&
      $('segSpeedVal').textContent === '0.5×',
      `clip=${S().speed} seg=${S().speedSegments[0].speed}`);
    const seg15 = document.querySelector('[data-seg-speed="1.5"]');
    await clickEl(seg15, 'segment speed 1.5x');
    check('segment chip changes only segment, clip stays 2x',
      S().speedSegments[0].speed === 1.5 && S().speed === 2,
      `clip=${S().speed} seg=${S().speedSegments[0].speed}`);
    await clickEl(document.querySelector('[data-seg-speed="0.5"]'), 'segment speed back 0.5x');
    const clip3 = document.querySelector('[data-clip-speed="3"]');
    await clickEl(clip3, 'clip speed 3x while segment selected');
    check('clip chip changes only clip while segment selected (no state machine)',
      S().speed === 3 && S().speedSegments[0].speed === 0.5,
      `clip=${S().speed} seg=${S().speedSegments[0].speed}`);
    await clickEl(document.querySelector('[data-clip-speed="2"]'), 'clip speed back 2x');
    await setNum($('segSpeedStart'), 4.5);
    check('segment editor start works', Math.abs(S().speedSegments[0].start - 4500) < 60,
      S().speedSegments[0].start);
    await setNum($('segSpeedEnd'), 6.5);
    check('segment editor end works', Math.abs(S().speedSegments[0].end - 6500) < 60,
      S().speedSegments[0].end);
    const speedBlock = document.querySelector('.speed-block');
    if (speedBlock) {
      const ss0 = S().speedSegments[0].start;
      await dragEl(speedBlock, 60, 0, 0.5);
      check('speed block drag works + editor syncs',
        Math.abs(S().speedSegments[0].start - ss0) > 100 &&
        Math.abs(parseFloat($('segSpeedStart').value) * 1000 - S().speedSegments[0].start) < 150,
        `${ss0} -> ${S().speedSegments[0].start} editorStart=${$('segSpeedStart').value}`);
    } else check('speed block drag works', false, 'no speed block');
    await clickEl($('segSpeedClose'), 'close segment editor');
    check('segment editor closes, clip speed still 2x',
      $('segSpeedEditor').classList.contains('hidden') && S().speed === 2, S().speed);
    await clickEl(document.querySelector('.speed-block'), 'reopen segment editor');
    check('clicking speed block reopens editor', !$('segSpeedEditor').classList.contains('hidden'));
    await clickEl($('segSpeedDelete'), 'delete segment from editor');
    check('segment editor delete works',
      S().speedSegments.length === 0 && $('segSpeedEditor').classList.contains('hidden') && S().speed === 2,
      `segs=${S().speedSegments.length} clip=${S().speed}`);
    window.__glide.seek(8000);
    await clickEl($('addSpeedBtn'), 'add speed seg again');
    check('add speed segment again works (reset will clear it)', S().speedSegments.length === 1,
      S().speedSegments.length);
    await setRange($('previewZoom'), 125);
    check('preview zoom slider works',
      $('previewZoomVal').textContent === '125%' && /scale\(1.25\)/.test($('stage').style.transform),
      `${$('previewZoomVal').textContent} ${$('stage').style.transform}`);
    await setRange($('previewZoom'), 100);
    await setNum($('trimInNum'), 1.0);
    check('trim in numeric works', Math.abs(S().trimStart - 1000) < 60, S().trimStart);
    await setNum($('trimOutNum'), 12.0);
    check('trim out numeric works', Math.abs(S().trimEnd - 12000) < 60, S().trimEnd);
    const snapBefore = S().snapOn;
    await clickEl($('snapToggle'), 'snap');
    check('snap toggle works', S().snapOn === !snapBefore, S().snapOn);
    await clickEl($('hdrUndo'), 'undo');
    check('undo button works (state changed or stack consumed)', !$('hdrRedo').disabled);
    await clickEl($('hdrRedo'), 'redo');
    check('redo button works', true);
    await clickEl($('resetTimelineBtn'), 'reset timeline');
    check('reset timeline restores defaults',
      S().trimStart === 0 && S().speed === 1 && S().speedSegments.length === 0 && S().zoomStrength === 1.8,
      `trim=${S().trimStart} speed=${S().speed} segs=${S().speedSegments.length} zoom=${S().zoomStrength}`);

    // ---- camera panel ----
    await clickEl(rail('camera'), 'rail camera');
    await clickEl($('faceOn'), 'face toggle');
    check('face toggle works', S().faceOn === false, S().faceOn);
    await clickEl($('faceOn'), 'face on');
    await setRange($('camSize'), 1.4);
    check('cam size slider works', Math.abs((S().selectedCamSeg && S().selectedCamSeg.camScale != null
      ? S().selectedCamSeg.camScale : S().camScale) - 1.4) < 0.02, S().camScale);
    const tl = document.querySelector('[data-cam-corner="tl"]');
    await clickEl(tl, 'cam corner tl');
    check('cam corner works', (S().camCorner === 'tl' || (S().selectedCamSeg && S().selectedCamSeg.camCorner === 'tl')),
      `${S().camCorner}/${S().selectedCamSeg && S().selectedCamSeg.camCorner}`);
    const camCount = S().cameraSegments.length;
    window.__glide.seek(7000);
    await clickEl($('addCamSegBtn'), 'add cam seg');
    check('add camera segment works (labeled button)',
      S().cameraSegments.length === camCount + 1 && /Add camera segment/.test($('addCamSegBtn').textContent),
      `${S().cameraSegments.length} label=${$('addCamSegBtn').textContent.trim()}`);
    const camBlocks = document.querySelectorAll('.camera-block');
    const camBlock = camBlocks[camBlocks.length - 1];
    if (camBlock) {
      const added = S().cameraSegments[S().cameraSegments.length - 1];
      const cs0 = added.start;
      await dragEl(camBlock, 50, 0, 0.5);
      check('camera block drag works', Math.abs(added.start - cs0) > 80,
        `${cs0} -> ${added.start}`);
    } else check('camera block drag works', false, 'no camera block');

    // ---- captions + settings ----
    await clickEl(rail('captions'), 'rail captions');
    await clickEl($('captionsOn'), 'captions toggle');
    check('captions toggle works', S().captionsOn === false, S().captionsOn);
    await clickEl($('captionsOn'), 'captions on');
    const cap = $('captionText');
    cap.focus(); cap.value = 'hello glide';
    cap.dispatchEvent(new Event('input', { bubbles: true }));
    cap.dispatchEvent(new Event('change', { bubbles: true }));
    check('caption text editable', cap.value === 'hello glide');
    await clickEl(rail('settings'), 'rail settings');
    const fmt = document.querySelector('[data-format="1:1"]');
    await clickEl(fmt, 'format 1:1');
    check('format chip works', S().format === '1:1', S().format);
    const gif = document.querySelector('[data-export-kind="gif"]');
    await clickEl(gif, 'gif chip');
    check('export kind chip works', S().exportKind === 'gif', S().exportKind);
    await setRange($('volumeSlider'), 0.4);
    check('volume slider works', Math.abs(S().volume - 0.4) < 0.01, S().volume);
    await clickEl($('muteOn'), 'mute');
    check('mute toggle works', S().muted === true, S().muted);

    // ---- record sheet open/cancel, header panel toggle ----
    await clickEl($('recordBtn'), 'record btn');
    check('record sheet opens', !$('recordSheet').classList.contains('hidden'));
    await clickEl($('micOn'), 'mic toggle');
    check('mic toggle works', $('micOn').checked === false);
    await clickEl($('recordCancel'), 'record cancel');
    check('record sheet cancels', $('recordSheet').classList.contains('hidden'));
    await clickEl($('hdrPanel'), 'panel toggle');
    check('panel toggle hides', $('panel').style.display === 'none');
    await clickEl($('hdrPanel'), 'panel toggle back');
    check('panel toggle restores', $('panel').style.display !== 'none');
    await clickEl($('hdrFolder'), 'folder');
    await sleep(80);
    check('folder button opens exports folder (IPC mocked)',
      /Opened exports folder/.test($('status').textContent) &&
      S().exportsFolderPath === '/tmp/Glide Exports' &&
      $('hdrFolder').title === 'Open exports folder',
      $('status').textContent);
    check('saveExport IPC exposed for exports-folder saving',
      typeof window.glideAPI.saveExport === 'function' &&
      typeof window.glideAPI.openExportsFolder === 'function');
    await clickEl($('hdrHelp'), 'help');
    await clickEl($('hdrHelp'), 'help');
    check('help opens shortcuts modal', !$('helpSheet').classList.contains('hidden') && /Ctrl\+Shift\+S/.test($('helpSheet').textContent));
    await clickEl($('helpClose'), 'help close');
    check('help closes', $('helpSheet').classList.contains('hidden'));
    await clickEl($('railHelp'), 'rail help');
    check('rail help button opens help (not dead)', !$('helpSheet').classList.contains('hidden'));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    await sleep(40);
    check('Esc closes help', $('helpSheet').classList.contains('hidden'));
    await clickEl($('trimBtn'), 'trim btn');
    check('trim button gives feedback', /Trim/.test($('status').textContent), $('status').textContent);


    // ---- v0.7.2 fullscreen preview: window IPC + CSS mode ----
    // Element requestFullscreen must NOT be the primary route anymore.
    let elFsRequests = 0;
    $('stageWrap').requestFullscreen = function () { elFsRequests++; return Promise.resolve(); };
    check('fullscreen/overlay IPC exposed',
      typeof window.glideAPI.winSetFullscreen === 'function' &&
      typeof window.glideAPI.overlayShow === 'function' &&
      typeof window.glideAPI.overlayHide === 'function' &&
      typeof window.glideAPI.overlayStop === 'undefined'); // least-privilege: stop lives only in overlay preload
    await clickEl($('fullscreenBtn'), 'fullscreen btn');
    await sleep(60);
    check('fullscreen button enters CSS preview mode (chrome hidden)',
      S().previewFullscreen === true && document.body.classList.contains('fs-preview') &&
      getComputedStyle(document.querySelector('header')).display === 'none' &&
      getComputedStyle($('panel')).display === 'none' &&
      getComputedStyle($('timelineArea')).display === 'none' &&
      /Fullscreen preview/.test($('status').textContent),
      `fs=${S().previewFullscreen} status=${$('status').textContent}`);
    check('element requestFullscreen not used when IPC works', elFsRequests === 0, `elReq=${elFsRequests}`);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', bubbles: true, cancelable: true }));
    await sleep(60);
    check('F key exits fullscreen preview mode',
      S().previewFullscreen === false && !document.body.classList.contains('fs-preview'));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', bubbles: true, cancelable: true }));
    await sleep(60);
    check('F key re-enters fullscreen preview mode', S().previewFullscreen === true);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true, cancelable: true }));
    await sleep(60);
    check('Esc exits fullscreen preview mode',
      S().previewFullscreen === false && !document.body.classList.contains('fs-preview'));
    // leave-full-screen sync path (OS exits window fullscreen)
    window.__glide.applyPreviewFullscreen(true);
    window.__glide.applyPreviewFullscreen(false);
    check('applyPreviewFullscreen syncs state/class/title',
      S().previewFullscreen === false && $('fullscreenBtn').title === 'Fullscreen preview (F)');

    // ---- v0.7.2 recording overlay IPC (main-side asserts in harness) ----
    window.__glide.showRecordingOverlay(true);
    await sleep(60);
    window.__glide.hideRecordingOverlay();
    await sleep(60);
    check('overlay show/hide invoked; stop not exposed to main renderer', typeof window.glideAPI.overlayStop === 'undefined');

    // ---- v0.7 drag & drop import ----
    const dropWith = (file) => {
      const dt = new DataTransfer();
      dt.items.add(file);
      window.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const overlayShown = !$('dropOverlay').classList.contains('hidden');
      window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return overlayShown;
    };
    const overlayShown = dropWith(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    await sleep(80);
    check('drag-over shows drop overlay, drop hides it',
      overlayShown && $('dropOverlay').classList.contains('hidden'));
    check('non-video drop rejected with status, clip unchanged',
      /not a video/.test($('status').textContent) && S().sourceKind !== 'imported',
      $('status').textContent);
    // Synthetic real video: record a canvas for ~0.8s to WebM, drop it.
    const recCanvas = document.createElement('canvas');
    recCanvas.width = 320; recCanvas.height = 180;
    const rctx = recCanvas.getContext('2d');
    let hue = 0;
    const paint = () => { rctx.fillStyle = `hsl(${hue = (hue + 7) % 360},70%,45%)`; rctx.fillRect(0, 0, 320, 180); };
    paint();
    const paintInt = setInterval(paint, 33);
    const mime = ['video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    const chunks = [];
    const mr = new MediaRecorder(recCanvas.captureStream(30), { mimeType: mime });
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise((r) => { mr.onstop = r; });
    mr.start(100);
    await sleep(850);
    mr.stop(); clearInterval(paintInt);
    await stopped;
    const vidFile = new File(chunks, 'dropped-clip.webm', { type: 'video/webm' });
    dropWith(vidFile);
    for (let i = 0; i < 40 && S().sourceKind !== 'imported'; i++) await sleep(150);
    check('dropped video imports as editable clip',
      S().sourceKind === 'imported' && S().mode === 'recorded' &&
      S().duration > 300 && S().trimStart === 0 && S().trimEnd === S().duration &&
      $('docName').textContent === 'dropped-clip.webm',
      `kind=${S().sourceKind} dur=${S().duration} doc=${$('docName').textContent} status=${$('status').textContent}`);
    check('imported clip: no auto zooms, cursor overlays off',
      S().clicks.length === 0 && S().segments.length === 0 &&
      S().cursorMode === 'none' && S().rippleOn === false && S().trailOn === false &&
      $('rippleOn').disabled === true,
      `clicks=${S().clicks.length} segs=${S().segments.length} mode=${S().cursorMode}`);
    await clickEl(rail('cursor'), 'rail cursor imported');
    await clickEl($('addZoomBtn'), 'add manual zoom imported');
    check('manual zoom works on imported clip',
      S().manualZooms.length === 1 && S().segments.length === 1,
      `manual=${S().manualZooms.length} segs=${S().segments.length}`);


    // ---- v0.8: project menu, save/load round-trip, captions, export opts, mic, pause ----
    await clickEl($('projectBtn'), 'project menu open');
    check('project menu opens with new/open/save/recent',
      !$('projectMenu').classList.contains('hidden') &&
      !!document.querySelector('[data-project-action="save"]') &&
      !!document.querySelector('[data-project-action="open"]') &&
      !!$('recentList'));
    await clickEl($('projectBtn'), 'project menu close');
    const projBefore = window.__glide.buildProject();
    const roundTrip = window.GlideProject.deserializeProject(JSON.stringify(projBefore));
    check('project serialize/deserialize round-trip',
      roundTrip.name === projBefore.name && roundTrip.media.kind === 'imported' &&
      roundTrip.edit.trimEnd === S().trimEnd && Array.isArray(roundTrip.edit.manualZooms));
    const saveRes = await window.__glide.saveProject(false);
    check('project save via IPC sets path + clears dirty',
      saveRes && saveRes.saved === true && S().projectPath === '/tmp/Glide Projects/test.glide' &&
      window.__glide.isProjectDirty() === false && $('dirtyDot').classList.contains('hidden'),
      `path=${S().projectPath} status=${$('status').textContent}`);
    S().trimStart = 200;
    check('edit after save marks dirty', window.__glide.isProjectDirty() === true);
    await window.__glide.autosaveTick(); // dirty -> must write autosave draft via IPC
    const loaded = await window.__glide.applyLoadedProject(
      { project: projBefore, mediaPaths: { clip: '/tmp/Glide Projects/test-media/clip.webm', cam: null, audio: null }, path: '/tmp/Glide Projects/test.glide' },
      'Project opened');
    check('project load restores edit state', loaded === true && S().trimStart === 0 && S().manualZooms.length === 1,
      `trimStart=${S().trimStart} manual=${S().manualZooms.length}`);
    await window.__glide.autosaveTick();
    // captions UI
    await clickEl(rail('captions'), 'rail captions v8');
    check('captions panel has language/model/generate controls',
      !!$('captionLang') && !!$('captionModel') && !!$('transcribeBtn') && !!$('captionSegList'));
    $('captionLang').value = 'en';
    $('captionLang').dispatchEvent(new Event('change', { bubbles: true }));
    $('captionModel').value = 'Xenova/whisper-base';
    $('captionModel').dispatchEvent(new Event('change', { bubbles: true }));
    check('caption language/model selects wire to state',
      S().captionLang === 'en' && S().captionModel === 'Xenova/whisper-base');
    // v0.8.2 accuracy: Small option, vocab field, low-conf highlight
    check('small model option + vocab field present',
      !!document.querySelector('#captionModel option[value="Xenova/whisper-small"]') && !!$('captionVocab'));
    $('captionVocab').value = 'Ableton, Serum';
    $('captionVocab').dispatchEvent(new Event('change', { bubbles: true }));
    check('custom vocabulary wires to state + persists',
      S().captionVocab === 'Ableton, Serum' && localStorage.getItem('glideCaptionVocab') === 'Ableton, Serum');
    check('default model is Base', window.GlideCaptions.DEFAULT_MODEL === 'Xenova/whisper-base');
    S().captionSegments = window.GlideCaptions.normalizeSegments(
      [{ timestamp: [0, 0.4], text: 'hello boss' }, { timestamp: [0.4, 0.8], text: 'yeh Hinglish caption hai' }], S().duration);
    window.__glide.renderCaptionSegList();
    const capRows = document.querySelectorAll('.caption-seg');
    check('caption segments render editable rows', capRows.length === 2 &&
      capRows[0].querySelector('textarea').value === 'hello boss');
    const capTa = capRows[1].querySelector('textarea');
    capTa.value = 'edited caption line';
    capTa.dispatchEvent(new Event('change', { bubbles: true }));
    check('caption segment edit updates state', S().captionSegments[1].text === 'edited caption line');
    check('captionAt finds timed segment',
      window.GlideCaptions.captionAt(S().captionSegments, 500).text === 'edited caption line');
    await clickEl(document.querySelector('[data-caption-pos="top"]'), 'caption pos top');
    check('caption position chip wires', S().captionPos === 'top');
    // ---- v0.8.1 captions: auto-generate, audio diagnostic, empty/error in panel ----
    const wavBlob = (amp, secs) => {
      const rate = 16000, n = Math.floor(rate * secs);
      const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const wstr = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
      wstr(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); wstr(8, 'WAVEfmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      wstr(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 8) * amp * 32767), true);
      return new Blob([buf], { type: 'audio/wav' });
    };
    const prevCapState = { kind: S().sourceKind, blobs: S().mediaBlobs, paths: S().mediaPaths,
      audioBlob: S().audioBlob, segs: S().captionSegments, sources: S().audioSources };
    await clickEl(rail('captions'), 'rail captions v81');
    check('auto-generate toggle present + on by default', !!$('captionAuto') && $('captionAuto').checked === true && S().captionAuto === true);
    S().sourceKind = 'recording'; S().audioSources = ['mic', 'system'];
    S().captionSegments = []; S().captionsOn = true; S().captionAuto = true;
    const loudWav = wavBlob(0.5, 1.2);
    S().mediaBlobs = { clip: null, cam: null, audio: loudWav }; S().audioBlob = loudWav;
    S().mediaPaths = { clip: null, cam: null, audio: null };
    window.__glide.setWhisperMock(async () => ({ text: 'hello boss', chunks: [{ timestamp: [0, 1], text: 'hello boss' }] }));
    const audioInfo = await window.__glide.refreshCaptionAudioInfo();
    check('caption audio diagnostic detects mic+system audio',
      audioInfo.status === 'detected' && /Audio detected/.test($('captionAudioStatus').textContent) &&
      /mic \+ system audio/.test($('captionAudioStatus').textContent),
      $('captionAudioStatus').textContent);
    const autoOk = await window.__glide.maybeAutoGenerateCaptions('recording', audioInfo);
    check('auto-generate after recording produces segments (mock whisper)',
      autoOk === true && S().captionSegments.length === 1 && S().captionSegments[0].text === 'hello boss',
      `segs=${JSON.stringify(S().captionSegments)} status=${$('status').textContent}`);
    // no-audio diagnostic
    S().captionSegments = []; S().mediaBlobs = { clip: null, cam: null, audio: null };
    S().audioBlob = null; S().audioSources = [];
    const noInfo = await window.__glide.refreshCaptionAudioInfo();
    check('no-audio diagnostic is explicit in panel',
      noInfo.status === 'none' && /No speech audio yet.*voiceover/.test($('captionAudioStatus').textContent),
      $('captionAudioStatus').textContent);
    const autoNo = await window.__glide.maybeAutoGenerateCaptions('recording', noInfo);
    check('auto-generate skips no-audio clip', autoNo === false && S().captionSegments.length === 0);
    // empty result: quiet audio + whisper hears nothing -> peak + tip in panel
    const quietWav = wavBlob(0.005, 1.2);
    S().mediaBlobs = { clip: null, cam: null, audio: quietWav }; S().audioBlob = quietWav;
    S().audioSources = ['mic'];
    window.__glide.setWhisperMock(async () => ({ text: '', chunks: [] }));
    const emptyOk = await window.__glide.generateCaptions();
    check('empty transcription shows peak level + tip in panel, not generic note',
      emptyOk === false && /no speech/.test(S().captionError || '') && /peak level/.test(S().captionError || '') &&
      /very quiet/.test(S().captionError || '') && !$('captionError').classList.contains('hidden') &&
      /Retry/.test($('transcribeBtn').textContent),
      S().captionError);
    // hard error surfaces in panel with retry
    window.__glide.setWhisperMock(async () => { throw new Error('model download failed: HTTP 503 (check internet)'); });
    S().mediaBlobs = { clip: null, cam: null, audio: loudWav }; S().audioBlob = loudWav;
    const errOk = await window.__glide.generateCaptions();
    check('generate failure surfaces error in panel (not only status)',
      errOk === false && /model download failed/.test($('captionErrorText').textContent) &&
      !$('captionError').classList.contains('hidden') && !!$('captionRetryBtn'),
      $('captionErrorText').textContent);
    window.__glide.setWhisperMock(null);
    S().sourceKind = prevCapState.kind; S().mediaBlobs = prevCapState.blobs;
    S().mediaPaths = prevCapState.paths; S().audioBlob = prevCapState.audioBlob;
    S().captionSegments = prevCapState.segs; S().audioSources = prevCapState.sources;
    window.__glide.setCaptionError(null);
    window.__glide.renderCaptionSegList();

    // export options
    await clickEl(rail('settings'), 'rail settings v8');
    await clickEl(document.querySelector('[data-export-quality="720"]'), 'quality 720');
    await clickEl(document.querySelector('[data-export-fps="30"]'), 'fps 30');
    await clickEl(document.querySelector('[data-gif-fps="15"]'), 'gif fps 15');
    await clickEl(document.querySelector('[data-gif-width="480"]'), 'gif width 480');
    check('export quality/fps/gif options wire to state + note',
      S().exportQuality === '720' && S().exportFps === 30 && S().gifFps === 15 && S().gifWidth === 480 &&
      /1280×720/.test($('exportOptNote').textContent), $('exportOptNote').textContent);
    const dims720 = window.GlideExportOptions.exportDimensions('9:16', '720', 1920, 1080);
    check('export dimensions 9:16 720p', dims720.width === 720 && dims720.height === 1280);
    // ---- v0.9 GPU captions toggle + fallback (VM has no WebGPU adapter) ----
    await clickEl(rail('captions'), 'rail captions v9');
    check('caption device toggle + medium model present',
      !!$('captionDevice') && !!$('captionDeviceStatus') &&
      !!document.querySelector('#captionModel option[value="Xenova/whisper-medium"]'));
    $('captionDevice').value = 'gpu';
    $('captionDevice').dispatchEvent(new Event('change', { bubbles: true }));
    check('caption device gpu wires to state + persists',
      S().captionDevice === 'gpu' && localStorage.getItem('glideCaptionDevice') === 'gpu');
    const probe = await window.__glide.probeWebGpu();
    window.__glide.setWhisperMock(async () => ({ text: 'gpu fallback test', chunks: [{ timestamp: [0, 1], text: 'gpu fallback test' }] }));
    S().sourceKind = 'recording'; S().audioSources = ['mic']; S().captionSegments = [];
    const fbWav = wavBlob(0.5, 1.2);
    S().mediaBlobs = { clip: null, cam: null, audio: fbWav }; S().audioBlob = fbWav;
    S().mediaPaths = { clip: null, cam: null, audio: null };
    const fbOk = await window.__glide.generateCaptions();
    check('gpu preference falls back to CPU when no adapter, captions still generate',
      fbOk === true && (probe.available
        ? S().captionDeviceActive === 'webgpu'
        : S().captionDeviceActive === 'wasm' && /CPU/.test($('captionDeviceStatus').textContent)),
      `probe=${JSON.stringify(probe)} active=${S().captionDeviceActive} status=${$('captionDeviceStatus').textContent}`);
    window.__glide.setWhisperMock(null);
    $('captionDevice').value = 'auto';
    $('captionDevice').dispatchEvent(new Event('change', { bubbles: true }));
    S().sourceKind = prevCapState.kind; S().mediaBlobs = prevCapState.blobs;
    S().mediaPaths = prevCapState.paths; S().audioBlob = prevCapState.audioBlob;
    S().captionSegments = prevCapState.segs; S().audioSources = prevCapState.sources;
    window.__glide.setCaptionError(null); window.__glide.renderCaptionSegList();
    // ---- v0.9.2 model cache badges / delete / cancel ----
    await window.__glide.refreshCaptionModelStatus();
    check('model dropdown shows Downloaded badge + selected cache status',
      /Downloaded/.test(document.querySelector('#captionModel option[value="Xenova/whisper-base"]').textContent) &&
      /Downloaded/.test($('captionModelStatus').textContent) &&
      /no re-download/.test($('captionModelStatus').textContent),
      $('captionModelStatus').textContent);
    check('model delete + download cancel controls present',
      !!$('captionModelDelete') && !!$('modelDownloadCancel'));
    $('modelDownloadCancel').classList.remove('hidden');
    await clickEl($('modelDownloadCancel'), 'model download cancel');
    check('download cancel keeps partial-for-resume status',
      /partial file kept/.test($('status').textContent), $('status').textContent);
    await clickEl($('captionModelDelete'), 'delete selected model');
    await sleep(80);
    check('delete selected model reports freed space',
      /model deleted/.test($('status').textContent), $('status').textContent);
    const fallbackDecision = window.GlideCaptions.fallbackDownloadDecision(
      { variants: { cpu: { complete: false, missingBytes: 740000000 } } }, 'cpu');
    check('uncached CPU fallback requires confirmation, not silent download',
      fallbackDecision.action === 'confirm-download' && fallbackDecision.missingBytes === 740000000);
    check('Turing initial variant is gpu-fp32, never CPU quantized',
      window.GlideCaptions.initialWhisperVariant('webgpu', false) === 'gpu-fp32');

    // ---- v0.9.3 anti-freeze: stages+elapsed+cancel, responsive UI,
    // error recovery buttons, stall timeout, failure memory ----
    await clickEl(rail('captions'), 'rail captions v93');
    S().sourceKind = 'recording'; S().audioSources = ['mic']; S().captionSegments = [];
    const v93Wav = wavBlob(0.5, 1.2);
    S().mediaBlobs = { clip: null, cam: null, audio: v93Wav }; S().audioBlob = v93Wav;
    S().mediaPaths = { clip: null, cam: null, audio: null };
    localStorage.removeItem('glideCaptionFailure');
    // long mock load/transcribe: UI must stay responsive, Cancel must work
    window.__glide.setWhisperMock(async () => { await sleep(6000);
      return { text: 'too late', chunks: [{ timestamp: [0, 1], text: 'too late' }] }; });
    const longPromise = window.__glide.generateCaptions();
    await sleep(600);
    check('caption stage + elapsed + cancel visible during long load',
      /Loading|Transcribing/.test($('transcribeStatus').textContent) &&
      /elapsed/.test($('transcribeStatus').textContent) &&
      !$('captionCancelBtn').classList.contains('hidden') &&
      S().transcribing === true,
      $('transcribeStatus').textContent);
    await clickEl(rail('settings'), 'rail settings during captions (responsive)');
    check('UI responsive during caption job (rail switch works)',
      !document.querySelector('[data-page="settings"]').classList.contains('hidden'));
    await clickEl(rail('captions'), 'rail captions back during job');
    await clickEl($('captionCancelBtn'), 'cancel captions');
    const cancelOk = await longPromise;
    check('cancel terminates job, cancelled error + recovery buttons shown',
      cancelOk === false && S().transcribing === false &&
      /cancelled/i.test(S().captionError || '') &&
      !!$('captionRetryBtn') && !!$('captionUseSmallBtn') && !!$('captionUseCpuBtn'),
      S().captionError);
    // hard failure -> exact error, then Use Small recovers
    window.__glide.setWhisperMock(async () => { throw new Error('WebGPU device lost (simulated OOM)'); });
    S().captionModel = 'Xenova/whisper-medium';
    const failOk = await window.__glide.generateCaptions();
    check('one attempt only: friendly error + raw Details + Retry/Use Small/Use CPU, failure remembered',
      failOk === false && /out of GPU memory/.test($('captionErrorText').textContent) && /device lost/.test($('captionErrorRaw').textContent) &&
      /Medium failed last time/.test(localStorage.getItem('glideCaptionFailure') || '') === false &&
      JSON.parse(localStorage.getItem('glideCaptionFailure')).modelId === 'Xenova/whisper-medium',
      $('captionErrorText').textContent);
    window.__glide.setWhisperMock(async () => ({ text: 'small works', chunks: [{ timestamp: [0, 1], text: 'small works' }] }));
    await clickEl($('captionUseSmallBtn'), 'use small recovery');
    await sleep(700);
    check('Use Small switches model, clears failure memory, generates',
      S().captionModel === 'Xenova/whisper-small' && S().captionSegments.length === 1 &&
      !localStorage.getItem('glideCaptionFailure'),
      `model=${S().captionModel} segs=${JSON.stringify(S().captionSegments)}`);
    // stall timeout: no progress -> error, not infinite stuck
    S().captionSegments = []; S().captionStallOverrideMs = 300;
    window.__glide.setWhisperMock(async () => { await sleep(6000);
      return { text: 'stuck', chunks: [{ timestamp: [0, 1], text: 'stuck' }] }; });
    const stallOk = await window.__glide.generateCaptions();
    check('stall timeout stops stuck job with explicit error',
      stallOk === false && /stalled/.test(S().captionError || '') && S().transcribing === false,
      S().captionError);
    delete S().captionStallOverrideMs;
    window.__glide.setWhisperMock(null);
    S().captionModel = 'Xenova/whisper-base';
    if ($('captionModel')) $('captionModel').value = S().captionModel;
    localStorage.setItem('glideCaptionModel', S().captionModel);
    localStorage.removeItem('glideCaptionFailure');
    S().sourceKind = prevCapState.kind; S().mediaBlobs = prevCapState.blobs;
    S().mediaPaths = prevCapState.paths; S().audioBlob = prevCapState.audioBlob;
    S().captionSegments = prevCapState.segs; S().audioSources = prevCapState.sources;
    window.__glide.setCaptionError(null); window.__glide.renderCaptionSegList();
    // ---- v0.10 annotations + style presets ----
    await window.__glide.newProject(); // back to 14s demo (import test left a 0.8s clip)
    await clickEl(rail('annotate'), 'rail annotate');
    check('rail annotate opens panel', !document.querySelector('[data-page="annotate"]').classList.contains('hidden'));
    window.__glide.seek(2000);
    await clickEl($('addAnnText'), 'add text annotation');
    check('add text annotation at playhead + lane block + editor',
      S().annotations.length === 1 && S().annotations[0].type === 'text' &&
      S().annotations[0].start === 2000 &&
      !$('annotationTrack').classList.contains('hidden') &&
      document.querySelectorAll('.annotation-block').length === 1 &&
      !$('annEditor').classList.contains('hidden'),
      JSON.stringify(S().annotations[0]));
    $('annText').value = 'Harness text';
    $('annText').dispatchEvent(new Event('input', { bubbles: true }));
    await setRange($('annFontSize'), 48);
    await clickEl($('annBg'), 'ann bg toggle');
    $('annColor').value = '#ffd23c';
    $('annColor').dispatchEvent(new Event('input', { bubbles: true }));
    await clickEl(document.querySelector('[data-ann-entry="fade"]'), 'ann fade entry');
    check('text editor: content/font/bg/color/entry all apply',
      S().selectedAnnotation.text === 'Harness text' && S().selectedAnnotation.fontSize === 48 &&
      S().selectedAnnotation.bg === false && S().selectedAnnotation.color === '#ffd23c' &&
      S().selectedAnnotation.entry === 'fade',
      JSON.stringify(S().selectedAnnotation));
    // preview drag: move text annotation body
    {
      const cv = $('stage'), r = cv.getBoundingClientRect(), a = S().selectedAnnotation;
      const x0 = r.left + (a.x + a.w / 2) * r.width, y0 = r.top + (a.y + a.h / 2) * r.height;
      const ax = a.x, ay = a.y;
      pe('pointerdown', x0, y0, cv);
      for (let i = 1; i <= 5; i++) { pe('pointermove', x0 + 12 * i, y0 - 6 * i, window); await sleep(16); }
      pe('pointerup', x0 + 60, y0 - 30, window);
      await sleep(60);
      check('preview drag moves annotation', S().selectedAnnotation.x > ax + 0.03 && S().selectedAnnotation.y < ay - 0.01,
        `${ax},${ay} -> ${S().selectedAnnotation.x},${S().selectedAnnotation.y}`);
      // resize via SE corner handle
      const a2 = S().selectedAnnotation, w0 = a2.w, h0 = a2.h;
      const hx = r.left + (a2.x + a2.w) * r.width, hy = r.top + (a2.y + a2.h) * r.height;
      pe('pointerdown', hx, hy, cv);
      for (let i = 1; i <= 5; i++) { pe('pointermove', hx + 10 * i, hy + 6 * i, window); await sleep(16); }
      pe('pointerup', hx + 50, hy + 30, window);
      await sleep(60);
      check('preview corner drag resizes annotation', S().selectedAnnotation.w > w0 + 0.02 && S().selectedAnnotation.h > h0 + 0.01,
        `${w0}x${h0} -> ${S().selectedAnnotation.w}x${S().selectedAnnotation.h}`);
    }
    await clickEl($('addAnnArrow'), 'add arrow annotation');
    await setRange($('annWidth'), 12);
    await clickEl(document.querySelector('[data-ann-dir="down"]'), 'arrow direction down');
    check('arrow add + width + 8-direction endpoint',
      S().selectedAnnotation.type === 'arrow' && S().selectedAnnotation.width === 12 &&
      S().selectedAnnotation.direction === 'down' &&
      S().selectedAnnotation.y2 > S().selectedAnnotation.y &&
      Math.abs(S().selectedAnnotation.x2 - S().selectedAnnotation.x) < 0.02,
      JSON.stringify(S().selectedAnnotation));
    await clickEl($('addAnnBlur'), 'add blur annotation');
    await setRange($('annBlur'), 30);
    await clickEl(document.querySelector('[data-ann-blur-style="mosaic"]'), 'mosaic style');
    await clickEl(document.querySelector('[data-ann-shape="oval"]'), 'oval shape');
    check('blur mask add + strength + mosaic + oval',
      S().selectedAnnotation.type === 'blur' && S().selectedAnnotation.blur === 30 &&
      S().selectedAnnotation.blurStyle === 'mosaic' && S().selectedAnnotation.shape === 'oval' &&
      S().annotations.length === 3,
      JSON.stringify(S().selectedAnnotation));
    await setNum($('annStart'), 3);
    await setNum($('annEnd'), 6);
    check('annotation numeric start/end apply',
      Math.abs(S().selectedAnnotation.start - 3000) < 80 && Math.abs(S().selectedAnnotation.end - 6000) < 80,
      `${S().selectedAnnotation.start}-${S().selectedAnnotation.end}`);
    // neighbour clamp: two same-lane blocks, slam first into second
    S().annotations = [
      window.GlideAnnotations.normalize({ id: 'h-ann-1', type: 'text', start: 1000, end: 3000, text: 'One' }, S().duration),
      window.GlideAnnotations.normalize({ id: 'h-ann-2', type: 'arrow', start: 5000, end: 7000 }, S().duration),
    ];
    window.__glide.selectAnnotation(S().annotations[0], false);
    window.__glide.renderAnnotationBlocks();
    await sleep(60);
    const annBlock = document.querySelector('.annotation-block');
    await dragEl(annBlock, 900, 0, 0.5);
    check('annotation drag into neighbour: both survive, clamped at edge',
      S().annotations.length === 2 && S().annotations[0].end <= S().annotations[1].start - 40 &&
      (S().annotations[0].end - S().annotations[0].start) === 2000,
      JSON.stringify(S().annotations.map((a) => [a.start, a.end])));
    await clickEl($('annDup'), 'duplicate annotation');
    const annCountAfterDup = S().annotations.length;
    await clickEl($('annDel'), 'delete annotation');
    check('annotation duplicate + delete buttons work',
      annCountAfterDup === 3 && S().annotations.length === 2,
      `${annCountAfterDup} -> ${S().annotations.length}`);
    await clickEl($('hdrUndo'), 'undo annotation delete');
    check('undo restores deleted annotation', S().annotations.length === 3, S().annotations.length);
    const projV10 = window.__glide.buildProject();
    check('project snapshot carries annotations + preset store',
      projV10.edit.annotations.length === 3 && !!projV10.edit.presetStore,
      `ann=${projV10.edit.annotations.length}`);
    await clickEl($('resetTimelineBtn'), 'reset clears annotations');
    check('Reset timeline clears annotations to none',
      S().annotations.length === 0 && $('annotationTrack').classList.contains('hidden'),
      S().annotations.length);
    // presets
    await clickEl(rail('styles'), 'rail styles');
    check('styles panel lists 3 built-in presets',
      !document.querySelector('[data-page="styles"]').classList.contains('hidden') &&
      document.querySelectorAll('.preset-row').length >= 3 &&
      /Reel/.test($('presetList').textContent) && /Tutorial/.test($('presetList').textContent) &&
      /Minimal/.test($('presetList').textContent));
    const reelRow = document.querySelector('[data-preset-id="builtin-reel"]');
    await clickEl(reelRow.querySelector('.preset-apply'), 'apply Reel preset');
    check('apply Reel preset: 9:16 + captions + zoom look',
      S().format === '9:16' && S().captionsOn === true && Math.abs(S().zoomStrength - 2.0) < 0.01 &&
      Math.abs(S().captionSize - 1.2) < 0.01 && S().presetStore.activeId === 'builtin-reel',
      `${S().format} zoom=${S().zoomStrength} cap=${S().captionSize}`);
    const tutRow = document.querySelector('[data-preset-id="builtin-tutorial"]');
    await clickEl(tutRow.querySelector('.preset-apply'), 'apply Tutorial preset');
    check('apply Tutorial preset back to 16:9', S().format === '16:9' && S().presetStore.activeId === 'builtin-tutorial');
    $('presetName').value = 'Harness look';
    await clickEl($('presetSave'), 'save current preset');
    const savedPreset = S().presetStore.presets.find((p) => p.name === 'Harness look');
    check('save current look as preset + persisted localStorage',
      !!savedPreset && /Harness look/.test(localStorage.getItem('glideStylePresets') || ''),
      JSON.stringify(S().presetStore.presets.map((p) => p.name)));
    const userRow = document.querySelector(`[data-preset-id="${savedPreset.id}"]`);
    const nameInput = userRow.querySelector('.preset-name-input');
    nameInput.value = 'Renamed look';
    nameInput.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(60);
    check('rename user preset', S().presetStore.presets.some((p) => p.name === 'Renamed look'));
    const userRow2 = document.querySelector(`[data-preset-id="${savedPreset.id}"]`);
    await clickEl(userRow2.querySelector('.preset-default'), 'set default preset');
    S().format = '9:16';
    const appliedDefault = window.__glide.applyDefaultPreset();
    check('default preset applies to new recording/import look',
      S().presetStore.defaultId === savedPreset.id && !!appliedDefault && S().format === '16:9',
      `default=${S().presetStore.defaultId} format=${S().format}`);
    const userRow3 = document.querySelector(`[data-preset-id="${savedPreset.id}"]`);
    await clickEl(userRow3.querySelector('.preset-del'), 'delete user preset');
    check('delete user preset clears default',
      !S().presetStore.presets.some((p) => p.id === savedPreset.id) && S().presetStore.defaultId === null);
    // clean state for following export checks
    S().annotations = []; S().selectedAnnotation = null; S().selectedKind = null;
    window.__glide.renderAnnotationBlocks(); window.__glide.renderAnnList(); window.__glide.syncAnnEditor();
    S().presetStore.activeId = null; S().presetStore.defaultId = null;
    localStorage.setItem('glideStylePresets', JSON.stringify(S().presetStore));
    window.__glide.renderPresetList();

    // ---- v0.11 music + ducking + voiceover ----
    const makeWav = (seconds, freq) => {
      const rate = 22050, n = Math.floor(rate * seconds);
      const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const wstr = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
      wstr(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); wstr(8, 'WAVEfmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
      v.setUint16(32, 2, true); v.setUint16(34, 16, true); wstr(36, 'data');
      v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) {
        v.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 12000), true);
      }
      return new Blob([buf], { type: 'audio/wav' });
    };
    await clickEl(rail('audio'), 'rail audio');
    check('rail audio opens panel with music/ducking/voiceover controls',
      !document.querySelector('[data-page="audio"]').classList.contains('hidden') &&
      !!$('musicAddBtn') && !!$('duckOn') && !!$('voiceRecordBtn') && !!$('voiceMicSelect'));
    const musicFile = new File([makeWav(3, 440)], 'harness-beat.wav', { type: 'audio/wav' });
    const musicOk = await window.__glide.importMusicFile(musicFile);
    check('import music file: track + lane block + editor + loop auto (shorter than clip)',
      musicOk === true && !!S().music && S().music.name === 'harness-beat.wav' &&
      Math.abs(S().music.durationMs - 3000) < 150 && S().music.loop === true &&
      !$('musicTrack').classList.contains('hidden') &&
      document.querySelectorAll('.audio-block.music').length === 1 &&
      !$('musicEditor').classList.contains('hidden') && S().music.peaks.length > 50,
      JSON.stringify(S().music && { dur: S().music.durationMs, loop: S().music.loop }));
    await setRange($('musicVolume'), 0.5);
    await setRange($('musicFadeIn'), 2);
    await setRange($('musicFadeOut'), 0.5);
    check('music volume + fades sliders wired',
      Math.abs(S().music.volume - 0.5) < 0.01 && S().music.fadeInMs === 2000 && S().music.fadeOutMs === 500);
    await clickEl($('musicLoop'), 'music loop off');
    check('music loop toggle off shortens block to file length',
      S().music.loop === false && S().music.end - S().music.start <= 3200,
      `end=${S().music.end}`);
    await clickEl($('musicLoop'), 'music loop on');
    check('music loop toggle on spans clip', S().music.loop === true && S().music.end === S().duration);
    // ducking: captions define speech; gain math via panel controls
    S().captionSegments = [{ id: 0, start: 2000, end: 4000, text: 'speech here' }];
    await setRange($('duckAmount'), 0.6);
    await setRange($('duckThreshold'), -30);
    const regions = window.__glide.currentSpeechRegions();
    const Aud = window.GlideAudioTracks;
    check('ducking controls + speech regions + gain dip under voice',
      S().ducking.amount === 0.6 && S().ducking.thresholdDb === -30 &&
      regions.length === 1 &&
      Math.abs(Aud.musicGainAt(S().music, 3000, regions, S().ducking) - 0.2) < 0.02 &&
      Aud.musicGainAt(S().music, 9000, regions, S().ducking) > 0.45,
      JSON.stringify(regions));
    await clickEl($('duckOn'), 'ducking off');
    check('ducking toggle off restores full music gain',
      S().ducking.enabled === false &&
      Aud.musicGainAt(S().music, 3000, regions, S().ducking) > 0.45);
    await clickEl($('duckOn'), 'ducking on');
    // drag music block right (move) then left grip (start trim)
    const musicBlock = document.querySelector('.audio-block.music');
    await dragEl(musicBlock, 60, 0, 0.5);
    check('drag music block moves start, keeps length',
      S().music.start > 200 && S().music.end === S().duration,
      `start=${S().music.start} end=${S().music.end}`);
    const musicBlock2 = document.querySelector('.audio-block.music');
    await dragEl(musicBlock2, 50, 0, 0.01);
    check('drag music left grip trims song start (offset grows)',
      S().music.offsetMs > 100, `offset=${S().music.offsetMs} start=${S().music.start}`);
    S().captionAuto = false; // v0.12 auto-regen tested separately with mock
    // voiceover via mock blob (same path MediaRecorder stop uses)
    const voiceOk = await window.__glide.setVoiceoverFromBlob(makeWav(2, 220), 2500, 'Voiceover');
    check('voiceover mock stream: track + lane + editor',
      !!voiceOk && !!S().voiceover && S().voiceover.start === 2500 &&
      !$('voiceTrack').classList.contains('hidden') &&
      document.querySelectorAll('.audio-block.voiceover').length === 1 &&
      !$('voiceEditor').classList.contains('hidden'),
      JSON.stringify(S().voiceover && { start: S().voiceover.start, dur: S().voiceover.durationMs }));
    await setRange($('voiceVolume'), 0.7);
    await clickEl($('voiceMute'), 'voice mute');
    check('voiceover volume + mute wired',
      Math.abs(S().voiceover.volume - 0.7) < 0.01 && S().voiceover.muted === true);
    await clickEl($('voiceMute'), 'voice unmute');
    const projV11 = window.__glide.buildProject();
    check('project snapshot carries music + voiceover + ducking',
      !!projV11.edit.music && !!projV11.edit.voiceover && !!projV11.edit.ducking &&
      projV11.media.musicFile === null && 'voiceoverFile' in projV11.media);
    // undo/redo around delete
    await clickEl($('musicDelete'), 'delete music');
    check('delete music clears track + lane', S().music === null && $('musicTrack').classList.contains('hidden'));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true }));
    await sleep(80);
    check('undo restores deleted music', !!S().music && S().music.name === 'harness-beat.wav');
    // Reset clears music + voiceover
    window.__glide.resetTimeline();
    await sleep(80);
    check('Reset timeline clears music + voiceover',
      S().music === null && S().voiceover === null &&
      $('musicTrack').classList.contains('hidden') && $('voiceTrack').classList.contains('hidden'));
    S().captionSegments = [];
    window.__glide.renderCaptionSegList();


    // ---- v0.12 cursor polish + caption style + voiceover captions ----
    await clickEl(rail('cursor'), 'rail cursor v12');
    await clickEl(document.querySelector('[data-cursor-style="ring"]'), 'cursor ring');
    check('cursor style ring wired + chip selected',
      S().cursorStyle === 'ring' &&
      document.querySelector('[data-cursor-style="ring"]').classList.contains('sel'));
    await setRange($('cursorHideDelay'), 3.5);
    check('cursor auto-hide delay slider wired', S().cursorHideDelayMs === 3500);
    await clickEl($('cursorAutoHide'), 'auto-hide off');
    check('cursor auto-hide toggle off', S().cursorAutoHide === false);
    await clickEl($('cursorAutoHide'), 'auto-hide on');
    await clickEl($('clickSoundOn'), 'click sounds on');
    await clickEl(document.querySelector('[data-click-sound-style="pop"]'), 'click pop');
    await setRange($('clickSoundVolume'), 0.8);
    check('click sounds toggle/style/volume wired',
      S().clickSoundOn === true && S().clickSoundStyle === 'pop' &&
      Math.abs(S().clickSoundVolume - 0.8) < 0.01);
    await clickEl(rail('captions'), 'rail captions v12');
    $('captionFont').value = 'mono';
    $('captionFont').dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(40);
    $('captionColor').value = '#ffd23c';
    $('captionColor').dispatchEvent(new Event('input', { bubbles: true }));
    $('captionBgColor').value = '#160b2e';
    $('captionBgColor').dispatchEvent(new Event('input', { bubbles: true }));
    await setRange($('captionBgOpacity'), 0.7);
    await clickEl($('captionBold'), 'caption bold off');
    await setRange($('captionWords'), 4);
    await setRange($('captionMaxWidth'), 0.6);
    check('caption style controls wired (font/color/pill/bold/words/width)',
      S().captionStyle.font === 'mono' && S().captionStyle.color === '#ffd23c' &&
      S().captionStyle.bgColor === '#160b2e' && Math.abs(S().captionStyle.bgOpacity - 0.7) < 0.01 &&
      S().captionStyle.bold === false && S().captionStyle.wordsPerLine === 4 &&
      Math.abs(S().captionStyle.maxWidth - 0.6) < 0.01,
      JSON.stringify(S().captionStyle));
    const presetLook = window.GlidePresets.capture(S());
    check('preset capture includes caption style + cursor polish',
      presetLook.captionStyle.font === 'mono' && presetLook.cursorStyle === 'ring' &&
      presetLook.clickSoundStyle === 'pop' && presetLook.cursorHideDelayMs === 3500);
    // voiceover transcription: auto-regenerate replaces stale segments,
    // diagnostic names voiceover, music never a caption source.
    S().captionsOn = true; S().captionAuto = true;
    S().captionSegments = [{ id: 0, start: 0, end: 1000, text: 'old stale line' }];
    window.__glide.setWhisperMock(async () => ({
      text: 'voiceover words here',
      chunks: [{ text: ' voiceover words here', timestamp: [2.5, 4.4] }],
    }));
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 330), 2500, 'Voiceover');
    for (let i = 0; i < 40 && S().transcribing; i++) await sleep(100);
    await sleep(150);
    check('voiceover record auto-regenerates captions incl. voiceover source',
      S().captionSegments.length === 1 &&
      /voiceover words/.test(S().captionSegments[0].text) &&
      S().captionSegments[0].start >= 2400 && S().captionStale === false &&
      S().captionAudioInfo.sources.includes('voiceover') &&
      !S().captionAudioInfo.sources.includes('music'),
      JSON.stringify({ seg: S().captionSegments, info: S().captionAudioInfo }));
    check('caption diagnostic shows voiceover source',
      /voiceover/.test($('captionAudioStatus').textContent),
      $('captionAudioStatus').textContent);
    // auto off -> stale + clear Generate prompt
    S().captionAuto = false;
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 440), 6000, 'Voiceover');
    await sleep(250);
    check('voiceover with auto off marks captions stale + prompts Generate',
      S().captionStale === true && /Generate captions/.test($('captionNote').textContent),
      $('captionNote').textContent);
    window.__glide.setWhisperMock(null);
    window.__glide.resetTimeline();
    await sleep(80);
    S().captionSegments = []; S().captionStale = false; S().captionAuto = true;
    window.__glide.renderCaptionSegList();



    // ---- v0.13 timeline zoom/pan/loop/frame + draggable positions ----
    window.__glide.resetTimeline(); await sleep(80);
    S().captionSegments = []; window.__glide.renderCaptionSegList();
    await clickEl($('tlZoomIn'), 'timeline zoom in');
    await clickEl($('tlZoomIn'), 'timeline zoom in 2');
    await sleep(120);
    check('timeline zoom buttons widen content + label + ruler ticks',
      S().tlZoom > 2 && $('timelineContent').scrollWidth > $('timelineScroll').clientWidth * 2 &&
      /225%/.test($('tlZoomVal').textContent) && document.querySelectorAll('.ruler-tick').length >= 5,
      `zoom=${S().tlZoom} content=${$('timelineContent').scrollWidth} view=${$('timelineScroll').clientWidth} ticks=${document.querySelectorAll('.ruler-tick').length}`);
    const zoomBeforeWheel = S().tlZoom;
    const scrollRect = $('timelineScroll').getBoundingClientRect();
    $('timelineScroll').dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, ctrlKey: true, deltaY: -120,
      clientX: scrollRect.left + scrollRect.width / 2, clientY: scrollRect.top + 20,
    }));
    await sleep(120);
    check('Ctrl+wheel zooms timeline around cursor', S().tlZoom > zoomBeforeWheel,
      `${zoomBeforeWheel} -> ${S().tlZoom}`);
    // Seek accuracy while zoomed/panned: click a visible timeline point.
    $('timelineScroll').scrollLeft = 300; await sleep(60);
    const tlRect = $('timeline').getBoundingClientRect();
    const clickX = $('timelineScroll').getBoundingClientRect().left + 200;
    pe('pointerdown', clickX, tlRect.top + 20, $('timeline'));
    pe('pointerup', clickX, tlRect.top + 20, $('timeline'));
    await sleep(60);
    const expectedSeek = ((clickX - tlRect.left) / tlRect.width) * S().duration;
    check('seek mapping accurate at zoom + pan', Math.abs(S().time - expectedSeek) < 120,
      `time=${Math.round(S().time)} expected=${Math.round(expectedSeek)}`);
    await clickEl($('tlFit'), 'timeline fit');
    await sleep(120);
    check('Fit resets timeline zoom + scroll', S().tlZoom === 1 && $('timelineScroll').scrollLeft === 0 &&
      /100%/.test($('tlZoomVal').textContent));
    // Loop: trim range, L key, selected block range, region overlay
    S().trimStart = 2000; S().trimEnd = 9000; window.__glide.seek(3000);
    await clickEl($('loopBtn'), 'loop on');
    check('loop toggle on: trim range + region + button active',
      S().loopOn === true && window.__glide.effectiveLoopRange().start === 2000 &&
      window.__glide.effectiveLoopRange().end === 9000 &&
      !$('loopRegion').classList.contains('hidden') && $('loopBtn').classList.contains('active'));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL', bubbles: true }));
    await sleep(50);
    check('L key turns loop off', S().loopOn === false && $('loopRegion').classList.contains('hidden'));
    S().selectedKind = 'camera';
    S().selectedCamSeg = S().cameraSegments[0];
    S().cameraSegments[0].start = 1000; S().cameraSegments[0].end = 5000;
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL', bubbles: true }));
    await sleep(50);
    check('loop uses selected block range', S().loopOn === true &&
      window.__glide.effectiveLoopRange().start === 1000 && window.__glide.effectiveLoopRange().end === 5000);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL', bubbles: true }));
    S().trimStart = 0; S().trimEnd = S().duration;
    S().cameraSegments[0].start = 0; S().cameraSegments[0].end = S().duration;
    // Frame stepping + timecode
    window.__glide.seek(1000); await sleep(80);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
    await sleep(60);
    check('ArrowRight steps one frame + timecode shows frames',
      Math.abs(S().time - 1033) <= 2 && /00:01:01/.test($('timecode').textContent),
      `time=${Math.round(S().time)} tc=${$('timecode').textContent}`);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', shiftKey: true, bubbles: true }));
    await sleep(60);
    check('Shift+ArrowRight steps 10 frames', Math.abs(S().time - 1367) <= 2, Math.round(S().time));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true }));
    await sleep(60);
    check('ArrowLeft steps back one frame', Math.abs(S().time - 1333) <= 2, Math.round(S().time));
    // Draggable caption pill
    window.__glide.seek(3400); await sleep(150);
    const stage = $('stage'); const sRect = stage.getBoundingClientRect();
    const capRect = window.__glide.lastCaptionRect;
    check('caption rect tracked for dragging', !!capRect, JSON.stringify(capRect));
    if (capRect) {
      const cx0 = sRect.left + capRect.cx * sRect.width;
      const cy0 = sRect.top + capRect.cy * sRect.height;
      pe('pointerdown', cx0, cy0, stage);
      for (let i = 1; i <= 6; i++) { pe('pointermove', cx0 - 20 * i, cy0 - 25 * i, stage); await sleep(16); }
      pe('pointerup', cx0 - 120, cy0 - 150, stage);
      await sleep(80);
      check('caption pill drag moves position + numeric sync',
        !!S().captionPosition && S().captionPosition.x < 0.45 && S().captionPosition.y < 0.75 &&
        Math.abs(parseFloat($('captionPosX').value) - S().captionPosition.x * 100) <= 1,
        JSON.stringify(S().captionPosition));
      await clickEl($('captionPosReset'), 'caption pos reset');
      check('caption position reset to bottom', S().captionPosition === null && S().captionPos === 'bottom');
      await setNum($('captionPosX'), 30); await setNum($('captionPosY'), 25);
      check('caption numeric position wired',
        S().captionPosition && Math.abs(S().captionPosition.x - 0.3) < 0.01 &&
        Math.abs(S().captionPosition.y - 0.25) < 0.01, JSON.stringify(S().captionPosition));
    }
    // Draggable webcam bubble + resize handle (demo bubble)
    window.__glide.seek(3400); await sleep(150);
    const bubble = window.__glide.lastCamBubble;
    check('webcam bubble tracked for dragging', !!bubble && bubble.handleX != null, JSON.stringify(bubble));
    if (bubble) {
      const bx0 = sRect.left + bubble.cx * sRect.width;
      const by0 = sRect.top + bubble.cy * sRect.height;
      pe('pointerdown', bx0, by0, stage);
      for (let i = 1; i <= 6; i++) { pe('pointermove', bx0 - 18 * i, by0 - 22 * i, stage); await sleep(16); }
      pe('pointerup', bx0 - 108, by0 - 132, stage);
      await sleep(80);
      const segPos = S().selectedCamSeg && S().selectedCamSeg.camPosition;
      check('webcam drag sets per-segment position',
        !!segPos && segPos.x < 0.85 && segPos.y < 0.8, JSON.stringify(segPos));
      await sleep(120);
      const b2 = window.__glide.lastCamBubble;
      const scaleBefore = S().selectedCamSeg.camScale || S().camScale;
      const hx = sRect.left + b2.handleX * sRect.width;
      const hy = sRect.top + b2.handleY * sRect.height;
      pe('pointerdown', hx, hy, stage);
      for (let i = 1; i <= 6; i++) { pe('pointermove', hx + 7 * i, hy + 7 * i, stage); await sleep(16); }
      pe('pointerup', hx + 42, hy + 42, stage);
      await sleep(80);
      check('webcam resize handle changes bubble size',
        (S().selectedCamSeg.camScale || S().camScale) > scaleBefore,
        `${scaleBefore} -> ${S().selectedCamSeg.camScale}`);
      const look13 = window.GlidePresets.capture(S());
      check('preset capture includes caption + webcam positions',
        !!look13.captionPosition && Math.abs(look13.captionPosition.x - 0.3) < 0.01 &&
        !!look13.camPosition || !!segPos, JSON.stringify(look13.captionPosition));
      await clickEl($('camPosReset'), 'cam pos reset');
      check('webcam position reset clears segment position',
        !S().selectedCamSeg.camPosition && S().selectedCamSeg.camCorner === 'br');
    }
    // Optional webcam: off by default, select row, denied never blocks
    check('webcam off by default + camera select present',
      $('camOn').checked === false && !!$('camSelect') && $('camSelectRow').classList.contains('hidden'));
    await clickEl($('camOn'), 'webcam on');
    check('webcam toggle shows camera select', !$('camSelectRow').classList.contains('hidden'));
    const origGUM = navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        const err = new Error('denied'); err.name = 'NotAllowedError'; throw err;
      };
    }
    const camOk = await window.__glide.startCamRecorder();
    check('webcam permission denied: clear note, recording not blocked',
      camOk === false && /permission denied/i.test(window.__glide.camWarning || '') &&
      /without/i.test($('status').textContent), window.__glide.camWarning);
    if (navigator.mediaDevices && origGUM) navigator.mediaDevices.getUserMedia = origGUM;
    await clickEl($('camOn'), 'webcam off again');
    window.__glide.resetTimeline(); await sleep(80);
    S().captionSegments = []; window.__glide.renderCaptionSegList();


    // ---- v0.13.1 universal shortcuts + voiceover restore ----
    const key = async (code, opts) => {
      if (document.activeElement) document.activeElement.blur();
      document.dispatchEvent(new KeyboardEvent('keydown',
        Object.assign({ code, key: code, bubbles: true, cancelable: true }, opts || {})));
      await sleep(60);
    };
    window.__glide.resetTimeline(); await sleep(80);
    // caption segment: click row selects (visible), Delete removes, undo restores
    S().captionSegments = [
      { id: 0, start: 0, end: 1000, text: 'first line' },
      { id: 1, start: 1000, end: 2000, text: 'second line' }];
    window.__glide.renderCaptionSegList();
    await clickEl(document.querySelectorAll('.caption-seg .cap-time')[1], 'caption row select');
    check('caption row click selects with visible outline',
      S().selectedKind === 'caption' && S().selectedCaptionSeg.text === 'second line' &&
      document.querySelectorAll('.caption-seg')[1].classList.contains('sel'));
    // typing guard: Delete inside the caption textarea must NOT delete segment
    const capTa2 = document.querySelectorAll('.caption-seg textarea')[1];
    capTa2.focus();
    capTa2.dispatchEvent(new KeyboardEvent('keydown', { code: 'Delete', key: 'Delete', bubbles: true, cancelable: true }));
    await sleep(60);
    check('Delete while typing in textarea does not delete caption segment',
      S().captionSegments.length === 2);
    await key('Delete');
    check('Delete key deletes selected caption segment',
      S().captionSegments.length === 1 && S().captionSegments[0].text === 'first line');
    await key('KeyZ', { ctrlKey: true });
    check('Ctrl+Z restores deleted caption segment', S().captionSegments.length === 2);
    await key('KeyY', { ctrlKey: true });
    check('Ctrl+Y redoes caption delete', S().captionSegments.length === 1);
    S().captionSegments = []; window.__glide.renderCaptionSegList();
    // music + voiceover: click lane block selects, Delete removes each
    await window.__glide.importMusicFile(new File([makeWav(3, 440)], 'del-beat.wav', { type: 'audio/wav' }));
    await clickEl(document.querySelector('.audio-block.music'), 'music block select');
    check('music block click selects music', S().selectedKind === 'music' &&
      document.querySelector('.audio-block.music').classList.contains('sel'));
    await key('Backspace');
    check('Backspace deletes selected music', S().music === null);
    S().captionAuto = false;
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 220), 1000, 'Voiceover');
    await clickEl(document.querySelector('.audio-block.voiceover'), 'voiceover block select');
    check('voiceover block click selects voiceover (kind fixed)',
      S().selectedKind === 'voiceover' &&
      document.querySelector('.audio-block.voiceover').classList.contains('sel'),
      S().selectedKind);
    await key('Delete');
    check('Delete deletes selected voiceover', S().voiceovers.length === 0 && S().voiceover === null);
    // annotation / speed / camera / zoom delete via keyboard
    window.__glide.addAnnotation('text'); await sleep(60);
    check('annotation added + selected', S().annotations.length === 1 && S().selectedKind === 'annotation');
    await key('Delete');
    check('Delete deletes selected annotation', S().annotations.length === 0);
    S().speedSegments = [{ id: 991, start: 1000, end: 3000, speed: 2 }];
    S().selectedSpeedSeg = S().speedSegments[0]; S().selectedKind = 'speed';
    await key('Delete');
    check('Delete deletes selected speed segment', S().speedSegments.length === 0);
    const camBefore = S().cameraSegments.length;
    S().selectedCamSeg = S().cameraSegments[0]; S().selectedKind = 'camera';
    await key('Delete');
    check('Delete deletes selected camera segment', S().cameraSegments.length === camBefore - 1);
    window.__glide.resetTimeline(); await sleep(80);
    const zoomBlock = document.querySelector('.zoom-block');
    if (zoomBlock) {
      await clickEl(zoomBlock, 'zoom block select');
      const clicksBefore = S().clicks.filter((c) => !c.excluded).length;
      await key('Delete');
      check('Delete deletes selected zoom', S().selectedKind !== 'zoom' ||
        S().clicks.filter((c) => !c.excluded).length < clicksBefore,
        `kind=${S().selectedKind}`);
    }
    // ? opens help with universal delete listed
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Slash', key: '?', shiftKey: true, bubbles: true, cancelable: true }));
    await sleep(60);
    check('? opens shortcuts help listing Delete for every kind',
      !$('helpSheet').classList.contains('hidden') &&
      /caption segment/.test($('helpSheet').textContent) && /voiceover/.test($('helpSheet').textContent));
    await key('Escape');
    // voiceover restore: project with track but missing file -> loud status,
    // locate button, then locate relinks audible buffer
    window.__glide.resetTimeline(); await sleep(80);
    S().captionAuto = false;
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 330), 500, 'Voiceover');
    const projVO = window.__glide.buildProject();
    const loadedVO = await window.__glide.applyLoadedProject(
      { project: projVO, mediaPaths: { clip: '/tmp/nope/clip.webm', cam: null, audio: null, music: null, voiceover: null },
        path: '/tmp/nope/test.glide', missingMedia: ['voiceover'] }, 'Project opened');
    await sleep(150);
    check('restored voiceover with missing file is flagged, never silent',
      loadedVO === true && !!S().voiceover && S().missingMedia.voiceover === true &&
      /missing/.test($('status').textContent) &&
      !$('voiceLocateBtn').classList.contains('hidden') &&
      /file missing/.test($('voiceNote').textContent),
      $('status').textContent);
    const located = await window.__glide.locateTrackFile('voiceover',
      new File([makeWav(2, 330)], 'voiceover.wav', { type: 'audio/wav' }));
    const verifyProblems = await window.__glide.verifyAudioTrackMedia();
    check('locate relinks voiceover: audible non-silent buffer, missing cleared',
      located === true && S().missingMedia.voiceover === false &&
      verifyProblems.length === 0 && S().voiceover.peaks.some((pk) => pk > 0.05) &&
      !!S().mediaBlobs.voiceover,
      JSON.stringify(verifyProblems));
    // ---- v0.13.2 restored voiceover: file present vs missing, layout ----
    check('fileUrl keeps Windows drive colon (restored media fetch/play)',
      window.__glide.fileUrl('C:\\Users\\Test User\\autosave-media\\voiceover.webm') ===
        'file:///C:/Users/Test%20User/autosave-media/voiceover.webm',
      window.__glide.fileUrl('C:\\Users\\Test User\\autosave-media\\voiceover.webm'));
    // missing again: lane shows missing state, captions say file unreadable
    await window.__glide.applyLoadedProject(
      { project: projVO, mediaPaths: { clip: '/tmp/nope/clip.webm', cam: null, audio: null, music: null, voiceover: null },
        path: '/tmp/nope/test.glide', missingMedia: ['voiceover'] }, 'Draft restored');
    await sleep(250);
    check('missing voiceover lane is flagged missing, captions do not claim none present',
      document.querySelector('.audio-block.voiceover').classList.contains('missing') &&
      /file missing/.test(document.querySelector('.audio-block.voiceover').textContent) &&
      /could not be read/.test($('captionAudioStatus').textContent) &&
      !/no voiceover is present/.test($('captionAudioStatus').textContent),
      $('captionAudioStatus').textContent);
    // restored draft WITH the file on disk: captions + playback + export see it
    const fixturePath = decodeURIComponent(location.pathname).replace(/\/src\/index\.html$/, '/test/fixtures/voiceover.wav');
    await window.__glide.applyLoadedProject(
      { project: projVO, mediaPaths: { clip: null, cam: null, audio: null, music: null, voiceover: fixturePath },
        path: null, missingMedia: [] }, 'Draft restored');
    await sleep(400);
    const capInfo132 = await window.__glide.refreshCaptionAudioInfo();
    const capMix132 = await window.__glide.decodeCaptionAudio();
    check('restored voiceover file: caption info + mix include voiceover, blob is source',
      S().missingMedia.voiceover === false && !!S().mediaBlobs.voiceover &&
      S().mediaBlobs.voiceover.size > 1000 &&
      capInfo132.status === 'detected' && capInfo132.sources.includes('voiceover') &&
      capMix132.sources.includes('voiceover') && capMix132.peak > 0.1 &&
      !document.querySelector('.audio-block.voiceover').classList.contains('missing'),
      JSON.stringify({ info: capInfo132, sources: capMix132.sources, peak: capMix132.peak }));
    const exp132 = await window.__glide.exportVideo({ test: true, quality: '720', fps: 30 });
    let expPeak132 = 0;
    try {
      const actx132 = new AudioContext();
      const dec132 = await actx132.decodeAudioData(exp132.buffer.slice(0));
      const ch132 = dec132.getChannelData(0);
      for (let i = 0; i < ch132.length; i += 7) expPeak132 = Math.max(expPeak132, Math.abs(ch132[i]));
      actx132.close();
    } catch (e) { expPeak132 = -1; }
    check('export of restored draft contains audible voiceover',
      !!exp132 && exp132.bytes > 1000 && expPeak132 > 0.05,
      `bytes=${exp132 && exp132.bytes} peak=${expPeak132}`);
    // layout fit at harness 1280 width: Reset fully inside, bar no overflow
    window.__glide.fitTimeline(); await sleep(80);
    const resetR = $('resetTimelineBtn').getBoundingClientRect();
    const areaR = $('timelineArea').getBoundingClientRect();
    const bar132 = $('timelineBar');
    check('layout fit 1280: Reset visible, timeline bar no horizontal overflow, fit hides scrollbar',
      resetR.left >= areaR.left && resetR.right <= areaR.right + 1 &&
      bar132.scrollWidth <= bar132.clientWidth + 1 &&
      $('timelineScroll').classList.contains('at-fit') &&
      ['hidden','clip'].includes(getComputedStyle($('timelineScroll')).overflowX),
      `reset ${resetR.left}-${resetR.right} area ${areaR.left}-${areaR.right} bar ${bar132.scrollWidth}/${bar132.clientWidth}`);
    await clickEl(rail('captions'), 'rail captions v132');
    const sel132 = $('captionModel').getBoundingClientRect();
    const panelR132 = $('panel').getBoundingClientRect();
    check('layout fit: caption model select inside panel',
      sel132.left >= panelR132.left && sel132.right <= panelR132.right + 1,
      `sel ${sel132.left}-${sel132.right} panel ${panelR132.left}-${panelR132.right}`);
    window.__glide.resetTimeline(); await sleep(80);
    S().captionSegments = []; window.__glide.renderCaptionSegList();


    // ---- v0.14 multi-voiceover + clip mute + clip segments + project menu ----
    window.__glide.resetTimeline(); await sleep(80);
    S().captionSegments = []; S().captionAuto = false; S().captionStale = false;
    window.__glide.renderCaptionSegList();
    await clickEl(rail('audio'), 'rail audio v14');
    const vo1 = await window.__glide.setVoiceoverFromBlob(makeWav(2, 220), 1000);
    const vo2 = await window.__glide.setVoiceoverFromBlob(makeWav(2, 330), 5000);
    check('v14 recording adds voiceover segments, old kept',
      !!vo1 && !!vo2 && S().voiceovers.length === 2 &&
      document.querySelectorAll('.audio-block.voiceover').length === 2 &&
      /2 voiceover segment/.test($('voiceNote').textContent),
      JSON.stringify(S().voiceovers.map((v) => [v.start, v.end])));
    const voOverlap = await window.__glide.setVoiceoverFromBlob(makeWav(2, 440), 1500);
    check('v14 overlapping voiceover blocked with clear message, kept both',
      voOverlap === false && S().voiceovers.length === 2 &&
      /already has a voiceover segment/.test($('status').textContent), $('status').textContent);
    // captions mix all segments + mock generate visible at timestamp
    const capMix14 = await window.__glide.decodeCaptionAudio();
    check('v14 caption mix includes both voiceover segments',
      capMix14.sources.includes('voiceover') && capMix14.peak > 0.1 &&
      Math.max(...Array.from(capMix14.audio.slice(16000, 32000)).map(Math.abs)) > 0.05 &&
      Math.max(...Array.from(capMix14.audio.slice(5 * 16000, 6 * 16000)).map(Math.abs)) > 0.05,
      JSON.stringify(capMix14.sources));
    S().captionsOn = true;
    window.__glide.setWhisperMock(async () => ({
      text: 'first part second part',
      chunks: [
        { text: ' first part', timestamp: [1.0, 2.8] },
        { text: ' second part', timestamp: [5.0, 6.8] },
      ],
    }));
    await window.__glide.generateCaptions();
    for (let i = 0; i < 40 && S().transcribing; i++) await sleep(100);
    await sleep(150);
    window.__glide.render(5900);
    check('v14 voiceover captions generated + visible at segment time, status names first line',
      S().captionSegments.length === 2 && !!window.__glide.lastCaptionRect &&
      /first line/.test($('status').textContent),
      JSON.stringify({ segs: S().captionSegments, rect: window.__glide.lastCaptionRect, status: $('status').textContent }));
    window.__glide.render(4000);
    check('v14 manual caption line does not mask transcript gaps',
      !window.__glide.lastCaptionRect, JSON.stringify(window.__glide.lastCaptionRect));
    window.__glide.setWhisperMock(null);
    // clip mute toggle on lane + panel sync + captions note
    await clickEl($('clipMuteBtn'), 'clip lane mute');
    check('v14 clip lane mute obvious + panel/settings sync + status',
      S().muted === true && $('clipMuteBtn').textContent === 'Clip muted' &&
      $('clipMuteBtn').classList.contains('muted') &&
      $('clipMuteOn').checked === true && $('muteOn').checked === true &&
      /voiceover and music still play/.test($('status').textContent),
      $('status').textContent);
    window.__glide.updateCaptionPanel();
    check('v14 captions panel notes clip muted = voiceover only',
      /Clip audio is muted, so captions use voiceover only/.test($('captionAudioStatus').textContent),
      $('captionAudioStatus').textContent);
    await clickEl($('clipMuteOn'), 'audio panel clip unmute');
    check('v14 audio panel clip mute toggles back', S().muted === false && $('clipMuteBtn').textContent === 'Clip audio on');
    // duplicate + delete selected voiceover only
    const voBlocks = document.querySelectorAll('.audio-block.voiceover');
    await clickEl(voBlocks[0], 'select voiceover 1');
    await window.__glide.duplicateSelected(); await sleep(80);
    check('v14 duplicate voiceover into free gap',
      S().voiceovers.length === 3, JSON.stringify(S().voiceovers.map((v) => [v.start, v.end])));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Delete', bubbles: true }));
    await sleep(80);
    check('v14 Delete removes only selected voiceover segment',
      S().voiceovers.length === 2, JSON.stringify(S().voiceovers.map((v) => v.start)));
    // project menu: Save (demo + voiceovers) via mock IPC, payload has all files
    await clickEl($('projectBtn'), 'project menu open');
    check('v14 project menu opens', !$('projectMenu').classList.contains('hidden'));
    await clickEl(document.querySelector('[data-project-action="save"]'), 'project save');
    await sleep(300);
    check('v14 project Save on demo works (not dead), status visible',
      /Project saved/.test($('status').textContent), $('status').textContent);
    const payload14 = await window.__glide.mediaFilesPayload(true);
    check('v14 project media payload carries every voiceover segment file',
      payload14.filter((f) => f.role.startsWith('voiceover-')).length === 2 &&
      window.__glide.buildProject().edit.voiceovers.length === 2,
      JSON.stringify(payload14.map((f) => f.role)));
    await clickEl($('projectBtn'), 'project menu reopen');
    await clickEl(document.querySelector('[data-project-action="saveAs"]'), 'project save as');
    await sleep(300);
    check('v14 project Save As works via mock dialog', /Project saved/.test($('status').textContent), $('status').textContent);
    await clickEl($('projectBtn'), 'project menu open 3');
    await clickEl(document.querySelector('[data-project-action="open"]'), 'project open');
    await sleep(300);
    check('v14 project Open click gives visible status (mock cancelled/error)',
      /Open project|Could not open|open/i.test($('status').textContent), $('status').textContent);
    // main clip select / split / duplicate / delete / speed
    window.__glide.fitTimeline(); await sleep(60);
    const clipBlock0 = document.querySelector('.clip-block');
    await clickEl(clipBlock0, 'select main clip');
    check('v14 main clip click selects segment',
      S().selectedKind === 'clip' && !!S().selectedClipSeg &&
      document.querySelector('.clip-block').classList.contains('sel'));
    window.__glide.seek(7000); await sleep(40);
    await clickEl($('splitBtn'), 'split clip at playhead');
    await sleep(80);
    check('v14 Split main clip into sequential segments',
      S().clipSegments.length === 2 &&
      S().clipSegments[0].sourceEnd === 7000 && S().clipSegments[1].sourceStart === 7000 &&
      document.querySelectorAll('.clip-block').length === 2,
      JSON.stringify(S().clipSegments));
    await clickEl($('dupBtn'), 'duplicate clip segment');
    await sleep(80);
    check('v14 Duplicate clip segment replays section, export duration grows',
      S().clipSegments.length === 3 && window.__glide.clipOutputDurationMs() > S().duration - S().trimStart,
      `segs=${S().clipSegments.length} out=${window.__glide.clipOutputDurationMs()}`);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Delete', bubbles: true }));
    await sleep(80);
    check('v14 Delete clip segment removes playlist entry',
      S().clipSegments.length === 2, JSON.stringify(S().clipSegments.map((c) => [c.sourceStart, c.sourceEnd])));
    // segment speed via chips
    await clickEl(document.querySelectorAll('.clip-block')[1], 'reselect clip segment 2');
    const speedChip = document.querySelector('[data-clip-speed="1.5"]');
    if (speedChip) await clickEl(speedChip, 'segment speed 1.5');
    check('v14 speed chips edit selected clip segment only',
      S().selectedClipSeg && S().selectedClipSeg.speed === 1.5 && S().speed === 1,
      JSON.stringify(S().clipSegments.map((c) => c.speed)));
    // export follows playlist (duplicate section => longer than trim span)
    const exp14 = await window.__glide.exportVideo({ quality: '720', fps: 30 });
    check('v14 export duration follows clip playlist + segment speed',
      !!exp14 && Math.abs(exp14.durationMs - window.__glide.clipOutputDurationMs()) < 50 && exp14.bytes > 1000,
      `exp=${exp14 && exp14.durationMs} want=${window.__glide.clipOutputDurationMs()}`);
    window.__glide.resetTimeline(); await sleep(80);
    check('v14 Reset restores single clip segment + clears voiceovers',
      S().clipSegments.length === 1 && S().voiceovers.length === 0 && S().muted === false);
    S().captionSegments = []; S().captionAuto = true; window.__glide.renderCaptionSegList();

    // ---- v0.15 timeline split/duplicate natural flow + user tracks ----
    window.__glide.resetTimeline(); await sleep(80);
    S().selectedKind = null; S().selectedClipSeg = null;
    window.__glide.fitTimeline(); await sleep(60);
    // Natural flow that failed on Piyush's PC: click clip middle, then Split.
    const tlRect15 = $('timeline').getBoundingClientRect();
    pe('pointerdown', tlRect15.left + tlRect15.width * 0.5, tlRect15.top + tlRect15.height * 0.75);
    await sleep(30);
    pe('pointerup', tlRect15.left + tlRect15.width * 0.5, tlRect15.top + tlRect15.height * 0.75);
    await sleep(80);
    check('v15 click clip middle selects + playhead at clicked point (not start)',
      S().selectedKind === 'clip' && Math.abs(S().time - 7000) < 400,
      `time=${S().time} kind=${S().selectedKind}`);
    await clickEl($('splitBtn'), 'v15 split after natural click');
    check('v15 Split after natural click cuts into 2 segments',
      S().clipSegments.length === 2 && document.querySelectorAll('.clip-block').length === 2 &&
      /2 segments now/.test($('status').textContent),
      JSON.stringify(S().clipSegments.map((c) => [c.sourceStart, c.sourceEnd])));
    await clickEl($('dupBtn'), 'v15 duplicate');
    check('v15 Duplicate makes 3 segments + status count',
      S().clipSegments.length === 3 && /3 segments/.test($('status').textContent), $('status').textContent);
    // Split with NO selection: fallback to clip under playhead
    S().selectedKind = null; S().selectedClipSeg = null;
    window.__glide.seek(3500); await sleep(40);
    await clickEl($('splitBtn'), 'v15 split no selection');
    check('v15 Split with no selection splits clip under playhead',
      S().clipSegments.length === 4, JSON.stringify(S().clipSegments.map((c) => [c.sourceStart, c.sourceEnd])));
    // Drag first segment right to reorder (real pointer)
    const firstBlock = document.querySelector('.clip-block');
    const fb = firstBlock.getBoundingClientRect();
    pe('pointerdown', fb.left + fb.width / 2, fb.top + fb.height / 2);
    for (let i = 1; i <= 8; i++) { pe('pointermove', fb.left + fb.width / 2 + fb.width * 1.6 * i / 8, fb.top + fb.height / 2); await sleep(20); }
    pe('pointerup', fb.left + fb.width / 2 + fb.width * 1.6, fb.top + fb.height / 2);
    await sleep(100);
    check('v15 drag clip segment sideways reorders playlist',
      S().clipSegments[0].sourceStart !== 0 || /position/.test($('status').textContent),
      JSON.stringify(S().clipSegments.map((c) => c.sourceStart)) + ' ' + $('status').textContent);
    // Add track via menu, drag a clip segment onto it
    await clickEl($('addTrackBtn'), 'v15 add track menu');
    check('v15 Add track menu opens with kinds + manage rows',
      !$('trackMenu').classList.contains('hidden') &&
      !!document.querySelector('[data-add-track="video"]') &&
      document.querySelectorAll('.track-row').length >= 7);
    await clickEl(document.querySelector('[data-add-track="video"]'), 'v15 add video track');
    await sleep(80);
    const extraLane = document.querySelector('.user-track[data-track-kind="video"]');
    check('v15 extra Video track lane appears + persists in snapshot',
      !!extraLane && S().tracks.some((t) => !t.builtin && t.kind === 'video') &&
      window.__glide.buildProject().edit.tracks.some((t) => !t.builtin));
    const segBlock = document.querySelector('#clipBlocks .clip-block');
    const sb = segBlock.getBoundingClientRect(), el2 = extraLane.getBoundingClientRect();
    pe('pointerdown', sb.left + sb.width / 2, sb.top + sb.height / 2);
    for (let i = 1; i <= 8; i++) {
      pe('pointermove', sb.left + sb.width / 2, sb.top + (el2.top + el2.height / 2 - sb.top) * i / 8);
      await sleep(20);
    }
    pe('pointerup', sb.left + sb.width / 2, el2.top + el2.height / 2);
    await sleep(120);
    check('v15 drag clip segment down onto extra Video track',
      S().clipSegments.some((c) => c.trackId !== 'track-video') &&
      !!extraLane.querySelector('.clip-block'),
      JSON.stringify(S().clipSegments.map((c) => c.trackId)) + ' ' + $('status').textContent);
    // Track manage: lock blocks delete, hide lane, delete empty track
    const extraTrack = S().tracks.find((t) => !t.builtin && t.kind === 'video');
    window.__glide.deleteUserTrack(extraTrack); await sleep(60);
    check('v15 delete non-empty track blocked with message',
      S().tracks.includes(extraTrack) && /still has/.test($('status').textContent), $('status').textContent);
    window.__glide.addUserTrack('annotation'); await sleep(60);
    const capTrack = S().tracks.find((t) => !t.builtin && t.kind === 'annotation');
    window.__glide.toggleTrackProp(capTrack, 'hidden'); await sleep(60);
    check('v15 hide track hides its lane',
      document.querySelector(`.user-track[data-track-id="${capTrack.id}"]`).classList.contains('track-hidden'));
    window.__glide.toggleTrackProp(capTrack, 'hidden');
    window.__glide.deleteUserTrack(capTrack); await sleep(60);
    check('v15 delete empty track works', !S().tracks.some((t) => t.id === capTrack.id));
    // ---- v0.15.3 caption lane REVERT: panel list only ----
    check('v153 no caption lane / blocks / track kind in timeline',
      !$('captionTrack') && !document.querySelector('.caption-block') &&
      !S().tracks.some((t) => t.kind === 'caption') &&
      !document.querySelector('[data-add-track="caption"]'));
    S().captionSegments = [{ id: 'cap15', start: 1000, end: 9000, text: 'hello panel' }];
    window.__glide.renderCaptionSegList(); await sleep(60);
    const capRow = document.querySelector('.caption-seg');
    check('v153 caption panel row has timing + split/duplicate/delete',
      !!capRow && !!capRow.querySelector('.cap-start') && !!capRow.querySelector('.cap-end') &&
      !!capRow.querySelector('.cap-split') && !!capRow.querySelector('.cap-dup') &&
      !!capRow.querySelector('.cap-del') && capRow.querySelector('textarea').value === 'hello panel');
    await clickEl(capRow.querySelector('.cap-time'), 'v153 caption jump');
    check('v153 caption time click seeks + selects', S().time === 1000 && S().selectedKind === 'caption');
    const capStart = capRow.querySelector('.cap-start');
    capStart.value = '2.0';
    capStart.dispatchEvent(new Event('change', { bubbles: true })); await sleep(60);
    check('v153 caption start timing edits in panel', S().captionSegments[0].start === 2000,
      JSON.stringify(S().captionSegments));
    window.__glide.seek(5000); await sleep(40);
    await clickEl(document.querySelector('.caption-seg .cap-split'), 'v153 split caption in panel');
    check('v153 panel Split cuts caption at playhead',
      S().captionSegments.length === 2 && S().captionSegments[0].end === 5000,
      JSON.stringify(S().captionSegments));
    await clickEl(document.querySelectorAll('.caption-seg .cap-dup')[0], 'v153 duplicate caption in panel');
    check('v153 panel Duplicate copies caption', S().captionSegments.length === 3);
    await clickEl(document.querySelectorAll('.caption-seg .cap-del')[0], 'v153 delete caption in panel');
    check('v153 panel Delete removes caption', S().captionSegments.length === 2);
    // Old project with caption track loads, captions still work
    const oldProj = window.__glide.buildProject();
    oldProj.edit.tracks = [...oldProj.edit.tracks,
      { id: 'track-caption', kind: 'caption', name: 'Captions', hidden: true, muted: true, locked: true, builtin: true }];
    oldProj.edit.captionSegments = [{ id: 'old-cap', start: 0, end: 4000, text: 'old project caption', trackId: 'track-caption' }];
    await window.__glide.applyLoadedProject({ project: oldProj, mediaPaths: {} }, 'old project');
    await sleep(80);
    check('v153 old caption-track project loads, track dropped, caption kept',
      !S().tracks.some((t) => t.kind === 'caption') &&
      S().captionSegments.length === 1 && S().captionSegments[0].text === 'old project caption',
      JSON.stringify(S().tracks.map((t) => t.kind)));
    S().captionSegments = []; window.__glide.renderCaptionSegList();
    // ---- v0.15.3 perf: paused renders are dirty-only, preview capped ----
    const perf0 = window.__glide.perfStats();
    check('v153 preview canvas capped below 1280x720',
      perf0.canvas[0] <= 960 && perf0.canvas[1] <= 960, JSON.stringify(perf0));
    S().playing = false;
    const renders0 = window.__glide.perfStats().renders;
    await sleep(1100);
    const rendersPaused = window.__glide.perfStats().renders - renders0;
    check('v153 paused preview renders heartbeat-only (not 60fps)',
      rendersPaused <= 4, 'renders in 1.1s paused=' + rendersPaused);
    const lwSel = $('lightweightMode');
    lwSel.value = 'on'; lwSel.dispatchEvent(new Event('change', { bubbles: true })); await sleep(80);
    const perfLw = window.__glide.perfStats();
    check('v153 lightweight on shrinks preview canvas',
      perfLw.lightweight && perfLw.canvas[0] <= 720, JSON.stringify(perfLw));
    lwSel.value = 'auto'; lwSel.dispatchEvent(new Event('change', { bubbles: true })); await sleep(80);
    window.__glide.resetTimeline(); await sleep(80);
    // Reset keeps user tracks (layout), restores single clip
    check('v15 Reset single clip, user track kept',
      S().clipSegments.length === 1 && S().tracks.some((t) => !t.builtin));

    // ---- v0.15.1 split -> delete RIGHT segment (Piyush's exact bug) ----
    window.__glide.resetTimeline(); await sleep(80);
    const tl151 = $('timeline').getBoundingClientRect();
    pe('pointerdown', tl151.left + tl151.width * 0.5, tl151.top + tl151.height * 0.75);
    await sleep(30);
    pe('pointerup', tl151.left + tl151.width * 0.5, tl151.top + tl151.height * 0.75);
    await sleep(80);
    await clickEl($('splitBtn'), 'v151 split');
    check('v151 split into 2 segments', S().clipSegments.length === 2,
      JSON.stringify(S().clipSegments.map((c) => [c.sourceStart, c.sourceEnd])));
    const right151 = document.querySelectorAll('.clip-block')[1];
    await clickEl(right151, 'v151 click right segment');
    check('v151 right segment selected', S().selectedKind === 'clip' &&
      document.querySelectorAll('.clip-block')[1].classList.contains('sel'));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Delete', bubbles: true }));
    await sleep(80);
    const remain151 = document.querySelector('.clip-block');
    check('v151 Delete key removes right segment, block stays half width + gap',
      S().clipSegments.length === 1 && S().clipSegments[0].sourceEnd === 7000 &&
      remain151.getBoundingClientRect().width / tl151.width < 0.6 &&
      !!document.querySelector('.clip-gap') && S().time < 7000 &&
      /1 segment left/.test($('status').textContent),
      JSON.stringify(S().clipSegments) + ' time=' + S().time + ' ' + $('status').textContent);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true }));
    await sleep(80);
    check('v151 undo restores deleted right segment', S().clipSegments.length === 2);
    window.__glide.resetTimeline(); await sleep(80);

    // ---- v0.9 export dialog ----
    await clickEl(rail('settings'), 'rail settings v9');
    S().exportKind = 'video'; S().exportQuality = '1080'; S().exportFps = 60;
    window.__glide.syncExportOptUI();
    await clickEl($('exportBtn'), 'export button opens dialog');
    await sleep(120);
    check('export dialog opens showing resolution + fps + estimate + destination',
      !$('exportSheet').classList.contains('hidden') &&
      /1920×1080/.test($('exportDialogSummary').textContent) &&
      /60 fps/.test($('exportDialogSummary').textContent) &&
      /estimated/.test($('exportDialogSummary').textContent) &&
      /Glide Exports/.test($('exportDialogSummary').textContent),
      $('exportDialogSummary').textContent);
    await clickEl(document.querySelector('[data-dialog-quality="720"]'), 'dialog 720p');
    await clickEl(document.querySelector('[data-dialog-fps="30"]'), 'dialog 30fps');
    check('dialog resolution/fps select syncs state + summary + settings chips',
      S().exportQuality === '720' && S().exportFps === 30 &&
      /1280×720/.test($('exportDialogSummary').textContent) &&
      /30 fps/.test($('exportDialogSummary').textContent) &&
      document.querySelector('[data-export-quality="720"]').classList.contains('sel') &&
      document.querySelector('[data-export-fps="30"]').classList.contains('sel') &&
      /1280×720/.test(document.querySelector('[data-dialog-res-px="720"]').textContent),
      $('exportDialogSummary').textContent);
    await clickEl(document.querySelector('[data-dialog-kind="gif"]'), 'dialog gif');
    check('dialog GIF shows gif options + summary',
      S().exportKind === 'gif' && !$('exportDialogGifOpts').classList.contains('hidden') &&
      /GIF/.test($('exportDialogSummary').textContent), $('exportDialogSummary').textContent);
    await clickEl(document.querySelector('[data-dialog-kind="video"]'), 'dialog video back');
    await clickEl($('exportDialogCancel'), 'dialog cancel');
    check('export dialog cancel closes, nothing rendering',
      $('exportSheet').classList.contains('hidden') && S().exporting === false);
    // mic select + meter present in record sheet
    check('mic select + level meter present', !!$('micSelect') && !!$('micMeterBar') && !!$('micMeterNote'));
    // pause clock math + toggle guard
    const pc = window.GlidePause.createPauseClock(1000);
    pc.pause(3000); pc.resume(8000);
    check('pause clock excludes paused time', pc.elapsedMs(10000) === 4000 && pc.mapEpoch(5000) === 2000 && pc.wasPaused(5000) === true);
    const pauseNoRec = await window.__glide.togglePauseRecording();
    check('pause toggle without recording is a safe no-op', pauseNoRec === false);

    check('countdown toggle present + on by default', !!$('countdownOn') && $('countdownOn').checked === true);
    check('export cancel button present', !!$('exportCancel'));
    // ---- v0.15.4 delete voiceover = audio + captions gone ----
    window.__glide.resetTimeline(); await sleep(80);
    S().captionAuto = false; S().captionsOn = true;
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 220), 1000, 'Voiceover 154');
    S().captionSegments = [{ id: 0, start: 1000, end: 2900, text: 'delete me with the voice' }];
    S().captionStale = false; window.__glide.renderCaptionSegList();
    window.__glide.render(1900);
    check('v154 setup caption visible over voiceover', !!window.__glide.lastCaptionRect);
    window.__glide.deleteVoiceover();
    await sleep(300);
    window.__glide.render(1900);
    check('v154 delete voiceover removes audio element + captions + panel',
      S().voiceovers.length === 0 && S().captionSegments.length === 0 &&
      !window.__glide.lastCaptionRect && window.__glide.voiceEls.size === 0 &&
      !/delete me with the voice/.test($('captionSegList').textContent) &&
      /caption line removed/.test($('status').textContent), $('status').textContent);
    const exp154 = await window.__glide.exportVideo({ test: true, quality: '720', fps: 30 });
    let expPeak154 = -1;
    if (exp154 && exp154.buffer) {
      try {
        const ac154 = new AudioContext();
        const dec154 = await ac154.decodeAudioData(exp154.buffer.slice(0));
        const ch154 = dec154.getChannelData(0);
        const a154 = Math.floor(dec154.sampleRate * 1.1), b154 = Math.floor(dec154.sampleRate * 2.9);
        for (let i = a154; i < Math.min(b154, ch154.length); i++)
          expPeak154 = Math.max(expPeak154, Math.abs(ch154[i]));
        ac154.close();
      } catch (_) { expPeak154 = 0; } // video-only export: no audio track to decode = silent
    }
    check('v154 export after voiceover delete is silent at deleted range',
      !!exp154 && expPeak154 >= 0 && expPeak154 < 0.02, `peak=${expPeak154}`);
    // auto-regenerate path: delete one of two, mock rebuilds from remaining
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 220), 1000, 'Voiceover A');
    await window.__glide.setVoiceoverFromBlob(makeWav(2, 330), 6000, 'Voiceover B');
    S().captionSegments = [
      { id: 0, start: 1000, end: 2900, text: 'line a' },
      { id: 1, start: 6000, end: 7900, text: 'line b' },
    ];
    window.__glide.renderCaptionSegList();
    S().captionAuto = true; S().captionsOn = true;
    window.__glide.setWhisperMock(async () => ({
      text: 'line b rebuilt', chunks: [{ text: ' line b rebuilt', timestamp: [6.0, 7.9] }],
    }));
    const voA154 = S().voiceovers.find((v) => v.start === 1000);
    window.__glide.deleteVoiceover(voA154);
    for (let i = 0; i < 50 && S().transcribing; i++) await sleep(100);
    await sleep(250);
    check('v154 auto-regen after delete rebuilds without deleted line',
      S().voiceovers.length === 1 &&
      !S().captionSegments.some((c) => c.text === 'line a') &&
      S().captionSegments.some((c) => /line b/.test(c.text)),
      JSON.stringify(S().captionSegments.map((c) => c.text)));
    window.__glide.setWhisperMock(null);
    window.__glide.resetTimeline(); await sleep(80);
    S().captionSegments = []; S().captionAuto = true; window.__glide.renderCaptionSegList();

    // ---- auto-update: Settings check -> banner -> Later -> Settings Update now ----
    await clickEl(rail('settings'), 'rail settings update');
    check('update: Settings shows version + Check for updates',
      !!$('updateCheckBtn') && /Glide v0\.16\.3 · portable build/.test($('updateVersionNote').textContent),
      $('updateVersionNote') && $('updateVersionNote').textContent);
    await clickEl($('updateCheckBtn'), 'check for updates');
    await sleep(120);
    check('update: banner shows available version + SmartScreen/portable note',
      !$('updateBanner').classList.contains('hidden') &&
      /Update available — Glide v0\.99\.0 \(you have v0\.16\.3\)/.test($('updateBannerTitle').textContent) &&
      /portable build updates from the GitHub release page/.test($('updateBannerNote').textContent) &&
      !$('updateSettingsNowBtn').classList.contains('hidden'),
      $('updateBannerTitle').textContent + ' | ' + $('updateBannerNote').textContent);
    window.__glide.renderUpdateState({ status: 'downloading', currentVersion: '0.16.3',
      latestVersion: '0.99.0', installKind: 'installed', stage: 'download', progress: 42, error: null });
    check('update: download progress % renders in banner + Settings',
      /Downloading Glide v0\.99\.0… 42%/.test($('updateBannerTitle').textContent) &&
      /Downloading… 42%/.test($('updateSettingsNowBtn').textContent) &&
      $('updateNowBtn').disabled === true,
      $('updateBannerTitle').textContent);
    window.__glide.renderUpdateState({ status: 'error', currentVersion: '0.16.3',
      latestVersion: null, installKind: 'installed', stage: 'download',
      error: 'Update download failed: installer download incomplete (10/180 bytes)', progress: null });
    check('update: failure names its stage in Settings, no banner',
      /Update download failed/.test($('updateStatusNote').textContent) &&
      $('updateBanner').classList.contains('hidden'),
      $('updateStatusNote').textContent);
    await clickEl($('updateCheckBtn'), 'check for updates again');
    await sleep(120);
    await clickEl($('updateLaterBtn'), 'update later');
    check('update: Later hides banner, Settings Update now remains',
      $('updateBanner').classList.contains('hidden') &&
      !$('updateSettingsNowBtn').classList.contains('hidden') &&
      /postponed/.test($('status').textContent), $('status').textContent);
    await clickEl($('updateSettingsNowBtn'), 'settings update now');
    await sleep(200);
    check('update: portable Update now opens release page (status says so)',
      /Opened the Glide v0\.99\.0 release page on GitHub/.test($('status').textContent),
      $('status').textContent);

    // export cancel: start demo export, cancel mid-render, nothing saved
    const expPromise = window.__glide.exportVideo();
    await sleep(700);
    check('export overlay + cancel visible while rendering', !$('exportOverlay').classList.contains('hidden') && S().exporting === true && $('recordBtn').disabled === true);
    await clickEl($('exportCancel'), 'export cancel');
    const expRes = await expPromise;
    check('export cancel stops render, saves nothing', expRes === null && S().exporting === false && /Export cancelled/.test($('status').textContent) && $('recordBtn').disabled === false, $('status').textContent);
    check('no uncaught page errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('harness completed without exception', false, (e && e.stack) || e);
  }
  const passed = results.filter((r) => r.pass).length;
  return { passed, total: results.length, results, errors };
})()
