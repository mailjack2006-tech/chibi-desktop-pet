const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_event, data) => cb(data);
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

function subscribeMapped(channel, cb, mapFn) {
  if (typeof cb !== 'function') return () => {};
  const handler = (_event, data) => cb(mapFn(data));
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld('petAPI', {
  getInit: () => ipcRenderer.invoke('pet:get-init'),
  setIgnoreMouse: (ignore) => ipcRenderer.send('pet:set-ignore-mouse', Boolean(ignore)),
  setDragging: (dragging) => ipcRenderer.send('pet:set-dragging', Boolean(dragging)),
  notifyPosture: (posture) => ipcRenderer.send('pet:posture-changed', posture),
  notifyPosition: (xRatio) => ipcRenderer.send('pet:position-changed', xRatio),
  showContextMenu: () => ipcRenderer.send('pet:show-context-menu'),
  debugLog: (line) =>
    ipcRenderer.send(
      'pet:debug-log',
      String(line == null ? '' : line)
        .replace(/[\r\n\0]+/g, ' ')
        .slice(0, 2400)
    ),
  onDiagDumpRequest: (cb) => subscribe('pet:diag-dump-request', cb),
  onDiagRecording: (cb) => subscribe('pet:diag-recording', cb),
  sendMediaCmd: (cmd) => ipcRenderer.send('pet:media-cmd', String(cmd || '')),
  toggleMusicBeat: (enabled) => ipcRenderer.send('pet:music-beat-toggle', Boolean(enabled)),
  updateDesktopLyrics: (patch) =>
    ipcRenderer.send('pet:desktop-lyrics-update', patch && typeof patch === 'object' ? patch : {}),
  dismissWelcome: () => ipcRenderer.send('pet:welcome-dismissed'),
  notifyPomodoroState: (state) => ipcRenderer.send('pet:pomodoro-state', state),
  openPluginUrl: (url) => ipcRenderer.send('pet:open-plugin-url', String(url || '')),
  runPluginAction: (req) => ipcRenderer.send('pet:run-plugin-action', req && typeof req === 'object' ? req : {}),
  onState: (cb) => subscribe('pet:state', cb),
  onWorkAreaChanged: (cb) => subscribe('pet:workarea-changed', cb),
  onResetPosition: (cb) => subscribeNoArgs('pet:reset-position', cb),
  onResetPointer: (cb) => subscribeNoArgs('pet:reset-pointer', cb),
  onGlobalCursor: (cb) => subscribe('pet:global-cursor', cb),
  onMediaUpdate: (cb) => subscribe('pet:media-update', cb),
  onLyricsUpdate: (cb) => subscribe('pet:lyrics-update', cb),
  onPomodoroCmd: (cb) => subscribe('pet:pomodoro-cmd', cb),
  onSedentaryNudge: (cb) => subscribe('pet:sedentary-nudge', cb),
  onCelebrate: (cb) => subscribeNoArgs('pet:celebrate', cb),
  onCharacterChanged: (cb) => subscribe('pet:character-changed', cb),
  onEcoPause: (cb) => subscribeMapped('pet:eco-pause', cb, (paused) => Boolean(paused)),
  onPreviewWidget: (cb) => subscribe('pet:preview-widget', cb),
  onShowWelcome: (cb) => subscribeNoArgs('pet:show-welcome', cb),
  onToast: (cb) => subscribe('pet:toast', cb),
  onAiEmotion: (cb) => subscribe('pet:ai-emotion', cb),
  onPluginsUpdate: (cb) => subscribe('pet:plugins-update', cb),
  onDialoguesUpdate: (cb) => subscribe('pet:dialogues-update', cb),
  getI18nState: () => ipcRenderer.invoke('i18n:get-state'),
  onI18nChanged: (cb) => subscribe('i18n:changed', cb),
});
