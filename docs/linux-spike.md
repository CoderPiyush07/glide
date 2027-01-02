# Glide on Linux — spike audit and porting plan

Status: **step 2 capture layer** (branch `linux-spike`). The editor
builds, runs and packages as an x64 AppImage on Linux, and recording
is wired up (portal picker on Wayland, source grid on X11). No Linux
release has been published; Windows v0.21.1 is unchanged. Step 2
results and the per-session capability table are at the end.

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

## Step 2 results (capture layer)

Status: **step 2 done on `linux-spike`** (not merged, no release).
Recording is wired into the existing record flow on Linux;
single-cursor always (real cursor in frame, Glide draws no second
cursor — Chromium reported `cursor: 'always'` under Xvfb despite the
`cursor: 'never'` request, so the redrawn smoothed cursor stays
Windows-native-only).

### Per-session capability table

| Capability | Windows | Linux X11 | Linux Wayland |
|---|---|---|---|
| Capture | DXGI native (cursor-free) + Chromium fallback | Chromium `desktopCapturer` source grid | xdg-desktop-portal + PipeWire system picker |
| Cursor in frame | none (native) / real (fallback) | real | real (portal-dependent) |
| Smoothed redrawn cursor | native mode only | no | no |
| Cursor position tracking | ~125 Hz poll | ~125 Hz poll | unavailable (by design) |
| Click detection | koffi `GetAsyncKeyState` | optional `xinput test-xi2` subprocess; else cursor-pause zooms | unavailable; manual zooms |
| Auto-zoom | clicks | clicks (xinput) or pauses | manual only, labelled in UI |
| Recording pill | capture-excluded pill | hidden (would appear in capture) | hidden |
| Stop control | pill / Ctrl+Shift+S | Glide window / Ctrl+Shift+S | Glide window; shortcut may not fire |
| System audio | WASAPI loopback | PipeWire/Pulse monitor input device if present, else honest note | same monitor-device path |
| Mic / webcam | getUserMedia | getUserMedia | getUserMedia |
| Voice Cleanup | pinned msvc exe | pinned static musl binary, SHA-256 verified | same |
| Auto-update | NSIS installer | manual (releases page) | manual |

