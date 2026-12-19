const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snipAPI', {
  onInit: (cb) => ipcRenderer.on('snip:init', (_e, data) => cb(data)),
  complete: (payload) => ipcRenderer.send('snip:complete', payload),
  cancel: () => ipcRenderer.send('snip:cancel'),
});
