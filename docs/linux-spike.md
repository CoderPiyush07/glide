# Glide on Linux — spike audit and porting plan

Status: **step 1 spike** (branch `linux-spike`). The editor builds,
runs and packages as an x64 AppImage on Linux. Screen recording is
stubbed with a clear in-app message until step 2. No Linux release
has been published; Windows v0.21.1 is unchanged.

Verified on the spike: the app launches headless (Xvfb), the editor
UI renders (demo project, timeline, panels), the unit suite passes,
and the AppImage payload passes a leak guard. Real-desktop behaviour
(portal prompts, cursor, audio devices, GPU) is **not** proven by
headless testing — that needs a Linux desktop or a community tester.

## What already worked

Most of Glide is platform-neutral Electron/renderer code: editor,
timeline, auto-zoom, annotations, presets, music/voiceover mixing,
TinyASR captions (WASM + downloaded pack), project save/load,
autosave, bug-report form, export (WebCodecs/MediaRecorder). Paths
already go through `app.getPath('userData' | 'videos')` and
`os.tmpdir()`, so Linux gets `~/.config/glide` and `~/Videos/Glide
Exports` for free. Several Windows paths were already guarded
(koffi load, native helper start, loopback audio, Voice Cleanup).

Step 1 added `src/platform.js` as the single capability table
(main + renderer branch on it), honest stubs, Linux packaging
(`installer/package-linux.sh`, electron-builder AppImage, file
whitelist mirroring `package-win.sh` exclusions) and CI.

## Windows-only pieces, ranked by difficulty

### 1. Screen capture — hardest, this is step 2
- Windows: native DXGI Desktop Duplication helper
  (`native/glide-capture.cpp` → `glide-capture.exe`) producing
  cursor-free frames, so Glide's smoothed cursor is the only cursor.
  Chromium `getDisplayMedia` fallback is single-cursor mode.
- Linux: no DXGI. Wayland capture must go through
  xdg-desktop-portal (`org.freedesktop.portal.ScreenCast`) +
  PipeWire; X11 can use Chromium's desktop capture. Electron's
  `desktopCapturer`/`getDisplayMedia` on Linux depends on the
  PipeWire capturer being enabled and a portal being present, and
  the source picker becomes the system portal dialog, not Glide's
  source grid. Cursor-free frames are not guaranteed: portal
  streams may bake the cursor in, which breaks the single-cursor
  guarantee unless the stream's cursor mode can be hidden and
  Glide redraws its own — needs real-desktop experiments.
- Spike state: `glide:sources` returns `[]`, record sheet shows the
  stub message, `startRecording` refuses on Linux.

### 2. Cursor position + click detection — hard, step 2
- Windows: `screen.getCursorScreenPoint()` polling at ~125 Hz plus
  koffi `GetAsyncKeyState` for the left button (`src/main.js`).
- Linux: cursor position polling works on X11; on Wayland apps
  cannot read the global cursor position at all. Clicks have no
  unprivileged global API on Wayland (by design). Options: read
  cursor metadata from the PipeWire stream if the compositor
  provides it, fall back to cursor-pause zoom inference (already
  exists for no-click-detection), or evdev (`/dev/input`, needs
  permissions — bad default). Expect degraded auto-zoom on Wayland
  v1; be honest in UI copy.
- Spike state: tracking still polls position; `clickDetection`
  reports `unavailable`, which the renderer already handles.

### 3. Overlay capture exclusion — medium, step 2
- Windows: `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` via
  koffi, verified by read-back, plus a native freeze-region
  fallback. The recording pill and main window never appear in
  recordings.
- Linux: no equivalent API. `setContentProtection` does not exclude
  windows from portal/PipeWire capture. Options: hide the pill and
  rely on the global shortcut + tray, make the pill click-through
  and accept it in frame (bad), or exclude via compositor-specific
  hacks (not portable). Likely v1: no pill on Linux, shortcut +
  main-window controls only.
- Spike state: `applyCaptureExclusion` now honestly returns
  `protected: false` off Windows instead of claiming success.

