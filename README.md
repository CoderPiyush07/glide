<p align="center">
  <img src="docs/assets/banner-purple.png" alt="Glide — Record. Glide zooms. You just post. Free, open-source screen recorder and editor for Windows creators" width="100%">
</p>

<h3 align="center">A free, open-source Screen Studio alternative<br>for Windows creators.</h3>

<p align="center">
  <a href="https://getglide.gitlab.io/"><img src="https://img.shields.io/badge/Website-getglide.gitlab.io-7c3aed?style=for-the-badge" alt="Website"></a>
  <a href="https://github.com/CoderPiyush07/glide/releases/latest"><img src="https://img.shields.io/badge/Download_for_Windows-Free-111827?style=for-the-badge&logo=windows&logoColor=white" alt="Download for Windows"></a>
</p>

<p align="center">
  <sub>Free forever · No watermark · No account · Linux coming soon</sub>
</p>

Screen Studio is Mac-only and subscription-priced. Glide is built for the other side: Windows creators who record tutorials, product walkthroughs and reels, and want the polished result — smooth cursor, zooms on clicks, captions — without paying monthly for it.

Glide is not a 1:1 clone of anything. It covers the core recording-and-polish flow, then goes its own way: Hinglish captions, voiceover recorded in pieces, music that ducks under your voice, and reel-ready 9:16 export are first-class here, because that's what creators actually post.

**100% free** for **personal** and **commercial** use. Record, edit, export, sell the video — it's yours. Just respect the license.

> [!NOTE]
> No paid tiers, no premium features, no watermark, no account. Everything Glide can do, every user can do.

> [!WARNING]
> Glide is a young side project, not a big-company product. You'll probably hit bugs. File them — issues and pull requests are genuinely welcome, and fixes ship fast.

<p align="center">
  <img src="docs/assets/editor.jpg?v=metal1" alt="Glide editor with auto-zoom timeline" width="100%">
</p>

## Core Features

- Record your full screen or a single window, with microphone, system audio and an optional webcam bubble.
- Native capture records **without the real cursor** and logs your clicks, so Glide redraws one smoothed cursor — never two.
- Auto-zoom springs into every click and back out. Every zoom is an editable timeline block: drag, resize, retime, delete.
- **Hinglish captions** with Whisper running fully on your PC (CPU or GPU), word-level timing, styled and draggable. First use downloads the model you pick; after that it's offline.
- **AI Tighten** — conservative one-click silence cut from caption timestamps: only gaps over 1.5s by default, 0.5s padding kept around speech, filler words kept unless you enable them, strength slider for more/less. Local, instant, preview before applying, undoable.
- **Voiceover in pieces** — record multiple segments over the playing video, captions regenerate from your voice, and background music ducks under you automatically.
- A real timeline: split, duplicate and delete clip segments; zoom, speed, camera, annotation, music and voiceover blocks; add your own tracks.
- Annotations — text, arrows, and blur/mosaic masks for hiding private stuff on screen.
- Style presets for Reel 9:16, Tutorial 16:9 and Minimal, or save your own look as the default.
- Export 16:9, 9:16 or 1:1 at 720p to source resolution, 24/30/60 fps, MP4 or GIF — ready to post.
- Projects autosave as `.glide` files that open on double-click, with full undo/redo.

<p align="center">
  <img src="docs/assets/captions-preview.jpg?v=metal1" alt="On-device Hinglish captions in Glide — caption pill, Hindi/Hinglish language, model and style controls" width="100%">
  <br>
  <sub><strong>Captions</strong> — Whisper on your PC, Hinglish included, styled your way</sub>
</p>

<p align="center">
  <img src="docs/assets/voiceover.jpg?v=metal1" alt="Voiceover segments and music ducking in Glide — audio panel, ducking controls and timeline lanes" width="100%">
  <br>
  <sub><strong>Voiceover</strong> — record in pieces, music ducks under your voice</sub>
</p>

## Installation

### Windows

Download the latest build from the [GitHub Releases](https://github.com/CoderPiyush07/glide/releases/latest) page:

- **`Glide-Setup-<version>.exe`** — recommended. Per-user install, no admin needed, Start Menu shortcut, and `.glide` files open in Glide on double-click.
- **`Glide-Portable-<version>.zip`** — unzip anywhere and run `Glide.exe`. No install, no file association.

> **SmartScreen warning?** The installer isn't code-signed yet, so Windows may warn on first run. Click **More info → Run anyway**. Only download Glide from this repo's releases.

**Updates:** Glide checks this repo's GitHub Releases on launch (and via Settings → Check for updates). Installed copies can download the new `Glide-Setup` installer in-app — settings, projects and caption models are kept; the portable zip opens the release page instead. The installer isn't code-signed yet, so SmartScreen may warn on update too (More info → Run anyway).

Requirements: Windows 10 2004+ or Windows 11, 64-bit. **Linux — coming soon.** Uninstalling deletes downloaded caption models and app data by default — your projects and exports in `Videos` are kept unless you tick that box.

**Captions and GPU:** accurate captions need a good GPU. Whisper Small/Medium on GPU is where Hinglish accuracy gets good — a **GTX 1650 (4 GB)** runs Small well, an **RTX 3060 / RTX 4060 (8 GB)** or better runs Medium comfortably for best accuracy. CPU works too, but slower and best with Base/Small models.

## Glide vs OpenScreen vs Screen Studio

| | Glide | OpenScreen | Screen Studio |
|---|---|---|---|
| Price | Free, open source | Free, open source | Subscription |
| Platforms | Windows (Linux coming soon) | Windows, macOS, Linux | macOS only |
| Auto-zoom + smooth cursor | Yes | Yes | Yes |
| Hinglish captions on-device | Yes, Whisper CPU/GPU | Captions on-device | Yes |
| Voiceover in pieces + music ducking | Yes | No | No |
| Reel-first 9:16 presets | Yes | Aspect ratios | Aspect ratios |
| CLI / MCP / headless rendering | No | Yes | No |
| Maturity | Young, fast-moving | More mature | Most polished |

Honest version: Screen Studio is the polished original, OpenScreen is the mature free cross-platform option with developer tooling, Glide is the Windows creator-first one — Hinglish, voiceover, ducking and reels are the difference.

## Shortcuts

| Shortcut | What it does |
|---|---|
| `Ctrl+Shift+S` | Stop recording |
| `Ctrl+Shift+P` | Pause / resume recording |
| `Ctrl+K` | Split clip at playhead |
| `Ctrl+D` | Duplicate selected block |
| `Delete` | Delete selected block |
| `Space` | Play / pause |
| `L` | Loop playback |
| `F` | Fullscreen preview |
| `?` | Show all shortcuts in-app |

## Privacy

Offline by default. Recording, editing, captions and export never upload anything — no account, no telemetry, no watermark. The only downloads are the optional Whisper caption model on first use (cached on your PC) and the update check/installer from this repo's GitHub Releases. No usage data is sent with either.

## Contributing

Issues and pull requests welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and the [good first issues](https://github.com/CoderPiyush07/glide/labels/good%20first%20issue). Security reports: [SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE). Third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
