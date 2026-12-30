<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo/glide-wordmark-dark.png">
    <img src="logo/glide-wordmark-light.png" alt="glide" width="320">
  </picture>
</p>

# Glide

**Screen Studio-style screen recorder and editor for Windows.**
Record your screen, and Glide automatically adds smooth cursor motion
and zooms on your clicks — then edit on a simple timeline and export.

Current version: **v0.16.3**. Free and open source (MIT).

[![Release](https://img.shields.io/github/v/release/CoderPiyush07/glide)](https://github.com/CoderPiyush07/glide/releases)
[![Downloads](https://img.shields.io/github/downloads/CoderPiyush07/glide/total)](https://github.com/CoderPiyush07/glide/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows-blue.svg)](https://github.com/CoderPiyush07/glide/releases)

## Features

- **Record** a screen or window, with microphone, system audio and an
  optional camera bubble. Pause/resume while recording.
- **Automatic polish** — smoothed cursor, auto-zoom on clicks, click
  highlights and sounds, backgrounds, frames and padding.
- **Timeline editing** — trim, split, delete and duplicate segments;
  speed segments; zoom and camera segments you can drag and resize.
- **Audio tracks** — voiceover recording, background music with
  volume/fades/loop, per-track mute.
- **Annotations** — text, arrows and blur/mosaic privacy masks.
- **Style presets** — save a whole look (background, frame, cursor,
  captions, format, zoom) and apply it in one click.
- **On-device captions** — Whisper speech-to-text runs locally
  (CPU or GPU/WebGPU). Editable caption lines, burned into export.
- **Projects** — save/open `.glide` project files, autosave and
  recent projects. Double-clicking a `.glide` file opens it in Glide
  (installer build).
- **Export** — MP4 (H.264, WebM fallback) or GIF, in 16:9, 9:16 or
  1:1, up to source resolution / 60 fps. Exports land in
  `Videos\Glide Exports`.

## Install (Windows)

Download from the [GitHub Releases page](https://github.com/CoderPiyush07/glide/releases):

- **Recommended: `Glide-Setup-0.16.3.exe`** — per-user install to
  `%LOCALAPPDATA%\Programs\Glide`, no admin prompt. Registers the
  `.glide` project file icon and double-click opening. Uninstall from
  Windows Settings → Apps: downloaded caption models and app
  data/cache are deleted by default (untick the box, or pass
  `/KEEPMODELS` to a silent uninstall, to keep them); your projects
  and exports in `Videos` are kept unless you explicitly tick that
  box (or pass `/DELETEPROJECTS`).
- **Portable: `Glide-Windows.zip`** — unzip anywhere and run
  `Glide-win32-x64\Glide.exe`. No file association in portable mode.

> **Unsigned build:** Glide does not have a code-signing certificate
> yet, so Windows SmartScreen warns on first run. Click
> **More info → Run anyway**. Only download Glide from the official
> release page, and check the SHA-256 published with the release if
> you want to verify your download.

## Captions, models and privacy

- Glide works **offline**. Recording, editing and export never upload
  your screen, audio or projects anywhere. There is no account and no
  telemetry.
- The only network use is the optional caption model download: the
  first time you generate captions, Glide downloads the Whisper model
  you picked (Tiny ~42 MB, Base ~80 MB, Small ~252 MB, Medium
  ~740 MB on CPU) from Hugging Face (`Xenova/whisper-*`) and caches it
  locally. After that, caption generation is fully on-device.
- Caption accuracy depends on the model and your audio; larger models
  are more accurate and slower. Review captions before publishing.

## Project files

A `.glide` file is a JSON project (timeline, segments, styles,
captions, presets) referencing its media. Projects default to
`Videos\Glide Projects`. Keep a project's media with it when moving
projects between PCs.

## Limitations

- **Windows only** (64-bit). The native capture helper and installer
  are Windows-specific; there is no macOS/Linux build.
- **Export renders in real time** — a 2-minute video takes about
  2 minutes to export (speed segments shorten this).
- Unsigned installer (SmartScreen warning, above).
- Caption models are large downloads and Medium needs substantial
  RAM/VRAM.

## Development

Requires Node.js and npm. From a clone:

```sh
npm ci            # install exact locked dependencies
npm start         # run Glide (Electron)
npm test          # unit tests (node --test test/*.test.js)
npm run test:interactions   # Electron interaction harness
```

Packaging (Windows x64):

```sh
npm run package:win   # dist/Glide-win32-x64 via @electron/packager
npm run dist:win      # release/Glide-Setup-<version>.exe (NSIS)
```

`dist:win` uses a system `makensis` if available; otherwise
`installer/build-installer.sh` downloads the pinned Debian NSIS
packages over HTTPS and verifies their SHA-256 checksums first.
The native capture helper (`native/glide-capture.exe`) is rebuilt
from `native/glide-capture.cpp` with `native/build.sh`
(cross-compiled from Linux via the Python `ziglang` package — note it
is currently unpinned; see `THIRD_PARTY_NOTICES.md`).

Note on repo size: `src/vendor/` contains the vendored
Transformers.js bundle and ONNX Runtime Web WASM (~28 MB). It is
tracked on purpose so a fresh clone can run captions offline; if it
ever moves, it should move to Git LFS, not `.gitignore`.

## Security

Found a security issue? Please report it privately via GitHub's
private vulnerability reporting on this repository (Security tab →
"Report a vulnerability") instead of opening a public issue. Please
don't include personal recordings or project files in reports.

## License

MIT — see [`LICENSE`](LICENSE). Third-party components (Electron,
Chromium, koffi, Transformers.js, ONNX Runtime, Whisper models,
fonts, icons, NSIS, Zig) are listed in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## v0.16.3 — caption timing fix + uninstall removes models

- Captions were showing 2–3s early: Whisper's segment timestamp
  tokens ignore leading silence (speech at 5.3s produced a caption
  starting at 0 in our fixture). Glide now uses word-level
  timestamps and groups words into caption lines (pause/42-char/4.5s
  breaks, 120ms lead-in); the same fixture now starts at 5.52s.
  A **Caption timing offset** slider (−2s…+2s) in the Captions panel
  fine-tunes preview/export together.
- Uninstalling now deletes downloaded Whisper models and app
  data/cache by default (checkbox on the uninstall page; silent
  `/S` does the same, `/KEEPMODELS` keeps them). Projects/exports in
  `Videos` are only deleted if that box is explicitly ticked
  (`/DELETEPROJECTS` silent).

## v0.16.2 — GPU caption model download fix

- GPU captions on cards without shader-f16 (e.g. GTX 1650) need the
  fp32+q4 Whisper variant (~590 MB for Small), which downloads once.
  Failures during that download were misreported as "model download
  cancelled" even when the user never cancelled. The downloader now
  names the exact file and reason (blocked redirect host, HTTP status,
  stall, network error), reports "cancelled" only on a real user
  cancel, handles opaque redirects via an https fallback, resumes
  partial files exactly (including already-complete partials), and no
  longer crashes the main process when a download is cancelled
  mid-write. Security allowlists, size caps and hash verification from
  v0.16.1 are unchanged.
