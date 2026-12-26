'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  nativeImage,
  globalShortcut,
  powerMonitor,
  shell,
  clipboard,
  desktopCapturer,
  net,
  dialog,
} = require('electron');
const os = require('os');
const path = require('path');
const fs = require('fs');

const { scanCharacterPacks } = require('./characters_loader');
const { AiService } = require('./ai_service');
const platformAdapter = require('./platform');
const { createLyricsFetcher } = require('./src/main/lyrics');
const { PluginManager } = require('./src/main/plugins_loader');
const { createUpdater } = require('./src/main/updater');
const { createI18n, normalizeLanguageSetting } = require('./src/main/i18n');
const {
  resolvePortableRoot,
  getAppVersionSafe,
  getPluginMessages,
} = require('./src/main/utils');
const {
  SIZE_MAP,
  CUSTOMIZABLE_SHORTCUT_IDS,
  DEFAULT_CUSTOM_SHORTCUTS,
  sanitizeDesktopLyrics,
  isValidUiTheme,
  createSettingsStore,
} = require('./src/main/settings_store');
const {
  WIN_GUTTER,
  waitForWindowI18nReady,
  createWindowManager,
} = require('./src/main/window_manager');
const { createSnipService } = require('./src/main/snip_service');
const { createMediaBridgeService } = require('./src/main/media_bridge');
const { createAiToolsHost } = require('./src/main/ai_tools_host');
const { createCommandPaletteService } = require('./src/main/command_palette');
const { registerAllIpc } = require('./src/main/ipc');

const PORTABLE_ROOT = resolvePortableRoot(__dirname);
const SETTINGS_PATH = path.join(PORTABLE_ROOT, 'settings.json');
const CHARACTERS_DIR = path.join(PORTABLE_ROOT, 'characters');
// Fixed persistent GUID so Windows always reuses the EXACT same single System Tray slot
const TRAY_GUID = 'e4b2c8a1-9d4f-47c3-b2a5-8e1f6c9d4a02';
const DEBUG_LOG_ENABLED = Boolean(
  process.env.CHIBI_DEBUG === '1' ||
    (Array.isArray(process.argv) && process.argv.includes('--debug-log'))
);
const QC_ENABLED = Boolean(
  process.env.CHIBI_QC === '1' ||
    (Array.isArray(process.argv) && process.argv.includes('--chibi-qc'))
);
const MAX_STUDIO_PNG_BYTES = 10 * 1024 * 1024;
const MAX_STUDIO_TOTAL_BYTES = 32 * 1024 * 1024;

let tray = null;
let characterPacks = [];
const charThumbCache = new Map();
let aiService = null;
let appUpdater = null;
let updateCheckTimer = null;
let updateInitialTimer = null;
let settingsLaunchTimer = null;
let pluginRefreshTimer = null;
let pluginBroadcastSeq = 0;
let lastActivePluginWidgets = [];
const lastPluginActionAt = new Map(); // pluginId -> timestamp (rate-limit guard)
let pomodoroState = { active: false, paused: false };
let isQuitting = false;
let activeShortcuts = {};
let failedShortcuts = [];
let shortcutsRecordingPaused = false;
let installingPack = false;
const externalTodoAddedAt = new Map(); // id -> timestamp for race-safe legacy array merge

const i18n = createI18n({
  localesDir: path.join(__dirname, 'locales'),
  getSystemLocale: () => {
    try {
      return app.getLocale();
    } catch (_) {
      return 'en';
    }
  },
});
const t = (key, vars) => i18n.t(key, vars);

const pluginManager = new PluginManager(PORTABLE_ROOT, __dirname, {
  t,
  getLocale: () => i18n.getLocale(),
  getPluginMessages: (pluginId) => getPluginMessages(i18n, pluginId),
});

const lyricsFetcher = createLyricsFetcher(net, {
  appVersion: getAppVersionSafe(app, __dirname),
});

// === Compose Core Main-Process Services via Explicit Dependency Injection ===
const settingsStore = createSettingsStore({
  settingsPath: SETTINGS_PATH,
  portableRoot: PORTABLE_ROOT,
  i18n,
  app,
  platformAdapter,
  isQuitting: () => isQuitting,
  onAutoLaunchChanged: () => refreshTrayMenu(),
});
const petState = settingsStore.state;

const snipService = createSnipService({
  BrowserWindow,
  desktopCapturer,
  screen,
  net,
  platformAdapter,
  appDir: __dirname,
  winGutter: WIN_GUTTER,
  t,
  getLocale: () => i18n.getLocale(),
  getTargetDisplay: () => windowManager.getTargetDisplay(),
  getThemePayload: () => settingsStore.getThemePayload(),
  waitForWindowI18nReady,
  notifyRendererResetPointer: () => windowManager.notifyRendererResetPointer(),
  setMouseIgnore: (ignore, force) => windowManager.setMouseIgnore(ignore, force),
  forceCursorResync: () => windowManager.forceCursorResync(),
  promoteAboveTaskbar: () => windowManager.promoteAboveTaskbar(),
  isQuitting: () => isQuitting,
});

const mediaBridgeService = createMediaBridgeService({
  appDir: __dirname,
  platformAdapter,
  lyricsFetcher,
  screen,
  t,
  petState,
  isQuitting: () => isQuitting,
  isOverlayActiveForLyricsOnly: () => windowManager.isOverlayActiveForLyricsOnly(),
  wantsHiddenLyricsOverlay: () => windowManager.wantsHiddenLyricsOverlay(),
  getTargetDisplay: () => windowManager.getTargetDisplay(),
  getMainWindow: () => windowManager.getMainWindow(),
  getChatWindow: () => windowManager.getChatWindow(),
  isChatVisible: () => windowManager.isChatVisible(),
  getAiContextSnapshot: () => aiToolsHost.getAiContextSnapshot(),
  onFullscreenEvent: (isFs) => windowManager.handleFullscreenEvent(isFs),
});

