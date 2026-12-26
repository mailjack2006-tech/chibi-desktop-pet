const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

function subscribeNoArgs(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = () => cb();
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const qcEnabled = Boolean(
  (process && process.env && process.env.CHIBI_QC === '1') ||
    (process && Array.isArray(process.argv) && process.argv.includes('--chibi-qc'))
);

contextBridge.exposeInMainWorld('todoAPI', {
  qcEnabled,
  getInit: () => ipcRenderer.invoke('todo:get-init'),
  saveTodos: (payload) => ipcRenderer.send('pet:todos-save', payload),
  copyClip: (text) => ipcRenderer.send('todo:copy-clip', String(text || '')),
  clearClips: () => ipcRenderer.send('todo:clear-clips'),
  setClipboardPaused: (paused) => ipcRenderer.send('todo:set-clipboard-paused', Boolean(paused)),
  celebrate: () => ipcRenderer.send('todo:celebrate'),
  close: () => ipcRenderer.send('todo:close'),
  onSync: (cb) => subscribe('todo:sync', cb),
  onClipboardSync: (cb) => subscribe('todo:clipboard-sync', cb),
  onSetTab: (cb) => subscribe('todo:set-tab', cb),
  onThemeSync: (cb) => subscribe('todo:theme-sync', cb),
  onVitals: (cb) => subscribe('pet:vitals-update', cb),
  onFocusInput: (cb) => subscribeNoArgs('todo:focus-input', cb),
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
