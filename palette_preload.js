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

contextBridge.exposeInMainWorld('paletteAPI', {
  qcEnabled,
  getInit: () => ipcRenderer.invoke('palette:get-init'),
  execute: (id) => ipcRenderer.invoke('palette:execute', { id: String(id || '') }),
  close: () => ipcRenderer.send('palette:close'),
  onOpen: (cb) => subscribe('palette:open', cb),
  onThemeSync: (cb) => subscribe('palette:theme-sync', cb),
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