const windowManager = createWindowManager({
  app,
  BrowserWindow,
  Menu,
  screen,
  powerMonitor,
  clipboard,
  platformAdapter,
  appDir: __dirname,
  portableRoot: PORTABLE_ROOT,
  t,
  petState,
  sizeMap: SIZE_MAP,
  getThemePayload: () => settingsStore.getThemePayload(),
  saveSettings: (immediate) => settingsStore.saveSettings(immediate),
  debugLogEnabled: DEBUG_LOG_ENABLED,
  getAppVersion: () => getAppVersionSafe(app, __dirname),
  getLocale: () => i18n.getLocale(),
  getActiveCharacterPack: () => getActiveCharacterPack(),
  getActiveShortcuts: () => activeShortcuts,
  onControlCenterClosedOrBlurred: () => resumeGlobalShortcutsIfPaused(),
  getAiService: () => aiService,
  getAiContextSnapshot: () => aiToolsHost.getAiContextSnapshot(),
  getControlCenterPayload: () => buildControlCenterPayload(),
  getPalettePayload: () => commandPaletteService.buildPayload(),
  isShortcutsRecordingPaused: () => shortcutsRecordingPaused,
  getSnipWindow: () => snipService.getSnipWindow(),
  getSnipResultWindow: () => snipService.getSnipResultWindow(),
  isSnipOverlayActive: () => snipService.isSnipOverlayActive(),
  destroySnipWindow: (cancelPending) => snipService.destroySnipWindow(cancelPending),
  destroySnipResultWindow: () => snipService.destroySnipResultWindow(),
  shouldRunBridge: () => mediaBridgeService.shouldRunBridge(),
  startSmtcBridge: () => mediaBridgeService.startSmtcBridge(),
  stopSmtcBridge: () => mediaBridgeService.stopSmtcBridge(),
  onPowerWakeMediaBridge: () => mediaBridgeService.handlePowerWake(),
  syncBridgeMonitorBounds: () => mediaBridgeService.syncBridgeMonitorBounds(),
  syncPluginRefreshTimer: () => syncPluginRefreshTimer(),
  stopPluginRefreshTimer: () => stopPluginRefreshTimer(),
  refreshTrayMenu: () => refreshTrayMenu(),
  updateTrayTooltip: () => updateTrayTooltip(),
  getFailedShortcuts: () => failedShortcuts,
});

const aiToolsHost = createAiToolsHost({
  t,
  getLocale: () => i18n.getLocale(),
  petState,
  saveSettings: (immediate) => settingsStore.saveSettings(immediate),
  isValidUiTheme,
  getAiService: () => aiService,
  getActiveCharacterPack: () => getActiveCharacterPack(),
  getCharThumbDataUrl: (pack) => getCharThumbDataUrl(pack),
  getLastMusicBrief: () => mediaBridgeService.getLastMusicBrief(),
  getMainWindow: () => windowManager.getMainWindow(),
  getTodoWindow: () => windowManager.getTodoWindow(),
  getChatWindow: () => windowManager.getChatWindow(),
  setPetHidden: (hidden) => windowManager.setPetHidden(hidden),
  broadcastState: () => windowManager.broadcastState(),
  refreshTrayMenu: () => refreshTrayMenu(),
  sendPomodoroCmd: (action, minutes) => windowManager.sendPomodoroCmd(action, minutes),
  startScreenSnip: () => snipService.startScreenSnip(),
  sendSmtcCommand: (cmd) => mediaBridgeService.sendSmtcCommand(cmd),
  triggerSystemVolume: (action) => mediaBridgeService.triggerSystemVolume(action),
  sampleCpuPercent: () => windowManager.sampleCpuPercent(),
  getTodoShortcut: () => windowManager.getFormattedShortcut('todo', 'CommandOrControl+Alt+Shift+T'),
  shell,
  externalTodoAddedAt,
});

const commandPaletteService = createCommandPaletteService({
  clipboard,
  i18n,
  t,
  petState,
  settingsStore,
  windowManager,
  snipService,
  mediaBridgeService,
  pluginManager,
  platformName: platformAdapter.platformName,
  getActiveCharacterPack: () => getActiveCharacterPack(),
  getCharacterPacks: () => {
    if (characterPacks.length === 0) characterPacks = scanPacks();
    return characterPacks;
  },
  switchCharacter: (id) => switchCharacter(id),
  getPomodoroState: () => pomodoroState,
  broadcastPlugins: () => broadcastPlugins(),
  setAppLanguage: (lang) => setAppLanguage(lang),
  refreshTrayMenu: () => refreshTrayMenu(),
  getShortcutAccelerator: (id) => getShortcutAccelerator(id),
  toggleDesktopLyricsShortcut: () => toggleDesktopLyricsShortcut(),
  toggleDesktopLyricsLockShortcut: () => toggleDesktopLyricsLockShortcut(),
});

// === Character Packs, Plugins & App Language Coordination ===
function scanPacks() {
  return scanCharacterPacks(PORTABLE_ROOT, { t, locale: i18n.getLocale() });
}

function getCharThumbDataUrl(pack) {
  const iconP =
    (pack && pack.trayIconPath) ||
    (pack && pack.dir ? path.join(pack.dir, 'idle.png') : '') ||
    path.join(__dirname, 'assets', 'tray_icon.png');
  if (!iconP) return '';
  if (charThumbCache.has(iconP)) return charThumbCache.get(iconP);
  let dataUrl = '';
  try {
    if (fs.existsSync(iconP)) {
      dataUrl = 'data:image/png;base64,' + fs.readFileSync(iconP).toString('base64');
    }
  } catch (_) {}
  charThumbCache.set(iconP, dataUrl);
  return dataUrl;
}

