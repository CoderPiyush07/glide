<div align="center">

<img src="docs/assets/banner.png" alt="Glide — Record. Glide zooms. You just post. Free open-source screen recorder and editor for Windows creators" width="100%">

<br>

[![Latest release](https://img.shields.io/github/v/release/CoderPiyush07/glide?style=for-the-badge&label=version&color=7c3aed&labelColor=111111)](https://github.com/CoderPiyush07/glide/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/CoderPiyush07/glide/total?style=for-the-badge&label=downloads&color=7c3aed&labelColor=111111)](https://github.com/CoderPiyush07/glide/releases)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%2064--bit-111111?style=for-the-badge&labelColor=111111&color=7c3aed)](#install)
[![Free](https://img.shields.io/badge/free-no%20account-111111?style=for-the-badge&labelColor=111111&color=7c3aed)](#install)

### You recorded the tutorial. Why does it still look like a screen recording?

**Glide** is a free, open-source screen recorder + editor for Windows creators. It captures your screen without the real cursor, zooms smoothly on your clicks, captions your voice — even Hinglish — and exports a reel-ready video. You just post.

<br>

[![Download for Windows](https://img.shields.io/badge/⬇%20Download%20for%20Windows-7c3aed?style=for-the-badge&labelColor=7c3aed&color=7c3aed)](https://github.com/CoderPiyush07/glide/releases/latest)
[![GitHub](https://img.shields.io/badge/Open%20source-MIT-111111?style=for-the-badge&labelColor=111111&color=222222)](LICENSE)

<sub>Windows 10/11 · 64-bit · free · no account · no watermark · works offline</sub>

</div>

<br>

<img src="docs/assets/editor.jpg" alt="Glide editor — auto-zoom timeline, wallpaper frame, face bubble and caption pill" width="100%">

---

## Features

### 🎯 Auto-zoom + smooth cursor

Nobody can see where you clicked. Glide makes sure they can.

Native capture records your screen **without the real cursor** and logs every click. Glide redraws a smoothed cursor and spring-zooms into each click, then back out. Every zoom is a block on the timeline — drag it, resize it, change its strength, or delete it. Window recordings use single-cursor mode, so you never get two cursors.

### 💬 Hinglish captions — on-device Whisper

Your viewers watch on mute. Your captions shouldn't need a subscription.

Glide transcribes your voice with **Whisper running fully on your PC** — CPU or GPU, Hindi/Hinglish included, word-level timing so lines land with your voice. Style them, drag them anywhere, edit any line. First use downloads the model you pick (Tiny ~42 MB to Medium ~740 MB+); after that everything works offline. No model is 100% accurate, so every line stays editable.

### 🎙️ Voiceover + music ducking

One take is never enough. Record in pieces.

Record **multiple voiceover segments** right over the playing video, each draggable, trimmable and deletable — captions regenerate from your voiceover automatically. Add background music and Glide **ducks it under your voice** with fades and looping, so you never fight the track.

### ✂️ A real timeline

Split the clip. Delete the boring part. Duplicate the good part.

Clip segments, zooms, speed, camera, annotations, music and voiceover are all blocks you can **drag, resize, split, duplicate and delete** — with live dragging, snapping, and your own extra tracks. Clip speed and speed segments are labelled buttons, not hidden gestures. Projects autosave, and `.glide` files open on double-click.

### 🖍️ Annotations

Point at the thing. Blur the thing you shouldn't have shown.

**Text, arrows and blur/mosaic privacy masks**, added at the playhead and edited on the timeline like everything else. Drag them in the preview, resize from the corners, set exact start/end times.

### 🎬 Presets + reel-ready export

Record once. Post everywhere.

**Reel 9:16, Tutorial 16:9 and Minimal** style presets — or save your own look as the default for every new recording. Export **16:9 / 9:16 / 1:1**, 720p to source, 24/30/60 fps, MP4 or GIF, straight to `Videos/Glide Exports`. Optional webcam bubble, draggable anywhere, off unless you turn it on.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/captions.jpg" alt="On-device Hinglish captions in Glide" width="100%">
      <br><sub><b>Captions</b> — Whisper on your PC, Hinglish included</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/voiceover.jpg" alt="Multiple voiceover segments with music ducking in Glide" width="100%">
      <br><sub><b>Voiceover</b> — record in pieces, music ducks under you</sub>
    </td>
  </tr>
</table>

---

## Install

1. **[Download Glide from GitHub Releases](https://github.com/CoderPiyush07/glide/releases/latest)** — `Glide-Setup-<version>.exe` is recommended. A portable zip is there too if you don't want to install.
2. Run it. It installs for your Windows user only — no admin needed — and adds Start Menu shortcuts plus the `.glide` file association.
3. Hit **Record**, pick a screen or window, and talk. That's it.

> **SmartScreen warning?** The installer isn't code-signed yet, so Windows may warn on first run. Click **More info → Run anyway**. Only download Glide from this repo's releases.

Uninstalling deletes downloaded caption models and app data by default; your projects and exports in `Videos` are kept unless you tick that box.

---

## Shortcuts

| Shortcut | What it does | Where |
|---|---|---|
| `Ctrl+Shift+S` | Stop recording | Anywhere |
| `Ctrl+Shift+P` | Pause / resume recording | Anywhere |
| `Ctrl+K` | Split clip at playhead | In the editor |
| `Ctrl+D` | Duplicate selected block | In the editor |
| `Delete` | Delete selected block | In the editor |
| `Space` | Play / pause | In the editor |
| `L` | Loop playback | In the editor |
| `F` | Fullscreen preview | In the editor |
| `?` | Show all shortcuts | In the editor |

---

## Privacy

Offline by default — recording, editing, captions and export never upload anything. No account, no telemetry, no watermark. The only download is the optional Whisper caption model on first use, cached on your PC; after that, Glide works fully offline.

---

## FAQ

<details>
<summary><b>Is Glide really free?</b></summary>
<br>
Yes — free and open source under the MIT license, no account, no watermark, no subscription. If it saves you time, starring the repo helps other creators find it.
</details>

<details>
<summary><b>Why are there two cursors in other recorders — and not in Glide?</b></summary>
<br>
Most recorders bake the real Windows cursor into the video, then draw a second smoothed one on top. Glide's native capture records the screen without the cursor and logs its position separately, so only the smoothed cursor is drawn. Window recordings use single-cursor mode instead of drawing a second one.
</details>

<details>
<summary><b>Are the captions 100% accurate?</b></summary>
<br>
No speech model is, especially with Hinglish, names and fast code-switching. Glide uses word-level timing, a Hinglish prompt and your custom vocabulary to get close, marks uncertain lines, and keeps every line editable. Bigger models (Small/Medium) are more accurate; Base is the balanced default.
</details>

<details>
<summary><b>Does it work without a GPU?</b></summary>
<br>
Yes. Captions run on CPU too — Base is faster than realtime on a normal PC. A modest GPU makes Small/Medium practical. Recording and editing don't need a GPU at all.
</details>

<details>
<summary><b>What are the limits right now?</b></summary>
<br>
Windows only, export renders in realtime, and native cursor-free capture is primary-display — other displays and single windows use single-cursor mode. Glide is new and moving fast; issues and PRs are welcome.
</details>

<details>
<summary><b>Where do my videos and projects go?</b></summary>
<br>
Exports land in <code>Videos/Glide Exports</code>, projects in <code>Videos/Glide Projects</code> as <code>.glide</code> files that open on double-click. Uninstalling removes caption models and app data, and keeps your projects/exports unless you choose otherwise.
</details>

---

<div align="center">

**[Download Glide](https://github.com/CoderPiyush07/glide/releases/latest)** · [Releases](https://github.com/CoderPiyush07/glide/releases) · [Contributing](CONTRIBUTING.md) · [Good first issues](https://github.com/CoderPiyush07/glide/labels/good%20first%20issue)

<sub>Made by Piyush for creators who'd rather post the video than edit it for an hour. MIT licensed.</sub>

</div>
