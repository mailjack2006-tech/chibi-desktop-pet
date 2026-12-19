const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('controlAPI', {
  getAll: () => ipcRenderer.invoke('control:get-all'),
  updateState: (patch) => ipcRenderer.invoke('control:update-state', patch),
  runAction: (payload) => ipcRenderer.invoke('control:action', payload),
  winAction: (act) => ipcRenderer.send('control:win-action', act),

  // .chibipack one-click installer/exporter & per-character dialogues.json
  getPathForFile: (file) => {
    try {
      return webUtils && typeof webUtils.getPathForFile === 'function' ? webUtils.getPathForFile(file) : (file && file.path) || '';
    } catch (_) {
      return '';
    }
  },
  installChibiPack: (filePath) => ipcRenderer.invoke('control:install-chibipack', { filePath: filePath || '' }),
  exportChibiPack: (charId) => ipcRenderer.invoke('control:export-chibipack', String(charId || '')),
  getDialogues: (charId) => ipcRenderer.invoke('control:get-dialogues', String(charId || '')),
  saveDialogues: (id, dialogues) => ipcRenderer.invoke('control:save-dialogues', { id: String(id || ''), dialogues }),

  // Modular Plugin System
  togglePlugin: (id, enabled) => ipcRenderer.invoke('control:toggle-plugin', { id: String(id || ''), enabled: Boolean(enabled) }),
  savePluginConfig: (id, config) => ipcRenderer.invoke('control:save-plugin-config', { id: String(id || ''), config }),

  // Reuse verified AI config & security IPC handlers directly
  saveAiConfig: (cfg) => ipcRenderer.invoke('chat:save-config', cfg),
  reencryptKey: () => ipcRenderer.invoke('chat:reencrypt-key'),
  testConnection: (draftCfg) => ipcRenderer.invoke('chat:test-connection', draftCfg),
  listModels: (draftCfg) => ipcRenderer.invoke('chat:list-models', draftCfg),
  readClipboard: () => ipcRenderer.invoke('chat:read-clipboard'),

  onStateSync: (cb) => ipcRenderer.on('control:state-sync', (_e, data) => cb(data)),
  onSetTab: (cb) => ipcRenderer.on('control:set-tab', (_e, tab) => cb(tab)),
});
