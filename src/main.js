const { app, BrowserWindow, ipcMain, desktopCapturer, screen, dialog, session, globalShortcut, shell, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const tinyAsrStore = require('./tinyasr-store');
const { createDownloader } = require('./model-download');
const projectMedia = require('./project-media');
const { glidePathFromArgv } = require('./file-assoc');
const reportConfig = require('./report-config');
const bugReport = require('./report');
const updateCore = require('./update');
const updateDownload = require('./update-download');
const voiceCleanup = require('./voice-cleanup');
const platformCore = require('./platform');
const { createXinputParser } = require('./linux-input');
const caps = platformCore.capabilities(process.platform, process.env);
if (caps.isLinux && caps.session === 'wayland') {
  // Wayland screen capture goes through xdg-desktop-portal + PipeWire;
  // Chromium's PipeWire capturer must be enabled for getDisplayMedia /
  // desktopCapturer to reach the portal picker. On X11 the flag must
  // NOT be set: it forces the PipeWire capturer and breaks the native
  // X11 capturer where no portal exists (verified under Xvfb).
  try { app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer'); } catch (_) {}
}
const zlib = require('zlib');

let win = null;
let overlayWin = null;
let areaWin = null; // Area + Facecam selector overlay (one display)
let areaSelectResolve = null;
let overlayState = null; // { startedAt, micOn } while recording
let captureChoice = { sourceId: null, systemAudio: false };
let lastCaptureSources = []; // DesktopCapturerSource objects from glide:sources
let busyReason = null; let closeConfirmed = false;
let nativeProc = null; // module scope: overlay fallback needs helper stdin

// ---- v0.16.1 security: IPC sender validation, approved-path registry,
// navigation/permission guards, crash-safe error reporting. The renderer
// is treated as untrusted: privileged IPC only from the main window's
// main frame on our index.html; the overlay may only stop/pause.
const plainText = projectMedia.plainDialogText;
let lastMainErrorDialogAt = 0;
function reportMainError(context, err) {
  const message = plainText(String((err && err.message) || err || 'unknown error'), 300);
  console.error(`[glide] ${context}:`, (err && err.stack) || err);
  const now = Date.now();
  if (now - lastMainErrorDialogAt < 60000) return; // no dialog spam / crash loop
  lastMainErrorDialogAt = now;
  try {
    if (!app.isReady()) return;
    const opts = { type: 'error', buttons: ['OK'], title: 'Glide hit a problem',
      message: 'Glide hit an unexpected problem and kept running.',
      detail: `${plainText(context, 80)}: ${message}` };
    const p = (win && !win.isDestroyed())
      ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts);
    if (p && p.catch) p.catch(() => {});
  } catch (_) { /* reporting must never crash main */ }
}
process.on('uncaughtException', (err) => reportMainError('uncaught exception', err));
process.on('unhandledRejection', (err) => reportMainError('unhandled rejection', err));

// Paths main itself handed out or the user chose (dialog, argv/open-file,
// recent list, native temp recording, export-test target). Renderer-
// supplied paths for save/open/copy must be in here or inside an allowed
// Glide folder — never an arbitrary path the renderer invents.
const approvedPaths = new Map(); // key -> { kind, path }
function pathKeyOf(p) {
  try {
    const resolved = path.resolve(String(p));
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  } catch (_) { return null; }
}
function approvePath(p, kind) {
  if (typeof p !== 'string' || !p || p.length > 4096 || /[\u0000-\u001f\u007f]/.test(p)) return null;
  const key = pathKeyOf(p);
  if (!key) return null;
  approvedPaths.delete(key);
  approvedPaths.set(key, { kind: kind || 'path', path: path.resolve(p) });
  while (approvedPaths.size > 500) approvedPaths.delete(approvedPaths.keys().next().value);
  return approvedPaths.get(key).path;
}
function isApprovedPath(p) {
  if (typeof p !== 'string' || !p) return false;
  const key = pathKeyOf(p);
  return !!key && approvedPaths.has(key);
}
function approveProjectAndMedia(projectPath, mediaPaths) {
  if (projectPath) approvePath(projectPath, 'project');
  const walk = (v) => {
    if (typeof v === 'string') approvePath(v, 'media');
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(mediaPaths || {});
}
function exportsDir(create) {
  const base = process.env.GLIDE_EXPORTS_DIR || path.join(app.getPath('videos'), 'Glide Exports');
  if (create !== false) fs.mkdirSync(base, { recursive: true });
  return base;
}
function projectsDir(create) {
  const base = process.env.GLIDE_PROJECTS_DIR || path.join(app.getPath('videos'), 'Glide Projects');
  if (create !== false) fs.mkdirSync(base, { recursive: true });
  return base;
}
function recentPath() { return path.join(app.getPath('userData'), 'glide-recent.json'); }
function readRecent() {
  try { const r = JSON.parse(fs.readFileSync(recentPath(), 'utf8')); return Array.isArray(r) ? r : []; }
  catch (_) { return []; }
}
function addRecent(entry) {
  const list = readRecent().filter((x) => x && x.path !== entry.path);
  list.unshift(entry);
  try { fs.writeFileSync(recentPath(), JSON.stringify(list.slice(0, 10), null, 2)); } catch (_) {}
  try { if (entry && entry.path) app.addRecentDocument(entry.path); } catch (_) {}
  approvePath(entry && entry.path, 'project');
  return list.slice(0, 10);
}
function allowedGlideDirs() {
  const dirs = [];
  try { dirs.push(app.getPath('userData')); } catch (_) {}
  try { dirs.push(exportsDir(false)); } catch (_) {}
  try { dirs.push(projectsDir(false)); } catch (_) {}
  return dirs;
}
function isWithinAllowedDir(p) {
  return allowedGlideDirs().some((d) => projectMedia.isPathWithinDir(d, p));
}
function isGlideFilePath(p) {
  return typeof p === 'string' && p.length <= 4096 &&
    !/[\u0000-\u001f\u007f]/.test(p) && /\.glide$/i.test(p.trim());
}
// existingPath / project-open-path: only a project main already knows
// (opened, saved, dialog-chosen, argv, recent) or a .glide inside the
// Glide Projects folder. Anything else falls back to a user dialog.
function isApprovedProjectPath(p) {
  if (!isGlideFilePath(p)) return false;
  if (isApprovedPath(p)) return true;
  const key = pathKeyOf(p);
  if (readRecent().some((x) => x && pathKeyOf(x.path) === key)) {
    approvePath(p, 'project');
    return true;
  }
  try { if (projectMedia.isPathWithinDir(projectsDir(false), p)) return true; } catch (_) {}
  return false;
}
// sourcePath media copy: only files main handed the renderer (opened /
// saved / autosave media, native temp recording) or files inside Glide's
// own folders or an approved project's <stem>-media folder.
function isApprovedMediaSource(p) {
  if (typeof p !== 'string' || !p || p.length > 4096 || /[\u0000-\u001f\u007f]/.test(p)) return false;
  if (isApprovedPath(p)) return true;
  if (projectMedia.isUncOrRemotePath(p)) return false;
  const resolved = path.resolve(p);
  if (isWithinAllowedDir(resolved)) return true;
  if (path.dirname(resolved) === path.resolve(os.tmpdir()) &&
      /^glide-native-\d+\.mp4$/i.test(path.basename(resolved))) return true;
  for (const entry of approvedPaths.values()) {
    if (entry.kind !== 'project') continue;
    const stem = path.basename(entry.path).replace(/\.glide$/i, '');
    const mediaDir = path.join(path.dirname(entry.path),
      `${stem.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-')}-media`);
    if (projectMedia.isPathWithinDir(mediaDir, resolved)) return true;
  }
  return false;
}
function frameIsAppFile(frame, fileName) {
  try {
    if (!frame || frame.parent) return false; // main frame only
    const u = new URL(frame.url);
    if (u.protocol !== 'file:') return false;
    return decodeURIComponent(u.pathname).replace(/\\/g, '/')
      .endsWith('/src/' + fileName);
  } catch (_) { return false; }
}
function isMainSender(event) {
  return !!(win && !win.isDestroyed() && event &&
    event.sender === win.webContents &&
    frameIsAppFile(event.senderFrame, 'index.html'));
}
function isOverlaySender(event) {
  return !!(overlayWin && !overlayWin.isDestroyed() && event &&
    event.sender === overlayWin.webContents &&
    frameIsAppFile(event.senderFrame, 'overlay.html'));
}
function isAreaSender(event) {
  return !!(areaWin && !areaWin.isDestroyed() && event &&
    event.sender === areaWin.webContents &&
    frameIsAppFile(event.senderFrame, 'area-selector.html'));
}
function handleMain(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isMainSender(event)) {
      console.error(`[glide] blocked IPC ${channel} from untrusted sender`);
      throw new Error(`Blocked IPC from an untrusted sender: ${channel}`);
    }
    return fn(event, ...args);
  });
}
function onMain(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    if (!isMainSender(event)) {
      console.error(`[glide] blocked IPC ${channel} from untrusted sender`);
      return;
    }
    fn(event, ...args);
  });
}
function onOverlay(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    if (!isOverlaySender(event)) {
      console.error(`[glide] blocked IPC ${channel} from non-overlay sender`);
      return;
    }
    fn(event, ...args);
  });
}
function onArea(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    if (!isAreaSender(event)) {
      console.error(`[glide] blocked IPC ${channel} from non-area sender`);
      return;
    }
    fn(event, ...args);
  });
}
function guardWebContents(wc, fileName, label) {
  wc.setWindowOpenHandler(({ url }) => {
    console.error(`[glide] blocked window-open from ${label}:`, plainText(url, 200));
    return { action: 'deny' };
  });
  const blockNav = (event, url) => {
    let ok = false;
    try {
      const u = new URL(url);
      ok = u.protocol === 'file:' &&
        decodeURIComponent(u.pathname).replace(/\\/g, '/').endsWith('/src/' + fileName);
    } catch (_) { ok = false; }
    if (!ok) {
      event.preventDefault();
      console.error(`[glide] blocked navigation from ${label}:`, plainText(url, 200));
    }
  };
  wc.on('will-navigate', blockNav);
  wc.on('will-redirect', blockNav);
  wc.on('will-attach-webview', (event) => event.preventDefault());
  wc.on('render-process-gone', (_e, details) => {
    reportMainError(`${label} renderer gone (${plainText(details && details.reason, 40)})`,
      new Error('renderer process exited'));
  });
}
const MAX_IPC_BUFFER_BYTES = 2 * 1024 * 1024 * 1024;
function asBuffer(value) {
  let buf = null;
  if (value instanceof ArrayBuffer) buf = Buffer.from(value);
  else if (ArrayBuffer.isView(value)) {
    buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (!buf || buf.length > MAX_IPC_BUFFER_BYTES) return null;
  return buf;
}
function sanitizeOverlayState(state) {
  const out = {};
  if (!state || typeof state !== 'object') return out;
  if (Number.isFinite(state.startedAt) && state.startedAt > 0) out.startedAt = state.startedAt;
  if (typeof state.micOn === 'boolean') out.micOn = state.micOn;
  if (Number.isFinite(state.pausedAt) && state.pausedAt > 0) out.pausedAt = state.pausedAt;
  else if (state.pausedAt === null) out.pausedAt = null;
  if (Number.isFinite(state.pausedTotal) && state.pausedTotal >= 0) out.pausedTotal = state.pausedTotal;
  return out;
}
// ---- auto-update (GitHub releases, CoderPiyush07/glide) ----
// Launch check: packaged builds only, delayed, silent on failure except
// the exact stage recorded for Settings. Manual check + Update now come
// through handleMain IPC; the renderer never supplies a URL or path —
// main re-validates the asset URL it picked from the API payload, and
// only that installer is ever downloaded/spawned. Portable builds (no
// installer marker, exe outside %LOCALAPPDATA%\Programs\Glide) open the
// release page instead of self-installing. The per-user installer
// replaces only the app folder: settings/models (userData) and
// projects/exports (Videos) are untouched.
const UPDATE_LAUNCH_DELAY_MS = 8000;
let updateState = {
  status: 'idle', // idle|checking|up-to-date|available|downloading|installing|error
  currentVersion: null, latestVersion: null, releaseUrl: null,
  assetName: null, assetSize: null, installKind: null,
  stage: null, error: null, progress: null, checkedAt: null,
};
let updateRelease = null; // full parsed release incl. asset URL (main-only)
let updateCheckPromise = null;
let updateInstallPromise = null;
function detectInstallKind() {
  let markerExists = false;
  try {
    markerExists = app.isPackaged &&
      fs.existsSync(path.join(path.dirname(process.execPath), updateCore.INSTALL_MARKER));
  } catch (_) { markerExists = false; }
  if (!app.isPackaged) return 'portable';
  return updateCore.detectInstallKind({
    exePath: process.execPath,
    localAppData: process.env.LOCALAPPDATA || '',
    markerExists,
  });
}
function publicUpdateState() {
  return Object.assign({}, updateState, {
    currentVersion: updateState.currentVersion || app.getVersion(),
    installKind: updateState.installKind || detectInstallKind(),
    packaged: app.isPackaged,
  });
}
function setUpdateState(patch) {
  updateState = Object.assign({}, updateState, patch);
  const view = publicUpdateState();
  if (win && !win.isDestroyed()) {
    try { win.webContents.send('glide:update-state-changed', view); } catch (_) {}
  }
  return view;
}
async function fetchGithubJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let res;
  try {
    res = await net.fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Glide/${app.getVersion()}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    });
  } catch (e) {
    throw updateCore.updateError('check',
      `could not reach GitHub to check for updates (${plainText(e && e.message, 160) || 'network error'})`);
  } finally { clearTimeout(timer); }
  if (!res.ok) {
    throw updateCore.updateError('check',
      res.status === 404
        ? 'GitHub has no published Glide release yet (HTTP 404).'
        : `GitHub update check failed (HTTP ${res.status}).`);
  }
  let text;
  try { text = await res.text(); }
  catch (e) {
    throw updateCore.updateError('check',
      `could not read GitHub's update response (${plainText(e && e.message, 160) || 'read error'})`);
  }
  if (text.length > 1024 * 1024) {
    throw updateCore.updateError('check', "GitHub's update response was unexpectedly large.");
  }
  let payload;
  try { payload = JSON.parse(text); }
  catch (_) { throw updateCore.updateError('check', "GitHub's update response was not valid JSON."); }
  return payload;
}
async function fetchLatestRelease() {
  return updateCore.parseRelease(
    await fetchGithubJson(updateCore.UPDATE_API_URL), app.getVersion());
}
// Linux beta: check-only. Lists releases (pre-releases included),
// finds the newest AppImage, and only ever links to the release
// page — nothing is downloaded or installed by Glide itself.
async function fetchLatestLinuxRelease() {
  return updateCore.parseLinuxReleases(
    await fetchGithubJson(updateCore.UPDATE_LIST_API_URL), app.getVersion());
}
// manual=false is the launch check: failures stay silent (no banner, no
// dialog) but the exact stage + message land in Settings via state.
function checkForUpdates(manual) {
  if (caps.autoUpdate === 'manual') {
    return Promise.resolve(setUpdateState({ status: 'error', stage: 'check',
      error: platformCore.UPDATE_MANUAL_MESSAGE, progress: null,
      currentVersion: app.getVersion(), installKind: detectInstallKind(),
      checkedAt: Date.now() }));
  }
  const linuxCheckOnly = caps.autoUpdate === 'check-only';
  if (updateInstallPromise) return Promise.resolve(publicUpdateState());
  if (updateCheckPromise) return updateCheckPromise;
  updateCheckPromise = (async () => {
    setUpdateState({ status: 'checking', stage: 'check', error: null, progress: null,
      currentVersion: app.getVersion(),
      installKind: linuxCheckOnly ? 'linux' : detectInstallKind() });
    try {
      const release = linuxCheckOnly
        ? await fetchLatestLinuxRelease()
        : await fetchLatestRelease();
      updateRelease = release;
      if (release.updateAvailable) {
        const missingAsset = !linuxCheckOnly && !release.asset && detectInstallKind() === 'installed';
        setUpdateState({ status: 'available', latestVersion: release.latestVersion,
          releaseUrl: release.releaseUrl,
          assetName: release.asset ? release.asset.name : null,
          assetSize: release.asset ? release.asset.size : null,
          stage: missingAsset ? 'check' : null,
          error: missingAsset
            ? `Update check: Glide v${release.latestVersion} is out, but its GitHub release has no Glide-Setup installer asset to download.`
            : null,
          checkedAt: Date.now() });
      } else {
        setUpdateState({ status: 'up-to-date',
          latestVersion: release.latestVersion || app.getVersion(),
          releaseUrl: release.releaseUrl, assetName: null, assetSize: null,
          stage: null, error: null, checkedAt: Date.now() });
      }
    } catch (e) {
      const stage = (e && e.stage) || 'check';
      console.error(`[glide] update ${stage} failed:`, (e && e.message) || e);
      setUpdateState({ status: 'error', stage,
        error: `Update ${stage} failed: ${plainText(e && e.message, 300) || 'unknown error'}`,
        checkedAt: Date.now() });
      if (!manual) { /* silent on launch: Settings shows the stage above */ }
    } finally { updateCheckPromise = null; }
    return publicUpdateState();
  })();
  return updateCheckPromise;
}
// Installer download lives in update-download.js: Electron net.fetch
// redirect:'manual' rejects "Redirect was cancelled" on GitHub's 302
// (the v0.17.1 bug), so that case falls back to https with every hop
// allowlist-validated.
async function downloadInstaller(release) {
  const asset = release.asset;
  if (!asset || !updateCore.isValidReleaseAssetUrl(asset.url, asset.name)) {
    throw updateCore.updateError('check',
      `Glide v${release.latestVersion} has no valid Glide-Setup installer asset on GitHub.`);
  }
  return updateDownload.downloadInstallerAsset({
    asset,
    destDir: path.join(app.getPath('userData'), 'updates'),
    fetchImpl: (url, opts) => net.fetch(url, opts),
    userAgent: `Glide/${app.getVersion()}`,
    onProgress: (pct) => setUpdateState(
      { status: 'downloading', stage: 'download', progress: pct, error: null }),
  });
}
function launchInstallerAndQuit(installerPath) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      // /UPDATE: installer waits for this Glide to exit instead of
      // prompting to kill it (installer/glide.nsi .onInit).
      child = spawn(installerPath, ['/UPDATE'], { detached: true, stdio: 'ignore' });
    } catch (e) {
      reject(updateCore.updateError('install',
        `could not launch the installer (${plainText(e && e.message, 160) || 'spawn failed'})`));
      return;
    }
    let settled = false;
    child.once('error', (e) => {
      if (settled) return;
      settled = true;
      reject(updateCore.updateError('install',
        `could not launch the installer (${plainText(e && e.message, 160) || 'spawn failed'})`));
    });
    child.once('spawn', () => {
      if (settled) return;
      settled = true;
      try { child.unref(); } catch (_) {}
      resolve(true);
      // Quit so the installer can replace Glide.exe. Settings, models,
      // projects and exports live outside the install folder and stay.
      closeConfirmed = true;
      busyReason = null;
      setTimeout(() => app.quit(), 350);
    });
  });
}
// Update now. Portable: open the validated release page. Installed:
// download (progress via update-state), verify size, launch + quit.
// Every failure names its stage: check / download / install.
function installUpdate() {
  if (updateInstallPromise) return updateInstallPromise;
  updateInstallPromise = (async () => {
    try {
      if (!updateRelease || !updateRelease.updateAvailable) {
        await checkForUpdates(true);
      }
      const release = updateRelease;
      if (!release || !release.updateAvailable) {
        if (updateState.status === 'error') {
          return { ok: false, stage: updateState.stage || 'check', error: updateState.error,
            state: publicUpdateState() };
        }
        return { ok: false, stage: 'check',
          error: 'Update check: no newer Glide release is available.',
          state: publicUpdateState() };
      }
      if (detectInstallKind() !== 'installed') {
        if (!updateCore.isValidReleasePageUrl(release.releaseUrl)) {
          throw updateCore.updateError('install', 'the GitHub release page URL was not valid.');
        }
        setUpdateState({ status: 'available', stage: 'install', error: null, progress: null });
        await shell.openExternal(release.releaseUrl);
        return { ok: true, openedReleasePage: true, portable: caps.autoUpdate !== 'check-only',
          latestVersion: release.latestVersion, state: publicUpdateState() };
      }
      setUpdateState({ status: 'downloading', stage: 'download', progress: 0, error: null });
      const installerPath = await downloadInstaller(release);
      setUpdateState({ status: 'installing', stage: 'install', progress: 100, error: null });
      await launchInstallerAndQuit(installerPath);
      return { ok: true, installing: true, latestVersion: release.latestVersion,
        state: publicUpdateState() };
    } catch (e) {
      const stage = (e && e.stage) || 'install';
      console.error(`[glide] update ${stage} failed:`, (e && e.message) || e);
      const message = `Update ${stage} failed: ${plainText(e && e.message, 300) || 'unknown error'}`;
      setUpdateState({ status: 'error', stage, error: message, progress: null });
      return { ok: false, stage, error: message, state: publicUpdateState() };
    } finally { updateInstallPromise = null; }
  })();
  return updateInstallPromise;
}