function getActiveCharacterPack() {
  if (characterPacks.length === 0) {
    characterPacks = scanPacks();
  }
  const found = characterPacks.find((p) => p.id === petState.characterId);
  if (found) return found;
  if (characterPacks.length > 0) {
    petState.characterId = characterPacks[0].id;
    return characterPacks[0];
  }
  return null;
}

function reloadCharacterPacks() {
  charThumbCache.clear();
  characterPacks = scanPacks();
  const active = getActiveCharacterPack();
  if (active && !active.capabilities.sitting && petState.posture === 'sitting') {
    petState.posture = 'standing';
  }
  refreshTrayMenu();
  return active;
}

function switchCharacter(charId) {
  if (characterPacks.length === 0) characterPacks = scanPacks();
  let pack = characterPacks.find((p) => p.id === charId);
  if (!pack) {
    charThumbCache.clear();
    characterPacks = scanPacks();
    pack = characterPacks.find((p) => p.id === charId);
  }
  if (!pack) return false;
  petState.characterId = pack.id;
  if (!pack.capabilities.sitting && petState.posture === 'sitting') {
    petState.posture = 'standing';
  }
  settingsStore.saveSettings(true);
  updateTrayIconForCharacter(pack);
  refreshTrayMenu();
  windowManager.broadcastState();
  const mainWindow = windowManager.getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:character-changed', pack);
  }
  const chatWindow = windowManager.getChatWindow();
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.webContents.send('chat:context-sync', aiToolsHost.getAiContextSnapshot());
  }
  return true;
}

async function createDesktopShortcut(notifyToast = true) {
  const ok = await platformAdapter.createDesktopShortcut({
    portableRoot: PORTABLE_ROOT,
    appDir: __dirname,
    appPath: app.getAppPath(),
    execPath: process.execPath,
    t,
  });
  const mainWindow = windowManager.getMainWindow();
  if (notifyToast && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(
      'pet:toast',
      ok ? t('mainToast.shortcutCreated') : t('mainToast.shortcutFailed')
    );
  }
  return ok;
}

async function getActivePluginWidgetsAsync() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const widgets = await pluginManager.buildActiveWidgetsAsync(petState.enabledPlugins, petState.pluginConfigs, {
    timeStr: `${hh}:${mm}`,
    platform: platformAdapter.platformName,
    locale: i18n.getLocale(),
  });
  return Array.isArray(widgets) ? widgets : [];
}

function hasAnyEnabledPlugin() {
  const enabled = petState.enabledPlugins || {};
  return Array.isArray(pluginManager.plugins) && pluginManager.plugins.some((p) => Boolean(enabled[p.id]));
}

function stopPluginRefreshTimer() {
  if (pluginRefreshTimer) {
    clearInterval(pluginRefreshTimer);
    pluginRefreshTimer = null;
  }
}

async function refreshActivePluginWidgetsOnly() {
  const seq = ++pluginBroadcastSeq;
  try {
    const widgets = await getActivePluginWidgetsAsync();
    if (seq !== pluginBroadcastSeq || isQuitting) return widgets;
    lastActivePluginWidgets = widgets;
    const mainWindow = windowManager.getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:plugins-update', widgets);
    }
    return widgets;
  } catch (err) {
    console.warn('[ChibiPlugins] Async plugin refresh failed:', err && err.message ? err.message : err);
    return [];
  }
}

function syncPluginRefreshTimer() {
  if (hasAnyEnabledPlugin() && !petState.isHidden && !isQuitting) {
    if (!pluginRefreshTimer) {
      pluginRefreshTimer = setInterval(() => {
        if (!hasAnyEnabledPlugin() || petState.isHidden || isQuitting) {
          syncPluginRefreshTimer();
          return;
        }
        if (windowManager.isSystemInactive() || windowManager.isAutoHiddenByFullscreen()) {
          return;
        }
        refreshActivePluginWidgetsOnly();
      }, 60000);
    }
  } else {
    stopPluginRefreshTimer();
  }
}

async function broadcastPlugins() {
  syncPluginRefreshTimer();
  const seq = ++pluginBroadcastSeq;
  let widgets = [];
  try {
    widgets = await getActivePluginWidgetsAsync();
  } catch (err) {
    console.warn('[ChibiPlugins] Async plugin broadcast failed:', err && err.message ? err.message : err);
  }
  if (seq !== pluginBroadcastSeq || isQuitting) return widgets;
  lastActivePluginWidgets = widgets;
  const mainWindow = windowManager.getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:plugins-update', widgets);
  }
  const controlCenterWindow = windowManager.getControlCenterWindow();
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
  }
  return widgets;
}

function setAppLanguage(nextLang) {
  const normalized = normalizeLanguageSetting(nextLang);
  petState.language = normalized;
  const payload = i18n.setLanguage(normalized);
  settingsStore.saveSettings(true);
  characterPacks = scanPacks();
  updateTrayTooltip();
  refreshTrayMenu();
  windowManager.updateAllWindowTitles();
  for (const win of windowManager.getAllOpenWindows()) {
    try {
      win.webContents.send('i18n:changed', payload);
    } catch (_) {}
  }
  const mainWindow = windowManager.getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    refreshActivePluginWidgetsOnly();
    const activePack = getActiveCharacterPack();
    if (activePack) {
      mainWindow.webContents.send(
        'pet:dialogues-update',
        activePack.hasCustomDialogues === false ? null : activePack.dialogues
      );
    }
  }
  const chatWindow = windowManager.getChatWindow();
  if (chatWindow && !chatWindow.isDestroyed() && aiService) {
    chatWindow.webContents.send('chat:config-sync', aiService.getPublicConfig());
    chatWindow.webContents.send('chat:context-sync', aiToolsHost.getAiContextSnapshot());
  }
  const controlCenterWindow = windowManager.getControlCenterWindow();
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
  }
  return payload;
}

