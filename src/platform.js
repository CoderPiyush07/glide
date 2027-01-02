// Platform capabilities (Linux spike, steps 1-2).
//
// Glide grew up on Windows: native DXGI capture, koffi/Win32 click
// detection + capture exclusion, WASAPI loopback system audio, the
// DeepFilterNet Windows binary and the NSIS auto-updater are all
// Windows-only. This module is the single place that says what each
// platform/session can do, so main/renderer branch on capabilities
// instead of scattering process.platform checks (and so the audit in
// docs/linux-spike.md has code to point at).
//
// Linux step 2: recording via Chromium capture — xdg-desktop-portal
// + PipeWire picker on Wayland, desktopCapturer source grid on X11.
// Single-cursor always (real cursor in frame, Glide draws no second
// cursor). Cursor position polling works on X11; clicks there need
// the optional `xinput` tool; Wayland blocks global cursor/click
// reads by design, so tracking is honestly unavailable there and
// zooms are manual. Nothing here changes Windows behaviour.
'use strict';

const RECORDING_STUB_MESSAGE =
  'Recording is not available on this platform yet. ' +
  'Import a video, edit, caption and export work now.';
const VOICE_CLEANUP_MESSAGE =
  'Voice Cleanup is not available on this platform yet.';
const UPDATE_MANUAL_MESSAGE =
  'Linux beta updates are manual — Glide checks GitHub and links you to ' +
  'the release page; it never installs anything itself.';
const LINUX_BETA_LABEL = 'Linux beta';
const WAYLAND_RECORD_MESSAGE =
  'On Wayland, your system shows the screen/window picker when you start — ' +
  'Glide cannot list sources itself. The real cursor is recorded (Glide draws ' +
  'no second cursor). Wayland blocks global cursor/click tracking, so ' +
  'auto-zoom from clicks is unavailable here; add zooms manually on the timeline.';
const X11_RECORD_MESSAGE =
  'Pick a screen or window. The real cursor is recorded (Glide draws no ' +
  'second cursor). Cursor position is tracked for auto-zoom; click tracking ' +
  'needs the xinput tool, otherwise zooms are guessed from cursor pauses.';

// Linux session type from environment. Wayland wins when both are set
// (XWayland apps see DISPLAY too, but capture/cursor rules are Wayland's).
function linuxSession(env) {
  const e = env || {};
  if (e.WAYLAND_DISPLAY || e.XDG_SESSION_TYPE === 'wayland') return 'wayland';
  if (e.DISPLAY || e.XDG_SESSION_TYPE === 'x11') return 'x11';
  return 'unknown';
}

function capabilities(platform, env) {
  const p = typeof platform === 'string' && platform ? platform : process.platform;
  if (p === 'win32') {
    return {
      platform: p,
      session: 'windows',
      isWindows: true,
      isLinux: false,
      // 'native' = DXGI helper + Chromium fallback.
      recording: 'native',
      nativeCapture: true,
      cursorTracking: 'position',
      clickDetection: 'koffi',
      captureExclusion: true,
      overlay: 'pill',
      systemAudioLoopback: true,
      systemAudio: 'loopback',
      voiceCleanup: true,
      autoUpdate: 'installer',
      beta: false,
      fileAssociation: 'installer',
    };
  }
  if (p === 'linux') {
    const session = linuxSession(env || process.env);
    const wayland = session === 'wayland';
    return {
      platform: p,
      session,
      isWindows: false,
      isLinux: true,
      // 'portal' = system picker (Wayland); 'chromium' = source grid (X11,
      // and unknown sessions attempt the X11 path and fail honestly).
      recording: wayland ? 'portal' : 'chromium',
      nativeCapture: false,
      cursorTracking: wayland ? 'unavailable' : 'position',
      // X11 clicks come from the optional xinput subprocess at runtime;
      // main reports 'xinput' or 'position-only' per recording.
      clickDetection: wayland ? 'unavailable' : 'xinput-optional',
      captureExclusion: false,
      // No capture exclusion on Linux: the pill would appear in the
      // recording, so it stays hidden; stop from Glide or Ctrl+Shift+S
      // (global shortcuts may not fire on Wayland compositors).
      overlay: 'hidden',
      systemAudioLoopback: false,
      // PipeWire/Pulse monitor sources show up as input devices on many
      // systems; renderer picks one if present, else says so plainly.
      systemAudio: 'monitor-device',
      voiceCleanup: true,
      autoUpdate: 'check-only',
      beta: true,
      fileAssociation: 'desktop-entry-pending',
    };
  }
  return {
    platform: p,
    session: 'unknown',
    isWindows: false,
    isLinux: false,
    recording: 'stubbed',
    nativeCapture: false,
    cursorTracking: 'unavailable',
    clickDetection: 'unavailable',
    captureExclusion: false,
    overlay: 'hidden',
    systemAudioLoopback: false,
    systemAudio: 'none',
    voiceCleanup: false,
    autoUpdate: 'manual',
    beta: false,
    fileAssociation: 'none',
  };
}

// Pick a PipeWire/Pulse monitor source from enumerateDevices() output.
// Labels are empty until mic permission is granted; callers enumerate
// after opening the mic. Returns the device or null — never guesses a
// plain microphone as system audio.
function pickMonitorDevice(devices) {
  const inputs = (devices || []).filter((d) => d && d.kind === 'audioinput');
  return inputs.find((d) => /monitor/i.test(d.label || '')) || null;
}

module.exports = {
  capabilities,
  linuxSession,
  pickMonitorDevice,
  RECORDING_STUB_MESSAGE,
  VOICE_CLEANUP_MESSAGE,
  UPDATE_MANUAL_MESSAGE,
  LINUX_BETA_LABEL,
  WAYLAND_RECORD_MESSAGE,
  X11_RECORD_MESSAGE,
};
