'use strict';
const M = window.GlideMotion;
const Demo = window.GlideDemo;
const Proj = window.GlideProject;
const ProjMedia = window.GlideProjectMedia;
const Caps = window.GlideCaptions;
const PauseClock = window.GlidePause;
const XOpts = window.GlideExportOptions;
const Ann = window.GlideAnnotations;
const Presets = window.GlidePresets;
const Aud = window.GlideAudioTracks;
const ClipSegs = window.GlideClipSegments;
const Tracks = window.GlideTracks;
const Area = window.GlideArea;
const Perf = window.GlidePerf;
const Report = window.GlideReport;
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// Linux step 2: recording via Chromium capture — portal picker on
// Wayland, source grid on X11, single-cursor always. See
// docs/linux-spike.md. Windows paths below are untouched.
const GLIDE_PLATFORM = (window.glideAPI && window.glideAPI.platform) || 'win32';
const IS_LINUX = GLIDE_PLATFORM === 'linux';
let platformInfoCache = null;
async function getPlatformInfo() {
  if (platformInfoCache) return platformInfoCache;
  try {
    platformInfoCache = window.glideAPI.platformInfo
      ? await window.glideAPI.platformInfo()
      : { platform: GLIDE_PLATFORM, session: IS_LINUX ? 'unknown' : 'windows' };
  } catch (_) {
    platformInfoCache = { platform: GLIDE_PLATFORM, session: IS_LINUX ? 'unknown' : 'windows' };
  }
  return platformInfoCache;
}
const WAYLAND_RECORD_MESSAGE =
  'On Wayland, your system shows the screen/window picker when you start — ' +
  'Glide cannot list sources itself. The real cursor is recorded (Glide draws ' +
  'no second cursor). Wayland blocks global cursor/click tracking, so ' +
  'auto-zoom from clicks is unavailable here; add zooms manually on the timeline. ' +
  'No recording pill on Linux (it would appear in the recording) — stop from ' +
  'Glide or Ctrl+Shift+S (the shortcut may not fire on Wayland).';
const X11_RECORD_MESSAGE =
  'Pick a screen or window. The real cursor is recorded (Glide draws no ' +
  'second cursor). Cursor position is tracked for auto-zoom; click tracking ' +
  'needs the xinput tool, otherwise zooms are guessed from cursor pauses. ' +
  'No recording pill on Linux (it would appear in the recording) — stop from ' +
  'Glide or Ctrl+Shift+S.';

// Linux beta copy pass: no Windows-only wording on Linux, visible
// beta label. Windows copy in index.html is untouched.
function applyPlatformCopy() {
  if (!IS_LINUX) return;
  const logo = document.querySelector('.logo');
  if (logo && !document.getElementById('betaBadge')) {
    const badge = document.createElement('span');
    badge.id = 'betaBadge';
    badge.className = 'beta-badge';
    badge.textContent = 'Linux beta';
    logo.appendChild(badge);
  }
  const helpSub = $('helpSub');
  if (helpSub) helpSub.textContent =
    'Linux beta: record via the system picker on Wayland or the source grid ' +
    'on X11. The real cursor is recorded — Glide draws no second cursor, and ' +
    'the smoothed redrawn cursor is Windows-only for now. Or drag an MP4, ' +
    'WebM or MOV anywhere onto Glide to edit it. Exports save to ' +
    'Videos/Glide Exports; the folder icon opens it.';
  const helpStop = $('helpStopRow');
  if (helpStop) helpStop.textContent =
    'Stop recording (no recording pill on Linux — it would appear in the ' +
    'recording — so stop from the Glide window; Ctrl+Shift+S may not fire ' +
    'on Wayland compositors)';
  const cursorNote = $('cursorStyleNote');
  if (cursorNote) cursorNote.textContent =
    'Style + auto-hide apply to Glide\'s drawn cursor (demo). Linux ' +
    'recordings keep the real cursor; the smoothed redrawn cursor is ' +
    'Windows-only for now.';
  const osLabel = $('reportOsLabel');
  if (osLabel && osLabel.firstChild) osLabel.firstChild.textContent = 'OS version\n        ';
  const clearBtn = document.querySelector('[data-report-clear="reportWindowsVersion"]');
  if (clearBtn) {
    clearBtn.title = 'Remove OS version from the report';
    clearBtn.setAttribute('aria-label', 'Remove OS version from the report');
  }
}

// 23 wallpaper gradients for the Frame panel grid (first = reference purple).
const BGS = [
  ['#7b2ff7', '#e040a0', '#5b2ee5'], ['#bcd8e8', '#40566b', '#1d2733'],
  ['#ff5a3c', '#c62b8f', '#7b2ff7'], ['#9fc7d9', '#31536b', '#16222c'],
  ['#123d24', '#2e7d46', '#0d2c1a'], ['#ff8a3c', '#e040a0', '#3b82f6'],
  ['#ff3c78', '#ff7a3c', '#ffb03c'], ['#d9e6ee', '#7d94a6', '#3c4c5a'],
  ['#e040a0', '#a02fd0', '#7b2ff7'], ['#3b82f6', '#e040a0', '#ffb03c'],
  ['#cfe3ee', '#5d7d94', '#24333f'], ['#f2c48d', '#b07a45', '#3d2a18'],
  ['#f4f4f6', '#d5d8e0', '#aeb4c2'], ['#ff5a3c', '#8f3df0', '#3b82f6'],
  ['#ffb03c', '#e040a0', '#5b3df0'], ['#28c8b8', '#1d8fd0', '#2563eb'],
  ['#e8f2f8', '#b8cfdd', '#8aa8bc'], ['#7ee08a', '#2ea86a', '#1d7d5a'],
  ['#ffd23c', '#ff7a3c', '#e040a0'], ['#3b82f6', '#5b3df0', '#7b2ff7'],
  ['#f2f2f4', '#e3c3d4', '#c49ab2'], ['#1d4d33', '#14402a', '#0f2c1d'],
  ['#ffd23c', '#ff5a3c', '#c62b8f'],
];
const FORMATS = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960] };
// Background tabs (v0.6): every tab is a real, wired background kind.
const ANIM_BGS = [ // animated gradients: hue drifts + light blobs orbit in render(t)
  ['#2b1055', '#7597de', '#e040a0'], ['#0f2027', '#2c5364', '#28c8b8'],
  ['#3a1c71', '#d76d77', '#ffaf7b'], ['#134e5e', '#71b280', '#f9d976'],
  ['#232526', '#414345', '#8e9eab'], ['#41295a', '#2f0743', '#e040a0'],
  ['#1a2a6c', '#b21f1f', '#fdbb2d'], ['#0f0c29', '#302b63', '#24243e'],
];
const SOLID_BGS = ['#111114', '#1c1c22', '#ffffff', '#f4f1ea', '#2563eb', '#5b3df0',
  '#0f766e', '#be123c', '#b45309', '#334155', '#701a3a', '#14532d'];
const GRADIENT_BGS = [
  ['#f6d365', '#fda085'], ['#a8edea', '#fed6e3'], ['#667eea', '#764ba2'],
  ['#89f7fe', '#66a6ff'], ['#fddb92', '#d1fdff'], ['#cd9cf2', '#f6f3ff'],
  ['#0ba360', '#3cba92'], ['#fc4a1a', '#f7b733'], ['#232526', '#414345'],
  ['#ff9a9e', '#fecfef'], ['#1e3c72', '#2a5298'], ['#ee9ca7', '#ffdde1'],
  // v0.17.4: dark premium set (issue #5), incl. black-white metallic.
  ['#0a0a0c', '#c0c4cc'], ['#101014', '#3a3f4a'], ['#0d1020', '#2b3a67'],
  ['#160d24', '#4c2a85'], ['#0c1a17', '#1f4d3f'], ['#1a0f14', '#5c2438'],
];
const BG_KINDS = ['wallpaper', 'animated', 'solid', 'gradient', 'none', 'custom'];
let customBgImage = null; // HTMLImageElement for uploaded custom background

const state = {
  mode: 'demo',               // 'demo' | 'recorded' (recorded covers imports too)
  sourceKind: 'demo',         // 'demo' | 'recording' | 'imported'
  importedName: null, exportsFolderPath: null,
  duration: Demo.DURATION,
  clicks: Demo.CLICKS.map((c) => Object.assign({}, c)),
  samplesRaw: Demo.samples(),
  samplesSmooth: [],
  segments: [],
  format: '16:9',
  bg: 0, bgKind: 'wallpaper', bgAnim: 0, bgSolid: 0, bgGradient: 0,
  bgCustomColor: '#5b3df0', bgCustomImage: null, // dataURL or null
  padding: 18, radius: 0, bgBlur: 0, shadow: 35, removeBg: false,
  zoomOn: true, zoomStrength: 1.8,
  cursorSmooth: true, cursorShow: true, faceOn: true,
  cursorStyle: 'arrow', cursorAutoHide: true, cursorHideDelayMs: 2000, cursorFadeMs: 350,
  clickSoundOn: false, clickSoundVolume: 0.5, clickSoundStyle: 'soft',
  captionsOn: true,
  playing: false,
  time: 0,                    // ms, demo clock / mirror of video time
  srcW: Demo.W, srcH: Demo.H,
  hasCam: false,
  exporting: false, exportCancelled: false, dirtyProject: false,
  previewFullscreen: false,
  cursorMode: 'native',
  hasAudio: false,
  // v0.3 editing state
  trimStart: 0, trimEnd: Demo.DURATION,
  speed: 1, volume: 1, muted: false, cursorScale: 1,
  exportKind: 'video',           // 'video' | 'gif'
  manualZooms: [],               // [{t,x,y,zoomOverride,manual:true}]
  rippleOn: true, highlightOn: false, trailOn: true,
  selectedZoom: null,            // segment object selected in timeline/panel
  speedSegments: [], selectedSpeedSeg: null,
  cameraSegments: [{ id: 1, start: 0, end: Demo.DURATION, enabled: true }],
  selectedCamSeg: null, camScale: 1, camCorner: 'br', camPosition: null,
  excludedClicks: new Set(),     // click timestamps whose zoom was deleted
  zoomOverrides: new Map(),      // click t -> per-zoom strength
  snapOn: true,                  // snap timeline drags to playhead/clicks/edges
  selectedKind: null,            // clip|zoom|speed|camera|annotation|music|voiceover|caption
  selectedCaptionSeg: null, missingMedia: { music: false, voiceover: false },
  // v0.14 main clip playlist + multi-voiceover segments
  clipSegments: ClipSegs.normalizeClipSegments(null, Demo.DURATION),
  selectedClipSeg: null, clipPlayIndex: 0,
  voiceovers: [], selectedVoiceover: null, voiceMedia: {},
  // v0.8 captions / export / project
  captionSegments: [],
  captionVocab: String(localStorage.getItem('glideCaptionVocab') || '').slice(0, 300),
  captionSize: 1, captionPos: 'bottom', captionPosition: null, captionStyle: Caps.normalizeCaptionStyle(null), captionOffsetMs: 0, transcribing: false,
  captionAuto: localStorage.getItem('glideCaptionAuto') !== '0',
  captionAudioInfo: { status: 'demo', sources: [], durationMs: 0, peak: null, rms: null }, captionStale: false,
  manualCaptionSuppressed: false, // transcript deleted with its voiceover: manual line must not resurrect
  captionError: null, captionErrorRaw: null, audioSources: [],
  exportQuality: '1080', exportFps: 60, gifFps: 12, gifWidth: 640,
  projectPath: null, projectName: 'Demo recording',
  mediaBlobs: { clip: null, cam: null, audio: null, music: null, voiceover: null },
  mediaPaths: { clip: null, cam: null, audio: null, music: null, voiceover: null },
  mediaExts: { clip: 'webm', cam: 'webm', audio: 'webm', music: 'mp3', voiceover: 'webm' },
  annotations: [], selectedAnnotation: null,
  music: null, voiceover: null, ducking: Aud.normalizeDucking(null),
  voiceCleanup: { enabled: false, strength: 100 }, voiceCleanupClipApplied: false,
  voicePeaks: [], voiceRecording: false,
  presetStore: Presets.parseStore(localStorage.getItem('glideStylePresets')),
  // v0.13 timeline view (not in snapshots: view-only) + loop playback
  tlZoom: 1, loopOn: false, loopRange: null,
  tracks: Tracks.defaultTracks(), flashClipId: null,
  areaClip: null, // {width,height,cameraOn,zoomOn} for Area + Facecam clips
};
const DEFAULT_CAPTION = 'record once, look polished';
// ---- v0.5 snapshot / reset / undo model ----
// A snapshot is every editable thing: timeline (clicks incl. focus/disabled/
// lead/hold overrides, manual zooms, trim, speed + segments, camera segments)
// plus settings (format, wallpaper, frame, cursor, captions, audio, export).
// Captured when the demo/recording loads = the auto-made timeline + defaults
// that "Reset timeline" restores in one click. Undo/redo reuse snapshots.
let defaultSnapshot = null;
const undoStack = [], redoStack = [];
function snapshotState() {
  return M.cloneSnapshot({
    clicks: state.clicks, manualZooms: state.manualZooms,
    trimStart: state.trimStart, trimEnd: state.trimEnd,
    speed: state.speed, speedSegments: state.speedSegments,
    cameraSegments: state.cameraSegments, camScale: state.camScale, camCorner: state.camCorner, camPosition: state.camPosition,
    format: state.format, bg: state.bg, bgKind: state.bgKind, bgAnim: state.bgAnim,
    bgSolid: state.bgSolid, bgGradient: state.bgGradient,
    bgCustomColor: state.bgCustomColor, bgCustomImage: state.bgCustomImage,
    padding: state.padding, radius: state.radius,
    bgBlur: state.bgBlur, shadow: state.shadow, removeBg: state.removeBg,
    zoomOn: state.zoomOn, zoomStrength: state.zoomStrength,
    cursorSmooth: state.cursorSmooth, cursorShow: state.cursorShow, cursorScale: state.cursorScale,
    cursorStyle: state.cursorStyle, cursorAutoHide: state.cursorAutoHide,
    cursorHideDelayMs: state.cursorHideDelayMs, cursorFadeMs: state.cursorFadeMs,
    clickSoundOn: state.clickSoundOn, clickSoundVolume: state.clickSoundVolume,
    clickSoundStyle: state.clickSoundStyle,
    rippleOn: state.rippleOn, highlightOn: state.highlightOn, trailOn: state.trailOn,
    faceOn: state.faceOn, captionsOn: state.captionsOn,
    caption: $('captionText') ? $('captionText').value : DEFAULT_CAPTION,
    volume: state.volume, muted: state.muted, exportKind: state.exportKind,
    captionSegments: state.captionSegments, manualCaptionSuppressed: state.manualCaptionSuppressed,
    captionOffsetMs: state.captionOffsetMs, captionSize: state.captionSize, captionPos: state.captionPos, captionPosition: state.captionPosition, captionStyle: state.captionStyle, captionAuto: state.captionAuto, captionVocab: state.captionVocab,
    exportQuality: state.exportQuality, exportFps: state.exportFps,
    gifFps: state.gifFps, gifWidth: state.gifWidth,
    selZoomT: state.selectedZoom ? state.selectedZoom.clicks[0].t : null,
    selSpeedId: state.selectedSpeedSeg ? state.selectedSpeedSeg.id : null,
    selCamId: state.selectedCamSeg ? state.selectedCamSeg.id : null,
    annotations: state.annotations,
    music: state.music, voiceover: state.selectedVoiceover || state.voiceovers[0] || null,
    voiceovers: state.voiceovers, selVoiceId: state.selectedVoiceover ? state.selectedVoiceover.id : null,
    clipSegments: state.clipSegments,
    selClipId: state.selectedClipSeg ? state.selectedClipSeg.id : null,
    ducking: state.ducking, voiceCleanup: state.voiceCleanup,
    selAnnId: state.selectedAnnotation ? state.selectedAnnotation.id : null,
    selCapIdx: state.selectedCaptionSeg ? state.captionSegments.indexOf(state.selectedCaptionSeg) : null,
    presetStore: state.presetStore, tracks: state.tracks,
    selectedKind: state.selectedKind,
  });
}

// ---------- v0.16.1 renderer hardening ----------
// Every field restored from a project file / autosave / undo snapshot goes
// through sanitizeSnapshot first: it builds a complete, typed, clamped
// next state and throws on structurally malformed input, so a crafted
// .glide can neither inject markup nor half-apply over the current project.
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
function safeId(v, fallback) {
  return (typeof v === 'string' && SAFE_ID_RE.test(v)) ? v : fallback;
}
function sNum(v, dflt, lo, hi) {
  const n = (typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''))
    ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
}
function sBool(v, dflt) { return typeof v === 'boolean' ? v : dflt; }
function sStr(v, dflt, cap) {
  return typeof v === 'string'
    ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, cap || 500)
    : dflt;
}
function sHex(v, dflt) {
  return (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()))
    ? v.trim().toLowerCase() : dflt;
}
function sPick(v, allowed, dflt) { return allowed.includes(v) ? v : dflt; }
function sArr(raw, key, cap) {
  const v = raw ? raw[key] : undefined;
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error(`Invalid Glide project: edit.${key} must be a list.`);
  return v.slice(0, cap);
}
function sObj(raw, key) {
  const v = raw ? raw[key] : undefined;
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) {
    throw new Error(`Invalid Glide project: edit.${key} must be an object.`);
  }
  return v;
}
let sanitizeSeq = 0;
function dedupeIds(list, prefix) {
  const seen = new Set();
  for (const item of list) {
    if (seen.has(item.id)) item.id = `${prefix}-${++sanitizeSeq}-${Date.now().toString(36)}`;
    seen.add(item.id);
  }
  return list;
}
function sanitizeSnapshot(raw, durationMs) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid Glide project: edit state must be an object.');
  }
  const dur = Math.max(300, sNum(durationMs, state.duration || Demo.DURATION, 300, 86400000));
  const click = (c, i, manual) => {
    if (!c || typeof c !== 'object') return null;
    const out = {
      id: (typeof c.id === 'number' && Number.isFinite(c.id)) ? c.id : safeId(c.id, i + 1),
      t: Math.round(sNum(c.t, 0, 0, dur)),
      x: sNum(c.x, 0.5, 0, 1), y: sNum(c.y, 0.5, 0, 1),
      manual: manual || c.manual === true,
      disabled: c.disabled === true, excluded: c.excluded === true,
    };
    if (c.focusX !== undefined) out.focusX = sNum(c.focusX, out.x, 0, 1);
    if (c.focusY !== undefined) out.focusY = sNum(c.focusY, out.y, 0, 1);
    if (c.zoomOverride !== undefined && c.zoomOverride !== null) {
      out.zoomOverride = sNum(c.zoomOverride, 1.8, 1, 3);
    }
    if (c.leadMs !== undefined) out.leadMs = Math.round(sNum(c.leadMs, 0, 0, 10000));
    if (c.holdEndMs !== undefined) out.holdEndMs = Math.round(sNum(c.holdEndMs, 0, 0, dur));
    const gid = safeId(c.zoomGroup, null);
    if (gid) out.zoomGroup = gid;
    return out;
  };
  const segRange = (seg) => {
    const start = Math.round(sNum(seg && seg.start, 0, 0, Math.max(0, dur - 100)));
    const end = Math.round(sNum(seg && seg.end, start + 100, start + 100, dur));
    return { start, end };
  };
  const annotations = dedupeIds(
    sArr(raw, 'annotations', 2000).map((a) => Ann.normalize(a, dur)), 'ann');
  const voiceovers = dedupeIds(Aud.normalizeVoiceovers(
    sArr(raw, 'voiceovers', 500).length ? sArr(raw, 'voiceovers', 500)
      : (sObj(raw, 'voiceover') ? [raw.voiceover] : []), dur)
    .map((v) => ({ ...v, id: safeId(v.id, `voice-${++sanitizeSeq}`),
      trackId: safeId(v.trackId, 'track-voiceover'), name: sStr(v.name, 'Voiceover', 120) })), 'voice');
  const musicRaw = sObj(raw, 'music');
  const musicNorm = musicRaw ? Aud.normalizeMusic(musicRaw, dur) : null;
  const clipSegments = dedupeIds(ClipSegs.normalizeClipSegments(
    sArr(raw, 'clipSegments', 2000), dur)
    .map((c) => ({ ...c, id: safeId(c.id, `clip-${++sanitizeSeq}`),
      trackId: safeId(c.trackId, 'track-video'), speed: sNum(c.speed, 1, 0.25, 3) })), 'clip');
  const presetStoreRaw = sObj(raw, 'presetStore');
  return {
    clicks: sArr(raw, 'clicks', 20000).map((c, i) => click(c, i, false)).filter(Boolean),
    manualZooms: sArr(raw, 'manualZooms', 2000).map((c, i) => click(c, i, true)).filter(Boolean),
    trimStart: Math.min(Math.round(sNum(raw.trimStart, 0, 0, dur)),
      Math.round(sNum(raw.trimEnd, dur, 0, dur))),
    trimEnd: Math.max(Math.round(sNum(raw.trimStart, 0, 0, dur)),
      Math.round(sNum(raw.trimEnd, dur, 0, dur))),
    speed: sNum(raw.speed, 1, 0.25, 3),
    speedSegments: dedupeIds(sArr(raw, 'speedSegments', 2000)
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({ id: (typeof x.id === 'number' && Number.isFinite(x.id)) ? x.id
          : safeId(x.id, `speed-${++sanitizeSeq}`), ...segRange(x),
        speed: sNum(x.speed, 1, 0.25, 3), trackId: safeId(x.trackId, 'track-speed') })), 'speed'),
    cameraSegments: dedupeIds(sArr(raw, 'cameraSegments', 2000)
      .filter((x) => x && typeof x === 'object')
      .map((x, i) => ({ id: (typeof x.id === 'number' && Number.isFinite(x.id)) ? x.id
          : safeId(x.id, i + 1),
        ...segRange(x), enabled: x.enabled !== false,
        ...(x.camScale !== undefined ? { camScale: sNum(x.camScale, 1, 0.6, 1.6) } : {}),
        ...(x.camCorner !== undefined
          ? { camCorner: sPick(x.camCorner, ['tl', 'tr', 'bl', 'br'], 'br') } : {}),
        ...(x.camPosition !== undefined
          ? { camPosition: M.normalizePosition(x.camPosition) } : {}) })), 'cam'),
    camScale: sNum(raw.camScale, 1, 0.6, 1.6),
    camCorner: sPick(raw.camCorner, ['tl', 'tr', 'bl', 'br'], 'br'),
    camPosition: M.normalizePosition(sObj(raw, 'camPosition')),
    format: sPick(raw.format, ['16:9', '9:16', '1:1'], '16:9'),
    bg: Math.round(sNum(raw.bg, 0, 0, 22)),
    bgKind: sPick(raw.bgKind, BG_KINDS, 'wallpaper'),
    bgAnim: Math.round(sNum(raw.bgAnim, 0, 0, 7)),
    bgSolid: Math.round(sNum(raw.bgSolid, 0, 0, 11)),
    bgGradient: Math.round(sNum(raw.bgGradient, 0, 0, 11)),
    bgCustomColor: sHex(raw.bgCustomColor, '#5b3df0'),
    bgCustomImage: Presets.normalizeCustomImage(raw.bgCustomImage),
    padding: sNum(raw.padding, 18, 0, 40), radius: sNum(raw.radius, 0, 0, 40),
    bgBlur: sNum(raw.bgBlur, 0, 0, 30), shadow: sNum(raw.shadow, 35, 0, 100),
    removeBg: sBool(raw.removeBg, false),
    zoomOn: sBool(raw.zoomOn, true), zoomStrength: sNum(raw.zoomStrength, 1.8, 1.3, 2.6),
    cursorSmooth: sBool(raw.cursorSmooth, true), cursorShow: sBool(raw.cursorShow, true),
    cursorScale: sNum(raw.cursorScale, 1, 0.6, 2),
    cursorStyle: sPick(raw.cursorStyle, ['arrow', 'ring', 'dot'], 'arrow'),
    cursorAutoHide: sBool(raw.cursorAutoHide, true),
    cursorHideDelayMs: Math.round(sNum(raw.cursorHideDelayMs, 2000, 500, 6000)),
    cursorFadeMs: Math.round(sNum(raw.cursorFadeMs, 350, 80, 1000)),
    clickSoundOn: sBool(raw.clickSoundOn, false),
    clickSoundVolume: sNum(raw.clickSoundVolume, 0.5, 0, 1),
    clickSoundStyle: sPick(raw.clickSoundStyle, ['soft', 'pop', 'tick'], 'soft'),
    rippleOn: sBool(raw.rippleOn, true), highlightOn: sBool(raw.highlightOn, false),
    trailOn: sBool(raw.trailOn, true),
    faceOn: sBool(raw.faceOn, true), captionsOn: sBool(raw.captionsOn, true),
    caption: sStr(raw.caption, DEFAULT_CAPTION, 500),
    volume: sNum(raw.volume, 1, 0, 1), muted: sBool(raw.muted, false),
    exportKind: sPick(raw.exportKind, ['video', 'gif'], 'video'),
    captionSegments: sArr(raw, 'captionSegments', 10000)
      .filter((x) => x && typeof x === 'object' && typeof x.text === 'string')
      .map((x, i) => ({ id: i, ...segRange(x), text: sStr(x.text, '', 1000),
        ...(x.lowConf === true ? { lowConf: true } : {}),
        ...(x.srcClip === true ? { srcClip: true } : {}),
        ...(Array.isArray(x.srcVoiceIds)
          ? { srcVoiceIds: x.srcVoiceIds.slice(0, 500)
              .map((id) => safeId(id, null)).filter(Boolean) } : {}) }))
      .filter((x) => x.text.trim()),
    manualCaptionSuppressed: raw.manualCaptionSuppressed === true,
    captionOffsetMs: Caps.normalizeCaptionOffsetMs(raw.captionOffsetMs),
    captionSize: sNum(raw.captionSize, 1, 0.7, 1.5),
    captionPos: sPick(raw.captionPos, ['top', 'center', 'bottom'], 'bottom'),
    captionPosition: M.normalizePosition(sObj(raw, 'captionPosition')),
    captionStyle: Caps.normalizeCaptionStyle(sObj(raw, 'captionStyle')),
    captionAuto: sBool(raw.captionAuto, true),
    captionVocab: sStr(raw.captionVocab, '', 300),
    exportQuality: sPick(String(raw.exportQuality || '1080'), ['720', '1080', 'source'], '1080'),
    exportFps: [24, 30, 60].includes(Number(raw.exportFps)) ? Number(raw.exportFps) : 60,
    gifFps: [12, 15, 20].includes(Number(raw.gifFps)) ? Number(raw.gifFps) : 12,
    gifWidth: [480, 640, 800].includes(Number(raw.gifWidth)) ? Number(raw.gifWidth) : 640,
    selZoomT: Number.isFinite(Number(raw.selZoomT)) && raw.selZoomT !== null
      ? sNum(raw.selZoomT, 0, 0, dur) : null,
    selSpeedId: (typeof raw.selSpeedId === 'number' && Number.isFinite(raw.selSpeedId))
      ? raw.selSpeedId : safeId(raw.selSpeedId, null),
    selCamId: (typeof raw.selCamId === 'number' && Number.isFinite(raw.selCamId))
      ? raw.selCamId : safeId(raw.selCamId, null),
    annotations,
    music: musicNorm ? { ...musicNorm, id: safeId(musicNorm.id, 'music-1'),
      trackId: safeId(musicNorm.trackId, 'track-music'),
      name: sStr(musicNorm.name, 'Music', 120) } : null,
    voiceover: voiceovers[0] || null,
    voiceovers,
    selVoiceId: safeId(raw.selVoiceId, null),
    clipSegments,
    selClipId: safeId(raw.selClipId, null),
    ducking: Aud.normalizeDucking(sObj(raw, 'ducking')),
    voiceCleanup: (() => { const v = sObj(raw, 'voiceCleanup') || {};
      return { enabled: v.enabled === true,
        strength: Math.round(sNum(v.strength, 100, 0, 100)) }; })(),
    selAnnId: safeId(raw.selAnnId, null),
    selCapIdx: Number.isInteger(raw.selCapIdx) && raw.selCapIdx >= 0
      && raw.selCapIdx < 10000 ? raw.selCapIdx : null,
    presetStore: presetStoreRaw ? Presets.normalizeStore(presetStoreRaw) : null,
    tracks: Tracks.normalizeTracks(sArr(raw, 'tracks', 64)),
    selectedKind: sPick(raw.selectedKind,
      ['clip', 'zoom', 'speed', 'camera', 'annotation', 'music', 'voiceover', 'caption'], null),
  };
}
function sanitizeSamples(raw, durationMs) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('Invalid Glide project: edit.samplesRaw must be a list.');
  const dur = Math.max(300, sNum(durationMs, Demo.DURATION, 300, 86400000));
  return raw.slice(0, 600000)
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({ t: Math.round(sNum(x.t, 0, 0, dur)),
      x: sNum(x.x, 0.5, 0, 1), y: sNum(x.y, 0.5, 0, 1) }));
}
function restoreSnapshot(snap, durationMs) {
  if (!snap) return;
  const s = sanitizeSnapshot(snap, durationMs);
  state.clicks = s.clicks; state.manualZooms = s.manualZooms;
  state.trimStart = s.trimStart; state.trimEnd = s.trimEnd;
  state.speed = s.speed; state.speedSegments = s.speedSegments;
  state.cameraSegments = s.cameraSegments; state.camScale = s.camScale; state.camCorner = s.camCorner; state.camPosition = M.normalizePosition(s.camPosition);
  state.format = s.format; state.bg = s.bg; state.bgKind = s.bgKind || 'wallpaper';
  state.bgAnim = s.bgAnim || 0; state.bgSolid = s.bgSolid || 0; state.bgGradient = s.bgGradient || 0;
  state.bgCustomColor = s.bgCustomColor; state.bgCustomImage = s.bgCustomImage;
  loadCustomBgImage();
  state.padding = s.padding; state.radius = s.radius;
  state.bgBlur = s.bgBlur; state.shadow = s.shadow; state.removeBg = s.removeBg;
  state.zoomOn = s.zoomOn; state.zoomStrength = s.zoomStrength;
  state.cursorSmooth = s.cursorSmooth; state.cursorShow = s.cursorShow; state.cursorScale = s.cursorScale;
  Object.assign(state, M.normalizeCursorPolish(s));
  state.rippleOn = s.rippleOn; state.highlightOn = s.highlightOn; state.trailOn = s.trailOn;
  state.faceOn = s.faceOn; state.captionsOn = s.captionsOn;
  state.volume = s.volume; state.muted = s.muted; state.exportKind = s.exportKind;
  state.captionSegments = s.captionSegments;
  state.manualCaptionSuppressed = !!s.manualCaptionSuppressed;
  if (typeof s.captionVocab === 'string') state.captionVocab = s.captionVocab;
  state.captionOffsetMs = Caps.normalizeCaptionOffsetMs(s.captionOffsetMs);
  state.captionSize = s.captionSize || 1; state.captionPos = s.captionPos || 'bottom'; state.captionPosition = M.normalizePosition(s.captionPosition);
  state.captionStyle = Caps.normalizeCaptionStyle(s.captionStyle);
  if (typeof s.captionAuto === 'boolean') state.captionAuto = s.captionAuto;
  state.exportQuality = s.exportQuality || '1080'; state.exportFps = s.exportFps || 60;
  state.gifFps = s.gifFps || 12; state.gifWidth = s.gifWidth || 640;
  state.annotations = s.annotations;
  state.music = s.music;
  state.voiceovers = s.voiceovers;
  state.selectedVoiceover = state.voiceovers.find((v) => v.id === s.selVoiceId) || state.voiceovers[0] || null;
  state.voiceover = state.selectedVoiceover;
  state.tracks = s.tracks;
  state.clipSegments = s.clipSegments;
  state.selectedClipSeg = state.clipSegments.find((x) => x.id === s.selClipId) || null;
  state.clipPlayIndex = ClipSegs.entryIndexAt(state.clipSegments, state.trimStart, state.trimEnd, state.time);
  state.ducking = Aud.normalizeDucking(s.ducking);
  state.voiceCleanup = s.voiceCleanup || { enabled: false, strength: 100 };
  syncAudioTrackMedia();
  if (state.voiceCleanup.enabled) applyVoiceCleanup();
  if (s.presetStore) { state.presetStore = Presets.normalizeStore(s.presetStore); persistPresetStore(); }
  state.excludedClicks = new Set(); state.zoomOverrides = new Map();
  state.selectedKind = s.selectedKind || null;
  if ($('captionText')) $('captionText').value = s.caption;
  syncAllControls();
  rebuildMotion();
  state.selectedZoom = s.selZoomT == null ? null
    : state.segments.find((x) => Math.abs(x.clicks[0].t - s.selZoomT) < 1) || null;
  state.selectedSpeedSeg = state.speedSegments.find((x) => x.id === s.selSpeedId) || null;
  state.selectedCamSeg = state.cameraSegments.find((x) => x.id === s.selCamId) || null;
  state.selectedAnnotation = state.annotations.find((x) => x.id === s.selAnnId) || null;
  state.selectedCaptionSeg = (s.selCapIdx != null && state.captionSegments[s.selCapIdx]) || null;
  if (!state.selectedCaptionSeg && state.selectedKind === 'caption') state.selectedKind = null;
  if (state.selectedKind === 'voice') state.selectedKind = 'voiceover'; // pre-v0.13.1 snapshots
  if (!state.selectedZoom && state.selectedKind === 'zoom') state.selectedKind = null;
  syncSelZoomSlider(); renderZoomList(); renderZoomBlocks(); renderSpeedBlocks();
  renderCaptionSegList(); syncExportOptUI();
  renderCameraBlocks(); renderCamSegList(); syncSpeedUI();
  renderAnnotationBlocks(); renderAnnList(); syncAnnEditor(); renderPresetList();
  renderAudioBlocks(); syncAudioPanel(); renderClipBlocks(); syncClipMuteUI(); renderTracks();
  updateTimelineActions();
  seek(M.clamp(state.time, state.trimStart, state.trimEnd));
}
function syncAllControls() {
  const set = (id, v) => { const el = $(id); if (el) el.value = v; };
  const check = (id, v) => { const el = $(id); if (el) el.checked = !!v; };
  const text = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  document.querySelectorAll('[data-format]').forEach((b) => b.classList.toggle('sel', b.dataset.format === state.format));
  applyPreviewSize();
  syncBgUI();
  set('paddingSlider', state.padding); text('paddingVal', `${Math.round(state.padding)}%`);
  set('radiusSlider', state.radius); text('radiusVal', `${Math.round(state.radius)}px`);
  set('blurSlider', state.bgBlur); text('blurVal', `${state.bgBlur.toFixed(1)}px`);
  set('shadowSlider', state.shadow); text('shadowVal', `${Math.round(state.shadow)}%`);
  check('removeBg', state.removeBg);
  check('zoomOn', state.zoomOn); $('autoBtn').classList.toggle('active', state.zoomOn);
  set('zoomStrength', state.zoomStrength); text('zoomStrengthVal', state.zoomStrength.toFixed(1) + '×');
  document.querySelectorAll('[data-zoom-preset]').forEach((b) =>
    b.classList.toggle('sel', parseFloat(b.dataset.zoomPreset) === state.zoomStrength));
  check('cursorSmooth', state.cursorSmooth); check('cursorShow', state.cursorShow);
  set('cursorSize', state.cursorScale); text('cursorSizeVal', state.cursorScale.toFixed(1) + '×');
  check('rippleOn', state.rippleOn); check('highlightOn', state.highlightOn); check('trailOn', state.trailOn);
  document.querySelectorAll('[data-cursor-style]').forEach((b) => b.classList.toggle('sel', b.dataset.cursorStyle === state.cursorStyle));
  check('cursorAutoHide', state.cursorAutoHide);
  set('cursorHideDelay', state.cursorHideDelayMs / 1000); text('cursorHideDelayVal', (state.cursorHideDelayMs / 1000).toFixed(1) + 's');
  check('clickSoundOn', state.clickSoundOn);
  document.querySelectorAll('[data-click-sound-style]').forEach((b) => b.classList.toggle('sel', b.dataset.clickSoundStyle === state.clickSoundStyle));
  set('clickSoundVolume', state.clickSoundVolume); text('clickSoundVolumeVal', Math.round(state.clickSoundVolume * 100) + '%');
  check('faceOn', state.faceOn); check('captionsOn', state.captionsOn); check('captionAuto', state.captionAuto);
  set('camSize', state.camScale); text('camSizeVal', state.camScale.toFixed(2).replace(/0$/, '') + '×');
  document.querySelectorAll('[data-cam-corner]').forEach((b) => b.classList.toggle('sel', b.dataset.camCorner === state.camCorner));
  set('volumeSlider', state.volume); check('muteOn', state.muted); applyVolume(); syncAudioPanel();
  document.querySelectorAll('[data-export-kind]').forEach((b) => b.classList.toggle('sel', b.dataset.exportKind === state.exportKind));
  text('exportLabel', state.exportKind === 'gif' ? 'Export GIF' : 'Export');
  if (typeof refreshTinyAsrStatus === 'function') refreshTinyAsrStatus();
  if ($('modelDownloadCancel')) $('modelDownloadCancel').addEventListener('click', async () => {
  if (window.glideAPI.tinyAsrCancel) await window.glideAPI.tinyAsrCancel('en').catch(() => {});
  setStatus('Cancelling pack download — partial file kept, Generate resumes it.');
});
if ($('captionVocab')) $('captionVocab').value = state.captionVocab || '';
  set('captionSize', state.captionSize); text('captionSizeVal', Math.round(state.captionSize * 100) + '%');
  set('captionOffset', (state.captionOffsetMs || 0) / 1000); text('captionOffsetVal', ((state.captionOffsetMs || 0) > 0 ? '+' : '') + ((state.captionOffsetMs || 0) / 1000).toFixed(2).replace(/0$/, '') + 's');
  document.querySelectorAll('[data-caption-pos]').forEach((b) => b.classList.toggle('sel', b.dataset.captionPos === state.captionPos));
  syncCaptionPosControls(); syncCamControls(); syncLoopUI();
  state.captionStyle = Caps.normalizeCaptionStyle(state.captionStyle);
  if ($('captionFont')) $('captionFont').value = state.captionStyle.font;
  set('captionColor', state.captionStyle.color); text('captionColorVal', state.captionStyle.color.toUpperCase());
  set('captionBgColor', state.captionStyle.bgColor); text('captionBgColorVal', state.captionStyle.bgColor.toUpperCase());
  set('captionBgOpacity', state.captionStyle.bgOpacity); text('captionBgOpacityVal', Math.round(state.captionStyle.bgOpacity * 100) + '%');
  check('captionBold', state.captionStyle.bold);
  set('captionWords', state.captionStyle.wordsPerLine); text('captionWordsVal', String(state.captionStyle.wordsPerLine));
  set('captionMaxWidth', state.captionStyle.maxWidth); text('captionMaxWidthVal', Math.round(state.captionStyle.maxWidth * 100) + '%');
  syncExportOptUI();
  syncSpeedUI();
  renderPresetList();
  paintAllRanges();
}
// Thin sliders: paint the filled portion of every range track (white fill,
// thumb-centered stop so the circle sits exactly on the fill edge).
function paintRange(el) {
  if (!el || el.type !== 'range') return;
  const min = parseFloat(el.min || 0), max = parseFloat(el.max || 100);
  const frac = max > min ? Math.min(1, Math.max(0, (parseFloat(el.value) - min) / (max - min))) : 0;
  el.style.setProperty('--fill', (frac * 100).toFixed(1) + '%');
  el.style.setProperty('--fill-num', frac.toFixed(4));
}
function paintAllRanges() { document.querySelectorAll('input[type=range]').forEach(paintRange); }
document.addEventListener('input', (e) => { if (e.target.type === 'range') paintRange(e.target); }, true);
function applyDefaultSettings() {
  Object.assign(state, {
    format: '16:9', bg: 0, bgKind: 'wallpaper', bgAnim: 0, bgSolid: 0, bgGradient: 0,
    bgCustomColor: '#5b3df0', bgCustomImage: null, padding: 18, radius: 0, bgBlur: 0, shadow: 35, removeBg: false,
    zoomOn: true, zoomStrength: 1.8, cursorSmooth: true, cursorShow: true, cursorScale: 1,
    cursorStyle: 'arrow', cursorAutoHide: true, cursorHideDelayMs: 2000, cursorFadeMs: 350,
    clickSoundOn: false, clickSoundVolume: 0.5, clickSoundStyle: 'soft',
    rippleOn: true, highlightOn: false, trailOn: true, faceOn: true, captionsOn: true,
    speed: 1, volume: 1, muted: false, exportKind: 'video', camScale: 1, camCorner: 'br', camPosition: null, captionSize: 1, captionPos: 'bottom', captionPosition: null, captionStyle: Caps.normalizeCaptionStyle(null), captionOffsetMs: 0,
    selectedZoom: null, selectedSpeedSeg: null, selectedCamSeg: null, selectedKind: null,
    annotations: [], selectedAnnotation: null,
    music: null, voiceover: null, voiceovers: [], selectedVoiceover: null, voiceMedia: {},
    clipSegments: ClipSegs.normalizeClipSegments(null, state.duration),
    selectedClipSeg: null, clipPlayIndex: 0,
    ducking: Aud.normalizeDucking(null), voicePeaks: [], voiceCleanup: { enabled: false, strength: 100 }, voiceCleanupClipApplied: false,
    selectedCaptionSeg: null, missingMedia: { music: false, voiceover: false }, manualCaptionSuppressed: false,
    tracks: Tracks.defaultTracks(),
  });
  clearAudioTrackMedia();
  if ($('captionText')) $('captionText').value = DEFAULT_CAPTION;
}
function captureDefaults() {
  defaultSnapshot = snapshotState();
  undoStack.length = 0; redoStack.length = 0;
  updateHistoryButtons(); updateTimelineActions();
}
function pushHistory() {
  undoStack.push(snapshotState());
  const cap = (typeof lightweight !== 'undefined' && lightweight.lightweight) ? 30 : 60;
  if (undoStack.length > cap) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}
function updateHistoryButtons() {
  if ($('hdrUndo')) $('hdrUndo').disabled = !undoStack.length;
  if ($('hdrRedo')) $('hdrRedo').disabled = !redoStack.length;
}
function undoEdit() {
  if (!undoStack.length) return;
  redoStack.push(snapshotState());
  restoreSnapshot(undoStack.pop());
  updateHistoryButtons();
  setStatus('Undone. Redo is in the header if that was a mistake.');
}
function redoEdit() {
  if (!redoStack.length) return;
  undoStack.push(snapshotState());
  restoreSnapshot(redoStack.pop());
  updateHistoryButtons();
  setStatus('Redone.');
}
function resetTimeline() {
  if (!defaultSnapshot) return;
  const edited = !M.snapshotsEqual(snapshotState(), defaultSnapshot,
    ['selZoomT', 'selSpeedId', 'selCamId', 'selAnnId', 'selCapIdx', 'selectedKind']) || state.annotations.length > 0 || !!state.music || state.voiceovers.length > 0 || !ClipSegs.isDefaultPlaylist(state.clipSegments, state.duration);
  if (edited) pushHistory(); // reset itself is undoable
  const keepTracks = state.tracks; // track layout survives Reset (v0.15)
  restoreSnapshot(defaultSnapshot);
  state.tracks = Tracks.normalizeTracks(keepTracks);
  // Reset always clears annotations to none, even for a loaded project.
  state.annotations = []; state.selectedAnnotation = null;
  // Reset also clears music + voiceover (spec v0.11), even loaded ones —
  // and captions that came from those voiceovers (v0.15.4).
  let resetCapsRemoved = 0;
  for (const v of state.voiceovers) {
    const out = Caps.removeCaptionsForVoiceover(state.captionSegments, v, []);
    state.captionSegments = out.kept;
    resetCapsRemoved += out.removed.length;
  }
  if (resetCapsRemoved && !state.captionSegments.length) {
    state.manualCaptionSuppressed = true;
  }
  state.music = null; state.voiceover = null; state.voiceovers = [];
  state.selectedVoiceover = null; state.voiceMedia = {};
  state.clipSegments = ClipSegs.normalizeClipSegments(null, state.duration);
  state.selectedClipSeg = null; state.clipPlayIndex = 0;
  state.ducking = Aud.normalizeDucking(null);
  clearAudioTrackMedia();
  if (['annotation','music','voiceover','caption','clip'].includes(state.selectedKind)) state.selectedKind = null;
  state.missingMedia = { music: false, voiceover: false };
  renderAnnotationBlocks(); renderAnnList(); syncAnnEditor();
  renderAudioBlocks(); syncAudioPanel(); renderClipBlocks(); syncClipMuteUI(); renderTracks(); renderCaptionSegList(); updateTimelineActions();
  seek(state.trimStart);
  setStatus(edited
    ? 'Timeline reset to the original auto-made timeline and default settings. Undo brings your edits back.'
    : 'Already on the original timeline and default settings — nothing to reset.');
}
function updateTimelineActions() {
  const kind = state.selectedKind;
  const has = (kind === 'clip' && state.selectedClipSeg) ||
    (kind === 'zoom' && state.selectedZoom) ||
    (kind === 'speed' && state.selectedSpeedSeg) ||
    (kind === 'camera' && state.selectedCamSeg) ||
    (kind === 'annotation' && state.selectedAnnotation) ||
    (kind === 'music' && state.music) ||
    (kind === 'caption' && state.selectedCaptionSeg) ||
    (kind === 'voiceover' && state.selectedVoiceover);
  // v0.15: Split/Duplicate are NEVER dead buttons — with no (or another)
  // selection they act on the clip segment under the playhead.
  if ($('dupBtn')) $('dupBtn').disabled = kind === 'music' && has ? false : false;
  if ($('delBtn')) $('delBtn').disabled = !has && state.clipSegments.length <= 1;
  if ($('splitBtn')) $('splitBtn').disabled = false;
  if ($('splitBtn')) $('splitBtn').title = 'Split at playhead (Ctrl+K) — selected block, or the clip segment under the playhead';
  if ($('dupBtn')) $('dupBtn').title = 'Duplicate selected block (Ctrl+D) — or the clip segment under the playhead';
  if ($('snapToggle')) $('snapToggle').classList.toggle('active', state.snapOn);
  canvas.classList.toggle('focus-pick', !!(state.selectedZoom && kind === 'zoom'));
  syncSpeedUI();
}

const canvas = $('stage');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = true;
ctx.imageSmoothingQuality = 'high';
// ---- v0.15.3 performance: the preview used to redraw a 1280x720 canvas
// (plus a 1920x1080 demo canvas, all slider fills, audio-graph updates)
// on every rAF even when paused — ~30% tab CPU idle on a 16 GB PC, worse
// on low-end. Now: preview canvas is capped near its displayed size,
// paused rendering is dirty-only, lightweight mode auto-enables on
// low-core/low-memory machines. Export dimensions are untouched.
let lightweightOverride = localStorage.getItem('glideLightweight') || 'auto';
let lightweight = Perf.lightweightDecision({
  override: lightweightOverride,
  hardwareConcurrency: navigator.hardwareConcurrency,
  deviceMemory: navigator.deviceMemory,
});
let previewDirty = true;
let lastPreviewRenderAt = 0;
const perfCounters = { renders: 0, skipped: 0, renderMsTotal: 0, lastRenderMs: 0 };
function markPreviewDirty() { previewDirty = true; }
function perfStats() {
  return {
    lightweight: lightweight.lightweight, lightweightReason: lightweight.reason,
    override: lightweightOverride,
    canvas: [canvas.width, canvas.height],
    renders: perfCounters.renders, skipped: perfCounters.skipped,
    avgRenderMs: perfCounters.renders ? +(perfCounters.renderMsTotal / perfCounters.renders).toFixed(2) : 0,
    heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
  };
}
function applyPreviewSize() {
  if (state.exporting) return;
  const [fw, fh] = FORMATS[state.format];
  const wrap = $('stageWrap');
  const size = Perf.previewSize(fw, fh,
    wrap ? wrap.clientWidth : 860, wrap ? wrap.clientHeight : 520,
    window.devicePixelRatio || 1, lightweight.lightweight);
  if (canvas.width !== size.width || canvas.height !== size.height) {
    canvas.width = size.width; canvas.height = size.height;
  }
  if (typeof demoCanvas !== 'undefined' &&
      (demoCanvas.width !== size.width || demoCanvas.height !== size.height)) {
    demoCanvas.width = size.width; demoCanvas.height = size.height;
  }
  const note = $('lightweightNote');
  if (note) note.textContent =
    `Preview ${size.width}×${size.height}${lightweight.lightweight ? ' · lightweight on (' + lightweight.reason + ')' : ''} — export always renders at the full chosen resolution.`;
  markPreviewDirty();
}
function setLightweightOverride(v) {
  lightweightOverride = ['auto', 'on', 'off'].includes(v) ? v : 'auto';
  localStorage.setItem('glideLightweight', lightweightOverride);
  lightweight = Perf.lightweightDecision({
    override: lightweightOverride,
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory,
  });
  applyPreviewSize();
  setStatus(lightweight.lightweight
    ? `Lightweight preview on (${lightweight.reason}) — smoother on low-end PCs, export quality unchanged.`
    : 'Lightweight preview off — sharpest preview, export quality unchanged.');
}
// Any user interaction can change the frame; async/programmatic paths
// call markPreviewDirty() or seek() explicitly.
for (const ev of ['pointerdown', 'pointerup', 'input', 'change', 'click', 'keydown', 'wheel']) {
  document.addEventListener(ev, markPreviewDirty, true);
}
let previewResizeTimer = 0;
window.addEventListener('resize', () => {
  markPreviewDirty();
  clearTimeout(previewResizeTimer);
  previewResizeTimer = setTimeout(applyPreviewSize, 180);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) markPreviewDirty(); });
canvas.addEventListener('pointermove', markPreviewDirty);
const srcVideo = $('srcVideo');
const camVideo = $('camVideo');
const audioEl = document.createElement('audio');
const musicEl = document.createElement('audio');
const voiceEl = document.createElement('audio');
musicEl.preload = 'auto'; voiceEl.preload = 'auto';
const voiceEls = new Map(); // voiceover segment id -> HTMLAudioElement (v0.14)
function voiceElFor(track) {
  if (!track) return voiceEl;
  let el = voiceEls.get(track.id);
  if (!el) {
    el = state.voiceovers[0] === track ? voiceEl : document.createElement('audio');
    el.preload = 'auto';
    voiceEls.set(track.id, el);
  }
  return el;
}
function voiceMediaFor(track) {
  if (!track) return { blob: null, path: null, ext: 'webm', missing: false };
  if (!state.voiceMedia[track.id]) {
    state.voiceMedia[track.id] = { blob: audioBlobCache.get(track.id) || null, path: null, ext: 'webm', missing: false };
  }
  return state.voiceMedia[track.id];
}
function syncVoiceAlias() {
  state.voiceover = state.selectedVoiceover || state.voiceovers[0] || null;
  const m = state.voiceover ? voiceMediaFor(state.voiceover) : null;
  state.mediaBlobs.voiceover = m ? m.blob : null;
  state.mediaPaths.voiceover = m ? m.path : null;
  state.mediaExts.voiceover = m ? m.ext : 'webm';
  state.missingMedia.voiceover = state.voiceovers.some((v) => voiceMediaFor(v).missing);
}
function selectVoiceover(track) {
  state.selectedVoiceover = track || null;
  if (track) state.selectedKind = 'voiceover';
  syncVoiceAlias();
}
const audioBlobCache = new Map(); // track id -> Blob, so undo can restore deleted tracks
// v0.15.3: cap the undo blob cache (was unbounded — every music/voiceover
// ever added stayed in RAM). Live tracks are never evicted.
function cacheAudioBlob(id, blob) {
  if (!id || !blob) return;
  audioBlobCache.delete(id);
  audioBlobCache.set(id, blob);
  const live = [state.music && state.music.id, ...state.voiceovers.map((v) => v.id)].filter(Boolean);
  const entries = [...audioBlobCache.entries()].map(([key, b]) => ({ key, size: b.size || 0 }));
  for (const key of Perf.cacheEvictions(entries, live, 24, 256 * 1024 * 1024)) {
    audioBlobCache.delete(key);
  }
}
// Object URLs were never revoked for clip/cam/audio elements, so every
// import/record/project-open leaked the previous media in RAM.
function releaseElementSource(el) {
  if (!el) return;
  try { el.pause(); } catch (_) {}
  if (el.dataset && el.dataset.blobUrl) { URL.revokeObjectURL(el.dataset.blobUrl); delete el.dataset.blobUrl; }
  el.removeAttribute('src'); el.load();
}
function setElementSource(el, blobOrUrl) {
  if (!blobOrUrl) { releaseElementSource(el); return; }
  // Replace src directly (no load() with empty src — that broke
  // captureStream audio for restored voiceover export), revoke old URL.
  const oldUrl = el.dataset && el.dataset.blobUrl;
  if (typeof blobOrUrl === 'string') {
    if (el.dataset) delete el.dataset.blobUrl;
    el.src = blobOrUrl;
  } else {
    const url = URL.createObjectURL(blobOrUrl);
    el.dataset.blobUrl = url; el.src = url;
  }
  if (oldUrl) URL.revokeObjectURL(oldUrl);
}
const demoCanvas = document.createElement('canvas');
demoCanvas.width = canvas.width; demoCanvas.height = canvas.height;
const demoCtx = demoCanvas.getContext('2d');

function fmtTime(ms) {
  const s = Math.max(0, Math.ceil((Number.isFinite(Number(ms)) ? Number(ms) : 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function setStatus(msg) { const el = $('status'); if (el) el.textContent = msg || ''; }
function fmtSpeed(v) { return String(Math.max(0.25, Math.min(3, Number.isFinite(Number(v)) ? Number(v) : 1))); }
function fmtZoom(v) {
  const n = Math.max(1, Math.min(3, Number.isFinite(Number(v)) ? Number(v) : 1.8));
  return n.toFixed(2).replace(/0$/, '');
}
// v0.16.1: surface renderer errors in the status line instead of dying
// silently; throttled + re-entrancy-guarded so an error in setStatus or a
// repeating fault cannot loop.
let lastGlobalErrorAt = 0;
function reportGlobalError(err) {
  const now = Date.now();
  if (now - lastGlobalErrorAt < 2000) return;
  lastGlobalErrorAt = now;
  try {
    const msg = String((err && err.message) || err || 'unknown error').slice(0, 240);
    setStatus(`Something went wrong in Glide: ${msg} — your project is unchanged; save a copy if this repeats.`);
  } catch (_) { /* status element gone: nothing safe left to do */ }
}
window.addEventListener('error', (e) => reportGlobalError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => reportGlobalError(e.reason));
// Arrow-direction icons: rotation applied via CSSOM so index.html needs no
// inline style attributes (CSP style-src 'self' without 'unsafe-inline').
const ANN_DIR_ROTATE = { upLeft: -90, up: -45, upRight: 0, left: -135,
  right: 45, downLeft: 180, down: 135, downRight: 90 };
document.querySelectorAll('[data-ann-dir]').forEach((btn) => {
  const ico = btn.querySelector('.ann-dir-ico');
  if (ico && ANN_DIR_ROTATE[btn.dataset.annDir] !== undefined) {
    ico.style.transform = `rotate(${ANN_DIR_ROTATE[btn.dataset.annDir]}deg)`;
  }
});

function effectiveClicks() {
  const auto = state.clicks.filter((c) => !c.excluded && !state.excludedClicks.has(c.t));
  return auto.concat(state.manualZooms).sort((a, b) => a.t - b.t);
}
function currentSpeedAt(t) {
  const entry = currentClipEntry();
  const segSpeed = entry && t >= entry.start - 50 && t <= entry.end + 50 ? (entry.seg.speed || 1) : 1;
  return M.speedAt(state.speedSegments, t, state.speed) * segSpeed;
}
function setPlayIcon() { $('playBtn').innerHTML = window.GlideIcons.svg(state.playing ? 'pause' : 'play', 19); }
function setRecordBtn(recording) {
  $('recordBtn').innerHTML = window.GlideIcons.svg(recording ? 'stop' : 'record', 13) +
    `<span>${recording ? 'Stop' : 'Record'}</span>`;
}

function rebuildMotion() {
  state.samplesSmooth = M.smoothCursor(state.samplesRaw, 65, state.clicks);
  const clicks = effectiveClicks();
  state.segments = state.zoomOn
    ? M.buildZoomSegments(clicks, state.duration, { zoom: state.zoomStrength, samples: state.samplesRaw })
    : [];
  $('zoomNote').textContent = clicks.length
    ? `${clicks.length} zoom points, ${state.segments.length} zooms`
    : state.sourceKind === 'imported'
      ? 'Imported video has no click data, so no auto zooms — use “Add zoom at playhead” for manual zooms.'
      : 'No clicks detected in this recording';
  renderZoomList();
  const dots = $('tlDots');
  dots.innerHTML = '';
  for (const s of state.segments) {
    const d = document.createElement('div');
    d.className = 'tl-dot';
    d.style.left = `${((s.inEnd + s.holdEnd) / 2 / state.duration) * 100}%`;
    dots.appendChild(d);
  }
  $('timeTotal').textContent = fmtTime(state.duration);
  renderClipBlocks(); syncClipMuteUI();
  renderZoomBlocks();
  renderSpeedBlocks();
  renderCameraBlocks();
  updateTrimUI();
  renderRuler(); syncLoopUI();
}

function renderZoomList() {
  const list = $('zoomList');
  if (!list) return;
  list.innerHTML = '';
  state.segments.forEach((seg) => {
    const row = document.createElement('div');
    row.className = 'zoom-row' + (seg.clicks.some((c) => c.manual) ? ' manual' : '') + (seg.disabled ? ' off' : '') + (state.selectedZoom === seg ? ' sel' : '');
    const t = seg.clicks[0].t;
    row.innerHTML = `<button class="z-time" title="Jump to this zoom">${fmtTime(t)}</button>
      <input type="range" min="1.3" max="2.6" step="0.1" value="${fmtZoom(seg.zoom)}" title="Zoom strength">
      <span class="z-val">${fmtZoom(seg.zoom)}×</span>
      <button class="z-toggle" title="${seg.disabled ? 'Enable this zoom' : 'Disable this zoom'}">${window.GlideIcons.svg(seg.disabled ? 'eyeOff' : 'eye', 14)}</button>
      <button class="z-del" title="Delete this zoom">${window.GlideIcons.svg('x', 13)}</button>`;
    row.querySelector('.z-time').addEventListener('click', () => { selectZoom(seg, true); });
    row.querySelector('.z-toggle').addEventListener('click', () => {
      pushHistory();
      seg.clicks.forEach((c) => { c.disabled = !seg.disabled; });
      rebuildMotion();
      const again = state.segments.find((x) => x.clicks.includes(seg.clicks[0]));
      if (again) selectZoom(again, false);
      setStatus(seg.disabled ? 'Zoom enabled.' : 'Zoom disabled — block stays on the timeline, export will not zoom there.');
    });
    const slider = row.querySelector('input[type=range]');
    slider.addEventListener('input', () => {
      const v = parseFloat(slider.value);
      row.querySelector('.z-val').textContent = v.toFixed(1) + '×';
      seg.clicks.forEach((c) => { c.zoomOverride = v; });
      syncSelZoomSlider();
      rebuildMotion();
    });
    row.querySelector('.z-del').addEventListener('click', () => {
      pushHistory();
      seg.clicks.forEach((c) => {
        if (c.manual) state.manualZooms = state.manualZooms.filter((m) => m.id !== c.id);
        else c.excluded = true;
      });
      if (state.selectedZoom === seg) state.selectedZoom = null;
      rebuildMotion();
      setStatus('Zoom deleted. Record again or add a manual zoom to bring one back.');
    });
    list.appendChild(row);
  });
  paintAllRanges();
}

function selectZoom(seg, seekIt) {
  state.selectedZoom = seg;
  state.selectedKind = seg ? 'zoom' : state.selectedKind;
  if (seg) document.querySelector('[data-rail="cursor"]').click();
  if (seekIt && seg) seek(seg.clicks[0].t);
  syncSelZoomSlider();
  renderZoomList();
  document.querySelectorAll('.zoom-block').forEach((b, i) =>
    b.classList.toggle('sel', state.segments[i] === seg));
  updateTimelineActions();
}
function syncSelZoomSlider() {
  const seg = state.selectedZoom;
  const slider = $('selZoomStrength');
  if (!slider) return;
  const dis = !seg;
  ['selZoomStrength','selZoomNum','selZoomStart','selZoomEnd','selZoomFocusX','selZoomFocusY',
   'selZoomFocusXRange','selZoomFocusYRange','selZoomToggle','selZoomDup','selZoomDel']
    .forEach((id) => { if ($(id)) $(id).disabled = dis; });
  if (!seg) {
    if ($('selZoomNote')) $('selZoomNote').textContent =
      'Click a purple zoom block on the timeline to edit its timing, strength and focus.';
    paintAllRanges();
    return;
  }
  slider.value = seg.zoom;
  if ($('selZoomNum')) $('selZoomNum').value = seg.zoom.toFixed(2);
  const fx = seg.clicks[0].focusX != null ? seg.clicks[0].focusX : seg.x;
  const fy = seg.clicks[0].focusY != null ? seg.clicks[0].focusY : seg.y;
  if ($('selZoomStart')) $('selZoomStart').value = (seg.start / 1000).toFixed(1);
  if ($('selZoomEnd')) $('selZoomEnd').value = (seg.end / 1000).toFixed(1);
  if ($('selZoomFocusX')) $('selZoomFocusX').value = Math.round(fx * 100);
  if ($('selZoomFocusY')) $('selZoomFocusY').value = Math.round(fy * 100);
  if ($('selZoomFocusXRange')) $('selZoomFocusXRange').value = Math.round(fx * 100);
  if ($('selZoomFocusYRange')) $('selZoomFocusYRange').value = Math.round(fy * 100);
  if ($('selZoomFocusXVal')) $('selZoomFocusXVal').textContent = Math.round(fx * 100) + '%';
  if ($('selZoomFocusYVal')) $('selZoomFocusYVal').textContent = Math.round(fy * 100) + '%';
  if ($('selZoomToggle')) $('selZoomToggle').textContent = seg.disabled ? 'Enable zoom' : 'Disable zoom';
  if ($('selZoomNote')) $('selZoomNote').textContent =
    `Zoom ${seg.zoom.toFixed(2)}× · ${fmtTime(seg.start)}–${fmtTime(seg.end)}${seg.disabled ? ' · disabled' : ''} · click preview to set focus`;
  paintAllRanges();
}
function snapPoints() {
  const pts = [state.time, state.trimStart, state.trimEnd, 0, state.duration];
  state.clicks.forEach((c) => pts.push(c.t));
  state.manualZooms.forEach((c) => pts.push(c.t));
  state.segments.forEach((x) => pts.push(x.start, x.end));
  state.speedSegments.forEach((x) => pts.push(x.start, x.end));
  state.cameraSegments.forEach((x) => pts.push(x.start, x.end));
  state.annotations.forEach((x) => pts.push(x.start, x.end));
  if (state.music) pts.push(state.music.start, state.music.end);
  state.voiceovers.forEach((v) => pts.push(v.start, v.end));
  state.clipSegments.forEach((x) => pts.push(x.sourceStart, x.sourceEnd));
  return pts;
}
// ---------- v0.14 main clip segments ----------
function clipPlaylist() {
  return ClipSegs.playlist(state.clipSegments, state.trimStart, state.trimEnd);
}
function clipOutputDurationMs() {
  return ClipSegs.outputDuration(state.clipSegments, state.trimStart, state.trimEnd,
    (a, b) => M.outputDurationMs(a, b, state.speedSegments, state.speed));
}
function currentClipEntry() {
  const list = clipPlaylist();
  return list[Math.min(state.clipPlayIndex || 0, Math.max(0, list.length - 1))] || null;
}
function selectClipSegment(seg, seekIt, light) {
  state.selectedClipSeg = seg || null;
  if (seg) {
    state.selectedKind = 'clip';
    const idx = clipPlaylist().findIndex((e) => e.seg === seg);
    if (idx >= 0) state.clipPlayIndex = idx;
    if (seekIt) seek(Math.max(seg.sourceStart, state.trimStart), idx >= 0 ? idx : undefined);
  } else if (state.selectedKind === 'clip') state.selectedKind = null;
  if (!light) { renderClipBlocks(); syncSpeedUI(); updateTimelineActions(); }
}
function renderClipBlocks() {
  const wrap = $('clipBlocks');
  if (!wrap) return;
  wrap.innerHTML = '';
  document.querySelectorAll('.user-track[data-track-kind="video"] .user-track-blocks')
    .forEach((w) => { w.innerHTML = ''; });
  const layout = ClipSegs.laneLayout(state.clipSegments, state.trimStart, state.trimEnd, state.duration);
  const totalLen = Math.max(state.duration,
    layout.reduce((sum, e) => sum + (e.end - e.start), 0)) || state.duration;
  layout.forEach((e, i) => {
    let b = document.createElement('div');
    b.className = 'clip-block' + (state.selectedClipSeg === e.seg ? ' sel' : '') +
      (state.flashClipId === e.seg.id ? ' flash' : '');
    b.dataset.clipId = e.seg.id;
    b.style.left = (e.leftFrac * 100) + '%';
    b.style.width = Math.max(1.5, e.widthFrac * 100) + '%';
    b.innerHTML = `<span class="clip-block-label"></span><span class="zb-edge zb-edge-l"></span><span class="zb-edge zb-edge-r"></span>`;
    b.querySelector('.clip-block-label').textContent =
      `${i + 1} · ${fmtTime(e.start)}–${fmtTime(e.end)}${Number(e.seg.speed) !== 1 ? ` · ${fmtSpeed(e.seg.speed)}×` : ''}`;
    b.title = `Clip segment ${i + 1} of ${layout.length}: source ${fmtTime(e.seg.sourceStart)}–${fmtTime(e.seg.sourceEnd)}` +
      `${Number(e.seg.speed) !== 1 ? ` at ${fmtSpeed(e.seg.speed)}×` : ''} — click selects + puts playhead there (Split cuts there), drag sideways to reorder, drag up/down to another Video track, grips trim`;
    b.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (trackLocked(e.seg, 'video', 'edit')) return;
      const edge = ev.target.classList.contains('zb-edge-l') ? 'left'
        : ev.target.classList.contains('zb-edge-r') ? 'right' : null;
      selectClipSegment(e.seg, false);
      // v0.15.2: selecting rebuilds the lane, detaching the node this
      // handler closed over — drags then animated a dead element (the
      // "drag breaks" feel). Re-acquire the live block before dragging.
      b = [...document.querySelectorAll('[data-clip-id]')].find((x) => x.dataset.clipId === String(e.seg.id)) || b;
      const rect = $('timeline').getBoundingClientRect();
      const x0 = ev.clientX, y0 = ev.clientY;
      const orig = { sourceStart: e.seg.sourceStart, sourceEnd: e.seg.sourceEnd };
      // v0.15 root fix: click seeks to the CLICKED point inside the segment,
      // not its start — Split then cuts where the user actually clicked.
      const clickFrac = M.clamp(((ev.clientX - rect.left) / rect.width - e.leftFrac) / Math.max(0.001, e.widthFrac), 0, 1);
      const clickTime = Math.round(e.start + clickFrac * (e.end - e.start));
      let moved = false, reorderTo = i;
      // v0.15.2 live drag: pointermove only records the latest point;
      // one rAF applies transform/tip per frame (no layout reads, no
      // rebuilds mid-drag), so the block tracks the pointer 1:1.
      const tipCache = { tracksRect: $('tracks').getBoundingClientRect(), trackRect: rect };
      const origW = b.offsetWidth;
      let pending = null, rafId = 0;
      const applyMove = () => {
        rafId = 0;
        if (!pending) return;
        const mv = pending; pending = null;
        const dx = mv.clientX - x0, dy = mv.clientY - y0;
        if (edge) {
          const dMs = (dx / Math.max(1, rect.width)) * totalLen;
          if (edge === 'left') e.seg.sourceStart = Math.round(M.clamp(orig.sourceStart + dMs, 0, orig.sourceEnd - 300));
          else e.seg.sourceEnd = Math.round(M.clamp(orig.sourceEnd + dMs, orig.sourceStart + 300, state.duration));
          // Visual follows the grip exactly: left grip slides the left
          // edge (transform + width), right grip stretches the width.
          const pxPerMs = rect.width / Math.max(1, totalLen);
          if (edge === 'left') {
            const shift = (e.seg.sourceStart - orig.sourceStart) * pxPerMs;
            b.style.transform = `translateX(${shift}px)`;
            b.style.width = Math.max(8, origW - shift) + 'px';
          } else {
            const grow = (e.seg.sourceEnd - orig.sourceEnd) * pxPerMs;
            b.style.width = Math.max(8, origW + grow) + 'px';
          }
          showDragTip($('timeline'), mv.clientX,
            `Segment ${i + 1} source ${fmtTime(e.seg.sourceStart)}–${fmtTime(e.seg.sourceEnd)} · ${((e.seg.sourceEnd - e.seg.sourceStart) / 1000).toFixed(1)}s`, tipCache);
          renderClipBlocksLight(e, b);
        } else {
          // Body drag = reorder (standard NLE). Ghost follows pointer;
          // target index from pointer position across the lane.
          b.style.transform = `translate(${dx}px, ${dy}px)`;
          b.style.zIndex = '9';
          const frac = M.clamp((mv.clientX - rect.left) / rect.width, 0, 1);
          reorderTo = layout.findIndex((x) => frac < x.leftFrac + x.widthFrac / 2);
          if (reorderTo < 0) reorderTo = layout.length - 1;
          const drop = dropLaneAt(mv.clientX, mv.clientY, 'video');
          showDragTip($('timeline'), mv.clientX, drop && drop.trackId !== Tracks.blockTrackId(state.tracks, e.seg, 'video')
            ? `Move segment ${i + 1} to track “${drop.name}”`
            : `Move segment ${i + 1} → position ${reorderTo + 1} of ${layout.length}`, tipCache);
        }
      };
      const move = (mv) => {
        const dx = mv.clientX - x0, dy = mv.clientY - y0;
        if (!moved && Math.abs(dx) < 4 && Math.abs(dy) < 6) return;
        if (!moved) { moved = true; pushHistory(); b.classList.add('dragging'); }
        pending = { clientX: mv.clientX, clientY: mv.clientY };
        if (!rafId) rafId = requestAnimationFrame(applyMove);
      };
      const up = (uv) => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        if (rafId) cancelAnimationFrame(rafId);
        if (pending) applyMove(); // flush final point before committing
        hideDragTip();
        if (!moved) {
          seek(clickTime, i);
          setStatus(`Clip segment ${i + 1} of ${layout.length} selected, playhead ${fmtTime(clickTime)} — Split (Ctrl+K) cuts here, Duplicate (Ctrl+D) replays this segment, drag sideways to reorder.`);
          renderClipBlocks(); updateTimelineActions();
          return;
        }
        if (edge) {
          state.clipSegments = ClipSegs.normalizeClipSegments(state.clipSegments, state.duration);
          state.selectedClipSeg = state.clipSegments.find((x) => x.id === e.seg.id) || null;
          renderClipBlocks(); updateTrimUI(); updateTimelineActions();
          setStatus(`Clip segment ${i + 1} source ${fmtTime(e.seg.sourceStart)}–${fmtTime(e.seg.sourceEnd)} · export ${fmtTime(clipOutputDurationMs())}.`);
          return;
        }
        const drop = uv ? dropLaneAt(uv.clientX, uv.clientY, 'video') : null;
        let msg = '';
        if (drop && drop.trackId !== Tracks.blockTrackId(state.tracks, e.seg, 'video')) {
          e.seg.trackId = drop.trackId;
          msg = `Segment ${i + 1} moved to track “${drop.name}” — playlist order unchanged. `;
        }
        if (reorderTo !== i) {
          const res = ClipSegs.move(state.clipSegments, e.seg.id,
            state.clipSegments.indexOf(e.seg) + (reorderTo - i));
          if (res) {
            state.clipSegments = res.segments;
            state.selectedClipSeg = state.clipSegments.find((x) => x.id === e.seg.id) || null;
            state.clipPlayIndex = ClipSegs.entryIndexAt(state.clipSegments, state.trimStart, state.trimEnd, state.time);
            msg += `Segment moved to position ${reorderTo + 1} of ${layout.length} — playback/export follow the new order.`;
          }
        }
        if (!msg) msg = `Clip segment ${i + 1} selected — drag further sideways to reorder it.`;
        flashClip(e.seg.id);
        renderClipBlocks(); updateTrimUI(); updateTimelineActions();
        setStatus(msg);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
    });
    (laneWrapFor(Tracks.blockTrackId(state.tracks, e.seg, 'video'), 'clipBlocks') || wrap).appendChild(b);
  });
  // Deleted area stays totally blank (v0.15.2): an opaque empty stretch
  // of lane — no hatch, no label, no waveform showing through.
  const usedFrac = layout.reduce((s, e) => s + e.widthFrac, 0);
  if (usedFrac < 0.98) {
    const gap = document.createElement('div');
    gap.className = 'clip-gap';
    gap.style.left = (usedFrac * 100) + '%';
    gap.style.width = ((1 - usedFrac) * 100) + '%';
    wrap.appendChild(gap);
  }
  if ($('clipLabelText')) {
    $('clipLabelText').textContent = !ClipSegs.isDefaultPlaylist(state.clipSegments, state.duration)
      ? `${state.clipSegments.length} clip segment${state.clipSegments.length === 1 ? '' : 's'} · export ${fmtTime(clipOutputDurationMs())}`
      : `Clip 1 · ${Math.round(state.duration / 1000)}s @ ${fmtSpeed(state.speed)}×`;
  }
  if ($('clipDur')) $('clipDur').textContent = fmtTime(clipOutputDurationMs());
}
// During grip drag only the label updates (full re-render would kill the drag).
function renderClipBlocksLight(e, b) {
  const label = b.querySelector('.clip-block-label');
  if (label) label.textContent = `${fmtTime(e.seg.sourceStart)}–${fmtTime(e.seg.sourceEnd)}`;
}
function flashClip(id) {
  state.flashClipId = id;
  setTimeout(() => { if (state.flashClipId === id) { state.flashClipId = null; renderClipBlocks(); } }, 900);
}
function syncClipMuteUI() {
  const btn = $('clipMuteBtn');
  if (btn) {
    btn.textContent = state.muted ? 'Clip muted' : 'Clip audio on';
    btn.classList.toggle('muted', !!state.muted);
    btn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
    btn.title = state.muted
      ? 'Clip audio is muted — voiceover and music still play. Click to unmute the clip.'
      : 'Mute clip audio (voiceover + music keep playing)';
  }
  if ($('timeline')) $('timeline').classList.toggle('clip-muted', !!state.muted);
  if ($('clipMuteOn')) $('clipMuteOn').checked = !!state.muted;
  if ($('muteOn')) $('muteOn').checked = !!state.muted;
}
function setClipMuted(muted, announce) {
  state.muted = !!muted;
  applyVolume(); syncAudioPanel(); syncClipMuteUI(); renderClipBlocks(); updateCaptionPanel();
  if (announce) setStatus(state.muted
    ? 'Clip audio muted — voiceover and music still play in preview and export. Captions will use voiceover only.'
    : 'Clip audio unmuted.');
}
// ---------- v0.15 user tracks ----------
const BUILTIN_LANES = { video: 'timeline', zoom: 'zoomTrack', speed: 'speedTrack',
  camera: 'cameraTrack', annotation: 'annotationTrack', music: 'musicTrack',
  voiceover: 'voiceTrack' }; // no caption lane (v0.15.3): panel list only
function trackOf(block, kind) {
  return Tracks.trackById(state.tracks, Tracks.blockTrackId(state.tracks, block, kind));
}
function trackLocked(block, kind, verb) {
  const t = trackOf(block, kind);
  if (t && t.locked) {
    setStatus(`Track “${t.name}” is locked — unlock it in Add track → Manage tracks to ${verb || 'edit'} its blocks.`);
    return true;
  }
  return false;
}
function trackBlockCount(track) {
  if (!track) return 0;
  const id = track.id;
  switch (track.kind) {
    case 'video': return state.clipSegments.filter((c) => Tracks.blockTrackId(state.tracks, c, 'video') === id).length;
    case 'voiceover': return state.voiceovers.filter((v) => Tracks.blockTrackId(state.tracks, v, 'voiceover') === id).length;
    case 'music': return state.music && Tracks.blockTrackId(state.tracks, state.music, 'music') === id ? 1 : 0;
    case 'annotation': return state.annotations.filter((a) => Tracks.blockTrackId(state.tracks, a, 'annotation') === id).length;
    case 'zoom': return track.builtin ? state.segments.length : 0;
    case 'speed': return track.builtin ? state.speedSegments.length : 0;
    case 'camera': return track.builtin ? state.cameraSegments.length : 0;
    default: return 0;
  }
}
function laneWrapFor(trackId, mainWrapId) {
  const extra = [...document.querySelectorAll('[data-blocks-for]')]
    .find((x) => x.dataset.blocksFor === String(trackId));
  return extra || $(mainWrapId);
}
function renderTracks() {
  // Built-in lanes: tag with their track, apply hidden/deleted state.
  for (const [kind, laneId] of Object.entries(BUILTIN_LANES)) {
    const lane = $(laneId); if (!lane) continue;
    const t = state.tracks.find((x) => x.kind === kind && x.builtin) || Tracks.firstOfKind(state.tracks, kind);
    lane.dataset.trackKind = kind;
    if (t) lane.dataset.trackId = t.id; else delete lane.dataset.trackId;
    lane.classList.toggle('track-hidden', !t || t.hidden);
    lane.classList.toggle('track-locked', !!(t && t.locked));
  }
  const host = $('extraTracks');
  if (host) {
    host.innerHTML = '';
    for (const t of state.tracks.filter((x) => !x.builtin)) {
      const lane = document.createElement('div');
      lane.className = 'user-track' + (t.hidden ? ' track-hidden' : '') + (t.locked ? ' track-locked' : '');
      lane.dataset.trackId = t.id; lane.dataset.trackKind = t.kind;
      lane.innerHTML = '<span class="user-track-label"></span><div class="user-track-blocks"></div>';
      lane.querySelector('.user-track-blocks').dataset.blocksFor = t.id;
      lane.querySelector('.user-track-label').textContent =
        `${t.name}${t.muted ? ' · muted' : ''}${t.locked ? ' · locked' : ''} — drag ${Tracks.LABELS[t.kind].toLowerCase()} blocks here`;
      lane.title = `Track ${t.name} (${Tracks.LABELS[t.kind]}) — drag compatible blocks between lanes. Manage in Add track.`;
      host.appendChild(lane);
    }
  }
}
function renderAllLanes() {
  renderTracks(); renderClipBlocks(); renderAnnotationBlocks(); renderAudioBlocks();
}
function addUserTrack(kind) {
  const res = Tracks.addTrack(state.tracks, kind);
  if (!res) return;
  pushHistory();
  state.tracks = res.tracks;
  renderAllLanes(); renderTrackMenu();
  setStatus(`Track “${res.track.name}” added — drag ${Tracks.LABELS[kind].toLowerCase()} blocks onto it, or leave it empty. It saves with the project.`);
}
function deleteUserTrack(track) {
  if (track.kind === 'video' && track.builtin) { setStatus('The main Video track cannot be deleted — it holds the clip playlist.'); return; }
  const n = trackBlockCount(track);
  if (n > 0) { setStatus(`Track “${track.name}” still has ${n} block(s) — drag them to another ${Tracks.LABELS[track.kind]} track or delete them first.`); return; }
  pushHistory();
  state.tracks = state.tracks.filter((t) => t.id !== track.id);
  renderAllLanes(); renderTrackMenu();
  setStatus(`Track “${track.name}” deleted. Add it back any time from Add track. Undo brings it back.`);
}
function toggleTrackProp(track, prop) {
  pushHistory();
  track[prop] = !track[prop];
  if (track.kind === 'video' && prop === 'muted') setClipMuted(track.muted, false);
  renderAllLanes(); renderTrackMenu(); updateAudioTrackPlayback();
  const word = prop === 'hidden' ? (track.hidden ? 'hidden — its content is skipped in preview/export' : 'shown again')
    : prop === 'muted' ? (track.muted ? 'muted' : 'unmuted')
    : (track.locked ? 'locked — blocks cannot be moved or deleted' : 'unlocked');
  setStatus(`Track “${track.name}” ${word}.`);
}
function renderTrackMenu() {
  const menu = $('trackMenu');
  if (!menu) return;
  menu.innerHTML = '';
  const addHead = document.createElement('div');
  addHead.className = 'track-menu-head'; addHead.textContent = 'ADD TRACK';
  menu.appendChild(addHead);
  for (const kind of ['video', 'voiceover', 'music', 'annotation', 'zoom', 'camera', 'speed']) {
    const b = document.createElement('button');
    b.className = 'track-add-btn'; b.dataset.addTrack = kind;
    b.textContent = `+ ${Tracks.LABELS[kind]} track`;
    b.addEventListener('click', () => addUserTrack(kind));
    menu.appendChild(b);
  }
  const head = document.createElement('div');
  head.className = 'track-menu-head'; head.textContent = 'MANAGE TRACKS';
  menu.appendChild(head);
  for (const t of state.tracks) {
    const row = document.createElement('div');
    row.className = 'track-row'; row.dataset.trackRow = t.id;
    const name = document.createElement('input');
    name.className = 'track-name'; name.value = t.name; name.title = `${Tracks.LABELS[t.kind]} track — rename`;
    name.addEventListener('change', () => {
      const v = name.value.trim().slice(0, 40);
      if (!v) { name.value = t.name; return; }
      pushHistory(); t.name = v; renderAllLanes(); renderTrackMenu();
      setStatus(`Track renamed to “${v}”.`);
    });
    row.appendChild(name);
    const mk = (label, title, fn, active) => {
      const b = document.createElement('button');
      b.className = 'track-mini-btn' + (active ? ' active' : '');
      b.textContent = label; b.title = title;
      b.addEventListener('click', fn); row.appendChild(b); return b;
    };
    mk(t.hidden ? 'Show' : 'Hide', t.hidden ? 'Show track' : 'Hide track + skip its content', () => toggleTrackProp(t, 'hidden'), t.hidden);
    mk(t.muted ? 'Unmute' : 'Mute', 'Mute/unmute track', () => toggleTrackProp(t, 'muted'), t.muted);
    mk(t.locked ? 'Unlock' : 'Lock', 'Lock/unlock track blocks', () => toggleTrackProp(t, 'locked'), t.locked);
    mk('Delete', 'Delete track (must be empty)', () => deleteUserTrack(t), false);
    menu.appendChild(row);
  }
}
// Which compatible lane is under the pointer at drop time (drag between tracks)?
function dropLaneAt(clientX, clientY, kind) {
  const el = document.elementFromPoint(clientX, clientY);
  const lane = el && el.closest ? el.closest('[data-track-kind]') : null;
  if (!lane || lane.dataset.trackKind !== kind || !lane.dataset.trackId) return null;
  const t = Tracks.trackById(state.tracks, lane.dataset.trackId);
  return t ? { trackId: t.id, kind: t.kind, name: t.name } : null;
}
function showDragTip(trackEl, clientX, text, cached) {
  const tip = $('dragTip'), tracks = $('tracks');
  if (!tip || !tracks) return;
  // v0.15.2: drags pass rects cached at drag-start — reading layout on
  // every pointermove was a main cause of choppy/breaking drags.
  const tr = cached ? cached.tracksRect : tracks.getBoundingClientRect();
  const kr = cached ? cached.trackRect : trackEl.getBoundingClientRect();
  tip.textContent = text;
  tip.style.left = (clientX - tr.left) + 'px';
  tip.style.top = (kr.top - tr.top) + 'px';
  tip.classList.remove('hidden');
}
function hideDragTip() { const tip = $('dragTip'); if (tip) tip.classList.add('hidden'); }
// Drag a timeline block: big 16px+ edge hit zones with visible grips,
// pointer capture (drag survives leaving the block / Windows scaling),
// live readout tooltip, optional snapping, history pushed on first move.
function dragBlock(e, el, trackEl, orig, onCommit, opts) {
  opts = opts || {};
  e.preventDefault(); e.stopPropagation();
  const rect = trackEl.getBoundingClientRect();
  const x0 = e.clientX, y0 = e.clientY;
  const elRect = el.getBoundingClientRect();
  const rel = e.clientX - elRect.left;
  const w = elRect.width;
  const edge = Math.max(16, Math.min(26, w * 0.38));
  const mode = rel < edge ? 'left' : rel > w - edge ? 'right' : 'move';
  let next = { start: orig.start, end: orig.end };
  let moved = false, lastEv = null;
  try { el.setPointerCapture(e.pointerId); } catch (_) { /* older engines */ }
  const fullSpan = mode === 'move' && !opts.allowFullSpan && (orig.end - orig.start) >= state.duration - 40;
  // v0.15.2 live drag: cache everything layout-ish once (track rect,
  // tip rects, snap points), coalesce pointermove into one rAF, and
  // move the block with transform (compositor-only, no relayout).
  // Heavy work (lane rebuilds, panels) already happens on drop.
  const tipCache = { tracksRect: $('tracks').getBoundingClientRect(), trackRect: rect };
  const snapPts = state.snapOn ? snapPoints() : null;
  const origLeftPx = el.offsetLeft, origWPx = el.offsetWidth;
  let pending = null, rafId = 0;
  const applyMove = () => {
    rafId = 0;
    if (!pending) return;
    const ev = pending; pending = null;
    const dMs = ((ev.clientX - x0) / rect.width) * state.duration;
    if (fullSpan) {
      // A block spanning the whole timeline cannot move sideways — respond
      // visibly (shake + hint) instead of feeling dead, and don't push a
      // no-op history entry. Shrinking via the white grips unlocks moving.
      el.classList.add('dragging', 'full-span-shake');
      const shake = Math.max(-7, Math.min(7, (ev.clientX - x0) * 0.12));
      el.style.transform = `translateX(${shake}px)`;
      showDragTip(trackEl, ev.clientX, 'Full-width block — drag the white grips to shrink it, then move', tipCache);
      return;
    }
    if (mode === 'move') {
      const len = orig.end - orig.start;
      if (opts.allowFullSpan && orig.end >= state.duration - 40) {
        // Audio lane: a full-width (looping) block can still slide right;
        // its end stays pinned to the clip end and the block shortens.
        const start = M.clamp(orig.start + dMs, 0, state.duration - 300);
        next = { start, end: state.duration };
      } else {
        next = M.clampBlock(orig.start + dMs, orig.start + dMs + len, state.duration, len);
      }
    } else if (mode === 'left') next = M.clampBlock(orig.start + dMs, orig.end, state.duration, 300);
    else next = M.clampBlock(orig.start, orig.end + dMs, state.duration, 300);
    if (snapPts) {
      const thresh = (9 / rect.width) * state.duration;
      if (mode === 'move') {
        const snapped = M.snapTime(next.start, snapPts, thresh);
        if (opts.allowFullSpan && orig.end >= state.duration - 40) {
          next = { start: M.clamp(snapped, 0, state.duration - 300), end: state.duration };
        } else {
          const len = next.end - next.start;
          next = M.clampBlock(snapped, snapped + len, state.duration, len);
        }
      } else if (mode === 'left') next.start = Math.min(M.snapTime(next.start, snapPts, thresh), next.end - 300);
      else next.end = Math.max(M.snapTime(next.end, snapPts, thresh), next.start + 300);
    }
    if (opts.neighbors) {
      next = M.clampBlockAgainstNeighbors(next, orig, opts.neighbors, state.duration, mode, 60, 300);
    }
    const pxPerMs = rect.width / Math.max(1, state.duration);
    if (mode === 'move' && !(opts.allowFullSpan && orig.end >= state.duration - 40)) {
      // 1:1 with the pointer (clamped/snapped), plus vertical follow
      // so cross-track drags feel attached to the cursor.
      const dxPx = (next.start - orig.start) * pxPerMs;
      el.style.transform = `translate(${dxPx}px, ${ev.clientY - y0}px)`;
    } else if (mode === 'left') {
      const shift = (next.start - orig.start) * pxPerMs;
      el.style.transform = `translateX(${shift}px)`;
      el.style.width = Math.max(8, origWPx - shift) + 'px';
    } else {
      // right grip, or full-span audio slide (start moves, end pinned)
      if (mode === 'move') {
        const shift = (next.start - orig.start) * pxPerMs;
        el.style.transform = `translateX(${shift}px)`;
        el.style.width = Math.max(8, origWPx - shift) + 'px';
      } else {
        el.style.width = Math.max(8, origWPx + (next.end - orig.end) * pxPerMs) + 'px';
      }
    }
    void origLeftPx;
    const label = opts.describe ? opts.describe(next, mode)
      : `${fmtTime(next.start)} – ${fmtTime(next.end)} · ${((next.end - next.start) / 1000).toFixed(1)}s`;
    showDragTip(trackEl, ev.clientX, label, tipCache);
  };
  const move = (ev) => {
    lastEv = { clientX: ev.clientX, clientY: ev.clientY };
    if (!moved && !fullSpan && Math.abs(ev.clientX - x0) < 3 && Math.abs(ev.clientY - y0) < 6) return;
    if (!moved && !fullSpan) { moved = true; el.classList.add('dragging'); pushHistory(); }
    pending = lastEv;
    if (!rafId) rafId = requestAnimationFrame(applyMove);
  };
  const up = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    if (rafId) cancelAnimationFrame(rafId);
    if (pending) applyMove(); // flush final point before committing
    el.classList.remove('dragging', 'full-span-shake');
    el.style.transform = '';
    hideDragTip();
    if (fullSpan && !moved) {
      setStatus('That block spans the whole timeline, so it cannot move sideways yet — drag a white grip to shrink it, then drag the block.');
      onCommit({ start: orig.start, end: orig.end }, 'click');
      return;
    }
    if (!moved) { onCommit({ start: orig.start, end: orig.end }, 'click'); return; }
    onCommit(next, mode, lastEv ? dropLaneAt(lastEv.clientX, lastEv.clientY, opts.kind) : null);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}
let zoomGroupSeq = 0;
// Pin a zoom segment's identity so rebuildMotion's clusterer can never
// fuse it into a neighbour after a user edit (drag/resize/numeric).
function pinZoomGroup(seg) {
  const existing = seg.clicks.find((c) => c.zoomGroup);
  const gid = existing ? existing.zoomGroup : `user-${Date.now()}-${++zoomGroupSeq}`;
  seg.clicks.forEach((c) => { c.zoomGroup = gid; });
  return gid;
}
function renderZoomBlocks() {
  const wrap = $('zoomBlocks');
  if (!wrap) return;
  wrap.innerHTML = '';
  // Overlapping zooms stack into lanes so every block stays grabbable
  // instead of hiding under its neighbour.
  const laneEnds = [];
  const laneOf = state.segments.map((seg) => {
    let lane = laneEnds.findIndex((end) => seg.start >= end - 60);
    if (lane < 0) { laneEnds.push(seg.end); lane = laneEnds.length - 1; }
    else laneEnds[lane] = seg.end;
    return lane;
  });
  $('zoomTrack').style.height = Math.max(40, laneEnds.length * 44 - 4) + 'px';
  state.segments.forEach((seg, segIdx) => {
    const b = document.createElement('div');
    b.style.top = (laneOf[segIdx] * 44) + 'px';
    b.className = 'zoom-block' + (seg.disabled ? ' off' : '') + (state.selectedZoom === seg ? ' sel' : '');
    b.style.left = `${(seg.start / state.duration) * 100}%`;
    b.style.width = `${Math.max(4, ((seg.end - seg.start) / state.duration) * 100)}%`;
    const manual = seg.clicks.some((c) => c.manual);
    b.innerHTML = `<span class="zb-label">${window.GlideIcons.svg('search', 13)}${fmtZoom(seg.zoom)}×</span><span class="zb-badge">${manual ? 'Manual' : 'Auto'}</span><span class="zb-edge zb-edge-l"></span><span class="zb-edge zb-edge-r"></span>`;
    b.title = `Zoom ${fmtZoom(seg.zoom)}× ${fmtTime(seg.start)}–${fmtTime(seg.end)}${seg.disabled ? ' (disabled)' : ''} — drag to move, drag grips to resize, click to edit`;
    let dragged = false;
    b.addEventListener('pointerdown', (e) => {
      const startX = e.clientX;
      dragBlock(e, b, $('zoomTrack'), { start: seg.start, end: seg.end }, (next, mode) => {
        dragged = mode !== 'click';
        if (!dragged) { selectZoom(seg, true); return; }
        pinZoomGroup(seg);
        const first = seg.clicks[0], last = seg.clicks[seg.clicks.length - 1];
        if (mode === 'move') {
          const d = next.start - seg.start;
          seg.clicks.forEach((c) => { c.t = Math.round(M.clamp(c.t + d, 0, state.duration)); if (c.holdEndMs) c.holdEndMs += d; });
        } else if (mode === 'left') {
          first.leadMs = Math.round(M.clamp(first.t - next.start, 150, 3500));
        } else {
          last.holdEndMs = Math.round(M.clamp(next.end - 1400, 0, state.duration));
        }
        rebuildMotion();
        const moved = state.segments.find((x) => x.clicks.includes(first));
        if (moved) selectZoom(moved, false);
        setStatus(`Zoom ${mode === 'move' ? 'moved to ' + fmtTime(first.t) : 'resized'} — preview and export updated.`);
      }, { neighbors: state.segments.filter((x) => x !== seg).map((x) => ({ start: x.start, end: x.end })),
        describe: (next) => `Zoom ${fmtZoom(seg.zoom)}× · ${fmtTime(next.start)} – ${fmtTime(next.end)} · ${((next.end-next.start)/1000).toFixed(1)}s` });
      void startX;
    });
    wrap.appendChild(b);
  });
}
let speedSegSeq = 0;
function renderSpeedBlocks() {
  const wrap = $('speedBlocks');
  if (!wrap) return;
  wrap.innerHTML = '';
  $('speedTrack').style.display = state.speedSegments.length ? '' : 'none';
  for (const seg of state.speedSegments) {
    const b = document.createElement('div');
    b.className = 'speed-block' + (state.selectedSpeedSeg === seg ? ' sel' : '');
    b.style.left = (seg.start / state.duration) * 100 + '%';
    b.style.width = Math.max(3, ((seg.end - seg.start) / state.duration) * 100) + '%';
    b.innerHTML = `<span class="zb-label">${window.GlideIcons.svg('gauge', 13)}<span class="zb-label-text"></span></span><span class="zb-edge zb-edge-l"></span><span class="zb-edge zb-edge-r"></span>`;
    b.querySelector('.zb-label-text').textContent = `${fmtSpeed(seg.speed)}×`;
    b.title = `Speed segment ${fmtSpeed(seg.speed)}× ${fmtTime(seg.start)}–${fmtTime(seg.end)} — drag move/resize, click to edit in the segment editor, double-click deletes`;
    b.addEventListener('pointerdown', (e) => {
      dragBlock(e, b, $('speedTrack'), seg, (next, mode) => {
        const changed = mode !== 'click';
        seg.start = Math.round(next.start); seg.end = Math.round(next.end);
        state.selectedSpeedSeg = seg; state.selectedKind = 'speed';
        syncSpeedUI();
        renderSpeedBlocks(); updateTrimUI();
        if (!changed) seek(seg.start);
        setStatus(`Speed segment ${fmtSpeed(seg.speed)}× · ${fmtTime(seg.start)} to ${fmtTime(seg.end)} · export ${fmtTime(clipOutputDurationMs())}.`);
        updateTimelineActions();
      }, { neighbors: state.speedSegments.filter((x) => x !== seg).map((x) => ({ start: x.start, end: x.end })),
        describe: (next) => `Speed ${fmtSpeed(seg.speed)}× · ${fmtTime(next.start)} – ${fmtTime(next.end)}` });
    });
    b.addEventListener('dblclick', () => {
      pushHistory();
      state.speedSegments = state.speedSegments.filter((x) => x !== seg);
      if (state.selectedSpeedSeg === seg) { state.selectedSpeedSeg = null; state.selectedKind = null; }
      renderSpeedBlocks(); updateTrimUI(); updateTimelineActions();
      setStatus('Speed segment deleted.');
    });
    wrap.appendChild(b);
  }
}
// Speed bar sync (v0.6.1): "Clip speed" chips ALWAYS show/edit the whole
// clip; the segment editor only appears for a selected speed segment and
// only edits that segment. The two never share controls or state.
function syncSpeedUI() {
  const clipSeg = state.selectedKind === 'clip' ? state.selectedClipSeg : null;
  document.querySelectorAll('[data-clip-speed]').forEach((b) =>
    b.classList.toggle('sel', parseFloat(b.dataset.clipSpeed) === (clipSeg ? clipSeg.speed : state.speed)));
  const speedLabel = document.querySelector('.speed-bar-label');
  if (speedLabel) speedLabel.textContent = clipSeg ? 'Segment speed' : 'Clip speed';
  const seg = state.selectedKind === 'speed' ? state.selectedSpeedSeg : null;
  const editor = $('segSpeedEditor'), hint = $('speedBarHint');
  if (editor) editor.classList.toggle('hidden', !seg);
  if (hint) hint.classList.toggle('hidden', !!seg);
  if (!seg) return;
  if ($('segSpeedVal')) $('segSpeedVal').textContent = fmtSpeed(seg.speed) + '×';
  document.querySelectorAll('[data-seg-speed]').forEach((b) =>
    b.classList.toggle('sel', parseFloat(b.dataset.segSpeed) === seg.speed));
  if ($('segSpeedStart') && document.activeElement !== $('segSpeedStart'))
    $('segSpeedStart').value = (seg.start / 1000).toFixed(1);
  if ($('segSpeedEnd') && document.activeElement !== $('segSpeedEnd'))
    $('segSpeedEnd').value = (seg.end / 1000).toFixed(1);
}
let camSegSeq = 1;
function renderCameraBlocks() {
  const wrap = $('cameraBlocks'), empty = $('cameraTrackEmpty');
  if (!wrap) return;
  const has = state.mode === 'demo' || state.hasCam;
  if (empty) empty.style.display = has && state.cameraSegments.length ? 'none' : '';
  if (empty && !has) empty.textContent = state.sourceKind === 'imported' ? 'No camera in imported video' : 'No camera recorded';
  else if (empty && !state.cameraSegments.length) empty.textContent = 'Camera segments: none — add one in the Camera panel';
  wrap.innerHTML = '';
  if (!has) return;
  for (const seg of state.cameraSegments) {
    const b = document.createElement('div');
    b.className = 'camera-block' + (seg.enabled ? '' : ' off') + (state.selectedCamSeg === seg ? ' sel' : '');
    b.style.left = (seg.start / state.duration) * 100 + '%';
    b.style.width = Math.max(3, ((seg.end - seg.start) / state.duration) * 100) + '%';
    b.innerHTML = `<span class="zb-label">${window.GlideIcons.svg(seg.enabled ? 'camera' : 'eyeOff', 13)}Camera</span><span class="zb-edge zb-edge-l"></span><span class="zb-edge zb-edge-r"></span>`;
    b.title = `Camera ${seg.enabled ? 'on' : 'off'} ${fmtTime(seg.start)}–${fmtTime(seg.end)} — drag move/resize, double-click toggles`;
    b.addEventListener('pointerdown', (e) => {
      dragBlock(e, b, $('cameraTrack'), seg, (next, mode) => {
        const changed = mode !== 'click';
        seg.start = Math.round(next.start); seg.end = Math.round(next.end);
        state.selectedCamSeg = seg; state.selectedKind = 'camera';
        renderCameraBlocks(); renderCamSegList(); syncCamControls(); updateTimelineActions();
        if (!changed) seek(seg.start);
        else setStatus(`Camera segment ${fmtTime(seg.start)} to ${fmtTime(seg.end)}${seg.enabled ? '' : ' (off)'}.`);
      }, { neighbors: state.cameraSegments.filter((x) => x !== seg).map((x) => ({ start: x.start, end: x.end })),
        describe: (next) => `Camera · ${fmtTime(next.start)} – ${fmtTime(next.end)}` });
    });
    b.addEventListener('dblclick', () => { pushHistory(); seg.enabled = !seg.enabled; renderCameraBlocks(); renderCamSegList(); });
    wrap.appendChild(b);
  }
}
function renderCamSegList() {
  const list = $('camSegList');
  if (!list) return;
  list.innerHTML = '';
  const has = state.mode === 'demo' || state.hasCam;
  $('addCamSegBtn').disabled = !has;
  state.cameraSegments.slice().sort((a, b) => a.start - b.start).forEach((seg) => {
    const row = document.createElement('div');
    row.className = 'zoom-row' + (state.selectedCamSeg === seg ? ' sel' : '');
    row.innerHTML = `<button class="z-time">${fmtTime(seg.start)}–${fmtTime(seg.end)}</button>
      <button class="seg-toggle" title="Toggle segment">${window.GlideIcons.svg(seg.enabled ? 'eye' : 'eyeOff', 15)}</button>
      <button class="z-del" title="Delete segment">${window.GlideIcons.svg('x', 13)}</button>`;
    row.querySelector('.z-time').addEventListener('click', () => { state.selectedCamSeg = seg; state.selectedKind = 'camera'; seek(seg.start); renderCameraBlocks(); renderCamSegList(); syncCamControls(); updateTimelineActions(); });
    row.querySelector('.seg-toggle').addEventListener('click', () => { pushHistory(); seg.enabled = !seg.enabled; renderCameraBlocks(); renderCamSegList(); });
    row.querySelector('.z-del').addEventListener('click', () => {
      pushHistory();
      state.cameraSegments = state.cameraSegments.filter((x) => x !== seg);
      renderCameraBlocks(); renderCamSegList();
    });
    list.appendChild(row);
  });
}

function updateTrimUI(light) {
  const d = state.duration || 1;
  const l = (state.trimStart / d) * 100, r = (state.trimEnd / d) * 100;
  if ($('trimStart')) $('trimStart').style.left = l + '%';
  if ($('trimEnd')) $('trimEnd').style.left = r + '%';
  if ($('tlTrimShadeL')) $('tlTrimShadeL').style.width = l + '%';
  if ($('tlTrimShadeR')) $('tlTrimShadeR').style.width = (100 - r) + '%';
  if ($('trimInNum') && document.activeElement !== $('trimInNum')) $('trimInNum').value = (state.trimStart / 1000).toFixed(1);
  if ($('trimOutNum') && document.activeElement !== $('trimOutNum')) $('trimOutNum').value = (state.trimEnd / 1000).toFixed(1);
  if ($('trimReadout')) $('trimReadout').textContent =
    `In ${fmtTime(state.trimStart)} · Out ${fmtTime(state.trimEnd)} · Export ${fmtTime(clipOutputDurationMs())}`;
  // v0.15.2: light = during trim-handle drag; rebuilding clip blocks
  // on every pointermove made the drag break/chop. Full render on drop.
  if (!light) { renderClipBlocks(); syncLoopUI(); }
}



// ---------- v0.10 annotations ----------
let annSeq = 0;
function annotationById(id) { return state.annotations.find((a) => a.id === id) || null; }
function selectAnnotation(a, seekIt) {
  state.selectedAnnotation = a || null;
  if (a) {
    state.selectedKind = 'annotation';
    document.querySelector('[data-rail="annotate"]').click();
    if (seekIt) seek(a.start);
  } else if (state.selectedKind === 'annotation') state.selectedKind = null;
  renderAnnotationBlocks(); renderAnnList(); syncAnnEditor(); updateTimelineActions();
}
function addAnnotation(type) {
  pushHistory();
  const a = Ann.create(type, Math.round(state.time), state.duration);
  // Nudge repeats so a second text/arrow/mask does not hide exactly under the first.
  const same = state.annotations.filter((x) => x.type === type).length;
  if (same) {
    const off = 0.035 * (same % 4);
    a.x = M.clamp(a.x + off, 0, 0.95); a.y = M.clamp(a.y + off, 0, 0.95);
    a.x2 = M.clamp(a.x2 + off, 0, 0.99); a.y2 = M.clamp(a.y2 + off, 0, 0.99);
    Ann.syncBox(a);
  }
  state.annotations.push(a);
  selectAnnotation(a, false);
  setStatus(`${Ann.label(a)} annotation added ${fmtTime(a.start)} to ${fmtTime(a.end)} — drag it on the preview, drag its lane block to retime.`);
  return a;
}
function renderAnnotationBlocks() {
  const wrap = $('annotationBlocks'), track = $('annotationTrack');
  if (!wrap || !track) return;
  track.classList.toggle('hidden', !state.annotations.some((a) => Tracks.blockTrackId(state.tracks, a, 'annotation') === 'track-annotation'));
  wrap.innerHTML = '';
  document.querySelectorAll('.user-track[data-track-kind="annotation"] .user-track-blocks').forEach((w) => { w.innerHTML = ''; });
  const laneInfo = Ann.lanes(state.annotations);
  track.style.height = Math.max(36, laneInfo.count * 40 - 4) + 'px';
  const icons = { text: 'type', arrow: 'arrowUpRight', blur: 'blur' };
  for (const a of state.annotations) {
    const b = document.createElement('div');
    b.className = `annotation-block ann-${Ann.TYPES.includes(a.type) ? a.type : 'text'}` + (a.enabled ? '' : ' off') +
      (state.selectedAnnotation === a ? ' sel' : '');
    b.style.top = (laneInfo.laneOf[a.id] * 40) + 'px';
    b.style.left = (a.start / state.duration) * 100 + '%';
    b.style.width = Math.max(3, ((a.end - a.start) / state.duration) * 100) + '%';
    b.innerHTML = `<span class="zb-label">${window.GlideIcons.svg(icons[a.type] || 'type', 13)}<span class="zb-label-text"></span></span><span class="zb-edge zb-edge-l"></span><span class="zb-edge zb-edge-r"></span>`;
    b.querySelector('.zb-label-text').textContent = Ann.label(a);
    b.title = `${Ann.label(a)} ${fmtTime(a.start)}–${fmtTime(a.end)}${a.enabled ? '' : ' (off)'} — drag to move, drag grips to resize, click to edit`;
    b.addEventListener('pointerdown', (e) => {
      const lane = laneInfo.laneOf[a.id];
      const neighbors = state.annotations
        .filter((x) => x !== a && laneInfo.laneOf[x.id] === lane)
        .map((x) => ({ start: x.start, end: x.end }));
      if (trackLocked(a, 'annotation', 'move')) { e.preventDefault(); return; }
      dragBlock(e, b, track, { start: a.start, end: a.end }, (next, mode, drop) => {
        a.start = Math.round(next.start); a.end = Math.round(next.end);
        if (drop && drop.kind === 'annotation') a.trackId = drop.trackId;
        selectAnnotation(a, mode === 'click');
        if (mode !== 'click') setStatus(`${Ann.label(a)} ${fmtTime(a.start)} to ${fmtTime(a.end)} — preview and export updated.`);
      }, { neighbors, kind: 'annotation', describe: (next) => `${Ann.label(a)} · ${fmtTime(next.start)} – ${fmtTime(next.end)} · ${((next.end - next.start) / 1000).toFixed(1)}s` });
    });
    (laneWrapFor(Tracks.blockTrackId(state.tracks, a, 'annotation'), 'annotationBlocks') || wrap).appendChild(b);
  }
}
function renderAnnList() {
  const list = $('annList');
  if (!list) return;
  list.innerHTML = '';
  if (!state.annotations.length) {
    list.innerHTML = '<span class="note">None yet — add text, an arrow or a blur mask above.</span>';
    return;
  }
  state.annotations.slice().sort((x, y) => x.start - y.start).forEach((a) => {
    const row = document.createElement('div');
    row.className = 'ann-row' + (state.selectedAnnotation === a ? ' sel' : '') + (a.enabled ? '' : ' off');
    row.innerHTML = `<div class="ann-row-main"><span class="ann-row-name"></span>
      <span class="ann-row-meta"></span></div>
      <button class="row-icon-btn ann-toggle" title="${a.enabled ? 'Disable' : 'Enable'} annotation">${window.GlideIcons.svg(a.enabled ? 'eye' : 'eyeOff', 15)}</button>
      <button class="row-icon-btn danger ann-del" title="Delete annotation">${window.GlideIcons.svg('trash', 14)}</button>`;
    row.querySelector('.ann-row-name').textContent = Ann.label(a);
    row.querySelector('.ann-row-meta').textContent =
      `${a.type} · ${fmtTime(a.start)}–${fmtTime(a.end)} · ${a.entry} entry`;
    row.querySelector('.ann-row-main').addEventListener('click', () => selectAnnotation(a, true));
    row.querySelector('.ann-toggle').addEventListener('click', () => {
      pushHistory(); a.enabled = !a.enabled;
      renderAnnotationBlocks(); renderAnnList(); syncAnnEditor();
      setStatus(`${Ann.label(a)} ${a.enabled ? 'enabled' : 'disabled — block stays, export skips it'}.`);
    });
    row.querySelector('.ann-del').addEventListener('click', () => deleteAnnotation(a));
    list.appendChild(row);
  });
}
function syncAnnEditor() {
  const a = state.selectedAnnotation;
  const editor = $('annEditor');
  if (!editor) return;
  editor.classList.toggle('hidden', !a);
  if ($('selAnnNote')) $('selAnnNote').textContent = a
    ? `${Ann.label(a)} · ${fmtTime(a.start)}–${fmtTime(a.end)} · drag on preview to move${a.type === 'arrow' ? ', drag endpoints to aim' : ', drag corners to resize'}`
    : 'No annotation selected — add one above or click a block on the annotation lane.';
  if (!a) return;
  $('annTextEditor').classList.toggle('hidden', a.type !== 'text');
  $('annArrowEditor').classList.toggle('hidden', a.type !== 'arrow');
  $('annBlurEditor').classList.toggle('hidden', a.type !== 'blur');
  if (document.activeElement !== $('annText')) $('annText').value = a.text || '';
  $('annFontSize').value = a.fontSize; $('annFontVal').textContent = a.fontSize + 'px';
  $('annBg').checked = !!a.bg;
  $('annWidth').value = a.width; $('annWidthVal').textContent = a.width + 'px';
  document.querySelectorAll('[data-ann-dir]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.annDir === a.direction));
  $('annBlur').value = a.blur; $('annBlurVal').textContent = a.blur + 'px';
  document.querySelectorAll('[data-ann-blur-style]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.annBlurStyle === a.blurStyle));
  document.querySelectorAll('[data-ann-shape]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.annShape === a.shape));
  $('annColor').value = a.color; $('annColorVal').textContent = a.color.toUpperCase();
  document.querySelectorAll('[data-ann-entry]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.annEntry === a.entry));
  if (document.activeElement !== $('annStart')) $('annStart').value = (a.start / 1000).toFixed(1);
  if (document.activeElement !== $('annEnd')) $('annEnd').value = (a.end / 1000).toFixed(1);
  $('annEnabled').checked = !!a.enabled;
  paintAllRanges();
}
function deleteAnnotation(a) {
  if (!a) return;
  pushHistory();
  state.annotations = state.annotations.filter((x) => x !== a);
  if (state.selectedAnnotation === a) { state.selectedAnnotation = null; state.selectedKind = null; }
  renderAnnotationBlocks(); renderAnnList(); syncAnnEditor(); updateTimelineActions();
  setStatus('Annotation deleted. Undo brings it back.');
}
function duplicateAnnotation(a) {
  if (!a) return;
  pushHistory();
  const len = a.end - a.start;
  let start = a.end + 400;
  if (start + len > state.duration) start = Math.max(0, a.start - len - 400);
  const copy = Ann.normalize(Object.assign({}, a, {
    id: 'ann-' + Date.now().toString(36) + '-' + (++annSeq),
    start: Math.round(start), end: Math.round(start + len),
    x: M.clamp(a.x + 0.02, 0, 0.95), y: M.clamp(a.y + 0.02, 0, 0.95),
    x2: M.clamp(a.x2 + 0.02, 0, 0.99), y2: M.clamp(a.y2 + 0.02, 0, 0.99),
  }), state.duration);
  state.annotations.push(copy);
  selectAnnotation(copy, true);
  setStatus(`${Ann.label(copy)} duplicated at ${fmtTime(copy.start)} — drag it anywhere.`);
}
function applyAnnTiming() {
  const a = state.selectedAnnotation; if (!a) return;
  const startMs = parseFloat($('annStart').value) * 1000;
  const endMs = parseFloat($('annEnd').value) * 1000;
  if (!isFinite(startMs) || !isFinite(endMs)) { syncAnnEditor(); return; }
  const lane = Ann.lanes(state.annotations).laneOf[a.id];
  const laneOf = Ann.lanes(state.annotations).laneOf;
  const nb = state.annotations.filter((x) => x !== a && laneOf[x.id] === lane)
    .map((x) => ({ start: x.start, end: x.end }));
  const c1 = M.clampBlockAgainstNeighbors({ start: startMs, end: a.end },
    { start: a.start, end: a.end }, nb, state.duration, 'left', 60, 300);
  const c2 = M.clampBlockAgainstNeighbors({ start: c1.start, end: endMs },
    { start: a.start, end: a.end }, nb, state.duration, 'right', 60, 300);
  a.start = Math.round(c2.start); a.end = Math.round(c2.end);
  renderAnnotationBlocks(); renderAnnList(); syncAnnEditor();
  setStatus(`${Ann.label(a)} ${fmtTime(a.start)} to ${fmtTime(a.end)}.`);
  void lane;
}

// Annotation rendering: blur masks first (they hide the video), then
// arrows, then text — identical in preview, video export and GIF because
// all three go through render(). Selection handles are preview-only.
const annTempCanvas = document.createElement('canvas');
const annMosaicCanvas = document.createElement('canvas'); // reused, not per-frame
function drawAnnotations(t, W, H, geom) {
  const visible = Ann.visibleAt(state.annotations.filter((a) => !Tracks.isMuted(state.tracks, a, 'annotation')), t);
  const order = { blur: 0, arrow: 1, text: 2 };
  visible.sort((a, b) => order[a.type] - order[b.type]);
  for (const a of visible) {
    const entry = Ann.entryState(a, t);
    ctx.save();
    ctx.globalAlpha = entry.alpha;
    const b = Ann.bounds(a);
    const cx = (b.x + b.w / 2) * W, cy = (b.y + b.h / 2) * H;
    if (entry.scale !== 1) {
      ctx.translate(cx, cy); ctx.scale(entry.scale, entry.scale); ctx.translate(-cx, -cy);
    }
    if (a.type === 'blur') {
      const x = a.x * W, y = a.y * H, w = Math.max(8, a.w * W), h = Math.max(8, a.h * H);
      const tw = Math.max(2, Math.round(w)), th = Math.max(2, Math.round(h));
      if (annTempCanvas.width !== tw) annTempCanvas.width = tw;
      if (annTempCanvas.height !== th) annTempCanvas.height = th;
      const tc = annTempCanvas.getContext('2d');
      tc.drawImage(canvas, x, y, w, h, 0, 0, annTempCanvas.width, annTempCanvas.height);
      ctx.save();
      if (a.shape === 'oval') { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.clip(); }
      else { roundRectPath(ctx, x, y, w, h, Math.min(14, h / 4)); ctx.clip(); }
      if (a.blurStyle === 'mosaic') {
        const blocks = Math.max(4, Math.round(30 - a.blur * 0.45));
        const small = annMosaicCanvas;
        if (small.width !== blocks) small.width = blocks;
        const sh = Math.max(2, Math.round(blocks * h / w));
        if (small.height !== sh) small.height = sh;
        small.getContext('2d').drawImage(annTempCanvas, 0, 0, small.width, small.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, x, y, w, h);
        ctx.imageSmoothingEnabled = true;
      } else {
        const blurPx = a.blur * (H / 720);
        ctx.filter = `blur(${blurPx}px)`;
        const bleed = blurPx * 1.6;
        ctx.drawImage(annTempCanvas, x - bleed, y - bleed, w + bleed * 2, h + bleed * 2);
        ctx.filter = 'none';
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.5;
      if (a.shape === 'oval') { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.stroke(); }
      else { roundRectPath(ctx, x, y, w, h, Math.min(14, h / 4)); ctx.stroke(); }
    } else if (a.type === 'arrow') {
      const x1 = a.x * W, y1 = a.y * H, x2 = a.x2 * W, y2 = a.y2 * H;
      const lw = Math.max(2, a.width * (H / 720));
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(14, lw * 3.4);
      ctx.strokeStyle = a.color; ctx.fillStyle = a.color;
      ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.lineTo(x2 - Math.cos(ang) * head * 0.72, y2 - Math.sin(ang) * head * 0.72); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - Math.cos(ang - 0.46) * head, y2 - Math.sin(ang - 0.46) * head);
      ctx.lineTo(x2 - Math.cos(ang + 0.46) * head, y2 - Math.sin(ang + 0.46) * head);
      ctx.closePath(); ctx.fill();
    } else {
      const fs = a.fontSize * (H / 720);
      ctx.font = `750 ${fs}px "Plus Jakarta Sans", Manrope, sans-serif`;
      const maxW = Math.max(60, a.w * W - fs * 0.9);
      const words = String(a.text || 'Text').split(/\s+/);
      const lines = [];
      let line = '';
      for (const word of words) {
        const trial = line ? line + ' ' + word : word;
        if (ctx.measureText(trial).width > maxW && line) { lines.push(line); line = word; }
        else line = trial;
      }
      if (line) lines.push(line);
      const lineH = fs * 1.18;
      const textW = Math.max(...lines.map((l) => ctx.measureText(l).width), 10);
      const boxW = Math.min(W - 16, Math.max(a.w * W, textW + fs * 0.9));
      const boxH = Math.max(a.h * H, lines.length * lineH + fs * 0.55);
      const x = M.clamp(a.x * W, 4, Math.max(4, W - boxW - 4));
      const y = M.clamp(a.y * H, 4, Math.max(4, H - boxH - 4));
      if (a.bg) {
        ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5;
        ctx.fillStyle = 'rgba(10,10,13,.92)';
        roundRectPath(ctx, x, y, boxW, boxH, Math.min(18, boxH * 0.3)); ctx.fill();
        ctx.shadowColor = 'transparent';
      } else {
        ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      }
      ctx.fillStyle = a.color;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const startY = y + boxH / 2 - ((lines.length - 1) * lineH) / 2;
      lines.forEach((l, i) => ctx.fillText(l, x + boxW / 2, startY + i * lineH + 1, boxW - fs * 0.6));
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
  }
  // Preview-only selection handles (never in export/GIF).
  const sel = state.selectedAnnotation;
  if (sel && !state.exporting && sel.enabled && state.time >= sel.start && state.time < sel.end) {
    const b = Ann.bounds(sel);
    const x = b.x * W, y = b.y * H, w = b.w * W, h = b.h * H;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    const handle = (hx, hy) => {
      ctx.beginPath(); ctx.arc(hx, hy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.strokeStyle = 'rgba(10,10,13,.8)'; ctx.lineWidth = 1.6; ctx.stroke();
    };
    if (sel.type === 'arrow') { handle(sel.x * W, sel.y * H); handle(sel.x2 * W, sel.y2 * H); }
    else { handle(x, y); handle(x + w, y); handle(x, y + h); handle(x + w, y + h); }
    ctx.restore();
  }
}
function annotationPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    nx: (e.clientX - rect.left) / rect.width, ny: (e.clientY - rect.top) / rect.height,
    px: (e.clientX - rect.left) / rect.width * canvas.width,
    py: (e.clientY - rect.top) / rect.height * canvas.height, rect,
  };
}
function annotationAtPoint(e) {
  const p = annotationPoint(e);
  const visible = Ann.visibleAt(state.annotations, state.time);
  // Selected annotation first (its handles win), then topmost last-drawn.
  const ordered = visible.slice().sort((a, b) =>
    (b === state.selectedAnnotation) - (a === state.selectedAnnotation));
  for (const a of ordered) {
    const b = Ann.bounds(a), tol = 0.018; // handle grab tolerance at edges
    if (p.nx >= b.x - tol && p.nx <= b.x + b.w + tol &&
        p.ny >= b.y - tol && p.ny <= b.y + b.h + tol) return a;
  }
  return null;
}
// Drag annotations on the preview: body moves, corners resize text/blur,
// arrow endpoints re-aim. One history entry per drag.
canvas.addEventListener('pointerdown', (e) => {
  if (state.exporting || state.previewFullscreen || document.fullscreenElement) return;
  const p = annotationPoint(e);
  const a = annotationAtPoint(e);
  if (!a) {
    if (state.selectedKind === 'annotation' && state.selectedAnnotation) selectAnnotation(null, false);
    return;
  }
  e.preventDefault();
  if (state.selectedAnnotation !== a) selectAnnotation(a, false);
  const W = canvas.width, H = canvas.height;
  const near = (hx, hy) => Math.hypot(p.px - hx * W, p.py - hy * H) < 18;
  let mode = 'move';
  if (a.type === 'arrow') {
    if (near(a.x, a.y)) mode = 'tail';
    else if (near(a.x2, a.y2)) mode = 'head';
  } else {
    const b = Ann.bounds(a);
    if (near(b.x, b.y)) mode = 'nw';
    else if (near(b.x + b.w, b.y)) mode = 'ne';
    else if (near(b.x, b.y + b.h)) mode = 'sw';
    else if (near(b.x + b.w, b.y + b.h)) mode = 'se';
  }
  const orig = Object.assign({}, a);
  const startX = e.clientX, startY = e.clientY;
  let moved = false;
  canvas.classList.add('ann-drag');
  const move = (ev) => {
    const dx = (ev.clientX - startX) / p.rect.width;
    const dy = (ev.clientY - startY) / p.rect.height;
    if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
    if (!moved) { moved = true; pushHistory(); }
    if (mode === 'move') {
      if (a.type === 'arrow') {
        const cdx = M.clamp(dx, -Math.min(orig.x, orig.x2), 1 - Math.max(orig.x, orig.x2));
        const cdy = M.clamp(dy, -Math.min(orig.y, orig.y2), 1 - Math.max(orig.y, orig.y2));
        a.x = orig.x + cdx; a.y = orig.y + cdy; a.x2 = orig.x2 + cdx; a.y2 = orig.y2 + cdy;
      } else {
        a.x = M.clamp(orig.x + dx, 0, 1 - a.w);
        a.y = M.clamp(orig.y + dy, 0, 1 - a.h);
      }
    } else if (mode === 'tail') {
      a.x = M.clamp(orig.x + dx, 0.01, 0.99); a.y = M.clamp(orig.y + dy, 0.01, 0.99);
    } else if (mode === 'head') {
      a.x2 = M.clamp(orig.x2 + dx, 0.01, 0.99); a.y2 = M.clamp(orig.y2 + dy, 0.01, 0.99);
      const ang = Math.atan2(a.y2 - a.y, a.x2 - a.x);
      const dirs = ['right', 'downRight', 'down', 'downLeft', 'left', 'upLeft', 'up', 'upRight'];
      a.direction = dirs[Math.round(((ang * 180 / Math.PI) + 360) / 45) % 8];
    } else {
      let x1 = orig.x, y1 = orig.y, x2 = orig.x + orig.w, y2 = orig.y + orig.h;
      if (mode.includes('w')) x1 = M.clamp(orig.x + dx, 0, x2 - 0.04);
      if (mode.includes('e')) x2 = M.clamp(orig.x + orig.w + dx, x1 + 0.04, 1);
      if (mode.includes('n')) y1 = M.clamp(orig.y + dy, 0, y2 - 0.03);
      if (mode.includes('s')) y2 = M.clamp(orig.y + orig.h + dy, y1 + 0.03, 1);
      a.x = x1; a.y = y1; a.w = x2 - x1; a.h = y2 - y1;
    }
    Ann.syncBox(a);
    syncAnnEditor();
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    canvas.classList.remove('ann-drag');
    if (moved) {
      renderAnnList(); syncAnnEditor();
      setStatus(`${Ann.label(a)} ${mode === 'move' ? 'moved' : 'resized'} — preview and export updated.`);
    }
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
});

// ---------- v0.10 style presets ----------
function persistPresetStore() {
  try { localStorage.setItem('glideStylePresets', JSON.stringify(state.presetStore)); } catch (_) {}
}
function renderPresetList() {
  const list = $('presetList');
  if (!list) return;
  list.innerHTML = '';
  for (const p of Presets.all(state.presetStore)) {
    const isDefault = state.presetStore.defaultId === p.id;
    const isActive = state.presetStore.activeId === p.id;
    const row = document.createElement('div');
    row.className = 'preset-row' + (isActive ? ' active' : '');
    row.dataset.presetId = p.id;
    row.innerHTML = `<div class="preset-row-main">
        ${p.builtin
          ? '<span class="preset-row-name"></span>'
          : '<input class="preset-name-input" maxlength="40" title="Rename preset">'}
        <span class="preset-row-meta"></span></div>
      ${p.builtin ? '<span class="preset-badge">BUILT-IN</span>' : ''}
      ${isDefault ? '<span class="preset-badge default">DEFAULT</span>' : ''}
      <button class="row-icon-btn preset-default ${isDefault ? 'is-default' : ''}" title="${isDefault ? 'Default for new recordings/imports — click to clear' : 'Set as default for new recordings/imports'}">${window.GlideIcons.svg('star', 15)}</button>
      <button class="chip preset-apply">Apply</button>
      ${p.builtin ? '' : `<button class="row-icon-btn danger preset-del" title="Delete preset">${window.GlideIcons.svg('trash', 14)}</button>`}`;
    row.querySelector('.preset-row-meta').textContent = Presets.describe(p);
    if (p.builtin) row.querySelector('.preset-row-name').textContent = p.name;
    else {
      const input = row.querySelector('.preset-name-input');
      input.value = p.name;
      input.addEventListener('change', () => {
        const name = input.value.trim().slice(0, 40);
        if (!name) { input.value = p.name; return; }
        const stored = state.presetStore.presets.find((x) => x.id === p.id);
        if (stored) { stored.name = name; persistPresetStore(); }
        renderPresetList();
        setStatus(`Preset renamed to “${name}”.`);
      });
    }
    row.querySelector('.preset-apply').addEventListener('click', () => applyPreset(p));
    row.querySelector('.preset-default').addEventListener('click', () => {
      state.presetStore.defaultId = isDefault ? null : p.id;
      persistPresetStore(); renderPresetList();
      setStatus(isDefault
        ? `“${p.name}” is no longer the default — new recordings/imports start with Glide defaults.`
        : `“${p.name}” is now the default look for new recordings and imports.`);
    });
    const del = row.querySelector('.preset-del');
    if (del) del.addEventListener('click', () => {
      state.presetStore.presets = state.presetStore.presets.filter((x) => x.id !== p.id);
      if (state.presetStore.defaultId === p.id) state.presetStore.defaultId = null;
      if (state.presetStore.activeId === p.id) state.presetStore.activeId = null;
      persistPresetStore(); renderPresetList();
      setStatus(`Preset “${p.name}” deleted.`);
    });
    list.appendChild(row);
  }
}
function applyPreset(preset, opts) {
  if (!preset) return false;
  if (!opts || !opts.silent) pushHistory();
  Object.assign(state, Presets.normalizeLook(preset.look));
  state.presetStore.activeId = preset.id;
  persistPresetStore();
  loadCustomBgImage();
  syncAllControls();
  rebuildMotion();
  renderPresetList();
  if (!opts || !opts.silent) {
    setStatus(`Preset “${preset.name}” applied — ${Presets.describe(preset)}. Undo brings the old look back.`);
  }
  return true;
}
function applyDefaultPreset() {
  const p = Presets.find(state.presetStore, state.presetStore.defaultId);
  if (!p) return null;
  applyPreset(p, { silent: true });
  return p;
}
function saveCurrentPreset() {
  const nameInput = $('presetName');
  const fallback = `My preset ${state.presetStore.presets.length + 1}`;
  const name = (nameInput && nameInput.value.trim()) || fallback;
  const existing = state.presetStore.presets.find(
    (p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    existing.look = Presets.capture(state);
    state.presetStore.activeId = existing.id;
    persistPresetStore(); renderPresetList();
    setStatus(`Preset “${existing.name}” updated with the current look.`);
    return existing;
  }
  const preset = Presets.makePreset(name, state);
  state.presetStore.presets.push(preset);
  state.presetStore.activeId = preset.id;
  persistPresetStore(); renderPresetList();
  if (nameInput) nameInput.value = '';
  setStatus(`Preset “${preset.name}” saved — Apply it any time, star it to make it the default.`);
  return preset;
}


// ---------- v0.5 selected-block actions ----------
function syncCamControls() {
  const seg = state.selectedCamSeg;
  const scale = seg && seg.camScale != null ? seg.camScale : state.camScale;
  const corner = (seg && seg.camCorner) || state.camCorner;
  if ($('camSize')) { $('camSize').value = scale; paintRange($('camSize')); }
  if ($('camSizeVal')) $('camSizeVal').textContent = scale.toFixed(2).replace(/0$/, '') + '×';
  document.querySelectorAll('[data-cam-corner]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.camCorner === corner));
  if ($('selCamNote')) $('selCamNote').textContent = seg
    ? `Selected segment ${fmtTime(seg.start)}–${fmtTime(seg.end)}: bubble size/position below apply to this segment only.`
    : 'Select a camera segment to set its own bubble size and position; otherwise they apply to all.';
  syncCamPosControls();
}
function deleteZoomSeg(seg) {
  if (!seg) return;
  pushHistory();
  seg.clicks.forEach((c) => {
    if (c.manual) state.manualZooms = state.manualZooms.filter((m) => m.id !== c.id);
    else c.excluded = true;
  });
  if (state.selectedZoom === seg) { state.selectedZoom = null; state.selectedKind = null; }
  rebuildMotion(); syncSelZoomSlider(); updateTimelineActions();
  setStatus('Zoom deleted. Undo or Reset timeline brings it back.');
}
function duplicateZoomSeg(seg) {
  if (!seg) return;
  pushHistory();
  const len = seg.end - seg.start;
  let shift = len + 600;
  if (seg.end + shift > state.duration) shift = -(len + 600);
  if (seg.start + shift < 0) shift = Math.max(0, state.duration - seg.end - 100);
  const dupGroup = `user-${Date.now()}-${++zoomGroupSeq}`;
  const copies = seg.clicks.map((c) => ({
    id: ++manualZoomSeq, manual: true, zoomGroup: dupGroup,
    t: Math.round(M.clamp(c.t + shift, 0, state.duration)),
    x: c.x, y: c.y, focusX: c.focusX, focusY: c.focusY,
    zoomOverride: c.zoomOverride || seg.zoom, disabled: !!c.disabled,
    leadMs: c.leadMs, holdEndMs: c.holdEndMs ? c.holdEndMs + shift : undefined,
  }));
  state.manualZooms.push(...copies);
  state.zoomOn = true; $('zoomOn').checked = true;
  rebuildMotion();
  const again = state.segments.find((x) => x.clicks.includes(copies[0]));
  if (again) selectZoom(again, true);
  setStatus(`Zoom duplicated at ${fmtTime(copies[0].t)} — drag it anywhere on the timeline.`);
}
// v0.15: Split/Duplicate/Delete never dead-end on selection state. If the
// selected thing cannot do the action, act on the clip segment under the
// playhead (what the user is looking at).
function clipSegAtPlayhead() {
  return ClipSegs.segmentAt(state.clipSegments, state.trimStart, state.trimEnd,
    state.clipPlayIndex || 0, Math.round(state.time));
}
function splitSelected() {
  const t = Math.round(state.time);
  const splittable = ['clip', 'annotation', 'camera', 'speed', 'zoom', 'caption'].includes(state.selectedKind);
  if (!splittable || (state.selectedKind === 'clip' && !state.selectedClipSeg)) {
    const seg = clipSegAtPlayhead();
    if (seg) { state.selectedClipSeg = seg; state.selectedKind = 'clip'; }
  }
  if (state.selectedKind === 'clip' && state.selectedClipSeg) {
    if (trackLocked(state.selectedClipSeg, 'video', 'split')) return;
    // Playhead outside selected segment? Split the segment under playhead.
    let target = state.selectedClipSeg;
    if (t < target.sourceStart + 300 || t > target.sourceEnd - 300) {
      const under = clipSegAtPlayhead();
      if (under && t >= under.sourceStart + 300 && t <= under.sourceEnd - 300) target = under;
    }
    const res = ClipSegs.splitAt(state.clipSegments, target.id, t, 300);
    if (!res) { setStatus(`Playhead ${fmtTime(t)} is too close to a segment edge to split — click inside the clip where you want the cut, then Split.`); return; }
    pushHistory();
    state.clipSegments = res.segments;
    selectClipSegment(res.right, false);
    flashClip(res.right.id);
    renderClipBlocks(); updateTrimUI(); updateTimelineActions();
    setStatus(`✂ Clip split at ${fmtTime(t)} — ${state.clipSegments.length} segments now. Right half selected: Duplicate replays it, drag to reorder, Delete removes it.`);
    return;
  }
  if (state.selectedKind === 'caption' && state.selectedCaptionSeg) {
    const seg = state.selectedCaptionSeg;
    if (t < seg.start + 200 || t > seg.end - 200) { setStatus('Move the playhead inside the caption segment to split it.'); return; }
    pushHistory();
    const right = Object.assign({}, seg, { id: 'cap-' + Date.now().toString(36), start: t });
    seg.end = t;
    state.captionSegments.splice(state.captionSegments.indexOf(seg) + 1, 0, right);
    state.selectedCaptionSeg = right;
    renderCaptionSegList(); updateTimelineActions();
    setStatus(`Caption split at ${fmtTime(t)} — ${state.captionSegments.length} caption segments. Edit each half's text in the Captions panel.`);
    return;
  }
  if (state.selectedKind === 'annotation' && state.selectedAnnotation) {
    const parts = M.splitSegment(state.selectedAnnotation, t, 300);
    if (!parts) { setStatus('Move the playhead inside the annotation (not too close to an edge) to split it.'); return; }
    pushHistory();
    parts[0].id = state.selectedAnnotation.id;
    parts[1].id = 'ann-' + Date.now().toString(36) + '-' + (++annSeq);
    state.annotations = state.annotations.flatMap((x) => x === state.selectedAnnotation ? parts : [x]);
    selectAnnotation(parts[1], false);
    setStatus(`Annotation split at ${fmtTime(t)} — each half edits separately.`);
  } else
  if (state.selectedKind === 'camera' && state.selectedCamSeg) {
    const parts = M.splitSegment(state.selectedCamSeg, t, 300);
    if (!parts) { setStatus('Move the playhead inside the camera segment (not too close to an edge) to split it.'); return; }
    pushHistory();
    parts[0].id = state.selectedCamSeg.id; parts[1].id = ++camSegSeq;
    state.cameraSegments = state.cameraSegments.flatMap((x) => x === state.selectedCamSeg ? parts : [x]);
    state.selectedCamSeg = parts[1];
    renderCameraBlocks(); renderCamSegList(); syncCamControls(); updateTimelineActions();
    setStatus(`Camera segment split at ${fmtTime(t)} — each half can be toggled, resized and styled separately.`);
  } else if (state.selectedKind === 'speed' && state.selectedSpeedSeg) {
    const parts = M.splitSegment(state.selectedSpeedSeg, t, 300);
    if (!parts) { setStatus('Move the playhead inside the speed segment (not too close to an edge) to split it.'); return; }
    pushHistory();
    parts[0].id = state.selectedSpeedSeg.id; parts[1].id = ++speedSegSeq;
    state.speedSegments = state.speedSegments.flatMap((x) => x === state.selectedSpeedSeg ? parts : [x]);
    state.selectedSpeedSeg = parts[1];
    syncSpeedUI(); renderSpeedBlocks(); updateTrimUI(); updateTimelineActions();
    setStatus(`Speed segment split at ${fmtTime(t)} — the segment editor now edits the second half.`);
  } else if (state.selectedKind === 'zoom' && state.selectedZoom) {
    const seg = state.selectedZoom;
    const before = seg.clicks.filter((c) => c.t < t), after = seg.clicks.filter((c) => c.t >= t);
    if (!before.length || !after.length) {
      setStatus('This zoom has one click point — duplicate it instead, then drag the copy.');
      return;
    }
    pushHistory();
    pinZoomGroup({ clicks: before });
    // Force a cluster break: disable-bridge via lead/hold is not enough, so
    // move the later clicks into manual zooms with a gap the clusterer splits.
    after.forEach((c) => {
      if (!c.manual) {
        c.excluded = true;
        state.manualZooms.push({ id: ++manualZoomSeq, manual: true, zoomGroup: `user-${Date.now()}-${++zoomGroupSeq}`, t: c.t, x: c.x, y: c.y,
          focusX: c.focusX, focusY: c.focusY, zoomOverride: c.zoomOverride || seg.zoom,
          disabled: !!c.disabled, leadMs: c.leadMs, holdEndMs: c.holdEndMs });
      }
    });
    rebuildMotion(); updateTimelineActions();
    setStatus(`Zoom split at ${fmtTime(t)}.`);
  }
}
function duplicateSelected() {
  const duplicable = ['clip', 'voiceover', 'caption', 'annotation', 'zoom', 'speed', 'camera'].includes(state.selectedKind);
  if (!duplicable || (state.selectedKind === 'clip' && !state.selectedClipSeg)) {
    const seg = clipSegAtPlayhead();
    if (seg) { state.selectedClipSeg = seg; state.selectedKind = 'clip'; }
  }
  if (state.selectedKind === 'clip' && state.selectedClipSeg) {
    if (trackLocked(state.selectedClipSeg, 'video', 'duplicate')) return;
    const res = ClipSegs.duplicate(state.clipSegments, state.selectedClipSeg.id);
    if (!res) return;
    pushHistory();
    state.clipSegments = res.segments;
    selectClipSegment(res.copy, false);
    flashClip(res.copy.id);
    renderClipBlocks(); updateTrimUI(); updateTimelineActions();
    setStatus(`⧉ Clip segment duplicated — ${state.clipSegments.length} segments, that section plays twice in a row (export ${fmtTime(clipOutputDurationMs())}). Drag the copy to reorder it.`);
  }
  else if (state.selectedKind === 'voiceover' && state.selectedVoiceover) duplicateVoiceoverSegment(state.selectedVoiceover);
  else if (state.selectedKind === 'caption' && state.selectedCaptionSeg) {
    pushHistory();
    const seg = state.selectedCaptionSeg;
    const copy = Object.assign({}, seg, { id: 'cap-' + Date.now().toString(36) });
    state.captionSegments.splice(state.captionSegments.indexOf(seg) + 1, 0, copy);
    state.selectedCaptionSeg = copy;
    renderCaptionSegList(); updateTimelineActions();
    setStatus('Caption segment duplicated — edit its text or timing in the Captions panel.');
  }
  else if (state.selectedKind === 'annotation') duplicateAnnotation(state.selectedAnnotation);
  else if (state.selectedKind === 'zoom') duplicateZoomSeg(state.selectedZoom);
  else if (state.selectedKind === 'speed' && state.selectedSpeedSeg) {
    pushHistory();
    const seg = state.selectedSpeedSeg, len = seg.end - seg.start;
    let start = seg.end + 400;
    if (start + len > state.duration) start = Math.max(0, seg.start - len - 400);
    const copy = { id: ++speedSegSeq, start: Math.round(start), end: Math.round(start + len), speed: seg.speed };
    state.speedSegments.push(copy); state.selectedSpeedSeg = copy;
    syncSpeedUI(); renderSpeedBlocks(); updateTrimUI(); updateTimelineActions();
    setStatus(`Speed segment duplicated at ${fmtTime(copy.start)}.`);
  } else if (state.selectedKind === 'camera' && state.selectedCamSeg) {
    pushHistory();
    const seg = state.selectedCamSeg, len = seg.end - seg.start;
    let start = seg.end + 400;
    if (start + len > state.duration) start = Math.max(0, seg.start - len - 400);
    const copy = Object.assign({}, seg, { id: ++camSegSeq, start: Math.round(start), end: Math.round(start + len) });
    state.cameraSegments.push(copy); state.selectedCamSeg = copy;
    renderCameraBlocks(); renderCamSegList(); syncCamControls(); updateTimelineActions();
    setStatus(`Camera segment duplicated at ${fmtTime(copy.start)}.`);
  }
}
function deleteSelected() {
  // No selection, or a stale clip selection (object no longer in the
  // playlist after split/undo/restore): act on the segment under the
  // playhead instead of silently doing nothing (v0.15.1).
  const staleClip = state.selectedKind === 'clip' &&
    (!state.selectedClipSeg || !state.clipSegments.includes(state.selectedClipSeg));
  if ((!state.selectedKind || staleClip) && state.clipSegments.length > 1) {
    const seg = clipSegAtPlayhead();
    if (seg) { state.selectedClipSeg = seg; state.selectedKind = 'clip'; }
  }
  if (state.selectedKind === 'clip' && state.selectedClipSeg) {
    if (trackLocked(state.selectedClipSeg, 'video', 'delete')) return;
    const delIdx = state.clipSegments.indexOf(state.selectedClipSeg);
    const delSeg = state.selectedClipSeg;
    const out = ClipSegs.remove(state.clipSegments, delSeg.id);
    if (!out) { setStatus('That is the only clip segment — split it first if you want to delete part of the clip.'); return; }
    pushHistory();
    state.clipSegments = out;
    // Select the neighbour and move the playhead OUT of the deleted
    // footage — leaving time/preview inside it made delete look broken.
    const neighbor = out[Math.min(Math.max(delIdx, 0), out.length - 1)];
    const list = clipPlaylist();
    const nEntry = list.findIndex((e) => e.seg === neighbor);
    const inRemaining = list.some((e) => state.time >= e.start && state.time < e.end);
    state.selectedClipSeg = neighbor; state.selectedKind = 'clip';
    if (!inRemaining && nEntry >= 0) seek(list[nEntry].start, nEntry);
    else state.clipPlayIndex = ClipSegs.entryIndexAt(state.clipSegments, state.trimStart, state.trimEnd, state.time);
    flashClip(neighbor.id);
    renderClipBlocks(); updateTrimUI(); updateTimelineActions();
    setStatus(`🗑 Clip segment ${delIdx + 1} (${fmtTime(delSeg.sourceStart)}–${fmtTime(delSeg.sourceEnd)}) deleted — ${out.length} segment${out.length === 1 ? '' : 's'} left, export ${fmtTime(clipOutputDurationMs())}. Undo (Ctrl+Z) brings it back.`);
  }
  else if (state.selectedKind === 'caption' && state.selectedCaptionSeg) {
    pushHistory();
    state.captionSegments = state.captionSegments.filter((x) => x !== state.selectedCaptionSeg);
    state.selectedCaptionSeg = null; state.selectedKind = null;
    renderCaptionSegList(); updateTimelineActions();
    setStatus('Caption segment deleted. Undo brings it back.');
  }
  else if (state.selectedKind === 'music') deleteMusic();
  else if (state.selectedKind === 'voiceover') deleteVoiceover();
  else if (state.selectedKind === 'annotation') deleteAnnotation(state.selectedAnnotation);
  else if (state.selectedKind === 'zoom') deleteZoomSeg(state.selectedZoom);
  else if (state.selectedKind === 'speed' && state.selectedSpeedSeg) {
    pushHistory();
    state.speedSegments = state.speedSegments.filter((x) => x !== state.selectedSpeedSeg);
    state.selectedSpeedSeg = null; state.selectedKind = null;
    syncSpeedUI(); renderSpeedBlocks(); updateTrimUI(); updateTimelineActions();
    setStatus('Speed segment deleted.');
  } else if (state.selectedKind === 'camera' && state.selectedCamSeg) {
    pushHistory();
    state.cameraSegments = state.cameraSegments.filter((x) => x !== state.selectedCamSeg);
    state.selectedCamSeg = null; state.selectedKind = null;
    renderCameraBlocks(); renderCamSegList(); syncCamControls(); updateTimelineActions();
    setStatus('Camera segment deleted.');
  }
}

// ---------- rendering ----------
function roundRectPath(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

let lastCaptionRect = null, lastCamBubble = null, posDrag = null;
function render(t) {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (!state.removeBg && state.bgKind !== 'none') {
    ctx.save();
    const blurPx = state.bgBlur * (W / 1280);
    if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
    const bleed = blurPx * 2 + 2;
    const fillAll = () => ctx.fillRect(-bleed, -bleed, W + bleed * 2, H + bleed * 2);
    const blob = (x, y, r, col) => {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if (state.bgKind === 'solid') {
      ctx.fillStyle = SOLID_BGS[state.bgSolid] || SOLID_BGS[0];
      fillAll();
      blob(W * 0.2, H * 0.1, Math.min(W, H) * 0.7, 'rgba(255,255,255,.14)');
      blob(W * 0.9, H * 0.95, Math.min(W, H) * 0.7, 'rgba(0,0,0,.22)');
    } else if (state.bgKind === 'custom' && customBgImage && customBgImage.complete && customBgImage.naturalWidth) {
      const iw = customBgImage.naturalWidth, ih = customBgImage.naturalHeight;
      const sc = Math.max((W + bleed * 2) / iw, (H + bleed * 2) / ih);
      ctx.drawImage(customBgImage, (W - iw * sc) / 2, (H - ih * sc) / 2, iw * sc, ih * sc);
    } else if (state.bgKind === 'custom') {
      ctx.fillStyle = state.bgCustomColor || '#5b3df0';
      fillAll();
      blob(W * 0.2, H * 0.1, Math.min(W, H) * 0.7, 'rgba(255,255,255,.18)');
      blob(W * 0.9, H * 0.95, Math.min(W, H) * 0.7, 'rgba(0,0,0,.25)');
    } else {
      // wallpaper / gradient / animated share the gradient renderer;
      // animated drifts its angle + orbiting light blobs with time t, so
      // preview and export both move.
      const cols = state.bgKind === 'animated' ? (ANIM_BGS[state.bgAnim] || ANIM_BGS[0])
        : state.bgKind === 'gradient' ? (GRADIENT_BGS[state.bgGradient] || GRADIENT_BGS[0])
        : (BGS[state.bg] || BGS[0]);
      const animated = state.bgKind === 'animated';
      const ang = animated ? 0.7 + Math.sin(t / 2600) * 0.55 : 0.7;
      const gx = Math.cos(ang) * W, gy = Math.sin(ang) * H;
      const g = ctx.createLinearGradient(W / 2 - gx / 2, H / 2 - gy / 2, W / 2 + gx / 2, H / 2 + gy / 2);
      g.addColorStop(0, cols[0]);
      g.addColorStop(0.55, cols[1]);
      g.addColorStop(1, cols[2] || cols[1]);
      ctx.fillStyle = g;
      fillAll();
      const drift = animated ? Math.sin(t / 1900) * 0.14 : 0;
      const drift2 = animated ? Math.cos(t / 2300) * 0.12 : 0;
      blob(W * (0.18 + drift), H * (0.12 + drift2), Math.min(W, H) * 0.55, 'rgba(255,255,255,.35)');
      blob(W * (0.88 - drift2), H * (0.92 - drift), Math.min(W, H) * 0.6, 'rgba(0,0,0,.28)');
      if (animated) blob(W * (0.55 + drift2), H * (0.35 + drift), Math.min(W, H) * 0.45, 'rgba(255,255,255,.20)');
    }
    ctx.restore();
  }

  // Padded video rect, source aspect preserved. Padding slider % maps to
  // half that share of the short edge per side (18% about the reference frame).
  const pad = Math.round(Math.min(W, H) * (state.padding / 100) * 0.5);
  const availW = W - pad * 2, availH = H - pad * 2;
  const srcAspect = state.srcW / state.srcH;
  let vw = availW, vh = vw / srcAspect;
  if (vh > availH) { vh = availH; vw = vh * srcAspect; }
  const vx = (W - vw) / 2, vy = (H - vh) / 2;
  const radius = Math.min(state.radius * (W / 1280), vh / 2, vw / 2);

  const zoom = M.zoomAt(state.segments, t);
  const crop = M.cropRect(zoom, srcAspect, vw / vh);

  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${(state.shadow / 100) * 0.9})`;
  ctx.shadowBlur = state.shadow * 1.25 * (W / 1280); ctx.shadowOffsetY = state.shadow * 0.45 * (W / 1280);
  ctx.fillStyle = '#111';
  roundRectPath(ctx, vx, vy, vw, vh, radius); ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, vx, vy, vw, vh, radius); ctx.clip();
  if (state.mode === 'demo') {
    Demo.draw(demoCtx, demoCanvas.width, demoCanvas.height, t);
    ctx.drawImage(demoCanvas,
      crop.x * demoCanvas.width, crop.y * demoCanvas.height,
      crop.w * demoCanvas.width, crop.h * demoCanvas.height,
      vx, vy, vw, vh);
  } else if (srcVideo.readyState >= 2) {
    ctx.drawImage(srcVideo,
      crop.x * state.srcW, crop.y * state.srcH, crop.w * state.srcW, crop.h * state.srcH,
      vx, vy, vw, vh);
  } else {
    ctx.fillStyle = '#17171d'; ctx.fillRect(vx, vy, vw, vh);
  }
  ctx.restore();

  // Click ripples (cursor overlay toggle)
  for (const c of state.rippleOn ? state.clicks : []) {
    const dt = t - c.t;
    if (dt < 0 || dt > 480) continue;
    const p = normToStage(c, crop, vx, vy, vw, vh);
    if (!p) continue;
    const k = dt / 480;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8 + k * 30, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(10,10,11,${0.45 * (1 - k)})`;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Fake smoothed cursor: motion-blur trail scaled by velocity, counter-scaled
  // during zoom, press-down animation on click. Hotspot = arrow tip.
  if (state.cursorShow && state.cursorMode === 'native') {
    const samples = state.cursorSmooth ? state.samplesSmooth : state.samplesRaw;
    const cs = M.cursorStateAt(samples, t);
    const cursorAlpha = M.cursorAlphaAt(samples, t, state, state.clicks);
    if (cs && cursorAlpha > 0.01) {
      const base = Math.max(12, H * 0.038);
      const size = M.cursorSize(base, zoom.scale) * state.cursorScale;
      // Trail ghosts along recent path, only when actually moving fast.
      if (state.trailOn && cs.speed > 0.55) {
        const ghosts = Math.min(4, Math.floor(cs.speed * 2));
        for (let gi = ghosts; gi >= 1; gi--) {
          const gp = M.cursorAt(samples, t - gi * 11);
          if (!gp) continue;
          const g = normToStage(gp, crop, vx, vy, vw, vh);
          if (g) drawCursor(g.x, g.y, size, (0.10 + 0.05 * (ghosts - gi)) * cursorAlpha, state.cursorStyle);
        }
      }
      const p = normToStage(cs, crop, vx, vy, vw, vh);
      if (p) {
        let press = 1;
        for (const c of state.clicks) {
          const dt = t - c.t;
          if (dt >= 0 && dt <= 420) press = Math.min(press, M.pressScale(dt));
        }
        if (state.highlightOn) {
          ctx.beginPath();
          ctx.arc(p.x + size * 0.18, p.y + size * 0.42, size * 0.95, 0, Math.PI * 2);
          ctx.globalAlpha = cursorAlpha; ctx.strokeStyle = 'rgba(37,99,235,.9)'; ctx.lineWidth = Math.max(2, size * 0.09); ctx.stroke(); ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(p.x + size * 0.18, p.y + size * 0.42, size * 0.95, 0, Math.PI * 2);
          ctx.globalAlpha = cursorAlpha; ctx.fillStyle = 'rgba(37,99,235,.14)'; ctx.fill(); ctx.globalAlpha = 1;
        }
        drawCursor(p.x, p.y, size * press, cursorAlpha, state.cursorStyle);
      }
    }
  }
  // Highlight ring also works over the real baked-in cursor (single mode).
  if (state.highlightOn && state.cursorMode !== 'native') {
    const hpSamples = state.samplesSmooth.length ? state.samplesSmooth : state.samplesRaw;
    const hp = M.cursorAt(hpSamples, t);
    const p = hp && normToStage(hp, crop, vx, vy, vw, vh);
    const highlightAlpha = M.cursorAlphaAt(hpSamples, t, state, state.clicks);
    if (p && highlightAlpha > 0.01) {
      ctx.save(); ctx.globalAlpha = highlightAlpha;
      const rr = Math.max(18, H * 0.038);
      ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(37,99,235,.9)'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = 'rgba(37,99,235,.14)'; ctx.fill();
      ctx.restore();
    }
  }

  // Face bubble
  const camSegNow = M.cameraSegmentAt(state.cameraSegments, t);
  if (state.faceOn && (state.mode === 'demo' || state.hasCam) && camSegNow) {
    const segScale = camSegNow.camScale != null ? camSegNow.camScale : state.camScale;
    const segCorner = camSegNow.camCorner || state.camCorner;
    const segPos = M.normalizePosition(camSegNow.camPosition) || M.normalizePosition(state.camPosition);
    const r = Math.min(W, H) * 0.085 * segScale;
    const mx = pad * 0.55 + r, my = pad * 0.55 + r;
    const cx = segPos ? M.clamp(segPos.x * W, r + 4, W - r - 4) : (segCorner.includes('l') ? mx : W - mx);
    const cy = segPos ? M.clamp(segPos.y * H, r + 4, H - r - 4) : (segCorner.startsWith('t') ? my : H - my);
    lastCamBubble = { cx: cx / W, cy: cy / H, r: r / Math.min(W, H), segId: camSegNow.id };
    ctx.save();
    ctx.shadowColor = 'rgba(20,16,40,.3)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#22222b'; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    if (state.mode === 'recorded' && state.hasCam && camVideo.readyState >= 2) {
      const cw = camVideo.videoWidth, ch = camVideo.videoHeight;
      const s = Math.max((r * 2) / cw, (r * 2) / ch);
      ctx.drawImage(camVideo, cx - (cw * s) / 2, cy - (ch * s) / 2, cw * s, ch * s);
    } else {
      const fg = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      fg.addColorStop(0, '#3b3b48'); fg.addColorStop(1, '#17171d');
      ctx.fillStyle = fg; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath(); ctx.arc(cx, cy - r * 0.28, r * 0.34, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy + r * 0.95, r * 0.62, Math.PI, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke();
    // Preview-only resize handle (never in export/GIF).
    if (!state.exporting) {
      const hx = cx + r * 0.72, hy = cy + r * 0.72;
      ctx.beginPath(); ctx.arc(hx, hy, Math.max(7, H * 0.012), 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.strokeStyle = 'rgba(10,10,13,.8)'; ctx.lineWidth = 1.6; ctx.stroke();
      lastCamBubble.handleX = hx / W; lastCamBubble.handleY = hy / H;
    }
  } else lastCamBubble = null;

  drawAnnotations(t, W, H, { crop, vx, vy, vw, vh });

  // Caption pill: timed TinyASR segment at playhead wins; manual line is
  // the fallback when no segment covers this moment.
  const segNow = state.captionSegments.length ? Caps.captionAt(state.captionSegments, t - (state.captionOffsetMs || 0)) : null;
  // Once a transcript exists, only the timed segment shows — the manual
  // line must not mask gaps (it made voiceover captions look missing).
  const caption = segNow ? segNow.text
    : state.captionSegments.length || state.manualCaptionSuppressed ? '' : $('captionText').value.trim();
  if (state.captionsOn && caption) {
    const style = Caps.normalizeCaptionStyle(state.captionStyle);
    const fs = Math.max(11, H * 0.034) * (state.captionSize || 1);
    ctx.font = `${style.bold ? 700 : 500} ${fs}px ${Caps.captionFontFamily(style.font)}`;
    const maxTextW = Math.max(fs * 3, W * style.maxWidth - fs * 1.5);
    // Words-per-line first, then wrap any line still wider than maxWidth.
    const lines = [];
    for (const group of Caps.captionLines(caption, style.wordsPerLine)) {
      let line = '';
      for (const word of group.split(' ')) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > maxTextW) { lines.push(line); line = word; }
        else line = next;
      }
      if (line) lines.push(line);
    }
    const lineH = fs * 1.28;
    const tw = Math.max(...lines.map((line) => ctx.measureText(line).width), 0);
    const pw = Math.min(W - 24, tw + fs * 1.5);
    const ph = lines.length * lineH + fs * 0.62;
    const capPos = M.normalizePosition(state.captionPosition);
    const px = capPos ? M.clamp(capPos.x * W - pw / 2, 6, Math.max(6, W - pw - 6)) : (W - pw) / 2;
    const py = capPos ? M.clamp(capPos.y * H - ph / 2, 6, Math.max(6, H - ph - 6))
      : state.captionPos === 'top' ? Math.min(W, H) * 0.045
      : state.captionPos === 'center' ? (H - ph) / 2
      : H - ph - Math.min(W, H) * 0.045;
    lastCaptionRect = { x: px / W, y: py / H, w: pw / W, h: ph / H, cx: (px + pw / 2) / W, cy: (py + ph / 2) / H };
    if (style.bgOpacity > 0) {
      ctx.fillStyle = Caps.hexToRgba(style.bgColor, style.bgOpacity);
      roundRectPath(ctx, px, py, pw, ph, Math.min(ph * 0.32, fs * 0.75)); ctx.fill();
    }
    ctx.fillStyle = style.color;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((line, i) => {
      ctx.fillText(line, px + pw / 2, py + fs * 0.31 + lineH * (i + 0.5) + 1, pw - fs * 0.7);
    });
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    if (posDrag && posDrag.kind === 'caption' && !state.exporting) {
      ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.8;
      ctx.setLineDash([7, 5]); ctx.strokeRect(px, py, pw, ph); ctx.restore();
    }
  } else lastCaptionRect = null;
  // Snap guides while dragging caption/webcam (preview only).
  if (posDrag && posDrag.guides && !state.exporting) {
    ctx.save(); ctx.strokeStyle = 'rgba(167,139,250,.9)'; ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 5]);
    if (posDrag.guides.x != null) { ctx.beginPath(); ctx.moveTo(posDrag.guides.x * W, 0); ctx.lineTo(posDrag.guides.x * W, H); ctx.stroke(); }
    if (posDrag.guides.y != null) { ctx.beginPath(); ctx.moveTo(0, posDrag.guides.y * H); ctx.lineTo(W, posDrag.guides.y * H); ctx.stroke(); }
    ctx.restore();
  }
}

function normToStage(pos, crop, vx, vy, vw, vh) {
  const { x, y } = M.stagePoint(pos, crop, vx, vy, vw, vh);
  if (x < vx - 30 || x > vx + vw + 30 || y < vy - 30 || y > vy + vh + 30) return null;
  return { x, y };
}

function drawCursor(x, y, size, alpha, style) {
  ctx.save();
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  ctx.translate(x, y);
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  if (style === 'ring' || style === 'dot') {
    const r = size * (style === 'ring' ? 0.46 : 0.24);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    if (style === 'dot') { ctx.fillStyle = '#fff'; ctx.fill(); }
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = style === 'ring' ? 'rgba(255,255,255,.96)' : 'rgba(10,10,11,.9)';
    ctx.lineWidth = Math.max(2, size * (style === 'ring' ? 0.11 : 0.07)); ctx.stroke();
    if (style === 'ring') {
      ctx.beginPath(); ctx.arc(0, 0, Math.max(2, size * 0.07), 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
    }
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, size);
  ctx.lineTo(size * 0.28, size * 0.74);
  ctx.lineTo(size * 0.46, size * 1.08);
  ctx.lineTo(size * 0.62, size * 1.0);
  ctx.lineTo(size * 0.44, size * 0.68);
  ctx.lineTo(size * 0.74, size * 0.68);
  ctx.closePath();
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(10,10,11,.85)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.restore();
}

// ---------- v0.12 synthesized click sounds ----------
let clickAudioCtx = null;
function ensureClickAudio() {
  if (!clickAudioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    clickAudioCtx = new AC();
  }
  if (clickAudioCtx.state === 'suspended') clickAudioCtx.resume().catch(() => {});
  return clickAudioCtx;
}
function scheduleClickSound(actx, destination, when, style, volume) {
  if (!actx || !destination) return false;
  const recipe = M.clickSoundRecipe(style, volume);
  if (recipe.gain <= 0) return false;
  const osc = actx.createOscillator();
  const gain = actx.createGain();
  const dur = recipe.durationMs / 1000;
  osc.type = recipe.type;
  osc.frequency.setValueAtTime(recipe.fromHz, when);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, recipe.toHz), when + dur);
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(recipe.gain, when + Math.min(0.008, dur / 3));
  gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(gain); gain.connect(destination);
  osc.start(when); osc.stop(when + dur + 0.02);
  return true;
}
function playClickSoundNow() {
  if (!state.clickSoundOn || state.muted || state.volume <= 0) return;
  const actx = ensureClickAudio();
  if (actx) scheduleClickSound(actx, actx.destination, actx.currentTime + 0.01,
    state.clickSoundStyle, state.clickSoundVolume * state.volume);
}
let lastClickPreviewT = null;
function updateClickSoundsPreview(prevT) {
  if (!state.playing || state.exporting || !state.clickSoundOn) return;
  const crossed = M.clicksCrossed(state.clicks, prevT, state.time);
  if (crossed.length) playClickSoundNow();
}

// ---------- v0.11 music + ducking + voiceover ----------
function clearAudioTrackMedia() {
  [musicEl, voiceEl, ...voiceEls.values()].forEach(releaseElementSource);
  voiceEls.clear();
  if (typeof state !== 'undefined') {
    state.mediaBlobs.music = null; state.mediaBlobs.voiceover = null;
    state.mediaPaths.music = null; state.mediaPaths.voiceover = null;
    state.voiceMedia = {};
  }
}
function setTrackElementSource(el, role, track) {
  const vm = role === 'voiceover' && track ? voiceMediaFor(track) : null;
  const blob = (vm ? vm.blob : state.mediaBlobs[role]) || (track && audioBlobCache.get(track.id));
  const path = vm ? vm.path : state.mediaPaths[role];
  if (vm && blob && !vm.blob) vm.blob = blob;
  if (blob) {
    if (role !== 'voiceover' && !state.mediaBlobs[role]) state.mediaBlobs[role] = blob;
    setElementSource(el, blob);
  } else if (path) {
    setElementSource(el, fileUrl(path));
  } else {
    releaseElementSource(el);
  }
}
// After snapshot restore / project load: point elements at the right media.
function syncAudioTrackMedia() {
  if (state.music) setTrackElementSource(musicEl, 'music', state.music);
  else { releaseElementSource(musicEl); state.mediaBlobs.music = null; state.mediaPaths.music = null; }
  const liveIds = new Set(state.voiceovers.map((v) => v.id));
  for (const [id, el] of [...voiceEls.entries()]) {
    if (!liveIds.has(id)) { releaseElementSource(el); voiceEls.delete(id); }
  }
  state.voiceovers.forEach((v) => setTrackElementSource(voiceElFor(v), 'voiceover', v));
  if (!state.voiceovers.length) releaseElementSource(voiceEl);
  syncVoiceAlias();
}

// ---------- Voice Cleanup (DeepFilterNet, offline, full strength) ----------
// Cleaned WAV blobs replace clip/voiceover element sources, so preview
// and export (captureStream of the same elements) hear identical audio.
// Music is never touched. Originals stay in mediaBlobs/voiceMedia.
const voiceCleanupCache = new Map(); // key -> cleaned Blob
let voiceCleanupBusy = false, voiceCleanupQueued = false;
function voiceCleanupStatus(msg) {
  if ($('voiceCleanupStatus')) $('voiceCleanupStatus').textContent = msg;
}
async function blobToWav48k(blob) {
  const buf = await blob.arrayBuffer();
  const actx = new (window.AudioContext || window.webkitAudioContext)();
  let decoded;
  try { decoded = await actx.decodeAudioData(buf.slice(0)); }
  finally { actx.close().catch(() => {}); }
  const len = Math.max(1, Math.round(decoded.duration * 48000));
  const off = new OfflineAudioContext(1, len, 48000);
  const src = off.createBufferSource(); src.buffer = decoded;
  src.connect(off.destination); src.start();
  const rendered = await off.startRendering();
  const ch = rendered.getChannelData(0);
  const out = new ArrayBuffer(44 + ch.length * 2);
  const v = new DataView(out);
  const wstr = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); v.setUint32(4, 36 + ch.length * 2, true); wstr(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 48000, true); v.setUint32(28, 96000, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); wstr(36, 'data');
  v.setUint32(40, ch.length * 2, true);
  for (let i = 0; i < ch.length; i++) {
    const s = Math.max(-1, Math.min(1, ch[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(out);
}
async function cleanedBlobFor(key, blob, strength) {
  const ck = key + '@' + strength;
  if (voiceCleanupCache.has(ck)) return voiceCleanupCache.get(ck);
  const wav = await blobToWav48k(blob);
  const res = await window.glideAPI.voiceCleanup(wav, strength);
  if (!res || !res.ok) throw new Error((res && res.error) || 'Voice Cleanup failed');
  const cleaned = new Blob([res.wav], { type: 'audio/wav' });
  if (voiceCleanupCache.size > 24) voiceCleanupCache.clear();
  voiceCleanupCache.set(ck, cleaned);
  return cleaned;
}
async function sourceBlob(blob, path) {
  if (blob) return blob;
  if (path) { const r = await fetch(fileUrl(path)); if (r.ok) return r.blob(); }
  return null;
}
function restoreOriginalAudio() {
  state.voiceCleanupClipApplied = false;
  if (state.hasAudio && state.audioBlob) setElementSource(audioEl, state.audioBlob);
  else if (state.hasAudio && state.mediaPaths.audio) setElementSource(audioEl, fileUrl(state.mediaPaths.audio));
  else releaseElementSource(audioEl);
  syncAudioTrackMedia();
  applyVolume();
}
async function applyVoiceCleanup() {
  if (!state.voiceCleanup.enabled) { restoreOriginalAudio(); return true; }
  if (!window.glideAPI || !window.glideAPI.voiceCleanup) {
    voiceCleanupStatus(GLIDE_PLATFORM === 'linux'
      ? 'Voice Cleanup is Windows-only for now — the Linux DeepFilterNet binary is not wired up yet.'
      : 'Voice Cleanup needs the Glide desktop app on Windows.');
    return false;
  }
  if (voiceCleanupBusy) { voiceCleanupQueued = true; return false; }
  voiceCleanupBusy = true;
  const strength = state.voiceCleanup.strength;
  try {
    voiceCleanupStatus('Cleaning voice offline with DeepFilterNet… first use downloads the ~27 MB pack once.');
    let cleanedCount = 0;
    const clipBlob = await sourceBlob(state.audioBlob || state.mediaBlobs.audio || state.mediaBlobs.clip,
      state.mediaPaths.audio || state.mediaPaths.clip);
    if (clipBlob && state.mode === 'recorded') {
      try {
        const cleaned = await cleanedBlobFor('clip:' + clipBlob.size, clipBlob, strength);
        setElementSource(audioEl, cleaned);
        state.voiceCleanupClipApplied = true; cleanedCount++;
      } catch (e) { if (!state.voiceovers.length) throw e; }
    }
    for (const seg of state.voiceovers) {
      const m = voiceMediaFor(seg);
      const blob = await sourceBlob(m.blob || audioBlobCache.get(seg.id), m.path);
      if (!blob) continue;
      const cleaned = await cleanedBlobFor('voice:' + seg.id + ':' + blob.size, blob, strength);
      setElementSource(voiceElFor(seg), cleaned); cleanedCount++;
    }
    applyVolume(); seekAudioTracks();
    voiceCleanupStatus(cleanedCount
      ? `Voice Cleanup on (${strength}%) — background noise removed in preview and export. Music untouched.`
      : 'Voice Cleanup on — record or import audio and it will be cleaned automatically.');
    return true;
  } catch (e) {
    voiceCleanupStatus(e.message + ' Original audio kept.');
    setStatus(e.message);
    return false;
  } finally {
    voiceCleanupBusy = false;
    if (voiceCleanupQueued) { voiceCleanupQueued = false; applyVoiceCleanup(); }
  }
}

function currentSpeechRegions() {
  const fromCaps = Aud.speechRegions(state.captionOffsetMs ? state.captionSegments.map((x) => ({ ...x, start: x.start + state.captionOffsetMs, end: x.end + state.captionOffsetMs })) : state.captionSegments, state.voiceovers);
  if (fromCaps.length) return fromCaps;
  return Aud.regionsFromPeaks(state.voicePeaks, state.duration, state.ducking.thresholdDb);
}
// Clip mute must NOT silence music/voiceover (v0.14): masterGain is the
// music/voiceover level; clip gain applies state.muted separately.
function masterGain() { return state.volume; }
function clipGain() { return state.muted ? 0 : state.volume; }
// Preview gain automation: same Aud.musicGainAt the export graph uses.
function updateAudioTrackPlayback() {
  const t = state.time;
  const regions = currentSpeechRegions();
  const mPos = Aud.musicTimeAt(state.music, t);
  if (state.playing && mPos !== null && !state.voiceRecording) {
    musicEl.playbackRate = currentSpeedAt(t); musicEl.preservesPitch = true;
    if (Math.abs(musicEl.currentTime * 1000 - mPos) > 350) musicEl.currentTime = mPos / 1000;
    if (musicEl.paused) musicEl.play().catch(() => {});
  } else if (!musicEl.paused) musicEl.pause();
  musicEl.volume = Math.min(1, masterGain() * (state.music && Tracks.isMuted(state.tracks, state.music, 'music') ? 0 : Aud.musicGainAt(state.music, t, regions, state.ducking)));
  state.voiceovers.forEach((v) => {
    const el = voiceElFor(v);
    const vPos = Aud.voiceTimeAt(v, t);
    if (state.playing && vPos !== null && !state.voiceRecording && !voiceMediaFor(v).missing) {
      el.playbackRate = currentSpeedAt(t); el.preservesPitch = true;
      if (Math.abs(el.currentTime * 1000 - vPos) > 350) el.currentTime = vPos / 1000;
      if (el.paused) el.play().catch(() => {});
    } else if (!el.paused) el.pause();
    el.volume = Math.min(1, masterGain() * (Tracks.isMuted(state.tracks, v, 'voiceover') ? 0 : Aud.voiceGainAt(v, t)));
  });
}
function seekAudioTracks() {
  const mPos = Aud.musicTimeAt(state.music, state.time);
  if (mPos !== null) { try { musicEl.currentTime = mPos / 1000; } catch (_) {} }
  state.voiceovers.forEach((v) => {
    const vPos = Aud.voiceTimeAt(v, state.time);
    if (vPos !== null) { try { voiceElFor(v).currentTime = vPos / 1000; } catch (_) {} }
  });
  updateAudioTrackPlayback();
}
async function decodeAudioTrack(blob) {
  const buf = await blob.arrayBuffer();
  const actx = new (window.AudioContext || window.webkitAudioContext)();
  try {
    const decoded = await actx.decodeAudioData(buf.slice(0));
    const peaks = M.waveformPeaks(decoded.getChannelData(0), 220);
    return { durationMs: Math.round(decoded.duration * 1000), peaks };
  } finally { actx.close().catch(() => {}); }
}
async function importMusicFile(file) {
  if (!Aud.isAudioFile(file)) {
    setStatus(`“${file ? file.name : 'That file'}” is not audio — add an MP3, WAV, M4A or OGG music file.`);
    return false;
  }
  if (state.exporting) { setStatus('Wait for the export to finish before adding music.'); return false; }
  setStatus(`Adding music ${file.name}…`);
  let meta;
  try { meta = await decodeAudioTrack(file); }
  catch (e) {
    setStatus(`Could not add music ${file.name}: this audio codec could not be decoded (${e.message}). Try MP3 or WAV.`);
    return false;
  }
  pushHistory();
  const track = Aud.normalizeMusic({
    id: 'music-' + Date.now().toString(36), name: file.name,
    durationMs: meta.durationMs, start: Math.round(state.trimStart),
    volume: 0.35, fadeInMs: 800, fadeOutMs: 1200,
    loop: meta.durationMs < (state.trimEnd - state.trimStart), peaks: meta.peaks,
  }, state.duration);
  state.music = track;
  state.mediaBlobs.music = file; state.mediaPaths.music = null;
  state.mediaExts.music = Aud.extOf(file.name) || 'mp3'; state.missingMedia.music = false;
  cacheAudioBlob(track.id, file);
  setTrackElementSource(musicEl, 'music', track);
  state.selectedKind = 'music';
  renderAudioBlocks(); syncAudioPanel(); updateTimelineActions(); seekAudioTracks();
  setStatus(`Music added: ${file.name} · ${fmtTime(meta.durationMs)}${track.loop ? ' · looping under the clip' : ''} · ducking ${state.ducking.enabled ? 'on' : 'off'}. Drag the green block to move/trim it.`);
  return true;
}
async function setVoiceoverFromBlob(blob, startMs, name) {
  let meta;
  try { meta = await decodeAudioTrack(blob); }
  catch (e) {
    setStatus(`Voiceover could not be decoded (${e.message}) — please record it again.`);
    return false;
  }
  // v0.14: each recording ADDS a segment; old segments are kept. The new
  // segment is trimmed at the next segment so overlaps never happen.
  const win = Aud.voiceoverRecordWindow(state.voiceovers, Math.round(startMs), state.duration);
  if (win.blocking) {
    setStatus(`That spot already has a voiceover segment (${fmtTime(win.blocking.start)}–${fmtTime(win.blocking.end)}). Move the playhead to a free gap, or delete that segment first — nothing was overwritten.`);
    return false;
  }
  const n = state.voiceovers.length + 1;
  let track = Aud.normalizeVoiceover({
    id: 'voice-' + Date.now().toString(36) + '-' + n, name: name || `Voiceover ${n}`,
    durationMs: meta.durationMs, start: Math.round(startMs), volume: 1, peaks: meta.peaks,
  }, state.duration);
  if (track.end > win.stopAt) track = Object.assign({}, track, { end: Math.round(win.stopAt) });
  if (track.end - track.start < 300) {
    setStatus('Voiceover segment too short / no free gap there — nothing added, existing segments kept.');
    return false;
  }
  state.voiceovers = Aud.normalizeVoiceovers([...state.voiceovers, track], state.duration);
  const added = state.voiceovers.find((v) => v.id === track.id) || track;
  state.voiceMedia[added.id] = { blob, path: null, ext: 'webm', missing: false };
  cacheAudioBlob(added.id, blob);
  selectVoiceover(added);
  syncAudioTrackMedia();
  renderAudioBlocks(); syncAudioPanel(); updateTimelineActions(); seekAudioTracks();
  afterVoiceoverCaptionChange('voiceover recorded');
  if (state.voiceCleanup.enabled) applyVoiceCleanup();
  return added;
}
function duplicateVoiceoverSegment(track) {
  if (!track) return false;
  const len = track.end - track.start;
  // Place the copy in the first free gap at/after the original's end.
  const sorted = [...state.voiceovers].sort((a, b) => a.start - b.start);
  let start = track.end + 60;
  for (const v of sorted) {
    if (v.start >= start && start + len <= v.start - 60) break;
    if (v.end > start) start = v.end + 60;
  }
  if (start + len > state.duration) {
    setStatus('No free gap after this voiceover segment to duplicate it into — move/delete a segment first.');
    return false;
  }
  pushHistory();
  const copy = Object.assign({}, track, {
    id: 'voice-' + Date.now().toString(36) + '-dup',
    name: track.name + ' copy', start: Math.round(start), end: Math.round(start + len),
    peaks: [...(track.peaks || [])],
  });
  const srcMedia = voiceMediaFor(track);
  state.voiceovers = Aud.normalizeVoiceovers([...state.voiceovers, copy], state.duration);
  const added = state.voiceovers.find((v) => v.id === copy.id) || copy;
  state.voiceMedia[added.id] = { blob: srcMedia.blob || audioBlobCache.get(track.id) || null,
    path: srcMedia.blob ? null : srcMedia.path, ext: srcMedia.ext || 'webm', missing: !!srcMedia.missing };
  if (state.voiceMedia[added.id].blob) cacheAudioBlob(added.id, state.voiceMedia[added.id].blob);
  selectVoiceover(added);
  syncAudioTrackMedia(); renderAudioBlocks(); syncAudioPanel(); updateTimelineActions();
  setStatus(`Voiceover segment duplicated at ${fmtTime(added.start)} — drag it anywhere free.`);
  afterVoiceoverCaptionChange('voiceover duplicated');
  return true;
}
function deleteMusic() {
  if (!state.music) return;
  pushHistory();
  state.music = null; state.mediaBlobs.music = null; state.mediaPaths.music = null; state.missingMedia.music = false;
  if (state.selectedKind === 'music') state.selectedKind = null;
  syncAudioTrackMedia(); renderAudioBlocks(); syncAudioPanel(); updateTimelineActions();
  setStatus('Music deleted. Undo brings it back.');
}
function deleteVoiceover(track) {
  const target = track || state.selectedVoiceover || state.voiceovers[0];
  if (!target) return;
  pushHistory(); // one undo restores audio AND captions together
  state.voiceovers = state.voiceovers.filter((v) => v !== target);
  delete state.voiceMedia[target.id];
  if (state.selectedVoiceover === target) state.selectedVoiceover = state.voiceovers[0] || null;
  if (state.selectedKind === 'voiceover' && !state.voiceovers.length) state.selectedKind = null;
  // v0.15.4: its captions go with it — immediately, in preview, panel
  // and export, not "stale until you regenerate". Auto-regenerate (when
  // on) then rebuilds from what remains; if nothing is left to hear,
  // the lines are already gone instead of lingering.
  const capOut = Caps.removeCaptionsForVoiceover(
    state.captionSegments, target, state.voiceovers);
  state.captionSegments = capOut.kept;
  if (state.selectedCaptionSeg && !capOut.kept.includes(state.selectedCaptionSeg)) {
    state.selectedCaptionSeg = null;
    if (state.selectedKind === 'caption') state.selectedKind = null;
  }
  if (capOut.removed.length && !state.captionSegments.length) {
    state.manualCaptionSuppressed = true; // manual hook line must not resurrect
  }
  state.captionStale = false;
  syncVoiceAlias();
  // syncAudioTrackMedia releases the deleted segment's element, so
  // preview playback and the export graph (built from state.voiceovers)
  // both lose the audio.
  syncAudioTrackMedia(); renderAudioBlocks(); syncAudioPanel(); updateTimelineActions();
  renderCaptionSegList(); updateCaptionPanel(); markPreviewDirty();
  const capNote = capOut.removed.length
    ? ` Its ${capOut.removed.length} caption line${capOut.removed.length === 1 ? '' : 's'} removed too — no audio, no captions in preview or export.`
    : '';
  setStatus(`Voiceover segment deleted${state.voiceovers.length ? ` — ${state.voiceovers.length} segment(s) kept` : ''}.${capNote} Undo brings it back.`);
  afterVoiceoverCaptionChange('voiceover deleted', { captionsHandled: true });
}
// v0.13.1: a restored track whose file is gone must say so and offer a
// locate/re-record path — never sit silent. Locate keeps track settings.
async function locateTrackFile(role, file) {
  const track = role === 'music' ? state.music : (state.selectedVoiceover || state.voiceovers[0]);
  if (!track) return false;
  let meta;
  try { meta = await decodeAudioTrack(file); }
  catch (e) {
    setStatus(`That file could not be decoded (${e.message}) — pick the original ${role} audio file.`);
    return false;
  }
  pushHistory();
  track.durationMs = meta.durationMs; track.peaks = meta.peaks;
  track.offsetMs = Math.min(track.offsetMs || 0, Math.max(0, meta.durationMs - 100));
  const norm = role === 'music' ? Aud.normalizeMusic(track, state.duration)
    : Aud.normalizeVoiceover(track, state.duration);
  Object.assign(track, norm);
  if (role === 'voiceover') {
    state.voiceMedia[track.id] = { blob: file, path: null, ext: Aud.extOf(file.name) || 'webm', missing: false };
    selectVoiceover(track);
  } else {
    state.mediaBlobs[role] = file; state.mediaPaths[role] = null;
    state.mediaExts[role] = Aud.extOf(file.name) || state.mediaExts[role];
    state.missingMedia[role] = false;
  }
  cacheAudioBlob(track.id, file);
  autosaveMediaSignature = null; // force next autosave to copy the file
  syncAudioTrackMedia(); renderAudioBlocks(); syncAudioPanel(); seekAudioTracks();
  setStatus(`${role === 'music' ? 'Music' : 'Voiceover'} relinked: ${file.name} — press play to hear it. Ctrl+S copies it into the project.`);
  return true;
}
// After project/draft load: decode music/voiceover files to prove they are
// audible (waveform peaks refreshed), flag missing/corrupt ones loudly.
async function verifyAudioTrackMedia() {
  const problems = [];
  // Music (single track)
  if (!state.music) state.missingMedia.music = false;
  else {
    const blob = state.mediaBlobs.music, path = state.mediaPaths.music;
    if (!blob && !path) { state.missingMedia.music = true; problems.push('music'); }
    else {
      try {
        const file = blob || await (await fetch(fileUrl(path))).blob();
        if (!file.size) throw new Error('empty file');
        const meta = await decodeAudioTrack(file);
        if (!meta.peaks.some((pk) => pk > 0.01)) throw new Error('silent file');
        state.music.peaks = meta.peaks;
        if (!state.mediaBlobs.music) state.mediaBlobs.music = file;
        cacheAudioBlob(state.music.id, state.mediaBlobs.music);
        state.missingMedia.music = false;
      } catch (_) { state.missingMedia.music = true; problems.push('music'); }
    }
  }
  // Voiceover segments (each verified independently)
  for (const track of state.voiceovers) {
    const media = voiceMediaFor(track);
    const blob = media.blob || audioBlobCache.get(track.id) || null;
    if (!blob && !media.path) { media.missing = true; if (!problems.includes('voiceover')) problems.push('voiceover'); continue; }
    try {
      const file = blob || await (await fetch(fileUrl(media.path))).blob();
      if (!file.size) throw new Error('empty file');
      const meta = await decodeAudioTrack(file);
      if (!meta.peaks.some((pk) => pk > 0.01)) throw new Error('silent file');
      track.peaks = meta.peaks;
      media.blob = file; media.missing = false;
      cacheAudioBlob(track.id, file);
    } catch (_) {
      media.missing = true;
      if (!problems.includes('voiceover')) problems.push('voiceover');
    }
  }
  syncVoiceAlias();
  renderAudioBlocks(); syncAudioPanel(); syncAudioTrackMedia(); seekAudioTracks();
  if (problems.length) {
    setStatus(`⚠ ${problems.map((r) => r === 'music' ? 'Music' : 'Voiceover').join(' + ')} file missing or unreadable — it will be silent. Open the Audio panel to locate the file${problems.includes('voiceover') ? ' or record the voiceover again' : ''}.`);
  }
  return problems;
}
function drawAudioWave(canvasEl, peaks) {
  const c = canvasEl.getContext('2d');
  const W = canvasEl.width = 440, H = canvasEl.height = 32;
  c.clearRect(0, 0, W, H);
  if (!peaks || !peaks.length) return;
  c.fillStyle = 'rgba(255,255,255,.9)';
  const bw = W / peaks.length;
  peaks.forEach((p, i) => {
    const h = Math.max(1.5, p * (H - 4));
    c.fillRect(i * bw, (H - h) / 2, Math.max(1, bw - 1), h);
  });
}
function renderAudioBlocks() {
  const renderBlock = (lane, wrap, track, kind, icon) => {
    const b = document.createElement('div');
    const missing = kind === 'voiceover'
      ? !!voiceMediaFor(track).missing
      : !!(state.missingMedia && state.missingMedia[kind]);
    const isSel = kind === 'voiceover'
      ? (state.selectedKind === 'voiceover' && state.selectedVoiceover === track)
      : state.selectedKind === kind;
    b.className = `audio-block ${kind === 'music' ? 'music' : 'voiceover'}` + (track.muted ? ' off' : '') +
      (missing ? ' missing' : '') + (isSel ? ' sel' : '');
    if (kind === 'voiceover') b.dataset.voiceId = track.id;
    b.style.left = (track.start / state.duration) * 100 + '%';
    b.style.width = Math.max(3, ((track.end - track.start) / state.duration) * 100) + '%';
    b.innerHTML = `<canvas class="audio-wave"></canvas><span class="zb-label">${window.GlideIcons.svg(icon, 13)}<span class="audio-block-name"></span></span><span class="zb-edge zb-edge-l"></span><span class="zb-edge zb-edge-r"></span>`;
    b.querySelector('.audio-block-name').textContent = missing
      ? `${track.name} · file missing — locate it in the Audio panel`
      : track.name + (kind === 'music' && track.loop ? ' · loop' : '') + (track.muted ? ' · muted' : '');
    b.title = missing
      ? `${kind === 'music' ? 'Music' : 'Voiceover'} file missing — it is silent until you locate the file in the Audio panel${kind === 'voiceover' ? ' or record it again' : ''}`
      : `${kind === 'music' ? 'Music' : 'Voiceover segment'} ${fmtTime(track.start)}–${fmtTime(track.end)} — drag to move, left grip trims the start, right grip shortens${kind === 'voiceover' ? ', Delete removes this segment only' : ''}`;
    drawAudioWave(b.querySelector('.audio-wave'), missing ? [] : track.peaks);
    b.addEventListener('pointerdown', (e) => {
      if (trackLocked(track, kind, 'move')) { e.preventDefault(); return; }
      const orig = { start: track.start, end: track.end, offsetMs: track.offsetMs };
      const neighbors = kind === 'voiceover'
        ? state.voiceovers.filter((v) => v !== track).map((v) => ({ start: v.start, end: v.end }))
        : undefined;
      dragBlock(e, b, lane, orig, (next, mode, drop) => {
        if (drop && drop.kind === kind) track.trackId = drop.trackId;
        if (mode === 'click') {
          if (kind === 'voiceover') selectVoiceover(track); else state.selectedKind = kind;
          document.querySelector('[data-rail="audio"]').click();
          seek(track.start);
        } else {
          if (mode === 'move') {
            track.start = Math.round(next.start); track.end = Math.round(next.end);
          } else if (mode === 'left') {
            const delta = Math.round(next.start) - orig.start;
            track.start = Math.round(next.start);
            track.offsetMs = Math.max(0, Math.min(track.durationMs - 100, orig.offsetMs + delta));
            track.end = orig.end;
          } else {
            track.end = Math.round(next.end);
          }
          const norm = kind === 'music'
            ? Aud.normalizeMusic(track, state.duration)
            : Aud.normalizeVoiceover(track, state.duration);
          Object.assign(track, norm);
          if (kind === 'voiceover') {
            state.voiceovers = Aud.normalizeVoiceovers(state.voiceovers, state.duration);
            selectVoiceover(state.voiceovers.find((v) => v.id === track.id) || track);
            afterVoiceoverCaptionChange('voiceover moved');
          } else state.selectedKind = kind;
          setStatus(`${kind === 'music' ? 'Music' : 'Voiceover segment'} ${fmtTime(track.start)} to ${fmtTime(track.end)}${mode === 'left' ? ` · start trimmed ${(track.offsetMs / 1000).toFixed(1)}s into the file` : ''} — preview and export updated.`);
        }
        renderAudioBlocks(); syncAudioPanel(); updateTimelineActions(); seekAudioTracks();
      }, { allowFullSpan: kind === 'music', neighbors, kind,
        describe: (next) => `${kind === 'music' ? 'Music' : 'Voiceover'} · ${fmtTime(next.start)} – ${fmtTime(next.end)}` });
    });
    (laneWrapFor(Tracks.blockTrackId(state.tracks, track, kind), kind === 'music' ? 'musicBlocks' : 'voiceBlocks') || wrap).appendChild(b);
  };
  const musicLane = $('musicTrack'), musicWrap = $('musicBlocks');
  if (musicLane && musicWrap) {
    musicLane.classList.toggle('hidden', !(state.music && Tracks.blockTrackId(state.tracks, state.music, 'music') === 'track-music'));
    musicWrap.innerHTML = '';
    document.querySelectorAll('.user-track[data-track-kind="music"] .user-track-blocks').forEach((w) => { w.innerHTML = ''; });
    if (state.music) renderBlock(musicLane, musicWrap, state.music, 'music', 'music');
  }
  const voiceLane = $('voiceTrack'), voiceWrap = $('voiceBlocks');
  if (voiceLane && voiceWrap) {
    voiceLane.classList.toggle('hidden', !state.voiceovers.some((v) => Tracks.blockTrackId(state.tracks, v, 'voiceover') === 'track-voiceover'));
    voiceWrap.innerHTML = '';
    document.querySelectorAll('.user-track[data-track-kind="voiceover"] .user-track-blocks').forEach((w) => { w.innerHTML = ''; });
    state.voiceovers.forEach((v) => renderBlock(voiceLane, voiceWrap, v, 'voiceover', 'mic'));
  }
}
function syncAudioPanel() {
  const m = state.music, v = state.selectedVoiceover || state.voiceovers[0] || null;
  if ($('musicEditor')) $('musicEditor').classList.toggle('hidden', !m);
  if ($('musicLocateBtn')) $('musicLocateBtn').classList.toggle('hidden', !(m && state.missingMedia.music));
  if ($('voiceLocateBtn')) $('voiceLocateBtn').classList.toggle('hidden', !(v && voiceMediaFor(v).missing));
  if ($('musicNote')) $('musicNote').textContent = (m && state.missingMedia.music)
    ? `Music file missing — “${m.name}” was not found next to the project, so it is silent. Locate the file below or delete the track.`
    : m
    ? `${m.name} · ${fmtTime(m.durationMs)} file · block ${fmtTime(m.start)}–${fmtTime(m.end)}${m.loop ? ' · looping' : ''}. Mixed under your voice in preview and export.`
    : 'No music yet — add a track and it mixes under your voice in preview and export. You can also drag an MP3/WAV/M4A/OGG file onto Glide.';
  if (m) {
    if ($('musicName')) $('musicName').textContent = m.name;
    if ($('musicVolume')) $('musicVolume').value = m.volume;
    if ($('musicVolVal')) $('musicVolVal').textContent = Math.round(m.volume * 100) + '%';
    if ($('musicFadeIn')) $('musicFadeIn').value = m.fadeInMs / 1000;
    if ($('musicFadeInVal')) $('musicFadeInVal').textContent = (m.fadeInMs / 1000).toFixed(1) + 's';
    if ($('musicFadeOut')) $('musicFadeOut').value = m.fadeOutMs / 1000;
    if ($('musicFadeOutVal')) $('musicFadeOutVal').textContent = (m.fadeOutMs / 1000).toFixed(1) + 's';
    if ($('musicLoop')) $('musicLoop').checked = !!m.loop;
    if ($('musicMute')) $('musicMute').checked = !!m.muted;
  }
  if ($('duckOn')) $('duckOn').checked = !!state.ducking.enabled;
  if ($('duckAmount')) $('duckAmount').value = state.ducking.amount;
  if ($('duckAmountVal')) $('duckAmountVal').textContent = Math.round(state.ducking.amount * 100) + '%';
  if ($('duckThreshold')) $('duckThreshold').value = state.ducking.thresholdDb;
  if ($('duckThresholdVal')) $('duckThresholdVal').textContent = state.ducking.thresholdDb + ' dB';
  if ($('voiceEditor')) $('voiceEditor').classList.toggle('hidden', !v);
  if ($('voiceNote') && !state.voiceRecording) $('voiceNote').textContent = (v && voiceMediaFor(v).missing)
    ? 'Selected voiceover segment file missing — it was not found next to the project, so it is silent. Locate the file below, or record that part again in a free gap.'
    : v
    ? `${state.voiceovers.length} voiceover segment(s) · selected: ${v.name} ${fmtTime(v.start)}–${fmtTime(v.end)}. Record at a free playhead spot to ADD another segment — old ones are kept.`
    : 'Record narration while the video plays. Clip + music mute during recording so they don\'t bleed into your mic — use the playhead position as the start. Each recording adds a segment.';
  if (v) {
    if ($('voiceName')) $('voiceName').textContent = v.name;
    if ($('voiceVolume')) $('voiceVolume').value = v.volume;
    if ($('voiceVolVal')) $('voiceVolVal').textContent = Math.round(v.volume * 100) + '%';
    if ($('voiceMute')) $('voiceMute').checked = !!v.muted;
  }
  if ($('clipVolumeSlider')) $('clipVolumeSlider').value = state.volume;
  if ($('clipVolumeVal')) $('clipVolumeVal').textContent = Math.round(state.volume * 100) + '%';
  if ($('clipMuteOn')) $('clipMuteOn').checked = !!state.muted;
  if ($('voiceCleanupOn')) $('voiceCleanupOn').checked = !!state.voiceCleanup.enabled;
  if ($('voiceCleanupStrength')) $('voiceCleanupStrength').value = state.voiceCleanup.strength;
  if ($('voiceCleanupVal')) $('voiceCleanupVal').textContent = state.voiceCleanup.strength + '%';
  paintAllRanges();
}
// Voiceover recording: countdown, video plays from playhead, mic recorded
// until Stop or trim end. Clip/music preview muted to avoid mic bleed.
let voiceRec = null, voiceRecChunks = [], voiceRecStream = null, voiceRecStartMs = 0, voiceRecTimer = null;
async function startVoiceoverRecording() {
  if (state.voiceRecording) return;
  if (state.exporting) { setStatus('Wait for the export to finish before recording a voiceover.'); return; }
  if (typeof recorder !== 'undefined' && recorder && recorder.state === 'recording') {
    setStatus('Stop the screen recording before recording a voiceover.'); return;
  }
  // v0.14: never overwrite — recording inside an existing segment is blocked.
  const recStartCheck = Math.round(M.clamp(state.time, state.trimStart, Math.max(state.trimStart, state.trimEnd - 300)));
  const recWin = Aud.voiceoverRecordWindow(state.voiceovers, recStartCheck, state.trimEnd);
  if (recWin.blocking) {
    setStatus(`Playhead is inside a voiceover segment (${fmtTime(recWin.blocking.start)}–${fmtTime(recWin.blocking.end)}). Move to a free gap to add another segment, or delete that segment first — recording will not overwrite it.`);
    return;
  }
  if (recWin.stopAt - recStartCheck < 500) {
    setStatus('Free gap here is under half a second — move the playhead to a bigger gap to record a voiceover segment.');
    return;
  }
  let stream;
  try {
    const deviceId = ($('voiceMicSelect') && $('voiceMicSelect').value) || selectedMicId();
    const base = { echoCancellation: true, noiseSuppression: true };
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? Object.assign({ deviceId: { exact: deviceId } }, base) : base,
      });
    } catch (e) {
      if (!deviceId) throw e;
      stream = await navigator.mediaDevices.getUserMedia({ audio: base });
    }
  } catch (e) {
    setStatus(`Voiceover mic unavailable: ${e.message}. Check the microphone in the Audio panel.`);
    return;
  }
  const go = await runCountdown();
  if (!go) {
    stream.getTracks().forEach((t) => t.stop());
    setStatus('Voiceover cancelled during countdown.');
    return;
  }
  pushHistory();
  voiceRecStream = stream; voiceRecChunks = [];
  voiceRecStartMs = Math.round(M.clamp(state.time, state.trimStart, Math.max(state.trimStart, state.trimEnd - 300)));
  state.voiceRecording = true;
  voiceRec = new MediaRecorder(stream, { mimeType: pickMime(['audio/webm;codecs=opus', 'audio/webm']) || undefined });
  voiceRec.ondataavailable = (e) => e.data.size && voiceRecChunks.push(e.data);
  voiceRec.onstop = async () => {
    clearInterval(voiceRecTimer); voiceRecTimer = null;
    state.voiceRecording = false;
    pause();
    if (voiceRecStream) voiceRecStream.getTracks().forEach((t) => t.stop());
    voiceRecStream = null;
    if ($('voiceRecordBtn')) { $('voiceRecordBtn').classList.remove('recording'); $('voiceRecordBtn').classList.remove('hidden'); }
    if ($('voiceStopBtn')) $('voiceStopBtn').classList.add('hidden');
    applyVolume(); updateAudioTrackPlayback();
    const blob = new Blob(voiceRecChunks, { type: 'audio/webm' });
    if (!blob.size) { setStatus('Voiceover was empty — nothing recorded. Check your mic and try again.'); syncAudioPanel(); return; }
    const added = await setVoiceoverFromBlob(blob, voiceRecStartMs);
    if (added) setStatus(`Voiceover segment added ${fmtTime(added.start)} to ${fmtTime(added.end)} — ${state.voiceovers.length} segment(s) total, old ones kept. Record at another free spot to add more.`);
  };
  seek(voiceRecStartMs);
  // Mute clip + music preview during capture (mic bleed), restore after.
  srcVideo.volume = 0; audioEl.volume = 0; musicEl.volume = 0; voiceEls.forEach((el) => { el.volume = 0; el.pause(); });
  voiceRec.start(250);
  play();
  srcVideo.volume = 0; audioEl.volume = 0;
  if ($('voiceRecordBtn')) $('voiceRecordBtn').classList.add('hidden');
  if ($('voiceStopBtn')) $('voiceStopBtn').classList.remove('hidden');
  const stopAt = Aud.voiceoverRecordWindow(state.voiceovers, voiceRecStartMs, state.trimEnd).stopAt;
  if ($('voiceNote')) $('voiceNote').textContent = `Recording voiceover segment… speak now. Stop when done, or it stops at ${fmtTime(stopAt)} (next segment / trim end). Existing segments are kept.`;
  setStatus('Recording a new voiceover segment — video is playing, clip/music muted so they don\'t bleed into your mic. Old segments stay.');
  voiceRecTimer = setInterval(() => {
    if (state.time >= stopAt - 60 && voiceRec && voiceRec.state === 'recording') voiceRec.stop();
  }, 200);
}
function stopVoiceoverRecording() {
  if (voiceRec && voiceRec.state === 'recording') voiceRec.stop();
}
function wireAudioPanel() {
  if ($('musicAddBtn')) $('musicAddBtn').addEventListener('click', () => $('musicFile').click());
  if ($('musicFile')) $('musicFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) importMusicFile(f);
  });
  const bind = (id, fn) => { if ($(id)) $(id).addEventListener('input', fn); };
  const bindChange = (id, fn) => { if ($(id)) $(id).addEventListener('change', fn); };
  bind('musicVolume', (e) => { if (state.music) { state.music.volume = parseFloat(e.target.value); syncAudioPanel(); updateAudioTrackPlayback(); } });
  bind('musicFadeIn', (e) => { if (state.music) { state.music.fadeInMs = Math.round(parseFloat(e.target.value) * 1000); syncAudioPanel(); } });
  bind('musicFadeOut', (e) => { if (state.music) { state.music.fadeOutMs = Math.round(parseFloat(e.target.value) * 1000); syncAudioPanel(); } });
  bindChange('musicLoop', (e) => {
    if (!state.music) return;
    pushHistory();
    state.music.loop = e.target.checked;
    state.music = Aud.normalizeMusic(Object.assign({}, state.music, {
      end: e.target.checked ? state.duration
        : Math.min(state.duration, state.music.start + state.music.durationMs - state.music.offsetMs),
    }), state.duration);
    renderAudioBlocks(); syncAudioPanel(); seekAudioTracks();
    setStatus(state.music.loop ? 'Music loops to fill the clip.' : 'Music plays once, then silence.');
  });
  bindChange('musicMute', (e) => { if (state.music) { state.music.muted = e.target.checked; renderAudioBlocks(); syncAudioPanel(); updateAudioTrackPlayback(); } });
  if ($('musicDelete')) $('musicDelete').addEventListener('click', deleteMusic);
  bindChange('duckOn', (e) => { state.ducking.enabled = e.target.checked; syncAudioPanel(); updateAudioTrackPlayback(); setStatus(state.ducking.enabled ? 'Ducking on — music lowers under your voice.' : 'Ducking off — music stays at full volume.'); });
  bind('duckAmount', (e) => { state.ducking.amount = parseFloat(e.target.value); syncAudioPanel(); updateAudioTrackPlayback(); });
  bind('duckThreshold', (e) => { state.ducking.thresholdDb = parseInt(e.target.value, 10); syncAudioPanel(); updateAudioTrackPlayback(); });
  if ($('voiceRecordBtn')) $('voiceRecordBtn').addEventListener('click', startVoiceoverRecording);
  if ($('voiceStopBtn')) $('voiceStopBtn').addEventListener('click', stopVoiceoverRecording);
  bind('voiceVolume', (e) => { const v = state.selectedVoiceover; if (v) { v.volume = parseFloat(e.target.value); state.captionStale = state.captionsOn; syncAudioPanel(); updateAudioTrackPlayback(); updateCaptionPanel(); } });
  bindChange('voiceMute', (e) => { const v = state.selectedVoiceover; if (v) { v.muted = e.target.checked; state.captionStale = state.captionsOn; renderAudioBlocks(); syncAudioPanel(); updateAudioTrackPlayback(); updateCaptionPanel(); } });
  if ($('voiceDelete')) $('voiceDelete').addEventListener('click', () => deleteVoiceover());
  if ($('musicLocateBtn')) $('musicLocateBtn').addEventListener('click', () => $('musicLocateFile').click());
  if ($('voiceLocateBtn')) $('voiceLocateBtn').addEventListener('click', () => $('voiceLocateFile').click());
  if ($('musicLocateFile')) $('musicLocateFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (f) locateTrackFile('music', f);
  });
  if ($('voiceLocateFile')) $('voiceLocateFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (f) locateTrackFile('voiceover', f);
  });
  bind('clipVolumeSlider', (e) => { state.volume = parseFloat(e.target.value); applyVolume(); syncAudioPanel(); });
  bindChange('clipMuteOn', (e) => setClipMuted(e.target.checked, true));
  bindChange('voiceCleanupOn', (e) => {
    pushHistory(); state.voiceCleanup.enabled = e.target.checked;
    if (!e.target.checked) voiceCleanupStatus('Off. Turn on to remove fan, hum and room noise offline.');
    applyVoiceCleanup(); syncAudioPanel();
  });
  let vcTimer = null;
  bind('voiceCleanupStrength', (e) => {
    state.voiceCleanup.strength = Math.round(parseFloat(e.target.value));
    if ($('voiceCleanupVal')) $('voiceCleanupVal').textContent = state.voiceCleanup.strength + '%';
    clearTimeout(vcTimer);
    if (state.voiceCleanup.enabled) vcTimer = setTimeout(() => applyVoiceCleanup(), 600);
  });
  if ($('voiceMicSelect')) $('voiceMicSelect').addEventListener('change', (e) => {
    localStorage.setItem('glideMicId', e.target.value || '');
    if ($('micSelect')) $('micSelect').value = e.target.value || '';
    setStatus(e.target.value ? 'Voiceover microphone selected.' : 'Default microphone will be used for voiceover.');
  });
}



// ---------- v0.13 timeline zoom/pan, loop, frame step, positions ----------
function currentCaptionPosition() {
  return M.normalizePosition(state.captionPosition) ||
    { x: 0.5, y: state.captionPos === 'top' ? 0.08 : state.captionPos === 'center' ? 0.5 : 0.92 };
}
function syncCaptionPosControls() {
  const pos = currentCaptionPosition();
  if ($('captionPosX') && document.activeElement !== $('captionPosX')) $('captionPosX').value = Math.round(pos.x * 100);
  if ($('captionPosY') && document.activeElement !== $('captionPosY')) $('captionPosY').value = Math.round(pos.y * 100);
  document.querySelectorAll('[data-caption-pos]').forEach((b) =>
    b.classList.toggle('sel', !state.captionPosition && b.dataset.captionPos === state.captionPos));
}
function setCaptionPosition(pos, note) {
  state.captionPosition = M.normalizePosition(pos);
  syncCaptionPosControls();
  if (note) setStatus(note);
}
function currentCamPosition() {
  const seg = state.selectedCamSeg;
  const pos = seg ? (M.normalizePosition(seg.camPosition) || M.normalizePosition(state.camPosition))
    : M.normalizePosition(state.camPosition);
  if (pos) return pos;
  const corner = (seg && seg.camCorner) || state.camCorner || 'br';
  return { x: corner.includes('l') ? 0.1 : 0.9, y: corner.startsWith('t') ? 0.14 : 0.86 };
}
function syncCamPosControls() {
  const pos = currentCamPosition();
  if ($('camPosX') && document.activeElement !== $('camPosX')) $('camPosX').value = Math.round(pos.x * 100);
  if ($('camPosY') && document.activeElement !== $('camPosY')) $('camPosY').value = Math.round(pos.y * 100);
}
function setCamPosition(pos, note) {
  const p = M.normalizePosition(pos);
  if (state.selectedCamSeg) state.selectedCamSeg.camPosition = p;
  else state.camPosition = p;
  syncCamPosControls();
  if (note) setStatus(note);
}
function selectedBlockRange() {
  const k = state.selectedKind;
  if (k === 'zoom' && state.selectedZoom) return { start: state.selectedZoom.start, end: state.selectedZoom.end, label: 'selected zoom' };
  if (k === 'speed' && state.selectedSpeedSeg) return { start: state.selectedSpeedSeg.start, end: state.selectedSpeedSeg.end, label: 'selected speed segment' };
  if (k === 'camera' && state.selectedCamSeg) return { start: state.selectedCamSeg.start, end: state.selectedCamSeg.end, label: 'selected camera segment' };
  if (k === 'annotation' && state.selectedAnnotation) return { start: state.selectedAnnotation.start, end: state.selectedAnnotation.end, label: 'selected annotation' };
  if (k === 'music' && state.music) return { start: state.music.start, end: state.music.end, label: 'music block' };
  if (k === 'voiceover' && state.selectedVoiceover) return { start: state.selectedVoiceover.start, end: state.selectedVoiceover.end, label: 'voiceover segment' };
  if (k === 'clip' && state.selectedClipSeg) return { start: Math.max(state.selectedClipSeg.sourceStart, state.trimStart), end: Math.min(state.selectedClipSeg.sourceEnd, state.trimEnd), label: 'clip segment' };
  if (k === 'caption' && state.selectedCaptionSeg) return { start: state.selectedCaptionSeg.start, end: state.selectedCaptionSeg.end, label: 'selected caption' };
  return null;
}
function effectiveLoopRange() {
  return M.normalizeLoopRange(state.loopRange, state.trimStart, state.trimEnd, state.duration);
}
function syncLoopUI() {
  const btn = $('loopBtn');
  if (btn) { btn.classList.toggle('active', !!state.loopOn); btn.setAttribute('aria-pressed', state.loopOn ? 'true' : 'false'); }
  const region = $('loopRegion');
  if (region) {
    const r = effectiveLoopRange();
    region.classList.toggle('hidden', !state.loopOn);
    region.style.left = (r.start / state.duration) * 100 + '%';
    region.style.width = Math.max(0.5, ((r.end - r.start) / state.duration) * 100) + '%';
  }
}
function setLoop(on, useSelection) {
  state.loopOn = !!on;
  if (state.loopOn) {
    const sel = useSelection === false ? null : selectedBlockRange();
    state.loopRange = sel ? { start: sel.start, end: sel.end } : null;
    const r = effectiveLoopRange();
    setStatus(`Loop on — ${sel ? sel.label : 'trim range'} ${fmtTime(r.start)} to ${fmtTime(r.end)} repeats. L or the loop button turns it off.`);
    if (state.time < r.start || state.time >= r.end) seek(r.start);
  } else setStatus('Loop off.');
  syncLoopUI();
  return state.loopOn;
}
function toggleLoop() { return setLoop(!state.loopOn); }
function frameStep(frames) {
  pause();
  seek(M.frameStepTime(state.time, frames, state.duration, M.FRAME_FPS));
  setStatus(`Frame step ${frames > 0 ? '+' : ''}${frames} — ${M.formatTimecode(state.time, M.FRAME_FPS)} (30fps).`);
  return state.time;
}
function renderRuler() {
  const wrap = $('rulerTicks'), content = $('timelineContent');
  if (!wrap || !content) return;
  const width = content.clientWidth || content.getBoundingClientRect().width;
  const step = M.rulerIntervalMs(state.duration, width);
  wrap.innerHTML = '';
  for (let t = 0; t <= state.duration; t += step) {
    const el = document.createElement('span');
    el.className = 'ruler-tick' + (t === 0 ? ' first' : '');
    el.style.left = (t / state.duration) * 100 + '%';
    el.textContent = step < 1000 ? (t / 1000).toFixed(step === 100 ? 1 : 2).replace(/0$/, '') + 's' : fmtTime(t);
    wrap.appendChild(el);
  }
}
function setTimelineZoom(zoom, anchorMs, anchorFrac) {
  const scroll = $('timelineScroll'), content = $('timelineContent');
  if (!scroll || !content) return state.tlZoom;
  const view = M.timelineZoomAround(zoom, state.duration,
    anchorMs == null ? state.time : anchorMs, anchorFrac == null ? 0.5 : anchorFrac);
  state.tlZoom = view.zoom;
  content.style.width = (view.zoom * 100) + '%';
  scroll.classList.toggle('at-fit', view.zoom <= 1);
  if ($('tlZoomVal')) $('tlZoomVal').textContent = Math.round(view.zoom * 100) + '%';
  // Scroll after layout so anchor stays put (content width just changed).
  requestAnimationFrame(() => {
    scroll.scrollLeft = view.scrollFrac * content.scrollWidth;
    renderRuler();
  });
  renderRuler();
  return state.tlZoom;
}
function fitTimeline() {
  const scroll = $('timelineScroll');
  setTimelineZoom(1, 0, 0);
  if (scroll) scroll.scrollLeft = 0;
  setStatus('Timeline fit — whole clip visible.');
}
function followPlayhead() {
  const scroll = $('timelineScroll'), content = $('timelineContent');
  if (!scroll || !content || state.tlZoom <= 1 || !state.playing) return;
  const x = M.timelineXAtTime(state.time, content.scrollWidth, state.duration);
  if (x < scroll.scrollLeft + 24 || x > scroll.scrollLeft + scroll.clientWidth - 24) {
    scroll.scrollLeft = Math.max(0, x - scroll.clientWidth * 0.25);
  }
}
function wireTimelineView() {
  if ($('tlZoomIn')) $('tlZoomIn').addEventListener('click', () => {
    setTimelineZoom(state.tlZoom * 1.5);
    setStatus(`Timeline zoom ${Math.round(state.tlZoom * 100)}% — Ctrl+wheel zooms at cursor, wheel pans, Fit resets.`);
  });
  if ($('tlZoomOut')) $('tlZoomOut').addEventListener('click', () => {
    setTimelineZoom(state.tlZoom / 1.5);
    setStatus(`Timeline zoom ${Math.round(state.tlZoom * 100)}%.`);
  });
  if ($('tlFit')) $('tlFit').addEventListener('click', fitTimeline);
  if ($('loopBtn')) $('loopBtn').addEventListener('click', toggleLoop);
  const scroll = $('timelineScroll');
  if (scroll) scroll.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = scroll.getBoundingClientRect();
      const content = $('timelineContent');
      const xInContent = e.clientX - rect.left + scroll.scrollLeft;
      const anchorMs = M.timelineTimeAtX(xInContent, content.scrollWidth, state.duration);
      const frac = (e.clientX - rect.left) / Math.max(1, rect.width);
      setTimelineZoom(state.tlZoom * (e.deltaY < 0 ? 1.25 : 0.8), anchorMs, frac);
    } else if (state.tlZoom > 1 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      scroll.scrollLeft += e.deltaY;
    }
  }, { passive: false });
  window.addEventListener('resize', renderRuler);
}
// Drag caption pill / webcam bubble on the preview. Annotation drag runs
// first (its handler is registered earlier and stopPropagation-free, so we
// explicitly skip when an annotation is under the pointer).
function wirePositionDrag() {
  canvas.addEventListener('pointerdown', (e) => {
    if (state.exporting || state.previewFullscreen || document.fullscreenElement) return;
    if (annotationAtPoint(e)) return;
    const p = annotationPoint(e);
    let kind = null;
    // Webcam resize handle first, then bubble body, then caption pill.
    if (lastCamBubble && lastCamBubble.handleX != null &&
        Math.hypot(p.nx - lastCamBubble.handleX, p.ny - lastCamBubble.handleY) < 0.035) kind = 'cam-resize';
    else if (lastCamBubble &&
        Math.hypot((p.nx - lastCamBubble.cx) * canvas.width, (p.ny - lastCamBubble.cy) * canvas.height) <
          lastCamBubble.r * Math.min(canvas.width, canvas.height)) kind = 'cam';
    else if (lastCaptionRect && state.captionsOn &&
        p.nx >= lastCaptionRect.x && p.nx <= lastCaptionRect.x + lastCaptionRect.w &&
        p.ny >= lastCaptionRect.y && p.ny <= lastCaptionRect.y + lastCaptionRect.h) kind = 'caption';
    if (!kind) return;
    e.preventDefault();
    const segAt = M.cameraSegmentAt(state.cameraSegments, state.time);
    if ((kind === 'cam' || kind === 'cam-resize') && segAt) {
      state.selectedCamSeg = segAt; state.selectedKind = 'camera';
      renderCameraBlocks(); renderCamSegList(); syncCamControls(); updateTimelineActions();
    }
    const startX = e.clientX, startY = e.clientY, rect = p.rect;
    const origCaption = currentCaptionPosition();
    const origCam = currentCamPosition();
    const origScale = state.selectedCamSeg && state.selectedCamSeg.camScale != null
      ? state.selectedCamSeg.camScale : state.camScale;
    let moved = false;
    posDrag = { kind, guides: { x: null, y: null } };
    canvas.classList.add('pos-drag');
    const move = (ev) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
      if (!moved) { moved = true; pushHistory(); }
      if (kind === 'caption') {
        const sx = M.snapPositionValue(M.clamp(origCaption.x + dx, 0, 1), [0.5]);
        const sy = M.snapPositionValue(M.clamp(origCaption.y + dy, 0, 1), [0.08, 0.5, 0.92]);
        posDrag.guides = { x: sx.guide, y: sy.guide };
        setCaptionPosition({ x: sx.value, y: sy.value });
      } else if (kind === 'cam') {
        const rFrac = lastCamBubble ? lastCamBubble.r * Math.min(canvas.width, canvas.height) : 60;
        const gx = [rFrac / canvas.width, 0.5, 1 - rFrac / canvas.width];
        const gy = [rFrac / canvas.height, 0.5, 1 - rFrac / canvas.height];
        const sx = M.snapPositionValue(M.clamp(origCam.x + dx, 0, 1), gx);
        const sy = M.snapPositionValue(M.clamp(origCam.y + dy, 0, 1), gy);
        posDrag.guides = { x: sx.guide, y: sy.guide };
        setCamPosition({ x: sx.value, y: sy.value });
      } else { // cam-resize: radial distance from bubble center sets scale
        const q = annotationPoint(ev);
        const dist = Math.hypot((q.nx - origCam.x) * canvas.width, (q.ny - origCam.y) * canvas.height);
        const baseR = Math.min(canvas.width, canvas.height) * 0.085;
        const scale = M.clamp(dist / (baseR * 1.02), 0.6, 1.6);
        if (state.selectedCamSeg) state.selectedCamSeg.camScale = scale; else state.camScale = scale;
        syncCamControls();
      }
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      canvas.classList.remove('pos-drag');
      const wasMoved = moved;
      posDrag = null;
      if (wasMoved) {
        if (kind === 'caption') {
          const pos = currentCaptionPosition();
          setStatus(`Caption position ${Math.round(pos.x * 100)}%, ${Math.round(pos.y * 100)}% — preview, export and GIF match.`);
          document.querySelector('[data-rail="captions"]').click();
        } else {
          const pos = currentCamPosition();
          setStatus(kind === 'cam-resize'
            ? `Webcam bubble size ${(state.selectedCamSeg && state.selectedCamSeg.camScale != null ? state.selectedCamSeg.camScale : state.camScale).toFixed(2)}×${state.selectedCamSeg ? ' (selected segment)' : ''}.`
            : `Webcam position ${Math.round(pos.x * 100)}%, ${Math.round(pos.y * 100)}%${state.selectedCamSeg ? ' (selected segment)' : ''} — preview, export and GIF match.`);
          document.querySelector('[data-rail="camera"]').click();
        }
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
}
function wirePositionControls() {
  const capNum = () => {
    pushHistory();
    setCaptionPosition({
      x: M.clamp((parseFloat($('captionPosX').value) || 50) / 100, 0, 1),
      y: M.clamp((parseFloat($('captionPosY').value) || 92) / 100, 0, 1),
    }, 'Caption position set — drag the pill on the preview to fine-tune.');
  };
  if ($('captionPosX')) $('captionPosX').addEventListener('change', capNum);
  if ($('captionPosY')) $('captionPosY').addEventListener('change', capNum);
  if ($('captionPosReset')) $('captionPosReset').addEventListener('click', () => {
    pushHistory(); state.captionPos = 'bottom';
    setCaptionPosition(null, 'Caption position reset to bottom center.');
  });
  const camNum = () => {
    pushHistory();
    setCamPosition({
      x: M.clamp((parseFloat($('camPosX').value) || 90) / 100, 0, 1),
      y: M.clamp((parseFloat($('camPosY').value) || 86) / 100, 0, 1),
    }, `Webcam position set${state.selectedCamSeg ? ' for the selected segment' : ''} — drag the bubble to fine-tune.`);
  };
  if ($('camPosX')) $('camPosX').addEventListener('change', camNum);
  if ($('camPosY')) $('camPosY').addEventListener('change', camNum);
  if ($('camPosReset')) $('camPosReset').addEventListener('click', () => {
    pushHistory();
    if (state.selectedCamSeg) { state.selectedCamSeg.camPosition = null; state.selectedCamSeg.camCorner = 'br'; }
    else { state.camPosition = null; state.camCorner = 'br'; }
    syncCamControls();
    setStatus('Webcam position reset to bottom right.');
  });
}

// ---------- playback ----------
let lastFrame = performance.now();
// v0.14: when playback reaches the end of the current clip segment,
// jump to the next playlist entry (duplicate replays, deleted is skipped).
// Returns true when it handled the boundary.
function advanceClipPlaylist() {
  const list = clipPlaylist();
  if (!list.length) return false;
  const idx = Math.min(state.clipPlayIndex || 0, list.length - 1);
  const entry = list[idx];
  if (state.time < entry.end - 15) return false;
  if (idx + 1 < list.length) {
    seek(list[idx + 1].start, idx + 1);
    return true;
  }
  return false;
}
function loop(now) {
  const dt = now - lastFrame;
  const prevTime = state.time;
  lastFrame = now;
  if (state.playing && !state.exporting) {
    if (state.mode === 'demo') {
      state.time += dt * currentSpeedAt(state.time);
      const wrap = state.loopOn ? M.loopWrapTime(state.time, effectiveLoopRange()) : null;
      if (wrap != null) seek(wrap);
      else if (!advanceClipPlaylist() && state.time >= (currentClipEntry() ? currentClipEntry().end : state.trimEnd)) {
        const e = currentClipEntry(); state.time = e ? e.end : state.trimEnd; pause();
      }
    } else {
      const sp = currentSpeedAt(state.time);
      if (Math.abs(srcVideo.playbackRate - sp) > 0.01) {
        srcVideo.playbackRate = sp; camVideo.playbackRate = sp; audioEl.playbackRate = sp;
      }
      state.time = srcVideo.currentTime * 1000;
      const wrap = state.loopOn ? M.loopWrapTime(state.time, effectiveLoopRange()) : null;
      if (wrap != null) seek(wrap);
      else if (!advanceClipPlaylist() &&
        (srcVideo.ended || state.time >= (currentClipEntry() ? currentClipEntry().end : state.trimEnd))) {
        const e = currentClipEntry(); seek(e ? e.end : state.trimEnd); pause();
      }
    }
  }
  if (state.exporting && state.mode === 'recorded') state.time = srcVideo.currentTime * 1000;
  if (state.playing && (state.hasAudio || state.voiceCleanupClipApplied) && Math.abs(audioEl.currentTime - srcVideo.currentTime) > 0.3) audioEl.currentTime = srcVideo.currentTime;
  // v0.15.3: audio graph + click sounds only need per-frame work while
  // playing; paused volume/mute edits call updateAudioTrackPlayback()
  // explicitly from their handlers.
  if (state.playing) { updateAudioTrackPlayback(); updateClickSoundsPreview(prevTime); }
  const dragging = !!(posDrag || canvas.classList.contains('ann-drag') || canvas.classList.contains('pos-drag'));
  if (Perf.shouldRender({
    hidden: document.hidden, exporting: state.exporting, dragging,
    playing: state.playing, dirty: previewDirty,
    lightweight: lightweight.lightweight, now, lastRenderAt: lastPreviewRenderAt,
  })) {
    const r0 = performance.now();
    render(state.time);
    perfCounters.renders++;
    perfCounters.lastRenderMs = performance.now() - r0;
    perfCounters.renderMsTotal += perfCounters.lastRenderMs;
    lastPreviewRenderAt = now;
    previewDirty = false;
  } else perfCounters.skipped++;
  // Playhead/time DOM: write only when the displayed value changes.
  const pct = ClipSegs.playheadFrac(state.clipSegments, state.trimStart, state.trimEnd,
    state.clipPlayIndex || 0, state.time, state.duration) * 100;
  if (loop._pct == null || Math.abs(pct - loop._pct) > 0.005) {
    loop._pct = pct;
    $('tlFill').style.width = pct + '%';
    $('tlHead').style.left = pct + '%';
    const ph = $('playheadLine'); if (ph) ph.style.left = pct + '%';
    followPlayhead();
  }
  const timeLabel = fmtTime(state.time);
  if (loop._timeLabel !== timeLabel) { loop._timeLabel = timeLabel; $('timeNow').textContent = timeLabel; }
  const tc = M.formatTimecode(state.time, M.FRAME_FPS);
  if ($('timecode') && loop._tc !== tc) { loop._tc = tc; $('timecode').textContent = tc; }
  const hitIdx = state.segments.findIndex((sg) => state.time >= sg.start && state.time <= sg.end);
  if (hitIdx !== loop._hitIdx) {
    loop._hitIdx = hitIdx;
    document.querySelectorAll('.tl-dot').forEach((d, i) => d.classList.toggle('hit', i === hitIdx));
  }
  if (state.captionSegments.length) {
    const segNow = Caps.captionAt(state.captionSegments, state.time - (state.captionOffsetMs || 0));
    const idx = segNow ? state.captionSegments.indexOf(segNow) : -1;
    if (idx !== loop._capIdx) {
      loop._capIdx = idx;
      document.querySelectorAll('.caption-seg').forEach((row, i) =>
        row.classList.toggle('active', i === idx));
    }
  }
  // NOTE: paintAllRanges() used to run here every frame (all sliders,
  // style writes at 60fps). Range fills now paint on input + sync.
  requestAnimationFrame(loop);
}

function play() {
  if (state.loopOn) {
    const r = effectiveLoopRange();
    if (state.time < r.start || state.time >= r.end - 30) seek(r.start);
  } else {
    const entry = currentClipEntry();
    if (!entry || state.time >= entry.end - 30 || state.time < entry.start) {
      const list = clipPlaylist();
      if (list.length) seek(list[0].start, 0);
    }
  }
  state.playing = true;
  document.body.classList.add('playing');
  setPlayIcon();
  if (state.mode === 'recorded') {
    const sp0 = currentSpeedAt(state.time);
    srcVideo.playbackRate = sp0; camVideo.playbackRate = sp0;
    audioEl.playbackRate = sp0; audioEl.preservesPitch = true; srcVideo.preservesPitch = true;
    srcVideo.play().catch(() => {}); if (state.hasCam) camVideo.play().catch(() => {});
    if (state.hasAudio || state.voiceCleanupClipApplied) { audioEl.currentTime = srcVideo.currentTime; audioEl.play().catch(() => {}); }
  }
  seekAudioTracks();
}
function pause() {
  state.playing = false;
  document.body.classList.remove('playing');
  setPlayIcon();
  if (state.mode === 'recorded') { srcVideo.pause(); camVideo.pause(); if (state.hasAudio) audioEl.pause(); }
  musicEl.pause(); voiceEl.pause(); voiceEls.forEach((el) => el.pause());
}
function seek(ms, entryIndex) {
  markPreviewDirty();
  state.time = Math.max(0, Math.min(state.duration, ms));
  state.clipPlayIndex = entryIndex != null ? entryIndex
    : ClipSegs.entryIndexAt(state.clipSegments, state.trimStart, state.trimEnd, state.time);
  if ($('timecode')) $('timecode').textContent = M.formatTimecode(state.time, M.FRAME_FPS);
  if ($('timeNow')) $('timeNow').textContent = fmtTime(state.time);
  if (state.mode === 'recorded') {
    srcVideo.currentTime = state.time / 1000;
    if (state.hasCam) camVideo.currentTime = state.time / 1000;
    if (state.hasAudio || state.voiceCleanupClipApplied) audioEl.currentTime = state.time / 1000;
  }
  seekAudioTracks();
}
$('playBtn').addEventListener('click', () => (state.playing ? pause() : play()));
$('skipStart').addEventListener('click', () => seek(state.trimStart));
$('skipEnd').addEventListener('click', () => seek(state.trimEnd));
$('back10').addEventListener('click', () => seek(state.time - 10000));
$('fwd10').addEventListener('click', () => seek(state.time + 10000));
$('trimBtn').addEventListener('click', () => setStatus(`Trim ${fmtTime(state.trimStart)} to ${fmtTime(state.trimEnd)} — drag the white handles on the clip ends.`));
$('cropBtn').addEventListener('click', () => {
  const order = ['16:9', '9:16', '1:1'];
  const next = order[(order.indexOf(state.format) + 1) % order.length];
  document.querySelector(`[data-format="${next}"]`).click();
  setStatus(`Format ${next} — change it any time in Settings.`);
});
$('autoBtn').addEventListener('click', () => {
  state.zoomOn = !state.zoomOn;
  $('zoomOn').checked = state.zoomOn;
  $('autoBtn').classList.toggle('active', state.zoomOn);
  rebuildMotion();
  setStatus(state.zoomOn ? 'Auto zoom on clicks: on.' : 'Auto zoom on clicks: off.');
});
function isTypingTarget(e) {
  const el = (e && e.target) || document.activeElement;
  const ae = document.activeElement;
  const check = (n) => !!n && (/INPUT|TEXTAREA|SELECT/.test(n.tagName || '') || n.isContentEditable);
  return check(el) || check(ae);
}
document.addEventListener('keydown', (e) => {
  const typing = isTypingTarget(e);
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); saveProject(e.shiftKey); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyO' && !typing) { e.preventDefault(); openProject(); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyN' && !typing) { e.preventDefault(); newProject(); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !typing) {
    e.preventDefault(); e.shiftKey ? redoEdit() : undoEdit(); return;
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY' && !typing) { e.preventDefault(); redoEdit(); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD' && !typing) { e.preventDefault(); duplicateSelected(); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK' && !typing) { e.preventDefault(); splitSelected(); return; }
  if ((e.code === 'Delete' || e.code === 'Backspace') && !typing &&
      (state.selectedKind || state.clipSegments.length > 1)) {
    e.preventDefault(); deleteSelected(); return;
  }
  if (e.code === 'Escape') {
    if (state.previewFullscreen && !document.fullscreenElement) { toggleFullscreenPreview(false); return; }
    if (!$('reportSheet').classList.contains('hidden')) { closeReport(); return; }
    if (!$('helpSheet').classList.contains('hidden')) { closeHelp(); return; }
    if (!$('countdownOverlay').classList.contains('hidden')) { countdownCancelFlag = true; return; }
    if (!$('recordSheet').classList.contains('hidden')) { $('recordSheet').classList.add('hidden'); return; }
    if ($('exportSheet') && !$('exportSheet').classList.contains('hidden')) { closeExportDialog(); return; }
  }
  if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    frameStep((e.code === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1));
    return;
  }
  if (e.code === 'KeyL' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault(); toggleLoop(); return;
  }
  if (e.code === 'KeyF' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault(); toggleFullscreenPreview(); return;
  }
  if (e.key === '?' && !typing && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    $('helpSheet').classList.contains('hidden') ? openHelp() : closeHelp();
    return;
  }
  if (e.code === 'Space' && !typing && document.activeElement.tagName !== 'BUTTON') {
    e.preventDefault();
    state.playing ? pause() : play();
  }
});
// v0.15.2 playhead: drag-scrub ONLY by the playhead head (the white
// handle on the ruler). A plain click on the ruler/clip head still
// seeks + selects, but dragging anywhere else never moves the playhead.
function seekAtClientX(clientX, announce, light) {
  const rect = $('timeline').getBoundingClientRect();
  const frac = M.clamp((clientX - rect.left) / rect.width, 0, 1);
  const layout = ClipSegs.laneLayout(state.clipSegments, state.trimStart, state.trimEnd, state.duration);
  const entry = layout.find((x) => frac >= x.leftFrac && frac <= x.leftFrac + x.widthFrac) || layout[layout.length - 1];
  if (!entry) { seek(frac * state.duration); return; }
  const within = M.clamp((frac - entry.leftFrac) / Math.max(0.001, entry.widthFrac), 0, 1);
  const t = Math.round(entry.start + within * (entry.end - entry.start));
  const segChanged = state.selectedClipSeg !== entry.seg;
  selectClipSegment(entry.seg, false, light && !segChanged);
  seek(t, layout.indexOf(entry));
  if (announce) setStatus(`Playhead ${fmtTime(t)} in clip segment ${layout.indexOf(entry) + 1} — Split (Ctrl+K) cuts here. Drag the white playhead head to scrub.`);
  // Light (head scrub): no lane rebuild per frame unless segment changed.
  if (!light || segChanged) { renderClipBlocks(); updateTimelineActions(); }
}
$('timeline').addEventListener('pointerdown', (e) => {
  if (e.target.classList.contains('trim-handle') || e.target.closest('#clipBlocks') ||
      e.target.closest('#clipMuteBtn')) return;
  // Click (not drag) on the clip head/label seeks + selects. If the
  // pointer travels, it is NOT a scrub — playhead stays put.
  const x0 = e.clientX, y0 = e.clientY;
  const up = (uv) => {
    removeEventListener('pointerup', up);
    if (Math.hypot(uv.clientX - x0, uv.clientY - y0) <= 5) seekAtClientX(uv.clientX, false);
  };
  addEventListener('pointerup', up);
});
$('ruler').addEventListener('pointerdown', (e) => {
  if (e.target.closest('#playheadHandle')) return;
  const x0 = e.clientX, y0 = e.clientY;
  const up = (uv) => {
    removeEventListener('pointerup', up);
    if (Math.hypot(uv.clientX - x0, uv.clientY - y0) <= 5) seekAtClientX(uv.clientX, true);
  };
  addEventListener('pointerup', up);
});
if ($('playheadHandle')) $('playheadHandle').addEventListener('pointerdown', (e) => {
  e.preventDefault(); e.stopPropagation();
  const handle = $('playheadHandle');
  handle.classList.add('scrubbing');
  try { handle.setPointerCapture(e.pointerId); } catch (_) { /* older engines */ }
  let pending = null, rafId = 0;
  const applyMove = () => {
    rafId = 0;
    if (pending == null) return;
    const x = pending; pending = null;
    seekAtClientX(x, false, true);
  };
  const move = (ev) => {
    pending = ev.clientX;
    if (!rafId) rafId = requestAnimationFrame(applyMove);
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    handle.classList.remove('scrubbing');
    if (rafId) cancelAnimationFrame(rafId);
    if (pending != null) applyMove();
    setStatus(`Playhead ${fmtTime(state.time)} — Split (Ctrl+K) cuts here.`);
  };
  // Window listeners: the line is pointer-transparent, so captured
  // moves on the handle alone are unreliable.
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
});
// Add-track menu wiring
if ($('addTrackBtn')) $('addTrackBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('trackMenu');
  const opening = menu.classList.contains('hidden');
  menu.classList.toggle('hidden', !opening);
  if (opening) renderTrackMenu();
});
document.addEventListener('pointerdown', (e) => {
  const menu = $('trackMenu');
  if (menu && !menu.classList.contains('hidden') && !e.target.closest('.add-track-wrap')) {
    menu.classList.add('hidden');
  }
});
// ---------- icon rail + right panel ----------
document.querySelectorAll('.rail-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.rail-item').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.panel-page').forEach((p) =>
      p.classList.toggle('hidden', p.dataset.page !== btn.dataset.rail));
  });
});
document.querySelectorAll('[data-format]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-format]').forEach((b) => b.classList.toggle('sel', b === btn));
    state.format = btn.dataset.format;
    applyPreviewSize();
  });
});
// ---- background tabs: every tab is a real background kind (v0.6) ----
const BG_KIND_LABELS = {
  wallpaper: 'Wallpapers', animated: 'Animated backgrounds', solid: 'Solid colors',
  gradient: 'Gradients', none: 'No background', custom: 'Custom background',
};
function loadCustomBgImage() {
  state.bgCustomImage = Presets.normalizeCustomImage(state.bgCustomImage);
  if (!state.bgCustomImage) { customBgImage = null; return; }
  const img = new Image();
  img.onload = () => { customBgImage = img; };
  img.onerror = () => { customBgImage = null; };
  img.src = state.bgCustomImage;
}
function bgPresetsFor(kind) {
  if (kind === 'animated') return ANIM_BGS.map((c, i) => ({ i, css: `linear-gradient(135deg, ${c[0]}, ${c[1]} 55%, ${c[2]})`, sel: state.bgAnim === i, title: `Animated ${i + 1}` }));
  if (kind === 'solid') return SOLID_BGS.map((c, i) => ({ i, css: c, sel: state.bgSolid === i, title: `Solid ${c}` }));
  if (kind === 'gradient') return GRADIENT_BGS.map((c, i) => ({ i, css: `linear-gradient(135deg, ${c[0]}, ${c[1]})`, sel: state.bgGradient === i, title: `Gradient ${i + 1}` }));
  if (kind === 'none') return [{ i: 0, css: 'repeating-conic-gradient(#3a3a42 0% 25%, #232329 0% 50%) 0 0/14px 14px', sel: true, title: 'Transparent (no background)' }];
  if (kind === 'custom') return [{
    i: 0, sel: true, title: 'Custom background',
    css: Presets.normalizeCustomImage(state.bgCustomImage)
      ? `center/cover url("${state.bgCustomImage}")` : sHex(state.bgCustomColor, '#5b3df0'),
  }];
  return BGS.map((c, i) => ({ i, css: `linear-gradient(135deg, ${c[0]}, ${c[1]} 55%, ${c[2]})`, sel: state.bg === i, title: `Wallpaper ${i + 1}` }));
}
function applyBgPreset(kind, i) {
  state.bgKind = kind;
  if (kind === 'wallpaper') state.bg = i;
  else if (kind === 'animated') state.bgAnim = i;
  else if (kind === 'solid') state.bgSolid = i;
  else if (kind === 'gradient') state.bgGradient = i;
  if (kind !== 'none' && state.removeBg) { state.removeBg = false; $('removeBg').checked = false; }
  syncBgUI();
  setStatus(kind === 'none'
    ? 'Background removed — transparent frame (MP4 export may render it black).'
    : `${BG_KIND_LABELS[kind]} background applied — preview and export updated.`);
}
function syncBgUI() {
  document.querySelectorAll('[data-bg-tab]').forEach((b) =>
    b.classList.toggle('active', b.dataset.bgTab === state.bgKind));
  if ($('bgKindLabel')) $('bgKindLabel').textContent = BG_KIND_LABELS[state.bgKind] || 'Wallpapers';
  const custom = $('bgCustomControls');
  if (custom) custom.classList.toggle('hidden', state.bgKind !== 'custom');
  if ($('bgCustomColor')) $('bgCustomColor').value = state.bgCustomColor || '#5b3df0';
  if ($('bgCustomColorVal')) $('bgCustomColorVal').textContent = (state.bgCustomColor || '').toUpperCase();
  const grid = $('bgGrid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const p of bgPresetsFor(state.bgKind)) {
    const btn = document.createElement('button');
    btn.className = 'swatch' + (p.sel ? ' sel' : '');
    btn.dataset.bgIndex = p.i;
    btn.title = p.title;
    btn.style.background = p.css;
    btn.addEventListener('click', () => applyBgPreset(state.bgKind, p.i));
    grid.appendChild(btn);
  }
}
document.querySelectorAll('[data-bg-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const kind = btn.dataset.bgTab;
    state.bgKind = kind;
    if (kind !== 'none' && state.removeBg) { state.removeBg = false; $('removeBg').checked = false; }
    syncBgUI();
    setStatus(kind === 'custom'
      ? 'Custom background — pick a color or upload an image below.'
      : kind === 'none'
        ? 'No background — transparent frame (MP4 export may render it black).'
        : `${BG_KIND_LABELS[kind]} — tap a swatch to apply it.`);
  });
});
if ($('bgCustomColor')) $('bgCustomColor').addEventListener('input', (e) => {
  state.bgCustomColor = e.target.value;
  state.bgCustomImage = null; customBgImage = null;
  state.bgKind = 'custom';
  if (state.removeBg) { state.removeBg = false; $('removeBg').checked = false; }
  syncBgUI();
  setStatus(`Custom background color ${state.bgCustomColor.toUpperCase()} applied.`);
});
if ($('bgUploadBtn')) $('bgUploadBtn').addEventListener('click', () => $('bgUpload').click());
if ($('bgUpload')) $('bgUpload').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if (file.size > 9 * 1024 * 1024) {
    setStatus('That background image is too large (max 9 MB) — pick a smaller one.');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const validated = Presets.normalizeCustomImage(String(reader.result));
    if (!validated) {
      setStatus('That file is not a supported background image (PNG/JPEG/GIF/WebP/BMP/AVIF).');
      return;
    }
    state.bgCustomImage = validated;
    state.bgKind = 'custom';
    if (state.removeBg) { state.removeBg = false; $('removeBg').checked = false; }
    loadCustomBgImage();
    syncBgUI();
    setStatus(`Custom image background applied (${file.name}).`);
  };
  reader.readAsDataURL(file);
});
syncBgUI();

// Frame sliders (Padding / Radius / Background Blur / Shadow) + resets.
function wireFrameSlider(id, valId, key, fmt) {
  $(id).addEventListener('input', (e) => {
    state[key] = parseFloat(e.target.value);
    $(valId).textContent = fmt(state[key]);
  });
}
wireFrameSlider('paddingSlider', 'paddingVal', 'padding', (v) => `${Math.round(v)}%`);
wireFrameSlider('radiusSlider', 'radiusVal', 'radius', (v) => `${Math.round(v)}px`);
wireFrameSlider('blurSlider', 'blurVal', 'bgBlur', (v) => `${v.toFixed(1)}px`);
wireFrameSlider('shadowSlider', 'shadowVal', 'shadow', (v) => `${Math.round(v)}%`);
function resetFrame() {
  state.padding = 18; state.radius = 0; state.bgBlur = 0; state.shadow = 35;
  $('paddingSlider').value = 18; $('paddingVal').textContent = '18%';
  $('radiusSlider').value = 0; $('radiusVal').textContent = '0px';
  $('blurSlider').value = 0; $('blurVal').textContent = '0.0px';
  $('shadowSlider').value = 35; $('shadowVal').textContent = '35%';
  paintAllRanges();
}
$('frameReset').addEventListener('click', resetFrame);
$('bgReset').addEventListener('click', () => {
  state.bg = 0; state.bgKind = 'wallpaper'; state.bgAnim = 0; state.bgSolid = 0; state.bgGradient = 0;
  state.removeBg = false; $('removeBg').checked = false;
  syncBgUI();
  resetFrame();
  setStatus('Background reset to the default wallpaper and frame settings.');
});
$('removeBg').addEventListener('change', (e) => { state.removeBg = e.target.checked; });
$('zoomOn').addEventListener('change', (e) => { state.zoomOn = e.target.checked; $('autoBtn').classList.toggle('active', state.zoomOn); rebuildMotion(); });
$('zoomStrength').addEventListener('input', (e) => {
  state.zoomStrength = parseFloat(e.target.value);
  $('zoomStrengthVal').textContent = state.zoomStrength.toFixed(1) + '×';
  rebuildMotion();
});
document.querySelectorAll('[data-zoom-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-zoom-preset]').forEach((b) => b.classList.toggle('sel', b === btn));
    state.zoomStrength = parseFloat(btn.dataset.zoomPreset);
    $('zoomStrength').value = state.zoomStrength;
    $('zoomStrengthVal').textContent = state.zoomStrength.toFixed(1) + '×';
    paintAllRanges();
    rebuildMotion();
  });
});
$('cursorSmooth').addEventListener('change', (e) => { state.cursorSmooth = e.target.checked; setStatus(state.cursorSmooth ? 'Smooth cursor on.' : 'Smooth cursor off — raw cursor path.'); });
$('cursorShow').addEventListener('change', (e) => { state.cursorShow = e.target.checked; setStatus(state.cursorShow ? 'Cursor shown in preview and export.' : 'Cursor hidden in preview and export.'); });
$('faceOn').addEventListener('change', (e) => { state.faceOn = e.target.checked; setStatus(state.faceOn ? 'Face bubble on.' : 'Face bubble off.'); });
$('captionsOn').addEventListener('change', (e) => { state.captionsOn = e.target.checked; setStatus(state.captionsOn ? 'Captions on.' : 'Captions off.'); if (typeof updateCaptionPanel === 'function') updateCaptionPanel(); });
document.querySelectorAll('[data-export-kind]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.exportKind = btn.dataset.exportKind;
    syncExportOptUI();
  });
});
$('cursorSize').addEventListener('input', (e) => {
  state.cursorScale = parseFloat(e.target.value);
  $('cursorSizeVal').textContent = state.cursorScale.toFixed(1) + '×';
});
function applyVolume() {
  const v = state.voiceRecording ? 0 : (state.muted ? 0 : state.volume);
  srcVideo.volume = state.voiceCleanupClipApplied ? 0 : v; audioEl.volume = v;
  if ($('volumeVal')) $('volumeVal').textContent = Math.round(state.volume * 100) + '%';
  if ($('volumeSlider') && document.activeElement !== $('volumeSlider')) $('volumeSlider').value = state.volume;
  if ($('muteOn')) $('muteOn').checked = !!state.muted;
  updateAudioTrackPlayback();
}
$('volumeSlider').addEventListener('input', (e) => { state.volume = parseFloat(e.target.value); applyVolume(); syncAudioPanel(); });
$('muteOn').addEventListener('change', (e) => setClipMuted(e.target.checked, true));
if ($('clipMuteBtn')) $('clipMuteBtn').addEventListener('click', (e) => { e.stopPropagation(); setClipMuted(!state.muted, true); });
// Clip speed: always the whole clip, regardless of any segment selection.
document.querySelectorAll('[data-clip-speed]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const v = parseFloat(btn.dataset.clipSpeed);
    if (state.selectedKind === 'clip' && state.selectedClipSeg) {
      pushHistory();
      state.selectedClipSeg.speed = v;
      syncSpeedUI(); renderClipBlocks(); updateTrimUI();
      setStatus(`Clip segment speed ${v}× — only this segment. Export ${fmtTime(clipOutputDurationMs())}. Click elsewhere to go back to whole-clip speed.`);
      return;
    }
    state.speed = v;
    syncSpeedUI();
    rebuildMotion(); // clip label @ speed + export duration readout
    setStatus(state.speedSegments.length
      ? `Clip speed ${v}× for the whole clip · speed segments still override inside their blocks · export ${fmtTime(clipOutputDurationMs())}.`
      : `Clip speed ${v}× for the whole clip. Select a clip segment to speed only that part, or use "+ Speed segment".`);
  });
});
// Segment speed: only the selected segment, from its own editor.
document.querySelectorAll('[data-seg-speed]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const seg = state.selectedSpeedSeg;
    if (!seg) return;
    seg.speed = parseFloat(btn.dataset.segSpeed);
    syncSpeedUI(); renderSpeedBlocks(); updateTrimUI();
    setStatus(`Segment speed ${seg.speed}× (${fmtTime(seg.start)}–${fmtTime(seg.end)}) · clip stays ${state.speed}× · export ${fmtTime(clipOutputDurationMs())}.`);
  });
});
function applySegSpeedTiming() {
  const seg = state.selectedSpeedSeg;
  if (!seg) return;
  const a = parseFloat($('segSpeedStart').value) * 1000;
  const b = parseFloat($('segSpeedEnd').value) * 1000;
  if (!isFinite(a) || !isFinite(b)) { syncSpeedUI(); return; }
  let next = M.clampBlock(a, b, state.duration, 300);
  const nb = state.speedSegments.filter((x) => x !== seg).map((x) => ({ start: x.start, end: x.end }));
  next = M.clampBlockAgainstNeighbors(next, { start: seg.start, end: seg.end }, nb, state.duration,
    Math.abs(a - seg.start) > Math.abs(b - seg.end) ? 'left' : 'right', 60, 300);
  seg.start = Math.round(next.start); seg.end = Math.round(next.end);
  syncSpeedUI(); renderSpeedBlocks(); updateTrimUI();
  setStatus(`Speed segment ${fmtSpeed(seg.speed)}× · ${fmtTime(seg.start)} to ${fmtTime(seg.end)} · export ${fmtTime(clipOutputDurationMs())}.`);
}
if ($('segSpeedStart')) $('segSpeedStart').addEventListener('change', applySegSpeedTiming);
if ($('segSpeedEnd')) $('segSpeedEnd').addEventListener('change', applySegSpeedTiming);
if ($('segSpeedDelete')) $('segSpeedDelete').addEventListener('click', () => {
  if (state.selectedKind === 'speed' && state.selectedSpeedSeg) deleteSelected();
});
if ($('segSpeedClose')) $('segSpeedClose').addEventListener('click', () => {
  state.selectedSpeedSeg = null;
  if (state.selectedKind === 'speed') state.selectedKind = null;
  renderSpeedBlocks(); updateTimelineActions();
  setStatus('Segment editor closed. Click a teal speed block to edit it again.');
});
$('addSpeedBtn').addEventListener('click', () => {
  pushHistory();
  const start = Math.round(M.clamp(state.time, state.trimStart, Math.max(state.trimStart, state.trimEnd - 500)));
  // Start opposite the clip speed so the effect is visible immediately:
  // fast clip -> slow-mo segment, slow/normal clip -> fast segment.
  const segSpeed = state.speed > 1 ? 0.5 : 2;
  const seg = { id: ++speedSegSeq, start, end: Math.round(Math.min(state.trimEnd, start + 2000)), speed: segSpeed };
  state.speedSegments.push(seg);
  state.selectedSpeedSeg = seg; state.selectedKind = 'speed';
  syncSpeedUI(); renderSpeedBlocks(); updateTrimUI(); updateTimelineActions();
  setStatus(`Speed segment ${fmtSpeed(seg.speed)}× added ${fmtTime(seg.start)} to ${fmtTime(seg.end)} — set its speed in the segment editor, drag the block to move it. Clip stays ${state.speed}×.`);
});
// Preview zoom: view-only scale of the stage (never affects export).
if ($('previewZoom')) $('previewZoom').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  $('previewZoomVal').textContent = Math.round(v) + '%';
  canvas.style.transform = v === 100 ? '' : `scale(${v / 100})`;
});
$('rippleOn').addEventListener('change', (e) => { state.rippleOn = e.target.checked; setStatus(state.rippleOn ? 'Click ripple on.' : 'Click ripple off.'); });
$('highlightOn').addEventListener('change', (e) => { state.highlightOn = e.target.checked; setStatus(state.highlightOn ? 'Cursor highlight ring on.' : 'Cursor highlight ring off.'); });
$('trailOn').addEventListener('change', (e) => { state.trailOn = e.target.checked; setStatus(state.trailOn ? 'Motion trail on.' : 'Motion trail off.'); });
// v0.12 cursor polish controls
document.querySelectorAll('[data-cursor-style]').forEach((b) => b.addEventListener('click', () => {
  state.cursorStyle = b.dataset.cursorStyle; syncAllControls();
  setStatus(`Cursor style: ${state.cursorStyle}. Applies to Glide's drawn cursor in preview and export.`);
}));
if ($('cursorAutoHide')) $('cursorAutoHide').addEventListener('change', (e) => {
  state.cursorAutoHide = e.target.checked;
  setStatus(state.cursorAutoHide ? `Cursor auto-hides after ${(state.cursorHideDelayMs / 1000).toFixed(1)}s still.` : 'Cursor auto-hide off.');
});
if ($('cursorHideDelay')) $('cursorHideDelay').addEventListener('input', (e) => {
  state.cursorHideDelayMs = Math.round(parseFloat(e.target.value) * 1000);
  $('cursorHideDelayVal').textContent = (state.cursorHideDelayMs / 1000).toFixed(1) + 's';
});
if ($('clickSoundOn')) $('clickSoundOn').addEventListener('change', (e) => {
  state.clickSoundOn = e.target.checked;
  setStatus(state.clickSoundOn ? 'Click sounds on — preview and video export.' : 'Click sounds off.');
  if (state.clickSoundOn) playClickSoundNow();
});
document.querySelectorAll('[data-click-sound-style]').forEach((b) => b.addEventListener('click', () => {
  state.clickSoundStyle = b.dataset.clickSoundStyle; syncAllControls();
  setStatus(`Click sound: ${state.clickSoundStyle}.`);
  if (state.clickSoundOn) playClickSoundNow();
}));
if ($('clickSoundVolume')) $('clickSoundVolume').addEventListener('input', (e) => {
  state.clickSoundVolume = parseFloat(e.target.value);
  $('clickSoundVolumeVal').textContent = Math.round(state.clickSoundVolume * 100) + '%';
});
$('selZoomStrength').addEventListener('input', (e) => {
  const seg = state.selectedZoom; if (!seg) return;
  const v = parseFloat(e.target.value);
  seg.clicks.forEach((c) => { c.zoomOverride = v; });
  if ($('selZoomNum')) $('selZoomNum').value = v.toFixed(2);
  const first = seg.clicks[0];
  rebuildMotion();
  state.selectedZoom = state.segments.find((x) => x.clicks.includes(first)) || null;
  syncSelZoomSlider(); renderZoomList(); renderZoomBlocks();
});

function applySelZoomStrength(v) {
  const seg = state.selectedZoom; if (!seg || !isFinite(v)) return;
  v = M.clamp(v, 1.3, 3);
  seg.clicks.forEach((c) => { c.zoomOverride = v; });
  const first = seg.clicks[0];
  rebuildMotion();
  state.selectedZoom = state.segments.find((x) => x.clicks.includes(first)) || null;
  syncSelZoomSlider(); renderZoomList(); renderZoomBlocks(); updateTimelineActions();
}
$('selZoomNum').addEventListener('change', (e) => applySelZoomStrength(parseFloat(e.target.value)));
function applySelZoomTiming() {
  const seg = state.selectedZoom; if (!seg) return;
  const startMs = parseFloat($('selZoomStart').value) * 1000;
  const endMs = parseFloat($('selZoomEnd').value) * 1000;
  if (!isFinite(startMs) || !isFinite(endMs)) { syncSelZoomSlider(); return; }
  const first = seg.clicks[0], last = seg.clicks[seg.clicks.length - 1];
  const nb = state.segments.filter((x) => x !== seg).map((x) => ({ start: x.start, end: x.end }));
  const clampedStart = M.clampBlockAgainstNeighbors(
    { start: startMs, end: seg.end }, { start: seg.start, end: seg.end }, nb, state.duration, 'left', 60, 300);
  const clampedEnd = M.clampBlockAgainstNeighbors(
    { start: clampedStart.start, end: endMs }, { start: seg.start, end: seg.end }, nb, state.duration, 'right', 60, 300);
  pinZoomGroup(seg);
  first.leadMs = Math.round(M.clamp(first.t - clampedStart.start, 150, 3500));
  last.holdEndMs = Math.round(M.clamp(clampedEnd.end - 1400, 0, state.duration));
  rebuildMotion();
  state.selectedZoom = state.segments.find((x) => x.clicks.includes(first)) || null;
  syncSelZoomSlider(); renderZoomList(); renderZoomBlocks();
  setStatus(`Zoom timing ${fmtTime(state.selectedZoom ? state.selectedZoom.start : startMs)} to ${fmtTime(state.selectedZoom ? state.selectedZoom.end : endMs)}.`);
}
$('selZoomStart').addEventListener('change', applySelZoomTiming);
$('selZoomEnd').addEventListener('change', applySelZoomTiming);
function applySelZoomFocus(fx, fy) {
  const seg = state.selectedZoom; if (!seg) return;
  seg.clicks.forEach((c) => {
    if (fx != null && isFinite(fx)) c.focusX = M.clamp(fx, 0, 1);
    if (fy != null && isFinite(fy)) c.focusY = M.clamp(fy, 0, 1);
  });
  const first = seg.clicks[0];
  rebuildMotion();
  state.selectedZoom = state.segments.find((x) => x.clicks.includes(first)) || null;
  syncSelZoomSlider(); renderZoomBlocks();
}
$('selZoomFocusX').addEventListener('change', (e) => applySelZoomFocus(parseFloat(e.target.value) / 100, null));
$('selZoomFocusY').addEventListener('change', (e) => applySelZoomFocus(null, parseFloat(e.target.value) / 100));
$('selZoomFocusXRange').addEventListener('input', (e) => applySelZoomFocus(parseFloat(e.target.value) / 100, null));
$('selZoomFocusYRange').addEventListener('input', (e) => applySelZoomFocus(null, parseFloat(e.target.value) / 100));
$('selZoomToggle').addEventListener('click', () => {
  const seg = state.selectedZoom; if (!seg) return;
  pushHistory();
  seg.clicks.forEach((c) => { c.disabled = !seg.disabled; });
  rebuildMotion();
  state.selectedZoom = state.segments.find((x) => x.clicks.includes(seg.clicks[0])) || null;
  syncSelZoomSlider(); renderZoomList(); renderZoomBlocks(); updateTimelineActions();
  setStatus(seg.disabled ? 'Zoom enabled.' : 'Zoom disabled — block stays, export will not zoom there.');
});
$('selZoomDup').addEventListener('click', () => duplicateZoomSeg(state.selectedZoom));
$('selZoomDel').addEventListener('click', () => deleteZoomSeg(state.selectedZoom));
$('splitCamSegBtn').addEventListener('click', () => {
  if (!state.selectedCamSeg) {
    state.selectedCamSeg = state.cameraSegments.find((x) => state.time >= x.start && state.time < x.end) || null;
    state.selectedKind = state.selectedCamSeg ? 'camera' : state.selectedKind;
  }
  splitSelected();
});
// Timeline toolbar + header undo/redo + reset
$('resetTimelineBtn').addEventListener('click', resetTimeline);
$('snapToggle').addEventListener('click', () => {
  state.snapOn = !state.snapOn; updateTimelineActions();
  setStatus(state.snapOn ? 'Snap on: drags snap to playhead, clicks and block edges.' : 'Snap off: drags are free.');
});
$('dupBtn').addEventListener('click', duplicateSelected);
$('splitBtn').addEventListener('click', splitSelected);
$('delBtn').addEventListener('click', deleteSelected);
$('hdrUndo').addEventListener('click', undoEdit);
$('hdrRedo').addEventListener('click', redoEdit);
function applyTrimNumeric() {
  const a = parseFloat($('trimInNum').value) * 1000, b = parseFloat($('trimOutNum').value) * 1000;
  if (!isFinite(a) || !isFinite(b)) { updateTrimUI(); return; }
  pushHistory();
  const next = M.clampTrim(a, b, state.duration, 'end');
  state.trimStart = next.start; state.trimEnd = next.end;
  updateTrimUI(); seek(state.trimStart);
  setStatus(`Trim ${fmtTime(state.trimStart)} to ${fmtTime(state.trimEnd)} · export ${fmtTime(clipOutputDurationMs())}.`);
}
$('trimInNum').addEventListener('change', applyTrimNumeric);
$('trimOutNum').addEventListener('change', applyTrimNumeric);
// Click preview to set selected zoom focus (inverse of render geometry).
canvas.addEventListener('pointerdown', (e) => {
  if (annotationAtPoint(e)) return; // annotation drag handles this click
  const pp = annotationPoint(e);
  if (lastCaptionRect && pp.nx >= lastCaptionRect.x && pp.nx <= lastCaptionRect.x + lastCaptionRect.w &&
      pp.ny >= lastCaptionRect.y && pp.ny <= lastCaptionRect.y + lastCaptionRect.h) return;
  if (lastCamBubble && Math.hypot((pp.nx - lastCamBubble.cx) * canvas.width, (pp.ny - lastCamBubble.cy) * canvas.height) <
      lastCamBubble.r * Math.min(canvas.width, canvas.height) * 1.25) return;
  const seg = state.selectedZoom;
  if (!seg || state.selectedKind !== 'zoom' || state.exporting || document.fullscreenElement || state.previewFullscreen) return;
  const rect = canvas.getBoundingClientRect();
  const px = (e.clientX - rect.left) / rect.width * canvas.width;
  const py = (e.clientY - rect.top) / rect.height * canvas.height;
  const W = canvas.width, H = canvas.height;
  const pad = Math.round(Math.min(W, H) * (state.padding / 100) * 0.5);
  const availW = W - pad * 2, availH = H - pad * 2;
  const srcAspect = state.srcW / state.srcH;
  let vw = availW, vh = vw / srcAspect;
  if (vh > availH) { vh = availH; vw = vh * srcAspect; }
  const vx = (W - vw) / 2, vy = (H - vh) / 2;
  if (px < vx || px > vx + vw || py < vy || py > vy + vh) return;
  const zoom = M.zoomAt(state.segments, state.time);
  const crop = M.cropRect(zoom, srcAspect, vw / vh);
  const fx = crop.x + ((px - vx) / vw) * crop.w;
  const fy = crop.y + ((py - vy) / vh) * crop.h;
  pushHistory();
  applySelZoomFocus(fx, fy);
  setStatus(`Zoom focus set to ${Math.round(fx * 100)}%, ${Math.round(fy * 100)}% — preview and export updated.`);
});
// Generic history for panel controls: snapshot on grab/focus, push on change.
(function wireControlHistory() {
  let pending = null;
  document.addEventListener('pointerdown', (e) => {
    if (e.target.matches('#panel input, #panel button.chip, #speedBar .speed-chip, #speedBar .seg-speed-chip, #speedBar input, #previewTools .tool-btn')) {
      pending = snapshotState();
    }
  }, true);
  document.addEventListener('focusin', (e) => {
    if (e.target.matches('#panel input, #speedBar input')) pending = snapshotState();
  }, true);
  document.addEventListener('change', (e) => {
    if (pending && e.target.matches('#panel input, #speedBar input')) {
      if (!M.snapshotsEqual(pending, snapshotState(), ['selZoomT','selSpeedId','selCamId','selAnnId','selectedKind'])) {
        undoStack.push(pending); if (undoStack.length > 60) undoStack.shift();
        redoStack.length = 0; updateHistoryButtons();
      }
      pending = null;
    }
  }, true);
  document.addEventListener('click', (e) => {
    if (pending && e.target.closest('#panel button.chip, #speedBar .speed-chip, #speedBar .seg-speed-chip')) {
      // chip handlers already ran (bubble after capture-registered pending);
      // compare now and push the pre-click snapshot if anything changed.
      setTimeout(() => {
        if (pending && !M.snapshotsEqual(pending, snapshotState(), ['selZoomT','selSpeedId','selCamId','selAnnId','selectedKind'])) {
          undoStack.push(pending); if (undoStack.length > 60) undoStack.shift();
          redoStack.length = 0; updateHistoryButtons();
        }
        pending = null;
      }, 0);
    }
  }, true);
})();
$('camSize').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  if (state.selectedCamSeg) state.selectedCamSeg.camScale = v; else state.camScale = v;
  $('camSizeVal').textContent = v.toFixed(2).replace(/0$/, '') + '×';
});
document.querySelectorAll('[data-cam-corner]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-cam-corner]').forEach((b) => b.classList.toggle('sel', b === btn));
    if (state.selectedCamSeg) { state.selectedCamSeg.camCorner = btn.dataset.camCorner; state.selectedCamSeg.camPosition = null; }
    else { state.camCorner = btn.dataset.camCorner; state.camPosition = null; }
    syncCamPosControls();
    setStatus(`Camera bubble corner: ${btn.textContent.trim()}${state.selectedCamSeg ? ' (selected segment)' : ''}.`);
  });
});
$('addCamSegBtn').addEventListener('click', () => {
  pushHistory();
  const start = Math.round(M.clamp(state.time, 0, Math.max(0, state.duration - 500)));
  const seg = { id: ++camSegSeq, start, end: Math.round(Math.min(state.duration, start + 3000)), enabled: true };
  if (state.selectedCamSeg) { seg.camScale = state.selectedCamSeg.camScale; seg.camCorner = state.selectedCamSeg.camCorner; seg.camPosition = state.selectedCamSeg.camPosition || null; }
  state.cameraSegments.push(seg);
  state.selectedCamSeg = seg; state.selectedKind = 'camera';
  renderCameraBlocks(); renderCamSegList(); syncCamControls(); updateTimelineActions();
  setStatus(`Camera segment added ${fmtTime(seg.start)} to ${fmtTime(seg.end)} — drag on the camera track, toggle in the list.`);
});


// v0.10 annotate + styles panel wiring
$('addAnnText').addEventListener('click', () => addAnnotation('text'));
$('addAnnArrow').addEventListener('click', () => addAnnotation('arrow'));
$('addAnnBlur').addEventListener('click', () => addAnnotation('blur'));
$('annText').addEventListener('input', (e) => {
  const a = state.selectedAnnotation; if (!a) return;
  a.text = e.target.value.slice(0, 120);
  renderAnnotationBlocks(); renderAnnList();
});
$('annFontSize').addEventListener('input', (e) => {
  const a = state.selectedAnnotation; if (!a) return;
  a.fontSize = parseInt(e.target.value, 10);
  $('annFontVal').textContent = a.fontSize + 'px';
});
$('annBg').addEventListener('change', (e) => {
  const a = state.selectedAnnotation; if (!a) return;
  a.bg = e.target.checked;
  setStatus(a.bg ? 'Text background pill on.' : 'Text background pill off — text floats with a shadow.');
});
$('annWidth').addEventListener('input', (e) => {
  const a = state.selectedAnnotation; if (!a) return;
  a.width = parseInt(e.target.value, 10);
  $('annWidthVal').textContent = a.width + 'px';
});
document.querySelectorAll('[data-ann-dir]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const a = state.selectedAnnotation; if (!a) return;
    Ann.applyDirection(a, btn.dataset.annDir);
    syncAnnEditor();
    setStatus(`Arrow pointing ${btn.title.toLowerCase()} — drag its endpoints on the preview to fine-tune.`);
  });
});
$('annBlur').addEventListener('input', (e) => {
  const a = state.selectedAnnotation; if (!a) return;
  a.blur = parseInt(e.target.value, 10);
  $('annBlurVal').textContent = a.blur + 'px';
});
document.querySelectorAll('[data-ann-blur-style]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const a = state.selectedAnnotation; if (!a) return;
    a.blurStyle = btn.dataset.annBlurStyle;
    renderAnnotationBlocks(); renderAnnList(); syncAnnEditor();
    setStatus(a.blurStyle === 'mosaic' ? 'Mosaic privacy mask — pixelated blocks hide the area.' : 'Blur privacy mask — frosted glass hides the area.');
  });
});
document.querySelectorAll('[data-ann-shape]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const a = state.selectedAnnotation; if (!a) return;
    a.shape = btn.dataset.annShape;
    syncAnnEditor();
    setStatus(`Mask shape: ${a.shape}.`);
  });
});
$('annColor').addEventListener('input', (e) => {
  const a = state.selectedAnnotation; if (!a) return;
  a.color = e.target.value;
  $('annColorVal').textContent = a.color.toUpperCase();
});
document.querySelectorAll('[data-ann-entry]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const a = state.selectedAnnotation; if (!a) return;
    a.entry = btn.dataset.annEntry;
    renderAnnList(); syncAnnEditor();
    seek(a.start);
    setStatus(a.entry === 'none' ? 'Entry animation off.' : `${a.entry === 'pop' ? 'Pop' : 'Fade'} entry — replaying from its start so you can see it.`);
  });
});
$('annStart').addEventListener('change', applyAnnTiming);
$('annEnd').addEventListener('change', applyAnnTiming);
$('annEnabled').addEventListener('change', (e) => {
  const a = state.selectedAnnotation; if (!a) return;
  a.enabled = e.target.checked;
  renderAnnotationBlocks(); renderAnnList(); syncAnnEditor();
  setStatus(`${Ann.label(a)} ${a.enabled ? 'enabled' : 'disabled — block stays, export skips it'}.`);
});
$('annDup').addEventListener('click', () => duplicateAnnotation(state.selectedAnnotation));
$('annDel').addEventListener('click', () => deleteAnnotation(state.selectedAnnotation));
$('presetSave').addEventListener('click', saveCurrentPreset);
$('presetName').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveCurrentPreset(); });

$('hdrFolder').addEventListener('click', () => openExportsFolder());
$('hdrHelp').addEventListener('click', openHelp);
$('railHelp').addEventListener('click', openHelp);
$('helpClose').addEventListener('click', closeHelp);
$('helpSheet').addEventListener('click', (e) => { if (e.target === $('helpSheet')) closeHelp(); });
$('hdrReport').addEventListener('click', openReport);
$('helpReport').addEventListener('click', openReport);
$('settingsReport').addEventListener('click', openReport);
$('reportCancel').addEventListener('click', closeReport);
$('reportSend').addEventListener('click', sendReport);
$('reportCopy').addEventListener('click', copyReportText);
$('reportSheet').addEventListener('click', (e) => { if (e.target === $('reportSheet')) closeReport(); });
$('countdownCancel').addEventListener('click', () => { countdownCancelFlag = true; });
$('hdrPanel').addEventListener('click', () => {
  const panel = $('panel'), rail = $('rail');
  const hide = panel.style.display !== 'none';
  panel.style.display = hide ? 'none' : '';
  rail.style.display = hide ? 'none' : '';
  document.querySelector('main').style.gridTemplateColumns = hide ? 'minmax(0,1fr)' : '';
});
let manualZoomSeq = 0;
$('addZoomBtn').addEventListener('click', () => {
  pushHistory();
  const pos = M.cursorAt(state.samplesSmooth.length ? state.samplesSmooth : state.samplesRaw, state.time) || { x: 0.5, y: 0.5 };
  state.manualZooms.push({
    id: ++manualZoomSeq, t: Math.round(state.time), x: pos.x, y: pos.y,
    manual: true, zoomGroup: `user-${Date.now()}-${++zoomGroupSeq}`, zoomOverride: state.zoomStrength,
  });
  state.zoomOn = true; $('zoomOn').checked = true;
  rebuildMotion();
  const added = state.segments.find((x) => x.clicks.some((c) => c.manual && c.t === Math.round(state.time)));
  if (added) selectZoom(added, false);
  setStatus(`Manual zoom added at ${fmtTime(state.time)} — drag the block or its strength slider; delete it in the Zoom list.`);
});

// Trim handles: drag either end; playback/export respect the range.
// v0.15.2: rAF-coalesced, cached snap points/tip rects, light UI update
// during the drag (handles + shades only), full rebuild on drop.
[['trimStart', 'start'], ['trimEnd', 'end']].forEach(([id, which]) => {
  $(id).addEventListener('pointerdown', (e) => {
    e.stopPropagation(); e.preventDefault();
    const rect = $('timeline').getBoundingClientRect();
    const tipCache = { tracksRect: $('tracks').getBoundingClientRect(), trackRect: rect };
    const snapPts = state.snapOn ? snapPoints() : null;
    let trimMoved = false, pending = null, rafId = 0;
    const applyMove = () => {
      rafId = 0;
      if (!pending) return;
      const ev = pending; pending = null;
      let t = ((ev.clientX - rect.left) / rect.width) * state.duration;
      if (snapPts) t = M.snapTime(t, snapPts, (9 / rect.width) * state.duration);
      const next = which === 'start'
        ? M.clampTrim(t, state.trimEnd, state.duration, 'start')
        : M.clampTrim(state.trimStart, t, state.duration, 'end');
      state.trimStart = next.start; state.trimEnd = next.end;
      updateTrimUI(true);
      seek(which === 'start' ? state.trimStart : state.trimEnd);
      showDragTip($('timeline'), ev.clientX,
        `Trim ${fmtTime(state.trimStart)} – ${fmtTime(state.trimEnd)} · export ${fmtTime(clipOutputDurationMs())}`, tipCache);
    };
    const move = (ev) => {
      if (!trimMoved) { trimMoved = true; pushHistory(); }
      pending = { clientX: ev.clientX, clientY: ev.clientY };
      if (!rafId) rafId = requestAnimationFrame(applyMove);
    };
    const up = () => {
      hideDragTip();
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      if (rafId) cancelAnimationFrame(rafId);
      if (pending) applyMove();
      updateTrimUI();
      setStatus(`Trim ${fmtTime(state.trimStart)} to ${fmtTime(state.trimEnd)} · export will be ${fmtTime(clipOutputDurationMs())}.`);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
});

// Audio waveform strip under the timeline (only when the recording has audio).
async function loadWaveform(blob) {
  const wave = $('waveform');
  if (!blob) { state.voicePeaks = []; wave.classList.add('hidden'); return; }
  // Decoding a huge import just for peaks can spike RAM on low-end PCs.
  if (lightweight.lightweight && blob.size > 80 * 1024 * 1024) {
    state.voicePeaks = []; wave.classList.add('hidden'); return;
  }
  let actx = null;
  try {
    const buf = await blob.arrayBuffer();
    actx = new (window.AudioContext || window.webkitAudioContext)();
    const decoded = await actx.decodeAudioData(buf.slice(0));
    const ch = decoded.getChannelData(0);
    const peaks = M.waveformPeaks(ch, 220);
    state.voicePeaks = peaks;
    const dpr = window.devicePixelRatio || 1;
    wave.width = 880 * dpr; wave.height = 30 * dpr;
    const c = wave.getContext('2d');
    c.scale(dpr, dpr);
    c.fillStyle = '#3b82f6';
    const bw = 880 / peaks.length;
    peaks.forEach((p, i) => {
      const h = Math.max(1.5, p * 28);
      c.fillRect(i * bw, (30 - h) / 2, Math.max(1, bw - 1.4), h);
    });
    wave.classList.remove('hidden');
  } catch (_) { wave.classList.add('hidden'); }
  finally { if (actx) actx.close().catch(() => {}); }
}


// ---------- v0.7: exports folder, drag & drop import, fullscreen ----------
async function openExportsFolder() {
  if (!window.glideAPI.openExportsFolder) {
    setStatus('Exports folder is available in the desktop app.');
    return null;
  }
  setStatus('Opening exports folder…');
  const res = await window.glideAPI.openExportsFolder().catch((e) => ({ ok: false, error: e.message }));
  if (res && res.path) state.exportsFolderPath = res.path;
  setStatus(res && res.ok
    ? `Opened exports folder: ${res.path}`
    : `Could not open exports folder${res && res.path ? ` (${res.path})` : ''}${res && res.error ? `: ${res.error}` : ''}`);
  return res;
}

// Fullscreen preview (v0.7.2): element requestFullscreen() on the stage
// was unreliable in this frameless Electron window on Windows (rejected /
// no-op), so the window itself goes fullscreen via main-process IPC and
// the renderer switches to a CSS mode that hides header/panels/timeline
// and fills the window with the preview. Element fullscreen is only a
// fallback if the IPC route is unavailable, and failures always surface
// in the status line — never silent.
function applyPreviewFullscreen(on) {
  state.previewFullscreen = !!on;
  setTimeout(applyPreviewSize, 60);
  document.body.classList.toggle('fs-preview', !!on);
  if ($('fullscreenBtn')) {
    $('fullscreenBtn').title = on ? 'Exit fullscreen preview (Esc)' : 'Fullscreen preview (F)';
  }
  if (on) setStatus('Fullscreen preview — click or Space to play/pause, Esc or F to exit.');
  return state.previewFullscreen;
}
async function toggleFullscreenPreview(force) {
  const target = typeof force === 'boolean' ? force : !state.previewFullscreen;
  let ipcError = null;
  if (window.glideAPI && window.glideAPI.winSetFullscreen) {
    const res = await window.glideAPI.winSetFullscreen(target)
      .catch((e) => ({ ok: false, error: e.message }));
    if (res && res.ok) { applyPreviewFullscreen(target); return true; }
    ipcError = (res && res.error) || 'window fullscreen refused';
  }
  // Fallback: element fullscreen on the preview stage.
  try {
    if (target) await $('stageWrap').requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
    applyPreviewFullscreen(target);
    return true;
  } catch (e) {
    if (target) applyPreviewFullscreen(false);
    setStatus(`Fullscreen preview unavailable: ${ipcError || e.message}`);
    return false;
  }
}
if ($('fullscreenBtn')) $('fullscreenBtn').addEventListener('click', () => toggleFullscreenPreview());
document.addEventListener('fullscreenchange', () => {
  // Element-fullscreen fallback path (incl. Esc exit) syncs the CSS mode.
  applyPreviewFullscreen(!!document.fullscreenElement);
});
// In fullscreen, clicking the preview toggles playback (zoom focus-picking
// stays in the editor).
canvas.addEventListener('click', () => {
  if ((state.previewFullscreen || document.fullscreenElement) && !state.exporting) {
    state.playing ? pause() : play();
  }
});

// Recording overlay pill (v0.7.2): separate always-on-top window shown by
// the main process with content protection, so it is excluded from both
// native DXGI and Chromium capture. Shown once capture actually starts
// (after the countdown), hidden on stop.
function showRecordingOverlay(micOn) {
  if (!window.glideAPI || !window.glideAPI.overlayShow) return;
  window.glideAPI.overlayShow({ startedAt: recStartEpoch || Date.now(), micOn: !!micOn })
    .then((res) => {
      if (res && res.hidden) return; // Linux: pill deliberately hidden, status already explains
      if (res && !res.ok) setStatus(`Recording — overlay unavailable (${res.error || 'unknown'}), Ctrl+Shift+S stops.`);
      else if (res && res.protected === false) setStatus(`Recording — WARNING: overlay capture-exclusion unverified (affinity ${res.affinity})${res.freezeFallback ? ', native helper is freezing the overlay region instead' : ''}. Ctrl+Shift+S stops.`);
    })
    .catch(() => {});
}
function hideRecordingOverlay() {
  if (window.glideAPI && window.glideAPI.overlayHide) {
    window.glideAPI.overlayHide().catch(() => {});
  }
}

const VIDEO_EXTS = ['mp4', 'webm', 'mov', 'm4v'];
function isVideoFile(file) {
  if (!file) return false;
  const ext = (file.name || '').split('.').pop().toLowerCase();
  return VIDEO_EXTS.includes(ext) || (file.type || '').startsWith('video/');
}
let importedObjectUrl = null;
function probeVideo(url) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true; v.playsInline = true;
    const timer = setTimeout(() => { cleanup(); reject(new Error('timed out reading the video')); }, 20000);
    const cleanup = () => { clearTimeout(timer); v.removeAttribute('src'); v.load(); };
    const done = () => {
      const durationMs = Math.round(v.duration * 1000);
      const width = v.videoWidth, height = v.videoHeight;
      cleanup();
      if (!isFinite(durationMs) || durationMs <= 0 || !width || !height) {
        reject(new Error('could not read duration/size'));
      } else resolve({ durationMs, width, height });
    };
    v.addEventListener('loadedmetadata', () => {
      if (isFinite(v.duration) && v.duration > 0) done();
      else {
        // Some WebM files report Infinity until seeked near the end.
        v.addEventListener('durationchange', () => { if (isFinite(v.duration)) done(); }, { once: true });
        try { v.currentTime = 1e7; } catch (_) { done(); }
      }
    });
    v.addEventListener('error', () => {
      cleanup();
      reject(new Error('this codec could not be decoded (MOV/HEVC files sometimes cannot)'));
    });
    v.src = url;
  });
}

async function importVideoFile(file, extraCount) {
  if (!isVideoFile(file)) {
    setStatus(`“${file ? file.name : 'That file'}” is not a video — drop an MP4, WebM or MOV file to edit it.`);
    return false;
  }
  if (state.exporting) { setStatus('Wait for the export to finish before importing a video.'); return false; }
  pendingAreaClip = null; state.areaClip = null;
  if (typeof recorder !== 'undefined' && recorder && recorder.state === 'recording') {
    setStatus('Stop the recording before importing a video.');
    return false;
  }
  setStatus(`Importing ${file.name}…`);
  const url = URL.createObjectURL(file);
  let meta;
  try {
    meta = await probeVideo(url);
  } catch (e) {
    URL.revokeObjectURL(url);
    setStatus(`Could not import ${file.name}: ${e.message}.`);
    return false;
  }
  pause();
  if (importedObjectUrl) URL.revokeObjectURL(importedObjectUrl);
  importedObjectUrl = url;
  releaseElementSource(srcVideo); srcVideo.src = url;
  releaseElementSource(camVideo);
  releaseElementSource(audioEl);

  state.mode = 'recorded'; state.dirtyProject = true;
  state.mediaBlobs = { clip: file, cam: null, audio: null, music: null, voiceover: null };
  state.mediaPaths = { clip: null, cam: null, audio: null, music: null, voiceover: null };
  state.mediaExts = { clip: (file.name.split('.').pop() || 'mp4').toLowerCase(), cam: 'webm', audio: 'webm', music: 'mp3', voiceover: 'webm' };
  state.captionSegments = []; state.captionError = null; state.manualCaptionSuppressed = false;
  state.audioSources = ['embedded'];
  const keepCaptionsOnI = state.captionsOn, keepCaptionAutoI = state.captionAuto;
  state.projectPath = null;
  state.projectName = file.name.replace(/\.[^.]+$/, '');
  savedProjectSignature = null;
  state.sourceKind = 'imported';
  state.importedName = file.name;
  state.duration = meta.durationMs;
  state.srcW = meta.width; state.srcH = meta.height;
  state.clicks = []; state.manualZooms = [];
  state.samplesRaw = []; state.samplesSmooth = [];
  state.excludedClicks = new Set(); state.zoomOverrides = new Map();
  state.hasCam = false;
  state.hasAudio = false; // audio rides inside srcVideo; export captures it there
  state.audioBlob = file; // for waveform decoding
  applyDefaultSettings(); // auto timeline + defaults = Reset target
  const importPreset = applyDefaultPreset();
  state.captionsOn = importPreset ? state.captionsOn : keepCaptionsOnI; state.captionAuto = keepCaptionAutoI;
  // No cursor/click data in an imported file: overlays off, manual zooms on.
  state.cursorShow = false; state.cursorSmooth = false;
  state.rippleOn = false; state.highlightOn = false; state.trailOn = false;
  state.faceOn = false;
  state.trimStart = 0; state.trimEnd = meta.durationMs;
  state.speedSegments = []; state.selectedSpeedSeg = null;
  state.selectedZoom = null; state.selectedCamSeg = null; state.selectedKind = null;
  state.cameraSegments = [];
  applyVolume();
  loadWaveform(file);
  $('docName').textContent = file.name;
  $('audioNote').textContent = 'Volume/mute apply to playback and export';
  $('cameraNote').textContent = 'Imported video has no camera track. Record with “Camera bubble” to capture one.';
  syncAllControls();
  setCursorMode('none');
  rebuildMotion();
  renderCameraBlocks(); renderCamSegList(); renderAnnotationBlocks(); renderAnnList(); syncAnnEditor();
  renderAudioBlocks(); syncAudioPanel();
  captureDefaults();
  seek(0);
  setStatus(`Imported ${file.name} · ${fmtTime(meta.durationMs)} · ${meta.width}×${meta.height}${extraCount ? ` · ${extraCount} extra file${extraCount > 1 ? 's' : ''} ignored` : ''}. No click data, so no auto zooms — add manual zooms, trim, speed, background, then Export to your exports folder.`);
  updateBusy();
  refreshCaptionAudioInfo().then((info) => maybeAutoGenerateCaptions('import', info));
  return true;
}

// Drag & drop anywhere on the window.
let dragDepth = 0;
function dragHasFiles(e) {
  return !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
}
window.addEventListener('dragenter', (e) => {
  if (!dragHasFiles(e)) return;
  e.preventDefault(); dragDepth++;
  $('dropOverlay').classList.remove('hidden');
});
window.addEventListener('dragover', (e) => {
  if (!dragHasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  $('dropOverlay').classList.remove('hidden');
});
window.addEventListener('dragleave', (e) => {
  if (!dragHasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('dropOverlay').classList.add('hidden');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('dropOverlay').classList.add('hidden');
  const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
  if (!files.length) return;
  const video = files.find(isVideoFile);
  const audio = files.find((f) => Aud.isAudioFile(f));
  if (video) { importVideoFile(video, files.length - 1); return; }
  if (audio) {
    document.querySelector('[data-rail="audio"]').click();
    importMusicFile(audio);
    return;
  }
  setStatus(`“${files[0].name}” is not a video or music file — drop MP4/WebM/MOV video or MP3/WAV/M4A/OGG music.`);
});

// ---------- frameless header window controls ----------
$('winMin').addEventListener('click', () => window.glideAPI.minimize());
$('winMax').addEventListener('click', () => window.glideAPI.winMaximizeToggle());
$('winClose').addEventListener('click', () => window.glideAPI.winClose());
$('appHeader').addEventListener('dblclick', (e) => {
  if (!e.target.closest('button')) window.glideAPI.winMaximizeToggle();
});
function reflectWinState(maximized) {
  $('winMaxIco').classList.toggle('restored', !!maximized);
  $('winMax').title = maximized ? 'Restore' : 'Maximize';
}
if (window.glideAPI.onWinState) window.glideAPI.onWinState((st) => {
  reflectWinState(st.maximized);
  // OS-level fullscreen transitions (e.g. Esc leaving window fullscreen)
  // keep the CSS preview mode in sync with the real window state.
  if (st.event === 'leave-full-screen') applyPreviewFullscreen(false);
  else if (st.event === 'enter-full-screen') applyPreviewFullscreen(true);
});
if (window.glideAPI.winIsMaximized) window.glideAPI.winIsMaximized().then(reflectWinState).catch(() => {});

function setCursorMode(mode, detail) {
  state.cursorMode = mode;
  const note = $('cursorModeNote');
  if (note) note.textContent = mode === 'native'
    ? 'Smoothed cursor drawn by Glide (capture has no real cursor)'
    : mode === 'none'
      ? 'Imported video: no cursor/click data, so cursor overlays are off. Manual zooms still work.'
      : 'Single-cursor mode: real cursor is in the recording, Glide draws no second cursor. Smoothed cursor returns with native capture.';
  const smooth = $('cursorSmooth'), show = $('cursorShow');
  if (smooth) smooth.disabled = mode !== 'native';
  if (show) show.disabled = mode !== 'native';
  ['rippleOn', 'highlightOn', 'trailOn', 'cursorSize'].forEach((id) => {
    const el = $(id); if (el) el.disabled = mode === 'none';
  });
  return detail;
}


// ---------- v0.7.1 audit: busy state, help, countdown ----------
function updateBusy() {
  if (!window.glideAPI.setBusy) return;
  const recording = typeof recorder !== 'undefined' && recorder && recorder.state === 'recording';
  const reason = state.exporting ? 'An export is still rendering.'
    : recording ? 'A recording is still running.'
    : (state.dirtyProject || isProjectDirty()) ? 'This project has unsaved changes. Closing Glide loses them — Ctrl+S saves a .glide project (autosave draft is kept).'
    : null;
  window.glideAPI.setBusy(reason).catch(() => {});
}
function openHelp() { $('helpSheet').classList.remove('hidden'); }
function closeHelp() { $('helpSheet').classList.add('hidden'); }

// ---------- Report a bug ----------
// Nothing is collected or sent until this form is opened, and nothing
// leaves the PC unless Send is pressed. System info is auto-filled into
// visible, editable inputs; clearing a field omits it from the report.
// Submission runs in the main process (glide:report-submit); when the
// backend is not configured the form says so, disables Send, and offers
// Copy report text instead — never a fake success.
const REPORT_SYS_INPUTS = {
  appVersion: 'reportAppVersion', windowsVersion: 'reportWindowsVersion',
  gpu: 'reportGpu', ram: 'reportRam',
};
const reportState = {
  configured: null, // null = not checked yet
  sending: false,
  sentOk: false,
  autoSystem: {}, // last auto-filled value per system field
  touchedSystem: new Set(), // fields the user edited/cleared: never auto-refill
};
function setReportStatus(msg, kind) {
  const el = $('reportStatus');
  el.textContent = msg || '';
  el.className = 'report-status' + (kind ? ' ' + kind : '');
}
function syncReportButtons() {
  $('reportSend').disabled = reportState.sending ||
    reportState.configured !== true || reportState.sentOk;
  $('reportSend').textContent = reportState.sending ? 'Sending…' : 'Send report';
  $('reportCopy').disabled = reportState.sending;
  $('reportCancel').textContent = reportState.sentOk ? 'Close' : 'Cancel';
}
function showReportBackendNote(text) {
  const note = $('reportBackendNote');
  note.textContent = text || '';
  note.classList.toggle('hidden', !text);
}
function fillReportSystemField(field, value) {
  if (!value || reportState.touchedSystem.has(field)) return;
  const input = $(REPORT_SYS_INPUTS[field]);
  if (input.value && input.value !== reportState.autoSystem[field]) return;
  input.value = value;
  reportState.autoSystem[field] = value;
}
function detectGpuName() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) ||
      gl.getParameter(gl.RENDERER) || '');
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    // "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0)"
    const angle = /^ANGLE \([^,]+,\s*([^,)]+)/.exec(raw);
    const name = (angle ? angle[1] : raw)
      .replace(/\s+(Direct3D|OpenGL|Vulkan|Metal).*$/i, '').trim();
    return name.slice(0, Report.LIMITS.gpu);
  } catch (_) { return ''; }
}
async function openReport() {
  closeHelp();
  $('reportSheet').classList.remove('hidden');
  $('reportCopyFallback').classList.add('hidden');
  if (!reportState.sentOk) setReportStatus('');
  syncReportButtons();
  fillReportSystemField('gpu', detectGpuName());
  if (!window.glideAPI || !window.glideAPI.reportContext) {
    reportState.configured = false;
    showReportBackendNote('The report backend could not be checked in this build, so Send is disabled. Use "Copy report text" and paste it wherever you report bugs. Nothing has been sent.');
    syncReportButtons();
    return;
  }
  try {
    const ctx = await window.glideAPI.reportContext();
    const system = (ctx && ctx.system) || {};
    fillReportSystemField('appVersion', system.appVersion);
    fillReportSystemField('windowsVersion', system.windowsVersion);
    fillReportSystemField('ram', system.ram);
    reportState.configured = !!(ctx && ctx.configured);
    if (reportState.configured) {
      showReportBackendNote('');
    } else {
      const parts = [];
      if (ctx && ctx.missing && ctx.missing.length) parts.push('missing ' + ctx.missing.join(', '));
      if (ctx && ctx.invalid && ctx.invalid.length) parts.push('invalid ' + ctx.invalid.join(', '));
      showReportBackendNote('Bug report backend is not configured in this build yet' +
        (parts.length ? ' (' + parts.join('; ') + ' in src/report-config.js)' : '') +
        ', so Send is disabled. Use "Copy report text" and paste it wherever you report bugs. Nothing has been sent.');
    }
  } catch (e) {
    reportState.configured = false;
    showReportBackendNote('The report backend could not be checked (' +
      String((e && e.message) || e) + '), so Send is disabled. Use "Copy report text" and paste it wherever you report bugs. Nothing has been sent.');
  }
  syncReportButtons();
  $('reportTitle').focus();
}
function closeReport() {
  if (reportState.sending) {
    setReportStatus('Still sending — wait for the result before closing.', 'err');
    return;
  }
  $('reportSheet').classList.add('hidden');
}
function collectReport() {
  const system = {};
  for (const field of Object.keys(REPORT_SYS_INPUTS)) {
    system[field] = $(REPORT_SYS_INPUTS[field]).value;
  }
  return {
    title: $('reportTitle').value,
    description: $('reportDescription').value,
    steps: $('reportSteps').value,
    contact: $('reportContact').value,
    system,
  };
}
const REPORT_FIELD_INPUTS = {
  title: 'reportTitle', description: 'reportDescription', steps: 'reportSteps',
  contact: 'reportContact', ...REPORT_SYS_INPUTS,
};
function validatedReportOrShowErrors() {
  const verdict = Report.validateReport(collectReport());
  for (const id of Object.values(REPORT_FIELD_INPUTS)) {
    $(id).classList.remove('report-field-error');
  }
  if (verdict.ok) return verdict.report;
  const fields = Object.keys(verdict.errors);
  for (const field of fields) {
    if (REPORT_FIELD_INPUTS[field]) $(REPORT_FIELD_INPUTS[field]).classList.add('report-field-error');
  }
  setReportStatus(verdict.errors[fields[0]], 'err');
  if (REPORT_FIELD_INPUTS[fields[0]]) $(REPORT_FIELD_INPUTS[fields[0]]).focus();
  return null;
}
async function copyReportText() {
  const report = validatedReportOrShowErrors();
  if (!report) return;
  const text = Report.formatReportText(report);
  try {
    await navigator.clipboard.writeText(text);
    $('reportCopyFallback').classList.add('hidden');
    setReportStatus('Report text copied — paste it wherever you report bugs. Nothing was sent from Glide.', 'ok');
    return;
  } catch (_) { /* fall through to manual copy */ }
  const fallback = $('reportCopyFallback');
  fallback.value = text;
  fallback.classList.remove('hidden');
  fallback.focus();
  fallback.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
  if (copied) {
    fallback.classList.add('hidden');
    setReportStatus('Report text copied — paste it wherever you report bugs. Nothing was sent from Glide.', 'ok');
  } else {
    setReportStatus('Copy failed — the report text is shown above; select it and press Ctrl+C. Nothing was sent from Glide.', 'err');
  }
}
async function sendReport() {
  if (reportState.sending) return;
  const report = validatedReportOrShowErrors();
  if (!report) return;
  reportState.sending = true;
  setReportStatus('Sending report…');
  syncReportButtons();
  let result;
  try {
    result = await window.glideAPI.reportSubmit(report);
  } catch (e) {
    result = { ok: false, code: 'ipc',
      error: 'Sending failed inside Glide (' + String((e && e.message) || e) + '). Nothing was sent.' };
  }
  reportState.sending = false;
  if (result && result.ok) {
    reportState.sentOk = true;
    for (const id of ['reportTitle', 'reportDescription', 'reportSteps', 'reportContact']) {
      $(id).value = '';
    }
    $('reportCopyFallback').classList.add('hidden');
    const msg = 'Report sent. Thank you!' +
      (result.id ? ' Reference: ' + result.id : '');
    setReportStatus(msg, 'ok');
    setStatus(msg);
  } else {
    const code = result && result.code;
    if (code === 'not-configured') {
      reportState.configured = false;
      showReportBackendNote('Bug report backend is not configured in this build yet, so Send is disabled. Use "Copy report text" and paste it wherever you report bugs. Nothing has been sent.');
    }
    if (code === 'invalid' && result.errors) {
      for (const field of Object.keys(result.errors)) {
        if (REPORT_FIELD_INPUTS[field]) $(REPORT_FIELD_INPUTS[field]).classList.add('report-field-error');
      }
    }
    const retryHint = ['http', 'network', 'timeout', 'bad-response', 'busy', 'rate-limited', 'ipc']
      .includes(code)
      ? ' Your text is still here — retry, or copy the report text instead.' : '';
    setReportStatus(((result && result.error) || 'Sending failed. Nothing was sent.') + retryHint, 'err');
  }
  syncReportButtons();
}
// Report form field wiring (after REPORT_* consts above — TDZ).
document.querySelectorAll('[data-report-clear]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = $(btn.dataset.reportClear);
    input.value = '';
    input.classList.remove('report-field-error');
    const field = Object.keys(REPORT_SYS_INPUTS)
      .find((f) => REPORT_SYS_INPUTS[f] === btn.dataset.reportClear);
    if (field) reportState.touchedSystem.add(field); // cleared stays cleared
    input.focus();
  });
});
for (const [field, id] of Object.entries(REPORT_FIELD_INPUTS)) {
  $(id).addEventListener('input', () => {
    $(id).classList.remove('report-field-error');
    if (REPORT_SYS_INPUTS[field]) reportState.touchedSystem.add(field);
    if (reportState.sentOk) { reportState.sentOk = false; syncReportButtons(); }
  });
}
let countdownCancelFlag = false;
async function runCountdown() {
  countdownCancelFlag = false;
  const overlay = $('countdownOverlay');
  overlay.classList.remove('hidden');
  for (const n of [3, 2, 1]) {
    if (countdownCancelFlag) break;
    $('countdownNum').textContent = String(n);
    await new Promise((r) => setTimeout(r, 750));
  }
  overlay.classList.add('hidden');
  return !countdownCancelFlag;
}

// ---------- recording ----------
let selectedSource = null;
let sheetDisplays = [];
let selectedIsPrimaryScreen = false;
let recorder = null, camRecorder = null, recChunks = [], camChunks = [];
let recStream = null, micStream = null, camStream = null, audioCtx = null;
let recStartEpoch = 0, recTimerInt = null, recDisplayBounds = null, cursorSetting = 'unknown';
let trackStartEpoch = 0, timingOffsetMs = 0;
let recMode = 'chromium'; // 'native' | 'chromium'
let audioRecorder = null, audioChunks = [], sysAudioStream = null;
let pauseClock = null, recPaused = false;
let pendingAudioSources = []; // actual mic/system tracks captured, for captions diagnostics
let camWarning = null; // optional-webcam failure note, surfaced after recording
let sysAudioWarning = null; // Linux monitor-source note, surfaced in status

async function openRecordSheet() {
  const info = await getPlatformInfo();
  $('recordSheet').classList.remove('hidden');
  refreshMicDevices().then(() => startMicMeter());
  refreshCameraDevices();
  syncCamSelectRow();
  if (IS_LINUX) {
    const sub = document.querySelector('#recordSheet .sheet-sub');
    if (sub) sub.textContent = info.session === 'wayland' ? WAYLAND_RECORD_MESSAGE : X11_RECORD_MESSAGE;
    // No pill on Linux: minimizing could strand the user with no stop
    // control if the global shortcut does not fire (Wayland).
    const min = $('minimizeOn');
    if (min) { min.checked = false; min.disabled = true; }
  }
  $('recordNote').textContent = 'Loading screens…';
  const [sources, displays] = await Promise.all([window.glideAPI.sources(), window.glideAPI.displays()]);
  sheetDisplays = displays;
  const grid = $('sourceGrid');
  grid.innerHTML = '';
  selectedSource = null;
  $('recordStart').disabled = true;
  sources.forEach((s) => {
    const el = document.createElement('div');
    el.className = 'source';
    el.dataset.sourceId = s.id;
    el.dataset.search = String(s.name || '').toLowerCase();
    el.innerHTML = '<img alt=""><div class="name"></div><div class="kind"></div>';
    const thumb = el.querySelector('img');
    if (typeof s.thumbnail === 'string' &&
        (/^data:image\/(?:png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s.thumbnail) ||
         s.thumbnail.startsWith('blob:'))) {
      thumb.src = s.thumbnail;
    }
    el.querySelector('.name').textContent = String(s.name || 'Source').slice(0, 200);
    el.querySelector('.kind').textContent =
      String(s.id || '').startsWith('screen') ? 'Screen' : 'Window';
    el.title = String(s.name || 'Source');
    el.addEventListener('click', () => {
      document.querySelectorAll('.source').forEach((x) => x.classList.toggle('sel', x === el));
      selectedSource = s;
      const disp = displays.find((d) => d.id === String(s.displayId)) ||
        displays.find((d) => d.primary) || displays[0];
      recDisplayBounds = disp ? disp.bounds : null;
      selectedIsPrimaryScreen = String(s.id || '').startsWith('screen') && !!(disp && disp.primary);
      if (recordMode === 'area') onAreaSourcePicked(s);
      else $('recordStart').disabled = false;
    });
    grid.appendChild(el);
  });
  // Standard mode pre-selects the first screen. Area mode never does:
  // the user must explicitly pick the window/screen (e.g. Ableton).
  if (recordMode !== 'area') {
    const firstScreen = sources.findIndex((s) => String(s.id || '').startsWith('screen'));
    if (firstScreen >= 0) grid.children[firstScreen].click();
  } else {
    areaSel = null;
    syncAreaStart();
  }
  if (IS_LINUX && info.session === 'wayland') {
    // Portal picker chooses the source at Start; bounds default to the
    // primary display for cursor mapping (no cursor samples on Wayland).
    selectedSource = { id: 'portal', name: 'System picker' };
    const disp = displays.find((d) => d.primary) || displays[0];
    recDisplayBounds = disp ? disp.bounds : null;
    selectedIsPrimaryScreen = false;
    $('recordStart').disabled = false;
    $('recordNote').textContent = 'Start opens your system screen picker.';
  } else {
    $('recordNote').textContent = sources.length ? '' : 'No screens found.';
  }
  if (recordMode === 'area') syncAreaStart();
}
$('recordBtn').addEventListener('click', () => {
  if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) stopRecording();
  else openRecordSheet();
});
$('recordCancel').addEventListener('click', () => { stopMicMeter(); stopAreaPreview(true); $('recordSheet').classList.add('hidden'); });


// ---------- Area + Facecam mode ----------
// Separate mode inside the Record sheet. Standard recording above/below is
// untouched: this path composites the selected crop (+ optional facecam)
// onto a canvas at 30fps and records that canvas with one mixed audio
// track, so pause/resume/stop and A/V sync ride the same MediaRecorder.
let recordMode = 'standard'; // 'standard' | 'area'
let areaSel = null; // {sourceId, sourceName, kind, frac, whole, display?, rect?}
let areaScreenStream = null, areaCamStream = null, areaStreamSourceId = null;
let areaScreenVideo = null, areaCamVideo = null;
let areaPreviewRaf = 0, areaCamWarning = null, areaMicWarning = null;
let pendingAreaClip = null; // {width,height,cameraOn,zoomOn} for finishCommon
let areaDrawTimer = null;
let areaPreset = '9:16', areaRatio = 0.5; // orientation + facecam share
let areaZoom = { scale: 1, target: 1, focus: { x: 0.5, y: 0.5 }, holdUntil: 0, wasDown: false, lastPoll: 0 };

function areaCameraOn() { return !!($('camOn') && $('camOn').checked); }
function setRecordMode(mode) {
  recordMode = mode;
  $('modeStandard').classList.toggle('sel', mode === 'standard');
  $('modeArea').classList.toggle('sel', mode === 'area');
  $('areaPanel').classList.toggle('hidden', mode !== 'area');
  $('areaSteps').classList.toggle('hidden', mode !== 'area');
  $('areaZoomToggle').classList.toggle('hidden', mode !== 'area');
  $('camOnLabel').textContent = mode === 'area' ? 'Facecam' : 'Webcam bubble (optional)';
  $('sysAudioLabel').textContent = mode === 'area' ? 'PC sound' : 'System audio';
  if (mode === 'area') {
    $('recordSheetSub').textContent = 'Area + Facecam: 1) pick a window (for example Ableton) or a screen, 2) select an area inside it or record the whole window, 3) record. Pick orientation 9:16, 16:9 or 1:1 and drag the middle bar to resize facecam vs screen (screen never stretched or cut). Camera off exports the exact area shape. Zoom-ins are optional and only in this mode. Ctrl+Shift+R starts, Ctrl+Shift+P pauses, Ctrl+Shift+S stops.';
    // No auto-picked first screen/window in this mode.
    selectedSource = null; areaSel = null;
    document.querySelectorAll('.source').forEach((x) => x.classList.remove('sel'));
    stopAreaPreview(true);
    syncAreaStart();
  } else {
    $('recordSheetSub').textContent = IS_LINUX
      ? 'Linux recording uses Chromium capture (portal picker on Wayland, source grid on X11).'
      : 'Full screen uses native capture (cursor-free frames, smoothed cursor drawn by Glide). Window capture records the real cursor only — never two cursors. Pause anytime with the overlay pill or Ctrl+Shift+P; paused time is cut from the recording.';
    stopAreaPreview(true);
    if (!selectedSource) {
      const first = document.querySelector('.source');
      const firstScreen = [...document.querySelectorAll('.source')]
        .find((x) => String(x.dataset.sourceId || '').startsWith('screen'));
      if (firstScreen) firstScreen.click(); else if (first) first.click();
    }
    $('recordStart').disabled = !selectedSource;
  }
  syncCamSelectRow();
}
function shortSourceName(name) {
  let n = String(name || 'window').trim();
  // "Ableton Live 12 Suite - My Project" -> "Ableton Live 12 Suite"
  if (n.length > 24 && n.includes(' - ')) n = n.split(' - ')[0].trim();
  return n.length > 26 ? n.slice(0, 25) + '…' : n;
}
function areaKind() {
  return selectedSource ? Area.sourceKind(selectedSource.id) : null;
}
function syncAreaStart() {
  // Wayland portal: source is chosen in the system picker at Start, so
  // an area cannot be pre-selected. Say so; standard recording still works.
  if (selectedSource && selectedSource.id === 'portal') {
    $('recordStart').disabled = true;
    $('areaSelectBtn').disabled = true;
    $('areaWholeBtn').disabled = true;
    $('areaInfo').textContent = 'Area + Facecam needs a window/screen Glide can list first — on Wayland the system picker only runs at Start, so use Standard recording here, or an X11 session for Area mode.';
    return;
  }
  const picked = !!selectedSource;
  const ready = !!(picked && areaSel && areaSel.sourceId === selectedSource.id);
  $('recordStart').disabled = !ready;
  const kind = areaKind();
  const name = picked ? shortSourceName(selectedSource.name) : '';
  const selBtn = $('areaSelectBtn'), wholeBtn = $('areaWholeBtn');
  selBtn.disabled = !picked;
  wholeBtn.disabled = !picked;
  selBtn.textContent = !picked ? 'Select area'
    : kind === 'window' ? `Select area inside ${name}` : `Select area on ${name}`;
  wholeBtn.textContent = !picked ? 'Record whole window'
    : kind === 'window' ? `Record whole ${name} window` : 'Record whole screen';
  // Step indicator
  const st = (id, cls) => { const e = $(id); if (e) e.className = 'area-step' + cls; };
  st('areaStep1', picked ? ' done' : ' active');
  st('areaStep2', ready ? ' done' : picked ? ' active' : '');
  st('areaStep3', ready ? ' active' : '');
  if (recordMode !== 'area') return;
  if (!picked) {
    $('areaInfo').textContent = 'Step 1: click the window you want above (for example Ableton), or a screen. Nothing is picked for you.';
    $('areaStage').classList.add('hidden');
  } else if (!ready) {
    $('areaInfo').textContent = kind === 'window'
      ? `Step 2: drag a box over the part of ${name} you want in the live preview below, or press "Record whole ${name} window".`
      : `Step 2: press "Select area on ${name}" and drag a box, or record the whole screen.`;
  }
}
function onAreaSourcePicked(source) {
  areaSel = null;
  stopAreaPreview(true);
  $('areaStageBox').classList.add('hidden');
  syncAreaStart();
  if (areaKind() === 'window') startAreaStage();
  else $('areaStage').classList.add('hidden');
}
// Live window preview to drag the crop inside (window sources only).
async function startAreaStage() {
  if (recordMode !== 'area' || areaKind() !== 'window') return;
  $('areaStage').classList.remove('hidden');
  try {
    await ensureAreaStreams();
    const v = $('areaStageVideo');
    if (areaScreenStream && v.srcObject !== areaScreenStream) {
      v.srcObject = areaScreenStream;
    }
    v.play().catch(() => {});
    $('areaStage').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } catch (e) {
    $('areaInfo').textContent = 'Could not preview that window: ' + e.message +
      ' — try Refresh and pick it again.';
  }
}
function setAreaFrac(frac, whole) {
  if (!selectedSource) return;
  areaSel = { sourceId: selectedSource.id, sourceName: selectedSource.name,
    kind: areaKind(), frac: Area.clampFrac(frac), whole: !!whole,
    display: areaSel && areaSel.sourceId === selectedSource.id ? areaSel.display : null,
    rect: areaSel && areaSel.sourceId === selectedSource.id ? areaSel.rect : null };
  const pct = (v) => Math.round(v * 100) + '%';
  $('areaInfo').textContent = whole
    ? `Whole ${areaSel.kind === 'window' ? shortSourceName(areaSel.sourceName) + ' window' : 'screen'} selected. Step 3: check the layout preview, then Start recording.`
    : `Area selected inside ${shortSourceName(areaSel.sourceName)} (${pct(areaSel.frac.width)} × ${pct(areaSel.frac.height)} of the ${areaSel.kind}). Drag again to change it, then Start recording.`;
  syncAreaStart();
  startAreaPreview();
}
function stopAreaPreview(stopStreams) {
  cancelAnimationFrame(areaPreviewRaf); areaPreviewRaf = 0;
  if (stopStreams) {
    [areaScreenStream, areaCamStream].forEach((s) => s && s.getTracks().forEach((t) => t.stop()));
    areaScreenStream = null; areaCamStream = null; areaStreamSourceId = null;
  }
}
function areaVideoEl(stream) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.srcObject = stream;
  v.play().catch(() => {});
  return v;
}
let areaStreamsPromise = null;
function ensureAreaStreams() {
  if (!areaStreamsPromise) {
    areaStreamsPromise = ensureAreaStreamsInner()
      .finally(() => { areaStreamsPromise = null; });
  }
  return areaStreamsPromise;
}
async function ensureAreaStreamsInner() {
  // Screen stream for live preview; reused for recording so what you
  // preview is what records. Audio is added at record time.
  if (areaScreenStream && areaStreamSourceId !== selectedSource.id) {
    areaScreenStream.getTracks().forEach((t) => t.stop());
    areaScreenStream = null;
  }
  if (!areaScreenStream || !areaScreenStream.getVideoTracks().some((t) => t.readyState === 'live')) {
    await window.glideAPI.setCapture({ sourceId: selectedSource.id, systemAudio: false });
    areaScreenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: 'never', frameRate: { ideal: 30, max: 30 } }, audio: false,
    });
    areaScreenVideo = areaVideoEl(areaScreenStream);
    areaStreamSourceId = selectedSource.id;
  }
  areaCamWarning = null;
  if (areaCameraOn()) {
    if (!areaCamStream || !areaCamStream.getVideoTracks().some((t) => t.readyState === 'live')) {
      const deviceId = selectedCamId();
      const constraints = (id) => ({ audio: false, video: id
        ? { deviceId: { exact: id }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 } } });
      try {
        try { areaCamStream = await navigator.mediaDevices.getUserMedia(constraints(deviceId)); }
        catch (e) {
          if (deviceId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
            areaCamStream = await navigator.mediaDevices.getUserMedia(constraints(''));
          } else throw e;
        }
        areaCamVideo = areaVideoEl(areaCamStream);
        refreshCameraDevices();
      } catch (e) {
        areaCamStream = null; areaCamVideo = null;
        areaCamWarning = 'Camera unavailable or blocked — recording will continue screen-only (exact area shape). Check camera permission / pick another camera.';
      }
    }
  } else if (areaCamStream) {
    areaCamStream.getTracks().forEach((t) => t.stop());
    areaCamStream = null; areaCamVideo = null;
  }
}
function currentAreaCrop() {
  if (!areaSel || !areaScreenVideo || !areaScreenVideo.videoWidth) return null;
  // Crop is a fraction of the captured frame itself: for a window that
  // frame IS the window, so coordinates are relative to the window and
  // display scaling/position cannot shift the crop.
  return Area.fracCrop(areaSel.frac,
    areaScreenVideo.videoWidth, areaScreenVideo.videoHeight);
}
// Draw one composited frame. Screen content is contain-fit (never cut);
// facecam cover-fills the top half. Zoom scales only the screen source.
function drawAreaFrame(ctx, W, H, crop, cameraOn) {
  ctx.fillStyle = '#101013'; ctx.fillRect(0, 0, W, H);
  if (!crop || !areaScreenVideo || areaScreenVideo.readyState < 2) return;
  const src = Area.zoomSourceRect(crop, areaZoom.focus, areaZoom.scale);
  if (cameraOn && areaCamVideo && areaCamVideo.readyState >= 2) {
    const layout = Area.layout(crop, areaPreset, areaRatio);
    const sx = W / layout.canvas.width, sy = H / layout.canvas.height;
    const face = Area.coverCrop(areaCamVideo.videoWidth, areaCamVideo.videoHeight, layout.faceBox);
    ctx.drawImage(areaCamVideo, face.x, face.y, face.width, face.height,
      layout.faceBox.x * sx, layout.faceBox.y * sy,
      layout.faceBox.width * sx, layout.faceBox.height * sy);
    const d = layout.screenDest;
    ctx.drawImage(areaScreenVideo, src.x, src.y, src.width, src.height,
      d.x * sx, d.y * sy, d.width * sx, d.height * sy);
  } else {
    ctx.drawImage(areaScreenVideo, src.x, src.y, src.width, src.height, 0, 0, W, H);
  }
}
function syncAreaDivider(cameraOn) {
  const div = $('areaDivider'), canvas = $('areaPreview');
  if (!div || !canvas) return;
  div.classList.toggle('hidden', !cameraOn);
  if (!cameraOn) return;
  const axis = (Area.PRESETS[areaPreset] || {}).axis || 'y';
  div.className = axis === 'x' ? 'vertical' : 'horizontal';
  if (axis === 'x') { div.style.left = (areaRatio * 100) + '%'; div.style.top = ''; }
  else { div.style.top = (areaRatio * 100) + '%'; div.style.left = ''; }
}
async function startAreaPreview() {
  if (recordMode !== 'area' || !areaSel || !selectedSource) return;
  try {
    await ensureAreaStreams();
  } catch (e) {
    $('areaPreviewNote').textContent = 'Could not start screen preview: ' + e.message +
      ' — you can still press Start recording and Glide will retry.';
    return;
  }
  const canvas = $('areaPreview');
  const tick = () => {
    if (recordMode !== 'area' || $('recordSheet').classList.contains('hidden')) return;
    const crop = currentAreaCrop();
    const cameraOn = areaCameraOn() && !!areaCamStream;
    if (crop) {
      const out = Area.outputSize(crop, cameraOn, areaPreset);
      const scale = Math.min(300 / out.width, 300 / out.height);
      canvas.width = Math.max(2, Math.round(out.width * scale));
      canvas.height = Math.max(2, Math.round(out.height * scale));
      canvas.style.width = canvas.width + 'px';
      canvas.style.height = canvas.height + 'px';
      syncAreaDivider(cameraOn);
      drawAreaFrame(canvas.getContext('2d'), canvas.width, canvas.height, crop, cameraOn);
      $('areaPreviewNote').textContent = (areaCamWarning || '') +
        ` Output ${out.width}×${out.height} · 30 fps` +
        (cameraOn ? ` · ${areaPreset}, drag middle bar to resize` : ' · exact area, no empty space') +
        ($('areaZoomOn').checked ? ' · zoom-ins on' : ' · zoom-ins off');
    }
    areaPreviewRaf = requestAnimationFrame(tick);
  };
  cancelAnimationFrame(areaPreviewRaf);
  tick();
}
document.querySelectorAll('[data-area-preset]').forEach((b) => {
  b.addEventListener('click', () => {
    areaPreset = b.dataset.areaPreset;
    document.querySelectorAll('[data-area-preset]').forEach((x) =>
      x.classList.toggle('sel', x === b));
    if (areaSel) startAreaPreview();
  });
});
(() => {
  const div = $('areaDivider');
  if (!div) return;
  div.addEventListener('pointerdown', (e) => {
    e.preventDefault(); div.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const r = $('areaPreview').getBoundingClientRect();
      const axis = (Area.PRESETS[areaPreset] || {}).axis || 'y';
      areaRatio = Area.clampRatio(axis === 'x'
        ? (ev.clientX - r.left) / r.width
        : (ev.clientY - r.top) / r.height);
      syncAreaDivider(true);
    };
    const up = () => {
      div.removeEventListener('pointermove', move);
      div.removeEventListener('pointerup', up);
    };
    div.addEventListener('pointermove', move);
    div.addEventListener('pointerup', up);
  });
})();
async function selectArea() {
  if (!selectedSource) {
    $('areaInfo').textContent = 'Step 1 first: click a window or screen above.';
    return;
  }
  if (areaKind() === 'window') {
    // Drag inside the live window preview in the sheet.
    await startAreaStage();
    $('areaStage').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('areaInfo').textContent =
      `Drag a box over the part of ${shortSourceName(selectedSource.name)} you want, in the preview below.`;
    return;
  }
  const disp = sheetDisplays.find((d) => d.id === String(selectedSource.displayId)) ||
    sheetDisplays.find((d) => d.primary) || sheetDisplays[0];
  stopAreaPreview(true); // selector must not be captured / streams restart clean
  const result = await window.glideAPI.areaSelect(disp ? disp.id : null);
  if (!result) { $('areaInfo').textContent = 'Area selection cancelled.'; syncAreaStart(); return; }
  recDisplayBounds = result.display.bounds;
  areaSel = { sourceId: selectedSource.id, sourceName: selectedSource.name,
    kind: 'screen', whole: false, display: result.display, rect: result.rect,
    frac: Area.rectToFrac(result.rect, result.display.bounds.width,
      result.display.bounds.height) };
  $('areaInfo').textContent = `Area ${result.rect.width}×${result.rect.height} on ${result.display.primary ? 'primary' : 'secondary'} display (${Math.round(result.display.scaleFactor * 100)}% scaling). Step 3: check the layout, then Start recording.`;
  syncAreaStart();
  startAreaPreview();
}
async function startAreaRecording() {
  if (!areaSel || !selectedSource) { setStatus('Select an area first.'); return; }
  if (state.exporting) { setStatus('Wait for the export to finish before recording.'); return; }
  $('recordSheet').classList.add('hidden');
  stopMicMeter(); stopAreaPreview(false); pause();
  if ($('countdownOn').checked) {
    const go = await runCountdown();
    if (!go) { setStatus('Recording cancelled during countdown.'); stopAreaPreview(true); return; }
  }
  const wantMic = $('micOn').checked, wantSys = $('sysAudioOn').checked;
  const zoomOn = $('areaZoomOn').checked;
  try { await ensureAreaStreams(); }
  catch (e) { setStatus('Could not start capture: ' + e.message); return; }
  // Wait briefly for first frames so crop uses real capture size.
  for (let i = 0; i < 40 && !(areaScreenVideo && areaScreenVideo.videoWidth); i++) {
    await new Promise((r) => setTimeout(r, 50));
  }
  const crop = currentAreaCrop();
  if (!crop) { setStatus('Screen capture produced no frames — nothing recorded.'); return; }
  const cameraOn = areaCameraOn() && !!areaCamStream;
  const out = Area.outputSize(crop, cameraOn, areaPreset);
  state.srcW = out.width; state.srcH = out.height;
  setCursorMode('single'); // real cursor is in the captured area; draw no second

  // One mixed audio track on one clock = A/V sync through pause/resume.
  const audioTracks = [];
  pendingAudioSources = [];
  micStream = null; areaMicWarning = null;
  if (wantMic) {
    try {
      micStream = await getMicStream();
      audioTracks.push(...micStream.getAudioTracks());
      if (micStream.getAudioTracks().length) pendingAudioSources.push('mic');
    } catch (e) {
      areaMicWarning = 'Microphone unavailable or blocked — recording without mic. Screen recording continues.';
    }
  }
  sysAudioStream = null;
  if (wantSys && !IS_LINUX) {
    try {
      await window.glideAPI.setCapture({ sourceId: selectedSource.id, systemAudio: true });
      sysAudioStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      audioTracks.push(...sysAudioStream.getAudioTracks());
      if (sysAudioStream.getAudioTracks().length) pendingAudioSources.push('system');
    } catch (e) { sysAudioStream = null; }
  }

  const canvas = document.createElement('canvas');
  canvas.width = out.width; canvas.height = out.height;
  const ctx = canvas.getContext('2d');
  areaZoom = { scale: 1, target: 1, focus: { x: 0.5, y: 0.5 }, holdUntil: 0, wasDown: false, lastPoll: 0 };
  // captureStream(0) + requestFrame per draw: a static screen would
  // otherwise be deduped into sparse frames and compressed duration.
  const stream = canvas.captureStream(0);
  const canvasTrack = stream.getVideoTracks()[0];
  if (audioTracks.length) {
    audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    audioTracks.forEach((t) => audioCtx.createMediaStreamSource(new MediaStream([t])).connect(dest));
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }
  recStream = stream;
  recMode = 'area';
  pendingAreaClip = { width: out.width, height: out.height, cameraOn, zoomOn, preset: areaPreset, ratio: areaRatio };
  recChunks = []; camChunks = []; camRecorder = null;
  camWarning = areaCamWarning;
  recorder = new MediaRecorder(stream, {
    mimeType: pickMime(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) || undefined,
    videoBitsPerSecond: Math.min(20_000_000, Math.max(4_000_000, Math.round(out.width * out.height * 30 * 0.14))),
  });
  recorder.ondataavailable = (e) => e.data.size && recChunks.push(e.data);
  recorder.onstop = finishAreaRecording;

  const trackInfo = await window.glideAPI.trackStart();
  trackStartEpoch = trackInfo.startedAt || Date.now();
  recStartEpoch = Date.now();
  timingOffsetMs = recStartEpoch - trackStartEpoch;
  recorder.onstart = () => {
    recStartEpoch = Date.now();
    timingOffsetMs = recStartEpoch - trackStartEpoch;
    pauseClock = PauseClock.createPauseClock(recStartEpoch);
    recPaused = false;
  };
  // Compositing loop at display rate; canvas stream samples it at 30fps.
  const drawLoop = () => {
    if (recMode !== 'area' || !recorder || recorder.state === 'inactive') return;
    if (!recPaused) {
      if (zoomOn && window.glideAPI.cursorPoint &&
          performance.now() - areaZoom.lastPoll > 50) {
        areaZoom.lastPoll = performance.now();
        window.glideAPI.cursorPoint().then((p) => {
          // Screen areas map the global cursor exactly. A window's
          // on-screen bounds are not exposed by desktopCapturer, so
          // window zoom-ins focus the crop centre on click.
          const f = areaSel.display && areaSel.rect
            ? Area.cursorFocus(p, areaSel.display, areaSel.rect)
            : { x: 0.5, y: 0.5 };
          if (f && p.down && !areaZoom.wasDown) {
            areaZoom.focus = f; areaZoom.target = 1.6;
            areaZoom.holdUntil = performance.now() + 1800;
          } else if (f && areaZoom.target > 1) {
            areaZoom.focus = { x: areaZoom.focus.x + (f.x - areaZoom.focus.x) * 0.2,
              y: areaZoom.focus.y + (f.y - areaZoom.focus.y) * 0.2 };
            if (p.down) areaZoom.holdUntil = performance.now() + 1800;
          }
          areaZoom.wasDown = !!p.down;
        }).catch(() => {});
      }
      if (zoomOn && areaZoom.target > 1 && performance.now() > areaZoom.holdUntil) {
        areaZoom.target = 1;
      }
      areaZoom.scale += (areaZoom.target - areaZoom.scale) * 0.12;
      if (Math.abs(areaZoom.target - areaZoom.scale) < 0.005) areaZoom.scale = areaZoom.target;
      drawAreaFrame(ctx, out.width, out.height, crop, cameraOn);
      if (canvasTrack && canvasTrack.requestFrame) canvasTrack.requestFrame();
    }
  };
  drawAreaFrame(ctx, out.width, out.height, crop, cameraOn);
  if (window.glideAPI.setThrottling) window.glideAPI.setThrottling(false).catch(() => {});
  recorder.start(250);
  areaDrawTimer = setInterval(drawLoop, 33);
  setRecordBtn(true); updateBusy();
  $('recStatus').classList.remove('hidden');
  $('exportBtn').disabled = true;
  showRecordingOverlay(!!micStream);
  recTimerInt = setInterval(() => { $('recTimer').textContent = fmtTime(pauseClock ? pauseClock.elapsedMs() : Date.now() - recStartEpoch); }, 250);
  setStatus(`Recording area ${out.width}×${out.height} at 30 fps${cameraOn ? ' with facecam on top' : ' (screen only)'}${zoomOn ? ', zoom-ins on' : ', zoom-ins off'}. Selection border is closed and cannot appear in the video. Ctrl+Shift+P pauses, Ctrl+Shift+S stops.` +
    (areaMicWarning ? ' ' + areaMicWarning : '') + (areaCamWarning && areaCameraOn() ? ' ' + areaCamWarning : ''));
  if ($('minimizeOn').checked) window.glideAPI.minimize();
}
async function finishAreaRecording() {
  clearInterval(areaDrawTimer); areaDrawTimer = null;
  if (window.glideAPI.setThrottling) window.glideAPI.setThrottling(true).catch(() => {});
  hideRecordingOverlay();
  clearInterval(recTimerInt);
  const elapsed = pauseClock ? pauseClock.elapsedMs() : Date.now() - recStartEpoch;
  const track = await window.glideAPI.trackStop();
  [areaScreenStream, areaCamStream, micStream, sysAudioStream]
    .forEach((s) => s && s.getTracks().forEach((t) => t.stop()));
  areaScreenStream = null; areaCamStream = null; sysAudioStream = null; areaStreamSourceId = null;
  if (audioCtx) audioCtx.close().catch(() => {});
  window.glideAPI.restore();
  setRecordBtn(false); updateBusy();
  $('recStatus').classList.add('hidden');
  $('exportBtn').disabled = false;
  const blob = new Blob(recChunks, { type: 'video/webm' });
  state.mediaPaths = { clip: null, cam: null, audio: null, music: null, voiceover: null };
  state.mediaBlobs = { clip: blob, cam: null, audio: null, music: null, voiceover: null };
  state.mediaExts = { clip: 'webm', cam: 'webm', audio: 'webm', music: 'mp3', voiceover: 'webm' };
  setElementSource(srcVideo, blob);
  state.hasCam = false; // facecam is baked into the clip, no bubble track
  releaseElementSource(camVideo);
  releaseElementSource(audioEl);
  state.hasAudio = false;
  state.audioBlob = blob;
  const clip = pendingAreaClip;
  finishCommon(track, elapsed,
    `Mode: Area + Facecam (${clip ? clip.width + '×' + clip.height : ''}, 30 fps${clip && clip.cameraOn ? ', facecam baked in' : ', exact area'}${clip && clip.zoomOn ? ', zoom-ins baked into screen section' : ', zoom-ins off'}) · real cursor in recording, Glide draws no second cursor`);
}
$('modeStandard').addEventListener('click', () => setRecordMode('standard'));
$('modeArea').addEventListener('click', () => setRecordMode('area'));
$('areaSelectBtn').addEventListener('click', selectArea);
$('areaWholeBtn').addEventListener('click', () => {
  if (!selectedSource) return;
  $('areaStageBox').classList.add('hidden');
  setAreaFrac({ x: 0, y: 0, width: 1, height: 1 }, true);
});
$('sourceRefresh').addEventListener('click', () => openRecordSheet());
$('sourceFilter').addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll('.source').forEach((el) => {
    el.style.display = !q || (el.dataset.search || '').includes(q) ? '' : 'none';
  });
});
// Drag crop inside the live window preview.
(function initAreaStageDrag() {
  const frame = $('areaStageFrame'), box = $('areaStageBox'), label = $('areaStageLabel');
  let drag = null; // {kind, sx, sy, startFrac}
  const fracAt = (e) => {
    const r = frame.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const paint = (f) => {
    box.classList.remove('hidden');
    box.style.left = f.x * 100 + '%'; box.style.top = f.y * 100 + '%';
    box.style.width = f.width * 100 + '%'; box.style.height = f.height * 100 + '%';
    const vw = areaScreenVideo ? areaScreenVideo.videoWidth : 0;
    const vh = areaScreenVideo ? areaScreenVideo.videoHeight : 0;
    label.textContent = vw ? Math.round(f.width * vw) + ' × ' + Math.round(f.height * vh)
      : Math.round(f.width * 100) + '% × ' + Math.round(f.height * 100) + '%';
    label.style.top = f.y < 0.08 ? '6px' : '-24px';
  };
  frame.addEventListener('pointerdown', (e) => {
    if (recordMode !== 'area' || areaKind() !== 'window') return;
    const p = fracAt(e);
    const cur = areaSel && areaSel.sourceId === selectedSource.id && !areaSel.whole
      ? areaSel.frac : null;
    if (e.target.id === 'areaStageHandle' && cur) {
      drag = { kind: 'resize', sx: p.x, sy: p.y, start: { ...cur } };
    } else if (cur && p.x >= cur.x && p.x <= cur.x + cur.width &&
               p.y >= cur.y && p.y <= cur.y + cur.height) {
      drag = { kind: 'move', sx: p.x, sy: p.y, start: { ...cur } };
    } else {
      drag = { kind: 'new', sx: p.x, sy: p.y, start: null };
      paint({ x: p.x, y: p.y, width: 0.02, height: 0.02 });
    }
    frame.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  frame.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = fracAt(e), dx = p.x - drag.sx, dy = p.y - drag.sy;
    let f;
    if (drag.kind === 'new') {
      f = { x: Math.min(drag.sx, p.x), y: Math.min(drag.sy, p.y),
        width: Math.abs(dx), height: Math.abs(dy) };
    } else if (drag.kind === 'move') {
      f = { ...drag.start, x: drag.start.x + dx, y: drag.start.y + dy };
    } else {
      f = { ...drag.start, width: drag.start.width + dx, height: drag.start.height + dy };
    }
    drag.frac = Area.clampFrac(f);
    paint(drag.frac);
  });
  frame.addEventListener('pointerup', () => {
    if (!drag) return;
    const f = drag.frac;
    drag = null;
    if (f && f.width >= 0.03 && f.height >= 0.03) { paint(f); setAreaFrac(f, false); }
    else if (areaSel && !areaSel.whole) paint(areaSel.frac);
    else box.classList.add('hidden');
  });
})();
if ($('camOn')) $('camOn').addEventListener('change', () => {
  if (recordMode === 'area' && areaSel) { stopAreaPreview(false); startAreaPreview(); }
});
if ($('camSelect')) $('camSelect').addEventListener('change', () => {
  if (recordMode === 'area' && areaSel && areaCameraOn()) {
    if (areaCamStream) areaCamStream.getTracks().forEach((t) => t.stop());
    areaCamStream = null; startAreaPreview();
  }
});
if (window.glideAPI.onStartRecording) window.glideAPI.onStartRecording(() => {
  if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) return;
  if ($('recordSheet').classList.contains('hidden')) return;
  if (recordMode === 'area') { if (areaSel) startAreaRecording(); }
  else if (selectedSource) startRecording();
});

function pickMime(candidates) {
  return candidates.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

async function startRecording() {
  if (recordMode === 'area') return startAreaRecording();
  pendingAreaClip = null; state.areaClip = null;
  if (!selectedSource) return;
  if (state.exporting) { setStatus('Wait for the export to finish before recording.'); return; }
  $('recordSheet').classList.add('hidden');
  stopMicMeter();
  pause();
  if ($('countdownOn').checked) {
    const go = await runCountdown();
    if (!go) { setStatus('Recording cancelled during countdown.'); return; }
  }
  const wantMic = $('micOn').checked, wantCam = $('camOn').checked, wantSys = $('sysAudioOn').checked;
  await window.glideAPI.setCapture({ sourceId: selectedSource.id, systemAudio: wantSys });

  // Native capture (full primary screen): DXGI frames contain no cursor,
  // so the smoothed redrawn cursor is the only cursor. Any failure falls
  // through to Chromium capture in single-cursor mode below.
  recMode = 'chromium';
  if (!IS_LINUX && selectedIsPrimaryScreen && window.glideAPI.nativeStart) {
    setStatus('Starting native capture…');
    const nat = await window.glideAPI.nativeStart().catch((e) => ({ ok: false, error: e.message }));
    if (nat && nat.ok) {
      recMode = 'native';
      setCursorMode(M.decideCursorMode({ nativeCapture: true }));
      state.srcW = nat.width; state.srcH = nat.height;
      await startNativeRecording({ wantMic, wantCam, wantSys });
      return;
    }
    setStatus(`Native capture unavailable (${nat ? nat.error : 'unknown'}) — recording in single-cursor mode instead.`);
  }

  let screenStream;
  try {
    // cursor:'never' is requested but Chromium on Windows ignores it and
    // bakes the real cursor in, so this path is ALWAYS single-cursor mode:
    // Glide draws no second cursor regardless of what the track reports.
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: 'never', frameRate: { ideal: 60, max: 60 } },
      // Linux has no Chromium loopback; system audio comes from a
      // PipeWire/Pulse monitor input device below, when one exists.
      audio: IS_LINUX ? false : wantSys,
    });
  } catch (e) {
    if (IS_LINUX) {
      const info = await getPlatformInfo();
      setStatus(info.session === 'wayland'
        ? 'Capture did not start — the system picker was cancelled, or no screen-cast portal is available on this desktop. Nothing was recorded.'
        : 'Could not start capture: ' + e.message);
      return;
    }
    try {
      screenStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: selectedSource.id, maxFrameRate: 60 } },
      });
    } catch (e2) {
      setStatus('Could not start capture: ' + e2.message);
      return;
    }
  }
  const vTrack = screenStream.getVideoTracks()[0];
  // Chromium does not implement the cursor constraint (verified: absent
  // from getSupportedConstraints, ignored on Windows) and may echo 'never'
  // from getSettings() while still baking the real cursor in. Never trust
  // that report: Chromium capture is single-cursor, full stop. Only the
  // native DXGI helper may enable the smoothed redrawn cursor.
  const settings = vTrack.getSettings ? vTrack.getSettings() : {};
  cursorSetting = settings.cursor || 'not reported by Chromium';
  setCursorMode(M.decideCursorMode({ nativeCapture: false, trackCursorSetting: settings.cursor || null }));
  state.srcW = settings.width || 1920;
  state.srcH = settings.height || 1080;

  // Mix mic + system audio into one track.
  const tracks = [vTrack];
  const audioTracks = [...screenStream.getAudioTracks()];
  pendingAudioSources = audioTracks.length ? ['system'] : [];
  micStream = null;
  if (wantMic) {
    try {
      micStream = await getMicStream();
      audioTracks.push(...micStream.getAudioTracks());
      if (micStream.getAudioTracks().length) pendingAudioSources.push('mic');
    } catch (e) { setStatus('Mic unavailable, recording without it — captions will have no voice track.'); }
  }
  sysAudioWarning = null;
  if (IS_LINUX && wantSys) {
    // PipeWire/Pulse monitor sources appear as input devices labelled
    // "... Monitor" once mic permission exposes labels. Pick one if it
    // exists; otherwise record without system audio and say so.
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const monitor = devices.find((d) => d.kind === 'audioinput' && /monitor/i.test(d.label || ''));
      if (monitor) {
        const monStream = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: { exact: monitor.deviceId },
            echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          video: false,
        });
        audioTracks.push(...monStream.getAudioTracks());
        if (monStream.getAudioTracks().length) pendingAudioSources.push('system');
        sysAudioStream = monStream;
      } else {
        sysAudioWarning = 'No system-audio monitor device found on this Linux setup — recording without system audio.';
      }
    } catch (e) {
      sysAudioWarning = 'System audio monitor could not be opened — recording without system audio.';
    }
  }
  if (audioTracks.length) {
    audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    audioTracks.forEach((t) => audioCtx.createMediaStreamSource(new MediaStream([t])).connect(dest));
    tracks.push(...dest.stream.getAudioTracks());
  }
  recStream = new MediaStream(tracks);

  if (wantCam) await startCamRecorder(); else { camRecorder = null; camWarning = null; }

  recChunks = [];
  recorder = new MediaRecorder(recStream, {
    mimeType: pickMime(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) || undefined,
    videoBitsPerSecond: 14_000_000,
  });
  recorder.ondataavailable = (e) => e.data.size && recChunks.push(e.data);
  recorder.onstop = finishRecording;

  // Timing calibration: cursor tracking starts first; the video clock is
  // anchored to MediaRecorder.onstart, and cursor samples are rebased to
  // that same epoch, so click timestamps align with video within a frame.
  const trackInfo = await window.glideAPI.trackStart();
  trackStartEpoch = trackInfo.startedAt || Date.now();
  recStartEpoch = Date.now();
  recorder.onstart = () => {
    recStartEpoch = Date.now();
    timingOffsetMs = recStartEpoch - trackStartEpoch;
    pauseClock = PauseClock.createPauseClock(recStartEpoch);
    recPaused = false;
  };
  recorder.start(250);
  setRecordBtn(true); updateBusy();
  $('recStatus').classList.remove('hidden');
  $('exportBtn').disabled = true;
  showRecordingOverlay(!!micStream);
  recTimerInt = setInterval(() => { $('recTimer').textContent = fmtTime(pauseClock ? pauseClock.elapsedMs() : Date.now() - recStartEpoch); }, 250);
  setStatus(IS_LINUX
    ? ('Recording — ' + (trackInfo.clickDetection === 'xinput'
        ? 'click tracking on (xinput).'
        : trackInfo.cursorTracking === 'unavailable'
          ? 'Wayland blocks cursor/click tracking, so zooms are manual on the timeline.'
          : 'cursor position tracked; click detection unavailable (no xinput), zooms will use cursor pauses.')
      + ' No pill on Linux; stop from Glide or Ctrl+Shift+S.'
      + (sysAudioWarning ? ' ' + sysAudioWarning : ''))
    : trackInfo.clickDetection === 'koffi'
    ? 'Recording — click tracking on. The overlay pill at the top is not captured; stop from it or Ctrl+Shift+S.'
    : 'Recording — click detection unavailable on this machine, zooms will use cursor pauses. The overlay pill is not captured.');
  if ($('minimizeOn').checked) window.glideAPI.minimize();
}
$('recordStart').addEventListener('click', startRecording);
window.glideAPI.onStopRecording(() => { if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) stopRecording(); });

function selectedCamId() {
  const sel = $('camSelect');
  return sel && sel.value ? sel.value : (localStorage.getItem('glideCamId') || '');
}
async function refreshCameraDevices() {
  const sel = $('camSelect');
  if (!sel) return [];
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    if ($('camSelectNote')) $('camSelectNote').textContent = 'No camera access in this environment — recording continues without the bubble.';
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter((d) => d.kind === 'videoinput');
    const saved = localStorage.getItem('glideCamId') || '';
    sel.innerHTML = '<option value="">Default camera</option>';
    cams.forEach((d, i) => {
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || `Camera ${i + 1}`;
      sel.appendChild(opt);
    });
    if (saved && cams.some((d) => d.deviceId === saved)) sel.value = saved;
    if ($('camSelectNote')) $('camSelectNote').textContent = cams.length
      ? `${cams.length} camera${cams.length === 1 ? '' : 's'} found — bubble is optional; denial or no camera never blocks recording.`
      : 'No camera found — recording will continue without the bubble.';
    return cams;
  } catch (_) { return []; }
}
// Optional webcam: any failure (denied / missing / busy) records without
// the bubble and explains itself — it never blocks the screen recording.
async function startCamRecorder() {
  camChunks = []; camWarning = null;
  const deviceId = selectedCamId();
  const constraints = (id) => ({
    video: id ? { deviceId: { exact: id }, width: { ideal: 640 }, height: { ideal: 640 } }
      : { width: { ideal: 640 }, height: { ideal: 640 } },
    audio: false,
  });
  try {
    try { camStream = await navigator.mediaDevices.getUserMedia(constraints(deviceId)); }
    catch (e) {
      if (deviceId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
        camStream = await navigator.mediaDevices.getUserMedia(constraints(''));
      } else throw e;
    }
    camRecorder = new MediaRecorder(camStream, { mimeType: pickMime(['video/webm;codecs=vp9', 'video/webm']) || undefined });
    camRecorder.ondataavailable = (e) => e.data.size && camChunks.push(e.data);
    camRecorder.start(250);
    refreshCameraDevices(); // labels appear after permission
    return true;
  } catch (e) {
    camRecorder = null; camStream = null;
    camWarning = M.cameraErrorNote(e);
    setStatus(camWarning);
    return false;
  }
}

async function startNativeRecording({ wantMic, wantCam, wantSys }) {
  // Audio (mic + optional system loopback) recorded separately and synced
  // in the editor; native helper is video-only.
  const audioTracks = [];
  pendingAudioSources = [];
  if (wantSys) {
    try {
      sysAudioStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      audioTracks.push(...sysAudioStream.getAudioTracks());
      if (sysAudioStream.getAudioTracks().length) pendingAudioSources.push('system');
      // Video track is kept alive only to hold the loopback session; it is
      // never shown or saved (native frames are the recording).
    } catch (e) { sysAudioStream = null; }
  }
  micStream = null;
  if (wantMic) {
    try {
      micStream = await getMicStream();
      audioTracks.push(...micStream.getAudioTracks());
      if (micStream.getAudioTracks().length) pendingAudioSources.push('mic');
    } catch (e) { micStream = null; setStatus('Mic unavailable, recording without it — captions will have no voice track.'); }
  }
  audioChunks = []; audioRecorder = null;
  if (audioTracks.length) {
    audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    audioTracks.forEach((t) => audioCtx.createMediaStreamSource(new MediaStream([t])).connect(dest));
    audioRecorder = new MediaRecorder(dest.stream, { mimeType: pickMime(['audio/webm;codecs=opus', 'audio/webm']) || undefined });
    audioRecorder.ondataavailable = (e) => e.data.size && audioChunks.push(e.data);
    audioRecorder.start(250);
  }
  if (wantCam) await startCamRecorder(); else { camRecorder = null; camWarning = null; }

  const trackInfo = await window.glideAPI.trackStart();
  trackStartEpoch = trackInfo.startedAt || Date.now();
  recStartEpoch = Date.now();
  timingOffsetMs = recStartEpoch - trackStartEpoch;
  pauseClock = PauseClock.createPauseClock(recStartEpoch);
  recPaused = false;
  recorder = { state: 'recording', native: true };
  setRecordBtn(true); updateBusy();
  $('recStatus').classList.remove('hidden');
  $('exportBtn').disabled = true;
  showRecordingOverlay(!!micStream);
  recTimerInt = setInterval(() => { $('recTimer').textContent = fmtTime(pauseClock ? pauseClock.elapsedMs() : Date.now() - recStartEpoch); }, 250);
  setStatus('Recording (native capture, cursor-free frames — smoothed cursor will be drawn). The overlay pill at the top is not captured; stop from it or Ctrl+Shift+S.');
  if ($('minimizeOn').checked) window.glideAPI.minimize();
}

async function togglePauseRecording() {
  if (!recorder || recorder.state !== 'recording' || !pauseClock) return false;
  const now = Date.now();
  if (!recPaused) {
    pauseClock.pause(now);
    recPaused = true;
    if (recMode === 'native') {
      if (window.glideAPI.nativePause) await window.glideAPI.nativePause(true).catch(() => {});
      if (audioRecorder && audioRecorder.state === 'recording') audioRecorder.pause();
      if (camRecorder && camRecorder.state === 'recording') camRecorder.pause();
    } else {
      if (recorder.pause) recorder.pause();
      if (camRecorder && camRecorder.state === 'recording') camRecorder.pause();
    }
    $('recStatus').classList.add('paused');
    setStatus('Recording paused — paused time will be cut out. Ctrl+Shift+P or the overlay pill resumes.');
  } else {
    pauseClock.resume(now);
    recPaused = false;
    if (recMode === 'native') {
      if (window.glideAPI.nativePause) await window.glideAPI.nativePause(false).catch(() => {});
      if (audioRecorder && audioRecorder.state === 'paused') audioRecorder.resume();
      if (camRecorder && camRecorder.state === 'paused') camRecorder.resume();
    } else {
      if (recorder.resume) recorder.resume();
      if (camRecorder && camRecorder.state === 'paused') camRecorder.resume();
    }
    $('recStatus').classList.remove('paused');
    setStatus('Recording resumed.');
  }
  if (window.glideAPI.overlayUpdate) {
    window.glideAPI.overlayUpdate({
      startedAt: recStartEpoch,
      pausedTotal: pauseClock.pausedTotalMs(now),
      pausedAt: recPaused ? now : null,
    }).catch(() => {});
  }
  $('recTimer').textContent = fmtTime(pauseClock.elapsedMs());
  return recPaused;
}
if (window.glideAPI.onPauseRecording) window.glideAPI.onPauseRecording(() => togglePauseRecording());

function stopRecording() {
  hideRecordingOverlay();
  if (recMode === 'native' && recorder && recorder.state === 'recording') { finishNativeRecording(); return; }
  if (recorder && (recorder.state === 'recording' || recorder.state === 'paused')) recorder.stop();
  if (camRecorder && (camRecorder.state === 'recording' || camRecorder.state === 'paused')) camRecorder.stop();
}

function stopRecorderAsync(rec) {
  return new Promise((res) => {
    if (!rec || (rec.state !== 'recording' && rec.state !== 'paused')) return res();
    rec.onstop = () => res();
    try { rec.stop(); } catch (_) { res(); }
  });
}

async function finishNativeRecording() {
  hideRecordingOverlay();
  recorder = { state: 'inactive', native: true };
  clearInterval(recTimerInt);
  const elapsed = pauseClock ? pauseClock.elapsedMs() : Date.now() - recStartEpoch;
  await Promise.all([stopRecorderAsync(audioRecorder), stopRecorderAsync(camRecorder)]);
  const nat = await window.glideAPI.nativeStop().catch((e) => ({ ok: false, error: e.message }));
  const track = await window.glideAPI.trackStop();
  [micStream, camStream, sysAudioStream].forEach((st) => st && st.getTracks().forEach((t) => t.stop()));
  sysAudioStream = null;
  if (audioCtx) audioCtx.close().catch(() => {});
  window.glideAPI.restore();
  setRecordBtn(false); updateBusy();
  $('recStatus').classList.add('hidden');
  $('exportBtn').disabled = false;
  if (!nat || !nat.ok) {
    setStatus('Native capture failed to produce a file: ' + (nat ? nat.error : 'unknown') + ' — please record again.');
    return;
  }
  setElementSource(srcVideo, 'file:///' + nat.path.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/'));
  state.mediaPaths = { clip: nat.path, cam: null, audio: null, music: null, voiceover: null };
  state.mediaBlobs = {
    clip: null,
    cam: camChunks.length ? new Blob(camChunks, { type: 'video/webm' }) : null,
    audio: audioChunks.length ? new Blob(audioChunks, { type: 'audio/webm' }) : null,
    music: null, voiceover: null,
  };
  state.mediaExts = { clip: 'mp4', cam: 'webm', audio: 'webm', music: 'mp3', voiceover: 'webm' };
  state.hasCam = camChunks.length > 0;
  if (state.hasCam) setElementSource(camVideo, state.mediaBlobs.cam); else releaseElementSource(camVideo);
  state.hasAudio = audioChunks.length > 0;
  state.audioBlob = state.hasAudio ? new Blob(audioChunks, { type: 'audio/webm' }) : null;
  if (state.hasAudio) setElementSource(audioEl, state.audioBlob); else releaseElementSource(audioEl);
  if (nat.width) { state.srcW = nat.width; state.srcH = nat.height; }
  finishCommon(track, nat.durationMs || elapsed,
    `Mode: native full-screen capture (DXGI, ${nat.frames || '?'} frames) · smoothed cursor drawn by Glide — frames had no real cursor`);
}

async function finishRecording() {
  hideRecordingOverlay();
  clearInterval(recTimerInt);
  const elapsed = pauseClock ? pauseClock.elapsedMs() : Date.now() - recStartEpoch;
  const track = await window.glideAPI.trackStop();
  [recStream, micStream, camStream, sysAudioStream].forEach((s) => s && s.getTracks().forEach((t) => t.stop()));
  sysAudioStream = null;
  if (audioCtx) audioCtx.close().catch(() => {});
  window.glideAPI.restore();
  setRecordBtn(false); updateBusy();
  $('recStatus').classList.add('hidden');
  $('exportBtn').disabled = false;

  const blob = new Blob(recChunks, { type: 'video/webm' });
  state.mediaPaths = { clip: null, cam: null, audio: null, music: null, voiceover: null };
  state.mediaBlobs = {
    clip: blob,
    cam: camChunks.length ? new Blob(camChunks, { type: 'video/webm' }) : null,
    audio: null, music: null, voiceover: null,
  };
  state.mediaExts = { clip: 'webm', cam: 'webm', audio: 'webm', music: 'mp3', voiceover: 'webm' };
  setElementSource(srcVideo, blob);
  state.hasCam = camChunks.length > 0;
  if (state.hasCam) setElementSource(camVideo, state.mediaBlobs.cam); else releaseElementSource(camVideo);
  releaseElementSource(audioEl);
  state.hasAudio = false;
  state.audioBlob = blob; // Chromium recording may carry mic/system audio in-file
  finishCommon(track, elapsed,
    IS_LINUX
      ? `Mode: single-cursor (Linux ${selectedSource && selectedSource.id === 'portal' ? 'portal/PipeWire' : 'Chromium X11'} capture) · real cursor in recording, Glide draws no second cursor`
      : `Mode: single-cursor (${selectedSource && selectedSource.id.startsWith('screen') ? 'Chromium screen' : 'Chromium window'} capture${selectedSource ? ` "${selectedSource.name}"` : ''}) · real cursor in recording, Glide draws no second cursor`);
}

function finishCommon(track, elapsed, modeNote) {

  // Normalize cursor samples into source coordinates. Samples taken while
  // paused are dropped and later timestamps shift back by the paused total,
  // matching the paused-out video/audio.
  const b = recDisplayBounds || { x: 0, y: 0, width: state.srcW, height: state.srcH };
  const mappedSamples = pauseClock
    ? PauseClock.adjustSamples(track.samples, pauseClock)
    : track.samples.map((s) => Object.assign({}, s, { t: s.t - recStartEpoch }));
  state.samplesRaw = mappedSamples.map((s) => ({
    t: s.t,
    x: M.clamp((s.x - b.x) / b.width, 0, 1),
    y: M.clamp((s.y - b.y) / b.height, 0, 1),
    down: s.down,
  })).filter((s) => s.t >= -100 && s.t <= elapsed + 100);

  // Clicks = mouse-down transitions, sub-sample interpolated.
  state.clicks = M.extractClicks(state.samplesRaw).filter((c) => c.t >= 0);
  let clickNote = `${state.clicks.length} clicks tracked`;
  if (track.cursorTracking === 'unavailable' || state.samplesRaw.length === 0) {
    // Wayland: no cursor samples exist by design — no invented zooms.
    state.clicks = [];
    clickNote = 'cursor/click tracking unavailable on Wayland — add zooms manually';
  } else if ((track.clickDetection !== 'koffi' && track.clickDetection !== 'xinput') || state.clicks.length === 0) {
    state.clicks = dwellClicks(state.samplesRaw);
    clickNote = `click detection unavailable — ${state.clicks.length} zooms guessed from cursor pauses`;
  }

  setCursorMode(recMode === 'native' ? 'native' : 'single'); // double-cursor guard: redraw only for cursor-free native frames
  state.mode = 'recorded'; state.sourceKind = 'recording'; state.importedName = null; state.dirtyProject = true;
  state.captionSegments = []; state.captionError = null; state.manualCaptionSuppressed = false; state.projectPath = null; state.projectName = 'My recording';
  state.audioSources = pendingAudioSources.slice();
  const keepCaptionsOn = state.captionsOn, keepCaptionAuto = state.captionAuto;
  savedProjectSignature = null; recPaused = false;
  $('recStatus').classList.remove('paused');
  updateBusy();
  state.duration = elapsed;
  applyDefaultSettings(); // auto-made timeline + defaults = Reset target
  const recPreset = applyDefaultPreset();
  state.captionsOn = recPreset ? state.captionsOn : keepCaptionsOn; state.captionAuto = keepCaptionAuto; // user caption prefs survive
  if (pendingAreaClip) {
    // Area clip is already composited: editor must show/export it exact —
    // no padding, no background, no bubble, no second zoom/cursor layer.
    state.areaClip = pendingAreaClip; pendingAreaClip = null;
    state.format = state.areaClip.cameraOn ? '9:16' : (state.areaClip.width >= state.areaClip.height ? '16:9' : '9:16');
    state.padding = 0; state.bgKind = 'none'; state.shadow = 0; state.radius = 0;
    state.zoomOn = false; state.cursorShow = false; state.faceOn = false;
    state.rippleOn = false; state.trailOn = false; state.clickSoundOn = false;
    state.exportQuality = '1080'; state.exportFps = 30; state.exportKind = 'video';
    state.clicks = []; state.samplesRaw = [];
  } else state.areaClip = null;
  state.trimStart = 0; state.trimEnd = elapsed;
  state.manualZooms = []; state.excludedClicks = new Set(); state.zoomOverrides = new Map();
  state.speedSegments = []; state.selectedSpeedSeg = null; state.selectedZoom = null;
  state.cameraSegments = state.hasCam ? [{ id: ++camSegSeq, start: 0, end: elapsed, enabled: true }] : [];
  state.selectedCamSeg = null;
  applyVolume();
  loadWaveform(state.audioBlob || null);
  $('audioNote').textContent = (state.hasAudio || state.audioBlob)
    ? 'Volume/mute apply to playback and export'
    : 'No audio in this recording';
  $('docName').textContent = 'My recording';
  renderCameraBlocks(); renderCamSegList();
  $('cameraNote').textContent = state.hasCam
    ? 'Camera recorded. Bubble shows only inside enabled camera segments; drag it on the preview to move, drag its handle to resize.'
    : (camWarning || 'No camera recorded. Webcam is optional — turn on “Webcam bubble” in the Record sheet to capture one; no camera or denied permission never blocks recording.');
  syncAllControls();
  rebuildMotion();
  renderCaptionSegList(); renderAnnotationBlocks(); renderAnnList(); syncAnnEditor();
  renderAudioBlocks(); syncAudioPanel();
  captureDefaults();
  if (state.voiceCleanup.enabled) applyVoiceCleanup();
  seek(0);
  const cursorNote = modeNote || (state.cursorMode === 'native'
    ? 'Mode: native capture · smoothed cursor drawn by Glide'
    : 'Mode: single-cursor · real cursor in recording, Glide draws no second cursor');
  setStatus(state.areaClip
    ? `Recorded ${fmtTime(elapsed)} · ${cursorNote}. Press play to preview, then Export for MP4.`
    : `Recorded ${fmtTime(elapsed)} · ${clickNote} · cursor/video offset calibrated ${timingOffsetMs}ms · ${cursorNote}.${camWarning && !state.hasCam ? ' ' + camWarning : ''} Press play — zooms are already placed.`);
  play();
  refreshCaptionAudioInfo().then((info) => maybeAutoGenerateCaptions('recording', info));
}

// Fallback zoom points: cursor arrives somewhere and stays ~700ms.
function dwellClicks(samples) {
  const out = [];
  let anchor = null, anchorT = 0, lastOut = -4000;
  for (const s of samples) {
    if (!anchor || Math.hypot(s.x - anchor.x, s.y - anchor.y) > 0.03) { anchor = s; anchorT = s.t; continue; }
    if (s.t - anchorT > 700 && s.t - lastOut > 3500) {
      out.push({ t: anchorT + 350, x: anchor.x, y: anchor.y });
      lastOut = s.t;
      anchor = null;
    }
  }
  return out;
}

// ---------- export ----------
async function exportVideo(opts) {
  if (state.voiceCleanup.enabled) await applyVoiceCleanup();
  const test = opts && opts.test;
  if (state.exporting) return null;
  if (typeof recorder !== 'undefined' && recorder && recorder.state === 'recording') {
    setStatus('Stop the recording before exporting.'); return null;
  }
  pause();
  state.exporting = true; state.exportCancelled = false;
  $('exportOverlay').classList.remove('hidden');
  $('exportBtn').disabled = true; $('recordBtn').disabled = true;
  updateBusy();

  const gif = !test && state.exportKind === 'gif';
  const quality = (opts && opts.quality) || state.exportQuality;
  const fps = (opts && opts.fps) || state.exportFps;
  const gifFps = state.gifFps, gifWidth = state.gifWidth;
  const prevW = canvas.width, prevH = canvas.height;
  const dims = (!gif && state.areaClip)
    ? { width: state.areaClip.width, height: state.areaClip.height }
    : XOpts.exportDimensions(state.format, quality, state.srcW, state.srcH);
  if (gif) {
    const gd = XOpts.gifDimensions(state.format, gifWidth);
    canvas.width = gd.width; canvas.height = gd.height;
  } else {
    canvas.width = dims.width; canvas.height = dims.height;
  }
  // Preview canvas is capped for lag (v0.15.3); export renders full-size
  // here, and the demo source upsizes only for the export.
  if (state.mode === 'demo') { demoCanvas.width = Demo.W; demoCanvas.height = Demo.H; }

  // Trim + speed: source range [trimStart, trimEnd] plays at state.speed,
  // so the exported file lasts span/speed.
  const speed = test ? 1 : state.speed;
  const speedSegs = test ? [] : state.speedSegments;
  // v0.14: export follows the clip playlist (split/duplicate/delete).
  const exportEntries = test
    ? [{ seg: { id: 'test', sourceStart: 0, sourceEnd: Math.min(4000, state.duration), speed: 1 },
        index: 0, start: 0, end: Math.min(4000, state.duration) }]
    : clipPlaylist();
  let exportIdx = 0;
  const srcStart = exportEntries.length ? exportEntries[0].start : state.trimStart;
  const srcEnd = exportEntries.length ? exportEntries[exportEntries.length - 1].end : state.trimEnd;
  const rangeOut = (a, b) => M.outputDurationMs(a, b, speedSegs, speed);
  const exportDuration = test
    ? rangeOut(srcStart, srcEnd)
    : ClipSegs.outputDuration(state.clipSegments, state.trimStart, state.trimEnd, rangeOut);
  const exportSpeedAt = (t) => {
    const e = exportEntries[Math.min(exportIdx, Math.max(0, exportEntries.length - 1))];
    return M.speedAt(speedSegs, t, speed) * (e ? (e.seg.speed || 1) : 1);
  };

  const stream = canvas.captureStream(gif ? gifFps : fps);
  let exportAudioCtx = null, exportMusicGain = null, exportClickDest = null;
  const exportVoiceGains = new Map(); // voiceover segment id -> gain node
  const exportRegions = currentSpeechRegions();
  if (!gif && (state.mode === 'recorded' || state.music || state.voiceovers.length || (state.clickSoundOn && state.clicks.length))) {
    try {
      // One WebAudio graph for clip + music + voiceover. Music gain is
      // automated per tick with the same fade/duck math as preview, so
      // exported ducking matches what was heard. Speed segments apply to
      // every element's playbackRate, keeping tracks aligned to source time.
      const tracks = [];
      if (state.mode === 'recorded' && srcVideo.captureStream && !state.voiceCleanupClipApplied) {
        srcVideo.captureStream().getAudioTracks().forEach((t) => tracks.push(t));
      }
      if ((state.hasAudio || state.voiceCleanupClipApplied) && audioEl.captureStream) {
        audioEl.captureStream().getAudioTracks().forEach((t) => tracks.push(t));
      }
      const musicTracks = (state.music && musicEl.captureStream)
        ? musicEl.captureStream().getAudioTracks() : [];
      const voiceTrackList = state.voiceovers
        .filter((v) => !voiceMediaFor(v).missing && voiceElFor(v).captureStream)
        .map((v) => ({ seg: v, tracks: voiceElFor(v).captureStream().getAudioTracks() }))
        .filter((x) => x.tracks.length);
      const voiceTracks = voiceTrackList.flatMap((x) => x.tracks);
      if (tracks.length || musicTracks.length || voiceTracks.length || (state.clickSoundOn && state.clicks.length)) {
        exportAudioCtx = new AudioContext();
        const dest = exportAudioCtx.createMediaStreamDestination();
        const gain = exportAudioCtx.createGain();
        gain.gain.value = clipGain(); // clip mute silences clip only
        gain.connect(dest);
        tracks.forEach((t) => exportAudioCtx.createMediaStreamSource(new MediaStream([t])).connect(gain));
        if (musicTracks.length) {
          exportMusicGain = exportAudioCtx.createGain();
          exportMusicGain.gain.value = masterGain() * (state.music && Tracks.isMuted(state.tracks, state.music, 'music') ? 0 : Aud.musicGainAt(state.music, srcStart, exportRegions, state.ducking));
          exportMusicGain.connect(dest);
          musicTracks.forEach((t) => exportAudioCtx.createMediaStreamSource(new MediaStream([t])).connect(exportMusicGain));
        }
        voiceTrackList.forEach(({ seg, tracks: vTracks }) => {
          const g = exportAudioCtx.createGain();
          g.gain.value = masterGain() * (Tracks.isMuted(state.tracks, seg, 'voiceover') ? 0 : Aud.voiceGainAt(seg, srcStart));
          g.connect(dest);
          vTracks.forEach((t) => exportAudioCtx.createMediaStreamSource(new MediaStream([t])).connect(g));
          exportVoiceGains.set(seg.id, g);
        });
        exportClickDest = dest;
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
    } catch (_) { /* video-only export */ }
  }
  const mime = gif ? '' : pickMime([
    // H.264 MP4 first (what Instagram/YouTube want). Generic 'video/mp4'
    // is last: Chromium fills it with VP9, which many players reject.
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ]);
  const videoBitsPerSecond = XOpts.bitrateFor(canvas.width, canvas.height, fps) * 1_000_000;
  let rec = null, chunks = [], done = Promise.resolve();
  if (!gif) {
    rec = new MediaRecorder(stream, {
      mimeType: mime || undefined,
      videoBitsPerSecond,
      audioBitsPerSecond: 192_000,
    });
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    done = new Promise((res) => { rec.onstop = res; });
  }
  const gifFrames = [];
  const gifCanvas = document.createElement('canvas');
  let lastGifAt = -Infinity;

  seek(srcStart, 0);
  // Let the seek land before rolling.
  await new Promise((r) => setTimeout(r, 350));
  if (exportAudioCtx && exportClickDest && state.clickSoundOn) {
    const base = exportAudioCtx.currentTime + 0.03;
    exportEntries.forEach((entry, ei) => {
      for (const click of state.clicks) {
        if (click.t < entry.start || click.t > entry.end) continue;
        const at = base + ClipSegs.outputElapsed(state.clipSegments, state.trimStart, state.trimEnd,
          test ? 0 : ei, click.t, rangeOut) / 1000;
        scheduleClickSound(exportAudioCtx, exportClickDest, at, state.clickSoundStyle,
          state.clickSoundVolume * state.volume);
      }
    });
  }
  if (rec) rec.start(250);
  const t0 = performance.now();
  if (state.mode === 'recorded') {
    const spInit = exportSpeedAt(srcStart);
    srcVideo.playbackRate = spInit; camVideo.playbackRate = spInit;
    audioEl.playbackRate = spInit; audioEl.preservesPitch = true; srcVideo.preservesPitch = true;
    srcVideo.play().catch(() => {});
    if (state.hasCam) camVideo.play().catch(() => {});
    if (state.hasAudio) { audioEl.currentTime = srcStart / 1000; audioEl.play().catch(() => {}); }
  }
  if (!gif && (state.music || state.voiceovers.length)) {
    const spInit2 = exportSpeedAt(srcStart);
    const mPos0 = Aud.musicTimeAt(state.music, srcStart);
    if (mPos0 !== null) {
      musicEl.playbackRate = spInit2; musicEl.preservesPitch = true;
      musicEl.currentTime = mPos0 / 1000; musicEl.volume = 1;
      musicEl.play().catch(() => {});
    }
    state.voiceovers.forEach((v) => {
      const el = voiceElFor(v);
      const vPos0 = Aud.voiceTimeAt(v, srcStart);
      if (vPos0 !== null && !voiceMediaFor(v).missing) {
        el.playbackRate = spInit2; el.preservesPitch = true;
        el.currentTime = vPos0 / 1000; el.volume = 1;
        el.play().catch(() => {});
      }
    });
  }
  let demoSrc = srcStart, lastTick = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      const nowMs = performance.now();
      if (state.mode !== 'recorded') demoSrc += (nowMs - lastTick) * exportSpeedAt(demoSrc);
      lastTick = nowMs;
      if (state.mode === 'recorded') {
        const spNow = exportSpeedAt(srcVideo.currentTime * 1000);
        if (Math.abs(srcVideo.playbackRate - spNow) > 0.01) {
          srcVideo.playbackRate = spNow; camVideo.playbackRate = spNow; audioEl.playbackRate = spNow;
          musicEl.playbackRate = spNow; voiceEls.forEach((el) => { el.playbackRate = spNow; });
        }
      }
      if (!gif && (state.music || state.voiceovers.length)) {
        const tNow = state.mode === 'recorded' ? srcVideo.currentTime * 1000 : demoSrc;
        const spNow2 = exportSpeedAt(tNow);
        musicEl.playbackRate = spNow2; voiceEls.forEach((el) => { el.playbackRate = spNow2; });
        const mPos = Aud.musicTimeAt(state.music, tNow);
        if (mPos !== null) {
          if (musicEl.paused) { musicEl.currentTime = mPos / 1000; musicEl.volume = 1; musicEl.play().catch(() => {}); }
          else if (Math.abs(musicEl.currentTime * 1000 - mPos) > 400) musicEl.currentTime = mPos / 1000;
        } else if (!musicEl.paused) musicEl.pause();
        state.voiceovers.forEach((v) => {
          const el = voiceElFor(v);
          const vPos = Aud.voiceTimeAt(v, tNow);
          if (vPos !== null && !voiceMediaFor(v).missing) {
            // Element volume may be 0 from preview gain outside the
            // segment; export gain nodes own the level (v0.15.3 loop no
            // longer raises it per-frame during export).
            if (el.paused) { el.currentTime = vPos / 1000; el.volume = 1; el.play().catch(() => {}); }
            else if (Math.abs(el.currentTime * 1000 - vPos) > 400) el.currentTime = vPos / 1000;
          } else if (!el.paused) el.pause();
        });
        if (exportMusicGain) {
          exportMusicGain.gain.setTargetAtTime(
            masterGain() * (state.music && Tracks.isMuted(state.tracks, state.music, 'music') ? 0 : Aud.musicGainAt(state.music, tNow, exportRegions, state.ducking)),
            exportAudioCtx.currentTime, 0.03);
        }
        exportVoiceGains.forEach((g, id) => {
          const seg = state.voiceovers.find((v) => v.id === id);
          g.gain.setTargetAtTime(masterGain() * (Tracks.isMuted(state.tracks, seg, 'voiceover') ? 0 : Aud.voiceGainAt(seg, tNow)),
            exportAudioCtx.currentTime, 0.03);
        });
      }
      const srcElapsed = state.mode === 'recorded'
        ? srcVideo.currentTime * 1000
        : demoSrc;
      const entry = exportEntries[Math.min(exportIdx, Math.max(0, exportEntries.length - 1))];
      state.time = Math.min(srcElapsed, entry ? entry.end : srcEnd);
      render(state.time);
      if (gif && performance.now() - lastGifAt >= 1000 / gifFps) {
        lastGifAt = performance.now();
        gifCanvas.width = canvas.width; gifCanvas.height = canvas.height;
        const gctx = gifCanvas.getContext('2d');
        gctx.drawImage(canvas, 0, 0);
        gifFrames.push({
          width: canvas.width, height: canvas.height,
          data: gctx.getImageData(0, 0, canvas.width, canvas.height).data,
        });
      }
      const outElapsed = test ? rangeOut(srcStart, state.time)
        : ClipSegs.outputElapsed(state.clipSegments, state.trimStart, state.trimEnd, exportIdx, state.time, rangeOut);
      $('exportBar').style.width = `${exportDuration ? (outElapsed / exportDuration) * 100 : 100}%`;
      const eta = XOpts.etaMs(performance.now() - t0, exportDuration ? outElapsed / exportDuration : 0);
      $('exportSub').textContent = `Rendering ${fmtTime(outElapsed)} / ${fmtTime(exportDuration)}${eta != null && eta > 800 ? ` · ~${fmtTime(eta)} left` : ''} · ${gif ? `GIF ${canvas.width}px ${gifFps}fps` : `${mime.includes('mp4') ? 'MP4 H.264' : 'WebM VP9'} · ${canvas.width}×${canvas.height} · ${fps}fps · ${Math.round(videoBitsPerSecond / 1e6)} Mbps`}${speedSegs.length ? ' · speed segments' : speed !== 1 ? ` · ${speed}×` : ''}`;
      const atEntryEnd = entry && state.time >= entry.end - 20;
      if (!state.exportCancelled && atEntryEnd && exportIdx + 1 < exportEntries.length) {
        exportIdx += 1;
        demoSrc = exportEntries[exportIdx].start;
        seek(demoSrc, exportIdx);
        if (state.mode === 'recorded') {
          srcVideo.play().catch(() => {});
          if (state.hasCam) camVideo.play().catch(() => {});
          if (state.hasAudio || state.voiceCleanupClipApplied) audioEl.play().catch(() => {});
        }
        setTimeout(tick, gif ? 30 : 16);
      }
      else if (state.exportCancelled || atEntryEnd || (state.mode === 'recorded' && srcVideo.ended)) resolve();
      else setTimeout(tick, gif ? 30 : 16);
    };
    tick();
  });
  if (rec) { rec.stop(); await done; }
  if (state.mode === 'recorded') { srcVideo.pause(); camVideo.pause(); if (state.hasAudio) audioEl.pause(); }
  musicEl.pause(); voiceEl.pause(); voiceEls.forEach((el) => el.pause());
  if (exportAudioCtx) exportAudioCtx.close().catch(() => {});

  if (state.exportCancelled && !test) {
    canvas.width = prevW; canvas.height = prevH;
    state.exporting = false; state.exportCancelled = false;
    applyPreviewSize();
    $('exportOverlay').classList.add('hidden');
    $('exportBtn').disabled = false; $('recordBtn').disabled = false;
    seek(state.trimStart); updateBusy();
    setStatus('Export cancelled — nothing saved.');
    return null;
  }
  let ext, buffer, durationFixed = false;
  if (gif) {
    ext = 'gif';
    buffer = window.GlideGif.encodeGif(gifFrames, Math.round(100 / gifFps)).buffer;
  } else {
    ext = mime.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: mime || 'video/webm' });
    buffer = await blob.arrayBuffer();
    // MediaRecorder writes no duration metadata (WebM: no Duration element;
    // fragmented MP4: mvhd duration 0) — players show no total time and
    // scrubbing breaks. Patch in the exact rendered duration.
    const fixed = window.GlideFixDuration.fixDuration(new Uint8Array(buffer), exportDuration, mime);
    if (fixed.fixed) { buffer = fixed.buffer.buffer; durationFixed = true; }
  }

  canvas.width = prevW; canvas.height = prevH;
  state.exporting = false;
  applyPreviewSize();
  $('exportOverlay').classList.add('hidden');
  $('exportBtn').disabled = false; $('recordBtn').disabled = false;
  seek(state.trimStart);

  if (test) return { mime, ext, bytes: buffer.byteLength, buffer, durationMs: exportDuration, durationFixed,
    width: dims.width, height: dims.height, fps, quality };
  const exportName = XOpts.exportFileName(state.format, ext, new Date());
  const res = window.glideAPI.saveExport
    ? await window.glideAPI.saveExport(exportName, buffer)
    : await window.glideAPI.saveDialog(exportName, buffer);
  if (res && res.folder) state.exportsFolderPath = res.folder;
  if (res.saved) { /* exported, but project edits remain unsaved until Ctrl+S */ }
  updateBusy();
  setStatus(res.saved
    ? `Exported ${ext.toUpperCase()}${gif ? ` ${gifWidth}px ${gifFps}fps` : ` ${mime.includes('mp4') ? 'H.264' : 'VP9'} ${dims.width}×${dims.height} ${fps}fps`} · ${fmtTime(exportDuration)}${durationFixed ? ' · duration metadata written' : ''} (${(buffer.byteLength / 1048576).toFixed(1)} MB) to ${res.path} — folder icon opens the exports folder.`
    : res.error ? `Export failed: ${res.error}` : 'Export cancelled.');
  return { mime, ext, bytes: buffer.byteLength, durationMs: exportDuration, durationFixed };
}
$('exportBtn').addEventListener('click', () => openExportDialog());
$('exportCancel').addEventListener('click', () => { state.exportCancelled = true; $('exportSub').textContent = 'Cancelling…'; });

// ---------- v0.8: projects, autosave, captions, mic, export options ----------
let savedProjectSignature = null;
let autosaveMediaSignature = null;
function projectEditState() {
  const edit = snapshotState();
  edit.samplesRaw = state.samplesRaw;
  edit.duration = state.duration;
  return edit;
}
function buildProject() {
  return Proj.serializeProject({
    name: state.projectName || $('docName').textContent || 'Untitled',
    media: {
      kind: state.sourceKind, originalName: state.importedName || null,
      durationMs: state.duration, srcW: state.srcW, srcH: state.srcH,
      cursorMode: state.cursorMode, hasCam: state.hasCam, hasAudio: state.hasAudio,
      file: null, camFile: null, audioFile: null, musicFile: null, voiceoverFile: null, voiceoverFiles: [],
    },
    edit: projectEditState(),
  });
}
function currentSignature() {
  try {
    const proj = buildProject();
    delete proj.savedAt; // timestamp must not make every check dirty
    return Proj.stableStringify(proj);
  } catch (_) { return null; }
}
function isProjectDirty() {
  if (state.sourceKind === 'demo' && !state.projectPath) {
    // Demo with edits is still unsaved work worth warning about.
    return savedProjectSignature !== null && currentSignature() !== savedProjectSignature;
  }
  return currentSignature() !== savedProjectSignature;
}
function refreshDirtyUI() {
  const dirty = isProjectDirty();
  if ($('dirtyDot')) $('dirtyDot').classList.toggle('hidden', !dirty);
  document.title = `${dirty ? '• ' : ''}${state.projectName || 'Glide'} — Glide`;
  return dirty;
}
async function mediaFilesPayload(includeMedia) {
  if (!includeMedia) return [];
  const out = [];
  for (const role of ['clip', 'cam', 'audio', 'music']) {
    const blob = state.mediaBlobs[role];
    const path = state.mediaPaths[role];
    if (blob) out.push({ role, ext: state.mediaExts[role] || 'webm', buffer: await blob.arrayBuffer() });
    else if (path) out.push({ role, ext: state.mediaExts[role] || 'webm', sourcePath: path });
  }
  for (const v of state.voiceovers) {
    const m = voiceMediaFor(v);
    const blob = m.blob || audioBlobCache.get(v.id) || null;
    if (blob) out.push({ role: `voiceover-${v.id}`, ext: m.ext || 'webm', buffer: await blob.arrayBuffer() });
    else if (m.path) out.push({ role: `voiceover-${v.id}`, ext: m.ext || 'webm', sourcePath: m.path });
  }
  return out;
}
function mediaSignature() {
  const base = ['clip', 'cam', 'audio', 'music'].map((r) =>
    state.mediaBlobs[r] ? `blob:${state.mediaBlobs[r].size}` : state.mediaPaths[r] || '-').join('|');
  const vos = state.voiceovers.map((v) => {
    const m = voiceMediaFor(v);
    return `${v.id}:${m.blob ? 'blob:' + m.blob.size : m.path || '-'}`;
  }).join('|');
  return base + '|' + vos;
}
async function saveProject(saveAs) {
  if (!window.glideAPI.projectSave) { setStatus('Project save is available in the desktop app.'); return null; }
  // v0.14: demo projects save too (edits + voiceover/music segments) —
  // Save used to silently refuse on the demo, which read as a dead button.
  const missingTracks = [];
  if (state.music && !state.mediaBlobs.music && !state.mediaPaths.music) missingTracks.push('music');
  if (state.voiceovers.some((v) => { const m = voiceMediaFor(v); return !m.blob && !m.path && !audioBlobCache.get(v.id); })) {
    missingTracks.push('voiceover');
  }
  if (missingTracks.length && window.glideAPI.confirmDialog) {
    const go = await window.glideAPI.confirmDialog({
      title: 'Missing audio file', confirmLabel: 'Save anyway',
      message: `The ${missingTracks.join(' and ')} file is missing, so it cannot be copied into the project and will be silent when reopened. Locate it in the Audio panel first, or save anyway?`,
    }).catch(() => false);
    if (!go) { setStatus('Save cancelled — locate the missing file in the Audio panel, then Ctrl+S.'); return null; }
  }
  setStatus(saveAs ? 'Save as — pick where the project goes…' : 'Saving project…');
  const payload = {
    name: state.projectName || $('docName').textContent,
    project: buildProject(),
    mediaFiles: await mediaFilesPayload(true),
    existingPath: state.projectPath, saveAs: !!saveAs,
  };
  const res = await window.glideAPI.projectSave(payload).catch((e) => ({ saved: false, error: e.message }));
  if (res && res.saved) {
    state.projectPath = res.path;
    if (res.media) {
      // Future saves copy from the saved media files, no re-upload of blobs.
      const dir = res.path.replace(/[\\/][^\\/]*$/, '');
      const join = (rel) => rel ? dir + '/' + rel : null;
      if (res.media.file) { state.mediaPaths.clip = join(res.media.file); state.mediaBlobs.clip = null; }
      if (res.media.camFile) { state.mediaPaths.cam = join(res.media.camFile); state.mediaBlobs.cam = null; }
      if (res.media.audioFile) { state.mediaPaths.audio = join(res.media.audioFile); state.mediaBlobs.audio = null; }
      if (res.media.musicFile) { state.mediaPaths.music = join(res.media.musicFile); state.mediaBlobs.music = null; }
      (res.media.voiceoverFiles || []).forEach((vf) => {
        const seg = state.voiceovers.find((v) => v.id === vf.id);
        if (seg && vf.file) {
          const m = voiceMediaFor(seg);
          m.path = join(vf.file); m.blob = null; m.missing = false;
          m.ext = vf.file.split('.').pop().toLowerCase();
        }
      });
      syncVoiceAlias();
    }
    savedProjectSignature = currentSignature();
    state.dirtyProject = false;
    refreshDirtyUI(); updateBusy(); renderRecent(res.recent);
    if (window.glideAPI.autosaveClear) window.glideAPI.autosaveClear().catch(() => {});
    setStatus(`Project saved: ${res.path} (media copied beside it).${res.missingMedia && res.missingMedia.length ? ` ⚠ Could not copy: ${res.missingMedia.join(', ')} — that track will be silent when reopened.` : ''}`);
  } else if (res && res.cancelled) setStatus('Save cancelled.');
  else setStatus(`Project save failed: ${(res && res.error) || 'unknown error'}`);
  return res;
}
function fileUrl(p) { return ProjMedia.fileUrlForPath(p); }
async function applyLoadedProject(data, label) {
  // v0.16.1 atomic load: deserialize + validate + build the complete next
  // state BEFORE touching the current project. Any failure here leaves the
  // open project exactly as it was and says so in the status line.
  let next;
  try {
    if (!data || typeof data !== 'object') throw new Error('no project data received.');
    const proj = Proj.deserializeProject(data.project);
    const media = proj.media || {};
    const rawPaths = data.mediaPaths === undefined || data.mediaPaths === null
      ? {} : data.mediaPaths;
    if (typeof rawPaths !== 'object' || Array.isArray(rawPaths)) {
      throw new Error('Invalid Glide project: media paths must be an object.');
    }
    const cleanPath = (v) => {
      if (v === undefined || v === null) return null;
      if (typeof v !== 'string' || v.length > 4096) {
        throw new Error('Invalid Glide project: a media path is not a valid file path.');
      }
      return v || null;
    };
    const paths = {
      clip: cleanPath(rawPaths.clip), cam: cleanPath(rawPaths.cam),
      audio: cleanPath(rawPaths.audio), music: cleanPath(rawPaths.music),
      voiceover: cleanPath(rawPaths.voiceover), voiceovers: {},
    };
    if (rawPaths.voiceovers !== undefined && rawPaths.voiceovers !== null) {
      if (typeof rawPaths.voiceovers !== 'object' || Array.isArray(rawPaths.voiceovers)) {
        throw new Error('Invalid Glide project: voiceover paths must be an object.');
      }
      for (const [id, v] of Object.entries(rawPaths.voiceovers).slice(0, 500)) {
        if (SAFE_ID_RE.test(id)) paths.voiceovers[id] = cleanPath(v);
      }
    }
    if (media.kind !== 'demo' && !paths.clip) {
      setStatus('Project media file is missing next to the .glide file — cannot open this project. Your current project is unchanged.');
      return false;
    }
    const duration = Math.round(sNum(
      media.durationMs || (proj.edit && proj.edit.duration) || Demo.DURATION,
      Demo.DURATION, 300, 86400000));
    const extOf = (pth, dflt) => {
      const ext = pth && pth.includes('.') ? pth.split('.').pop().toLowerCase() : '';
      return /^[a-z0-9]{1,8}$/.test(ext) ? ext : dflt;
    };
    next = {
      proj, media, paths, duration, extOf,
      projectName: sStr(proj.name, 'Untitled', 200) || 'Untitled',
      projectPath: cleanPath(data.path),
      edit: sanitizeSnapshot(proj.edit || {}, duration),
      samplesRaw: sanitizeSamples(proj.edit && proj.edit.samplesRaw, duration),
      srcW: Math.round(sNum(media.srcW, Demo.W, 16, 16384)),
      srcH: Math.round(sNum(media.srcH, Demo.H, 16, 16384)),
      hasCam: !!media.hasCam && !!paths.cam,
      hasAudio: !!media.hasAudio && !!paths.audio,
    };
  } catch (e) {
    setStatus(`Could not open project: ${String((e && e.message) || e).slice(0, 300)} Your current project is unchanged.`);
    return false;
  }
  const { proj, media, paths, extOf } = next;
  // Best-effort rollback if the commit/render phase itself throws.
  const prev = {
    snapshot: snapshotState(), duration: state.duration,
    projectName: state.projectName, projectPath: state.projectPath,
    sourceKind: state.sourceKind, mode: state.mode,
    importedName: state.importedName, srcW: state.srcW, srcH: state.srcH,
    hasCam: state.hasCam, hasAudio: state.hasAudio,
    mediaPaths: state.mediaPaths, mediaBlobs: state.mediaBlobs,
    mediaExts: state.mediaExts, voiceMedia: state.voiceMedia,
    samplesRaw: state.samplesRaw, cursorMode: state.cursorMode,
    audioSources: state.audioSources, savedProjectSignature,
  };
  try {
    pause();
    state.projectName = next.projectName;
    state.projectPath = next.projectPath;
    state.sourceKind = media.kind || 'recording';
    state.mode = media.kind === 'demo' ? 'demo' : 'recorded';
    state.importedName = media.originalName || null;
    state.duration = next.duration;
    state.srcW = next.srcW; state.srcH = next.srcH;
    state.hasCam = next.hasCam;
    state.hasAudio = next.hasAudio;
    state.mediaPaths = { clip: paths.clip, cam: paths.cam, audio: paths.audio,
      music: paths.music, voiceover: paths.voiceover };
    state.mediaBlobs = { clip: null, cam: null, audio: null, music: null, voiceover: null };
    state.voiceMedia = {};
    // A loaded project must stand on its own files: the in-session blob cache
    // (undo aid) must not resurrect a track whose file is missing on disk.
    audioBlobCache.clear();
    state.mediaExts = { clip: extOf(paths.clip, 'webm'), cam: extOf(paths.cam, 'webm'),
      audio: extOf(paths.audio, 'webm'), music: extOf(paths.music, 'mp3'),
      voiceover: extOf(paths.voiceover, 'webm') };
    if (paths.clip) setElementSource(srcVideo, fileUrl(paths.clip)); else releaseElementSource(srcVideo);
    if (state.hasCam) setElementSource(camVideo, fileUrl(paths.cam)); else releaseElementSource(camVideo);
    if (state.hasAudio) setElementSource(audioEl, fileUrl(paths.audio)); else releaseElementSource(audioEl);
    state.audioBlob = null; state.captionError = null;
    state.audioSources = paths.audio ? ['saved audio'] : (paths.clip ? ['embedded'] : []);
    state.samplesRaw = next.samplesRaw;
    restoreSnapshot(next.edit, next.duration);
    // Link each voiceover segment to its own file (legacy single-file
    // projects map onto the first/only segment).
    state.voiceovers.forEach((v) => {
      const pth = paths.voiceovers[v.id] ||
        (state.voiceovers.length === 1 ? paths.voiceover : null);
      state.voiceMedia[v.id] = { blob: null, path: pth || null,
        ext: extOf(pth, 'webm'), missing: !pth };
    });
    syncVoiceAlias();
    state.duration = next.duration;
    setCursorMode(state.sourceKind === 'imported' ? 'none' : (media.cursorMode === 'native' || media.kind === 'demo' ? 'native' : 'single'));
    $('docName').textContent = state.projectName;
    $('audioNote').textContent = (state.hasAudio || state.sourceKind !== 'demo')
      ? 'Volume/mute apply to playback and export' : 'No audio in the demo — record with mic/system audio to hear it here';
    rebuildMotion(); renderCameraBlocks(); renderCamSegList(); renderCaptionSegList();
    renderAnnotationBlocks(); renderAnnList(); syncAnnEditor(); renderPresetList();
    renderAudioBlocks(); syncAudioPanel(); syncAudioTrackMedia();
    if (paths.clip) loadWaveform(state.mediaBlobs.clip || null);
    captureDefaults();
    savedProjectSignature = currentSignature();
    state.dirtyProject = false;
    refreshDirtyUI(); updateBusy();
    seek(state.trimStart || 0);
    const missing = ProjMedia.missingTrackRoles(proj, paths);
    state.missingMedia.music = missing.includes('music');
    syncVoiceAlias();
    syncAudioPanel();
    setStatus(`${label || 'Project opened'}: ${state.projectName} · ${fmtTime(state.duration)}${state.captionSegments.length ? ` · ${state.captionSegments.length} caption segments` : ''}${missing.length ? ` — ⚠ ${missing.join(' + ')} file missing, see Audio panel to locate it` : ''}.`);
    verifyAudioTrackMedia().then(() => refreshCaptionAudioInfo());
    return true;
  } catch (e) {
    try {
      Object.assign(state, {
        duration: prev.duration, projectName: prev.projectName,
        projectPath: prev.projectPath, sourceKind: prev.sourceKind,
        mode: prev.mode, importedName: prev.importedName,
        srcW: prev.srcW, srcH: prev.srcH, hasCam: prev.hasCam,
        hasAudio: prev.hasAudio, mediaPaths: prev.mediaPaths,
        mediaBlobs: prev.mediaBlobs, mediaExts: prev.mediaExts,
        voiceMedia: prev.voiceMedia, samplesRaw: prev.samplesRaw,
        audioSources: prev.audioSources,
      });
      savedProjectSignature = prev.savedProjectSignature;
      restoreSnapshot(prev.snapshot, prev.duration);
      setCursorMode(prev.cursorMode);
      $('docName').textContent = state.projectName;
    } catch (_) { /* rollback is best-effort; error below still surfaces */ }
    setStatus(`Could not open project: ${String((e && e.message) || e).slice(0, 300)} Your previous project was restored.`);
    return false;
  }
}
async function openProject(path, opts) {
  if (!path) setStatus('Open project — pick a .glide file…');
  if (!window.glideAPI.projectOpen) { setStatus('Project open is available in the desktop app.'); return; }
  if (!(opts && opts.skipDirtyCheck) && isProjectDirty() && window.glideAPI.confirmDialog) {
    const go = await window.glideAPI.confirmDialog({
      title: 'Unsaved changes', confirmLabel: 'Discard and open',
      message: 'This project has unsaved changes. Open another project and discard them?',
    }).catch(() => false);
    if (!go) { setStatus('Open cancelled — save first with Ctrl+S.'); return; }
  }
  setStatus('Opening project…');
  const res = path
    ? await window.glideAPI.projectOpenPath(path).catch((e) => ({ ok: false, error: e.message }))
    : await window.glideAPI.projectOpen().catch((e) => ({ ok: false, error: e.message }));
  if (res && res.ok) { renderRecent(res.recent); await applyLoadedProject(res, 'Project opened'); }
  else if (res && res.cancelled) setStatus('Open cancelled.');
  else setStatus(`Could not open project: ${(res && res.error) || 'unknown error'}`);
}
async function newProject() {
  if (isProjectDirty() && window.glideAPI.confirmDialog) {
    const go = await window.glideAPI.confirmDialog({
      title: 'Unsaved changes', confirmLabel: 'Discard and start new',
      message: 'This project has unsaved changes. Start a new project and discard them?',
    }).catch(() => false);
    if (!go) { setStatus('New project cancelled — save first with Ctrl+S.'); return; }
  }
  pause();
  state.mode = 'demo'; state.sourceKind = 'demo'; state.importedName = null;
  state.projectPath = null; state.projectName = 'Demo recording';
  state.duration = Demo.DURATION; state.srcW = Demo.W; state.srcH = Demo.H;
  state.clicks = Demo.CLICKS.map((c) => Object.assign({}, c));
  state.samplesRaw = Demo.samples(); state.manualZooms = [];
  state.hasCam = false; state.hasAudio = false; state.audioBlob = null;
  state.captionSegments = []; state.captionError = null; state.manualCaptionSuppressed = false; state.audioSources = [];
  state.captionAudioInfo = { status: 'demo', sources: [], durationMs: 0, peak: null, rms: null };
  state.mediaBlobs = { clip: null, cam: null, audio: null, music: null, voiceover: null };
  state.mediaPaths = { clip: null, cam: null, audio: null, music: null, voiceover: null };
  releaseElementSource(srcVideo);
  releaseElementSource(camVideo);
  releaseElementSource(audioEl);
  audioBlobCache.clear();
  applyDefaultSettings();
  state.trimStart = 0; state.trimEnd = Demo.DURATION;
  state.speedSegments = []; state.selectedSpeedSeg = null; state.selectedZoom = null;
  state.cameraSegments = [{ id: ++camSegSeq, start: 0, end: Demo.DURATION, enabled: true }];
  $('docName').textContent = 'Demo recording';
  syncAllControls(); setCursorMode('native');
  rebuildMotion(); renderCameraBlocks(); renderCamSegList(); renderCaptionSegList();
  renderAnnotationBlocks(); renderAnnList(); syncAnnEditor(); renderAudioBlocks(); syncAudioPanel();
  captureDefaults();
  savedProjectSignature = currentSignature();
  state.dirtyProject = false;
  refreshDirtyUI(); updateBusy(); seek(0);
  setStatus('New project — demo loaded. Record or drag a video in to start.');
}
function renderRecent(recent) {
  const list = $('recentList');
  if (!list) return;
  if (!recent || !recent.length) {
    list.innerHTML = '<div class="menu-empty">No recent projects</div>';
    return;
  }
  list.innerHTML = '';
  recent.slice(0, 6).forEach((r) => {
    if (!r || typeof r !== 'object' || typeof r.path !== 'string') return;
    const b = document.createElement('button');
    b.className = 'recent-item';
    b.innerHTML = '<span class="recent-name"></span><span class="recent-path"></span>';
    b.querySelector('.recent-name').textContent = String(r.name || 'Untitled').slice(0, 200);
    b.querySelector('.recent-path').textContent = r.path.slice(0, 1024);
    b.title = r.path.slice(0, 1024);
    b.addEventListener('click', () => { $('projectMenu').classList.add('hidden'); openProject(r.path); });
    list.appendChild(b);
  });
}
async function refreshRecent() {
  if (!window.glideAPI.projectRecent) return;
  const recent = await window.glideAPI.projectRecent().catch(() => []);
  renderRecent(recent);
}
if ($('projectBtn')) $('projectBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('projectMenu');
  menu.classList.toggle('hidden');
  if (!menu.classList.contains('hidden')) refreshRecent();
});
document.addEventListener('click', (e) => {
  const menu = $('projectMenu');
  if (menu && !menu.classList.contains('hidden') && !e.target.closest('.project-menu-wrap')) {
    menu.classList.add('hidden');
  }
});
document.querySelectorAll('[data-project-action]').forEach((b) => {
  b.addEventListener('click', () => {
    $('projectMenu').classList.add('hidden');
    const a = b.dataset.projectAction;
    const labels = { new: 'New project…', open: 'Open project — pick a .glide file…',
      save: 'Saving project…', saveAs: 'Save as — pick where the project goes…' };
    setStatus(labels[a] || 'Project…');
    const run = a === 'new' ? newProject() : a === 'open' ? openProject()
      : a === 'save' ? saveProject(false) : a === 'saveAs' ? saveProject(true) : null;
    if (run && run.catch) run.catch((e) => setStatus(`Project ${a} failed: ${e && e.message || e}`));
  });
});
// v0.16: .glide double-click (file association) / second instance.
if (window.glideAPI.onOpenProjectPath) {
  window.glideAPI.onOpenProjectPath((p) => { if (p) openProject(p, { skipDirtyCheck: !!params.get('openProject') }); }); // fresh launch via double-click: nothing to lose yet
}
// Autosave draft every 15s when dirty; media sent only when it changes.
async function autosaveTick() {
  if (!window.glideAPI.autosaveWrite || state.exporting) return;
  if (typeof recorder !== 'undefined' && recorder && recorder.state === 'recording') return;
  if (!isProjectDirty()) { refreshDirtyUI(); return; }
  const sig = mediaSignature();
  const includeMedia = sig !== autosaveMediaSignature &&
    (state.sourceKind !== 'demo' || !!state.music || state.voiceovers.length > 0);
  const res = await window.glideAPI.autosaveWrite({
    project: buildProject(),
    mediaFiles: includeMedia ? await mediaFilesPayload(true) : [],
  }).catch(() => null);
  if (res && res.ok) {
    autosaveMediaSignature = sig;
    if ($('autosaveNote')) $('autosaveNote').textContent =
      `Autosave on — draft saved ${new Date(res.savedAt).toLocaleTimeString()}`;
  }
  refreshDirtyUI();
}
setInterval(autosaveTick, 15000);
setInterval(refreshDirtyUI, 2000);
async function checkAutosaveRestore() {
  if (!window.glideAPI.autosaveRead || params.get('shot') || params.get('exportTest') || params.get('openProject')) return; // launched by double-clicking a .glide file
  const res = await window.glideAPI.autosaveRead().catch(() => null);
  if (!res || !res.ok || !res.project) return;
  const when = res.savedAt ? new Date(res.savedAt).toLocaleString() : 'last session';
  $('restoreSub').textContent =
    `Glide found an autosaved draft (“${res.project.name || 'Untitled'}”, ${when}). Restore it, or discard and start from the demo.`;
  $('restoreSheet').classList.remove('hidden');
  $('restoreAccept').onclick = async () => {
    $('restoreSheet').classList.add('hidden');
    const ok = await applyLoadedProject(
      { project: res.project, mediaPaths: res.mediaPaths, path: null }, 'Draft restored');
    if (ok) {
      state.projectPath = null; // draft: Save will ask where
      savedProjectSignature = null; // still unsaved until Ctrl+S
      refreshDirtyUI();
    }
  };
  $('restoreDiscard').onclick = () => {
    $('restoreSheet').classList.add('hidden');
    if (window.glideAPI.autosaveClear) window.glideAPI.autosaveClear().catch(() => {});
    setStatus('Autosaved draft discarded.');
  };
}

// ---------- English captions (TinyASR, on-device) ----------
// Audio diagnostic + errors + Retry live in the panel; the English pack
// downloads through Electron's network stack in main (system proxy/certs)
// with hash verification, then transcription runs offline in a worker.
let tinyAsrMock = null; // test harness only
function setTranscribeProgress(pct, text) {
  $('transcribeProgress').classList.remove('hidden');
  $('transcribeBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
  if (text) $('transcribeStatus').textContent = text;
}
let modelDownloadActive = false;
let modelProgressWired = false;
// Main streams TinyASR pack download progress on glide:model-progress
// (preload: onModelProgress). Wire once; map overall 0..1 into the
// captions stage bar (download occupies 3..76%).
function wireModelProgress() {
  if (modelProgressWired) return;
  modelProgressWired = true;
  if (!window.glideAPI || !window.glideAPI.onModelProgress) return;
  window.glideAPI.onModelProgress((p) => {
    if (!p || !captionJob || captionJob.stage !== 'downloading') return;
    const overall = Math.max(0, Math.min(1, p.overall || 0));
    const pct = 3 + overall * 73;
    let text = `Downloading TinyASR English pack once… ${Caps.formatModelBytes(p.loaded || 0)} / ${Caps.formatModelBytes(p.total || 0)} (${Math.round(overall * 100)}%)`;
    if (p.speedBps > 0) text += ` · ${Caps.formatModelBytes(p.speedBps)}/s`;
    if (p.etaSeconds != null && isFinite(p.etaSeconds)) text += ` · ETA ${Math.max(0, Math.round(p.etaSeconds))}s`;
    setCaptionStage('downloading', pct, text);
  });
}
function setModelDownloadUI(active) {
  modelDownloadActive = !!active;
  const btn = $('modelDownloadCancel');
  if (btn) btn.classList.toggle('hidden', !active);
}
function captionEngineLabel() {
  const pack = Caps.TINYASR_PACK;
  return `TinyASR ${pack.label} (~${pack.sizeMB} MB pack)`;
}
async function refreshTinyAsrStatus() {
  const box = $('tinyAsrStatus');
  if (!box) return null;
  const pack = Caps.TINYASR_PACK;
  if (!window.glideAPI.tinyAsrStatus) {
    box.textContent = 'TinyASR pack status unavailable in this build.';
    return null;
  }
  try {
    const st = await window.glideAPI.tinyAsrStatus(pack.lang);
    const del = $('tinyAsrDelete');
    if (st && st.complete) {
      box.classList.add('ok'); box.classList.remove('warn');
      box.textContent = `Downloaded \u2713 TinyASR ${pack.label} pack \u00b7 ${Caps.formatModelBytes(st.downloadedBytes)} on disk. Generate uses this cache \u2014 no re-download, works offline.`;
      if (del) del.disabled = false;
    } else if (st && st.partialBytes > 0) {
      box.classList.add('warn'); box.classList.remove('ok');
      box.textContent = `TinyASR ${pack.label} pack has a partial download (${Caps.formatModelBytes(st.partialBytes)} kept). Generate resumes it instead of restarting.`;
      if (del) del.disabled = false;
    } else {
      box.classList.remove('ok', 'warn');
      box.textContent = `TinyASR ${pack.label} pack is not downloaded yet. Generate downloads it once (~${pack.sizeMB} MB), then captions work offline.`;
      if (del) del.disabled = true;
    }
    return st;
  } catch (e) {
    box.textContent = `Could not read TinyASR pack cache: ${e.message}`;
    return null;
  }
}
function fmtDb(peak) {
  if (peak == null || peak <= 0) return '-inf dBFS';
  return `${(20 * Math.log10(peak)).toFixed(0)} dBFS`;
}
function audioSourceLabel(sources) {
  const map = { mic: 'mic', system: 'system audio', embedded: 'embedded audio', 'saved audio': 'saved audio track', voiceover: 'voiceover' };
  const parts = (sources || []).map((x) => map[x] || x);
  return parts.length ? parts.join(' + ') : 'unknown source';
}
// Single source of truth for the Captions panel diagnostic + note + error.
function updateCaptionPanel() {
  const info = state.captionAudioInfo || { status: 'unknown' };
  const box = $('captionAudioStatus');
  if (box) {
    box.classList.remove('ok', 'warn');
    const mutedNote = state.muted ? ' Clip audio is muted, so captions use voiceover only (unmute the clip to include its speech).' : '';
    if (state.voiceovers.length && state.missingMedia.voiceover) {
      box.classList.add('warn');
      box.textContent = 'A voiceover segment is on the timeline but its file could not be read, so it is silent and captions cannot include it. Open the Audio panel to locate the file, or record that part again.' + mutedNote;
    } else if (!state.voiceovers.length && ((state.sourceKind === 'demo') || info.status === 'demo')) {
      box.textContent = 'Demo clip — record a voiceover, record with mic, or import a video with speech to get captions.';
    } else if (info.status === 'detected') {
      box.classList.add('ok');
      box.textContent = `Audio detected ${fmtTime(info.durationMs || state.duration)} · ${audioSourceLabel(info.sources)} · peak ${fmtDb(info.peak)}${info.peak != null && info.peak < 0.02 ? ' — very quiet, captions may miss speech' : ''}.` + mutedNote;
    } else if (info.status === 'none') {
      box.classList.add('warn');
      box.textContent = (state.muted
        ? 'Clip audio is muted and no voiceover is present — unmute the clip or record a voiceover, then captions can generate.'
        : 'No speech audio yet — clip audio is silent/missing and no voiceover is present. Record a voiceover in the Audio panel or re-record with Microphone on, then captions can generate.');
    } else if (info.status === 'checking') {
      box.textContent = 'Checking this clip for audio…';
    } else {
      box.textContent = 'Audio status unknown yet — Generate captions will check this clip.';
    }
  }
  const errBox = $('captionError');
  if (errBox) {
    errBox.classList.toggle('hidden', !state.captionError);
    if ($('captionErrorText')) {
      if (state.captionError) $('captionErrorText').textContent = state.captionError;
    }
    // v0.9.4: raw engine error only under collapsible Details.
    const det = $('captionErrorDetails');
    if (det) {
      const raw = state.captionError ? state.captionErrorRaw : null;
      det.classList.toggle('hidden', !raw || raw === state.captionError);
      if ($('captionErrorRaw')) $('captionErrorRaw').textContent = raw || '';
    }
  }
  const btn = $('transcribeBtn');
  if (btn) {
    btn.disabled = !!state.transcribing;
    btn.textContent = state.transcribing ? 'Generating captions…'
      : state.captionError ? 'Retry Generate captions' : 'Generate captions';
  }
  const note = $('captionNote');
  if (note && state.captionStale && !state.transcribing) {
    note.textContent = 'Voiceover changed — captions are stale. Hit Generate captions to transcribe clip audio + voiceover (music is excluded).';
  } else if (note && !state.captionSegments.length && !state.transcribing) {
    note.textContent = state.captionError
      ? 'Fix the issue above, then Retry.'
      : info.status === 'detected'
        ? `Ready — ${state.captionAuto && state.captionsOn ? 'auto-generate is on' : 'hit Generate captions'}. First use downloads the ${captionEngineLabel()} once, then offline.`
        : 'English captions by TinyASR: fast CPU captions with a ~35 MB pack. No model is 100% — edit any line inline.';
  }
}
function setCaptionError(msg, raw) {
  state.captionError = msg || null;
  state.captionErrorRaw = raw && raw !== msg ? raw : null;
  updateCaptionPanel();
}
async function captionBlob() {
  let blob = state.mediaBlobs.audio || state.audioBlob || state.mediaBlobs.clip || null;
  if (!blob && state.mediaPaths.audio) blob = await (await fetch(fileUrl(state.mediaPaths.audio))).blob();
  if (!blob && state.mediaPaths.clip) blob = await (await fetch(fileUrl(state.mediaPaths.clip))).blob();
  if (!blob && state.sourceKind === 'imported' && importedObjectUrl) {
    blob = await (await fetch(importedObjectUrl)).blob();
  }
  return blob;
}
async function voiceoverCaptionBlob(track) {
  const seg = track || state.selectedVoiceover || state.voiceovers[0];
  if (!seg) return null;
  const m = voiceMediaFor(seg);
  let blob = m.blob || audioBlobCache.get(seg.id) || null;
  if (!blob && m.path) blob = await (await fetch(fileUrl(m.path))).blob();
  if (blob && !m.blob) m.blob = blob;
  return blob;
}
async function decodeBlobMono16k(blob, label) {
  const buf = await blob.arrayBuffer();
  const actx = new (window.AudioContext || window.webkitAudioContext)();
  let decoded;
  try { decoded = await actx.decodeAudioData(buf.slice(0)); }
  catch (e) {
    const err = new Error(`could not decode ${label} (${e.message})`);
    err.code = 'decode'; throw err;
  } finally { actx.close().catch(() => {}); }
  const channels = [];
  for (let i = 0; i < decoded.numberOfChannels; i++) channels.push(decoded.getChannelData(i));
  return Caps.mixToMono16k(channels, decoded.sampleRate);
}
// v0.12: captions transcribe clip speech + voiceover at its timeline
// offset/volume. Music is never decoded here, so lyrics cannot pollute
// the transcript. Source-timeline timestamps stay correct under trim
// (full timeline is transcribed) and speed segments (voiceover file
// position advances by playback speed, matching preview/export).
async function decodeCaptionAudio() {
  const voiceSegs = state.voiceovers.filter((v) => !v.muted);
  const hasVoice = voiceSegs.length > 0;
  const clipBlob = state.muted ? null : await captionBlob().catch(() => null);
  let clipAudio = null, clipPeak = 0;
  if (clipBlob && clipBlob.size && state.sourceKind !== 'demo') {
    try {
      clipAudio = await decodeBlobMono16k(clipBlob, "this clip's audio");
      for (let i = 0; i < clipAudio.length; i++) clipPeak = Math.max(clipPeak, Math.abs(clipAudio[i]));
      if (clipPeak <= 0.0001) clipAudio = null;
    } catch (e) {
      if (!hasVoice) {
        const err = new Error(`${e.message} — the recording may have no audio track, or its codec is unsupported.`);
        err.code = 'decode'; throw err;
      }
      clipAudio = null;
    }
  }
  const voiceTracks = [];
  for (const seg of voiceSegs) {
    const blob = await voiceoverCaptionBlob(seg).catch(() => null);
    if (!blob || !blob.size) {
      const err = new Error(`voiceover segment "${seg.name}" audio is missing, so captions cannot include it — locate its file in the Audio panel or record that part again.`);
      err.code = 'voiceover-missing'; throw err;
    }
    voiceTracks.push({ audio: await decodeBlobMono16k(blob, 'the voiceover'), track: seg });
  }
  if (!clipAudio && !voiceTracks.length) {
    const e = new Error(state.muted
      ? 'clip audio is muted and no voiceover is present — unmute the clip or record a voiceover, then Generate captions.'
      : 'no speech audio found — clip audio is silent/missing and no voiceover is present. Record a voiceover in the Audio panel or re-record with Microphone on.');
    e.code = 'no-audio'; throw e;
  }
  const mixed = Caps.mixCaptionAudio({
    clipAudio, voiceTracks,
    durationMs: state.duration || 0,
    speed: state.speed, speedSegments: state.speedSegments,
  });
  const clipSources = state.audioSources && state.audioSources.length
    ? state.audioSources.slice()
    : [state.sourceKind === 'imported' ? 'embedded' : 'saved audio'];
  const sources = [];
  if (mixed.sources.includes('clip')) sources.push(...clipSources);
  if (mixed.sources.includes('voiceover')) sources.push('voiceover');
  return { audio: mixed.audio, peak: mixed.peak, rms: mixed.rms,
    durationMs: mixed.durationMs, sources };
}
// Probe (decode once) so the panel can say "Audio detected 0:32 · mic"
// or "No audio in this clip" instead of a generic empty state.
let captionProbeSeq = 0;
async function refreshCaptionAudioInfo() {
  const seq = ++captionProbeSeq;
  if (state.sourceKind === 'demo' && !state.voiceovers.length) {
    state.captionAudioInfo = { status: 'demo', sources: [], durationMs: 0, peak: null, rms: null };
    updateCaptionPanel();
    return state.captionAudioInfo;
  }
  state.captionAudioInfo = { status: 'checking', sources: state.audioSources.slice(), durationMs: state.duration, peak: null, rms: null };
  updateCaptionPanel();
  // Restored draft: relink/verify track files before probing, so captions
  // see the same voiceover the lane shows (no restore race).
  if (state.voiceovers.some((v) => !voiceMediaFor(v).blob)) {
    await verifyAudioTrackMedia().catch(() => []);
    if (seq !== captionProbeSeq) return state.captionAudioInfo;
  }
  try {
    const d = await decodeCaptionAudio();
    if (seq !== captionProbeSeq) return state.captionAudioInfo;
    state.captionAudioInfo = d.audio.length < 1600 || d.peak <= 0
      ? { status: 'none', sources: d.sources, durationMs: d.durationMs, peak: d.peak, rms: d.rms }
      : { status: 'detected', sources: d.sources, durationMs: d.durationMs, peak: d.peak, rms: d.rms };
  } catch (e) {
    if (seq !== captionProbeSeq) return state.captionAudioInfo;
    state.captionAudioInfo = (state.voiceovers.length && (state.missingMedia.voiceover || (e && e.code === 'voiceover-missing')))
      ? { status: 'voiceover-missing', sources: ['voiceover'], durationMs: 0, peak: null, rms: null }
      : { status: 'none', sources: state.audioSources.slice(), durationMs: 0, peak: null, rms: null };
  }
  updateCaptionPanel();
  return state.captionAudioInfo;
}
async function maybeAutoGenerateCaptions(reason, info, opts) {
  const force = !!(opts && opts.force);
  if (!state.captionAuto || !state.captionsOn || state.transcribing) return false;
  if ((state.sourceKind === 'demo' && !state.voiceovers.length) ||
      (!force && state.captionSegments.length)) return false;
  const inf = info || state.captionAudioInfo;
  if (!inf || inf.status !== 'detected') {
    if (inf && inf.status === 'none') {
      setStatus('No speech audio yet, so captions were not auto-generated — record a voiceover or check the Captions panel.');
    }
    return false;
  }
  setStatus(`Speech audio detected (${audioSourceLabel(inf.sources)}) — auto-generating captions (${reason})… music is excluded.`);
  return generateCaptions({ auto: true });
}
// After a voiceover is recorded/replaced/moved/deleted, existing captions
// no longer match the narration. Auto-regenerate when captions+auto are
// on; otherwise mark stale and clearly prompt for Generate.
let voiceoverCaptionSeq = 0;
async function afterVoiceoverCaptionChange(reason, opts) {
  const seq = ++voiceoverCaptionSeq;
  const info = await refreshCaptionAudioInfo();
  // A newer voiceover change (e.g. delete right after record) supersedes
  // this one — its stale status must not overwrite the newer result.
  if (seq !== voiceoverCaptionSeq) return false;
  if (!state.captionsOn) return false;
  if (state.captionAuto) {
    // Delete already removed the segment's lines; regeneration rebuilds
    // from remaining speech. No speech left = lines stay gone (the
    // maybeAutoGenerate 'none' status would bury the delete confirmation,
    // so only call it when there is something to transcribe).
    if (opts && opts.captionsHandled && (!info || info.status !== 'detected')) {
      updateCaptionPanel();
      return false;
    }
    state.captionStale = true; updateCaptionPanel();
    return maybeAutoGenerateCaptions(reason, info, { force: true });
  }
  if (opts && opts.captionsHandled) { updateCaptionPanel(); return false; }
  state.captionStale = true;
  updateCaptionPanel();
  // A missing-file warning outranks the stale-captions note.
  if (!state.missingMedia.voiceover) {
    setStatus('Voiceover changed — captions are stale. Hit Generate captions to transcribe clip audio + voiceover (music excluded).');
  }
  return false;
}
// ---------- anti-freeze caption job ----------
// Transcription runs in a Web Worker (src/tinyasr-worker.js), never on
// the renderer thread: stages Downloading -> Loading -> Transcribing
// with an elapsed timer, Cancel that terminates the worker (or aborts
// the download), a no-progress stall timeout, and on failure the exact
// error + Retry. No silent retry loops anywhere.
let captionJob = null; // {id,stage,startedAt,lastProgressAt,baseText,pct,timer,worker,reject,cancelled,audioSeconds}
let captionJobSeq = 0;

function fmtElapsed(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}
function renderCaptionStage() {
  if (!captionJob) return;
  const elapsed = fmtElapsed(Date.now() - captionJob.startedAt);
  $('transcribeProgress').classList.remove('hidden');
  $('transcribeBar').style.width = Math.max(0, Math.min(100, captionJob.pct || 0)) + '%';
  $('transcribeStatus').textContent = `${captionJob.baseText} · ${elapsed} elapsed`;
  const cancelBtn = $('captionCancelBtn');
  if (cancelBtn) cancelBtn.classList.remove('hidden');
}
function setCaptionStage(stage, pct, text) {
  if (!captionJob) { setTranscribeProgress(pct, text); return; }
  captionJob.stage = stage;
  if (pct != null) captionJob.pct = pct;
  if (text) captionJob.baseText = text;
  captionJob.lastProgressAt = Date.now();
  renderCaptionStage();
}
function startCaptionJob(audioSeconds) {
  endCaptionJob();
  captionJob = { id: ++captionJobSeq, stage: 'downloading', startedAt: Date.now(),
    lastProgressAt: Date.now(), baseText: 'Preparing captions…', pct: 1,
    worker: null, reject: null, cancelled: false, audioSeconds: audioSeconds || 0, timer: null };
  captionJob.timer = setInterval(() => {
    if (!captionJob) return;
    renderCaptionStage();
    const since = Date.now() - captionJob.lastProgressAt;
    const override = state.captionStallOverrideMs;
    const stalled = override
      ? (captionJob.stage !== 'downloading' && since > override)
      : Caps.stageStalled(captionJob.stage, since, captionJob.audioSeconds);
    if (stalled) {
      const stage = captionJob.stage;
      failCaptionJob(new Error(
        `${stage === 'loading' ? 'Pack loading' : 'Transcription'} stalled — no progress for ${fmtElapsed(since)} ` +
        `(limit ${fmtElapsed(override || Caps.LOAD_STALL_TIMEOUT_MS)}), so Glide stopped it instead of hanging forever. Retry.`));
    }
  }, 250);
  renderCaptionStage();
  return captionJob;
}
function endCaptionJob() {
  if (captionJob && captionJob.timer) clearInterval(captionJob.timer);
  if (captionJob && captionJob.worker) { try { captionJob.worker.terminate(); } catch (_) {} }
  captionJob = null;
  const cancelBtn = $('captionCancelBtn');
  if (cancelBtn) cancelBtn.classList.add('hidden');
  setModelDownloadUI(false);
}
// Reject the in-flight job promise (worker/mock/download race) and kill
// the worker. The generateCaptions catch renders the error + buttons.
function failCaptionJob(err) {
  if (!captionJob) return;
  const job = captionJob;
  if (job.worker) { try { job.worker.terminate(); } catch (_) {} job.worker = null; }
  if (job.reject) { const r = job.reject; job.reject = null; r(err); }
}
function cancelCaptions() {
  if (!captionJob) return false;
  captionJob.cancelled = true;
  if (captionJob.stage === 'downloading') {
    if (window.glideAPI.tinyAsrCancel) window.glideAPI.tinyAsrCancel('en').catch(() => {});
  }
  const e = new Error('Captions cancelled — nothing was generated. Partial pack downloads are kept for resume.');
  e.code = 'cancelled';
  failCaptionJob(e);
  setStatus('Cancelling captions…');
  return true;
}
// TinyASR English: ensure the pack is cached (main downloads once,
// resume + hash), then transcribe in tinyasr-worker.js. CPU-only, word
// timestamps.
async function ensureTinyAsrPack(pack) {
  if (!window.glideAPI.tinyAsrEnsure) {
    throw new Error('TinyASR pack download unavailable in this build.');
  }
  wireModelProgress();
  const before = window.glideAPI.tinyAsrStatus
    ? await window.glideAPI.tinyAsrStatus(pack.lang).catch(() => null) : null;
  const cached = !!(before && before.complete);
  setCaptionStage('downloading', cached ? 76 : 3, cached
    ? `TinyASR ${pack.label} pack found on disk — no download.`
    : `Downloading TinyASR ${pack.label} pack once (~${pack.sizeMB} MB)…`);
  if (!cached) setModelDownloadUI(true);
  let ensured;
  try {
    ensured = await Promise.race([
      window.glideAPI.tinyAsrEnsure(pack.lang).catch((e) => ({ ok: false, error: e.message })),
      new Promise((_, reject) => { if (captionJob) captionJob.reject = reject; }),
    ]);
  } finally {
    setModelDownloadUI(false);
    refreshTinyAsrStatus();
  }
  if (captionJob && captionJob.cancelled) {
    const e = new Error('Captions cancelled — partial pack download kept for resume.'); e.code = 'cancelled'; throw e;
  }
  if (!ensured || !ensured.ok) {
    const e = new Error((ensured && ensured.error) || 'TinyASR pack download failed: unknown error');
    if (ensured && ensured.cancelled) e.code = 'cancelled';
    throw e;
  }
  return ensured;
}
async function runTinyAsrJob({ pack, ensured, preparedAudio, durationMs, context }) {
  // Pack/wasm bytes come from main over IPC (gunzipped there). The old
  // worker fetch(file://...) + DecompressionStream path threw a generic
  // engine TypeError on Windows; buffers transferred to the worker
  // remove that whole failure class.
  if (!window.glideAPI.tinyAsrPackBytes) throw new Error('TinyASR pack loader unavailable in this build.');
  setCaptionStage('loading', 77, 'Loading TinyASR English pack on CPU…');
  const bytes = await window.glideAPI.tinyAsrPackBytes(pack.lang)
    .catch((e) => ({ ok: false, error: e.message }));
  if (!bytes || !bytes.ok) throw new Error((bytes && bytes.error) || 'Could not read TinyASR pack.');
  const toBuf = (u) => (u instanceof Uint8Array ? u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) : u);
  const packBuf = toBuf(bytes.pack), vadBuf = toBuf(bytes.vad), wasmBuf = toBuf(bytes.wasm);
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker('tinyasr-worker.js');
    } catch (e) {
      reject(new Error(`could not start the TinyASR worker (${e.message})`));
      return;
    }
    if (captionJob) { captionJob.worker = worker; captionJob.reject = reject; }
    const jobId = captionJob ? captionJob.id : 0;
    worker.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.id !== jobId) return;
      if (m.type === 'stage') setCaptionStage(m.stage, m.pct, m.text);
      else if (m.type === 'done') resolve(m.chunks || []);
      else if (m.type === 'error') reject(new Error(m.message || 'TinyASR worker failed'));
    };
    worker.onerror = (e) => reject(new Error(`TinyASR worker error: ${e.message || 'unknown'}`));
    const audioCopy = preparedAudio.slice();
    worker.postMessage({
      type: 'run', id: jobId, lang: pack.lang,
      wasm: wasmBuf, pack: packBuf, vad: vadBuf,
      audio: audioCopy.buffer, durationMs, context: context || '',
    }, [audioCopy.buffer, packBuf, vadBuf, wasmBuf]);
  });
}
async function generateCaptions(opts) {
  if (state.transcribing) return false;
  if (state.sourceKind === 'demo' && !state.voiceovers.length) {
    setCaptionError('Demo clip has no speech — record a voiceover, record with mic, or import a video with sound, then Generate captions.');
    setStatus('Demo has no speech yet — record a voiceover or import a video, then Generate captions.');
    return false;
  }
  state.transcribing = true;
  setCaptionError(null);
  updateCaptionPanel();
  let succeeded = false;
  const transcribeT0 = performance.now();
  startCaptionJob(0);
  try {
    setCaptionStage('downloading', 1, 'Reading audio…');
    const decoded = await decodeCaptionAudio();
    if (captionJob) captionJob.audioSeconds = decoded.durationMs / 1000;
    state.captionAudioInfo = { status: 'detected', sources: decoded.sources,
      durationMs: decoded.durationMs, peak: decoded.peak, rms: decoded.rms };
    updateCaptionPanel();
    if (decoded.audio.length < 16000 * 0.4) {
      throw new Error(`audio is too short (${(decoded.audio.length / 16000).toFixed(1)}s) to transcribe — record a longer clip with speech.`);
    }
    // v0.8.2 accuracy prep stays on the renderer (fast, bounded):
    // high-pass/gate/normalize. Load+transcribe go to the worker.
    const prepared = Caps.prepareAudioForTinyAsr(decoded.audio);
    if (captionJob && captionJob.cancelled) { const e = new Error('Captions cancelled — nothing was generated.'); e.code = 'cancelled'; throw e; }
    let allChunks;
    if (tinyAsrMock) {
      setCaptionStage('transcribing', 80, 'Transcribing on CPU (TinyASR English)…');
      const mockOut = await Promise.race([
        tinyAsrMock(prepared.audio),
        new Promise((_, reject) => { if (captionJob) captionJob.reject = reject; }),
      ]);
      allChunks = Array.isArray(mockOut) ? mockOut : (mockOut && mockOut.chunks) || [];
    } else {
      const pack = Caps.TINYASR_PACK;
      const ensured = await ensureTinyAsrPack(pack);
      allChunks = await runTinyAsrJob({
        pack, ensured, preparedAudio: prepared.audio, durationMs: decoded.durationMs,
        context: [state.captionVocab, 'Glide', state.projectName || '']
          .filter(Boolean).join(', '),
      });
    }
    let segments = Caps.tagCaptionSources(Caps.flagLowConfidence(Caps.dedupeSegments(
      Caps.splitLongSegments(Caps.groupWordChunks(allChunks, state.duration), 42))),
      state.voiceovers, decoded.sources.some((x) => x !== 'voiceover'));
    segments = Caps.applyVocabCorrections(segments,
      [state.captionVocab, 'Glide'].filter(Boolean).join(', '));
    if (!segments.length) {
      const quiet = decoded.peak < 0.02;
      setCaptionError(`TinyASR heard no speech in this clip — peak level ${fmtDb(decoded.peak)}${quiet ? ' (very quiet)' : ''}. Tip: ${quiet ? 'speak closer to the mic / check the selected microphone in the Record sheet, ' : ''}captions are English-only — check the clip has clear English speech.`);
      setTranscribeProgress(100, 'No speech detected — see the Captions panel.');
      setStatus('Captions: no speech detected in this clip. Details + Retry are in the Captions panel.');
      return false;
    }
    pushHistory();
    state.captionSegments = segments;
    state.captionStale = false;
    state.captionsOn = true; $('captionsOn').checked = true;
    renderCaptionSegList();
    setTranscribeProgress(100, `Done — ${segments.length} caption segments in ${((performance.now() - transcribeT0) / 1000).toFixed(1)}s on CPU (TinyASR).`);
    $('captionNote').textContent =
      `${segments.length} segments from ${captionEngineLabel()} on CPU, on-device.${segments.some((x) => x.lowConf) ? ' Amber lines look uncertain — please check those.' : ''} Edit any segment inline; no model is 100% accurate.`;
    setStatus(`Captions generated: ${segments.length} segments from ${audioSourceLabel(decoded.sources)} — first line “${segments[0].text}” at ${fmtTime(segments[0].start)}, showing on the preview now.`);
    seek(Math.round((segments[0].start + segments[0].end) / 2));
    succeeded = true;
    return true;
  } catch (e) {
    if (e && e.code === 'cancelled') {
      setCaptionError(e.message);
      setTranscribeProgress(0, 'Captions cancelled.');
      setStatus('Captions cancelled — app stayed responsive, nothing generated.');
    } else {
      const fe = Caps.friendlyCaptionError(e.message);
      setCaptionError(`Captions failed: ${fe.friendly}`, fe.raw);
      setTranscribeProgress(0, 'Transcription failed — error + Retry in the Captions panel.');
      setStatus(`Captions failed: ${fe.friendly} Error + recovery buttons are in the Captions panel.`);
    }
    return false;
  } finally {
    endCaptionJob();
    state.transcribing = false;
    updateCaptionPanel();
    if (succeeded) setTimeout(() => $('transcribeProgress').classList.add('hidden'), 2500);
    // On failure/empty/cancel the progress + error stay visible.
  }
}
function renderCaptionSegList() {
  const list = $('captionSegList');
  if (!list) return;
  list.innerHTML = '';
  if (!state.captionSegments.length) {
    list.innerHTML = '<span class="note">Generated segments appear here — click a time to jump, edit text and start/end inline, duplicate or delete each line. Captions are edited here, not on the timeline.</span>';
    if (typeof updateCaptionPanel === 'function') updateCaptionPanel();
    return;
  }
  // v0.15.3: captions live ONLY in this panel list (timeline lane removed
  // at Piyush's request — the blocks were clutter). Each row: jump,
  // start/end seconds, split/duplicate/delete, inline text.
  state.captionSegments.forEach((seg, i) => {
    const row = document.createElement('div');
    row.className = 'caption-seg' + (seg.lowConf ? ' low-conf' : '') +
      (state.selectedKind === 'caption' && state.selectedCaptionSeg === seg ? ' sel' : '');
    if (seg.lowConf) row.title = 'This line looks uncertain — please check it.';
    row.dataset.segIndex = i;
    row.innerHTML =
      `<div class="cap-row-top"><button class="cap-time"></button>` +
      `<label class="cap-num">Start <input type="number" class="cap-start" min="0" step="0.1">s</label>` +
      `<label class="cap-num">End <input type="number" class="cap-end" min="0" step="0.1">s</label>` +
      `<button class="cap-mini cap-split" title="Split this caption at the playhead">Split</button>` +
      `<button class="cap-mini cap-dup" title="Duplicate this caption">Duplicate</button>` +
      `<button class="cap-mini cap-del" title="Delete this caption">Delete</button></div>` +
      `<textarea rows="2"></textarea>`;
    const capStart = Number.isFinite(Number(seg.start)) ? Number(seg.start) : 0;
    const capEnd = Number.isFinite(Number(seg.end)) ? Number(seg.end) : capStart;
    row.querySelector('.cap-time').textContent = Caps.formatTimestamp(capStart);
    row.querySelector('.cap-time').title = `Jump to ${Caps.formatTimestamp(capStart)}`;
    row.querySelector('.cap-start').value = (capStart / 1000).toFixed(1);
    row.querySelector('.cap-end').value = (capEnd / 1000).toFixed(1);
    const ta = row.querySelector('textarea');
    ta.value = String(seg.text || '').slice(0, 1000);
    const selectSeg = () => {
      // No re-render here: recreating the row would steal textarea focus.
      state.selectedCaptionSeg = seg; state.selectedKind = 'caption';
      document.querySelectorAll('.caption-seg').forEach((r) =>
        r.classList.toggle('sel', Number(r.dataset.segIndex) === i));
      updateTimelineActions();
    };
    row.querySelector('.cap-time').addEventListener('click', () => { selectSeg(); seek(seg.start); });
    row.addEventListener('pointerdown', selectSeg);
    ta.addEventListener('change', () => {
      pushHistory();
      seg.text = ta.value.trim();
      markPreviewDirty();
      setStatus('Caption segment updated — preview and export use the new text.');
    });
    const applyTiming = () => {
      const startMs = Math.round(parseFloat(row.querySelector('.cap-start').value) * 1000);
      const endMs = Math.round(parseFloat(row.querySelector('.cap-end').value) * 1000);
      if (!isFinite(startMs) || !isFinite(endMs)) { renderCaptionSegList(); return; }
      pushHistory();
      seg.start = Math.max(0, Math.min(startMs, state.duration - 200));
      seg.end = Math.max(seg.start + 200, Math.min(endMs, state.duration));
      delete seg.trackId; // pre-v0.15.3 caption-track leftover
      state.captionSegments.sort((a, b) => a.start - b.start);
      state.selectedCaptionSeg = seg; state.selectedKind = 'caption';
      renderCaptionSegList(); updateTimelineActions(); markPreviewDirty();
      setStatus(`Caption timing ${fmtTime(seg.start)}–${fmtTime(seg.end)} — preview and export updated.`);
    };
    row.querySelector('.cap-start').addEventListener('change', applyTiming);
    row.querySelector('.cap-end').addEventListener('change', applyTiming);
    row.querySelector('.cap-split').addEventListener('click', () => { selectSeg(); splitSelected(); });
    row.querySelector('.cap-dup').addEventListener('click', () => { selectSeg(); duplicateSelected(); });
    row.querySelector('.cap-del').addEventListener('click', () => { selectSeg(); deleteSelected(); });
    list.appendChild(row);
  });
}
if ($('captionText')) $('captionText').addEventListener('input', () => { state.manualCaptionSuppressed = false; markPreviewDirty(); });
if ($('transcribeBtn')) $('transcribeBtn').addEventListener('click', () => generateCaptions());

if ($('captionRetryBtn')) $('captionRetryBtn').addEventListener('click', () => generateCaptions());
if ($('captionCancelBtn')) $('captionCancelBtn').addEventListener('click', () => cancelCaptions());
if ($('captionAuto')) $('captionAuto').addEventListener('change', (e) => {
  state.captionAuto = e.target.checked;
  localStorage.setItem('glideCaptionAuto', state.captionAuto ? '1' : '0');
  setStatus(state.captionAuto ? 'Captions will auto-generate after recording/import.' : 'Auto-generate captions off — use Generate captions manually.');
  updateCaptionPanel();
});
if ($('tinyAsrDelete')) $('tinyAsrDelete').addEventListener('click', async () => {
  const pack = Caps.TINYASR_PACK;
  const ok = window.glideAPI.confirmDialog ? await window.glideAPI.confirmDialog({
    title: `Delete TinyASR ${pack.label} pack?`,
    message: `Delete the downloaded TinyASR ${pack.label} language pack from this PC? Captions will download it again (~${pack.sizeMB} MB) next time.`,
    confirmLabel: 'Delete pack',
  }) : false;
  if (!ok || !window.glideAPI.tinyAsrDelete) return;
  const res = await window.glideAPI.tinyAsrDelete(pack.lang).catch((e) => ({ ok: false, error: e.message }));
  if (res && res.ok) setStatus(`TinyASR ${pack.label} pack deleted (${Caps.formatModelBytes(res.deletedBytes)} freed).`);
  else setStatus(`Could not delete TinyASR pack: ${(res && res.error) || 'unknown error'}`);
  refreshTinyAsrStatus();
});
if ($('captionVocab')) $('captionVocab').addEventListener('change', (e) => {
  state.captionVocab = e.target.value.trim();
  localStorage.setItem('glideCaptionVocab', state.captionVocab);
  setStatus(state.captionVocab
    ? 'Custom vocabulary saved — Generate captions again to apply it.'
    : 'Custom vocabulary cleared.');
});
if ($('captionSize')) $('captionSize').addEventListener('input', (e) => {
  state.captionSize = parseFloat(e.target.value);
  $('captionSizeVal').textContent = Math.round(state.captionSize * 100) + '%';
});
// v0.16.3 manual caption timing fine-tune (-2..+2s, + = later). Applies
// at lookup, so preview/export/GIF/panel highlight all shift together.
if ($('captionOffset')) $('captionOffset').addEventListener('input', (e) => {
  state.captionOffsetMs = Caps.normalizeCaptionOffsetMs(parseFloat(e.target.value) * 1000);
  $('captionOffsetVal').textContent = (state.captionOffsetMs > 0 ? '+' : '') +
    (state.captionOffsetMs / 1000).toFixed(2).replace(/0$/, '') + 's';
});
document.querySelectorAll('[data-caption-pos]').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('[data-caption-pos]').forEach((x) => x.classList.toggle('sel', x === b));
    state.captionPos = b.dataset.captionPos;
    state.captionPosition = null;
    syncCaptionPosControls();
    setStatus(`Captions at the ${state.captionPos} of the frame — drag the pill to place them anywhere.`);
  });
});
// v0.12 caption style controls (live preview; same render path exports)
function setCaptionStyle(patch, msg) {
  state.captionStyle = Caps.normalizeCaptionStyle(Object.assign({}, state.captionStyle, patch));
  syncAllControls();
  if (msg) setStatus(msg);
}
if ($('captionFont')) $('captionFont').addEventListener('change', (e) =>
  setCaptionStyle({ font: e.target.value }, 'Caption font updated.'));
if ($('captionColor')) $('captionColor').addEventListener('input', (e) =>
  setCaptionStyle({ color: e.target.value }));
if ($('captionBgColor')) $('captionBgColor').addEventListener('input', (e) =>
  setCaptionStyle({ bgColor: e.target.value }));
if ($('captionBgOpacity')) $('captionBgOpacity').addEventListener('input', (e) =>
  setCaptionStyle({ bgOpacity: parseFloat(e.target.value) }));
if ($('captionBold')) $('captionBold').addEventListener('change', (e) =>
  setCaptionStyle({ bold: e.target.checked }, e.target.checked ? 'Bold captions on.' : 'Bold captions off.'));
if ($('captionWords')) $('captionWords').addEventListener('input', (e) =>
  setCaptionStyle({ wordsPerLine: parseInt(e.target.value, 10) }));
if ($('captionMaxWidth')) $('captionMaxWidth').addEventListener('input', (e) =>
  setCaptionStyle({ maxWidth: parseFloat(e.target.value) }));

// ---------- export options UI ----------
function syncExportOptUI() {
  document.querySelectorAll('[data-export-quality]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.exportQuality === state.exportQuality));
  document.querySelectorAll('[data-export-fps]').forEach((b) =>
    b.classList.toggle('sel', parseInt(b.dataset.exportFps, 10) === state.exportFps));
  document.querySelectorAll('[data-gif-fps]').forEach((b) =>
    b.classList.toggle('sel', parseInt(b.dataset.gifFps, 10) === state.gifFps));
  document.querySelectorAll('[data-gif-width]').forEach((b) =>
    b.classList.toggle('sel', parseInt(b.dataset.gifWidth, 10) === state.gifWidth));
  document.querySelectorAll('[data-export-kind]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.exportKind === state.exportKind));
  if ($('exportLabel')) $('exportLabel').textContent = state.exportKind === 'gif' ? 'Export GIF' : 'Export';
  renderExportDialog();
  if ($('exportOptNote')) {
    const d = XOpts.exportDimensions(state.format, state.exportQuality, state.srcW, state.srcH);
    $('exportOptNote').textContent =
      `${state.format} · ${d.width}×${d.height} · ${state.exportFps} fps · ~${XOpts.bitrateFor(d.width, d.height, state.exportFps)} Mbps · GIF ${state.gifWidth}px ${state.gifFps}fps. Export renders in real time.`;
  }
}
document.querySelectorAll('[data-export-quality]').forEach((b) => b.addEventListener('click', () => {
  state.exportQuality = b.dataset.exportQuality; syncExportOptUI();
  setStatus(`Export quality ${b.textContent.trim()} — applies to the next export.`);
}));
document.querySelectorAll('[data-export-fps]').forEach((b) => b.addEventListener('click', () => {
  state.exportFps = parseInt(b.dataset.exportFps, 10); syncExportOptUI();
  setStatus(`Export frame rate ${state.exportFps} fps.`);
}));
document.querySelectorAll('[data-gif-fps]').forEach((b) => b.addEventListener('click', () => {
  state.gifFps = parseInt(b.dataset.gifFps, 10); syncExportOptUI();
  setStatus(`GIF frame rate ${state.gifFps} fps.`);
}));
document.querySelectorAll('[data-gif-width]').forEach((b) => b.addEventListener('click', () => {
  state.gifWidth = parseInt(b.dataset.gifWidth, 10); syncExportOptUI();
  setStatus(`GIF width ${state.gifWidth}px.`);
}));

// ---------- v0.9 export dialog: resolution/fps at export time ----------
// Same state as Settings panel (exportKind/Quality/Fps, gifFps/Width);
// every control here and there calls syncExportOptUI, which re-renders both.
function exportOutputDurationMs() {
  return clipOutputDurationMs();
}
function renderExportDialog() {
  if (!$('exportSheet')) return;
  const gif = state.exportKind === 'gif';
  document.querySelectorAll('[data-dialog-kind]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.dialogKind === state.exportKind));
  document.querySelectorAll('[data-dialog-quality]').forEach((b) =>
    b.classList.toggle('sel', b.dataset.dialogQuality === state.exportQuality));
  document.querySelectorAll('[data-dialog-fps]').forEach((b) =>
    b.classList.toggle('sel', parseInt(b.dataset.dialogFps, 10) === state.exportFps));
  document.querySelectorAll('[data-dialog-gif-fps]').forEach((b) =>
    b.classList.toggle('sel', parseInt(b.dataset.dialogGifFps, 10) === state.gifFps));
  document.querySelectorAll('[data-dialog-gif-width]').forEach((b) =>
    b.classList.toggle('sel', parseInt(b.dataset.dialogGifWidth, 10) === state.gifWidth));
  // Exact pixels for the current format on each resolution card.
  document.querySelectorAll('[data-dialog-res-px]').forEach((el) => {
    const d = XOpts.exportDimensions(state.format, el.dataset.dialogResPx, state.srcW, state.srcH);
    el.textContent = `${d.width}×${d.height}`;
  });
  if ($('exportDialogVideoOpts')) $('exportDialogVideoOpts').classList.toggle('hidden', gif);
  if ($('exportDialogGifOpts')) $('exportDialogGifOpts').classList.toggle('hidden', !gif);
  const est = XOpts.estimateExport({
    kind: state.exportKind, format: state.format, quality: state.exportQuality,
    fps: state.exportFps, gifFps: state.gifFps, gifWidth: state.gifWidth,
    srcW: state.srcW, srcH: state.srcH, durationMs: exportOutputDurationMs(),
  });
  const dest = state.exportsFolderPath || 'Videos/Glide Exports';
  if ($('exportDialogSummary')) {
    $('exportDialogSummary').textContent = gif
      ? `GIF · ${est.width}×${est.height} · ${est.fps} fps · ${fmtTime(est.durationMs)} · ~${XOpts.formatBytes(est.estBytes)} estimated → ${dest}`
      : `${state.format} · ${est.width}×${est.height} · ${est.fps} fps · ~${est.mbps} Mbps · ${fmtTime(est.durationMs)} · ~${XOpts.formatBytes(est.estBytes)} estimated → ${dest}. Renders in real time.`;
  }
  if ($('exportDialogConfirm')) {
    $('exportDialogConfirm').textContent = gif
      ? `Export GIF ${est.width}×${est.height} ${est.fps}fps`
      : `Export ${est.width}×${est.height} ${est.fps}fps`;
  }
  if ($('exportDialogSub')) {
    $('exportDialogSub').textContent =
      `Exporting the trimmed clip (${fmtTime(est.durationMs)}) as ${gif ? 'GIF' : 'video'} to ${dest}.`;
  }
}
async function openExportDialog() {
  if (state.exporting) { setStatus('Export already running — cancel it first if you want different settings.'); return false; }
  if (typeof recorder !== 'undefined' && recorder && recorder.state === 'recording') {
    setStatus('Stop the recording before exporting.'); return false;
  }
  if (window.glideAPI.exportsDir && !state.exportsFolderPath) {
    try {
      const r = await window.glideAPI.exportsDir();
      if (r && r.path) state.exportsFolderPath = r.path;
    } catch (_) { /* label fallback stays */ }
  }
  renderExportDialog();
  $('exportSheet').classList.remove('hidden');
  return true;
}
function closeExportDialog() { if ($('exportSheet')) $('exportSheet').classList.add('hidden'); }
document.querySelectorAll('[data-dialog-kind]').forEach((b) => b.addEventListener('click', () => {
  state.exportKind = b.dataset.dialogKind; syncExportOptUI();
}));
document.querySelectorAll('[data-dialog-quality]').forEach((b) => b.addEventListener('click', () => {
  state.exportQuality = b.dataset.dialogQuality; syncExportOptUI();
}));
document.querySelectorAll('[data-dialog-fps]').forEach((b) => b.addEventListener('click', () => {
  state.exportFps = parseInt(b.dataset.dialogFps, 10); syncExportOptUI();
}));
document.querySelectorAll('[data-dialog-gif-fps]').forEach((b) => b.addEventListener('click', () => {
  state.gifFps = parseInt(b.dataset.dialogGifFps, 10); syncExportOptUI();
}));
document.querySelectorAll('[data-dialog-gif-width]').forEach((b) => b.addEventListener('click', () => {
  state.gifWidth = parseInt(b.dataset.dialogGifWidth, 10); syncExportOptUI();
}));
if ($('exportDialogCancel')) $('exportDialogCancel').addEventListener('click', () => {
  closeExportDialog(); setStatus('Export cancelled — nothing rendered.');
});
if ($('exportDialogConfirm')) $('exportDialogConfirm').addEventListener('click', () => {
  closeExportDialog(); exportVideo();
});
if ($('exportSheet')) $('exportSheet').addEventListener('click', (e) => {
  if (e.target === $('exportSheet')) closeExportDialog();
});

// ---------- microphone selection + live level meter ----------
let micMeterStream = null, micMeterCtx = null, micMeterRaf = null, micMeterAnalyser = null;
function selectedMicId() {
  const sel = $('micSelect');
  return sel && sel.value ? sel.value : (localStorage.getItem('glideMicId') || '');
}
async function refreshMicDevices() {
  const sel = $('micSelect');
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === 'audioinput');
    const saved = localStorage.getItem('glideMicId') || '';
    const fill = (el) => {
      if (!el) return;
      el.innerHTML = '<option value="">Default microphone</option>';
      mics.forEach((d, i) => {
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        opt.textContent = d.label || `Microphone ${i + 1}`;
        el.appendChild(opt);
      });
      if (saved && mics.some((d) => d.deviceId === saved)) el.value = saved;
    };
    fill(sel); fill($('voiceMicSelect'));
    if ($('micMeterNote') && mics.length && !mics[0].label) {
      $('micMeterNote').textContent = 'Allow mic access once to see device names — speak to test';
    }
  } catch (_) { /* keep default option */ }
}
async function startMicMeter() {
  stopMicMeter();
  if (!$('micOn').checked) {
    if ($('micMeterNote')) $('micMeterNote').textContent = 'Microphone off';
    return;
  }
  try {
    const deviceId = selectedMicId();
    micMeterStream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    });
    micMeterCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = micMeterCtx.createMediaStreamSource(micMeterStream);
    micMeterAnalyser = micMeterCtx.createAnalyser();
    micMeterAnalyser.fftSize = 512;
    src.connect(micMeterAnalyser);
    const data = new Uint8Array(micMeterAnalyser.fftSize);
    const tick = () => {
      if (!micMeterAnalyser) return;
      micMeterAnalyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
      const rms = Math.sqrt(sum / data.length);
      const pct = Math.min(100, Math.round(rms * 320));
      if ($('micMeterBar')) $('micMeterBar').style.width = pct + '%';
      micMeterRaf = requestAnimationFrame(tick);
    };
    tick();
    if ($('micMeterNote')) $('micMeterNote').textContent = 'Speak to test your mic';
    refreshMicDevices(); // labels appear after permission
  } catch (e) {
    if ($('micMeterNote')) $('micMeterNote').textContent = 'Mic unavailable: ' + e.message;
    if ($('micMeterBar')) $('micMeterBar').style.width = '0%';
  }
}
function stopMicMeter() {
  if (micMeterRaf) cancelAnimationFrame(micMeterRaf);
  micMeterRaf = null; micMeterAnalyser = null;
  if (micMeterStream) micMeterStream.getTracks().forEach((t) => t.stop());
  micMeterStream = null;
  if (micMeterCtx) micMeterCtx.close().catch(() => {});
  micMeterCtx = null;
  if ($('micMeterBar')) $('micMeterBar').style.width = '0%';
}
if ($('micSelect')) $('micSelect').addEventListener('change', (e) => {
  localStorage.setItem('glideMicId', e.target.value || '');
  setStatus(e.target.value ? 'Microphone selected — it will be used for recording.' : 'Default microphone will be used.');
  startMicMeter();
});
if ($('micOn')) $('micOn').addEventListener('change', () => startMicMeter());
function syncCamSelectRow() {
  const row = $('camSelectRow');
  if (row) row.classList.toggle('hidden', !($('camOn') && $('camOn').checked));
}
if ($('camOn')) $('camOn').addEventListener('change', () => {
  syncCamSelectRow();
  if ($('camOn').checked) {
    refreshCameraDevices();
    setStatus('Webcam bubble on (optional) — pick a camera; if none is available or permission is denied, recording continues without it.');
  } else setStatus('Webcam bubble off — screen-only recording.');
});
if ($('camSelect')) $('camSelect').addEventListener('change', (e) => {
  localStorage.setItem('glideCamId', e.target.value || '');
  setStatus(e.target.value ? 'Webcam selected for the next recording.' : 'Default webcam will be used.');
});
async function getMicStream() {
  const deviceId = selectedMicId();
  const base = { echoCancellation: true, noiseSuppression: true };
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? Object.assign({ deviceId: { exact: deviceId } }, base) : base,
    });
  } catch (e) {
    if (deviceId) {
      setStatus('Selected microphone unavailable — falling back to the default mic.');
      return navigator.mediaDevices.getUserMedia({ audio: base });
    }
    throw e;
  }
}


// ---------- auto-update (GitHub releases) ----------
// Main owns the check/download/install and pushes state; this only
// renders it. Launch-check failures never banner — the exact stage
// shows in Settings → Updates. Later dismisses the banner for that
// version only; Settings keeps the Update now button.
let updateUiState = null;
let updateBannerDismissedFor = null;
const UPDATE_SMARTSCREEN_NOTE = 'The installer is not code-signed yet, so Windows SmartScreen may warn — choose More info → Run anyway.';
function renderUpdateState(s) {
  if (!s || typeof s !== 'object') return;
  updateUiState = s;
  const cur = s.currentVersion || '?';
  const latest = s.latestVersion || null;
  const portable = s.installKind !== 'installed';
  const linuxManual = IS_LINUX || s.installKind === 'linux';
  const busy = ['checking', 'downloading', 'installing'].includes(s.status);
  if ($('updateVersionNote')) {
    $('updateVersionNote').textContent =
      linuxManual
        ? `Glide v${cur} · Linux beta — checks GitHub (CoderPiyush07/glide) on launch; updates are manual downloads, Glide never installs anything itself.`
        : `Glide v${cur} · ${portable ? 'portable build' : 'installed build'} — checks GitHub (CoderPiyush07/glide) for updates on launch.`;
  }
  let note = '';
  if (s.status === 'checking') note = 'Checking GitHub for updates…';
  else if (s.status === 'up-to-date') {
    note = `You're on the latest version (v${cur}).` +
      (s.checkedAt ? ` Checked ${new Date(s.checkedAt).toLocaleTimeString()}.` : '');
  } else if (s.status === 'available') {
    note = s.error || (linuxManual
      ? `Glide v${latest} is available for Linux. Update now opens the GitHub release page — download the new AppImage there and replace the old file.`
      : portable
      ? `Glide v${latest} is available. This portable build updates from the GitHub release page — Update now opens it. ${UPDATE_SMARTSCREEN_NOTE}`
      : `Glide v${latest} is available. Update now downloads the installer, then Glide closes and the installer opens — settings, projects and caption models are kept. ${UPDATE_SMARTSCREEN_NOTE}`);
  } else if (s.status === 'downloading') {
    note = `Downloading Glide v${latest} installer from GitHub… ${s.progress == null ? 0 : s.progress}%`;
  } else if (s.status === 'installing') {
    note = `Installer downloaded — Glide will close and the Glide v${latest} installer will open. ${UPDATE_SMARTSCREEN_NOTE}`;
  } else if (s.status === 'error') {
    note = s.error || `Update ${s.stage || 'check'} failed.`;
  } else {
    note = 'Not checked yet this session.';
  }
  if ($('updateStatusNote')) $('updateStatusNote').textContent = note;
  if ($('updateCheckBtn')) $('updateCheckBtn').disabled = busy;
  const showSettingsNow = s.status === 'available' || s.status === 'downloading' || s.status === 'installing';
  if ($('updateSettingsNowBtn')) {
    $('updateSettingsNowBtn').classList.toggle('hidden', !showSettingsNow);
    $('updateSettingsNowBtn').disabled = busy;
    $('updateSettingsNowBtn').textContent = s.status === 'downloading'
      ? `Downloading… ${s.progress == null ? 0 : s.progress}%`
      : s.status === 'installing' ? 'Opening installer…'
      : (portable || linuxManual) ? 'Update now (opens release page)' : 'Update now';
  }
  const banner = $('updateBanner');
  if (banner) {
    const dismissed = latest && updateBannerDismissedFor === latest &&
      s.status === 'available';
    banner.classList.toggle('hidden', !showSettingsNow || dismissed);
    if ($('updateBannerTitle')) {
      $('updateBannerTitle').textContent = s.status === 'downloading'
        ? `Downloading Glide v${latest}… ${s.progress == null ? 0 : s.progress}%`
        : s.status === 'installing' ? `Installing Glide v${latest}…`
        : `Update available — Glide v${latest} (you have v${cur})`;
    }
    if ($('updateBannerNote')) $('updateBannerNote').textContent = note;
    if ($('updateNowBtn')) {
      $('updateNowBtn').disabled = busy;
      $('updateNowBtn').textContent = s.status === 'downloading'
        ? `Downloading… ${s.progress == null ? 0 : s.progress}%`
        : s.status === 'installing' ? 'Opening installer…' : 'Update now';
    }
    if ($('updateLaterBtn')) $('updateLaterBtn').disabled = busy;
  }
}
async function checkForUpdatesManual() {
  if (!window.glideAPI.updateCheck) {
    if ($('updateStatusNote')) $('updateStatusNote').textContent =
      'Update check failed: update checking is available in the desktop app.';
    return null;
  }
  renderUpdateState(Object.assign({}, updateUiState || {}, { status: 'checking', stage: 'check', error: null }));
  const s = await window.glideAPI.updateCheck().catch((e) => ({
    status: 'error', stage: 'check',
    error: `Update check failed: ${e && e.message || e}`,
    currentVersion: updateUiState && updateUiState.currentVersion,
    installKind: updateUiState && updateUiState.installKind,
  }));
  renderUpdateState(s);
  if (s && s.status === 'up-to-date') setStatus(`Glide is up to date (v${s.currentVersion}).`);
  else if (s && s.status === 'available') setStatus(`Glide v${s.latestVersion} is available — Update now in the banner or Settings.`);
  else if (s && s.status === 'error') setStatus(s.error);
  return s;
}
async function installUpdateFromUi() {
  if (!window.glideAPI.updateInstall) return null;
  const recording = typeof recorder !== 'undefined' && recorder && recorder.state === 'recording';
  if (recording || state.exporting) {
    const msg = `Finish the ${recording ? 'recording' : 'export'} before updating — Glide closes to install.`;
    setStatus(msg);
    if ($('updateStatusNote')) $('updateStatusNote').textContent = msg;
    return null;
  }
  updateBannerDismissedFor = null; // progress belongs in the banner
  // Keep the autosave draft current before Glide closes for the installer.
  try { await autosaveTick(); } catch (_) {}
  setStatus('Updating Glide…');
  const res = await window.glideAPI.updateInstall().catch((e) => ({
    ok: false, stage: 'install', error: `Update install failed: ${e && e.message || e}`,
  }));
  if (res && res.state) renderUpdateState(res.state);
  if (res && res.ok && res.openedReleasePage) {
    setStatus(IS_LINUX
      ? `Opened the Glide v${res.latestVersion} release page on GitHub — download the new AppImage there.`
      : `Opened the Glide v${res.latestVersion} release page on GitHub — download the new portable build there.`);
  } else if (res && res.ok && res.installing) {
    setStatus(`Glide v${res.latestVersion} installer is opening — Glide will close now. ${UPDATE_SMARTSCREEN_NOTE}`);
  } else if (res && !res.ok) {
    setStatus(res.error || `Update ${res.stage || 'install'} failed.`);
    if ($('updateStatusNote') && res.error) $('updateStatusNote').textContent = res.error;
  }
  return res;
}
function initUpdateUi() {
  if ($('updateCheckBtn')) $('updateCheckBtn').addEventListener('click', () => { checkForUpdatesManual(); });
  if ($('updateNowBtn')) $('updateNowBtn').addEventListener('click', () => { installUpdateFromUi(); });
  if ($('updateSettingsNowBtn')) $('updateSettingsNowBtn').addEventListener('click', () => { installUpdateFromUi(); });
  if ($('updateLaterBtn')) $('updateLaterBtn').addEventListener('click', () => {
    if (updateUiState && updateUiState.latestVersion) {
      updateBannerDismissedFor = updateUiState.latestVersion;
      setStatus(`Glide v${updateUiState.latestVersion} update postponed — Update now stays in Settings → Updates.`);
    }
    if (updateUiState) renderUpdateState(updateUiState);
  });
  if (window.glideAPI.onUpdateState) window.glideAPI.onUpdateState(renderUpdateState);
  if (window.glideAPI.updateState) {
    window.glideAPI.updateState().then(renderUpdateState).catch(() => {});
  }
}

// ---------- boot ----------
// Test/debug hook: lets the interaction harness assert real state changes
// after simulated pointer events (no behaviour change in the app itself).
window.__glide = { state, seek, rebuildMotion, resetTimeline, render, importVideoFile, toggleFullscreenPreview, applyPreviewFullscreen, showRecordingOverlay, hideRecordingOverlay, openExportsFolder, exportVideo, openHelp,
  saveProject, openProject, newProject, buildProject, applyLoadedProject, generateCaptions, renderCaptionSegList,
  togglePauseRecording, syncExportOptUI, addAnnotation, selectAnnotation, deleteAnnotation,
  duplicateAnnotation, renderAnnotationBlocks, renderAnnList, syncAnnEditor,
  applyPreset, applyDefaultPreset, saveCurrentPreset, renderPresetList,
  importMusicFile, deleteMusic, deleteVoiceover, setVoiceoverFromBlob,
  startVoiceoverRecording, stopVoiceoverRecording, renderAudioBlocks, syncAudioPanel,
  currentSpeechRegions, updateAudioTrackPlayback, locateTrackFile, verifyAudioTrackMedia, deleteSelected, duplicateSelected, isTypingTarget, openExportDialog, closeExportDialog, renderExportDialog, isProjectDirty, autosaveTick, maybeAutoGenerateCaptions, refreshCaptionAudioInfo, decodeCaptionAudio, afterVoiceoverCaptionChange, scheduleClickSound, updateCaptionPanel, setCaptionError, refreshTinyAsrStatus,
  setTinyAsrMock: (fn) => { tinyAsrMock = fn; },
  cancelCaptions, setCaptionStage, startCaptionJob, endCaptionJob,
  get captionJob() { return captionJob; },
  get pauseClock() { return pauseClock; }, get recPaused() { return recPaused; },
  setTimelineZoom, fitTimeline, renderRuler, toggleLoop, setLoop, frameStep,
  setClipMuted, splitSelected, renderClipBlocks, mediaFilesPayload, clipPlaylist, clipOutputDurationMs,
  addUserTrack, deleteUserTrack, toggleTrackProp, renderTracks, renderAllLanes, sanitizeSnapshot, sanitizeSamples, clipSegAtPlayhead, perfStats, applyPreviewSize,
  effectiveLoopRange, setCaptionPosition, setCamPosition, currentCaptionPosition, currentCamPosition,
  refreshCameraDevices, startCamRecorder, fileUrl,
  setRecordMode, startAreaRecording,
  setAreaSel: (sel) => { areaSel = sel; syncAreaStart(); startAreaPreview(); },
  get recordMode() { return recordMode; }, get areaSel() { return areaSel; },
  renderUpdateState, checkForUpdatesManual, installUpdateFromUi,
  get updateUiState() { return updateUiState; },
  get lastCaptionRect() { return lastCaptionRect; }, get lastCamBubble() { return lastCamBubble; },
  get camWarning() { return camWarning; }, get voiceEls() { return voiceEls; }, get musicEl() { return musicEl; } };
applyPlatformCopy();
wireAudioPanel(); wireTimelineView(); wirePositionDrag(); wirePositionControls();
if ($('lightweightMode')) {
  $('lightweightMode').value = lightweightOverride;
  $('lightweightMode').addEventListener('change', (e) => setLightweightOverride(e.target.value));
}
applyPreviewSize();
rebuildMotion(); renderRuler(); syncLoopUI(); syncCaptionPosControls(); syncCamControls();
renderCamSegList();
renderAnnotationBlocks(); renderAnnList(); syncAnnEditor(); renderPresetList();
renderTracks(); renderAudioBlocks(); syncAudioPanel(); renderClipBlocks(); refreshMicDevices();
syncSelZoomSlider();
captureDefaults();
updateTimelineActions();
if (params.get('shot')) {
  seek(3400); // mid-zoom on the Valhalla card for the screenshot
  if (params.get('shotZoom')) document.querySelector('[data-rail="cursor"]').click();
  if (params.get('shotCamera')) document.querySelector('[data-rail="camera"]').click();
  if (params.get('shotDrop')) $('dropOverlay').classList.remove('hidden');
  if (params.get('shotHelp')) openHelp();
  if (params.get('shotCaptions')) {
    document.querySelector('[data-rail="captions"]').click();
    state.captionSegments = [
      { id: 0, start: 0, end: 2400, text: 'This plugin is really good' },
      { id: 1, start: 2400, end: 4800, text: 'mute the first track, then export it', lowConf: true },
    ];
    state.captionVocab = 'Ableton, Serum';
    if ($('captionVocab')) $('captionVocab').value = state.captionVocab;
    renderCaptionSegList();
  }
  if (params.get('shotCaptionAudio')) {
    document.querySelector('[data-rail="captions"]').click();
    state.sourceKind = 'recording'; state.audioSources = ['mic', 'system'];
    state.captionAudioInfo = { status: 'detected', sources: ['mic', 'system'], durationMs: 32000, peak: 0.42, rms: 0.08 };
    updateCaptionPanel();
  }
  if (params.get('shotCaptionError')) {
    document.querySelector('[data-rail="captions"]').click();
    state.sourceKind = 'recording'; state.audioSources = ['mic'];
    state.captionAudioInfo = { status: 'detected', sources: ['mic'], durationMs: 32000, peak: 0.008, rms: 0.001 };
    setCaptionError('TinyASR heard no speech in this clip — peak level -42 dBFS (very quiet). Tip: speak closer to the mic / check the selected microphone in the Record sheet.');
    setTranscribeProgress(100, 'No speech detected — see the Captions panel.');
  }
  if (params.get('shotModelDownload')) {
    document.querySelector('[data-rail="captions"]').click();
    const applyShot = () => {
      const box = $('tinyAsrStatus');
      if (box) box.textContent = 'TinyASR English pack has a partial download (12 MB kept). Generate resumes it instead of restarting.';
      setModelDownloadUI(true);
      setTranscribeProgress(42, 'Downloading TinyASR English pack once… 12 MB / 35 MB (34%) · 4.2 MB/s · ETA 6s');
      const panel = $('panel');
      if (panel) panel.scrollTop = 620;
    };
    applyShot(); setTimeout(applyShot, 1200);
  }
  if (params.get('shotCaptionLoading')) {
    document.querySelector('[data-rail="captions"]').click();
    state.sourceKind = 'recording'; state.audioSources = ['mic'];
    state.captionAudioInfo = { status: 'detected', sources: ['mic'], durationMs: 32000, peak: 0.42, rms: 0.08 };
    state.transcribing = true;
    startCaptionJob(32);
    captionJob.startedAt = Date.now() - 47000;
    setCaptionStage('loading', 80, 'Loading TinyASR English pack…');
    updateCaptionPanel();
    const panel = $('panel'); if (panel) panel.scrollTop = 620;
  }
  if (params.get('shotAnnotate')) {
    state.annotations = [
      Ann.normalize({ id: 'shot-blur', type: 'blur', start: 2400, end: 6800, x: 0.6, y: 0.14, w: 0.3, h: 0.2, blur: 20, shape: 'rect', blurStyle: 'blur', entry: 'none' }, state.duration),
      Ann.normalize({ id: 'shot-arrow', type: 'arrow', start: 2400, end: 6800, x: 0.3, y: 0.66, x2: 0.56, y2: 0.42, color: '#ffd23c', width: 8, direction: 'upRight', entry: 'none' }, state.duration),
      Ann.normalize({ id: 'shot-text', type: 'text', start: 2400, end: 6800, x: 0.28, y: 0.74, w: 0.44, h: 0.13, text: 'the plugin is right here', fontSize: 36, color: '#ffffff', bg: true, entry: 'none' }, state.duration),
    ];
    seek(3400);
    selectAnnotation(state.annotations[2], false);
  }
  if (params.get('shotStyles')) {
    state.presetStore.defaultId = 'builtin-reel';
    state.presetStore.activeId = 'builtin-tutorial';
    document.querySelector('[data-rail="styles"]').click();
    renderPresetList();
  }
  if (params.get('shotCaptionStyle')) {
    document.querySelector('[data-rail="captions"]').click();
    state.captionSegments = [{ id: 0, start: 0, end: 14000, text: 'this voiceover is transcribed with styled captions' }];
    state.captionStyle = { font: 'jakarta', color: '#ffd23c', bgColor: '#160b2e', bgOpacity: 0.9, bold: true, wordsPerLine: 4, maxWidth: 0.72 };
    state.captionAudioInfo = { status: 'detected', sources: ['mic', 'voiceover'], durationMs: 14000, peak: 0.42, rms: 0.08 };
    state.voiceovers = [Aud.normalizeVoiceover({ id: 'shot-voice', name: 'Voiceover 1', start: 1000, durationMs: 8000, volume: 1, peaks: [] }, state.duration)];
    state.selectedVoiceover = state.voiceovers[0]; syncVoiceAlias();
    syncAllControls(); renderCaptionSegList(); updateCaptionPanel(); seek(3400);
    if ($('captionNote')) $('captionNote').textContent = '1 segment from voiceover + clip audio (music excluded), on-device.';
    setTimeout(() => { if ($('captionFont')) $('captionFont').scrollIntoView({ block: 'center' }); }, 60);
  }
  if (params.get('shotTimeline')) {
    state.captionSegments = [{ id: 0, start: 0, end: 14000, text: 'drag me anywhere, loop this part' }];
    state.captionPosition = { x: 0.5, y: 0.5 };
    state.cameraSegments = [{ id: 1, start: 0, end: state.duration, enabled: true, camPosition: { x: 0.88, y: 0.2 }, camScale: 1.1 }];
    state.trimStart = 1500; state.trimEnd = 11000;
    setLoop(true, false); seek(3400);
    setTimelineZoom(2.5, 3400, 0.4);
    syncAllControls(); updateTrimUI();
  }
  if (params.get('shotCursorPolish')) {
    document.querySelector('[data-rail="cursor"]').click();
    state.cursorStyle = 'ring'; state.cursorAutoHide = true; state.cursorHideDelayMs = 2000;
    state.clickSoundOn = true; state.clickSoundStyle = 'pop'; state.clickSoundVolume = 0.65;
    syncAllControls(); seek(3400);
  }
  if (params.get('shotAudio')) {
    const fakePeaks = Array.from({ length: 220 }, (_, i) =>
      Math.max(0.08, Math.abs(Math.sin(i * 0.55)) * (0.45 + 0.5 * Math.abs(Math.sin(i * 0.13)))));
    state.music = Aud.normalizeMusic({ id: 'shot-music', name: 'lofi-beat.mp3', durationMs: 9000,
      start: 0, volume: 0.35, fadeInMs: 800, fadeOutMs: 1200, loop: true, peaks: fakePeaks }, state.duration);
    state.voiceovers = [Aud.normalizeVoiceover({ id: 'shot-voice', name: 'Voiceover 1', durationMs: 5200,
      start: 2600, volume: 1, peaks: fakePeaks.map((x) => x * 0.8) }, state.duration)];
    state.selectedVoiceover = state.voiceovers[0]; syncVoiceAlias();
    state.captionSegments = [
      { id: 0, start: 2600, end: 4800, text: 'plugin dhundhne me time waste mat karo' },
      { id: 1, start: 4800, end: 7600, text: 'music khud duck ho jayega' },
    ];
    state.selectedKind = 'music';
    state.voiceCleanup = { enabled: true, strength: 100 };
    seek(3400);
    document.querySelector('[data-rail="audio"]').click();
    renderAudioBlocks(); syncAudioPanel();
  }
  if (params.get('shotMultiVoice') || params.get('shotSplitClip')) {
    const fakePeaks = Array.from({ length: 180 }, (_, i) =>
      Math.max(0.1, Math.abs(Math.sin(i * 0.6)) * (0.5 + 0.45 * Math.abs(Math.sin(i * 0.17)))));
    state.voiceovers = Aud.normalizeVoiceovers([
      { id: 'shot-vo1', name: 'Voiceover 1', start: 600, durationMs: 3400, volume: 1, peaks: fakePeaks },
      { id: 'shot-vo2', name: 'Voiceover 2', start: 5200, durationMs: 3000, volume: 0.8, peaks: fakePeaks.map((x) => x * 0.75) },
      { id: 'shot-vo3', name: 'Voiceover 3', start: 9400, durationMs: 3200, volume: 1, peaks: fakePeaks.map((x) => x * 0.9) },
    ], state.duration);
    state.voiceovers.forEach((v) => { state.voiceMedia[v.id] = { blob: null, path: null, ext: 'webm', missing: false }; });
    state.selectedVoiceover = state.voiceovers[1]; state.selectedKind = 'voiceover';
    state.muted = true;
    if (params.get('shotSplitClip')) {
      let segs = ClipSegs.splitAt(state.clipSegments, 4600, state.duration).segments;
      segs = ClipSegs.splitAt(segs, 9200, state.duration).segments;
      segs[1].speed = 1.5;
      state.clipSegments = segs;
      state.selectedClipSeg = segs[1]; state.selectedKind = 'clip';
      seek(5200, 1);
    } else seek(5600);
    document.querySelector('[data-rail="audio"]').click();
    syncAllControls(); renderAudioBlocks(); syncAudioPanel();
    renderClipBlocks(); syncClipMuteUI(); updateTimelineActions();
    setStatus(params.get('shotSplitClip')
      ? 'Clip split into 3 segments — middle plays at 1.5×. Clip muted, voiceovers still play.'
      : '3 voiceover segments kept — recording again adds another, nothing is overwritten.');
  }
  if (params.get('shotSettings')) document.querySelector('[data-rail="settings"]').click();
  if (params.get('shotHelp')) openHelp();
  if (params.get('shotReport')) openReport();
  if (params.get('shotProject')) $('projectMenu').classList.remove('hidden');
  if (params.get('shotArea')) {
    $('recordSheet').classList.remove('hidden'); setRecordMode('area');
    $('camOn').checked = true; syncCamSelectRow();
  }
  if (params.get('shotRecord')) {
    if (GLIDE_PLATFORM === 'linux') openRecordSheet();
    else { $('recordSheet').classList.remove('hidden'); refreshMicDevices(); }
  }
  if (params.get('shotExportOpts')) document.querySelector('[data-rail="settings"]').click();
  if (params.get('shotExportDialog')) openExportDialog();
  if (params.get('shotTimeline')) {
    const seg = state.segments.find((x) => state.time >= x.start && state.time <= x.end) || state.segments[0];
    if (seg) selectZoom(seg, false);
  }
}
paintAllRanges();
syncExportOptUI();
renderCaptionSegList();
updateCaptionPanel();
refreshTinyAsrStatus();
savedProjectSignature = currentSignature();
refreshDirtyUI();
refreshRecent();
initUpdateUi();
checkAutosaveRestore();
requestAnimationFrame(loop);
setCursorMode('native');
setStatus('Demo loaded — press play and watch the zooms. Then Record your own screen.');

if (params.get('exportTest')) {
  (async () => {
    try {
      await document.fonts.ready;
      const result = await exportVideo({ test: true, quality: params.get('exportQuality') || undefined, fps: params.get('exportFps') ? parseInt(params.get('exportFps'), 10) : undefined });
      const outPath = params.get('exportPath');
      let saved = null;
      if (outPath) saved = await window.glideAPI.saveTo(outPath, result.buffer);
      window.glideAPI.exportTestDone({ ok: true, mime: result.mime, ext: result.ext, bytes: result.bytes, saved, durationMs: result.durationMs, durationFixed: result.durationFixed, width: result.width, height: result.height, fps: result.fps, quality: result.quality });
    } catch (e) {
      window.glideAPI.exportTestDone({ ok: false, error: String(e && e.message || e) });
    }
  })();
}