function buildControlCenterPayload() {
  if (characterPacks.length === 0) {
    characterPacks = scanPacks();
  }
  const activePack = getActiveCharacterPack();
  windowManager.getTargetDisplay();
  const displays = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  return {
    state: {
      characterId: petState.characterId,
      displayIndex: petState.displayIndex,
      displayId: petState.displayId,
      mode: petState.mode,
      posture: petState.posture,
      sizeKey: petState.sizeKey,
      autoLaunch: petState.autoLaunch,
      musicBarEnabled: petState.musicBarEnabled,
      lyricsEnabled: petState.lyricsEnabled,
      desktopLyrics: petState.desktopLyrics,
      lyricOffsets: petState.lyricOffsets,
      musicBeatEnabled: petState.musicBeatEnabled,
      singleImageMotion: petState.singleImageMotion,
      activeRigProfile: (activePack && activePack.rigProfile) || 'generic',
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
      sfxEnabled: petState.sfxEnabled,
      sedentaryEnabled: petState.sedentaryEnabled,
      fullscreenAutoHide: petState.fullscreenAutoHide,
      ecoIdleFps: petState.ecoIdleFps,
      clickThroughLock: petState.clickThroughLock,
      isHidden: petState.isHidden,
      autoCheckUpdates: petState.autoCheckUpdates,
      language: petState.language,
      pomodoroActive: pomodoroState.active,
      pomodoroPaused: pomodoroState.paused,
      canSit: Boolean(activePack && activePack.capabilities && activePack.capabilities.sitting),
    },
    updateState: appUpdater ? appUpdater.getState() : null,
    activeShortcuts: { ...activeShortcuts },
    customShortcuts: { ...(petState.customShortcuts || {}) },
    defaultShortcuts: { ...DEFAULT_CUSTOM_SHORTCUTS },
    shortcutConflicts: failedShortcuts.map((s) => ({
      id: s.id,
      accelerator: s.accelerator,
      label: s.labelKey ? t(s.labelKey) : s.label || '',
      reason: s.reason || 'os_conflict',
      custom: Boolean(s.custom),
    })),
    diagState: windowManager.getDiagState(),
    displays: displays.map((d, idx) => ({
      index: idx,
      id: d.id,
      label: t('control.appearance.displayLabel', {
        index: idx + 1,
        role: d.id === primaryId ? t('control.appearance.displayPrimary') : t('control.appearance.displaySecondary'),
        width: d.bounds.width,
        height: d.bounds.height,
      }),
    })),
    characters: characterPacks.map((p) => {
      const cap = (p && p.capabilities) || {};
      const hasMultiExpression = Boolean(cap.blink || cap.happy || cap.sittingBlink || cap.sittingHappy);
      const hasExtraPoses = Boolean(
        cap.dangling || cap.danglingHigh || cap.falling || cap.danglingLayered || cap.danglingHighLayered
      );
      const poseCount =
        1 +
        (cap.blink ? 1 : 0) +
        (cap.happy ? 1 : 0) +
        (cap.sitting ? 1 : 0) +
        (cap.sittingBlink ? 1 : 0) +
        (cap.sittingHappy ? 1 : 0) +
        (cap.dangling ? 1 : 0) +
        (cap.danglingHigh ? 1 : 0) +
        (cap.falling ? 1 : 0);
      return {
        id: p.id,
        name: p.name,
        rigProfile: p.rigProfile || 'generic',
        canSit: Boolean(cap.sitting),
        poseCount,
        capabilities: {
          sitting: Boolean(cap.sitting),
          eyeTracking: Boolean(cap.eyeTracking),
          cheekPinch: Boolean(cap.cheekPinch),
          multiExpression: hasMultiExpression,
          extraPoses: hasExtraPoses,
          layered: Boolean(cap.danglingLayered || cap.danglingHighLayered || (p.layeredAssets && p.layeredAssets.hasAny)),
          blink: Boolean(cap.blink),
          happy: Boolean(cap.happy),
        },
        thumb: getCharThumbDataUrl(p),
      };
    }),
    plugins: pluginManager.getListWithState(petState.enabledPlugins, petState.pluginConfigs),
    platform: {
      name: platformAdapter.platformName,
      keyEncryptionLabel:
        typeof platformAdapter.getKeyEncryptionLabel === 'function'
          ? platformAdapter.getKeyEncryptionLabel(t)
          : platformAdapter.keyEncryptionLabel,
      supportsDesktopShortcut: platformAdapter.supportsDesktopShortcut,
    },
    aiConfig: aiService ? aiService.getPublicConfig() : null,
  };
}

// === Global Shortcuts & Desktop Lyrics Toggle ===
function toggleDesktopLyricsShortcut() {
  const nextEnabled = !(petState.desktopLyrics && petState.desktopLyrics.enabled);
  const patch = { enabled: nextEnabled };
  if (nextEnabled) {
    if (!petState.musicBarEnabled) petState.musicBarEnabled = true;
    if (!petState.lyricsEnabled) petState.lyricsEnabled = true;
  }
  petState.desktopLyrics = sanitizeDesktopLyrics(patch, petState.desktopLyrics);
  settingsStore.saveSettings();
  if (petState.isHidden) {
    windowManager.syncHiddenLyricsOverlayState();
  } else if (mediaBridgeService.shouldRunBridge()) {
    mediaBridgeService.startSmtcBridge();
  }
  windowManager.broadcastState();
  if (!petState.isHidden) {
    windowManager.sendPetToast(
      nextEnabled
        ? petState.desktopLyrics.locked
          ? t('pet.toast.desktopLyricsOnLocked')
          : t('pet.toast.desktopLyricsOn')
        : t('pet.toast.desktopLyricsOff')
    );
  }
}

