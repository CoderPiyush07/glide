---
name: Linux beta test report
about: Report results from testing the Glide Linux beta AppImage
labels: linux-beta
---

**Glide version:**
**Distro + version:**
**Desktop (GNOME / KDE / other) + version:**
**Session type (Wayland / X11):**
**GPU:**

### Checklist — mark each pass / fail / not tried, with notes

- [ ] 1. Portal picker appears on Start (Wayland); cancelling records nothing; screen and window picks both record at a usable frame rate. (X11: source grid instead.)
- [ ] 2. Cursor appears exactly once in the recording; no second Glide-drawn cursor.
- [ ] 3. Stop from the Glide window works; note whether Ctrl+Shift+S fired.
- [ ] 4. Mic + webcam bubble record; system audio monitor device found (or the honest no-monitor note showed) on PipeWire/Pulse.
- [ ] 5. X11 only: source-grid thumbnails correct; auto-zoom lands near clicks, with and without `xinput` installed.
- [ ] 6. Wayland only: manual zooms work; the in-app copy about tracking limits is clear.
- [ ] 7. Voice Cleanup first-use download works and cleans a real voice clip.
- [ ] 8. AppImage launches without `--no-sandbox` on your distro; `.glide` double-click after desktop-entry install.
- [ ] 9. Export MP4/WebM/GIF play correctly; captions generate offline.

**Anything else (errors, status-line text, screenshots):**
