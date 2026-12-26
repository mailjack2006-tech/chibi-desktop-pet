'use strict';

const {
  parseSafeHttpUrl,
  sanitizePluginAction,
  isActionAuthorizedInWidgets,
  isUrlAuthorizedInWidgets,
} = require('../plugins_loader');
const { SIZE_MAP, sanitizeDesktopLyrics } = require('../settings_store');
const { isFromWin } = require('../utils');

/**
 * Registers Pet Overlay and Todo / Clipboard IPC channels.
 * @param {import('./index').MainIpcContext} ctx
 */
function registerPetAndTodoIpc(ctx) {
  const {
    ipcMain,
    shell,
    t,
    petState,
    settingsStore,
    windowManager,
    mediaBridgeService,
    pluginManager,
    externalTodoAddedAt,
    lastPluginActionAt,
    qcEnabled,
    debugLogEnabled,
    getActiveCharacterPack,
    getActivePluginWidgetsAsync,
    incrementPluginBroadcastSeq,
    getPluginBroadcastSeq,
    getLastActivePluginWidgets,
    setLastActivePluginWidgets,
    getPomodoroState,
    setPomodoroState,
    isQuitting,
    refreshTrayMenu,
    buildContextMenu,
    buildControlCenterPayload,
  } = ctx;

  // --- Pet Overlay IPC ---
  ipcMain.on('pet:set-ignore-mouse', (event, ignore) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    windowManager.handleSetIgnoreMouse(ignore);
  });

  ipcMain.on('pet:debug-log', (event, line) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    windowManager.recordRendererDiag(line);
  });

  ipcMain.on('pet:set-dragging', (event, dragging) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    windowManager.handleSetDragging(dragging);
  });

  ipcMain.on('pet:posture-changed', (event, posture) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    if (posture === 'standing' || posture === 'sitting') {
      if (petState.posture !== posture) {
        petState.posture = posture;
        settingsStore.saveSettings();
        refreshTrayMenu();
        const controlCenterWindow = windowManager.getControlCenterWindow();
        if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
          controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
        }
      }
      windowManager.promoteAboveTaskbar();
    }
  });

  ipcMain.on('pet:position-changed', (event, xRatio) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    if (typeof xRatio === 'number' && Number.isFinite(xRatio)) {
      petState.xRatio = Math.max(0.03, Math.min(0.97, xRatio));
      settingsStore.saveSettings();
    }
  });

  ipcMain.on('pet:media-cmd', (event, cmd) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    mediaBridgeService.sendSmtcCommand(String(cmd || ''));
  });

  ipcMain.on('pet:open-plugin-url', (event, rawUrl) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    const url = String(rawUrl || '').trim();
    if (!url) return;
    if (url.length > 2048) {
      windowManager.sendPetToast(t('mainToast.pluginUrlInvalid'));
      return;
    }
    const safeUrl = parseSafeHttpUrl(url);
    if (!safeUrl) {
      windowManager.sendPetToast(t('mainToast.pluginUrlUnsupported'));
      return;
    }
    if (!isUrlAuthorizedInWidgets(getLastActivePluginWidgets(), safeUrl)) {
      windowManager.sendPetToast(t('mainToast.pluginUrlUnsupported'));
      return;
    }
    shell.openExternal(safeUrl).catch(() => {
      windowManager.sendPetToast(t('mainToast.pluginUrlOpenFailed'));
    });
  });

  // Safe declarative allowlisted pet actions invoked from plugin capsules (P-04)
  ipcMain.on('pet:run-plugin-action', (event, rawReq) => {
    const mainWindow = windowManager.getMainWindow();
    if (!isFromWin(event, mainWindow)) return;
    if (!rawReq || typeof rawReq !== 'object' || Array.isArray(rawReq)) return;

    const pluginId = typeof rawReq.pluginId === 'string' ? rawReq.pluginId.trim() : '';
    const pluginEntry = pluginId ? pluginManager.plugins.find((p) => p && p.id === pluginId) : null;
    if (!pluginEntry || !petState.enabledPlugins || !petState.enabledPlugins[pluginId] || pluginEntry.tripped) {
      windowManager.sendPetToast(t('mainToast.pluginActionUnsupported'));
      return;
    }

    const clean = sanitizePluginAction(rawReq, { requireLabel: false });
    if (!clean || !isActionAuthorizedInWidgets(getLastActivePluginWidgets(), pluginId, clean)) {
      windowManager.sendPetToast(t('mainToast.pluginActionUnsupported'));
      return;
    }

    const nowTs = Date.now();
    const prevTs = lastPluginActionAt.get(pluginId) || 0;
    if (nowTs - prevTs < 250) return;
    lastPluginActionAt.set(pluginId, nowTs);

    if (clean.action === 'start_pomodoro') {
      const { mode, minutes } = clean.payload;
      windowManager.sendPomodoroCmd(mode === 'break' ? 'start-break' : 'start', minutes);
      windowManager.sendPetToast(
        mode === 'break'
          ? t('mainToast.pluginActionPomoBreak', { minutes })
          : t('mainToast.pluginActionPomoStarted', { minutes })
      );
      return;
    }

    if (clean.action === 'open_chat') {
      const tab = clean.payload && clean.payload.tab === 'settings' ? 'settings' : 'chat';
      windowManager.showChatWindow(tab);
      return;
    }

    if (clean.action === 'add_todo') {
      const text = clean.payload && clean.payload.text ? clean.payload.text : '';
      if (!text) return;
      for (const [k, ts] of externalTodoAddedAt.entries()) {
        if (nowTs - ts > 10000) externalTodoAddedAt.delete(k);
      }
      if (petState.todos.length >= 30) petState.todos.shift();
      const newTodo = {
        id: `${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        done: false,
      };
      petState.todos.push(newTodo);
      externalTodoAddedAt.set(newTodo.id, nowTs);
      settingsStore.saveSettings(true);
      const todoWindow = windowManager.getTodoWindow();
      if (todoWindow && !todoWindow.isDestroyed()) {
        todoWindow.webContents.send('todo:sync', petState.todos);
      }
      windowManager.sendPetToast(t('mainToast.pluginActionTodoAdded', { text }));
      return;
    }

    if (clean.action === 'celebrate') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:celebrate');
      }
      if (clean.payload && clean.payload.message) {
        windowManager.sendPetToast(clean.payload.message);
      }
    }
  });

  ipcMain.on('pet:music-beat-toggle', (event, enabled) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    petState.musicBeatEnabled = Boolean(enabled);
    settingsStore.saveSettings();
    windowManager.broadcastState();
    refreshTrayMenu();
  });

  ipcMain.on('pet:desktop-lyrics-update', (event, patch) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    if (!patch || typeof patch !== 'object') return;
    if (patch.lyricOffsetEntry && typeof patch.lyricOffsetEntry === 'object') {
      settingsStore.setLyricOffsetEntry(patch.lyricOffsetEntry.trackKey, patch.lyricOffsetEntry.offset);
    }
    petState.desktopLyrics = sanitizeDesktopLyrics(patch, petState.desktopLyrics);
    settingsStore.saveSettings();
    if (petState.isHidden) {
      windowManager.syncHiddenLyricsOverlayState();
    }
    windowManager.broadcastState();
  });

  ipcMain.on('pet:pomodoro-state', (event, st) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    if (!st || typeof st !== 'object') return;
    const nextActive = Boolean(st.active);
    const nextPaused = Boolean(st.paused);
    const prev = getPomodoroState();
    if (nextActive !== prev.active || nextPaused !== prev.paused) {
      setPomodoroState({ active: nextActive, paused: nextPaused });
      refreshTrayMenu();
      const controlCenterWindow = windowManager.getControlCenterWindow();
      if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
        controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
      }
    }
  });

  ipcMain.on('pet:welcome-dismissed', (event) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return;
    petState.hasSeenWelcome = true;
    settingsStore.saveSettings(true);
  });

  ipcMain.on('pet:show-context-menu', (event) => {
    const mainWindow = windowManager.getMainWindow();
    if (!isFromWin(event, mainWindow)) return;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    windowManager.notifyRendererResetPointer();
    windowManager.setMenuOpen(true);
    try {
      const menu = buildContextMenu();
      menu.popup({
        callback: () => {
          windowManager.setMenuOpen(false);
          windowManager.notifyRendererResetPointer();
          windowManager.promoteAboveTaskbar();
          windowManager.forceCursorResync();
        },
      });
    } catch (_) {
      windowManager.setMenuOpen(false);
      windowManager.notifyRendererResetPointer();
      windowManager.promoteAboveTaskbar();
      windowManager.forceCursorResync();
    }
  });

  ipcMain.handle('pet:get-init', async (event) => {
    if (!isFromWin(event, windowManager.getMainWindow())) return null;
    const bounds = windowManager.getOverlayBounds();
    const activePack = getActiveCharacterPack();
    if (activePack && !activePack.capabilities.sitting && petState.posture === 'sitting') {
      petState.posture = 'standing';
    }
    const initSeq = incrementPluginBroadcastSeq();
    const activePlugins = await getActivePluginWidgetsAsync();
    if (initSeq === getPluginBroadcastSeq() && !isQuitting()) {
      setLastActivePluginWidgets(activePlugins);
    }
    return {
      width: bounds.width,
      height: bounds.height,
      taskbarTopY: bounds.taskbarTopY,
      scaleFactor: bounds.scaleFactor || 1,
      character: activePack,
      mode: petState.mode,
      posture: petState.posture,
      sizeKey: petState.sizeKey,
      displaySize: SIZE_MAP[petState.sizeKey],
      xRatio: petState.xRatio,
      autoLaunch: petState.autoLaunch,
      musicBarEnabled: petState.musicBarEnabled,
      lyricsEnabled: petState.lyricsEnabled,
      desktopLyrics: petState.desktopLyrics,
      lyricOffsets: petState.lyricOffsets,
      musicBeatEnabled: petState.musicBeatEnabled,
      singleImageMotion: petState.singleImageMotion,
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
      sfxEnabled: petState.sfxEnabled,
      hasSeenWelcome: petState.hasSeenWelcome,
      sedentaryEnabled: petState.sedentaryEnabled,
      ecoIdleFps: petState.ecoIdleFps,
      onBattery: typeof windowManager.isOnBattery === 'function' ? windowManager.isOnBattery() : false,
      lockShortcut:
        typeof windowManager.getFormattedShortcut === 'function'
          ? windowManager.getFormattedShortcut('lock', 'CommandOrControl+Alt+Shift+L')
          : 'Ctrl+Alt+Shift+L',
      clickThroughLock: petState.clickThroughLock,
      isHidden: petState.isHidden,
      plugins: activePlugins,
      qcEnabled,
      debugLogEnabled,
      diagRecording: windowManager.isDiagRecording(),
    };
  });

  // --- Todo & Clipboard IPC ---
  ipcMain.handle('todo:get-init', (event) => {
    if (!isFromWin(event, windowManager.getTodoWindow())) return null;
    return {
      todos: petState.todos,
      clips: windowManager.getClipboardHistory(),
      clipboardPaused: windowManager.isClipboardPaused(),
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
    };
  });

  ipcMain.on('todo:set-clipboard-paused', (event, paused) => {
    if (!isFromWin(event, windowManager.getTodoWindow())) return;
    windowManager.setClipboardPaused(paused);
  });

  ipcMain.on('pet:todos-save', (event, payload) => {
    const todoWindow = windowManager.getTodoWindow();
    if (!isFromWin(event, todoWindow)) return;
    if (settingsStore.applyTodosMutation(payload, externalTodoAddedAt)) {
      settingsStore.saveSettings();
      if (todoWindow && !todoWindow.isDestroyed()) {
        todoWindow.webContents.send('todo:sync', petState.todos);
      }
    }
  });

  ipcMain.on('todo:copy-clip', (event, text) => {
    if (!isFromWin(event, windowManager.getTodoWindow())) return;
    windowManager.copyClipboardText(text);
  });

  ipcMain.on('todo:clear-clips', (event) => {
    if (!isFromWin(event, windowManager.getTodoWindow())) return;
    windowManager.clearClipboardHistory();
  });

  ipcMain.on('todo:celebrate', (event) => {
    if (!isFromWin(event, windowManager.getTodoWindow())) return;
    const mainWindow = windowManager.getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:celebrate');
    }
  });

  ipcMain.on('todo:close', (event) => {
    if (!isFromWin(event, windowManager.getTodoWindow())) return;
    windowManager.hideTodoWindow();
  });
}

module.exports = { registerPetAndTodoIpc };
