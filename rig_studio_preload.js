const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const qcEnabled = Boolean(
  (process && process.env && process.env.CHIBI_QC === '1') ||
    (process && Array.isArray(process.argv) && process.argv.includes('--chibi-qc'))
);

contextBridge.exposeInMainWorld('studioAPI', {
  qcEnabled,
  exportPack: (payload) => ipcRenderer.invoke('studio:export-pack', payload),
  exportChibiPack: (id) => ipcRenderer.invoke('control:export-chibipack', String(id || '')),
  listPacks: () => ipcRenderer.invoke('studio:list-packs'),
  getPack: (id) => ipcRenderer.invoke('studio:get-pack', String(id || '')),
  deletePack: (id) => ipcRenderer.invoke('studio:delete-pack', String(id || '')),
  getTheme: () => ipcRenderer.invoke('studio:get-theme'),
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  winAction: (act) => ipcRenderer.send('studio:win-action', act),
  onThemeSync: (cb) => subscribe('studio:theme-sync', cb),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
