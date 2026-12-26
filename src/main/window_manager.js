'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { hardenWindow } = require('./utils');
const { createClipboardHistory } = require('./clipboard_history');
const {
  SEDENTARY_THRESHOLD_SEC,
  SEDENTARY_IDLE_ACTIVE_CAP,
  SEDENTARY_BREAK_RESET_SEC,
  createSedentaryMonitor,
} = require('./sedentary_monitor');
const { createSystemVitals } = require('./system_vitals');
const {
  MAX_DEBUG_LINE_LEN,
  DIAG_RECORD_DURATION_MS,
  createDiagnosticsRecorder,
} = require('./diagnostics_recorder');

// Includes 10px transparent shadow gutter on all sides for crisp Win10 & Win11 rounded corners!
const WIN_GUTTER = 10;
const TODO_WIN_W = 306 + WIN_GUTTER * 2;
const TODO_WIN_H = 366 + WIN_GUTTER * 2;
const CHAT_WIN_W = 398 + WIN_GUTTER * 2;
const CHAT_WIN_H = 568 + WIN_GUTTER * 2;
const PALETTE_WIN_W = 560 + WIN_GUTTER * 2;
const PALETTE_WIN_H = 444 + WIN_GUTTER * 2;

const CURSOR_POLL_ACTIVE_MS = 16; // ~62.5Hz active interaction / motion
const CURSOR_POLL_TRANSITION_MS = 32; // ~31Hz smooth downshift step
const CURSOR_POLL_ECO_MS = 50; // ~20Hz stationary / battery / quiet mode
const CURSOR_POLL_INACTIVE_MS = 250; // hidden / suspended / fullscreen auto-hidden
const CURSOR_HEARTBEAT_MS = 120; // time-based hover/desync heartbeat regardless of poll rate

const I18N_PREHYDRATE_TIMEOUT_MS = 400;

async function waitForWindowI18nReady(win, timeoutMs = I18N_PREHYDRATE_TIMEOUT_MS) {
  if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) {
    return false;
  }
  const safeTimeout = Math.max(50, Math.min(2000, Number(timeoutMs) || I18N_PREHYDRATE_TIMEOUT_MS));
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const cleanupListeners = () => {
      try {
        if (!win.isDestroyed()) win.removeListener('closed', onDestroyed);
      } catch (_) {}
      try {
        if (win.webContents && !win.webContents.isDestroyed()) {
          win.webContents.removeListener('destroyed', onDestroyed);
        }
      } catch (_) {}
    };

    const finish = (ready) => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      cleanupListeners();
      resolve(Boolean(ready));
    };

    const onDestroyed = () => finish(false);

    timer = setTimeout(() => finish(false), safeTimeout);

    try {
      win.once('closed', onDestroyed);
      win.webContents.once('destroyed', onDestroyed);
    } catch (_) {}

    const script =
      `window.ChibiI18n && typeof window.ChibiI18n.whenReady === 'function' ? window.ChibiI18n.whenReady(${safeTimeout}) : true`;
    Promise.resolve()
      .then(() => win.webContents.executeJavaScript(script, false))
      .then((res) => finish(res !== false))
      .catch(() => finish(false));
  });
}

