const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  getInit: () => ipcRenderer.invoke('pet:get-init'),
  setIgnoreMouse: (ignore) => ipcRenderer.send('pet:set-ignore-mouse', Boolean(ignore)),
  setDragging: (dragging) => ipcRenderer.send('pet:set-dragging', Boolean(dragging)),
  notifyPosture: (posture) => ipcRenderer.send('pet:posture-changed', posture),
  notifyPosition: (xRatio) => ipcRenderer.send('pet:position-changed', xRatio),
  showContextMenu: () => ipcRenderer.send('pet:show-context-menu'),
  sendMediaCmd: (cmd) => ipcRenderer.send('pet:media-cmd', String(cmd || '')),
  toggleMusicBeat: (enabled) => ipcRenderer.send('pet:music-beat-toggle', Boolean(enabled)),
  dismissWelcome: () => ipcRenderer.send('pet:welcome-dismissed'),
  notifyPomodoroState: (state) => ipcRenderer.send('pet:pomodoro-state', state),
  openPluginUrl: (url) => ipcRenderer.send('pet:open-plugin-url', String(url || '')),
  onState: (callback) => {
    ipcRenderer.on('pet:state', (_event, state) => callback(state));
  },
  onWorkAreaChanged: (callback) => {
    ipcRenderer.on('pet:workarea-changed', (_event, area) => callback(area));
  },
  onResetPosition: (callback) => {
    ipcRenderer.on('pet:reset-position', () => callback());
  },
  onResetPointer: (callback) => {
    ipcRenderer.on('pet:reset-pointer', () => callback());
  },
  onGlobalCursor: (callback) => {
    ipcRenderer.on('pet:global-cursor', (_event, pos) => callback(pos));
  },
  onMediaUpdate: (callback) => {
    ipcRenderer.on('pet:media-update', (_event, media) => callback(media));
  },
  onLyricsUpdate: (callback) => {
    ipcRenderer.on('pet:lyrics-update', (_event, payload) => callback(payload));
  },
  onPomodoroCmd: (callback) => {
    ipcRenderer.on('pet:pomodoro-cmd', (_event, cmd) => callback(cmd));
  },
  onSedentaryNudge: (callback) => {
    ipcRenderer.on('pet:sedentary-nudge', (_event, data) => callback(data));
  },
  onCelebrate: (callback) => {
    ipcRenderer.on('pet:celebrate', () => callback());
  },
  onCharacterChanged: (callback) => {
    ipcRenderer.on('pet:character-changed', (_event, pack) => callback(pack));
  },
  onEcoPause: (callback) => {
    ipcRenderer.on('pet:eco-pause', (_event, paused) => callback(Boolean(paused)));
  },
  onPreviewWidget: (callback) => {
    ipcRenderer.on('pet:preview-widget', (_event, kind) => callback(kind));
  },
  onShowWelcome: (callback) => {
    ipcRenderer.on('pet:show-welcome', () => callback());
  },
  onToast: (callback) => {
    ipcRenderer.on('pet:toast', (_event, text) => callback(text));
  },
  onAiEmotion: (callback) => {
    ipcRenderer.on('pet:ai-emotion', (_event, emotion) => callback(emotion));
  },
  onPluginsUpdate: (callback) => {
    ipcRenderer.on('pet:plugins-update', (_event, widgets) => callback(widgets));
  },
  onDialoguesUpdate: (callback) => {
    ipcRenderer.on('pet:dialogues-update', (_event, dlg) => callback(dlg));
  },
});