### 4. System-audio loopback — medium, step 2/3
- Windows: Chromium `audio: 'loopback'` in the display-media
  handler (WASAPI loopback), plus a second `getDisplayMedia` for
  native-mode system audio.
- Linux: no Chromium loopback. PipeWire/PulseAudio monitor sources
  can be captured as an input device, but device naming/selection
  UX and portal audio are separate work. Mic capture via
  `getUserMedia` should work where a sound server exists.
- Spike state: loopback already gated to `win32`; system-audio
  toggle does nothing on Linux until capture exists.

### 5. Voice Cleanup binary — easy-medium, step 2/3
- Windows: downloads pinned `deep-filter-0.5.6-x86_64-pc-windows-msvc.exe`
  (~27 MB), SHA-256 verified, cached in `userData/models`.
- Linux: upstream DeepFilterNet publishes Linux builds; wiring one
  up means a second pinned URL + hash + size, executable bit, and
  glibc/musl compatibility checks. The WAV plumbing is portable.
- Spike state: clean "Windows-only for now" error, no download.

### 6. Auto-update — easy, deliberate stub
- Windows: GitHub release check, `Glide-Setup-<version>.exe` asset
  validation, NSIS `/UPDATE` self-install; portable builds open the
  release page.
- Linux: an AppImage cannot self-replace via the Windows installer
  path, and the release has no Linux asset yet. Options later:
  AppImageUpdate/zsync, or check-only with a download link.
- Spike state: update check refuses with a plain message instead of
  pointing Linux users at a `.exe`; launch check inherits the guard.

### 7. Installer, file association, shortcuts — easy
- Windows: NSIS per-user installer, `.glide` association via
  registry, Start Menu/desktop shortcuts, uninstaller.
- Linux: AppImage + generated `.desktop` entry (electron-builder
  does this from `build.linux` + `fileAssociations`); double-click
  `.glide` needs the desktop entry installed (AppImageLauncher or
  manual), MIME type registration is a packaging detail. Global
  shortcuts (`Ctrl+Shift+S/P`) work on X11; on Wayland
  `globalShortcut` silently fails in most compositors — the
  overlay/shortcut story must be rethought with item 3.
- Spike state: AppImage builds with icon + desktop entry; argv
  `.glide` open already works cross-platform.

### 8. Copy and small stuff — trivial, do at beta time
- Record-sheet subtext, cursor-panel note and help modal describe
  native/Windows capture; report form label says "Windows version"
  (value already reports the real OS off Windows). Settings update
  note mentions SmartScreen on the portable path. None of these
  block the spike; fix when Linux recording ships so copy matches
  reality. Website/README claims untouched by this spike.

## Packaging notes

- `npm run package:linux` → `release/Glide-<version>-linux-x64.AppImage`.
- `build.files` is a whitelist (`src/**`) plus explicit exclusions
  mirroring `package-win.sh`: `privacy-shield-test`,
  `voice-cleanup-test`, `readme-redo-preview`, `native/`, koffi,
  website/clips/preview junk. The script unpacks the AppImage and
  fails if any of those, any `.exe`, or koffi leaked in.
- `asar: false` mirrors Windows (TinyASR worker/WASM load from plain
  files exactly as in dev).
- Running the AppImage may need `--no-sandbox` on distros without
  unprivileged user namespaces; CI smoke uses
  `--appimage-extract-and-run --no-sandbox` under Xvfb with the
  app's built-in `--screenshot=` mode.

## Step 2 outline (needs its own go)

1. Portal capture spike on a real Wayland desktop (GNOME/KDE):
   `getDisplayMedia` + PipeWire in Electron, cursor mode behaviour,
   frame rate, multi-monitor, window vs screen sources.
2. Cursor/click strategy per session type (X11 polling vs Wayland
   stream metadata vs pause-inference), with honest UI states.
3. Recording pill replacement (shortcut/tray) and system-audio
   monitor-source capture.
4. Voice Cleanup Linux binary pin; update-check-only flow.
5. Beta AppImage attached to a GitHub pre-release with a
   "Linux testers wanted" call — only after real-desktop recording
   is verified by someone.