function toggleDesktopLyricsLockShortcut() {
  if (!petState.desktopLyrics || !petState.desktopLyrics.enabled) {
    if (!petState.isHidden) {
      windowManager.sendPetToast(t('pet.toast.desktopLyricsNotEnabled'));
    }
    return;
  }
  const nextLocked = !petState.desktopLyrics.locked;
  petState.desktopLyrics = sanitizeDesktopLyrics({ locked: nextLocked }, petState.desktopLyrics);
  settingsStore.saveSettings();
  windowManager.broadcastState();
  const mainWindow = windowManager.getMainWindow();
  if (nextLocked && mainWindow && !mainWindow.isDestroyed()) {
    windowManager.forceCursorResync();
  }
  if (!petState.isHidden) {
    windowManager.sendPetToast(
      nextLocked ? t('pet.toast.desktopLyricsLocked') : t('pet.toast.desktopLyricsUnlocked')
    );
  }
}

const GLOBAL_SHORTCUT_SPECS = [
  {
    id: 'palette',
    accelerator: 'CommandOrControl+Alt+K',
    fallbacks: ['CommandOrControl+Alt+Shift+K', 'CommandOrControl+Alt+F12'],
    labelKey: 'shortcuts.palette',
    action: () => windowManager.togglePaletteWindow(),
  },
  {
    id: 'chat',
    accelerator: 'CommandOrControl+Alt+Shift+C',
    fallbacks: ['CommandOrControl+Alt+F7', 'CommandOrControl+Alt+C'],
    labelKey: 'shortcuts.chat',
    action: () => windowManager.toggleChatWindow('chat'),
  },
  {
    id: 'snip',
    accelerator: 'CommandOrControl+Alt+Shift+S',
    fallbacks: ['CommandOrControl+Alt+F8', 'CommandOrControl+Alt+S'],
    labelKey: 'shortcuts.snip',
    action: () => snipService.startScreenSnip(),
  },
  {
    id: 'todo',
    accelerator: 'CommandOrControl+Alt+Shift+T',
    fallbacks: ['CommandOrControl+Alt+F9', 'CommandOrControl+Alt+T'],
    labelKey: 'shortcuts.todo',
    action: () => windowManager.toggleTodoWindow('todo'),
  },
  {
    id: 'lock',
    accelerator: 'CommandOrControl+Alt+Shift+L',
    fallbacks: ['CommandOrControl+Alt+F10', 'CommandOrControl+Alt+L'],
    labelKey: 'shortcuts.lock',
    action: () => windowManager.setClickThroughLock(!petState.clickThroughLock),
  },
  {
    id: 'toggleHide',
    accelerator: 'CommandOrControl+Alt+Shift+H',
    fallbacks: ['CommandOrControl+Alt+F11', 'CommandOrControl+Alt+H'],
    labelKey: 'shortcuts.toggleHide',
    action: () => windowManager.setPetHidden(!petState.isHidden),
  },
  {
    id: 'desktopLyrics',
    accelerator: 'CommandOrControl+Alt+Shift+Y',
    fallbacks: ['CommandOrControl+Alt+F6', 'CommandOrControl+Alt+Y'],
    labelKey: 'shortcuts.desktopLyrics',
    action: () => toggleDesktopLyricsShortcut(),
  },
  {
    id: 'desktopLyricsLock',
    accelerator: 'CommandOrControl+Alt+Shift+U',
    fallbacks: ['CommandOrControl+Alt+F5', 'CommandOrControl+Alt+U'],
    labelKey: 'shortcuts.desktopLyricsLock',
    action: () => toggleDesktopLyricsLockShortcut(),
  },
];

function getConfiguredShortcutAccelerator(spec) {
  if (!spec) return '';
  if (
    CUSTOMIZABLE_SHORTCUT_IDS.includes(spec.id) &&
    petState.customShortcuts &&
    typeof petState.customShortcuts[spec.id] === 'string' &&
    petState.customShortcuts[spec.id]
  ) {
    return petState.customShortcuts[spec.id];
  }
  return spec.accelerator;
}

function getShortcutAccelerator(id) {
  if (activeShortcuts && activeShortcuts[id]) return activeShortcuts[id];
  const spec = GLOBAL_SHORTCUT_SPECS.find((s) => s.id === id);
  return getConfiguredShortcutAccelerator(spec);
}

