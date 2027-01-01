# Third-party notices

Glide itself is MIT-licensed (see `LICENSE`). It builds on the
components below. Exact npm dependency versions are pinned in
`package-lock.json`; this file records what each component is and
under what license it is used, not a second copy of the lockfile.

## Runtime components shipped with the app

- **Electron** (MIT) — application runtime.
  Copyright (c) Electron contributors; Copyright (c) 2013–2020 GitHub Inc.
  The packaged app also contains Electron's own `LICENSE` and
  `LICENSES.chromium.html` files.
- **Chromium** (BSD-style and other licenses) — rendering engine inside
  Electron. Full license texts ship in the packaged app as
  `LICENSES.chromium.html`.
- **koffi** (MIT) — native FFI used to call Win32 APIs.
  Copyright (C) Niels Martignène.
- **TinyASR** (Apache License 2.0) — Telegram Messenger's offline
  speech-recognition library; vendored single-thread WASM engine at
  `src/vendor/tinyasr.wasm`. Full license text:
  `src/vendor/LICENSE-tinyasr`.
- **Manrope** and **Plus Jakarta Sans** fonts (SIL Open Font License 1.1) —
  bundled as `assets/fonts/Manrope.woff2` and
  `assets/fonts/PlusJakartaSans.woff2` for caption/UI text.
- **Lucide-style icons** (ISC) — the inline SVG icon paths in
  `src/icons.js` follow the Lucide icon set's style and geometry;
  Lucide is ISC-licensed. No icon font or emoji set is bundled.

## Voice Cleanup model (downloaded at runtime, not in this repo)

- **DeepFilterNet** (MIT OR Apache-2.0) — offline speech enhancement;
  the official v0.5.6 Windows binary (model embedded) is downloaded by
  the app on first use of Voice Cleanup from the Rikorose/DeepFilterNet
  GitHub release, SHA-256 verified, and cached locally. It is not
  redistributed in this repository or in the installer.

## Caption model (downloaded at runtime, not in this repo)

- **TinyASR English pack** by **Telegram Messenger** (Apache License
  2.0) — English (`en-ru-uk`) pack plus the Silero VAD model, downloaded
  by the app on first use of captions from `TelegramMessenger/TinyASR`
  on Hugging Face and cached locally. Pack files are not redistributed
  in this repository or in the installer.

## Build-time tools (not shipped as part of the app)

- **@electron/packager** (BSD-2-Clause) — packages the Windows build.
- **electron-builder** (MIT) — present as a dev dependency / config
  reference; the release installer is the hand-written NSIS script in
  `installer/glide.nsi`.
- **NSIS** (zlib/libpng-style license) — compiles the Windows installer.
  `installer/build-installer.sh` uses a system `makensis` if present,
  otherwise downloads the Debian `nsis` + `nsis-common` 3.13-1 packages
  over HTTPS and verifies their SHA-256 checksums before extracting.
- **Zig** (MIT), via the Python `ziglang` package — cross-compiles
  `native/glide-capture.cpp` to `native/glide-capture.exe` from Linux
  (`native/build.sh`); Zig bundles **mingw-w64** headers/libraries for
  the Windows target. Note: `ziglang` is currently **unpinned** —
  record the version used when rebuilding the helper, and pin it
  before relying on reproducible native builds.
