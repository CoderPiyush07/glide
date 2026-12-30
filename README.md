<p align="center">
  <img src="docs/assets/banner.png" alt="Glide — Record. Glide zooms. You just post." width="100%">
</p>

<p align="center">
  <strong>The free, open-source screen recorder + editor for Windows creators.</strong><br>
  Record your screen. Glide smooths your cursor, zooms on your clicks, captions your voice — you just post.
</p>

<p align="center">
  <a href="https://github.com/CoderPiyush07/glide/releases/latest"><img src="https://img.shields.io/github/v/release/CoderPiyush07/glide?style=for-the-badge&color=7c3aed" alt="Latest release"></a>
  <a href="https://github.com/CoderPiyush07/glide/releases"><img src="https://img.shields.io/github/downloads/CoderPiyush07/glide/total?style=for-the-badge&color=7c3aed" alt="Downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2064--bit-blue?style=for-the-badge" alt="Platform: Windows 64-bit">
</p>

<p align="center">
  <a href="https://github.com/CoderPiyush07/glide/releases/latest"><strong>⬇ Download Glide for Windows</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/CoderPiyush07/glide/releases">All releases</a>
  &nbsp;·&nbsp;
  <a href="#features">Features</a>
  &nbsp;·&nbsp;
  <a href="#how-glide-compares">Comparison</a>
</p>

<p align="center">
  <img src="docs/assets/demo.gif" alt="Glide auto-zoom demo" width="800">
</p>

---

## Why Glide?

Most screen recorders give you a flat, shaky video and hours of editing.
Glide records **without baking your cursor in**, then redraws it smooth and
auto-zooms on your clicks — the Screen Studio look, on Windows, free.

Built for creators making reels, tutorials and product demos — especially if
you talk in **Hinglish**, record voiceovers, and post vertical video.

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎬 Record, already polished</h3>
      <ul>
        <li>Native cursor-free capture (DXGI) — one smooth redrawn cursor, never two</li>
        <li>Auto-zoom on clicks with spring motion, fully editable after</li>
        <li>Pause/resume, countdown, recording overlay that never appears in your video</li>
        <li>Mic, system audio, optional webcam bubble</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>💬 Hinglish captions, on-device</h3>
      <ul>
        <li>Whisper speech-to-text runs locally — CPU or GPU (WebGPU)</li>
        <li>Hindi/Hinglish + English, custom vocabulary for names &amp; brands</li>
        <li>Word-level timing, styled pills, drag captions anywhere</li>
        <li>Transcribes your voiceover too, not just clip audio</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎙️ Voiceover + music</h3>
      <ul>
        <li>Multiple voiceover segments — fix one line, keep the rest</li>
        <li>Background music with fades, loop and <strong>auto-ducking</strong> under your voice</li>
        <li>Per-track volume/mute, waveform lanes</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>✂️ A real timeline</h3>
      <ul>
        <li>Split, duplicate, delete, reorder clip segments</li>
        <li>Zoom / speed / camera / annotation blocks — drag, resize, snap</li>
        <li>Add your own tracks, loop playback, frame stepping, shortcuts</li>
        <li>Annotations: text, arrows, blur/mosaic privacy masks</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🎨 Looks in one click</h3>
      <ul>
        <li>Wallpapers, gradients, padding, radius, blur, shadow</li>
        <li>Style presets — Reel 9:16, Tutorial 16:9, Minimal — save your own</li>
        <li>Cursor styles, auto-hide, click sounds, motion trail</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📤 Export anywhere</h3>
      <ul>
        <li>16:9, 9:16 and 1:1 — reels first-class, not an afterthought</li>
        <li>720p / 1080p / source, 24/30/60 fps, MP4 or GIF</li>
        <li>Projects autosave; <code>.glide</code> files open on double-click</li>
      </ul>
    </td>
  </tr>
</table>

## Screenshots

<p align="center">
  <img src="docs/assets/editor.jpg" alt="Glide editor with auto-zoom timeline" width="100%">
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/captions.jpg" alt="Styled on-device captions"><br><sub><strong>Captions</strong> — styled, timed, on-device</sub></td>
    <td width="50%"><img src="docs/assets/voiceover.jpg" alt="Multiple voiceover segments"><br><sub><strong>Voiceover</strong> — segments you can redo one by one</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/annotations.jpg" alt="Text, arrow and blur annotations"><br><sub><strong>Annotations</strong> — text, arrows, privacy blur</sub></td>
    <td width="50%"><img src="docs/assets/presets.jpg" alt="Style presets"><br><sub><strong>Presets</strong> — your whole look, one click</sub></td>
  </tr>