// save-to exists only for the automated export test: the exact target
// named on the command line / environment by whoever launched Glide.
const exportTestArg = process.argv.find((a) => a.startsWith('--export-test='));
const exportTestPath = (exportTestArg && exportTestArg.split('=').slice(1).join('=')) ||
  process.env.GLIDE_EXPORT_TEST_PATH || null;
if (exportTestPath) approvePath(exportTestPath, 'export-test');
// v0.16: double-clicking a .glide file (installer file association) must
// open it in the running Glide, not spawn a second copy. Packaged builds
// take the single-instance lock; dev/test runs skip it so screenshot and
// harness Electrons can run side by side.
let pendingOpenPath = glidePathFromArgv(process.argv.slice(app.isPackaged ? 1 : 2));
if (pendingOpenPath) approvePath(pendingOpenPath, 'project');
function sendOpenPath(filePath) {
  if (!filePath || !isGlideFilePath(filePath)) return;
  approvePath(filePath, 'project');
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    win.webContents.send('glide:open-project-path', filePath);
  } else {
    pendingOpenPath = filePath; // delivered on did-finish-load
  }
}
if (app.isPackaged) {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
  } else {
    app.on('second-instance', (_e, argv) => {
      const p = glidePathFromArgv(argv.slice(1));
      if (p) sendOpenPath(p);
      else if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    });
  }
}
app.on('open-file', (e, filePath) => { e.preventDefault(); sendOpenPath(filePath); });