function registerGlobalShortcuts() {
  shortcutsRecordingPaused = false;
  globalShortcut.unregisterAll();
  activeShortcuts = {};
  failedShortcuts = [];

  const configuredPrimaries = new Set(
    GLOBAL_SHORTCUT_SPECS.map((s) => getConfiguredShortcutAccelerator(s)).filter(Boolean)
  );

  for (const spec of GLOBAL_SHORTCUT_SPECS) {
    const configured = getConfiguredShortcutAccelerator(spec);
    const isCustom =
      CUSTOMIZABLE_SHORTCUT_IDS.includes(spec.id) &&
      Boolean(petState.customShortcuts && petState.customShortcuts[spec.id]);
    const candidates = isCustom
      ? [configured]
      : [
          configured,
          ...(Array.isArray(spec.fallbacks)
            ? spec.fallbacks.filter((fb) => fb && !configuredPrimaries.has(fb))
            : []),
        ];
    let registeredAccel = '';
    for (const candidate of candidates) {
      if (!candidate) continue;
      let ok = false;
      try {
        ok = Boolean(globalShortcut.register(candidate, spec.action));
      } catch (err) {
        console.warn(`[ChibiPet] Failed to register global shortcut ${candidate}:`, err.message);
      }
      if (ok) {
        registeredAccel = candidate;
        if (!isCustom && candidate !== configured) {
          console.warn(
            `[ChibiPet] Global shortcut ${configured} in use; fell back to ${candidate} (${t(spec.labelKey)})`
          );
        }
        break;
      }
    }
    if (registeredAccel) {
      activeShortcuts[spec.id] = registeredAccel;
    } else {
      activeShortcuts[spec.id] = configured;
      failedShortcuts.push({
        id: spec.id,
        accelerator: configured,
        labelKey: spec.labelKey,
        reason: 'os_conflict',
        custom: isCustom,
      });
      console.warn(`[ChibiPet] Global shortcut conflict (already in use): ${configured} (${t(spec.labelKey)})`);
    }
  }
  windowManager.recordMainDiag(
    `shortcuts:reg(custom=${Object.keys(petState.customShortcuts || {}).length},conflicts=${failedShortcuts.length})`
  );
}

function pauseGlobalShortcutsForRecording() {
  if (shortcutsRecordingPaused) return;
  shortcutsRecordingPaused = true;
  try {
    globalShortcut.unregisterAll();
  } catch (_) {}
}

function resumeGlobalShortcutsIfPaused() {
  if (!shortcutsRecordingPaused) return;
  registerGlobalShortcuts();
  refreshTrayMenu();
}

// === Auto-Updater & System Tray ===
function initUpdater() {
  appUpdater = createUpdater({
    appDir: __dirname,
    portableRoot: PORTABLE_ROOT,
    netFetch: (url, init) => net.fetch(url, init),
    t,
    onStateChange: (st) => {
      refreshTrayMenu();
      const controlCenterWindow = windowManager.getControlCenterWindow();
      if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
        controlCenterWindow.webContents.send('control:update-state', st);
      }
    },
  });
}

async function triggerManualUpdateCheck() {
  if (!appUpdater) return;
  const st = await appUpdater.checkForUpdates({ silent: false });
  const controlCenterWindow = windowManager.getControlCenterWindow();
  const ccOpen = Boolean(controlCenterWindow && !controlCenterWindow.isDestroyed() && controlCenterWindow.isVisible());
  if (st.status === 'available') {
    windowManager.openControlCenter('system');
    windowManager.sendPetToast(t('mainToast.updateAvailable', { version: st.latestVersion }));
  } else if (st.status === 'up-to-date') {
    windowManager.sendPetToast(t('mainToast.upToDate', { version: st.currentVersion }));
    if (!ccOpen && petState.isHidden) {
      dialog
        .showMessageBox({
          type: 'info',
          title: t('dialog.checkUpdatesTitle'),
          message: t('dialog.upToDateMessage', { version: st.currentVersion }),
        })
        .catch(() => {});
    }
  } else if (st.status === 'error') {
    windowManager.sendPetToast(st.error || t('mainToast.updateCheckFailed'));
    if (!ccOpen && petState.isHidden) {
      dialog
        .showMessageBox({
          type: 'warning',
          title: t('dialog.checkUpdatesTitle'),
          message: st.error || t('dialog.updateCheckErrorFallback'),
        })
        .catch(() => {});
    }
  }
}

function cleanupAppResources() {
  isQuitting = true;
  settingsStore.cancelPendingSave();
  mediaBridgeService.abortActiveLyricsFetch();
  if (settingsLaunchTimer) {
    clearTimeout(settingsLaunchTimer);
    settingsLaunchTimer = null;
  }
  if (updateInitialTimer) {
    clearTimeout(updateInitialTimer);
    updateInitialTimer = null;
  }
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
  globalShortcut.unregisterAll();
  windowManager.stopDiagRecordingForQuit();
  windowManager.stopBackgroundTimers();
  pluginManager.dispose();
  aiToolsHost.cancelAllReminders();
  if (aiService && typeof aiService.abortActive === 'function') {
    aiService.abortActive();
  }
  snipService.destroySnipWindow(true);
  snipService.destroySnipResultWindow();
  if (typeof snipService.cleanupTempFiles === 'function') {
    snipService.cleanupTempFiles();
  }
  windowManager.destroyAllSecondaryWindows();
  destroyTray();
  settingsStore.saveSettings(true);
}

function relaunchUpdatedApp() {
  const controlCenterWindow = windowManager.getControlCenterWindow();
  const reopenSettings = Boolean(controlCenterWindow && !controlCenterWindow.isDestroyed());
  cleanupAppResources();
  const args = process.argv.slice(1).filter((a) => String(a).toLowerCase() !== '--settings');
  if (reopenSettings) args.push('--settings');
  try {
    app.releaseSingleInstanceLock();
  } catch (_) {}
  app.relaunch({ args });
  app.exit(0);
}

function buildUpdateMenuItem() {
  const st = appUpdater ? appUpdater.getState() : { status: 'idle', currentVersion: '2.0.0' };
  if (st.status === 'ready-restart') {
    return {
      label: t('menu.update.readyRestart', { version: st.latestVersion }),
      click: () => relaunchUpdatedApp(),
    };
  }
  if (st.status === 'available') {
    return {
      label: t('menu.update.available', { version: st.latestVersion }),
      click: () => windowManager.openControlCenter('system'),
    };
  }
  if (st.status === 'checking') {
    return { label: t('menu.update.checking'), enabled: false };
  }
  if (st.status === 'downloading') {
    return { label: t('menu.update.downloading'), enabled: false };
  }
  return {
    label: t('menu.update.check', { version: st.currentVersion }),
    click: () => triggerManualUpdateCheck(),
  };
}

