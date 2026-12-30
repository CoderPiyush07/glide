// Recording-overlay preload (v0.16.1): least privilege. The overlay pill
// can only stop/pause the recording and receive its timer state — no file,
// project, model or window APIs. Main also checks the sender is the
// overlay window's main frame before honouring stop/pause.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('glideAPI', {
  overlayStop: () => ipcRenderer.send('glide:overlay-stop'),
  overlayPause: () => ipcRenderer.send('glide:overlay-pause'),
  onOverlayState: (cb) => ipcRenderer.on('glide:overlay-state', (_e, st) => cb(st)),
});