// ---- click detection (Windows): GetAsyncKeyState via koffi, graceful fallback
let getAsyncKeyState = null;
let setWindowDisplayAffinity = null;
let getWindowDisplayAffinity = null;
let getLastError = null;
let clickDetection = 'unavailable';
if (process.platform === 'win32') {
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    getAsyncKeyState = user32.func('short __stdcall GetAsyncKeyState(int vKey)');
    // v0.8.1: Electron setContentProtection alone did NOT keep the overlay
    // pill out of Piyush's recording, so call Win32 directly and verify.
    setWindowDisplayAffinity = user32.func('bool __stdcall SetWindowDisplayAffinity(uintptr_t hwnd, uint32_t affinity)');
    getWindowDisplayAffinity = user32.func('bool __stdcall GetWindowDisplayAffinity(uintptr_t hwnd, _Out_ uint32_t *affinity)');
    try { getLastError = koffi.load('kernel32.dll').func('uint32_t __stdcall GetLastError()'); } catch (_) {}
    clickDetection = 'koffi';
  } catch (e) {
    console.error('koffi unavailable, click detection off:', e.message);
  }
}
const WDA_NONE = 0x00;
const WDA_EXCLUDEFROMCAPTURE = 0x11;
// Apply + verify capture exclusion on a BrowserWindow. Returns
// { protected, affinity, error } — never silently assumes success.
function applyCaptureExclusion(bw, on, label) {
  if (!bw || bw.isDestroyed()) return { protected: false, affinity: null, error: 'window gone' };
  try { bw.setContentProtection(!!on); } catch (_) {}
  if (process.platform !== 'win32') {
    // Honest stub: setContentProtection is a no-op for capture
    // exclusion on Linux today; never claim the overlay is hidden.
    return { protected: false, affinity: null,
      error: on ? 'capture exclusion is Windows-only for now' : null };
  }
  if (!setWindowDisplayAffinity) return { protected: false, affinity: null, error: 'koffi/user32 unavailable' };
  try {
    const handle = bw.getNativeWindowHandle();
    const hwnd = handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0));
    const want = on ? WDA_EXCLUDEFROMCAPTURE : WDA_NONE;
    const ok = setWindowDisplayAffinity(hwnd, want);
    let affinity = null, verifyOk = false;
    if (getWindowDisplayAffinity) {
      const out = [0];
      verifyOk = !!getWindowDisplayAffinity(hwnd, out);
      affinity = out[0];
    }
    const isProtected = on ? (verifyOk ? affinity === WDA_EXCLUDEFROMCAPTURE : !!ok) : true;
    if (!isProtected || !ok) {
      console.error(`[glide] SetWindowDisplayAffinity(${label}) ok=${ok} affinity=${affinity} lastError=${getLastError ? getLastError() : '?'}`);
    }
    return { protected: isProtected, affinity, error: isProtected ? null : `affinity=${affinity} setOk=${ok}` };
  } catch (e) {
    console.error(`[glide] capture exclusion failed (${label}):`, e.message);
    return { protected: false, affinity: null, error: e.message };
  }
}

// Safe stdin write to the native helper: a crashed/exited helper must
// surface as {ok:false}, never an unhandled EPIPE that takes main down.
function writeNativeCommand(command) {
  const proc = nativeProc;
  if (!proc || proc.exitCode !== null || proc.signalCode) return false;
  const stdin = proc.stdin;
  if (!stdin || stdin.destroyed || !stdin.writable) return false;
  try {
    stdin.write(command, (err) => {
      if (err) console.error('[glide] native helper stdin write failed:', err.message);
    });
    return true;
  } catch (e) {
    console.error('[glide] native helper stdin write failed:', e.message);
    return false;
  }
}

// ---- cursor tracking
let trackTimer = null;
let trackSamples = [];
let trackStartedAt = 0;
// Linux X11 click state from the optional xinput subprocess.
let xinputProc = null;
let xinputDown = false;
let xinputOk = false;
function startXinputClicks() {
  xinputDown = false; xinputOk = false;
  try {
    // Probe first so track-start can honestly report click detection
    // before recording begins, not after the first click.
    const probe = require('child_process').spawnSync('xinput', ['--version'], { timeout: 2000 });
    if (probe.error || probe.status !== 0) return;
    xinputOk = true;
    const proc = spawn('xinput', ['test-xi2', '--root'], { stdio: ['ignore', 'pipe', 'ignore'] });
    xinputProc = proc;
    const parser = createXinputParser();
    let buf = '';
    proc.stdout.on('data', (d) => {
      xinputOk = true; // tool exists and is streaming events
      buf += d.toString();
      if (buf.length > 65536) buf = buf.slice(-65536);
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 1);
        const down = parser.feed(line);
        if (down !== null) xinputDown = down;
      }
    });
    proc.on('error', () => { if (xinputProc === proc) { xinputProc = null; xinputOk = false; } });
    proc.on('exit', () => { if (xinputProc === proc) { xinputProc = null; xinputDown = false; } });
  } catch (_) { xinputProc = null; xinputOk = false; }
}
function stopXinputClicks() {
  if (xinputProc) { try { xinputProc.kill(); } catch (_) {} xinputProc = null; }
  xinputDown = false;
}
function effectiveClickDetection() {
  if (caps.isWindows) return clickDetection;
  if (caps.isLinux && caps.session !== 'wayland') return xinputOk ? 'xinput' : 'position-only';
  return 'unavailable';
}
function startTracking() {
  trackSamples = [];
  trackStartedAt = Date.now();
  if (trackTimer) clearInterval(trackTimer);
  trackTimer = null;
  if (caps.cursorTracking === 'unavailable') {
    // Wayland: global cursor position cannot be read by design.
    // Record no samples rather than fake/stale positions; renderer
    // labels auto-zoom unavailable and zooms stay manual.
    return;
  }
  if (caps.isLinux) startXinputClicks();
  trackTimer = setInterval(() => {
    const p = screen.getCursorScreenPoint();
    let down = false;
    if (getAsyncKeyState) {
      try { down = (getAsyncKeyState(0x01) & 0x8000) !== 0; } catch (_) { down = false; }
    } else if (caps.isLinux) {
      down = xinputDown;
    }
    trackSamples.push({ t: Date.now(), x: p.x, y: p.y, down });
  }, 8); // ~125Hz polling halves click-time quantization (±4ms)
}
function stopTracking() {
  if (trackTimer) clearInterval(trackTimer);
  trackTimer = null;
  const detection = effectiveClickDetection();
  stopXinputClicks();
  return { samples: trackSamples, startedAt: trackStartedAt, endedAt: Date.now(),
    clickDetection: detection, cursorTracking: caps.cursorTracking, session: caps.session };
}

