<p align="center">
  <img src="docs/assets/banner.png" alt="Glide — Record. Glide zooms. You just post." width="100%">
</p>

<p align="center">
  <strong>Free, open-source screen recorder + editor for Windows creators.</strong><br>
  Record your screen — Glide smooths your cursor, zooms on your clicks, captions your voice. You just post.
</p>

<p align="center">
  <a href="https://github.com/CoderPiyush07/glide/releases/latest"><img src="https://img.shields.io/github/v/release/CoderPiyush07/glide?style=flat-square&color=7c3aed" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2064--bit-blue?style=flat-square" alt="Platform: Windows 64-bit">
</p>

<p align="center">
  <img src="docs/assets/editor.jpg" alt="Glide editor with auto-zoom timeline" width="100%">
</p>

## Features

- **Auto-zoom + smooth cursor** — native cursor-free capture, spring zoom on clicks, fully editable after
- **Hinglish captions** — on-device Whisper (CPU/GPU), word-level timing, styled and draggable
- **Voiceover + music** — multiple voiceover segments, background music with auto-ducking under your voice
- **Real timeline** — split/duplicate/delete clip segments, zoom/speed/camera/annotation blocks, add your own tracks
- **Annotations** — text, arrows, blur/mosaic privacy masks
- **Style presets** — Reel 9:16, Tutorial 16:9, Minimal, or save your own look
- **Export** — 16:9 / 9:16 / 1:1, 720p–source, 24/30/60 fps, MP4 or GIF; projects autosave, `.glide` files open on double-click

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/assets/captions.jpg" alt="On-device Hinglish captions" width="100%"><br>
      <sub><strong>Captions</strong> — Whisper on your PC, Hinglish included</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/assets/voiceover.jpg" alt="Multiple voiceover segments with music ducking" width="100%"><br>
      <sub><strong>Voiceover</strong> — record in pieces, music ducks under you</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/assets/timeline.jpg" alt="Editable timeline with tracks" width="100%"><br>
      <sub><strong>Timeline</strong> — split, duplicate, drag, add tracks</sub>
    </td>
  </tr>
</table>

## How it works

1. **Record** — pick a screen or window, hit Record. Glide captures without the real cursor and logs your clicks; the recording overlay never appears in the video.
2. **Edit** — zooms, cursor, captions, voiceover, music and annotations are all blocks on the timeline. Drag anything, split the clip, delete the boring parts.
3. **Export** — pick 16:9, 9:16 or 1:1 and resolution/fps. MP4 or GIF lands in `Videos/Glide Exports`, ready to post.

## Download

From **[GitHub Releases](https://github.com/CoderPiyush07/glide/releases/latest)**:

- **`Glide-Setup-<version>.exe`** ⭐ — recommended. Per-user install, no admin, Start Menu shortcut, `.glide` file association
- **`Glide-Portable-<version>.zip`** — unzip anywhere, run `Glide.exe`. No install, no file association

> **Unsigned build:** no code-signing certificate yet, so Windows SmartScreen warns on first run — click **More info → Run anyway**. Only download from this repo's releases.

Uninstalling deletes downloaded caption models and app data by default; projects/exports in `Videos` are kept unless you tick that box.

## Good to know

- **Requirements** — Windows 10 2004+ / Windows 11, 64-bit. A modest GPU helps caption speed; CPU works too.
- **Shortcuts** — `Ctrl+Shift+S` stop recording, `Ctrl+Shift+P` pause, `Ctrl+K` split clip, `Delete` removes the selected block, `?` shows all shortcuts in-app.
- **Captions** — first use downloads the Whisper model you pick (Tiny ~42 MB to Medium ~740 MB+), then everything runs offline. No model is 100% accurate; every line is editable.
- **Limits** — Windows only for now, export renders in realtime, native capture is primary-display (other displays/windows use single-cursor mode).

## Privacy

Offline by default — recording, editing and export never upload anything, no account, no telemetry. The only download is the optional Whisper caption model on first use, cached locally; captions then run fully on-device.

## Contributing

Issues and PRs welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [good first issues](https://github.com/CoderPiyush07/glide/labels/good%20first%20issue). Security reports: [`SECURITY.md`](SECURITY.md).

## License

MIT — see [`LICENSE`](LICENSE). Third-party components in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
