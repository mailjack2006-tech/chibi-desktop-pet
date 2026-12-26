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

contextBridge.exposeInMainWorld('snipResultAPI', {
  qcEnabled,
  onUpdate: (cb) => subscribe('snip-res:update', cb),
  onThemeSync: (cb) => subscribe('snip-res:theme-sync', cb),
  copyText: (text) => ipcRenderer.send('snip-res:copy', String(text || '')),
  retranslate: (payload) => ipcRenderer.invoke('snip-res:retranslate', payload),
  askAi: (payload) => ipcRenderer.send('snip-res:ask-ai', payload),
  resnip: () => ipcRenderer.send('snip:start'),
  close: () => ipcRenderer.send('snip-res:close'),
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
