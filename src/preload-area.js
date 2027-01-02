// Area selector preload: least privilege — confirm/cancel only.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('glideArea', {
  confirm: (rect) => ipcRenderer.send('glide:area-confirm', rect),
  cancel: () => ipcRenderer.send('glide:area-cancel'),
});