Implementation notes:
- Session detected from `WAYLAND_DISPLAY` / `XDG_SESSION_TYPE` /
  `DISPLAY` (Wayland wins over XWayland's DISPLAY). Caps live in
  `src/platform.js`; renderer gets them via `glide:platform-info`.
- `WebRTCPipeWireCapturer` Chromium flag is set **only on Wayland**:
  forcing it on X11 breaks the native X11 capturer where no portal
  exists (verified under Xvfb — source list went empty).
- Wayland: Glide cannot enumerate sources; `getDisplayMedia` →
  main asks Chromium for sources, which opens the portal picker and
  returns only the user's pick. Cancel/no-portal = denied capture,
  never a fallback screen. Record sheet copy says this plainly.
- X11: re-enumerating sources inside the display-media request can
  return empty (verified under Xvfb); main falls back to the cached
  `DesktopCapturerSource` object the user picked. Source enumeration
  also retries briefly after launch.
- X11 clicks: `src/linux-input.js` parses `xinput test-xi2 --root`
  ButtonPress/Release detail 1. Probed before recording so the UI
  honestly reports `xinput` vs `position-only`. No xinput = no fake
  clicks, cursor-pause zooms instead.
- Wayland tracking records **no samples** rather than stale/fake
  positions; finish flow labels zooms manual.
- Pill hidden on Linux; minimize-while-recording disabled there so
  the user cannot be stranded without a stop control.
- System audio: after mic permission exposes labels, an audioinput
  labelled "… Monitor" is opened as the system-audio source. No
  monitor device = recording continues with a plain status note.
  A plain microphone is never guessed as system audio.
- Voice Cleanup Linux pin: `deep-filter-0.5.6-x86_64-unknown-linux-musl`
  (36,417,296 bytes, SHA-256
  `70775e251eee44c0f2451a1e833326cf8bcbbe304d3e7cd12851e6fce72ef7da`),
  static musl, chmod 755 after verified download. Verified locally:
  binary runs, `cleanWav` end-to-end on a noisy 48 kHz WAV returned
  cleaned audio.

### Verified by us (VM + CI, nothing for Piyush to test)

- Unit suite green (301 tests incl. session detection, xinput
  parser, monitor picker, voice pins, guard wiring).
- Headless Xvfb **capture → editor → export** smoke
  (`--record-smoke=<png>`, argv-only like `--screenshot`): real
  record sheet → Start → 1600×1000 X11 capture → Stop → recording
  lands in editor ("My recording") → export dialog 720p/24 →
  exported WebM on disk (342 KB, 5 s in the local run). CI runs the
  same smoke against the packaged AppImage.
- Record-sheet screenshot shows Linux copy, minimize disabled, mic
  honestly "device not found" headless (no audio hardware here).
- AppImage rebuild + payload leak guard pass (see CI).

### Honest limits — Xvfb is X11 proof only

Headless testing does **not** prove: Wayland portal picker flow,
PipeWire frame rate/latency, cursor baking per compositor, global
shortcut behaviour on GNOME/KDE Wayland, monitor-source naming on
real PipeWire/Pulse setups, mic/webcam on real hardware, GPU
rendering, multi-monitor/DPI, or `.glide` double-click association.

### A beta tester must verify on real GNOME/KDE (Wayland + X11)

1. Portal picker appears on Start (Wayland), cancel records nothing,
   screen and window picks both record at usable frame rate.
2. Cursor appears exactly once; no Glide-drawn second cursor.
3. Stop from Glide window works; Ctrl+Shift+S behaviour noted.
4. Mic + webcam bubble record; system audio monitor device found
   (or the honest no-monitor note shows) on PipeWire and Pulse.
5. X11: source grid thumbnails correct, cursor tracking zooms land
   near clicks with and without `xinput` installed.
6. Wayland: manual zooms work; UI copy about tracking is clear.
7. Voice Cleanup first-use download + clean on a real voice clip.
8. AppImage launches without `--no-sandbox` on their distro;
   `.glide` association after desktop-entry install.
9. Export MP4/WebM/GIF play correctly; captions generate offline.

### Before a labelled Linux beta could be proposed

Real-desktop verification above (at least one GNOME Wayland and one
KDE or X11 tester), copy pass (help modal / report form Windows
wording), update-check-only flow decision, and Piyush's separate go
for merging `linux-spike` and attaching a beta AppImage to a
pre-release. None of that is started.

## Linux beta (v0.22.0-beta.1)

Piyush approved executing the beta plan on 2027-01-02. Shape:
GitHub **pre-release** `v0.22.0-beta.1`, AppImage asset only, so
Windows "latest" and the Windows auto-updater stay on v0.21.1
(the updater uses `/releases/latest`, which excludes pre-releases,
and `parseRelease` rejects prerelease payloads outright — covered
by tests). `package.json` version is `0.22.0-beta.1`: existing
Windows installs never see it, stable `0.22.0` will sort above it,
and a future Windows build from main must bump to the stable
version before release, as usual.

Beta changes on top of step 2:
- Copy pass: in-app "Linux beta" badge; help modal, cursor note and
  report form ("OS version") carry no Windows-only wording on Linux.
- Update flow is **check-only** on Linux: launch/manual check lists
  GitHub releases, finds the newest valid AppImage asset, and the
  banner links to the release page. Glide downloads/installs
  nothing itself on Linux. Windows installer auto-update unchanged.
- Tester checklist issue template
  (`.github/ISSUE_TEMPLATE/linux_beta.md`, 9 points above) plus a
  pinned "Linux beta testers wanted" issue.
- Website/README download claims deliberately untouched until the
  beta proves out on real desktops.

Success bar: at least two real-desktop reports (one GNOME Wayland,
one KDE/X11). Park rule: no testers in ~2 weeks or portal recording
fundamentally broken on major desktops → say so in the issue and
refocus on Windows.