</table>

## Download &amp; install (Windows)

Grab the latest build from **[GitHub Releases](https://github.com/CoderPiyush07/glide/releases/latest)**:

| Download | What it is |
|---|---|
| **`Glide-Setup-<version>.exe`** ⭐ | Recommended. Per-user install, no admin prompt, Start Menu shortcut, `.glide` file icon + double-click opening |
| **`Glide-Portable-<version>.zip`** | Unzip anywhere, run `Glide.exe`. No install, no file association |

> **Unsigned build:** Glide doesn't have a code-signing certificate yet, so
> Windows SmartScreen warns on first run. Click **More info → Run anyway**.
> Only download Glide from this repo's releases, and check the SHA-256
> published with each release if you want to verify your download.

Uninstalling from Windows Settings → Apps deletes downloaded caption models
and app data/cache by default. Your projects and exports in `Videos` are
kept unless you explicitly tick that box.

## Privacy

- **Offline by default.** Recording, editing and export never upload your
  screen, audio or projects anywhere. No account, no telemetry.
- The only network use is the optional caption model: the first time you
  generate captions, Glide downloads the Whisper model you picked
  (Tiny ~42 MB · Base ~80 MB · Small ~252 MB · Medium ~740 MB on CPU)
  from Hugging Face and caches it locally. After that, captions are
  fully on-device.
- Caption accuracy depends on the model and your audio — larger models are
  more accurate and slower. Review captions before publishing.

## How Glide compares

Honest table — Glide is new and Windows-only, and it doesn't try to be
everything:

|  | **Glide** | Screen Studio | OpenScreen |
|---|---|---|---|
| Platform | Windows | macOS only | Windows / macOS / Linux |
| Price | Free, open source (MIT) | Paid subscription | Free, open source |
| Auto-zoom + smooth cursor | ✅ | ✅ | ✅ |
| Built for | Creators: reels, tutorials, voiceover | Product demos | Product demos + AI agents |
| Hinglish captions | ✅ on-device Whisper | — | Captions, not Hinglish-tuned |
| Voiceover segments + music ducking | ✅ | — | — |
| Vertical 9:16 presets | ✅ | ✅ | ✅ |
| CLI / MCP agent automation | — | — | ✅ |
| Maturity | 🌱 New — expect rough edges | Mature | More mature |

If you need agent automation or macOS/Linux, OpenScreen is great.
If you're a Windows creator posting reels and tutorials with voiceover and
Hinglish captions, that's exactly who Glide is for.

## Limitations

- **Windows only** (64-bit) for now.
- **Export renders in real time** — a 2-minute video takes about 2 minutes
  to export (speed segments shorten this).
- Unsigned installer (SmartScreen warning, above).
- Caption models are large downloads; Medium needs substantial RAM/VRAM
  and is best on GPU.

## Development

Requires Node.js and npm. From a clone:

```sh
npm ci                        # install exact locked dependencies
npm start                     # run Glide (Electron)
npm test                      # unit tests
npm run test:interactions     # Electron interaction harness
```

Packaging (Windows x64):

```sh
npm run package:win   # dist/Glide-win32-x64 via @electron/packager
npm run dist:win      # release/Glide-Setup-<version>.exe (NSIS)
```

Note on repo size: `src/vendor/` contains the vendored Transformers.js
bundle and ONNX Runtime Web WASM (~28 MB), tracked on purpose so a fresh
clone can run captions offline. See [`docs/RELEASING.md`](docs/RELEASING.md)
for the release checklist.

## Contributing

Issues and pull requests are welcome — check the
[good first issues](https://github.com/CoderPiyush07/glide/labels/good%20first%20issue)
if you're new here. See [`CONTRIBUTING.md`](CONTRIBUTING.md) to get started.

Found a security issue? Please report it privately via GitHub's private
vulnerability reporting (Security tab → "Report a vulnerability") instead
of opening a public issue. See [`SECURITY.md`](SECURITY.md).

## License

MIT — see [`LICENSE`](LICENSE). Third-party components (Electron, Chromium,
koffi, Transformers.js, ONNX Runtime, Whisper models, fonts, icons, NSIS,
Zig) are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

---

<p align="center">
  <sub>Built by <a href="https://github.com/CoderPiyush07">@CoderPiyush07</a> · Record. Glide zooms. You just post.</sub>
</p>