function updateTrayIconForCharacter(pack) {
  if (!tray || tray.isDestroyed()) return;
  try {
    let icon =
      pack && pack.trayIconPath
        ? nativeImage.createFromPath(pack.trayIconPath)
        : nativeImage.createEmpty();
    if (icon.isEmpty()) {
      icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray_icon.png'));
    }
    if (!icon.isEmpty()) {
      tray.setImage(icon.resize({ width: 16, height: 16, quality: 'best' }));
    }
  } catch (_) {}
}

function updateTrayTooltip() {
  if (!tray || tray.isDestroyed()) return;
  if (petState.isHidden) {
    tray.setToolTip(t('tray.tooltipHidden'));
  } else if (petState.clickThroughLock) {
    tray.setToolTip(t('tray.tooltipLocked'));
  } else {
    tray.setToolTip(t('tray.tooltipDefault'));
  }
}

function buildContextMenu() {
  if (characterPacks.length === 0) {
    characterPacks = scanPacks();
  }
  const activePack = getActiveCharacterPack();
  const canSit = Boolean(activePack && activePack.capabilities && activePack.capabilities.sitting);

  const characterSubmenu = characterPacks.map((pack) => ({
    label: pack.name,
    type: 'radio',
    checked: activePack && pack.id === activePack.id,
    click: () => switchCharacter(pack.id),
  }));
  const hasDefaultPack = characterPacks.some((p) => p.id === 'mask_girl');
  characterSubmenu.push({ type: 'separator' });
  if (hasDefaultPack) {
    characterSubmenu.push({
      label: t('menu.tray.restoreDefault'),
      enabled: !activePack || activePack.id !== 'mask_girl',
      click: () => switchCharacter('mask_girl'),
    });
  }
  characterSubmenu.push({
    label: t('menu.tray.openStudio'),
    click: () => windowManager.openRigStudio(),
  });

  return Menu.buildFromTemplate([
    {
      label: t('menu.tray.commandPalette'),
      accelerator: getShortcutAccelerator('palette'),
      click: () => windowManager.togglePaletteWindow(),
    },
    { type: 'separator' },
    {
      label: canSit ? t('menu.tray.sit') : t('menu.tray.sitUnavailable'),
      type: 'radio',
      enabled: canSit,
      checked: canSit && petState.posture === 'sitting',
      click: () => {
        if (!canSit) return;
        petState.posture = 'sitting';
        settingsStore.saveSettings();
        windowManager.broadcastState();
        refreshTrayMenu();
      },
    },
    {
      label: t('menu.tray.stand'),
      type: 'radio',
      checked: !canSit || petState.posture === 'standing',
      click: () => {
        petState.posture = 'standing';
        settingsStore.saveSettings();
        windowManager.broadcastState();
        refreshTrayMenu();
      },
    },
    {
      label: t('menu.tray.switchCharacter', { name: activePack ? activePack.name : t('common.default') }),
      submenu: characterSubmenu,
    },
    { type: 'separator' },
    {
      label: t('menu.tray.openChat'),
      accelerator: getShortcutAccelerator('chat'),
      click: () => windowManager.toggleChatWindow('chat'),
    },
    {
      label: t('menu.tray.screenSnip'),
      accelerator: getShortcutAccelerator('snip'),
      click: () => snipService.startScreenSnip(),
    },
    {
      label: t('menu.tray.openTodo'),
      accelerator: getShortcutAccelerator('todo'),
      click: () => windowManager.toggleTodoWindow('todo'),
    },
    { type: 'separator' },
    {
      label: t('menu.tray.openControlCenter'),
      click: () => windowManager.openControlCenter('appearance'),
    },
    buildUpdateMenuItem(),
    {
      label: t('menu.tray.clickThroughLock'),
      accelerator: getShortcutAccelerator('lock'),
      type: 'checkbox',
      checked: petState.clickThroughLock,
      click: (item) => windowManager.setClickThroughLock(item.checked),
    },
    {
      label: petState.isHidden ? t('menu.tray.showPet') : t('menu.tray.hidePet'),
      accelerator: getShortcutAccelerator('toggleHide'),
      click: () => windowManager.setPetHidden(!petState.isHidden),
    },
    { type: 'separator' },
    {
      label: t('menu.tray.quit'),
      click: () => app.quit(),
    },
  ]);
}

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  tray.setContextMenu(buildContextMenu());
}

function destroyTray() {
  if (tray) {
    try {
      if (!tray.isDestroyed()) tray.destroy();
    } catch (_) {}
    tray = null;
  }
}

function createTray() {
  destroyTray();
  const activePack = getActiveCharacterPack();
  const iconPath = (activePack && activePack.trayIconPath) || path.join(__dirname, 'assets', 'tray_icon.png');
  let icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray_icon.png'));
  if (icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'app_icon.png'));
  icon = icon.resize({ width: 16, height: 16, quality: 'best' });

  try {
    tray = new Tray(icon, TRAY_GUID);
  } catch (_) {
    tray = new Tray(icon);
  }
  updateTrayTooltip();
  refreshTrayMenu();

  tray.on('click', () => {
    windowManager.requestDiagDump('tray-click');
    refreshTrayMenu();
    tray.popUpContextMenu();
  });
  tray.on('right-click', () => {
    windowManager.requestDiagDump('tray-right-click');
  });
}

