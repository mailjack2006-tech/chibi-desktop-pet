const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studioAPI', {
  exportPack: (payload) => ipcRenderer.invoke('studio:export-pack', payload),
  exportChibiPack: (id) => ipcRenderer.invoke('control:export-chibipack', String(id || '')),
  listPacks: () => ipcRenderer.invoke('studio:list-packs'),
  getPack: (id) => ipcRenderer.invoke('studio:get-pack', String(id || '')),
  deletePack: (id) => ipcRenderer.invoke('studio:delete-pack', String(id || '')),
  getTheme: () => ipcRenderer.invoke('studio:get-theme'),
  winAction: (act) => ipcRenderer.send('studio:win-action', act),
  onThemeSync: (cb) => ipcRenderer.on('studio:theme-sync', (_e, theme) => cb(theme)),
});
