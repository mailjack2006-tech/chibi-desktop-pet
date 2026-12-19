const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('todoAPI', {
  getInit: () => ipcRenderer.invoke('todo:get-init'),
  saveTodos: (todos) => ipcRenderer.send('pet:todos-save', todos),
  copyClip: (text) => ipcRenderer.send('todo:copy-clip', String(text || '')),
  clearClips: () => ipcRenderer.send('todo:clear-clips'),
  setClipboardPaused: (paused) => ipcRenderer.send('todo:set-clipboard-paused', Boolean(paused)),
  celebrate: () => ipcRenderer.send('todo:celebrate'),
  close: () => ipcRenderer.send('todo:close'),
  onSync: (cb) => ipcRenderer.on('todo:sync', (_e, todos) => cb(todos)),
  onClipboardSync: (cb) => ipcRenderer.on('todo:clipboard-sync', (_e, clips) => cb(clips)),
  onSetTab: (cb) => ipcRenderer.on('todo:set-tab', (_e, tab) => cb(tab)),
  onThemeSync: (cb) => ipcRenderer.on('todo:theme-sync', (_e, theme) => cb(theme)),
  onVitals: (cb) => ipcRenderer.on('pet:vitals-update', (_e, vitals) => cb(vitals)),
  onFocusInput: (cb) => ipcRenderer.on('todo:focus-input', () => cb()),
});
