// Platform capabilities (Linux spike, step 1).
//
// Glide grew up on Windows: native DXGI capture, koffi/Win32 click
// detection + capture exclusion, WASAPI loopback system audio, the
// DeepFilterNet Windows binary and the NSIS auto-updater are all
// Windows-only today. This module is the single place that says what
// each platform can do, so main/renderer branch on capabilities
// instead of scattering process.platform checks (and so the audit in
// docs/linux-spike.md has code to point at).
//
// Linux spike state: editor/import/captions/export run; recording is
// stubbed until step 2 (xdg-desktop-portal + PipeWire capture, cursor
// and click tracking). Nothing here changes Windows behaviour.
'use strict';

const RECORDING_STUB_MESSAGE =
  'Recording on Linux is not wired up yet — this Linux build is an editor spike. ' +
  'Import a video, edit, caption and export work now; screen capture arrives with the PipeWire portal step.';
const VOICE_CLEANUP_MESSAGE =
  'Voice Cleanup is Windows-only for now — the Linux DeepFilterNet binary is not wired up yet.';
const UPDATE_MANUAL_MESSAGE =
  'Auto-update is Windows-only for now — get Linux builds from the GitHub releases page.';

function capabilities(platform) {
  const p = typeof platform === 'string' && platform ? platform : process.platform;
  if (p === 'win32') {
    return {
      platform: p,
      isWindows: true,
      isLinux: false,
      // 'native' = DXGI helper + Chromium fallback; 'stubbed' = spike.
      recording: 'native',
      nativeCapture: true,
      clickDetection: 'koffi',
      captureExclusion: true,
      systemAudioLoopback: true,
      voiceCleanup: true,
      autoUpdate: 'installer',
      fileAssociation: 'installer',
    };
  }
  return {
    platform: p,
    isWindows: false,
    isLinux: p === 'linux',
    recording: 'stubbed',
    nativeCapture: false,
    clickDetection: 'unavailable',
    captureExclusion: false,
    systemAudioLoopback: false,
    voiceCleanup: false,
    autoUpdate: 'manual',
    fileAssociation: p === 'linux' ? 'desktop-entry-pending' : 'none',
  };
}

module.exports = {
  capabilities,
  RECORDING_STUB_MESSAGE,
  VOICE_CLEANUP_MESSAGE,
  UPDATE_MANUAL_MESSAGE,
};
