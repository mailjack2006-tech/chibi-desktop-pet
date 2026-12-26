const { contextBridge, ipcRenderer, webUtils } = require('electron');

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

contextBridge.exposeInMainWorld('controlAPI', {
  qcEnabled,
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
  deleteCharacter: (charId) => ipcRenderer.invoke('control:delete-character', String(charId || '')),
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

  // Auto-updater (GitHub Releases patch check & apply)
  checkForUpdates: () => ipcRenderer.invoke('control:check-updates'),
  installUpdate: () => ipcRenderer.invoke('control:install-update'),
  relaunchApp: () => ipcRenderer.invoke('control:relaunch-app'),
  openReleasePage: () => ipcRenderer.invoke('control:open-release-page'),

  // Customizable Global Shortcuts (P-03) & Unified 30s Diagnostics / Sanitized Copy (P-10 + P-16)
  updateShortcuts: (payload) => ipcRenderer.invoke('control:update-shortcuts', payload),
  startDiagRecording: () => ipcRenderer.invoke('control:diag-start'),
  stopDiagRecording: () => ipcRenderer.invoke('control:diag-stop'),
  copyDiagSummary: () => ipcRenderer.invoke('control:diag-copy'),

  onStateSync: (cb) => subscribe('control:state-sync', cb),
  onSetTab: (cb) => subscribe('control:set-tab', cb),
  onUpdateState: (cb) => subscribe('control:update-state', cb),

  // i18n
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  setLanguage: (lang) => ipcRenderer.invoke('i18n:set-language', String(lang || 'auto')),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