// ---- recording overlay (v0.7.2): small semi-transparent pill at the top
// of the screen while recording. It must never appear in the recording:
// setContentProtection(true) maps to SetWindowDisplayAffinity with
// WDA_EXCLUDEFROMCAPTURE on Windows 10 version 2004+ (build 19041+), so
// both the DXGI native helper and Chromium capture skip this window.
// On older Windows it degrades to WDA_MONITOR (black box in capture).
function showOverlay(state) {
  if (caps.overlay === 'hidden') {
    // Linux: no capture exclusion exists, so a pill would appear in
    // the recording. Stay hidden; stop from Glide's window or
    // Ctrl+Shift+S (which may not fire on Wayland compositors).
    overlayState = Object.assign({ startedAt: Date.now(), micOn: false }, sanitizeOverlayState(state));
    return { ok: true, hidden: true, contentProtection: false, protected: false,
      affinity: null, error: null, freezeFallback: false,
      note: 'overlay pill hidden on Linux (it would appear in the recording)' };
  }
  overlayState = Object.assign({ startedAt: Date.now(), micOn: false }, sanitizeOverlayState(state));
  const W = 332, H = 46;
  const disp = screen.getPrimaryDisplay();
  const x = Math.round(disp.bounds.x + (disp.bounds.width - W) / 2);
  const y = disp.bounds.y + 12;
  if (!overlayWin || overlayWin.isDestroyed()) {
    overlayWin = new BrowserWindow({
      width: W, height: H, x, y,
      frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, closable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      acceptFirstMouse: true, show: false,
      title: 'Glide Recording',
      webPreferences: {
        preload: path.join(__dirname, 'preload-overlay.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });
    guardWebContents(overlayWin.webContents, 'overlay.html', 'overlay');
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    overlayWin.loadFile(path.join(__dirname, 'overlay.html'));
    overlayWin.webContents.once('did-finish-load', () => {
      if (overlayWin && !overlayWin.isDestroyed() && overlayState) {
        overlayWin.webContents.send('glide:overlay-state', overlayState);
      }
    });
    overlayWin.on('closed', () => { overlayWin = null; });
  } else {
    overlayWin.setBounds({ x, y, width: W, height: H });
    overlayWin.webContents.send('glide:overlay-state', overlayState);
  }
  // Exclude from capture BEFORE it is shown (direct Win32 affinity +
  // verify), protect the main Glide window too while recording, then
  // re-apply after show in case showing reset the affinity.
  let prot = applyCaptureExclusion(overlayWin, true, 'overlay');
  let freezeFallback = false;
  if (!prot.protected && nativeProc) {
    // Last resort: native helper freezes the overlay rect from the clean
    // frame it already has (overlay not shown yet), so the pill cannot
    // appear in native capture. Honest note surfaces in renderer status.
    try {
      const scale = disp.scaleFactor || 1;
      const rx = Math.round((x - disp.bounds.x) * scale), ry = Math.round((y - disp.bounds.y) * scale);
      freezeFallback = writeNativeCommand(
        `exclude ${rx} ${ry} ${Math.round(W * scale)} ${Math.round(H * scale)}\n`);
    } catch (e) { console.error('[glide] overlay freeze fallback failed:', e.message); }
  }
  if (win && !win.isDestroyed()) applyCaptureExclusion(win, true, 'main');
  overlayWin.showInactive(); // never steal focus from what is being recorded
  prot = applyCaptureExclusion(overlayWin, true, 'overlay-after-show');
  if (win && !win.isDestroyed()) applyCaptureExclusion(win, true, 'main-after-show');
  return { ok: true, contentProtection: prot.protected, protected: prot.protected,
    affinity: prot.affinity, error: prot.error, freezeFallback };
}
function hideOverlay() {
  overlayState = null;
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide();
  if (win && !win.isDestroyed()) applyCaptureExclusion(win, false, 'main-restore');
  return { ok: true };
}

// ---- Area + Facecam selector: transparent fullscreen window on ONE
// display. It is closed before recording starts, so its border can never
// appear in the video. Resolves {rect (DIP in display), display} or null.
function closeAreaSelector(result) {
  const resolve = areaSelectResolve;
  areaSelectResolve = null;
  if (areaWin && !areaWin.isDestroyed()) areaWin.destroy();
  areaWin = null;
  if (win && !win.isDestroyed()) { win.restore(); win.focus(); }
  if (resolve) resolve(result || null);
}
function openAreaSelector(displayId) {
  if (areaWin && !areaWin.isDestroyed()) return Promise.resolve(null);
  const displays = screen.getAllDisplays();
  const disp = displays.find((d) => String(d.id) === String(displayId)) ||
    screen.getPrimaryDisplay();
  return new Promise((resolve) => {
    areaSelectResolve = resolve;
    areaWin = new BrowserWindow({
      x: disp.bounds.x, y: disp.bounds.y,
      width: disp.bounds.width, height: disp.bounds.height,
      frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, skipTaskbar: true,
      alwaysOnTop: true, hasShadow: false, show: false,
      title: 'Select area',
      webPreferences: {
        preload: path.join(__dirname, 'preload-area.js'),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        webSecurity: true, allowRunningInsecureContent: false,
      },
    });
    guardWebContents(areaWin.webContents, 'area-selector.html', 'area-selector');
    areaWin.setAlwaysOnTop(true, 'screen-saver');
    areaWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    areaWin.loadFile(path.join(__dirname, 'area-selector.html'));
    areaWin.once('ready-to-show', () => {
      if (areaWin && !areaWin.isDestroyed()) { areaWin.show(); areaWin.focus(); }
    });
    areaWin.on('closed', () => {
      areaWin = null;
      if (areaSelectResolve) { const r = areaSelectResolve; areaSelectResolve = null; r(null); }
    });
    // Stash chosen display for the confirm handler.
    areaWin.__glideDisplay = {
      id: String(disp.id), bounds: disp.bounds, scaleFactor: disp.scaleFactor,
      primary: disp.id === screen.getPrimaryDisplay().id,
    };
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 840, minWidth: 980, minHeight: 640,
    backgroundColor: '#0a0a0c',
    frame: false, // frameless: header is built into the app (like Cook with Ableton)
    autoHideMenuBar: true,
    title: 'Glide',
    icon: path.join(__dirname, 'logo-icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: true, // hidden/minimized editor must not burn CPU
    },
  });
  win.setMenuBarVisibility(false);
  guardWebContents(win.webContents, 'index.html', 'main');
  const sendWinState = (event) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('glide:win-state', {
        maximized: win.isMaximized(), fullscreen: win.isFullScreen(), event: event || null,
      });
    }
  };
  win.on('close', (e) => {
    if (!busyReason || closeConfirmed) return;
    e.preventDefault();
    dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Keep Glide open', 'Close anyway'], defaultId: 0, cancelId: 0,
      title: 'Close Glide?', message: busyReason, detail: 'Close Glide anyway?',
    }).then(({ response }) => {
      if (response === 1) { closeConfirmed = true; win.close(); }
    }).catch(() => {});
  });
  win.on('maximize', () => sendWinState('maximize'));
  win.on('unmaximize', () => sendWinState('unmaximize'));
  // Window-level fullscreen (v0.7.2): element requestFullscreen() on the
  // preview stage was unreliable in this frameless window on Windows, so
  // fullscreen is driven from here and the renderer only switches CSS.
  win.on('enter-full-screen', () => sendWinState('enter-full-screen'));
  win.on('leave-full-screen', () => sendWinState('leave-full-screen'));
  win.on('closed', () => {
    win = null;
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy();
    overlayWin = null; overlayState = null;
  });

  const shotArg = process.argv.find((a) => a.startsWith('--screenshot='));
  const exportArg = process.argv.find((a) => a.startsWith('--export-test='));
  const query = {};
  if (pendingOpenPath) query.openProject = '1';
  if (shotArg) { query.shot = '1'; if (process.argv.includes('--shot-zoom')) query.shotZoom = '1'; if (process.argv.includes('--shot-camera')) query.shotCamera = '1'; if (process.argv.includes('--shot-timeline')) query.shotTimeline = '1'; if (process.argv.includes('--shot-drop')) query.shotDrop = '1'; if (process.argv.includes('--shot-captions')) query.shotCaptions = '1'; if (process.argv.includes('--shot-settings')) query.shotSettings = '1'; if (process.argv.includes('--shot-help')) query.shotHelp = '1'; if (process.argv.includes('--shot-project')) query.shotProject = '1'; if (process.argv.includes('--shot-caption-audio')) query.shotCaptionAudio = '1'; if (process.argv.includes('--shot-caption-error')) query.shotCaptionError = '1'; if (process.argv.includes('--shot-record')) query.shotRecord = '1'; if (process.argv.includes('--shot-area')) query.shotArea = '1'; if (process.argv.includes('--shot-export-opts')) query.shotExportOpts = '1'; if (process.argv.includes('--shot-export-dialog')) query.shotExportDialog = '1'; if (process.argv.includes('--shot-model-download')) query.shotModelDownload = '1'; if (process.argv.includes('--shot-caption-loading')) query.shotCaptionLoading = '1'; if (process.argv.includes('--shot-report')) query.shotReport = '1'; if (process.argv.includes('--shot-audio')) query.shotAudio = '1'; }
  if (exportArg) { query.exportTest = '1'; query.exportPath = exportTestPath;
    const q = process.argv.find((a) => a.startsWith('--export-quality='));
    const f = process.argv.find((a) => a.startsWith('--export-fps='));
    if (q) query.exportQuality = q.split('=')[1];
    if (f) query.exportFps = f.split('=')[1]; }
  win.loadFile(path.join(__dirname, 'index.html'), { query });
  win.webContents.once('did-finish-load', () => {
    if (pendingOpenPath && !exportArg) { // screenshot mode too: proves argv open
      const p = pendingOpenPath; pendingOpenPath = null;
      setTimeout(() => sendOpenPath(p), 350); // let renderer register listener
    }
  });

  if (shotArg) {
    const out = shotArg.split('=')[1];
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(out, img.toPNG());
          console.log('screenshot saved', out);
        } catch (e) { console.error('screenshot failed', e); }
        app.quit();
      }, pendingOpenPath || query.openProject ? 9000 : 1800);
    });
  }
  if (exportArg) {
    setTimeout(() => { console.error('export test timeout'); app.exit(2); }, 60000);
  }
  // Linux step 2 smoke (argv-only, like --screenshot/--export-test):
  // drive the real record flow headless — open sheet, start, stop,
  // land in editor — then screenshot + print RECORD_SMOKE_RESULT.
  // Under Xvfb this proves the X11/Chromium path only, never Wayland.
  const recordSmokeArg = process.argv.find((a) => a.startsWith('--record-smoke='));
  if (recordSmokeArg) {
    const out = recordSmokeArg.split('=')[1];
    win.webContents.once('did-finish-load', () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = (code) => win.webContents.executeJavaScript(code, true);
      (async () => {
        let result = { ok: false, error: 'not run' };
        try {
          await sleep(2500);
          await js(`(() => {
            const discard = [...document.querySelectorAll('button')]
              .find((b) => b.textContent.trim() === 'Discard draft');
            if (discard && discard.offsetParent !== null) discard.click();
            return true;
          })()`);
          await sleep(500);
          await js(`(() => {
            for (const id of ['micOn','camOn','sysAudioOn','minimizeOn','countdownOn']) {
              const el = document.getElementById(id); if (el) el.checked = false;
            }
            document.getElementById('recordBtn').click();
            return true;
          })()`);
          for (let i = 0; i < 120; i++) {
            await sleep(250);
            if (await js(`!document.getElementById('recordStart').disabled`)) break;
          }
          const sheetNote = await js(`document.getElementById('recordNote').textContent`);
          await js(`document.getElementById('recordStart').click(); true`);
          await sleep(8000);
          const during = await js(`document.getElementById('status') ? document.getElementById('status').textContent : ''`);
          await js(`document.getElementById('recordBtn').click(); true`);
          let status = '';
          for (let i = 0; i < 60; i++) {
            await sleep(500);
            status = await js(`document.getElementById('status') ? document.getElementById('status').textContent : ''`);
            const dn = await js(`document.getElementById('docName').textContent`);
            if (dn === 'My recording' || /Could not start capture|Native capture failed/.test(status)) break;
          }
          const docName = await js(`document.getElementById('docName').textContent`);
          // Capture -> editor -> export: drive the real export dialog
          // at 720p/24fps and wait for the saved-file status.
          let exportStatus = '';
          if (docName === 'My recording') {
            await sleep(2000);
            await js(`document.getElementById('exportBtn').click(); true`);
            await sleep(600);
            await js(`(() => {
              const q = document.querySelector('[data-dialog-quality="720"]'); if (q) q.click();
              const f = document.querySelector('[data-dialog-fps="24"]'); if (f) f.click();
              document.getElementById('exportDialogConfirm').click();
              return true;
            })()`);
            for (let i = 0; i < 90; i++) {
              await sleep(1000);
              exportStatus = await js(`document.getElementById('status').textContent`);
              if (/Exported|saved|Export failed|failed/i.test(exportStatus)) break;
            }
          }
          result = { ok: docName === 'My recording' && /^Recording/.test(during) &&
              /Exported|saved/i.test(exportStatus),
            sheetNote, during, status, exportStatus, docName,
            session: caps.session, recording: caps.recording };
          const img = await win.webContents.capturePage();
          fs.writeFileSync(out, img.toPNG());
        } catch (e) {
          result = { ok: false, error: e.message, session: caps.session };
        }
        console.log('RECORD_SMOKE_RESULT', JSON.stringify(result).slice(0, 2000));
        app.exit(result.ok ? 0 : 3);
      })();
    });
    setTimeout(() => { console.error('record smoke timeout'); app.exit(2); }, 90000);
  }
  // Area + Facecam smoke (argv-only): select a synthetic area on the
  // primary display, record camera-off, land in editor, export, report.
  const areaSmokeArg = process.argv.find((a) => a.startsWith('--area-smoke='));
  if (areaSmokeArg) {
    const out = areaSmokeArg.split('=')[1];
    win.webContents.once('did-finish-load', () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = (code) => win.webContents.executeJavaScript(code, true);
      (async () => {
        let result = { ok: false, error: 'not run' };
        try {
          await sleep(2500);
          await js(`(() => {
            const discard = [...document.querySelectorAll('button')]
              .find((b) => b.textContent.trim() === 'Discard draft');
            if (discard && discard.offsetParent !== null) discard.click();
            for (const id of ['micOn','camOn','sysAudioOn','minimizeOn','countdownOn','areaZoomOn']) {
              const el = document.getElementById(id); if (el) el.checked = false;
            }
            if (${process.argv.includes('--area-smoke-cam')}) document.getElementById('camOn').checked = true;
            document.getElementById('recordBtn').click();
            return true;
          })()`);
          for (let i = 0; i < 120; i++) {
            await sleep(250);
            if (await js(`!document.getElementById('recordStart').disabled`)) break;
          }
          await js(`(async () => {
            window.__glide.setRecordMode('area');
            const displays = await window.glideAPI.displays();
            const d = displays.find((x) => x.primary) || displays[0];
            window.__glide.setAreaSel({ rect: { x: 100, y: 80, width: 800, height: 450 }, display: d });
            return true;
          })()`);
          await sleep(6000); // live preview stream
          const previewNote = await js(`document.getElementById('areaPreviewNote').textContent`);
          await js(`document.getElementById('recordStart').click(); true`);
          const polls = [];
          for (let i = 0; i < 10; i++) {
            await sleep(500);
            polls.push(await js(`document.getElementById('recTimer').textContent + '|' + document.getElementById('status').textContent.slice(0,60)`));
          }
          const during = await js(`document.getElementById('status').textContent`);
          var areaPolls = polls;
          await js(`document.getElementById('recordBtn').click(); true`);
          let status = '', docName = '';
          for (let i = 0; i < 60; i++) {
            await sleep(500);
            status = await js(`document.getElementById('status').textContent`);
            docName = await js(`document.getElementById('docName').textContent`);
            if (docName === 'My recording') break;
          }
          const clip = await js(`JSON.stringify(window.__glide.state.areaClip)`);
          let exportStatus = '';
          if (docName === 'My recording') {
            await sleep(1500);
            await js(`document.getElementById('exportBtn').click(); true`);
            await sleep(600);
            await js(`document.getElementById('exportDialogConfirm').click(); true`);
            for (let i = 0; i < 90; i++) {
              await sleep(1000);
              exportStatus = await js(`document.getElementById('status').textContent`);
              if (/Exported|Export failed/i.test(exportStatus)) break;
            }
          }
          result = { ok: docName === 'My recording' && /^Recording area/.test(during) &&
              /Exported/.test(exportStatus),
            previewNote, during, status, exportStatus, docName, clip, polls: areaPolls };
          const img = await win.webContents.capturePage();
          fs.writeFileSync(out, img.toPNG());
        } catch (e) { result = { ok: false, error: e.message }; }
        console.log('AREA_SMOKE_RESULT', JSON.stringify(result).slice(0, 2000));
        app.exit(result.ok ? 0 : 3);
      })();
    });
    setTimeout(() => { console.error('area smoke timeout'); app.exit(2); }, 120000);
  }
}

