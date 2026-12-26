const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld('snipAPI', {
  onInit: (cb) => subscribe('snip:init', cb),
  complete: (payload) => ipcRenderer.send('snip:complete', payload),
  cancel: () => ipcRenderer.send('snip:cancel'),
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
