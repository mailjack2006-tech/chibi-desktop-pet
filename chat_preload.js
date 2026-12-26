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

contextBridge.exposeInMainWorld('chatAPI', {
  qcEnabled,
  getInit: () => ipcRenderer.invoke('chat:get-init'),
  saveConfig: (cfg) => ipcRenderer.invoke('chat:save-config', cfg),
  reencryptKey: () => ipcRenderer.invoke('chat:reencrypt-key'),
  testConnection: (cfg) => ipcRenderer.invoke('chat:test-connection', cfg),
  listModels: (cfg) => ipcRenderer.invoke('chat:list-models', cfg),
  readClipboard: () => ipcRenderer.invoke('chat:read-clipboard'),
  captureScreen: () => ipcRenderer.invoke('chat:capture-screen'),
  confirmAction: (id) => ipcRenderer.invoke('chat:confirm-action', String(id || '')),
  cancelAction: (id) => ipcRenderer.send('chat:cancel-action', String(id || '')),
  startSnip: () => ipcRenderer.send('snip:start'),
  openControlCenter: (tab) => ipcRenderer.send('chat:open-control', tab || 'appearance'),
  sendMessage: (payload) => ipcRenderer.send('chat:send', payload),
  abortStream: () => ipcRenderer.send('chat:abort'),
  clearHistory: () => ipcRenderer.send('chat:clear'),
  close: () => ipcRenderer.send('chat:close'),
  onStreamEvent: (cb) => subscribe('chat:stream-event', cb),
  onAttachSnip: (cb) => subscribe('chat:attach-snip', cb),
  onThemeSync: (cb) => subscribe('chat:theme-sync', cb),
  onConfigSync: (cb) => subscribe('chat:config-sync', cb),
  onContextSync: (cb) => subscribe('chat:context-sync', cb),
  onFocusInput: (cb) => subscribeNoArgs('chat:focus-input', cb),
  onSetTab: (cb) => subscribe('chat:set-tab', cb),
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