app.whenReady().then(() => {
  // Permissions: deny by default. Only the main window on our file origin
  // may use mic/camera/display-capture (recording); overlay gets nothing.
  const ALLOWED_PERMISSIONS = ['media', 'display-capture', 'audioCapture', 'videoCapture'];
  const permissionAllowed = (wc, permission, requestingUrl) => {
    if (!ALLOWED_PERMISSIONS.includes(permission)) return false;
    if (!win || win.isDestroyed() || wc !== win.webContents) return false;
    // Check-handler may only supply the origin ('file://'); the main
    // window itself is navigation-guarded to index.html, so its own URL
    // is an equally strong signal. Overlay/other windows already failed
    // the wc identity check above.
    const candidates = [requestingUrl, wc && wc.getURL && wc.getURL()];
    return candidates.some((url) => {
      try {
        const u = new URL(url || '');
        return u.protocol === 'file:' &&
          decodeURIComponent(u.pathname).replace(/\\/g, '/').endsWith('/src/index.html');
      } catch (_) { return false; }
    });
  };
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    cb(permissionAllowed(wc, permission, details && details.requestingUrl));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin, details) =>
    permissionAllowed(wc, permission,
      (details && details.requestingUrl) || requestingOrigin));
  try {
    session.defaultSession.setDevicePermissionHandler(() => false);
  } catch (_) { /* older Electron: no device API surface used */ }

  // getDisplayMedia: hand back exactly the source the user picked in our
  // UI, only to the main window's main frame. No fallback to the first
  // screen when the choice is missing/stale — that would capture a screen
  // the user did not pick.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const frame = request && request.frame;
      if (!win || win.isDestroyed() || !frame ||
          frame !== win.webContents.mainFrame ||
          !frameIsAppFile(frame, 'index.html')) {
        console.error('[glide] blocked display-media request from untrusted frame');
        callback({});
        return;
      }
      if (!captureChoice.sourceId) { callback({}); return; }
      if (caps.recording === 'portal') {
        // Wayland: Glide cannot enumerate sources; asking Chromium for
        // sources opens the xdg-desktop-portal picker and returns only
        // what the user picked there. Cancelling the picker yields no
        // sources, which we surface as a denied capture — never a
        // fallback screen the user did not choose.
        const picked = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        if (!picked.length) {
          console.error('[glide] portal picker returned no source (cancelled or no portal)');
          callback({});
          return;
        }
        callback({ video: picked[0] });
        return;
      }
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      // Linux/X11: re-enumerating inside the display-media request can
      // return an empty list (verified under Xvfb); the source object
      // the user picked from glide:sources still captures fine.
      const source = sources.find((src) => src.id === captureChoice.sourceId) ||
        lastCaptureSources.find((src) => src.id === captureChoice.sourceId);
      if (!source) {
        console.error('[glide] display-media source no longer exists:', plainText(captureChoice.sourceId, 80));
        callback({});
        return;
      }
      const opts = { video: source };
      if (captureChoice.systemAudio && process.platform === 'win32') opts.audio = 'loopback';
      callback(opts);
    } catch (e) {
      console.error('display media handler failed', e);
      callback({});
    }
  }, { useSystemPicker: false });

  handleMain('glide:sources', async () => {
    if (caps.recording === 'stubbed' || caps.recording === 'portal') return [];
    // Windows + Linux/X11: source grid. (Wayland uses the portal picker
    // at record time; enumerating here would pop the picker early.)
    let sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 400, height: 250 },
      fetchWindowIcons: false,
    });
    // Linux/X11 enumeration can transiently return empty right after
    // launch (verified under Xvfb); retry briefly before giving up.
    for (let i = 0; caps.isLinux && sources.length === 0 && i < 4; i++) {
      await new Promise((r) => setTimeout(r, 500));
      sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 400, height: 250 },
        fetchWindowIcons: false,
      });
    }
    lastCaptureSources = sources;
    return sources
      .filter((s) => s.name !== 'Glide' && s.name !== 'Glide Recording')
      .map((s) => ({
        id: s.id, name: s.name, displayId: s.display_id || null,
        thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : null,
      }));
  });

  handleMain('glide:displays', () =>
    screen.getAllDisplays().map((d) => ({
      id: String(d.id), bounds: d.bounds, scaleFactor: d.scaleFactor,
      primary: d.id === screen.getPrimaryDisplay().id,
    })));

  handleMain('glide:set-capture', (_e, choice) => {
    const sourceId = choice && typeof choice.sourceId === 'string' &&
      choice.sourceId.length <= 200 && !/[\u0000-\u001f\u007f]/.test(choice.sourceId)
      ? choice.sourceId : null;
    captureChoice = { sourceId, systemAudio: !!(choice && choice.systemAudio) };
    return !!sourceId;
  });

  // ---- native capture helper (DXGI Desktop Duplication, cursor-free frames)
  let nativeInfo = null;
  handleMain('glide:native-start', async () => {
    if (process.platform !== 'win32') return { ok: false, error: 'native capture is Windows-only' };
    if (nativeProc) return { ok: false, error: 'native capture already running' };
    const exe = path.join(__dirname, '..', 'native', 'glide-capture.exe');
    if (!fs.existsSync(exe)) return { ok: false, error: 'capture helper missing from build' };
    const outPath = path.join(os.tmpdir(), `glide-native-${Date.now()}.mp4`);
    approvePath(outPath, 'media');
    return await new Promise((resolve) => {
      let settled = false;
      const proc = spawn(exe, [outPath, '30', '0'], { windowsHide: true });
      nativeProc = proc;
      nativeInfo = { outPath, ready: null, done: null, error: null, stderr: '' };
      let buf = '';
      // A dead helper's pipes emit EPIPE/ECONNRESET; swallow + log them.
      proc.stdin.on('error', (e) => console.error('[glide] native stdin:', e.message));
      proc.stdout.on('error', (e) => console.error('[glide] native stdout:', e.message));
      proc.stderr.on('error', (e) => console.error('[glide] native stderr:', e.message));
      const timer = setTimeout(() => {
        if (!settled) { settled = true; try { proc.kill(); } catch (_) {} nativeProc = null;
          resolve({ ok: false, error: 'capture helper did not become ready in time' }); }
      }, 8000);
      proc.stdout.on('data', (d) => {
        buf += d.toString();
        if (buf.length > 65536) buf = buf.slice(-65536); // runaway helper guard
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            if (msg.event === 'ready') {
              nativeInfo.ready = msg;
              if (!settled) { settled = true; clearTimeout(timer);
                resolve({ ok: true, width: msg.width, height: msg.height, fps: msg.fps, startedAt: Date.now() }); }
            } else if (msg.event === 'done') nativeInfo.done = msg;
            else if (msg.event === 'error') nativeInfo.error = `${msg.stage} ${msg.hr}`;
          } catch (_) { /* non-JSON stdout ignored */ }
        }
      });
      proc.stderr.on('data', (d) => {
        if (nativeInfo) nativeInfo.stderr = (nativeInfo.stderr + d.toString()).slice(-8192);
      });
      proc.on('error', (e) => {
        if (!settled) { settled = true; clearTimeout(timer); nativeProc = null;
          resolve({ ok: false, error: 'capture helper failed to start: ' + e.message }); }
      });
      proc.on('exit', (code) => {
        if (nativeInfo) nativeInfo.exitCode = code;
        if (nativeProc === proc && settled) {
          // Helper died on its own mid-recording: keep nativeInfo so a
          // later native-stop can still report the partial file, but the
          // dead proc must not receive pause/stop writes.
          nativeProc = null;
          console.error(`[glide] native capture helper exited (${code})`);
        }
        if (!settled) { settled = true; clearTimeout(timer); nativeProc = null;
          resolve({ ok: false, error: (nativeInfo && nativeInfo.error) || `capture helper exited (${code})` }); }
      });
    });
  });
  handleMain('glide:native-stop', async () => {
    const proc = nativeProc; const info = nativeInfo;
    if (!proc && !info) return { ok: false, error: 'native capture not running' };
    nativeProc = null;
    const finish = (code, timedOut) => {
      let exists = false;
      try { exists = !!(info && fs.statSync(info.outPath).size > 0); } catch (_) {}
      if (exists && info) approvePath(info.outPath, 'media');
      return { ok: exists, path: info ? info.outPath : null,
        durationMs: info && info.done ? info.done.durationMs : null,
        frames: info && info.done ? info.done.frames : null,
        width: info && info.ready ? info.ready.width : null,
        height: info && info.ready ? info.ready.height : null,
        error: exists ? null : ((info && info.error) ||
          (timedOut ? 'capture helper did not stop in time and was killed'
            : `capture helper produced no file (exit ${code})`)) };
    };
    // Helper already exited/crashed (nativeProc cleared on exit, or the
    // exit raced us): report the file it left instead of hanging on an
    // 'exit' event that already fired.
    if (!proc || proc.exitCode !== null || proc.signalCode) {
      const out = finish(info && info.exitCode, false);
      nativeInfo = null;
      return out;
    }
    return await new Promise((resolve) => {
      let settled = false;
      const done = (code, timedOut) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const out = finish(code, timedOut);
        nativeInfo = null;
        resolve(out);
      };
      // Timeout resolves too (after killing): a wedged helper must never
      // hang the renderer's stop flow forever.
      const timer = setTimeout(() => {
        try { proc.kill(); } catch (_) {}
        setTimeout(() => done(null, true), 1500);
      }, 10000);
      proc.once('exit', (code) => done(code, false));
      proc.once('error', () => done(null, false));
      nativeProc = proc; // writeNativeCommand targets the module proc
      const wrote = writeNativeCommand('stop\n');
      nativeProc = null;
      try { if (proc.stdin && !proc.stdin.destroyed) proc.stdin.end(); } catch (_) {}
      if (!wrote) { try { proc.kill(); } catch (_) {} }
    });
  });
  handleMain('glide:native-pause', (_e, paused) => {
    if (!nativeProc) return { ok: false, error: 'native capture not running' };
    if (!writeNativeCommand(paused ? 'pause\n' : 'resume\n')) {
      return { ok: false, error: 'capture helper is not accepting commands (it may have exited)' };
    }
    return { ok: true, paused: !!paused };
  });
  handleMain('glide:track-start', () => { startTracking(); return {
    clickDetection: effectiveClickDetection(), cursorTracking: caps.cursorTracking,
    session: caps.session, startedAt: trackStartedAt }; });
  handleMain('glide:platform-info', () => ({
    platform: caps.platform, session: caps.session, recording: caps.recording,
    cursorTracking: caps.cursorTracking, clickDetection: caps.clickDetection,
    overlay: caps.overlay, systemAudio: caps.systemAudio,
    voiceCleanup: caps.voiceCleanup, autoUpdate: caps.autoUpdate, beta: !!caps.beta,
  }));
  handleMain('glide:track-stop', () => stopTracking());
  handleMain('glide:minimize', () => { if (win) win.minimize(); return true; });
  handleMain('glide:set-throttling', (_e, on) => {
    if (win && !win.isDestroyed()) win.webContents.setBackgroundThrottling(!!on);
    return true;
  });
  handleMain('glide:win-maximize-toggle', () => {
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize(); else win.maximize();
    return win.isMaximized();
  });
  handleMain('glide:win-close', () => { if (win) win.close(); return true; });
  handleMain('glide:win-is-maximized', () => !!(win && win.isMaximized()));
  handleMain('glide:win-fullscreen-set', (_e, on) => {
    if (!win || win.isDestroyed()) return { ok: false, fullscreen: false, error: 'window unavailable' };
    try {
      win.setFullScreen(!!on);
      return { ok: true, fullscreen: win.isFullScreen() };
    } catch (e) {
      return { ok: false, fullscreen: win.isFullScreen(), error: e.message };
    }
  });
  handleMain('glide:win-is-fullscreen', () => !!(win && !win.isDestroyed() && win.isFullScreen()));
  handleMain('glide:overlay-show', (_e, state) => {
    try { return showOverlay(state); }
    catch (e) { return { ok: false, error: e.message }; }
  });
  handleMain('glide:overlay-hide', () => hideOverlay());
  // Overlay Stop button: same path as the Ctrl+Shift+S global shortcut.
  onOverlay('glide:overlay-stop', () => {
    if (win && !win.isDestroyed()) win.webContents.send('glide:stop-recording');
  });
  onOverlay('glide:overlay-pause', () => {
    if (win && !win.isDestroyed()) win.webContents.send('glide:pause-recording');
  });
  handleMain('glide:overlay-update', (_e, state) => {
    overlayState = Object.assign({}, overlayState || {}, sanitizeOverlayState(state));
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.webContents.send('glide:overlay-state', overlayState);
    }
    return { ok: true };
  });
  // Area + Facecam: open selector on the chosen display; rect comes back
  // in DIP relative to that display. Validate + clamp in main.
  handleMain('glide:area-select', (_e, displayId) =>
    openAreaSelector(displayId).catch(() => null));
  onArea('glide:area-confirm', (event, rect) => {
    const disp = areaWin.__glideDisplay;
    const num = (v) => (Number.isFinite(v) ? v : NaN);
    let r = { x: num(rect && rect.x), y: num(rect && rect.y),
      width: num(rect && rect.width), height: num(rect && rect.height) };
    if ([r.x, r.y, r.width, r.height].some((v) => !Number.isFinite(v)) ||
        r.width < 64 || r.height < 64) { closeAreaSelector(null); return; }
    r.x = Math.min(Math.max(0, Math.round(r.x)), disp.bounds.width - 64);
    r.y = Math.min(Math.max(0, Math.round(r.y)), disp.bounds.height - 64);
    r.width = Math.min(Math.round(r.width), disp.bounds.width - r.x);
    r.height = Math.min(Math.round(r.height), disp.bounds.height - r.y);
    closeAreaSelector({ rect: r, display: disp });
  });
  onArea('glide:area-cancel', () => {
    closeAreaSelector(null);
  });
  // Live cursor for Area-mode zoom-ins (global DIP + mouse-down state).
  handleMain('glide:cursor-point', () => {
    const p = screen.getCursorScreenPoint();
    let down = false;
    if (getAsyncKeyState) { try { down = (getAsyncKeyState(0x01) & 0x8000) !== 0; } catch (_) {} }
    return { x: p.x, y: p.y, down };
  });
  handleMain('glide:set-busy', (_e, reason) => {
    busyReason = reason ? plainText(reason, 300) : null;
    return true;
  });
  handleMain('glide:restore', () => { if (win) { win.restore(); win.focus(); } return true; });

  handleMain('glide:save-dialog', async (_e, payload) => {
    const buf = asBuffer(payload && payload.buffer);
    if (!buf) return { saved: false, error: 'invalid export data' };
    const safeName = path.basename(plainText(payload && payload.defaultName, 120) || 'glide-export.mp4');
    const res = await dialog.showSaveDialog(win, { defaultPath: safeName });
    if (res.canceled || !res.filePath) return { saved: false };
    approvePath(res.filePath, 'export');
    fs.writeFileSync(res.filePath, buf);
    return { saved: true, path: res.filePath };
  });
  // Exports folder: Videos/Glide Exports (exportsDir at module scope).
  handleMain('glide:exports-dir', () => {
    try { return { ok: true, path: exportsDir() }; }
    catch (e) { return { ok: false, path: null, error: e.message }; }
  });
  handleMain('glide:open-exports-folder', async () => {
    try {
      const dir = exportsDir();
      const error = await shell.openPath(dir);
      return { ok: !error, path: dir, error: error || null };
    } catch (e) { return { ok: false, path: null, error: e.message }; }
  });
  handleMain('glide:save-export', (_e, payload) => {
    try {
      const buf = asBuffer(payload && payload.buffer);
      if (!buf) return { saved: false, error: 'invalid export data' };
      const dir = exportsDir();
      let safe = path.basename(String((payload && payload.defaultName) || 'glide-export.mp4'))
        .replace(/[^a-zA-Z0-9._-]+/g, '-');
      let ext = path.extname(safe).toLowerCase();
      if (!['.mp4', '.webm', '.gif', '.mov'].includes(ext)) { safe += '.mp4'; ext = '.mp4'; }
      const stem = safe.slice(0, -ext.length) || 'glide-export';
      let filePath = path.join(dir, safe);
      for (let n = 2; fs.existsSync(filePath); n++) filePath = path.join(dir, `${stem}-${n}${ext}`);
      if (!projectMedia.isPathWithinDir(dir, filePath)) {
        return { saved: false, error: 'export path escapes the exports folder' };
      }
      fs.writeFileSync(filePath, buf);
      approvePath(filePath, 'export');
      return { saved: true, path: filePath, folder: dir, bytes: buf.length };
    } catch (e) { return { saved: false, error: e.message }; }
  });
  // Export-test only: exact argv/env target, nothing the renderer invents.
  handleMain('glide:save-to', (_e, payload) => {
    const filePath = payload && payload.filePath;
    const buf = asBuffer(payload && payload.buffer);
    if (!buf) return { saved: false, error: 'invalid export data' };
    if (!exportTestPath || pathKeyOf(filePath) !== pathKeyOf(exportTestPath) ||
        !isApprovedPath(filePath)) {
      console.error('[glide] blocked save-to outside the export-test target');
      return { saved: false, error: 'save-to is only available for the export-test target' };
    }
    fs.writeFileSync(exportTestPath, buf);
    return { saved: true, path: exportTestPath, bytes: buf.length };
  });

  // ---- projects (v0.8): .glide JSON + media copied beside it ----
  function safeStem(name) {
    return String(name || 'untitled').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').replace(/^-+|-+$/g, '') || 'untitled';
  }
  function isRegularFile(p) {
    try { return fs.statSync(p).isFile(); } catch (_) { return false; }
  }
  // A media file that is a symlink escaping its base folder is not honoured:
  // lexical confinement alone would let a crafted project folder point
  // Glide at arbitrary local files.
  function realpathWithin(baseDir, p) {
    try {
      return projectMedia.isPathWithinDir(fs.realpathSync(baseDir), fs.realpathSync(p));
    } catch (_) { return false; }
  }
  // mediaFiles: [{role, ext, buffer?|sourcePath?}] -> written into
  // <project-stem>-media/ next to the .glide file; returns rel paths.
  // v0.16.1: role/ext allowlists, sourcePath must be a file main handed
  // out (see isApprovedMediaSource), dest confined to the media folder.
  function writeMediaFiles(projectPath, mediaFiles) {
    if (mediaFiles !== undefined && !Array.isArray(mediaFiles)) {
      throw new Error('invalid media list');
    }
    if ((mediaFiles || []).length > 64) throw new Error('too many media files');
    const stem = path.basename(projectPath).replace(/\.glide$/i, '');
    const mediaDirName = `${safeStem(stem)}-media`;
    const mediaDir = path.join(path.dirname(projectPath), mediaDirName);
    const rel = {};
    const missing = [];
    for (const mf of mediaFiles || []) {
      if (!mf || !projectMedia.isValidMediaRole(mf.role)) {
        if (mf && mf.role) missing.push(plainText(mf.role, 64));
        continue;
      }
      const ext = String(mf.ext || 'webm').toLowerCase();
      if (!projectMedia.isValidMediaExt(ext)) { missing.push(mf.role); continue; }
      fs.mkdirSync(mediaDir, { recursive: true });
      if (!realpathWithin(path.dirname(projectPath), mediaDir)) {
        throw new Error('project media folder escapes the project folder');
      }
      const fileName = `${safeStem(mf.role)}.${ext}`;
      const dest = path.join(mediaDir, fileName);
      if (!projectMedia.isPathWithinDir(mediaDir, dest)) { missing.push(mf.role); continue; }
      const buf = mf.buffer ? asBuffer(mf.buffer) : null;
      if (buf) fs.writeFileSync(dest, buf);
      else if (mf.sourcePath && isRegularFile(mf.sourcePath) &&
               (path.resolve(mf.sourcePath) === path.resolve(dest) ||
                (isApprovedMediaSource(mf.sourcePath) &&
                 (realpathWithin(path.dirname(dest), mf.sourcePath) ||
                  isApprovedMediaSource(fs.realpathSync(mf.sourcePath)))))) {
        if (path.resolve(mf.sourcePath) !== path.resolve(dest)) fs.copyFileSync(mf.sourcePath, dest);
      } else {
        if (mf.sourcePath) {
          console.error('[glide] blocked media copy from unapproved source:', plainText(mf.sourcePath, 200));
        }
        missing.push(mf.role);
        continue;
      }
      approvePath(dest, 'media');
      rel[mf.role] = `${mediaDirName}/${fileName}`;
    }
    rel.missing = missing;
    return rel;
  }
  // Heal drafts/projects written before v0.13.1: music/voiceover files were
  // copied into the media folder but their refs were never stored, so the
  // restored track was silent. If the edit has the track and the file is in
  // the media folder, relink it. Folder listing names only, media exts only.
  function healMediaPaths(mediaDir, proj, mediaPaths) {
    let names = [];
    try {
      names = fs.readdirSync(mediaDir).filter((n) =>
        !/[\\/]/.test(n) && projectMedia.isValidMediaExt(path.extname(n).slice(1).toLowerCase()));
    } catch (_) { return mediaPaths; }
    for (const role of ['music', 'voiceover']) {
      if (mediaPaths[role]) continue;
      if (!proj.edit || !(proj.edit[role] || (role === 'voiceover' && proj.edit.voiceovers))) continue;
      const found = projectMedia.healFileName(names, role);
      if (found) mediaPaths[role] = path.join(mediaDir, found);
    }
    // v0.14: per-segment voiceover files voiceover-<id>.<ext>
    mediaPaths.voiceovers = mediaPaths.voiceovers || {};
    const vos = (proj.edit && Array.isArray(proj.edit.voiceovers)) ? proj.edit.voiceovers : [];
    for (const v of vos) {
      if (!v || typeof v.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v.id) ||
          mediaPaths.voiceovers[v.id]) continue;
      const found = names.find((n) => n.toLowerCase().startsWith(`voiceover-${v.id.toLowerCase()}.`));
      if (found) mediaPaths.voiceovers[v.id] = path.join(mediaDir, found);
    }
    if (!mediaPaths.voiceover && vos.length === 1 && mediaPaths.voiceovers[vos[0].id]) {
      mediaPaths.voiceover = mediaPaths.voiceovers[vos[0].id];
    }
    return mediaPaths;
  }
  // Resolve + sanitize a parsed project's media refs against its base dir
  // (project folder, or userData for autosave). Unsafe refs (traversal,
  // UNC/remote, absolute outside, symlink escape) become null and are
  // reported, never handed to the renderer as readable paths.
  function resolveProjectMedia(baseDir, proj, healDir) {
    proj.media = proj.media && typeof proj.media === 'object' ? proj.media : {};
    proj.edit = projectMedia.sanitizeProjectEdit(
      proj.edit && typeof proj.edit === 'object' ? proj.edit : {});
    const invalidRefs = [];
    const resolveOne = (field, ref) => {
      if (!ref) return null;
      const resolved = projectMedia.resolveProjectMediaPath(baseDir, ref);
      if (!resolved) { invalidRefs.push(field); return null; }
      proj.media[field] = resolved.rel;
      if (!isRegularFile(resolved.path) || !realpathWithin(baseDir, resolved.path)) {
        if (isRegularFile(resolved.path)) invalidRefs.push(field);
        return null;
      }
      return resolved.path;
    };
    const mediaPaths = {
      clip: resolveOne('file', proj.media.file),
      cam: resolveOne('camFile', proj.media.camFile),
      audio: resolveOne('audioFile', proj.media.audioFile),
      music: resolveOne('musicFile', proj.media.musicFile),
      voiceover: resolveOne('voiceoverFile', proj.media.voiceoverFile),
      voiceovers: {},
    };
    const voFiles = [];
    for (const vf of (Array.isArray(proj.media.voiceoverFiles) ? proj.media.voiceoverFiles : [])) {
      if (!vf || typeof vf.id !== 'string' || !vf.file) continue;
      const resolved = projectMedia.resolveProjectMediaPath(baseDir, vf.file);
      if (!resolved) { invalidRefs.push('voiceoverFiles'); continue; }
      voFiles.push({ id: vf.id, file: resolved.rel });
      mediaPaths.voiceovers[vf.id] =
        (isRegularFile(resolved.path) && realpathWithin(baseDir, resolved.path))
          ? resolved.path : null;
    }
    proj.media.voiceoverFiles = voFiles;
    if (healDir) healMediaPaths(healDir, proj, mediaPaths);
    // Healed paths are inside healDir by construction; still verify the
    // symlink-escape rule before approving them as copy sources.
    const prune = (v) => {
      if (typeof v === 'string') return realpathWithin(baseDir, v) ? v : null;
      if (v && typeof v === 'object') {
        for (const k of Object.keys(v)) v[k] = prune(v[k]);
      }
      return v;
    };
    prune(mediaPaths);
    return { mediaPaths, invalidRefs };
  }
  function checkedProject(project) {
    const verdict = projectMedia.validateProjectObject(project);
    if (!verdict.ok) throw new Error(verdict.error);
    const proj = JSON.parse(JSON.stringify(project));
    proj.edit = projectMedia.sanitizeProjectEdit(
      proj.edit && typeof proj.edit === 'object' ? proj.edit : {});
    if (typeof proj.name === 'string') proj.name = plainText(proj.name, 200) || 'Untitled';
    return proj;
  }
  function projectJsonOrThrow(proj) {
    const json = JSON.stringify(proj, null, 2);
    if (Buffer.byteLength(json, 'utf8') > projectMedia.MAX_PROJECT_BYTES) {
      throw new Error('project is too large to save (over 32 MB of project data)');
    }
    return json;
  }
  handleMain('glide:project-save', async (_e, payload) => {
    try {
      const { name, project, mediaFiles, existingPath, saveAs } = payload || {};
      const checked = checkedProject(project);
      // Silent overwrite only for a project main already knows; anything
      // else goes through the save dialog so the user picks the target.
      let filePath = (!saveAs && existingPath && isApprovedProjectPath(existingPath))
        ? existingPath : null;
      if (!saveAs && existingPath && !filePath) {
        console.error('[glide] project-save existingPath not approved, asking via dialog:',
          plainText(existingPath, 200));
      }
      if (!filePath) {
        if (win && !win.isDestroyed()) { win.show(); win.focus(); }
        const res = await dialog.showSaveDialog(win, {
          title: 'Save Glide project',
          defaultPath: path.join(projectsDir(), `${safeStem(plainText(name, 120))}.glide`),
          filters: [{ name: 'Glide project', extensions: ['glide'] }],
        });
        if (res.canceled || !res.filePath) return { saved: false, cancelled: true };
        filePath = res.filePath;
        if (!/\.glide$/i.test(filePath)) filePath += '.glide';
        approvePath(filePath, 'project');
      }
      const rel = writeMediaFiles(filePath, mediaFiles);
      const proj = projectMedia.applyWrittenMedia(checked, rel);
      fs.writeFileSync(filePath, projectJsonOrThrow(proj));
      approveProjectAndMedia(filePath, null);
      const recent = addRecent({ path: filePath,
        name: plainText(proj.name || name, 120) || 'Untitled', savedAt: Date.now() });
      return { saved: true, path: filePath, media: proj.media, recent, missingMedia: rel.missing || [] };
    } catch (e) { return { saved: false, error: e.message }; }
  });
  // Size-capped, schema-validated, media-confined project read. Throws
  // with a user-visible message; callers return it as {ok:false,error} so
  // a malformed file fails atomically before the renderer applies anything.
  function readProjectFile(filePath) {
    if (!isGlideFilePath(filePath)) {
      throw new Error('That is not a Glide project (.glide) file.');
    }
    let stat;
    try { stat = fs.statSync(filePath); } catch (_) {
      throw new Error(`Could not open project: file not found (${plainText(path.basename(filePath), 120)}).`);
    }
    if (!stat.isFile()) throw new Error('Could not open project: that path is not a file.');
    if (stat.size > projectMedia.MAX_PROJECT_BYTES) {
      throw new Error('Could not open project: file is over the 32 MB project size limit.');
    }
    let proj;
    try {
      proj = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (e) {
      throw new Error(`Could not open project: not valid JSON (${plainText(e.message, 160)}).`);
    }
    const verdict = projectMedia.validateProjectObject(proj);
    if (!verdict.ok) throw new Error(verdict.error);
    const dir = path.dirname(path.resolve(filePath));
    const stem = path.basename(filePath).replace(/\.glide$/i, '');
    const { mediaPaths, invalidRefs } = resolveProjectMedia(
      dir, proj, path.join(dir, `${safeStem(stem)}-media`));
    approveProjectAndMedia(filePath, mediaPaths);
    return { ok: true, path: filePath, project: proj, mediaPaths, invalidMediaRefs: invalidRefs,
      missingMedia: projectMedia.missingTrackRoles(proj, mediaPaths) };
  }
  handleMain('glide:project-open', async () => {
    try {
      if (win && !win.isDestroyed()) { win.show(); win.focus(); }
      const res = await dialog.showOpenDialog(win, {
        title: 'Open Glide project',
        defaultPath: projectsDir(),
        filters: [{ name: 'Glide project', extensions: ['glide'] }],
        properties: ['openFile'],
      });
      if (res.canceled || !res.filePaths.length) return { ok: false, cancelled: true };
      approvePath(res.filePaths[0], 'project');
      const out = readProjectFile(res.filePaths[0]);
      out.recent = addRecent({ path: out.path,
        name: plainText((out.project && out.project.name) || path.basename(out.path), 120),
        savedAt: Date.now() });
      return out;
    } catch (e) { return { ok: false, error: e.message }; }
  });
  handleMain('glide:project-open-path', (_e, filePath) => {
    try {
      if (!isApprovedProjectPath(filePath)) {
        return { ok: false, error: 'That project path is not a recent project or in the Glide Projects folder — use Open project to pick it.' };
      }
      const out = readProjectFile(filePath);
      out.recent = addRecent({ path: out.path,
        name: plainText((out.project && out.project.name) || path.basename(out.path), 120),
        savedAt: Date.now() });
      return out;
    } catch (e) { return { ok: false, error: e.message }; }
  });
  handleMain('glide:project-recent', () => readRecent()
    .filter((x) => x && isGlideFilePath(x.path) && isRegularFile(x.path))
    .slice(0, 10)
    .map((x) => {
      approvePath(x.path, 'project');
      return { path: x.path, name: plainText(x.name, 120) || path.basename(x.path),
        savedAt: Number.isFinite(x.savedAt) ? x.savedAt : null };
    }));
  // Autosave draft confined to userData; media copied once per signature.
  function autosavePath() { return path.join(app.getPath('userData'), 'glide-autosave.json'); }
  handleMain('glide:autosave-write', (_e, payload) => {
    try {
      const { project, mediaFiles } = payload || {};
      const checked = checkedProject(project);
      const userData = app.getPath('userData');
      const fakeProject = path.join(userData, 'autosave.glide');
      const rel = writeMediaFiles(fakeProject, mediaFiles);
      const proj = projectMedia.applyWrittenMedia(checked, rel);
      // Keep previously autosaved media refs when no new media was sent —
      // only refs that still resolve inside userData.
      try {
        const prevStat = fs.statSync(autosavePath());
        if (prevStat.size <= projectMedia.MAX_PROJECT_BYTES) {
          const prev = JSON.parse(fs.readFileSync(autosavePath(), 'utf8'));
          if (prev.project && prev.project.media) {
            const hasVoice = proj.edit && ((Array.isArray(proj.edit.voiceovers) && proj.edit.voiceovers.length) || proj.edit.voiceover);
            for (const k of ['file', 'camFile', 'audioFile', 'musicFile', 'voiceoverFile']) {
              if (k === 'musicFile' && !(proj.edit && proj.edit.music)) continue;
              if (k === 'voiceoverFile' && !hasVoice) continue;
              const prevRef = prev.project.media[k];
              if (!proj.media[k] && prevRef &&
                  projectMedia.resolveProjectMediaPath(userData, prevRef)) {
                proj.media[k] = prevRef;
              }
            }
            if (hasVoice && !(proj.media.voiceoverFiles && proj.media.voiceoverFiles.length) &&
                Array.isArray(prev.project.media.voiceoverFiles)) {
              proj.media.voiceoverFiles = prev.project.media.voiceoverFiles.filter((vf) =>
                vf && typeof vf.id === 'string' && vf.file &&
                projectMedia.resolveProjectMediaPath(userData, vf.file));
            }
          }
        }
      } catch (_) {}
      const json = JSON.stringify({ savedAt: Date.now(), project: proj }, null, 2);
      if (Buffer.byteLength(json, 'utf8') > projectMedia.MAX_PROJECT_BYTES) {
        return { ok: false, error: 'autosave draft is too large (over 32 MB of project data)' };
      }
      fs.writeFileSync(autosavePath(), json);
      return { ok: true, savedAt: Date.now(), missingMedia: rel.missing || [] };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  handleMain('glide:autosave-read', () => {
    let stat;
    try { stat = fs.statSync(autosavePath()); } catch (_) { return { ok: false }; }
    try {
      if (!stat.isFile() || stat.size > projectMedia.MAX_PROJECT_BYTES) {
        return { ok: false, error: 'Autosaved draft is too large to restore.' };
      }
      const data = JSON.parse(fs.readFileSync(autosavePath(), 'utf8'));
      const verdict = projectMedia.validateProjectObject(data && data.project);
      if (!verdict.ok) return { ok: false, error: `Autosaved draft is malformed: ${verdict.error}` };
      const dir = app.getPath('userData');
      const { mediaPaths, invalidRefs } = resolveProjectMedia(
        dir, data.project, path.join(dir, 'autosave-media'));
      approveProjectAndMedia(null, mediaPaths);
      return { ok: true, savedAt: data.savedAt, project: data.project, mediaPaths,
        invalidMediaRefs: invalidRefs,
        missingMedia: projectMedia.missingTrackRoles(data.project, mediaPaths) };
    } catch (e) {
      return { ok: false, error: `Autosaved draft could not be read: ${plainText(e.message, 160)}` };
    }
  });
  handleMain('glide:autosave-clear', () => {
    try { fs.unlinkSync(autosavePath()); } catch (_) {}
    return { ok: true };
  });
  // ---- in-app bug reports ----
  // The ONLY outbound report path, and only on the user's explicit Send
  // in the form (no telemetry, nothing at startup). Context is fetched
  // when the form opens so the user sees exactly what would be sent and
  // can edit/clear each system field; submit re-validates everything
  // here (renderer is untrusted) and posts from main over HTTPS to
  // Firestore REST (glide_reports, create-only rules). Config lives in
  // src/report-config.js; while it is empty/placeholder, context says
  // configured:false and submit refuses without making any request —
  // the form then offers copy-report-text instead of a fake success.
  function reportSystemInfo() {
    let windowsVersion;
    if (process.platform === 'win32') {
      const release = os.release(); // e.g. 10.0.22631
      const build = parseInt(String(release).split('.')[2], 10);
      const name = Number.isFinite(build) && build >= 22000 ? 'Windows 11' : 'Windows 10';
      windowsVersion = Number.isFinite(build)
        ? `${name} (build ${build}, ${os.arch()})`
        : `${name} (${release}, ${os.arch()})`;
    } else {
      windowsVersion = `${os.type()} ${os.release()} (${os.arch()})`;
    }
    const ramGb = Math.round(os.totalmem() / (1024 * 1024 * 1024));
    return {
      appVersion: app.getVersion(),
      windowsVersion,
      ram: ramGb > 0 ? `${ramGb} GB` : '',
      // gpu is filled by the renderer (WebGL renderer string) — main has
      // no reliable GPU name; the field stays editable/removable either way.
    };
  }
  handleMain('glide:report-context', () => {
    const checked = bugReport.checkConfig(reportConfig);
    return {
      configured: checked.configured,
      missing: checked.missing,
      invalid: checked.invalid,
      system: reportSystemInfo(),
    };
  });
  let reportInFlight = false;
  let lastReportSubmitAt = 0;
  handleMain('glide:report-submit', async (_e, payload) => {
    if (reportInFlight) {
      return { ok: false, code: 'busy',
        error: 'A report is already being sent — wait for it to finish. Nothing extra was sent.' };
    }
    const nowMs = Date.now();
    if (nowMs - lastReportSubmitAt < 10000) {
      return { ok: false, code: 'rate-limited',
        error: 'Please wait a few seconds before sending another report. Nothing was sent.' };
    }
    reportInFlight = true;
    try {
      const result = await bugReport.submitReport({
        config: reportConfig,
        report: payload,
        fetchImpl: (url, opts) => net.fetch(url, opts),
      });
      if (result.ok) lastReportSubmitAt = Date.now();
      return result;
    } finally {
      reportInFlight = false;
    }
  });

  handleMain('glide:confirm', async (_e, payload) => {
    const { title, message, confirmLabel } = payload || {};
    const res = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Cancel', plainText(confirmLabel, 40) || 'Continue'],
      defaultId: 0, cancelId: 0,
      title: plainText(title, 80) || 'Glide',
      message: plainText(message, 1000) || 'Are you sure?',
    });
    return res.response === 1;
  });


  // ---- TinyASR English pack cache/download ----
  const modelsBase = () => process.env.GLIDE_MODELS_DIR || path.join(app.getPath('userData'), 'models');
  const modelDownloader = createDownloader({

    fetchImpl: (url, opts) => net.fetch(url, opts),
  });
  const downloadFile = modelDownloader.downloadFile;
  // Renderer sends only 'en'; pack files, URLs and caps are allowlisted
  // in tinyasr-store.js / model-store.js.
  const tinyAsrDownloads = new Map(); // lang -> {controller, promise}
  handleMain('glide:voice-cleanup', (_e, arg) =>
    voiceCleanup.cleanWav(modelsBase(), arg && arg.wav, arg && arg.strength));
  handleMain('glide:tinyasr-status', (_e, arg) => {
    try {
      const base = modelsBase();
      if (arg && arg.lang) {
        if (!tinyAsrStore.validLang(arg.lang)) return { ok: false, error: 'unknown TinyASR language' };
        return tinyAsrStore.inspectPack(base, arg.lang);
      }
      return tinyAsrStore.inspectAll(base);
    } catch (e) { return { ok: false, error: e.message }; }
  });
  handleMain('glide:tinyasr-delete', (_e, arg) => {
    try {
      const lang = arg && arg.lang;
      if (!tinyAsrStore.validLang(lang)) return { ok: false, error: 'unknown TinyASR language' };
      const active = tinyAsrDownloads.get(lang);
      if (active) active.controller.abort();
      return tinyAsrStore.deletePack(modelsBase(), lang);
    } catch (e) { return { ok: false, error: e.message }; }
  });
  // Captions pack bytes via IPC: worker fetch(file://...) +
  // DecompressionStream proved fragile on Windows (generic engine
  // TypeError). Main gunzips the allowlisted cached pack + reads the
  // bundled wasm; renderer transfers buffers to the worker. No
  // renderer-supplied paths.
  handleMain('glide:tinyasr-pack-bytes', (_e, arg) => {
    try {
      const lang = arg && arg.lang;
      if (!tinyAsrStore.validLang(lang)) return { ok: false, error: 'unknown TinyASR language' };
      const status = tinyAsrStore.inspectPack(modelsBase(), lang);
      if (!status.complete) return { ok: false, error: 'TinyASR pack is not fully downloaded — Generate to download it.' };
      const pack = zlib.gunzipSync(fs.readFileSync(status.packPath));
      const vad = zlib.gunzipSync(fs.readFileSync(status.vadPath));
      const wasm = fs.readFileSync(path.join(__dirname, 'vendor', 'tinyasr.wasm'));
      return { ok: true, pack: new Uint8Array(pack), vad: new Uint8Array(vad), wasm: new Uint8Array(wasm) };
    } catch (e) {
      return { ok: false, error: 'Could not read TinyASR pack: ' + e.message +
        ' — delete the pack in the Captions panel and Generate to download it again.' };
    }
  });
  handleMain('glide:tinyasr-cancel', (_e, arg) => {
    let cancelled = 0;
    for (const [lang, active] of tinyAsrDownloads) {
      if (!arg || !arg.lang || arg.lang === lang) { active.controller.abort(); cancelled++; }
    }
    return { ok: true, cancelled };
  });
  handleMain('glide:tinyasr-ensure', async (_e, arg) => {
    const lang = arg && typeof arg === 'object' ? arg.lang : arg;
    if (!tinyAsrStore.validLang(lang)) return { ok: false, error: 'unknown TinyASR language' };
    if (tinyAsrDownloads.has(lang)) return tinyAsrDownloads.get(lang).promise;
    const controller = new AbortController();
    const promise = (async () => {
      try {
        return await tinyAsrStore.ensurePack(modelsBase(), lang, {
          signal: controller.signal,
          download: downloadFile,
          onProgress: (p) => {
            if (win && !win.isDestroyed()) win.webContents.send('glide:model-progress', p);
          },
        });
      } catch (e) {
        return { ok: false, error: e.message, cancelled: !!(e && e.code === 'user-cancelled'),
          lang, status: tinyAsrStore.inspectPack(modelsBase(), lang) };
      } finally {
        tinyAsrDownloads.delete(lang);
      }
    })();
    tinyAsrDownloads.set(lang, { controller, promise });
    return promise;
  });

  // Auto-update IPC: no renderer-supplied URL/path/version is accepted;
  // main owns the release it fetched and validated.
  handleMain('glide:update-state', () => publicUpdateState());
  handleMain('glide:update-check', () => checkForUpdates(true));
  handleMain('glide:update-install', () => installUpdate());

  onMain('glide:export-test-done', (_e, info) => {
    if (!exportTestPath) return; // not an export-test launch: ignore
    let line = '';
    try { line = JSON.stringify(info) || ''; } catch (_) { line = ''; }
    console.log('EXPORT_TEST_RESULT', line.slice(0, 4000));
    app.quit();
  });

  // Ctrl+Shift+S stops a recording even when Glide is minimized.
  globalShortcut.register('CommandOrControl+Shift+S', () => {
    if (win && !win.isDestroyed()) win.webContents.send('glide:stop-recording');
  });
  globalShortcut.register('CommandOrControl+Shift+P', () => {
    if (win && !win.isDestroyed()) win.webContents.send('glide:pause-recording');
  });
  // Ctrl+Shift+R starts recording from the open Record sheet (Area mode
  // needs an area selected first; renderer decides). No existing Glide
  // shortcut uses R, so this does not clash.
  globalShortcut.register('CommandOrControl+Shift+R', () => {
    if (win && !win.isDestroyed()) win.webContents.send('glide:start-recording');
  });

  createWindow();
  // Auto-update launch check: packaged builds only, delayed so startup
  // and first paint never wait on the network, silent on failure (the
  // exact stage is recorded in Settings). Screenshot/export-test runs
  // are packaged too — never phone home from those.
  if (app.isPackaged &&
      !process.argv.some((a) => a.startsWith('--screenshot=') || a.startsWith('--export-test=') || a.startsWith('--record-smoke='))) {
    setTimeout(() => { checkForUpdates(false).catch(() => {}); }, UPDATE_LAUNCH_DELAY_MS);
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