function createWindowManager(deps) {
  const {
    app,
    BrowserWindow,
    Menu,
    screen,
    powerMonitor,
    clipboard,
    platformAdapter,
    appDir,
    portableRoot = '',
    t,
    petState,
    sizeMap,
    getThemePayload,
    saveSettings,
    debugLogEnabled = false,
    getAppVersion = () => '2.0.0',
    getLocale = () => 'zh-HK',
    getActiveCharacterPack = () => null,
    getActiveShortcuts = () => ({}),
    onControlCenterClosedOrBlurred = () => {},
    getAiService = () => null,
    getAiContextSnapshot = () => ({}),
    getControlCenterPayload = () => ({}),
    getPalettePayload = () => ({ commands: [] }),
    isShortcutsRecordingPaused = () => false,
    getSnipWindow = () => null,
    getSnipResultWindow = () => null,
    isSnipOverlayActive = () => false,
    destroySnipWindow = () => {},
    destroySnipResultWindow = () => {},
    shouldRunBridge = () => false,
    startSmtcBridge = () => {},
    stopSmtcBridge = () => {},
    onPowerWakeMediaBridge = () => {},
    syncBridgeMonitorBounds = () => {},
    syncPluginRefreshTimer = () => {},
    stopPluginRefreshTimer = () => {},
    refreshTrayMenu = () => {},
    updateTrayTooltip = () => {},
    getFailedShortcuts = () => [],
    platform = process.platform,
    osModule = os,
    fsModule = fs,
  } = deps;

  let mainWindow = null;
  let todoWindow = null;
  let chatWindow = null;
  let rigStudioWindow = null;
  let controlCenterWindow = null;
  let paletteWindow = null;

  let paletteVisible = false;
  let paletteLoaded = false;
  let paletteShownAt = 0;
  let paletteDestroyTimer = null;

  let todoVisible = false;
  let todoLoaded = false;
  let todoPendingTab = 'todo';
  let todoLastToggleTime = 0;
  let todoDestroyTimer = null;
  let todoCustomPos = null;

  let chatVisible = false;
  let chatLoaded = false;
  let chatPendingTab = 'chat';
  let pendingChatSnip = null;
  let chatLastToggleTime = 0;
  let chatDestroyTimer = null;
  let chatCustomPos = null;

  let rigStudioLoaded = false;
  let rigStudioWantShow = false;
  let controlCenterLoaded = false;
  let controlCenterPendingTab = 'appearance';

  let isAutoHiddenByFullscreen = false;
  let fullscreenRestoreTimer = null;
  let shortcutWarningShown = false;

  let isIgnoringMouse = true;
  let isDragging = false;
  let isMenuOpen = false;
  let cursorTrackerTimer = null;
  let cursorPollingRunning = false;
  let zOrderTimer = null;
  let lastSentCursorX = -99999;
  let lastSentCursorY = -99999;
  let lastSentOverChild = false;
  let lastSentMainIgnoring = true;
  let lastPolledScreenX = -99999;
  let lastPolledScreenY = -99999;
  let lastCursorMovedAt = Date.now();
  let lastCursorHeartbeatAt = 0;
  let currentCursorPollMs = CURSOR_POLL_ACTIVE_MS;
  let cursorPollMode = 'active'; // 'active' | 'transition' | 'eco'

  function readBatteryPowerSafe() {
    try {
      if (powerMonitor && typeof powerMonitor.isOnBatteryPower === 'function') {
        return Boolean(powerMonitor.isOnBatteryPower());
      }
    } catch (_) {}
    return false;
  }
  // Initialized false before app.whenReady(); synced immediately in app.whenReady() via syncPowerSource()
  let isOnBattery = false;

  let lastDiagRejectAt = 0;
  let isSystemSuspended = false;
  let isScreenLocked = false;
  let systemPausedAt = 0;

  function getAllOpenWindows() {
    return [
      mainWindow,
      todoWindow,
      chatWindow,
      rigStudioWindow,
      controlCenterWindow,
      paletteWindow,
      getSnipWindow(),
      getSnipResultWindow(),
    ].filter((w) => w && !w.isDestroyed());
  }

  function isFromAnyAppWindow(event) {
    if (!event || !event.sender) return false;
    return getAllOpenWindows().some((w) => w.webContents === event.sender);
  }

  function updateAllWindowTitles() {
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.setTitle(t('window.controlCenterTitle'));
    }
    if (rigStudioWindow && !rigStudioWindow.isDestroyed()) {
      rigStudioWindow.setTitle(t('window.rigStudioTitle'));
    }
  }

  function isSystemInactive() {
    return isSystemSuspended || isScreenLocked;
  }

  function getMainDiagSummary() {
    const winInfo = (w, name) => {
      if (!w || w.isDestroyed()) return '';
      try {
        const b = w.getBounds();
        return `${name}(vis=${w.isVisible()},min=${w.isMinimized()},foc=${w.isFocused()},rect=${b.x},${b.y},${b.width}x${b.height})`;
      } catch (_) {
        return `${name}(err)`;
      }
    };
    const wins = [
      winInfo(chatWindow, 'chat'),
      winInfo(todoWindow, 'todo'),
      winInfo(getSnipWindow(), 'snip'),
      winInfo(getSnipResultWindow(), 'snipRes'),
      winInfo(rigStudioWindow, 'rig'),
      winInfo(controlCenterWindow, 'ctrl'),
      winInfo(paletteWindow, 'palette'),
    ]
      .filter(Boolean)
      .join(';');
    return (
      `main{ignoring:${isIgnoringMouse},dragging:${isDragging},lock:${petState.clickThroughLock},` +
      `hidden:${petState.isHidden},fsHidden:${isAutoHiddenByFullscreen},menu:${isMenuOpen},` +
      `snip:${isSnipOverlayActive()},timer:${Boolean(cursorPollingRunning)},pollMs:${currentCursorPollMs}(${cursorPollMode}),` +
      `battery:${isOnBattery},overChild:${lastSentOverChild},` +
      `cur:(${lastSentCursorX},${lastSentCursorY}),wins:[${wins}]}`
    );
  }

  // === Compose Extracted Monitoring & Diagnostics Sub-Services ===
  const clipboardService = createClipboardHistory({
    clipboard,
    isSystemInactive,
    isTodoVisible: () => todoVisible,
    getTodoWindow: () => todoWindow,
  });

  const sedentaryService = createSedentaryMonitor({
    powerMonitor,
    isActiveCheckAllowed: () =>
      Boolean(petState.sedentaryEnabled) &&
      !petState.isHidden &&
      !isAutoHiddenByFullscreen &&
      !isSystemInactive(),
    getMainWindow: () => mainWindow,
  });

  const vitalsService = createSystemVitals({
    osModule,
    isTodoVisible: () => todoVisible,
    getTodoWindow: () => todoWindow,
  });

  const diagService = createDiagnosticsRecorder({
    app,
    screen,
    osModule,
    fsModule,
    platform,
    appDir,
    portableRoot,
    debugLogEnabled,
    t,
    petState,
    getMainWindow: () => mainWindow,
    getMainDiagSummary,
    getAppVersion,
    getLocale,
    getActiveCharacterPack,
    getAiService,
    getActiveShortcuts,
    getFailedShortcuts,
    isAutoHiddenByFullscreen: () => isAutoHiddenByFullscreen,
    isOnBattery: () => isOnBattery,
    getCursorPollInfo: () => ({ pollMs: currentCursorPollMs, pollMode: cursorPollMode }),
    getClipboardHistoryCount: () => clipboardService.getHistory().length,
    copyClipboardText: (text) => clipboardService.copyText(text),
    onStateChanged: () => syncDisplaysToControlCenter(),
  });

  const {
    recordMainDiag,
    recordRendererDiag,
    writeDebugLog,
    requestDiagDump,
    getDiagState,
    startDiagRecording,
    stopDiagRecording,
    stopDiagRecordingForQuit,
    buildSanitizedDiagSummary,
    isDiagRecording,
  } = diagService;

  function rescheduleCursorPollNow() {
    if (!cursorPollingRunning) return;
    lastCursorMovedAt = Date.now();
    currentCursorPollMs = CURSOR_POLL_ACTIVE_MS;
    cursorPollMode = 'active';
    if (cursorTrackerTimer) {
      clearTimeout(cursorTrackerTimer);
      cursorTrackerTimer = null;
    }
    scheduleNextCursorPoll(CURSOR_POLL_ACTIVE_MS);
  }

  function forceCursorResync() {
    lastSentCursorX = -99999;
    lastSentCursorY = -99999;
    lastSentMainIgnoring = !isIgnoringMouse;
    rescheduleCursorPollNow();
  }

  function handlePowerSourceChanged(onBattery) {
    const next = Boolean(onBattery);
    if (next === isOnBattery) return;
    isOnBattery = next;
    recordMainDiag(`power-source(${isOnBattery ? 'battery' : 'ac'})`);
    broadcastState();
  }

  function syncPowerSource() {
    handlePowerSourceChanged(readBatteryPowerSafe());
    return isOnBattery;
  }

  function notifyRendererResetPointer() {
    isDragging = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('pet:reset-pointer');
      } catch (_) {}
    }
  }

  // === Display & Overlay Bounds ===
  function getTargetDisplay() {
    const displays = screen.getAllDisplays();
    if (displays.length === 0) return screen.getPrimaryDisplay();
    if (typeof petState.displayId === 'number' && Number.isFinite(petState.displayId)) {
      const byId = displays.findIndex((d) => d.id === petState.displayId);
      if (byId !== -1) {
        if (byId !== petState.displayIndex) petState.displayIndex = byId;
        return displays[byId];
      }
    }
    const idx = Math.max(0, Math.min(displays.length - 1, petState.displayIndex || 0));
    if (idx !== petState.displayIndex) petState.displayIndex = idx;
    petState.displayId = displays[idx].id;
    return displays[idx];
  }

  function getOverlayBounds() {
    const display = getTargetDisplay();
    const full = display.bounds;
    const wa = display.workArea;
    const width = Math.max(200, full.width - 1);
    const height = full.height;
    const taskbarTopY = Math.max(120, wa.y + wa.height - full.y);
    const scaleFactor =
      typeof display.scaleFactor === 'number' && Number.isFinite(display.scaleFactor) && display.scaleFactor > 0
        ? display.scaleFactor
        : 1;
    return {
      x: full.x,
      y: full.y,
      width,
      height,
      taskbarTopY,
      scaleFactor,
    };
  }

  function applyBoundsDpiSafe(win, targetBounds) {
    if (!win || win.isDestroyed() || !targetBounds) return;
    const next = {
      x: Math.round(targetBounds.x),
      y: Math.round(targetBounds.y),
      width: Math.round(targetBounds.width),
      height: Math.round(targetBounds.height),
    };
    const canToggleResizable =
      typeof win.isResizable === 'function' && typeof win.setResizable === 'function';
    const wasResizable = canToggleResizable ? win.isResizable() : true;
    try {
      if (canToggleResizable && !wasResizable) win.setResizable(true);
      win.setBounds(next);
      // Second pass avoids Electron/Windows cross-DPI scaling rounding drift on multi-monitor setups
      win.setBounds(next);
    } catch (_) {
      try {
        win.setBounds(next);
      } catch (_e) {}
    } finally {
      if (canToggleResizable && !wasResizable) {
        try {
          win.setResizable(false);
        } catch (_) {}
      }
    }
  }

  // Attach localized native Edit context menu (Cut/Copy/Paste/SelectAll) to any input-enabled window!
  function attachEditContextMenu(win) {
    if (!win || win.isDestroyed()) return;
    win.webContents.on('context-menu', (_event, params) => {
      const items = [];
      if (params.isEditable) {
        items.push(
          { label: t('menu.edit.paste'), role: 'paste', enabled: params.editFlags.canPaste },
          { label: t('menu.edit.copy'), role: 'copy', enabled: params.editFlags.canCopy },
          { label: t('menu.edit.cut'), role: 'cut', enabled: params.editFlags.canCut },
          { type: 'separator' },
          { label: t('menu.edit.selectAll'), role: 'selectAll', enabled: params.editFlags.canSelectAll }
        );
      } else if (params.selectionText && params.selectionText.trim()) {
        items.push({ label: t('menu.edit.copy'), role: 'copy' });
      }
      if (items.length > 0) {
        Menu.buildFromTemplate(items).popup({ window: win });
      }
    });
  }

  function attachPaletteShortcut(win) {
    if (!win || win.isDestroyed()) return;
    win.webContents.on('before-input-event', (event, input) => {
      if (!input || input.type !== 'keyDown') return;
      if (isShortcutsRecordingPaused()) return;
      const primaryMod = platform === 'darwin' ? input.meta && !input.control : input.control && !input.meta;
      if (primaryMod && !input.alt && !input.shift && String(input.key || '').toLowerCase() === 'k') {
        event.preventDefault();
        togglePaletteWindow();
      }
    });
  }

  // === Dedicated Lazy-Created True-Rounded Todo + Clipboard Floating Window ===
  function getTodoWindowBounds() {
    const bounds = getOverlayBounds();
    if (todoCustomPos) {
      const cx = Math.round(Math.max(bounds.x + 8, Math.min(bounds.x + bounds.width - TODO_WIN_W - 8, todoCustomPos.x)));
      const cy = Math.round(Math.max(bounds.y + 8, Math.min(bounds.y + bounds.height - TODO_WIN_H - 8, todoCustomPos.y)));
      return { x: cx, y: cy, width: TODO_WIN_W, height: TODO_WIN_H };
    }
    const petDisplaySize = sizeMap[petState.sizeKey] || 256;
    const cx = bounds.x + bounds.width * petState.xRatio;
    const halfPet = petDisplaySize * 0.46;
    const pad = 14;
    const placeLeft = petState.xRatio > 0.5;
    let tx = placeLeft ? cx - halfPet - TODO_WIN_W - 12 : cx + halfPet + 12;
    if (tx < bounds.x + pad) tx = cx + halfPet + 12;
    if (tx + TODO_WIN_W > bounds.x + bounds.width - pad) {
      tx = bounds.x + bounds.width - TODO_WIN_W - pad;
    }
    tx = Math.round(Math.max(bounds.x + pad, Math.min(bounds.x + bounds.width - TODO_WIN_W - pad, tx)));
    const ty = Math.round(Math.max(bounds.y + pad, bounds.y + bounds.taskbarTopY - TODO_WIN_H - 14));
    return { x: tx, y: ty, width: TODO_WIN_W, height: TODO_WIN_H };
  }

  function revealTodoWindow(win, tab) {
    if (!todoVisible || !win || win !== todoWindow || win.isDestroyed()) return;
    win.webContents.send('todo:sync', petState.todos);
    win.webContents.send('todo:clipboard-sync', clipboardService.getHistory());
    win.webContents.send('todo:theme-sync', getThemePayload());
    win.webContents.send('todo:set-tab', tab);
    win.show();
    win.focus();
    win.webContents.send('todo:focus-input');
    vitalsService.setPolling(true);
  }

  function ensureTodoWindow() {
    if (todoDestroyTimer) {
      clearTimeout(todoDestroyTimer);
      todoDestroyTimer = null;
    }
    if (todoWindow && !todoWindow.isDestroyed()) return todoWindow;
    const b = getTodoWindowBounds();
    todoLoaded = false;
    const win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      title: '',
      show: false,
      frame: false,
      transparent: true,
      roundedCorners: false,
      hasShadow: false,
      autoHideMenuBar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(appDir, 'todo_preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    todoWindow = win;
    win.removeMenu();
    hardenWindow(win);
    attachEditContextMenu(win);
    attachPaletteShortcut(win);
    platformAdapter.applyAlwaysOnTop(win, false);
    win.webContents.once('did-finish-load', async () => {
      if (win !== todoWindow || win.isDestroyed()) return;
      if (todoVisible) {
        win.webContents.send('todo:sync', petState.todos);
        win.webContents.send('todo:clipboard-sync', clipboardService.getHistory());
        win.webContents.send('todo:theme-sync', getThemePayload());
        win.webContents.send('todo:set-tab', todoPendingTab);
      }
      await waitForWindowI18nReady(win);
      if (win !== todoWindow || win.isDestroyed()) return;
      todoLoaded = true;
      if (todoVisible) {
        revealTodoWindow(win, todoPendingTab);
      }
    });
    win.loadFile(path.join(appDir, 'todo.html'));

    win.on('moved', () => {
      if (win === todoWindow && !win.isDestroyed() && win.isVisible()) {
        const bNow = win.getBounds();
        todoCustomPos = { x: bNow.x, y: bNow.y };
      }
    });

    win.on('closed', () => {
      if (todoWindow === win) {
        if (todoDestroyTimer) {
          clearTimeout(todoDestroyTimer);
          todoDestroyTimer = null;
        }
        todoVisible = false;
        todoLoaded = false;
        vitalsService.setPolling(false);
        todoWindow = null;
      }
    });

    return win;
  }

  function showTodoWindow(defaultTab = 'todo') {
    if (petState.isHidden) setPetHidden(false);
    todoPendingTab = defaultTab;
    const win = ensureTodoWindow();
    const b = getTodoWindowBounds();
    applyBoundsDpiSafe(win, b);
    todoVisible = true;
    todoLastToggleTime = Date.now();
    if (todoLoaded && !win.webContents.isLoading()) {
      revealTodoWindow(win, todoPendingTab);
    }
  }

  function hideTodoWindow(immediateDestroy = false) {
    todoVisible = false;
    if (isDragging) notifyRendererResetPointer();
    vitalsService.setPolling(false);
    if (todoDestroyTimer) {
      clearTimeout(todoDestroyTimer);
      todoDestroyTimer = null;
    }
    if (todoWindow && !todoWindow.isDestroyed()) {
      if (immediateDestroy) {
        todoLoaded = false;
        todoWindow.destroy();
        todoWindow = null;
      } else {
        if (todoWindow.isVisible()) todoWindow.hide();
        // Auto-release renderer RAM after 60s of inactivity
        todoDestroyTimer = setTimeout(() => {
          if (!todoVisible && todoWindow && !todoWindow.isDestroyed()) {
            todoLoaded = false;
            todoWindow.destroy();
            todoWindow = null;
          }
          todoDestroyTimer = null;
        }, 60000);
      }
    }
    forceCursorResync();
    promoteAboveTaskbar();
  }

  function toggleTodoWindow(tab = 'todo') {
    todoLastToggleTime = Date.now();
    if (todoVisible && todoWindow && !todoWindow.isDestroyed()) {
      hideTodoWindow();
    } else {
      showTodoWindow(tab);
    }
  }

  // === Dedicated Lazy-Created True-Rounded AI Chat + Settings Window ===
  function getChatWindowBounds() {
    const bounds = getOverlayBounds();
    if (chatCustomPos) {
      const cx = Math.round(Math.max(bounds.x + 8, Math.min(bounds.x + bounds.width - CHAT_WIN_W - 8, chatCustomPos.x)));
      const cy = Math.round(Math.max(bounds.y + 8, Math.min(bounds.y + bounds.height - CHAT_WIN_H - 8, chatCustomPos.y)));
      return { x: cx, y: cy, width: CHAT_WIN_W, height: CHAT_WIN_H };
    }
    const petDisplaySize = sizeMap[petState.sizeKey] || 256;
    const cx = bounds.x + bounds.width * petState.xRatio;
    const halfPet = petDisplaySize * 0.46;
    const pad = 14;
    const placeLeft = petState.xRatio > 0.5;
    let tx = placeLeft ? cx - halfPet - CHAT_WIN_W - 12 : cx + halfPet + 12;
    if (tx < bounds.x + pad) tx = cx + halfPet + 12;
    if (tx + CHAT_WIN_W > bounds.x + bounds.width - pad) {
      tx = bounds.x + bounds.width - CHAT_WIN_W - pad;
    }
    tx = Math.round(Math.max(bounds.x + pad, Math.min(bounds.x + bounds.width - CHAT_WIN_W - pad, tx)));
    const ty = Math.round(Math.max(bounds.y + pad, bounds.y + bounds.taskbarTopY - CHAT_WIN_H - 14));
    return { x: tx, y: ty, width: CHAT_WIN_W, height: CHAT_WIN_H };
  }

  function revealChatWindow(win, tab) {
    if (!chatVisible || !win || win !== chatWindow || win.isDestroyed()) return;
    win.webContents.send('chat:theme-sync', getThemePayload());
    win.webContents.send('chat:context-sync', getAiContextSnapshot());
    win.webContents.send('chat:set-tab', tab);
    win.show();
    win.focus();
    win.webContents.send('chat:focus-input');
    if (pendingChatSnip) {
      const snipPayload = pendingChatSnip;
      pendingChatSnip = null;
      win.webContents.send('chat:attach-snip', snipPayload);
    }
  }

  function ensureChatWindow() {
    if (chatDestroyTimer) {
      clearTimeout(chatDestroyTimer);
      chatDestroyTimer = null;
    }
    if (chatWindow && !chatWindow.isDestroyed()) return chatWindow;
    const b = getChatWindowBounds();
    chatLoaded = false;
    const win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      title: '',
      show: false,
      frame: false,
      transparent: true,
      roundedCorners: false,
      hasShadow: false,
      autoHideMenuBar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(appDir, 'chat_preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    chatWindow = win;
    win.removeMenu();
    hardenWindow(win);
    attachEditContextMenu(win);
    attachPaletteShortcut(win);
    platformAdapter.applyAlwaysOnTop(win, false);
    win.webContents.once('did-finish-load', async () => {
      if (win !== chatWindow || win.isDestroyed()) return;
      if (chatVisible) {
        win.webContents.send('chat:theme-sync', getThemePayload());
        win.webContents.send('chat:context-sync', getAiContextSnapshot());
        win.webContents.send('chat:set-tab', chatPendingTab);
      }
      await waitForWindowI18nReady(win);
      if (win !== chatWindow || win.isDestroyed()) return;
      chatLoaded = true;
      if (chatVisible) {
        revealChatWindow(win, chatPendingTab);
      }
    });
    win.loadFile(path.join(appDir, 'chat.html'));

    win.on('moved', () => {
      if (win === chatWindow && !win.isDestroyed() && win.isVisible()) {
        const bNow = win.getBounds();
        chatCustomPos = { x: bNow.x, y: bNow.y };
      }
    });

    win.on('closed', () => {
      if (chatWindow === win) {
        if (chatDestroyTimer) {
          clearTimeout(chatDestroyTimer);
          chatDestroyTimer = null;
        }
        pendingChatSnip = null;
        chatVisible = false;
        chatLoaded = false;
        chatWindow = null;
        const aiService = getAiService();
        if (aiService && typeof aiService.abortActive === 'function') {
          aiService.abortActive();
        }
      }
    });
    return win;
  }

  function showChatWindow(defaultTab = 'chat') {
    if (petState.isHidden) setPetHidden(false);
    if (todoVisible) hideTodoWindow();
    chatPendingTab = defaultTab;
    const win = ensureChatWindow();
    applyBoundsDpiSafe(win, getChatWindowBounds());
    chatVisible = true;
    chatLastToggleTime = Date.now();
    if (chatLoaded && !win.webContents.isLoading()) {
      revealChatWindow(win, chatPendingTab);
    }
  }

  function hideChatWindow(immediateDestroy = false) {
    chatVisible = false;
    if (isDragging) notifyRendererResetPointer();
    if (chatDestroyTimer) {
      clearTimeout(chatDestroyTimer);
      chatDestroyTimer = null;
    }
    const aiService = getAiService();
    if (chatWindow && !chatWindow.isDestroyed()) {
      if (immediateDestroy) {
        pendingChatSnip = null;
        chatLoaded = false;
        if (aiService) aiService.abortActive();
        chatWindow.destroy();
        chatWindow = null;
      } else {
        if (chatWindow.isVisible()) chatWindow.hide();
        chatDestroyTimer = setTimeout(() => {
          if (!chatVisible && chatWindow && !chatWindow.isDestroyed()) {
            pendingChatSnip = null;
            chatLoaded = false;
            const currentAi = getAiService();
            if (currentAi) currentAi.abortActive();
            chatWindow.destroy();
            chatWindow = null;
          }
          chatDestroyTimer = null;
        }, 60000);
      }
    }
    forceCursorResync();
    promoteAboveTaskbar();
  }

  function toggleChatWindow(tab = 'chat') {
    chatLastToggleTime = Date.now();
    if (chatVisible && chatWindow && !chatWindow.isDestroyed()) {
      hideChatWindow();
    } else {
      showChatWindow(tab);
    }
  }

  // === On-Demand Visual Character Rig Studio Window ===
  function openRigStudio() {
    rigStudioWantShow = true;
    if (rigStudioWindow && !rigStudioWindow.isDestroyed()) {
      if (rigStudioLoaded && !rigStudioWindow.webContents.isLoading()) {
        if (rigStudioWindow.isMinimized()) rigStudioWindow.restore();
        rigStudioWindow.show();
        rigStudioWindow.focus();
      }
      return;
    }
    rigStudioLoaded = false;
    const disp = getTargetDisplay();
    const wa = (disp && disp.workArea) || { width: 1280, height: 720 };
    const win = new BrowserWindow({
      width: Math.min(920 + WIN_GUTTER * 2, Math.max(640, wa.width - 16)),
      height: Math.min(676 + WIN_GUTTER * 2, Math.max(460, wa.height - 16)),
      title: t('window.rigStudioTitle'),
      icon: path.join(appDir, 'assets', platformAdapter.windowIconFile || 'app_icon.ico'),
      show: false,
      frame: false,
      transparent: true,
      roundedCorners: false,
      hasShadow: false,
      autoHideMenuBar: true,
      resizable: false,
      minimizable: true,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(appDir, 'rig_studio_preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    rigStudioWindow = win;
    win.removeMenu();
    hardenWindow(win);
    attachEditContextMenu(win);
    attachPaletteShortcut(win);
    win.webContents.once('did-finish-load', async () => {
      if (win !== rigStudioWindow || win.isDestroyed()) return;
      if (rigStudioWantShow) {
        win.webContents.send('studio:theme-sync', getThemePayload());
      }
      await waitForWindowI18nReady(win);
      if (win !== rigStudioWindow || win.isDestroyed()) return;
      rigStudioLoaded = true;
      if (rigStudioWantShow) {
        win.webContents.send('studio:theme-sync', getThemePayload());
        win.show();
        win.focus();
      }
    });
    win.loadFile(path.join(appDir, 'rig_studio.html'));
    win.on('closed', () => {
      if (rigStudioWindow === win) {
        rigStudioWindow = null;
        rigStudioLoaded = false;
        rigStudioWantShow = false;
        if (isDragging) notifyRendererResetPointer();
        forceCursorResync();
        promoteAboveTaskbar();
      }
    });
  }

  // === Standalone Lazy-Created Chibi Control Center Window (0 MB idle RAM when closed) ===
  function openControlCenter(defaultTab = 'appearance') {
    controlCenterPendingTab = defaultTab;
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      if (controlCenterLoaded && !controlCenterWindow.webContents.isLoading()) {
        if (controlCenterWindow.isMinimized()) controlCenterWindow.restore();
        controlCenterWindow.show();
        controlCenterWindow.focus();
        controlCenterWindow.webContents.send('control:set-tab', controlCenterPendingTab);
        controlCenterWindow.webContents.send('control:state-sync', getControlCenterPayload());
      }
      return;
    }
    controlCenterLoaded = false;
    const disp = getTargetDisplay();
    const wa = (disp && disp.workArea) || { width: 1280, height: 720 };
    const win = new BrowserWindow({
      width: Math.min(820 + WIN_GUTTER * 2, Math.max(600, wa.width - 16)),
      height: Math.min(604 + WIN_GUTTER * 2, Math.max(440, wa.height - 16)),
      title: t('window.controlCenterTitle'),
      icon: path.join(appDir, 'assets', platformAdapter.windowIconFile || 'app_icon.ico'),
      show: false,
      frame: false,
      transparent: true,
      roundedCorners: false,
      hasShadow: false,
      autoHideMenuBar: true,
      resizable: false,
      minimizable: true,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(appDir, 'control_center_preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    controlCenterWindow = win;
    win.removeMenu();
    hardenWindow(win);
    attachEditContextMenu(win);
    attachPaletteShortcut(win);
    win.webContents.once('did-finish-load', async () => {
      const aiService = getAiService();
      if (aiService && aiService.readyPromise) {
        try {
          await aiService.readyPromise;
        } catch (_) {}
      }
      if (win !== controlCenterWindow || win.isDestroyed()) return;
      win.webContents.send('control:state-sync', getControlCenterPayload());
      win.webContents.send('control:set-tab', controlCenterPendingTab);
      await waitForWindowI18nReady(win);
      if (win !== controlCenterWindow || win.isDestroyed()) return;
      controlCenterLoaded = true;
      win.webContents.send('control:set-tab', controlCenterPendingTab);
      win.show();
      win.focus();
    });
    win.loadFile(path.join(appDir, 'control_center.html'));
    win.on('blur', () => {
      if (controlCenterWindow === win) {
        onControlCenterClosedOrBlurred();
      }
    });
    win.on('closed', () => {
      if (controlCenterWindow === win) {
        controlCenterWindow = null;
        controlCenterLoaded = false;
        onControlCenterClosedOrBlurred();
        if (isDragging) notifyRendererResetPointer();
        forceCursorResync();
        promoteAboveTaskbar();
      }
    });
  }

  // === Dedicated Lazy-Created Raycast/Spotlight Command Palette (0 MB idle RAM) ===
  function getPaletteWindowBounds() {
    let display = null;
    try {
      const pt = screen.getCursorScreenPoint();
      if (pt && typeof screen.getDisplayNearestPoint === 'function') {
        display = screen.getDisplayNearestPoint(pt);
      }
    } catch (_) {}
    if (!display) display = getTargetDisplay();
    const wa = (display && display.workArea) || { x: 0, y: 0, width: 1280, height: 720 };
    const x = Math.round(wa.x + Math.max(8, (wa.width - PALETTE_WIN_W) / 2));
    const y = Math.round(wa.y + Math.max(24, Math.min(wa.height - PALETTE_WIN_H - 16, wa.height * 0.16)));
    return { x, y, width: PALETTE_WIN_W, height: PALETTE_WIN_H };
  }

  function revealPaletteWindow(win) {
    if (!paletteVisible || !win || win !== paletteWindow || win.isDestroyed()) return;
    paletteShownAt = Date.now();
    win.webContents.send('palette:open', getPalettePayload());
    win.show();
    win.focus();
  }

  function ensurePaletteWindow() {
    if (paletteDestroyTimer) {
      clearTimeout(paletteDestroyTimer);
      paletteDestroyTimer = null;
    }
    if (paletteWindow && !paletteWindow.isDestroyed()) return paletteWindow;
    const b = getPaletteWindowBounds();
    paletteLoaded = false;
    const win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      title: '',
      show: false,
      frame: false,
      transparent: true,
      roundedCorners: false,
      hasShadow: false,
      autoHideMenuBar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(appDir, 'palette_preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    paletteWindow = win;
    win.removeMenu();
    hardenWindow(win);
    attachEditContextMenu(win);
    attachPaletteShortcut(win);
    platformAdapter.applyAlwaysOnTop(win, false);
    win.webContents.once('did-finish-load', async () => {
      if (win !== paletteWindow || win.isDestroyed()) return;
      if (paletteVisible) {
        win.webContents.send('palette:theme-sync', getThemePayload());
      }
      await waitForWindowI18nReady(win);
      if (win !== paletteWindow || win.isDestroyed()) return;
      paletteLoaded = true;
      if (paletteVisible) {
        revealPaletteWindow(win);
      }
    });
    win.loadFile(path.join(appDir, 'palette.html'));
    win.on('blur', () => {
      if (paletteWindow === win && paletteVisible && Date.now() - paletteShownAt > 140) {
        hidePaletteWindow();
      }
    });
    win.on('closed', () => {
      if (paletteWindow === win) {
        if (paletteDestroyTimer) {
          clearTimeout(paletteDestroyTimer);
          paletteDestroyTimer = null;
        }
        paletteVisible = false;
        paletteLoaded = false;
        paletteWindow = null;
      }
    });
    return win;
  }

  function showPaletteWindow() {
    const win = ensurePaletteWindow();
    const b = getPaletteWindowBounds();
    applyBoundsDpiSafe(win, b);
    paletteVisible = true;
    if (paletteLoaded && !win.webContents.isLoading()) {
      revealPaletteWindow(win);
    }
  }

  function hidePaletteWindow(immediateDestroy = false) {
    const wasVisible = paletteVisible;
    paletteVisible = false;
    if (isDragging) notifyRendererResetPointer();
    if (paletteDestroyTimer) {
      clearTimeout(paletteDestroyTimer);
      paletteDestroyTimer = null;
    }
    if (paletteWindow && !paletteWindow.isDestroyed()) {
      if (immediateDestroy) {
        paletteLoaded = false;
        paletteWindow.destroy();
        paletteWindow = null;
      } else {
        if (paletteWindow.isVisible()) paletteWindow.hide();
        // Auto-release renderer RAM after 60s of inactivity (0 MB idle standby)
        paletteDestroyTimer = setTimeout(() => {
          if (!paletteVisible && paletteWindow && !paletteWindow.isDestroyed()) {
            paletteLoaded = false;
            paletteWindow.destroy();
            paletteWindow = null;
          }
          paletteDestroyTimer = null;
        }, 60000);
      }
    }
    if (wasVisible) {
      forceCursorResync();
      promoteAboveTaskbar();
    }
  }

  function togglePaletteWindow() {
    if (paletteVisible && paletteWindow && !paletteWindow.isDestroyed()) {
      hidePaletteWindow();
    } else {
      showPaletteWindow();
    }
  }

  function repositionFloatingWindows() {
    if (chatWindow && !chatWindow.isDestroyed()) {
      applyBoundsDpiSafe(chatWindow, getChatWindowBounds());
    }
    if (todoWindow && !todoWindow.isDestroyed()) {
      applyBoundsDpiSafe(todoWindow, getTodoWindowBounds());
    }
  }

  function syncDisplaysToControlCenter() {
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.webContents.send('control:state-sync', getControlCenterPayload());
    }
  }

  function wantsHiddenLyricsOverlay() {
    return Boolean(
      petState.isHidden &&
      petState.musicBarEnabled &&
      petState.lyricsEnabled &&
      petState.desktopLyrics &&
      petState.desktopLyrics.enabled &&
      petState.desktopLyrics.keepOnPetHide
    );
  }

  function isOverlayActiveForLyricsOnly() {
    return wantsHiddenLyricsOverlay() && !isAutoHiddenByFullscreen;
  }

  function isPointInsideWin(win, pt, inset = WIN_GUTTER - 2, requireFocused = false) {
    if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return false;
    if (requireFocused && !win.isFocused()) return false;
    try {
      const b = win.getBounds();
      const pad = Math.max(0, inset);
      return pt.x >= b.x + pad && pt.x <= b.x + b.width - pad && pt.y >= b.y + pad && pt.y <= b.y + b.height - pad;
    } catch (_) {
      return false;
    }
  }

  function isCursorOccludedByChildWin(pt) {
    if (isSnipOverlayActive()) return true;
    return (
      isPointInsideWin(chatWindow, pt) ||
      isPointInsideWin(todoWindow, pt) ||
      isPointInsideWin(paletteWindow, pt) ||
      isPointInsideWin(getSnipResultWindow(), pt) ||
      isPointInsideWin(rigStudioWindow, pt, WIN_GUTTER - 2, true) ||
      isPointInsideWin(controlCenterWindow, pt, WIN_GUTTER - 2, true)
    );
  }

  function setMouseIgnore(ignore, force = false) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (petState.clickThroughLock && !isOverlayActiveForLyricsOnly()) {
      isIgnoringMouse = true;
      mainWindow.setIgnoreMouseEvents(true, { forward: false });
      return;
    }
    const next = Boolean(ignore);
    if (!force && next === isIgnoringMouse) return;
    isIgnoringMouse = next;
    recordMainDiag(`setMouseIgnore(${next},f=${force})`);
    if (next) {
      // CRITICAL: NEVER pass { forward: true } on Windows!
      // Forwarded mousemove causes Chromium to call SetCursor(IDC_ARROW) on every pixel,
      // making text I-beams / disabled buttons / links flicker across the entire desktop!
      // Global hover hit-testing is already driven cleanly by cursorTrackerTimer -> pet:global-cursor!
      mainWindow.setIgnoreMouseEvents(true, { forward: false });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
  }

  function handleSetIgnoreMouse(ignore) {
    const wantIgnore = Boolean(ignore);
    if ((petState.clickThroughLock && !isOverlayActiveForLyricsOnly()) || isSnipOverlayActive()) {
      if (!wantIgnore && Date.now() - lastDiagRejectAt > 1500) {
        lastDiagRejectAt = Date.now();
        writeDebugLog(`reject-unignore reason=${petState.clickThroughLock ? 'lock' : 'snip'}`);
      }
      setMouseIgnore(true);
      return;
    }
    if (isDragging && wantIgnore) return;
    if (!wantIgnore) {
      // Guard against un-ignoring while cursor is currently inside an active child window or snip overlay
      const pt = screen.getCursorScreenPoint();
      if (isCursorOccludedByChildWin(pt)) {
        if (Date.now() - lastDiagRejectAt > 1500) {
          lastDiagRejectAt = Date.now();
          writeDebugLog(`reject-unignore reason=occluded pt=(${pt.x},${pt.y})`);
        }
        setMouseIgnore(true);
        return;
      }
    }
    // Always force OS WS_EX_TRANSPARENT sync when enabling mouse input (wantIgnore === false)
    // so Windows 10 DWM can NEVER leave the window silently click-through!
    setMouseIgnore(wantIgnore, !wantIgnore);
  }

  function handleSetDragging(dragging) {
    recordMainDiag(`ipc:setDragging(${Boolean(dragging)})`);
    if ((petState.clickThroughLock && !isOverlayActiveForLyricsOnly()) || isSnipOverlayActive()) {
      isDragging = false;
      setMouseIgnore(true, true);
      return;
    }
    isDragging = Boolean(dragging);
    if (isDragging) {
      setMouseIgnore(false, true);
      rescheduleCursorPollNow();
    }
  }

  function syncPetFullscreenVisibility() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const visibleOnFullScreen = !petState.fullscreenAutoHide;
    try {
      if (typeof mainWindow.setVisibleOnAllWorkspaces === 'function') {
        mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen });
      }
    } catch (_) {}
    if ((!petState.isHidden || isOverlayActiveForLyricsOnly()) && !isAutoHiddenByFullscreen) {
      platformAdapter.applyAlwaysOnTop(mainWindow, true, { visibleOnFullScreen });
    }
  }

  function hasActiveBlockingChildWindow() {
    if (todoVisible || chatVisible || paletteVisible) return true;
    const snipWin = getSnipWindow();
    const snipResWin = getSnipResultWindow();
    return Boolean(
      (rigStudioWindow && !rigStudioWindow.isDestroyed() && rigStudioWindow.isVisible() && !rigStudioWindow.isMinimized() && rigStudioWindow.isFocused()) ||
      (controlCenterWindow && !controlCenterWindow.isDestroyed() && controlCenterWindow.isVisible() && !controlCenterWindow.isMinimized() && controlCenterWindow.isFocused()) ||
      (snipWin && !snipWin.isDestroyed() && snipWin.isVisible()) ||
      (snipResWin && !snipResWin.isDestroyed() && snipResWin.isVisible())
    );
  }

  function applyTopmostOnce() {
    if (!mainWindow || mainWindow.isDestroyed() || (petState.isHidden && !isOverlayActiveForLyricsOnly()) || isAutoHiddenByFullscreen) return;
    platformAdapter.applyAlwaysOnTop(mainWindow, true);
  }

  function promoteAboveTaskbar() {
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      isMenuOpen ||
      hasActiveBlockingChildWindow() ||
      (petState.isHidden && !isOverlayActiveForLyricsOnly()) ||
      isAutoHiddenByFullscreen
    ) {
      return;
    }
    try {
      platformAdapter.applyAlwaysOnTop(mainWindow, true);
      mainWindow.moveTop();
    } catch (_) {}
  }

  function syncOverlayBounds() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const bounds = getOverlayBounds();
    recordMainDiag(`syncBounds(${bounds.x},${bounds.y},${bounds.width}x${bounds.height},tb=${bounds.taskbarTopY})`);
    applyBoundsDpiSafe(mainWindow, {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
    });
    applyTopmostOnce();
    promoteAboveTaskbar();
    mainWindow.webContents.send('pet:workarea-changed', {
      width: bounds.width,
      height: bounds.height,
      taskbarTopY: bounds.taskbarTopY,
      scaleFactor: bounds.scaleFactor,
    });
    syncBridgeMonitorBounds();
  }

  function handleFullscreenEvent(isFs) {
    const overlayWanted = !petState.isHidden || wantsHiddenLyricsOverlay();
    if (!petState.fullscreenAutoHide || !overlayWanted || !mainWindow || mainWindow.isDestroyed()) {
      if (isAutoHiddenByFullscreen && !petState.fullscreenAutoHide) {
        isAutoHiddenByFullscreen = false;
        if (overlayWanted && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.showInactive();
          mainWindow.webContents.send('pet:eco-pause', false);
          notifyRendererResetPointer();
          setMouseIgnore(true, true);
          promoteAboveTaskbar();
          forceCursorResync();
        }
      }
      return;
    }

    if (fullscreenRestoreTimer) {
      clearTimeout(fullscreenRestoreTimer);
      fullscreenRestoreTimer = null;
    }

    if (isFs) {
      if (!isAutoHiddenByFullscreen) {
        isAutoHiddenByFullscreen = true;
        notifyRendererResetPointer();
        hideTodoWindow();
        hideChatWindow();
        hidePaletteWindow();
        mainWindow.webContents.send('pet:eco-pause', true);
        mainWindow.hide();
      }
    } else if (isAutoHiddenByFullscreen) {
      fullscreenRestoreTimer = setTimeout(() => {
        fullscreenRestoreTimer = null;
        const stillWanted = !petState.isHidden || wantsHiddenLyricsOverlay();
        if (!isAutoHiddenByFullscreen || !stillWanted || !mainWindow || mainWindow.isDestroyed()) return;
        isAutoHiddenByFullscreen = false;
        mainWindow.showInactive();
        mainWindow.webContents.send('pet:eco-pause', false);
        notifyRendererResetPointer();
        setMouseIgnore(true, true);
        applyTopmostOnce();
        promoteAboveTaskbar();
        forceCursorResync();
      }, 450);
    }
  }

  function computeCursorPollPlan(now) {
    if (isDragging) {
      return { delayMs: CURSOR_POLL_ACTIVE_MS, mode: 'active' };
    }
    const idleMs = Math.max(0, now - lastCursorMovedAt);
    const isPowerSave = isOnBattery || petState.mode === 'quiet' || isOverlayActiveForLyricsOnly();
    const fastHoldMs = isPowerSave ? 350 : 1400;
    const transitionHoldMs = isPowerSave ? 850 : 2600;
    if (idleMs < fastHoldMs) {
      return { delayMs: CURSOR_POLL_ACTIVE_MS, mode: 'active' };
    }
    if (idleMs < transitionHoldMs) {
      return { delayMs: CURSOR_POLL_TRANSITION_MS, mode: 'transition' };
    }
    return { delayMs: CURSOR_POLL_ECO_MS, mode: 'eco' };
  }

  function runCursorPollTick() {
    cursorTrackerTimer = null;
    if (!cursorPollingRunning) return;

    const now = Date.now();
    const lyricsOnly = isOverlayActiveForLyricsOnly();
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      (petState.isHidden && !lyricsOnly) ||
      isAutoHiddenByFullscreen ||
      isSystemInactive()
    ) {
      currentCursorPollMs = CURSOR_POLL_INACTIVE_MS;
      cursorPollMode = 'eco';
      scheduleNextCursorPoll(CURSOR_POLL_INACTIVE_MS);
      return;
    }

    if (lyricsOnly && petState.desktopLyrics && petState.desktopLyrics.locked) {
      if (!isIgnoringMouse) setMouseIgnore(true);
      currentCursorPollMs = CURSOR_POLL_ECO_MS;
      cursorPollMode = 'eco';
      scheduleNextCursorPoll(CURSOR_POLL_ECO_MS);
      return;
    }

    try {
      const pt = screen.getCursorScreenPoint();
      const b = mainWindow.getBounds();
      const relX = pt.x - b.x;
      const relY = pt.y - b.y;
      const insideOverlay = relX >= 0 && relX < b.width && relY >= 0 && relY < b.height;
      const cursorMoved = pt.x !== lastPolledScreenX || pt.y !== lastPolledScreenY;
      if (cursorMoved) {
        lastPolledScreenX = pt.x;
        lastPolledScreenY = pt.y;
        lastCursorMovedAt = now;
      }

      const overChildWin = isCursorOccludedByChildWin(pt);

      if (isSnipOverlayActive()) {
        if (!isIgnoringMouse) setMouseIgnore(true);
      } else if (!isDragging && (!petState.clickThroughLock || lyricsOnly)) {
        if (overChildWin || !insideOverlay) {
          if (!isIgnoringMouse) setMouseIgnore(true);
        }
      }

      // Always send on cursor movement, child-window occlusion change, main ignore-state change,
      // OR a lightweight time-based ~120ms heartbeat while inside bounds so stationary-cursor hover/desync is IMPOSSIBLE!
      const allowHeartbeat = lyricsOnly
        ? Boolean(petState.desktopLyrics && !petState.desktopLyrics.locked)
        : !petState.clickThroughLock;
      const heartbeatDue =
        insideOverlay &&
        !overChildWin &&
        allowHeartbeat &&
        now - lastCursorHeartbeatAt >= CURSOR_HEARTBEAT_MS;
      const shouldSend =
        relX !== lastSentCursorX ||
        relY !== lastSentCursorY ||
        overChildWin !== lastSentOverChild ||
        isIgnoringMouse !== lastSentMainIgnoring ||
        heartbeatDue;

      if (shouldSend) {
        lastSentCursorX = relX;
        lastSentCursorY = relY;
        lastSentOverChild = overChildWin;
        lastSentMainIgnoring = isIgnoringMouse;
        lastCursorHeartbeatAt = now;
        mainWindow.webContents.send('pet:global-cursor', {
          x: relX,
          y: relY,
          blockedByChild: overChildWin,
          mainIgnoring: isIgnoringMouse,
        });
      }
    } catch (_) {}

    const plan = computeCursorPollPlan(now);
    currentCursorPollMs = plan.delayMs;
    cursorPollMode = plan.mode;
    scheduleNextCursorPoll(plan.delayMs);
  }

  function scheduleNextCursorPoll(delayMs) {
    if (!cursorPollingRunning || cursorTrackerTimer) return;
    cursorTrackerTimer = setTimeout(runCursorPollTick, delayMs);
  }

  function ensureOverlayTrackingTimers() {
    if (!cursorPollingRunning) {
      cursorPollingRunning = true;
      lastCursorMovedAt = Date.now();
      currentCursorPollMs = CURSOR_POLL_ACTIVE_MS;
      cursorPollMode = 'active';
      scheduleNextCursorPoll(CURSOR_POLL_ACTIVE_MS);
    }

    if (!zOrderTimer) {
      zOrderTimer = setInterval(() => {
        if (isSystemInactive()) return;
        const lyricsOnly = isOverlayActiveForLyricsOnly();
        if (!hasActiveBlockingChildWindow() && !isMenuOpen && !isAutoHiddenByFullscreen && (!petState.isHidden || lyricsOnly)) {
          promoteAboveTaskbar();
        }
      }, 2500);
    }
  }

  function startBackgroundTimers() {
    ensureOverlayTrackingTimers();
    sedentaryService.start();
    clipboardService.start();
    if (shouldRunBridge()) {
      startSmtcBridge();
    }
  }

  function stopBackgroundTimers() {
    cursorPollingRunning = false;
    if (cursorTrackerTimer) {
      clearTimeout(cursorTrackerTimer);
      cursorTrackerTimer = null;
    }
    if (zOrderTimer) {
      clearInterval(zOrderTimer);
      zOrderTimer = null;
    }
    if (fullscreenRestoreTimer) {
      clearTimeout(fullscreenRestoreTimer);
      fullscreenRestoreTimer = null;
    }
    sedentaryService.stop();
    clipboardService.stop();
    hideTodoWindow(true);
    destroySnipWindow(true);
    destroySnipResultWindow();
    stopSmtcBridge();
    stopPluginRefreshTimer();
  }

  function setClickThroughLock(locked) {
    petState.clickThroughLock = Boolean(locked);
    recordMainDiag(`setClickThroughLock(${petState.clickThroughLock})`);
    if (petState.clickThroughLock) {
      notifyRendererResetPointer();
      hideTodoWindow();
      hideChatWindow();
      setMouseIgnore(true);
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      notifyRendererResetPointer();
      isIgnoringMouse = true;
      mainWindow.setIgnoreMouseEvents(true, { forward: false });
      forceCursorResync();
      promoteAboveTaskbar();
    }
    broadcastState();
    updateTrayTooltip();
    refreshTrayMenu();
  }

  function syncHiddenLyricsOverlayState() {
    if (!mainWindow || mainWindow.isDestroyed() || !petState.isHidden) return;
    if (wantsHiddenLyricsOverlay()) {
      sedentaryService.stop();
      clipboardService.stop();
      stopPluginRefreshTimer();
      if (isAutoHiddenByFullscreen) {
        // Keep window hidden while fullscreen is active, without terminating the SMTC/fullscreen bridge!
        notifyRendererResetPointer();
        if (shouldRunBridge()) startSmtcBridge();
        mainWindow.webContents.send('pet:eco-pause', true);
        mainWindow.hide();
        return;
      }
      mainWindow.showInactive();
      mainWindow.webContents.send('pet:eco-pause', false);
      notifyRendererResetPointer();
      syncOverlayBounds();
      isIgnoringMouse = true;
      mainWindow.setIgnoreMouseEvents(true, { forward: false });
      ensureOverlayTrackingTimers();
      if (shouldRunBridge()) startSmtcBridge();
      forceCursorResync();
      promoteAboveTaskbar();
    } else {
      isAutoHiddenByFullscreen = false;
      notifyRendererResetPointer();
      stopBackgroundTimers();
      mainWindow.webContents.send('pet:eco-pause', true);
      mainWindow.hide();
    }
  }

  function setPetHidden(hidden) {
    petState.isHidden = Boolean(hidden);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (petState.isHidden) {
      notifyRendererResetPointer();
      isAutoHiddenByFullscreen = false;
      hideChatWindow();
      hidePaletteWindow();
      destroySnipWindow(true);
      destroySnipResultWindow();
      if (wantsHiddenLyricsOverlay()) {
        hideTodoWindow();
        syncHiddenLyricsOverlayState();
      } else {
        stopBackgroundTimers();
        mainWindow.webContents.send('pet:eco-pause', true);
        mainWindow.hide();
      }
    } else {
      isAutoHiddenByFullscreen = false;
      mainWindow.showInactive();
      mainWindow.webContents.send('pet:eco-pause', false);
      notifyRendererResetPointer();
      syncOverlayBounds();
      if (petState.clickThroughLock) {
        mainWindow.setIgnoreMouseEvents(true, { forward: false });
      } else {
        isIgnoringMouse = true;
        mainWindow.setIgnoreMouseEvents(true, { forward: false });
      }
      forceCursorResync();
      promoteAboveTaskbar();
      startBackgroundTimers();
      syncPluginRefreshTimer();
    }
    broadcastState();
    updateTrayTooltip();
    refreshTrayMenu();
  }

  function getFormattedShortcut(id, fallback = '') {
    const active = typeof getActiveShortcuts === 'function' ? getActiveShortcuts() || {} : {};
    const raw = (id && active[id]) || fallback || '';
    return String(raw).replace(/CommandOrControl/g, platform === 'darwin' ? 'Cmd' : 'Ctrl');
  }

  function broadcastState() {
    const themePayload = getThemePayload();
    if (todoWindow && !todoWindow.isDestroyed()) {
      todoWindow.webContents.send('todo:theme-sync', themePayload);
    }
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:theme-sync', themePayload);
    }
    if (rigStudioWindow && !rigStudioWindow.isDestroyed()) {
      rigStudioWindow.webContents.send('studio:theme-sync', themePayload);
    }
    if (paletteWindow && !paletteWindow.isDestroyed()) {
      paletteWindow.webContents.send('palette:theme-sync', themePayload);
    }
    const snipResultWindow = getSnipResultWindow();
    if (snipResultWindow && !snipResultWindow.isDestroyed()) {
      snipResultWindow.webContents.send('snip-res:theme-sync', themePayload);
    }
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.webContents.send('control:state-sync', getControlCenterPayload());
    }
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('pet:state', {
      mode: petState.mode,
      posture: petState.posture,
      sizeKey: petState.sizeKey,
      displaySize: sizeMap[petState.sizeKey],
      musicBarEnabled: petState.musicBarEnabled,
      lyricsEnabled: petState.lyricsEnabled,
      desktopLyrics: petState.desktopLyrics,
      lyricOffsets: petState.lyricOffsets,
      musicBeatEnabled: petState.musicBeatEnabled,
      singleImageMotion: petState.singleImageMotion,
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
      sfxEnabled: petState.sfxEnabled,
      sedentaryEnabled: petState.sedentaryEnabled,
      ecoIdleFps: petState.ecoIdleFps,
      onBattery: isOnBattery,
      lockShortcut: getFormattedShortcut('lock', 'CommandOrControl+Alt+Shift+L'),
      clickThroughLock: petState.clickThroughLock,
      isHidden: petState.isHidden,
    });
  }

  function sendPomodoroCmd(action, minutes) {
    if (petState.isHidden) setPetHidden(false);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:pomodoro-cmd', { action, minutes });
    }
  }

  function sendPetToast(msg) {
    if (msg && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:toast', String(msg));
    }
  }

  function createMainWindow() {
    const bounds = getOverlayBounds();

    mainWindow = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      title: '',
      show: false,
      transparent: true,
      frame: false,
      thickFrame: false,
      roundedCorners: false,
      autoHideMenuBar: true,
      // Keep resizable: true (with thickFrame: false = no resize border) so Electron 45
      // allows full display height over the Windows taskbar for dangling sitting legs!
      resizable: true,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      enableLargerThanScreen: true,
      hasShadow: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(appDir, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });

    mainWindow.removeMenu();
    hardenWindow(mainWindow);
    if (platform === 'win32') {
      try {
        mainWindow.hookWindowMessage(0x0085, () => {});
        mainWindow.hookWindowMessage(0x0086, () => {});
      } catch (_) {}
    }

    syncPetFullscreenVisibility();
    mainWindow.setIgnoreMouseEvents(true, { forward: false });
    isIgnoringMouse = true;

    mainWindow.loadFile(path.join(appDir, 'index.html'));

    mainWindow.once('ready-to-show', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.showInactive();
      applyTopmostOnce();
      promoteAboveTaskbar();
    });

    mainWindow.webContents.on('did-finish-load', () => {
      syncOverlayBounds();
      broadcastState();
      const failedShortcuts = getFailedShortcuts();
      if (!shortcutWarningShown && failedShortcuts.length > 0) {
        shortcutWarningShown = true;
        const mod = platform === 'darwin' ? 'Cmd' : 'Ctrl';
        setTimeout(() => {
          const listStr = failedShortcuts
            .map((s) => `${s.labelKey ? t(s.labelKey) : s.label || ''}(${s.accelerator.replace('CommandOrControl', mod)})`)
            .join(t('common.listSep'));
          sendPetToast(t('shortcuts.conflictToast', { list: listStr }));
        }, 2000);
      }
    });

    mainWindow.on('show', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:eco-pause', false);
      }
    });

    mainWindow.on('closed', () => {
      mainWindow = null;
    });

    startBackgroundTimers();
    return mainWindow;
  }

  function handleDisplayMetricsChanged(changed) {
    writeDebugLog(`event:display-metrics-changed changed=${JSON.stringify(changed || [])}`);
    syncOverlayBounds();
    repositionFloatingWindows();
    notifyRendererResetPointer();
    setMouseIgnore(true, true);
    forceCursorResync();
    refreshTrayMenu();
    syncDisplaysToControlCenter();
  }

  function handleDisplayAdded() {
    writeDebugLog('event:display-added');
    getTargetDisplay();
    syncOverlayBounds();
    repositionFloatingWindows();
    refreshTrayMenu();
    syncDisplaysToControlCenter();
  }

  function handleDisplayRemoved() {
    writeDebugLog('event:display-removed');
    chatCustomPos = null;
    todoCustomPos = null;
    syncOverlayBounds();
    repositionFloatingWindows();
    refreshTrayMenu();
    syncDisplaysToControlCenter();
  }

  function handlePowerPause(reason) {
    writeDebugLog(`event:power-${reason}`);
    if (reason === 'suspend') isSystemSuspended = true;
    else if (reason === 'lock-screen') isScreenLocked = true;
    if (!systemPausedAt) systemPausedAt = Date.now();
    notifyRendererResetPointer();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('pet:eco-pause', true);
      } catch (_) {}
    }
  }

  function handlePowerWake(reason = 'wake') {
    writeDebugLog(`event:power-${reason}`);
    if (reason === 'resume') {
      isSystemSuspended = false;
    } else if (reason === 'unlock-screen') {
      isScreenLocked = false;
      isSystemSuspended = false;
    }
    if (isSystemInactive()) return;
    const pausedMs = systemPausedAt > 0 ? Date.now() - systemPausedAt : 0;
    systemPausedAt = 0;
    if (pausedMs >= SEDENTARY_BREAK_RESET_SEC * 1000) {
      sedentaryService.reset();
    }
    syncPowerSource();
    onPowerWakeMediaBridge();
    const overlayActive = (!petState.isHidden || isOverlayActiveForLyricsOnly()) && !isAutoHiddenByFullscreen;
    if (!overlayActive) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('pet:eco-pause', false);
      } catch (_) {}
    }
    notifyRendererResetPointer();
    setMouseIgnore(true, true);
    applyTopmostOnce();
    promoteAboveTaskbar();
    forceCursorResync();
  }

  function destroyAllSecondaryWindows() {
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.destroy();
      controlCenterWindow = null;
    }
    if (rigStudioWindow && !rigStudioWindow.isDestroyed()) {
      rigStudioWindow.destroy();
      rigStudioWindow = null;
    }
    hideChatWindow(true);
    hideTodoWindow(true);
    hidePaletteWindow(true);
  }

  return {
    getMainWindow: () => mainWindow,
    getTodoWindow: () => todoWindow,
    getChatWindow: () => chatWindow,
    getRigStudioWindow: () => rigStudioWindow,
    getControlCenterWindow: () => controlCenterWindow,
    getPaletteWindow: () => paletteWindow,
    getAllOpenWindows,
    isFromAnyAppWindow,
    updateAllWindowTitles,
    isChatVisible: () => chatVisible,
    isTodoVisible: () => todoVisible,
    isPaletteVisible: () => paletteVisible,
    isAutoHiddenByFullscreen: () => isAutoHiddenByFullscreen,
    isSystemInactive,
    isOnBattery: () => isOnBattery,
    getFormattedShortcut,
    wantsHiddenLyricsOverlay,
    setMenuOpen: (val) => {
      isMenuOpen = Boolean(val);
    },
    setPendingChatSnip: (payload) => {
      pendingChatSnip = payload;
    },
    clearCustomPositions: () => {
      chatCustomPos = null;
      todoCustomPos = null;
    },
    getClipboardHistory: () => clipboardService.getHistory(),
    isClipboardPaused: () => clipboardService.isPaused(),
    setClipboardPaused: (paused) => clipboardService.setPaused(paused),
    copyClipboardText: (text) => clipboardService.copyText(text),
    clearClipboardHistory: () => clipboardService.clear(),
    resetActiveWorkSeconds: () => sedentaryService.reset(),
    sampleCpuPercent: () => vitalsService.sampleCpuPercent(),
    recordMainDiag,
    recordRendererDiag,
    getMainDiagSummary,
    getDiagState,
    startDiagRecording,
    stopDiagRecording,
    stopDiagRecordingForQuit,
    buildSanitizedDiagSummary,
    isDiagRecording,
    writeDebugLog,
    requestDiagDump,
    forceCursorResync,
    handlePowerSourceChanged,
    syncPowerSource,
    notifyRendererResetPointer,
    getTargetDisplay,
    getOverlayBounds,
    repositionFloatingWindows,
    syncDisplaysToControlCenter,
    isOverlayActiveForLyricsOnly,
    isPointInsideWin,
    isCursorOccludedByChildWin,
    setMouseIgnore,
    handleSetIgnoreMouse,
    handleSetDragging,
    syncPetFullscreenVisibility,
    applyTopmostOnce,
    promoteAboveTaskbar,
    syncOverlayBounds,
    handleFullscreenEvent,
    ensureOverlayTrackingTimers,
    startBackgroundTimers,
    stopBackgroundTimers,
    setClickThroughLock,
    syncHiddenLyricsOverlayState,
    setPetHidden,
    broadcastState,
    sendPomodoroCmd,
    sendPetToast,
    createMainWindow,
    showTodoWindow,
    hideTodoWindow,
    toggleTodoWindow,
    showChatWindow,
    hideChatWindow,
    toggleChatWindow,
    openRigStudio,
    openControlCenter,
    showPaletteWindow,
    hidePaletteWindow,
    togglePaletteWindow,
    handleDisplayMetricsChanged,
    handleDisplayAdded,
    handleDisplayRemoved,
    handlePowerPause,
    handlePowerWake,
    destroyAllSecondaryWindows,
    waitForWindowI18nReady,
    getTodoLastToggleTime: () => todoLastToggleTime,
    getChatLastToggleTime: () => chatLastToggleTime,
  };
}

module.exports = {
  WIN_GUTTER,
  TODO_WIN_W,
  TODO_WIN_H,
  CHAT_WIN_W,
  CHAT_WIN_H,
  PALETTE_WIN_W,
  PALETTE_WIN_H,
  MAX_DEBUG_LINE_LEN,
  DIAG_RECORD_DURATION_MS,
  CURSOR_POLL_ACTIVE_MS,
  CURSOR_POLL_TRANSITION_MS,
  CURSOR_POLL_ECO_MS,
  SEDENTARY_THRESHOLD_SEC,
  SEDENTARY_IDLE_ACTIVE_CAP,
  SEDENTARY_BREAK_RESET_SEC,
  I18N_PREHYDRATE_TIMEOUT_MS,
  waitForWindowI18nReady,
  createWindowManager,
};
