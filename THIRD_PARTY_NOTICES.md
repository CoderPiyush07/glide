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
- **Transformers.js** (Apache License 2.0) — vendored browser bundle at
  `src/vendor/transformers.web.min.js` (bundle identifies itself as
  version 4.4.0). Full license text: `src/vendor/LICENSE-transformers`.
- **ONNX Runtime Web** (MIT) — vendored at `src/vendor/ort.webgpu.bundle.min.mjs`,
  `src/vendor/ort-wasm-simd-threaded.asyncify.mjs` and
  `src/vendor/ort-wasm-simd-threaded.asyncify.wasm`
  (bundle banner: ONNX Runtime Web v1.31.1).
  Copyright (c) Microsoft Corporation.
- **Manrope** and **Plus Jakarta Sans** fonts (SIL Open Font License 1.1) —
  bundled as `assets/fonts/Manrope.woff2` and
  `assets/fonts/PlusJakartaSans.woff2` for caption/UI text.
- **Lucide-style icons** (ISC) — the inline SVG icon paths in
  `src/icons.js` follow the Lucide icon set's style and geometry;
  Lucide is ISC-licensed. No icon font or emoji set is bundled.

## Caption models (downloaded at runtime, not in this repo)

- **Whisper** speech-recognition models by **OpenAI** (MIT) —
  Tiny / Base / Small / Medium.
- **Xenova conversions** of those models for Transformers.js/ONNX
  (`Xenova/whisper-tiny`, `Xenova/whisper-base`, `Xenova/whisper-small`,
  `Xenova/whisper-medium` on Hugging Face) — downloaded by the app on
  first use of captions and cached locally. Model files are not
  redistributed in this repository or in the installer.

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