// =========================================================================
// IPC Registration (modularized under src/main/ipc/*, all sender-guarded)
// =========================================================================
registerAllIpc({
  ipcMain,
  screen,
  shell,
  dialog,
  clipboard,
  nativeImage,
  i18n,
  t,
  petState,
  settingsStore,
  windowManager,
  snipService,
  mediaBridgeService,
  aiToolsHost,
  pluginManager,
  commandPaletteService,
  portableRoot: PORTABLE_ROOT,
  charactersDir: CHARACTERS_DIR,
  maxStudioPngBytes: MAX_STUDIO_PNG_BYTES,
  maxStudioTotalBytes: MAX_STUDIO_TOTAL_BYTES,
  qcEnabled: QC_ENABLED,
  debugLogEnabled: DEBUG_LOG_ENABLED,
  externalTodoAddedAt,
  lastPluginActionAt,
  globalShortcutSpecs: GLOBAL_SHORTCUT_SPECS,
  getAiService: () => aiService,
  getAppUpdater: () => appUpdater,
  scanPacks,
  getCharacterPacks: () => characterPacks,
  setCharacterPacks: (packs) => {
    characterPacks = packs;
  },
  getActiveCharacterPack,
  reloadCharacterPacks,
  switchCharacter,
  updateTrayIconForCharacter,
  getActivePluginWidgetsAsync,
  incrementPluginBroadcastSeq: () => ++pluginBroadcastSeq,
  getPluginBroadcastSeq: () => pluginBroadcastSeq,
  getLastActivePluginWidgets: () => lastActivePluginWidgets,
  setLastActivePluginWidgets: (widgets) => {
    lastActivePluginWidgets = widgets;
  },
  getPomodoroState: () => pomodoroState,
  setPomodoroState: (st) => {
    pomodoroState = st;
  },
  getInstallingPack: () => installingPack,
  setInstallingPack: (v) => {
    installingPack = Boolean(v);
  },
  isQuitting: () => isQuitting,
  broadcastPlugins,
  setAppLanguage,
  refreshTrayMenu,
  buildContextMenu,
  createDesktopShortcut,
  buildControlCenterPayload,
  getConfiguredShortcutAccelerator,
  pauseGlobalShortcutsForRecording,
  resumeGlobalShortcutsIfPaused,
  registerGlobalShortcuts,
  getFailedShortcuts: () => failedShortcuts,
  relaunchUpdatedApp,
});

// =========================================================================
// App Single-Instance Lock & Lifecycle Coordination
// =========================================================================
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.exit(0);
} else {
  app.on('second-instance', (_event, argv) => {
    const wantSettings = Array.isArray(argv) && argv.some((a) => String(a).toLowerCase() === '--settings');
    if (wantSettings) {
      windowManager.openControlCenter('appearance');
      return;
    }
    if (petState.isHidden) windowManager.setPetHidden(false);
    if (petState.clickThroughLock) windowManager.setClickThroughLock(false);
    windowManager.promoteAboveTaskbar();
    windowManager.openControlCenter('appearance');
  });

  app.whenReady().then(() => {
    settingsStore.loadSettings();
    initUpdater();
    aiService = new AiService(PORTABLE_ROOT, { i18n });
    pluginManager.scan();
    syncPluginRefreshTimer();
    reloadCharacterPacks();
    registerGlobalShortcuts();
    windowManager.createMainWindow();
    createTray();
    // NOTE: todoWindow & chatWindow are intentionally NOT pre-warmed at startup to save idle RAM!

    if (process.argv.some((a) => String(a).toLowerCase() === '--settings')) {
      settingsLaunchTimer = setTimeout(() => {
        settingsLaunchTimer = null;
        if (!isQuitting) windowManager.openControlCenter('appearance');
      }, 260);
    } else if (characterPacks.length === 0) {
      settingsLaunchTimer = setTimeout(() => {
        settingsLaunchTimer = null;
        if (!isQuitting) windowManager.openControlCenter('characters');
      }, 320);
    }

    const runQuietUpdateCheck = async () => {
      if (!petState.autoCheckUpdates || !appUpdater || isQuitting) return;
      const st = await appUpdater.checkForUpdates({ silent: true });
      if (st && st.status === 'available') {
        windowManager.sendPetToast(t('mainToast.updateAvailableQuiet', { version: st.latestVersion }));
      }
    };
    updateInitialTimer = setTimeout(runQuietUpdateCheck, 6500);
    updateCheckTimer = setInterval(runQuietUpdateCheck, 12 * 60 * 60 * 1000);
    if (updateCheckTimer.unref) updateCheckTimer.unref();

    screen.on('display-metrics-changed', (_ev, _disp, changed) => {
      windowManager.handleDisplayMetricsChanged(changed);
    });
    screen.on('display-added', () => {
      windowManager.handleDisplayAdded();
    });
    screen.on('display-removed', () => {
      windowManager.handleDisplayRemoved();
    });

    windowManager.syncPowerSource();
    powerMonitor.on('suspend', () => windowManager.handlePowerPause('suspend'));
    powerMonitor.on('lock-screen', () => windowManager.handlePowerPause('lock-screen'));
    powerMonitor.on('resume', () => windowManager.handlePowerWake('resume'));
    powerMonitor.on('unlock-screen', () => windowManager.handlePowerWake('unlock-screen'));
    powerMonitor.on('on-battery', () => windowManager.handlePowerSourceChanged(true));
    powerMonitor.on('on-ac', () => windowManager.handlePowerSourceChanged(false));
  });

  app.on('will-quit', () => {
    cleanupAppResources();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    settingsStore.cancelPendingSave();
    mediaBridgeService.abortActiveLyricsFetch();
    windowManager.stopBackgroundTimers();
    pluginManager.dispose();
    destroyTray();
  });

  process.on('SIGINT', () => {
    isQuitting = true;
    mediaBridgeService.stopSmtcBridge();
    destroyTray();
    app.quit();
  });

  process.on('SIGTERM', () => {
    isQuitting = true;
    mediaBridgeService.stopSmtcBridge();
    destroyTray();
    app.quit();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
