const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snipResultAPI', {
  onUpdate: (cb) => ipcRenderer.on('snip-res:update', (_e, data) => cb(data)),
  onThemeSync: (cb) => ipcRenderer.on('snip-res:theme-sync', (_e, theme) => cb(theme)),
  copyText: (text) => ipcRenderer.send('snip-res:copy', String(text || '')),
  askAi: (payload) => ipcRenderer.send('snip-res:ask-ai', payload),
  resnip: () => ipcRenderer.send('snip:start'),
  close: () => ipcRenderer.send('snip-res:close'),
});
