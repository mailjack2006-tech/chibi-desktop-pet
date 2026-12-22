const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage, globalShortcut, powerMonitor, shell, clipboard, desktopCapturer, net, dialog } = require('electron');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { scanCharacterPacks } = require('./characters_loader');
const { AiService } = require('./ai_service');
const platformAdapter = require('./platform');
const { DEFAULT_CUSTOM_THEME, HEX_COLOR_RE } = require('./shared_presets');
const { createLyricsFetcher } = require('./src/main/lyrics');
const {
  exportChibiPack,
  installChibiPack,
  loadDialoguesFromDir,
  saveDialoguesToDir,
} = require('./src/main/chibipack');
const { PluginManager } = require('./src/main/plugins_loader');
const { createUpdater, isAllowedGithubUrl } = require('./src/main/updater');
const {
  ALLOWLISTED_APPS,
  formatDurationZh,
  resolveSafeTarget,
  matchLocalCommand,
} = require('./local_assistant');

const PORTABLE_ROOT =
  path.basename(__dirname).toLowerCase() === 'app' &&
  fs.existsSync(path.join(__dirname, '..', 'characters'))
    ? path.resolve(__dirname, '..')
    : __dirname;
const SETTINGS_PATH = path.join(PORTABLE_ROOT, 'settings.json');
const CHARACTERS_DIR = path.join(PORTABLE_ROOT, 'characters');
// Fixed persistent GUID so Windows always reuses the EXACT same single System Tray slot
const TRAY_GUID = 'a9c4e2d7-6b18-4f5a-8c3d-1e7b9a4f6c08';

let mainWindow = null;
let todoWindow = null;
let chatWindow = null;
let rigStudioWindow = null;
let controlCenterWindow = null;
let snipWindow = null;
let snipResultWindow = null;
let tray = null;
let characterPacks = [];
const charThumbCache = new Map();
let aiService = null;
const pluginManager = new PluginManager(PORTABLE_ROOT, __dirname);
const lyricsFetcher = createLyricsFetcher(net);
let appUpdater = null;
let updateCheckTimer = null;
let updateInitialTimer = null;
let lastMusicBrief = '';
const activeReminders = []; // [{ id, message, fireAt, timer }]
const pendingConfirmations = new Map(); // id -> { kind, title, detail, target, appKey, expiresAt }

const petState = {
  characterId: '',
  displayIndex: 0, // Multi-monitor docking index (0 = primary)
  mode: 'live2d', // 'live2d' | 'quiet'
  posture: 'standing', // 'standing' | 'sitting'
  sizeKey: 'medium', // 'small' | 'medium' | 'large'
  xRatio: 0.78, // saved horizontal position across restarts (0..1 of overlay width)
  autoLaunch: false, // Windows login autostart
  musicBarEnabled: true, // Windows SMTC Smart Music Status Bar
  lyricsEnabled: true, // Free zero-login LRCLIB synced lyrics
  musicBeatEnabled: false, // Optional subtle head-nod & foot-tap beat mode (zero background clutter)
  uiTheme: 'ios-light', // 'ios-light' (明亮) | 'ios-dark' (黑暗) | 'warm-editorial' (系統推薦) | 'custom' (自訂色彩)
  customTheme: { bg: '#F6F8F7', accent: '#0F766E', text: '' },
  sfxEnabled: false, // Optional gentle WebAudio micro-SFX (default muted)
  hasSeenWelcome: false, // First-run onboarding guide card state
  sedentaryEnabled: true, // Activity-aware 50-min continuous work detector
  fullscreenAutoHide: true, // Auto-hide & pause rendering during fullscreen games / videos
  ecoIdleFps: true, // Dynamic 30fps calm idle / 60fps active interaction
  todos: [], // Persisted quick todo items [{ id, text, done }]
  enabledPlugins: {}, // { [pluginId]: boolean } (opt-in, default OFF -> 0 idle RAM)
  pluginConfigs: {}, // { [pluginId]: { ...fields } }
  autoCheckUpdates: true, // Quiet background check on GitHub Releases
  clickThroughLock: false, // Ephemeral pass-through lock
  isHidden: false, // Ephemeral manual hide
};

let pomodoroState = { active: false, paused: false };
let todoVisible = false;
let todoLastToggleTime = 0;
let todoDestroyTimer = null;
let chatVisible = false;
let chatLastToggleTime = 0;
let chatDestroyTimer = null;
let chatCustomPos = null; // Remember user's dragged position cleanly!
let todoCustomPos = null;
let isAutoHiddenByFullscreen = false;
let fullscreenRestoreTimer = null;
let isQuitting = false;
let saveTimer = null;

// Memory-only Clipboard History (never persisted to disk for privacy!)
const clipboardHistory = []; // max 8 items [{ id, text, ts }]
let lastClipboardText = '';
let clipboardTimer = null;
let clipboardPaused = false;

function isSensitiveClipboardText(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  // Common API keys, tokens, JWTs, PEM private keys
  if (/(?:^|\s)(?:sk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{24,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{16,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._-]{20,})/i.test(s)) {
    return true;
  }
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i.test(s)) return true;
  if (/^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}$/.test(s)) return true;
  // Compact single-token high-entropy password (no whitespace, not URL/path, 10..64 chars, >=3 char classes + symbol)
  if (
    s.length >= 10 &&
    s.length <= 64 &&
    !/\s/.test(s) &&
    !/^https?:\/\//i.test(s) &&
    !/^[a-zA-Z]:[\\/]/.test(s) &&
    !/[\u4e00-\u9fff]/.test(s)
  ) {
    const hasLower = /[a-z]/.test(s);
    const hasUpper = /[A-Z]/.test(s);
    const hasDigit = /\d/.test(s);
    const hasSpecial = /[^A-Za-z0-9._-]/.test(s);
    const classes = Number(hasLower) + Number(hasUpper) + Number(hasDigit) + Number(hasSpecial);
    if (classes >= 3 && hasSpecial) return true;
  }
  return false;
}

function isValidUiTheme(t) {
  return t === 'ios-light' || t === 'ios-dark' || t === 'warm-editorial' || t === 'custom';
}

function sanitizeCustomTheme(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const bg = HEX_COLOR_RE.test(String(src.bg || '').trim())
    ? String(src.bg).trim().toUpperCase()
    : DEFAULT_CUSTOM_THEME.bg;
  const accent = HEX_COLOR_RE.test(String(src.accent || '').trim())
    ? String(src.accent).trim().toUpperCase()
    : DEFAULT_CUSTOM_THEME.accent;
  const text = HEX_COLOR_RE.test(String(src.text || '').trim())
    ? String(src.text).trim().toUpperCase()
    : '';
  return { bg, accent, text };
}

function getThemePayload() {
  return {
    theme: petState.uiTheme,
    customTheme: petState.customTheme,
  };
}

function hardenWindow(win) {
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => {
      e.preventDefault();
    });
  } catch (_) {}
}

function isFromWin(event, ...wins) {
  if (!event || !event.sender) return false;
  return wins.some((w) => w && !w.isDestroyed() && w.webContents === event.sender);
}

function getCharThumbDataUrl(pack) {
  const iconP = (pack && pack.trayIconPath) || (pack && pack.dir ? path.join(pack.dir, 'idle.png') : '') || path.join(__dirname, 'assets', 'tray_icon.png');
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

function sanitizeTodos(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const text = String(item.text || '').trim().slice(0, 120);
    if (!text) continue;
    const id = String(item.id || `${Date.now()}_${out.length}`).slice(0, 48);
    out.push({ id, text, done: Boolean(item.done) });
  }
  return out;
}

function getActiveCharacterPack() {
  if (characterPacks.length === 0) {
    characterPacks = scanCharacterPacks(PORTABLE_ROOT);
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
  characterPacks = scanCharacterPacks(PORTABLE_ROOT);
  const active = getActiveCharacterPack();
  if (active && !active.capabilities.sitting && petState.posture === 'sitting') {
    petState.posture = 'standing';
  }
  refreshTrayMenu();
  return active;
}

function updateTrayIconForCharacter(pack) {
  if (!tray || tray.isDestroyed()) return;
  try {
    let icon = pack && pack.trayIconPath ? nativeImage.createFromPath(pack.trayIconPath) : nativeImage.createEmpty();
    if (icon.isEmpty()) {
      icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray_icon.png'));
    }
    if (!icon.isEmpty()) {
      tray.setImage(icon.resize({ width: 16, height: 16, quality: 'best' }));
    }
  } catch (_) {}
}

function clearActiveCharacter() {
  petState.characterId = '';
  petState.posture = 'standing';
  saveSettings(true);
  updateTrayIconForCharacter(null);
  refreshTrayMenu();
  broadcastState();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:character-changed', null);
  }
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
  }
}

function switchCharacter(charId) {
  if (characterPacks.length === 0) characterPacks = scanCharacterPacks(PORTABLE_ROOT);
  let pack = characterPacks.find((p) => p.id === charId);
  if (!pack) {
    charThumbCache.clear();
    characterPacks = scanCharacterPacks(PORTABLE_ROOT);
    pack = characterPacks.find((p) => p.id === charId);
  }
  if (!pack) return;
  petState.characterId = pack.id;
  if (!pack.capabilities.sitting && petState.posture === 'sitting') {
    petState.posture = 'standing';
  }
  saveSettings(true);
  updateTrayIconForCharacter(pack);
  refreshTrayMenu();
  broadcastState();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:character-changed', pack);
  }
}

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
      if (typeof raw.characterId === 'string' && raw.characterId.trim()) {
        petState.characterId = raw.characterId.trim();
      }
      if (typeof raw.displayIndex === 'number' && Number.isInteger(raw.displayIndex) && raw.displayIndex >= 0) {
        petState.displayIndex = raw.displayIndex;
      }
      if (raw.mode === 'live2d' || raw.mode === 'quiet') petState.mode = raw.mode;
      if (raw.posture === 'standing' || raw.posture === 'sitting') petState.posture = raw.posture;
      if (raw.sizeKey === 'small' || raw.sizeKey === 'medium' || raw.sizeKey === 'large') petState.sizeKey = raw.sizeKey;
      if (typeof raw.xRatio === 'number' && Number.isFinite(raw.xRatio)) {
        petState.xRatio = Math.max(0.03, Math.min(0.97, raw.xRatio));
      }
      if (typeof raw.autoLaunch === 'boolean') petState.autoLaunch = raw.autoLaunch;
      if (typeof raw.musicBarEnabled === 'boolean') petState.musicBarEnabled = raw.musicBarEnabled;
      if (typeof raw.lyricsEnabled === 'boolean') petState.lyricsEnabled = raw.lyricsEnabled;
      if (typeof raw.musicBeatEnabled === 'boolean') petState.musicBeatEnabled = raw.musicBeatEnabled;
      if (isValidUiTheme(raw.uiTheme)) petState.uiTheme = raw.uiTheme;
      if (raw.customTheme && typeof raw.customTheme === 'object') {
        petState.customTheme = sanitizeCustomTheme(raw.customTheme);
      }
      if (typeof raw.sfxEnabled === 'boolean') petState.sfxEnabled = raw.sfxEnabled;
      if (typeof raw.hasSeenWelcome === 'boolean') petState.hasSeenWelcome = raw.hasSeenWelcome;
      if (typeof raw.sedentaryEnabled === 'boolean') petState.sedentaryEnabled = raw.sedentaryEnabled;
      if (typeof raw.fullscreenAutoHide === 'boolean') petState.fullscreenAutoHide = raw.fullscreenAutoHide;
      if (typeof raw.ecoIdleFps === 'boolean') petState.ecoIdleFps = raw.ecoIdleFps;
      if (Array.isArray(raw.todos)) petState.todos = sanitizeTodos(raw.todos);
      if (raw.enabledPlugins && typeof raw.enabledPlugins === 'object') {
        petState.enabledPlugins = raw.enabledPlugins;
      }
      if (raw.pluginConfigs && typeof raw.pluginConfigs === 'object') {
        petState.pluginConfigs = raw.pluginConfigs;
      }
      if (typeof raw.autoCheckUpdates === 'boolean') petState.autoCheckUpdates = raw.autoCheckUpdates;
    }
  } catch (err) {
    console.warn('[ChibiPet] Failed to load settings.json, using defaults:', err.message);
  }
  try {
    const launchCfg = getLoginLaunchConfig();
    const login = app.getLoginItemSettings(launchCfg);
    if (typeof login.openAtLogin === 'boolean') {
      petState.autoLaunch = login.openAtLogin;
    }
  } catch (_) {}
}

function getLoginLaunchConfig() {
  return platformAdapter.getLoginLaunchConfig(PORTABLE_ROOT, app.getAppPath(), process.execPath);
}

async function createDesktopShortcut(notifyToast = true) {
  const ok = await platformAdapter.createDesktopShortcut({
    portableRoot: PORTABLE_ROOT,
    appDir: __dirname,
    appPath: app.getAppPath(),
    execPath: process.execPath,
  });
  if (notifyToast && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:toast', ok ? '已建立「Chibi 桌寵」單一智慧捷徑' : '建立桌面捷徑失敗');
  }
  return ok;
}

function getActivePluginWidgets() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return pluginManager.buildActiveWidgets(petState.enabledPlugins, petState.pluginConfigs, {
    timeStr: `${hh}:${mm}`,
    platform: platformAdapter.platformName,
  });
}

let pluginRefreshTimer = null;

function hasAnyEnabledPlugin() {
  return Object.values(petState.enabledPlugins || {}).some(Boolean);
}

function syncPluginRefreshTimer() {
  if (hasAnyEnabledPlugin() && !petState.isHidden && !isQuitting) {
    if (!pluginRefreshTimer) {
      pluginRefreshTimer = setInterval(() => {
        if (!hasAnyEnabledPlugin() || petState.isHidden || isQuitting) {
          syncPluginRefreshTimer();
          return;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('pet:plugins-update', getActivePluginWidgets());
        }
      }, 60000);
    }
  } else if (pluginRefreshTimer) {
    clearInterval(pluginRefreshTimer);
    pluginRefreshTimer = null;
  }
}

function broadcastPlugins() {
  syncPluginRefreshTimer();
  const widgets = getActivePluginWidgets();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:plugins-update', widgets);
  }
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
  }
}

let saveInFlight = false;
let saveQueued = false;

function buildSettingsPayload() {
  return JSON.stringify(
    {
      characterId: petState.characterId,
      displayIndex: petState.displayIndex,
      mode: petState.mode,
      posture: petState.posture,
      sizeKey: petState.sizeKey,
      xRatio: Number(petState.xRatio.toFixed(4)),
      autoLaunch: petState.autoLaunch,
      musicBarEnabled: petState.musicBarEnabled,
      lyricsEnabled: petState.lyricsEnabled,
      musicBeatEnabled: petState.musicBeatEnabled,
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
      sfxEnabled: petState.sfxEnabled,
      hasSeenWelcome: petState.hasSeenWelcome,
      sedentaryEnabled: petState.sedentaryEnabled,
      fullscreenAutoHide: petState.fullscreenAutoHide,
      ecoIdleFps: petState.ecoIdleFps,
      todos: petState.todos,
      enabledPlugins: petState.enabledPlugins,
      pluginConfigs: petState.pluginConfigs,
      autoCheckUpdates: petState.autoCheckUpdates,
    },
    null,
    2
  );
}

async function flushSettingsAsync() {
  if (saveInFlight) {
    saveQueued = true;
    return;
  }
  saveInFlight = true;
  try {
    const tmpPath = `${SETTINGS_PATH}.tmp`;
    await fs.promises.writeFile(tmpPath, buildSettingsPayload(), 'utf8');
    await fs.promises.rename(tmpPath, SETTINGS_PATH);
  } catch (err) {
    try {
      await fs.promises.writeFile(SETTINGS_PATH, buildSettingsPayload(), 'utf8');
    } catch (e2) {
      console.warn('[ChibiPet] Failed to save settings.json:', e2.message);
    }
  } finally {
    saveInFlight = false;
    if (saveQueued) {
      saveQueued = false;
      flushSettingsAsync();
    }
  }
}

function saveSettings(immediate = false) {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (immediate) {
    try {
      fs.writeFileSync(SETTINGS_PATH, buildSettingsPayload(), 'utf8');
    } catch (err) {
      console.warn('[ChibiPet] Failed to save settings.json:', err.message);
    }
  } else {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushSettingsAsync();
    }, 240);
  }
}

function setAutoLaunch(enabled) {
  petState.autoLaunch = Boolean(enabled);
  try {
    const launchCfg = getLoginLaunchConfig();
    app.setLoginItemSettings({
      openAtLogin: petState.autoLaunch,
      path: launchCfg.path,
      args: launchCfg.args,
    });
  } catch (err) {
    console.warn('[ChibiPet] setLoginItemSettings failed:', err.message);
  }
  saveSettings(true);
  refreshTrayMenu();
}

const SIZE_MAP = {
  small: 192,
  medium: 256,
  large: 340,
};

let isIgnoringMouse = true;
let isDragging = false;
let isMenuOpen = false;
let cursorTrackerTimer = null;
let zOrderTimer = null;
let sedentaryTimer = null;
let vitalsTimer = null;
let lastSentCursorX = -99999;
let lastSentCursorY = -99999;
let lastSentOverChild = false;
let lastSentMainIgnoring = true;
let cursorHeartbeatTick = 0;

function forceCursorResync() {
  lastSentCursorX = -99999;
  lastSentCursorY = -99999;
  lastSentMainIgnoring = !isIgnoringMouse;
}

// === Memory-Only Clipboard Quick-History Watcher ===
function startClipboardWatcher() {
  if (clipboardTimer) return;
  try {
    lastClipboardText = (clipboard.readText() || '').trim();
  } catch (_) {}

  clipboardTimer = setInterval(() => {
    try {
      const raw = clipboard.readText();
      if (!raw) return;
      const text = raw.trim();
      if (!text || text.length > 2000 || text === lastClipboardText) return;
      lastClipboardText = text;
      if (clipboardPaused) return;
      if (isSensitiveClipboardText(text)) return;

      const existingIdx = clipboardHistory.findIndex((item) => item.text === text);
      if (existingIdx !== -1) clipboardHistory.splice(existingIdx, 1);
      clipboardHistory.unshift({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        ts: Date.now(),
      });
      if (clipboardHistory.length > 8) clipboardHistory.length = 8;

      if (todoVisible && todoWindow && !todoWindow.isDestroyed()) {
        todoWindow.webContents.send('todo:clipboard-sync', clipboardHistory);
      }
    } catch (_) {}
  }, 1000);
}

function stopClipboardWatcher() {
  if (clipboardTimer) {
    clearInterval(clipboardTimer);
    clipboardTimer = null;
  }
}

// === Activity-aware Sedentary Monitor ===
let activeWorkSeconds = 0;
const SEDENTARY_THRESHOLD_SEC = 50 * 60;
const SEDENTARY_IDLE_ACTIVE_CAP = 60;
const SEDENTARY_BREAK_RESET_SEC = 180;

function startSedentaryMonitor() {
  if (sedentaryTimer) return;
  sedentaryTimer = setInterval(() => {
    if (!petState.sedentaryEnabled || petState.isHidden || isAutoHiddenByFullscreen || !mainWindow || mainWindow.isDestroyed()) return;
    try {
      const idleSec = powerMonitor.getSystemIdleTime();
      if (idleSec < SEDENTARY_IDLE_ACTIVE_CAP) {
        activeWorkSeconds += 5;
        if (activeWorkSeconds >= SEDENTARY_THRESHOLD_SEC) {
          const mins = Math.round(activeWorkSeconds / 60);
          activeWorkSeconds = 0;
          mainWindow.webContents.send('pet:sedentary-nudge', { minutes: mins });
        }
      } else if (idleSec >= SEDENTARY_BREAK_RESET_SEC) {
        activeWorkSeconds = 0;
      }
    } catch (_) {}
  }, 5000);
}

function stopSedentaryMonitor() {
  if (sedentaryTimer) {
    clearInterval(sedentaryTimer);
    sedentaryTimer = null;
  }
}

// === On-demand Lightweight System Vitals (CPU / RAM, only active when Todo popup is visible) ===
let prevCpuTotals = null;

function sampleCpuPercent() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  let pct = 0;
  if (prevCpuTotals) {
    const dIdle = idle - prevCpuTotals.idle;
    const dTotal = total - prevCpuTotals.total;
    if (dTotal > 0) {
      pct = Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100)));
    }
  }
  prevCpuTotals = { idle, total };
  return pct;
}

function emitVitals() {
  if (!todoVisible || !todoWindow || todoWindow.isDestroyed()) return;
  const cpu = sampleCpuPercent();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const ram = totalMem > 0 ? Math.max(0, Math.min(100, Math.round((1 - freeMem / totalMem) * 100))) : 0;
  todoWindow.webContents.send('pet:vitals-update', { cpu, ram });
}

function setVitalsPolling(active) {
  if (active) {
    prevCpuTotals = null;
    sampleCpuPercent();
    setTimeout(() => emitVitals(), 300);
    if (!vitalsTimer) {
      vitalsTimer = setInterval(emitVitals, 2400);
    }
  } else {
    if (vitalsTimer) {
      clearInterval(vitalsTimer);
      vitalsTimer = null;
    }
  }
}

// === Dedicated Lazy-Created True-Rounded Todo + Clipboard Floating Window ===
// Created ONLY on demand and destroyed after 60s idle -> 0 MB idle RAM at rest!
// Includes 10px transparent shadow gutter on all sides for crisp Win10 & Win11 rounded corners!
const WIN_GUTTER = 10;
const TODO_WIN_W = 306 + WIN_GUTTER * 2;
const TODO_WIN_H = 366 + WIN_GUTTER * 2;

function getTodoWindowBounds() {
  const bounds = getOverlayBounds();
  if (todoCustomPos) {
    const cx = Math.round(Math.max(bounds.x + 8, Math.min(bounds.x + bounds.width - TODO_WIN_W - 8, todoCustomPos.x)));
    const cy = Math.round(Math.max(bounds.y + 8, Math.min(bounds.y + bounds.height - TODO_WIN_H - 8, todoCustomPos.y)));
    return { x: cx, y: cy, width: TODO_WIN_W, height: TODO_WIN_H };
  }
  const petDisplaySize = SIZE_MAP[petState.sizeKey] || 256;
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

// Attach native Chinese Edit context menu (Cut/Copy/Paste/SelectAll) to any input-enabled window!
function attachEditContextMenu(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.on('context-menu', (_event, params) => {
    const items = [];
    if (params.isEditable) {
      items.push(
        { label: '貼上', role: 'paste', enabled: params.editFlags.canPaste },
        { label: '複製', role: 'copy', enabled: params.editFlags.canCopy },
        { label: '剪下', role: 'cut', enabled: params.editFlags.canCut },
        { type: 'separator' },
        { label: '全選', role: 'selectAll', enabled: params.editFlags.canSelectAll }
      );
    } else if (params.selectionText && params.selectionText.trim()) {
      items.push({ label: '複製', role: 'copy' });
    }
    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup({ window: win });
    }
  });
}

function ensureTodoWindow() {
  if (todoDestroyTimer) {
    clearTimeout(todoDestroyTimer);
    todoDestroyTimer = null;
  }
  if (todoWindow && !todoWindow.isDestroyed()) return todoWindow;
  const b = getTodoWindowBounds();
  todoWindow = new BrowserWindow({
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
      preload: path.join(__dirname, 'todo_preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  todoWindow.removeMenu();
  hardenWindow(todoWindow);
  attachEditContextMenu(todoWindow);
  platformAdapter.applyAlwaysOnTop(todoWindow, false);
  todoWindow.loadFile(path.join(__dirname, 'todo.html'));

  todoWindow.on('moved', () => {
    if (todoWindow && !todoWindow.isDestroyed() && todoWindow.isVisible()) {
      const b = todoWindow.getBounds();
      todoCustomPos = { x: b.x, y: b.y };
    }
  });

  todoWindow.on('blur', () => {
    if (Date.now() - todoLastToggleTime < 220) return;
    hideTodoWindow();
  });

  todoWindow.on('closed', () => {
    todoVisible = false;
    setVitalsPolling(false);
    todoWindow = null;
  });

  return todoWindow;
}

function showTodoWindow(defaultTab = 'todo') {
  if (petState.isHidden) setPetHidden(false);
  const win = ensureTodoWindow();
  const b = getTodoWindowBounds();
  win.setBounds(b);
  todoVisible = true;
  todoLastToggleTime = Date.now();
  const reveal = () => {
    if (!todoVisible || !win || win.isDestroyed()) return;
    win.webContents.send('todo:sync', petState.todos);
    win.webContents.send('todo:clipboard-sync', clipboardHistory);
    win.webContents.send('todo:theme-sync', getThemePayload());
    win.webContents.send('todo:set-tab', defaultTab);
    win.show();
    win.focus();
    win.webContents.send('todo:focus-input');
    setVitalsPolling(true);
  };
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', reveal);
  } else {
    reveal();
  }
}

function hideTodoWindow(immediateDestroy = false) {
  todoVisible = false;
  isDragging = false;
  setVitalsPolling(false);
  if (todoDestroyTimer) {
    clearTimeout(todoDestroyTimer);
    todoDestroyTimer = null;
  }
  if (todoWindow && !todoWindow.isDestroyed()) {
    if (immediateDestroy) {
      todoWindow.destroy();
      todoWindow = null;
    } else {
      if (todoWindow.isVisible()) todoWindow.hide();
      // Auto-release renderer RAM after 60s of inactivity
      todoDestroyTimer = setTimeout(() => {
        if (!todoVisible && todoWindow && !todoWindow.isDestroyed()) {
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
  if (todoVisible && todoWindow && !todoWindow.isDestroyed() && todoWindow.isVisible()) {
    hideTodoWindow();
  } else {
    showTodoWindow(tab);
  }
}

// === Dedicated Lazy-Created True-Rounded AI Chat + Settings Window ===
// Created ONLY on demand and destroyed after 60s hidden -> 0 MB idle RAM!
const CHAT_WIN_W = 398 + WIN_GUTTER * 2;
const CHAT_WIN_H = 568 + WIN_GUTTER * 2;

function getChatWindowBounds() {
  const bounds = getOverlayBounds();
  if (chatCustomPos) {
    const cx = Math.round(Math.max(bounds.x + 8, Math.min(bounds.x + bounds.width - CHAT_WIN_W - 8, chatCustomPos.x)));
    const cy = Math.round(Math.max(bounds.y + 8, Math.min(bounds.y + bounds.height - CHAT_WIN_H - 8, chatCustomPos.y)));
    return { x: cx, y: cy, width: CHAT_WIN_W, height: CHAT_WIN_H };
  }
  const petDisplaySize = SIZE_MAP[petState.sizeKey] || 256;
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

function getAiContextSnapshot() {
  const pack = getActiveCharacterPack();
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return {
    timeStr: `${hh}:${mm}`,
    characterName: pack ? pack.name : '桌寵',
    charPersona: pack && pack.persona ? pack.persona : '',
    avatarUrl: getCharThumbDataUrl(pack),
    posture: petState.posture,
    musicText: lastMusicBrief,
  };
}

function ensureChatWindow() {
  if (chatDestroyTimer) {
    clearTimeout(chatDestroyTimer);
    chatDestroyTimer = null;
  }
  if (chatWindow && !chatWindow.isDestroyed()) return chatWindow;
  const b = getChatWindowBounds();
  chatWindow = new BrowserWindow({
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
      preload: path.join(__dirname, 'chat_preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  chatWindow.removeMenu();
  hardenWindow(chatWindow);
  attachEditContextMenu(chatWindow);
  platformAdapter.applyAlwaysOnTop(chatWindow, false);
  chatWindow.loadFile(path.join(__dirname, 'chat.html'));

  chatWindow.on('moved', () => {
    if (chatWindow && !chatWindow.isDestroyed() && chatWindow.isVisible()) {
      const b = chatWindow.getBounds();
      chatCustomPos = { x: b.x, y: b.y };
    }
  });

  chatWindow.on('closed', () => {
    chatVisible = false;
    chatWindow = null;
  });
  return chatWindow;
}

function showChatWindow(defaultTab = 'chat') {
  if (petState.isHidden) setPetHidden(false);
  if (todoVisible) hideTodoWindow();
  const win = ensureChatWindow();
  win.setBounds(getChatWindowBounds());
  chatVisible = true;
  chatLastToggleTime = Date.now();
  const reveal = () => {
    if (!chatVisible || !win || win.isDestroyed()) return;
    win.webContents.send('chat:theme-sync', getThemePayload());
    win.webContents.send('chat:context-sync', getAiContextSnapshot());
    win.webContents.send('chat:set-tab', defaultTab);
    win.show();
    win.focus();
    win.webContents.send('chat:focus-input');
  };
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', reveal);
  } else {
    reveal();
  }
}

function hideChatWindow(immediateDestroy = false) {
  chatVisible = false;
  isDragging = false;
  if (chatDestroyTimer) {
    clearTimeout(chatDestroyTimer);
    chatDestroyTimer = null;
  }
  if (chatWindow && !chatWindow.isDestroyed()) {
    if (immediateDestroy) {
      chatWindow.destroy();
      chatWindow = null;
    } else {
      if (chatWindow.isVisible()) chatWindow.hide();
      chatDestroyTimer = setTimeout(() => {
        if (!chatVisible && chatWindow && !chatWindow.isDestroyed()) {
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
  if (chatVisible && chatWindow && !chatWindow.isDestroyed() && chatWindow.isVisible()) {
    hideChatWindow();
  } else {
    showChatWindow(tab);
  }
}

function triggerSystemVolume(action) {
  const key = action === 'up' ? 'vol:up' : action === 'down' ? 'vol:down' : 'vol:mute';
  if (smtcProc) {
    sendBridgeRaw(key);
    return;
  }
  const vk = action === 'up' ? '0xAF' : action === 'down' ? '0xAE' : '0xAD';
  const count = action === 'mute' ? 1 : 3;
  const cmd = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class V{[DllImport("user32.dll")]public static extern void keybd_event(byte b,byte s,uint f,UIntPtr e);}'; for($i=0;$i -lt ${count};$i++){[V]::keybd_event(${vk},0,0,[UIntPtr]::Zero);[V]::keybd_event(${vk},0,2,[UIntPtr]::Zero);Start-Sleep -Milliseconds 25}`;
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true });
}

// === Local Countdown Reminders & Safe One-Click Confirmation Engine ===
function scheduleReminder(seconds, message) {
  const sec = Math.max(5, Math.min(12 * 3600, Math.round(Number(seconds) || 60)));
  const msg = String(message || '設定的時間到囉！').trim().slice(0, 80);
  if (activeReminders.length >= 12) {
    const oldest = activeReminders.shift();
    if (oldest && oldest.timer) clearTimeout(oldest.timer);
  }
  const id = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const fireAt = Date.now() + sec * 1000;
  const entry = { id, message: msg, fireAt, timer: null };
  entry.timer = setTimeout(() => {
    const idx = activeReminders.findIndex((r) => r.id === id);
    if (idx !== -1) activeReminders.splice(idx, 1);
    if (petState.isHidden) setPetHidden(false);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:celebrate');
      mainWindow.webContents.send('pet:toast', `⏰ 提醒時間到：${msg}`);
    }
  }, sec * 1000);
  activeReminders.push(entry);
  return { id, seconds: sec, message: msg, durLabel: formatDurationZh(sec) };
}

function cancelAllReminders() {
  const count = activeReminders.length;
  while (activeReminders.length > 0) {
    const r = activeReminders.pop();
    if (r && r.timer) clearTimeout(r.timer);
  }
  return count;
}

function createConfirmCard(action) {
  const now = Date.now();
  for (const [k, v] of pendingConfirmations.entries()) {
    if (!v || v.expiresAt < now) pendingConfirmations.delete(k);
  }
  const id = `cf_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const record = {
    id,
    kind: action.kind,
    title: String(action.title || '執行外部操作').slice(0, 80),
    detail: String(action.detail || '').slice(0, 140),
    target: String(action.target || ''),
    appKey: action.appKey || '',
    expiresAt: now + 5 * 60 * 1000,
  };
  pendingConfirmations.set(id, record);
  return { id: record.id, kind: record.kind, title: record.title, detail: record.detail };
}

async function executeConfirmedAction(id) {
  const rec = pendingConfirmations.get(id);
  pendingConfirmations.delete(id);
  if (!rec || rec.expiresAt < Date.now()) {
    return { ok: false, error: '此確認已過期，請重新輸入指令' };
  }
  try {
    if (rec.kind === 'open_url') {
      const u = new URL(rec.target);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') {
        return { ok: false, error: '僅允許開啟 HTTP / HTTPS 安全網址' };
      }
      await shell.openExternal(u.href);
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:celebrate');
      return { ok: true, label: `已開啟：${u.hostname}` };
    }
    if (rec.kind === 'open_app') {
      const allowed = ALLOWLISTED_APPS[rec.appKey];
      if (!allowed) return { ok: false, error: '不在允許啟動的系統程式白名單內' };
      if (allowed.uri) {
        await shell.openExternal(allowed.uri);
      } else if (allowed.exe) {
        const child = spawn(allowed.exe, [], { detached: true, stdio: 'ignore', windowsHide: false });
        child.unref();
      }
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:celebrate');
      return { ok: true, label: `已啟動：${allowed.label}` };
    }
    return { ok: false, error: '不支援的操作類型' };
  } catch (err) {
    return { ok: false, error: err.message || '啟動失敗' };
  }
}

// === On-Demand Region Snip Overlay + Native Windows WinRT OCR + Free Zero-Key Translator ===
function destroySnipWindow() {
  if (snipWindow && !snipWindow.isDestroyed()) {
    snipWindow.destroy();
  }
  snipWindow = null;
}

function destroySnipResultWindow() {
  if (snipResultWindow && !snipResultWindow.isDestroyed()) {
    snipResultWindow.destroy();
  }
  snipResultWindow = null;
  forceCursorResync();
}

async function runWindowsNativeOcr(pngDataUrl) {
  const base64 = String(pngDataUrl || '').replace(/^data:image\/png;base64,/, '');
  if (!base64) return { ok: false, text: '', error: 'empty_image' };
  const tmpFile = path.join(os.tmpdir(), `chibi_snip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.png`);
  try {
    fs.writeFileSync(tmpFile, Buffer.from(base64, 'base64'));
    const parsed = await platformAdapter.runNativeOcr(__dirname, tmpFile);
    return { ok: Boolean(parsed && parsed.ok), text: String((parsed && parsed.text) || '').trim(), lang: (parsed && parsed.lang) || '' };
  } catch (err) {
    return { ok: false, text: '', error: err.message };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch (_) {}
  }
}

async function translateTextFree(rawText) {
  const text = String(rawText || '').trim().slice(0, 1200);
  if (!text) return { ok: false, translated: '' };
  const fetcher = net && typeof net.fetch === 'function' ? net.fetch.bind(net) : global.fetch;
  if (typeof fetcher !== 'function') return { ok: false, translated: '' };

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-TW&dt=t&q=${encodeURIComponent(text)}`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetcher(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('').trim();
        const detected = typeof data[2] === 'string' ? data[2] : '';
        if (joined) return { ok: true, translated: joined, detectedLang: detected };
      }
    }
  } catch (_) {}

  try {
    const isLikelyJa = /[\u3040-\u30ff]/.test(text);
    const pair = isLikelyJa ? 'ja|zh-TW' : 'en|zh-TW';
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${encodeURIComponent(pair)}`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5500);
    const res = await fetcher(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (res.ok) {
      const data = await res.json();
      const tr = data && data.responseData && data.responseData.translatedText;
      if (tr && typeof tr === 'string' && !/^PLEASE SELECT|^INVALID/i.test(tr)) {
        return { ok: true, translated: tr.trim(), detectedLang: pair.split('|')[0] };
      }
    }
  } catch (_) {}

  return { ok: false, translated: '' };
}

async function startScreenSnip() {
  destroySnipWindow();
  destroySnipResultWindow();
  try {
    const display = getTargetDisplay();
    const b = display.bounds;
    const sf = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.round(b.width * sf), height: Math.round(b.height * sf) },
    });
    if (!sources || sources.length === 0) return;
    const picked = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
    if (!picked.thumbnail || picked.thumbnail.isEmpty()) return;
    const screenDataUrl = `data:image/jpeg;base64,${picked.thumbnail.toJPEG(90).toString('base64')}`;

    snipWindow = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      frame: false,
      transparent: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true,
      show: false,
      backgroundColor: '#000000',
      webPreferences: {
        preload: path.join(__dirname, 'snip_preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    snipWindow.removeMenu();
    hardenWindow(snipWindow);
    platformAdapter.applyAlwaysOnTop(snipWindow, true);
    snipWindow.loadFile(path.join(__dirname, 'snip.html'));
    snipWindow.webContents.once('did-finish-load', () => {
      if (!snipWindow || snipWindow.isDestroyed()) return;
      snipWindow.webContents.send('snip:init', { screenDataUrl });
      snipWindow.show();
      snipWindow.focus();
    });
    snipWindow.on('closed', () => {
      snipWindow = null;
      forceCursorResync();
    });
  } catch (err) {
    console.warn('[ChibiPet] startScreenSnip failed:', err.message);
    destroySnipWindow();
  }
}

function showSnipResultWindow(imageDataUrl, rect) {
  destroySnipResultWindow();
  const display = getTargetDisplay();
  const b = display.bounds;
  const W = 372 + WIN_GUTTER * 2;
  const H = 296 + WIN_GUTTER * 2;
  let rx = b.x + (rect ? rect.x + rect.w + 14 : Math.round((b.width - W) * 0.5));
  if (rx + W > b.x + b.width - 12) {
    rx = b.x + (rect ? Math.max(12, rect.x - W - 14) : Math.round((b.width - W) * 0.5));
  }
  let ry = b.y + (rect ? rect.y : Math.round((b.height - H) * 0.35));
  ry = Math.max(b.y + 12, Math.min(b.y + b.height - H - 56, ry));

  snipResultWindow = new BrowserWindow({
    x: Math.round(rx),
    y: Math.round(ry),
    width: W,
    height: H,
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
      preload: path.join(__dirname, 'snip_result_preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  snipResultWindow.removeMenu();
  hardenWindow(snipResultWindow);
  platformAdapter.applyAlwaysOnTop(snipResultWindow, true);
  snipResultWindow.loadFile(path.join(__dirname, 'snip_result.html'));
  snipResultWindow.webContents.once('did-finish-load', async () => {
    if (!snipResultWindow || snipResultWindow.isDestroyed()) return;
    const ocrTag = platformAdapter.ocrLabel || '本機離線 OCR';
    snipResultWindow.webContents.send('snip-res:update', {
      theme: petState.uiTheme,
      customTheme: petState.customTheme,
      imageDataUrl,
      badge: `免金鑰翻譯 · ${ocrTag}`,
      loading: true,
      statusText: `正在透過 ${ocrTag} 辨識文字...`,
    });
    snipResultWindow.show();
    snipResultWindow.focus();

    const ocr = await runWindowsNativeOcr(imageDataUrl);
    if (!snipResultWindow || snipResultWindow.isDestroyed()) return;
    const ocrText = (ocr && ocr.text) || '';
    if (!ocrText) {
      snipResultWindow.webContents.send('snip-res:update', {
        ocrText: '',
        loading: false,
        resultText: '此區域未偵測到純文字（可能是圖片、圖表或特殊字體）。\n你可以點右下角「丟給 AI 深度解題 →」讓視覺 AI 直接看圖說明！',
      });
      return;
    }

    const cjk = (ocrText.match(/[\u4e00-\u9fff]/g) || []).length;
    const kanaOrLatin = (ocrText.match(/[\u3040-\u30ffA-Za-z]/g) || []).length;
    if (cjk >= 4 && kanaOrLatin < 4) {
      snipResultWindow.webContents.send('snip-res:update', {
        ocrText,
        translatedText: ocrText,
        loading: false,
        badge: `免金鑰離線辨識 · ${ocrTag}`,
        resultText: `${ocrText}\n\n（已辨識為中文內容，可直接點「複製譯文」複製文字，或交給 AI 解讀）`,
      });
      return;
    }

    snipResultWindow.webContents.send('snip-res:update', {
      ocrText,
      loading: true,
      statusText: '已辨識原文，正在免費翻譯為繁體中文...',
    });
    const tr = await translateTextFree(ocrText);
    if (!snipResultWindow || snipResultWindow.isDestroyed()) return;
    if (tr.ok && tr.translated) {
      snipResultWindow.webContents.send('snip-res:update', {
        ocrText,
        translatedText: tr.translated,
        loading: false,
        badge: `免金鑰翻譯${tr.detectedLang ? ` (${tr.detectedLang} → 繁中)` : ' · 繁中'}`,
        resultText: tr.translated,
      });
    } else {
      snipResultWindow.webContents.send('snip-res:update', {
        ocrText,
        translatedText: ocrText,
        loading: false,
        badge: '離線 OCR 已完成',
        resultText: `（免費翻譯暫時無法連線，已完整擷取原文可直接複製，或交給 AI 翻譯解題）\n\n${ocrText}`,
      });
    }
  });
  snipResultWindow.on('closed', () => {
    snipResultWindow = null;
    forceCursorResync();
    promoteAboveTaskbar();
  });
}

async function executeAiTool(name, args = {}) {
  try {
    if (
      name !== 'stop_pomodoro' &&
      name !== 'list_reminders' &&
      name !== 'cancel_reminders' &&
      name !== 'start_snip' &&
      aiService &&
      typeof aiService.isToolAllowed === 'function' &&
      !aiService.isToolAllowed(name)
    ) {
      return { ok: false, error: '使用者已在權限設定關閉此類操作', label: '已依權限設定略過' };
    }
    if (name === 'stop_pomodoro') {
      sendPomodoroCmd('stop', 0);
      return { ok: true, label: '已結束番茄鐘' };
    }
    if (name === 'start_snip') {
      setTimeout(() => startScreenSnip(), 120);
      return { ok: true, label: '已開啟螢幕框選翻譯' };
    }
    if (name === 'set_reminder') {
      const rem = scheduleReminder(args.seconds || (args.minutes ? args.minutes * 60 : 60), args.message);
      return { ok: true, label: `已設 ${rem.durLabel}後提醒：${rem.message.slice(0, 16)}` };
    }
    if (name === 'list_reminders') {
      if (activeReminders.length === 0) {
        return { ok: true, label: '目前沒有倒數提醒', replyText: '目前沒有排程中的倒數提醒喔！試試輸入「10分鐘後提醒我喝水」。' };
      }
      const lines = activeReminders.map((r, i) => {
        const left = Math.max(1, Math.round((r.fireAt - Date.now()) / 1000));
        return `${i + 1}. 還有 ${formatDurationZh(left)}：${r.message}`;
      });
      return { ok: true, label: `目前共 ${activeReminders.length} 筆提醒`, replyText: `目前進行中的倒數提醒：\n${lines.join('\n')}` };
    }
    if (name === 'cancel_reminders') {
      const n = cancelAllReminders();
      return {
        ok: true,
        label: n > 0 ? `已取消 ${n} 筆提醒` : '目前沒有提醒',
        replyText: n > 0 ? `已經幫你取消全部 ${n} 筆倒數提醒囉！` : '目前本來就沒有排程中的提醒喔～',
      };
    }
    if (name === 'open_website_or_app') {
      const sq = String(args.searchQuery || '').trim();
      let action = null;
      if (sq) {
        action = {
          kind: 'open_url',
          title: `網頁搜尋：${sq.slice(0, 26)}`,
          detail: `使用 Google 搜尋「${sq}」`,
          target: `https://www.google.com/search?q=${encodeURIComponent(sq)}`,
        };
      } else {
        action = resolveSafeTarget(args.target);
      }
      if (!action) {
        return { ok: false, error: '僅支援白名單常用網站、HTTP(S) 網址與安全內建程式（記事本／計算機／檔案總管等）' };
      }
      const confirmCard = createConfirmCard(action);
      return { ok: true, label: '等待使用者確認執行', confirmCard };
    }
    if (name === 'start_pomodoro') {
      const mode = args.mode === 'break' ? 'break' : 'focus';
      const maxMin = mode === 'break' ? 30 : 120;
      const mins = Math.max(1, Math.min(maxMin, Math.round(Number(args.minutes) || (mode === 'break' ? 5 : 25))));
      sendPomodoroCmd(mode === 'break' ? 'start-break' : 'start', mins);
      return {
        ok: true,
        label: mode === 'break' ? `已啟動 ${mins} 分鐘短休息` : `已啟動 ${mins}:00 專注`,
      };
    }
    if (name === 'control_music') {
      const act = args.action;
      if (act === 'toggle' || act === 'next' || act === 'prev') {
        sendSmtcCommand(act);
        const map = { toggle: '已切換播放／暫停', next: '已切換下一首', prev: '已切換上一首' };
        return { ok: true, label: map[act] };
      }
      return { ok: false, error: '不支援的音樂動作' };
    }
    if (name === 'add_todo') {
      const text = String(args.text || '').trim().slice(0, 120);
      if (!text) return { ok: false, error: '待辦內容不能為空' };
      if (petState.todos.length >= 30) petState.todos.shift();
      petState.todos.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        done: false,
      });
      saveSettings(true);
      if (todoWindow && !todoWindow.isDestroyed()) {
        todoWindow.webContents.send('todo:sync', petState.todos);
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:celebrate');
      }
      return { ok: true, label: `已加入待辦：${text.slice(0, 18)}` };
    }
    if (name === 'control_pet') {
      const doneLabels = [];
      if (args.posture === 'sitting' || args.posture === 'standing') {
        const pack = getActiveCharacterPack();
        if (args.posture === 'sitting' && pack && !pack.capabilities.sitting) {
          doneLabels.push('此角色無坐姿圖');
        } else {
          petState.posture = args.posture;
          doneLabels.push(args.posture === 'sitting' ? '已坐上工作列' : '已起身站立');
        }
      }
      if (args.size === 'small' || args.size === 'medium' || args.size === 'large') {
        petState.sizeKey = args.size;
        const sm = { small: '小', medium: '中', large: '大' };
        doneLabels.push(`已調整為${sm[args.size]}尺寸`);
      }
      if (isValidUiTheme(args.theme)) {
        petState.uiTheme = args.theme;
        const tm = { 'ios-light': '明亮主題', 'ios-dark': '黑暗主題', 'warm-editorial': '系統推薦主題', custom: '自訂色彩主題' };
        doneLabels.push(`已切換${tm[args.theme]}`);
      }
      if (doneLabels.length > 0) {
        saveSettings();
        broadcastState();
        refreshTrayMenu();
      }
      return { ok: true, label: doneLabels.join('、') || '已更新桌寵狀態' };
    }
    if (name === 'control_volume') {
      const act = args.action;
      if (act === 'up' || act === 'down' || act === 'mute') {
        triggerSystemVolume(act);
        const map = { up: '已調高系統音量', down: '已調降系統音量', mute: '已切換系統靜音' };
        return { ok: true, label: map[act] };
      }
      return { ok: false, error: '不支援的音量動作' };
    }
    if (name === 'get_system_status') {
      const cpu = sampleCpuPercent();
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const ram = totalMem > 0 ? Math.round((1 - freeMem / totalMem) * 100) : 0;
      const openTodos = petState.todos.filter((t) => !t.done).length;
      return {
        ok: true,
        label: `系統狀態 CPU ${cpu}% · RAM ${ram}%`,
        cpuPercent: cpu,
        ramPercent: ram,
        music: lastMusicBrief || '未播放',
        posture: petState.posture,
        unfinishedTodos: openTodos,
      };
    }
    return { ok: false, error: '未知工具指令' };
  } catch (err) {
    return { ok: false, error: err.message || '執行失敗' };
  }
}

// === On-Demand Visual Character Rig Studio Window ===
function openRigStudio() {
  if (rigStudioWindow && !rigStudioWindow.isDestroyed()) {
    rigStudioWindow.show();
    rigStudioWindow.focus();
    return;
  }
  rigStudioWindow = new BrowserWindow({
    width: 920 + WIN_GUTTER * 2,
    height: 676 + WIN_GUTTER * 2,
    title: 'Chibi 角色包調校工作台',
    icon: path.join(__dirname, 'assets', platformAdapter.windowIconFile || 'app_icon.ico'),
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
      preload: path.join(__dirname, 'rig_studio_preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  rigStudioWindow.removeMenu();
  hardenWindow(rigStudioWindow);
  attachEditContextMenu(rigStudioWindow);
  rigStudioWindow.loadFile(path.join(__dirname, 'rig_studio.html'));
  rigStudioWindow.webContents.once('did-finish-load', () => {
    if (rigStudioWindow && !rigStudioWindow.isDestroyed()) {
      rigStudioWindow.webContents.send('studio:theme-sync', getThemePayload());
      rigStudioWindow.show();
      rigStudioWindow.focus();
    }
  });
  rigStudioWindow.on('closed', () => {
    rigStudioWindow = null;
    isDragging = false;
    forceCursorResync();
    promoteAboveTaskbar();
  });
}

// === Standalone Lazy-Created Chibi Control Center Window (0 MB idle RAM when closed) ===
function buildControlCenterPayload() {
  if (characterPacks.length === 0) {
    characterPacks = scanCharacterPacks(PORTABLE_ROOT);
  }
  const activePack = getActiveCharacterPack();
  const displays = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  return {
    state: {
      characterId: petState.characterId,
      displayIndex: petState.displayIndex,
      mode: petState.mode,
      posture: petState.posture,
      sizeKey: petState.sizeKey,
      autoLaunch: petState.autoLaunch,
      musicBarEnabled: petState.musicBarEnabled,
      lyricsEnabled: petState.lyricsEnabled,
      musicBeatEnabled: petState.musicBeatEnabled,
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
      sfxEnabled: petState.sfxEnabled,
      sedentaryEnabled: petState.sedentaryEnabled,
      fullscreenAutoHide: petState.fullscreenAutoHide,
      ecoIdleFps: petState.ecoIdleFps,
      clickThroughLock: petState.clickThroughLock,
      isHidden: petState.isHidden,
      autoCheckUpdates: petState.autoCheckUpdates,
      pomodoroActive: pomodoroState.active,
      pomodoroPaused: pomodoroState.paused,
      canSit: Boolean(activePack && activePack.capabilities && activePack.capabilities.sitting),
    },
    updateState: appUpdater ? appUpdater.getState() : null,
    displays: displays.map((d, idx) => ({
      index: idx,
      label: `螢幕 ${idx + 1}${d.id === primaryId ? '（主螢幕）' : '（副螢幕）'} ${d.bounds.width}×${d.bounds.height}`,
    })),
    characters: characterPacks.map((p) => ({
      id: p.id,
      name: p.name,
      rigProfile: p.rigProfile || 'generic',
      canSit: Boolean(p.capabilities && p.capabilities.sitting),
      thumb: getCharThumbDataUrl(p),
    })),
    plugins: pluginManager.getListWithState(petState.enabledPlugins, petState.pluginConfigs),
    platform: {
      name: platformAdapter.platformName,
      keyEncryptionLabel: platformAdapter.keyEncryptionLabel,
      supportsDesktopShortcut: platformAdapter.supportsDesktopShortcut,
    },
    aiConfig: aiService ? aiService.getPublicConfig() : null,
  };
}

function openControlCenter(defaultTab = 'appearance') {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    if (controlCenterWindow.isMinimized()) controlCenterWindow.restore();
    controlCenterWindow.show();
    controlCenterWindow.focus();
    controlCenterWindow.webContents.send('control:set-tab', defaultTab);
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
    return;
  }
  controlCenterWindow = new BrowserWindow({
    width: 820 + WIN_GUTTER * 2,
    height: 604 + WIN_GUTTER * 2,
    title: 'Chibi 控制中心',
    icon: path.join(__dirname, 'assets', platformAdapter.windowIconFile || 'app_icon.ico'),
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
      preload: path.join(__dirname, 'control_center_preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  controlCenterWindow.removeMenu();
  hardenWindow(controlCenterWindow);
  attachEditContextMenu(controlCenterWindow);
  controlCenterWindow.loadFile(path.join(__dirname, 'control_center.html'));
  controlCenterWindow.webContents.once('did-finish-load', async () => {
    if (!controlCenterWindow || controlCenterWindow.isDestroyed()) return;
    if (aiService && aiService.readyPromise) await aiService.readyPromise;
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
    controlCenterWindow.webContents.send('control:set-tab', defaultTab);
    controlCenterWindow.show();
    controlCenterWindow.focus();
  });
  controlCenterWindow.on('closed', () => {
    controlCenterWindow = null;
    isDragging = false;
    forceCursorResync();
    promoteAboveTaskbar();
  });
}

// === Cross-Platform Media & Fullscreen Bridge + Smart LRCLIB Lyrics ===
let mediaBridge = null;
let smtcRetryTimer = null;
let smtcRetryCount = 0;
let smtcStopping = false;
let lastMediaCover = '';
let lastMediaTrackKey = '';
let lastLyricsTrackKey = '';

async function fetchLyricsForTrack(trackKey, rawTitle, rawArtist, duration) {
  if (!petState.lyricsEnabled || !trackKey || !rawTitle) return;
  const synced = await lyricsFetcher.fetchSyncedLyrics(rawTitle, rawArtist, duration);
  if (trackKey === lastLyricsTrackKey && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:lyrics-update', { trackKey, lines: synced });
  }
}

function notifyRendererResetPointer() {
  isDragging = false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('pet:reset-pointer');
    } catch (_) {}
  }
}

function handleFullscreenEvent(isFs) {
  if (!petState.fullscreenAutoHide || petState.isHidden || !mainWindow || mainWindow.isDestroyed()) {
    if (isAutoHiddenByFullscreen && !petState.fullscreenAutoHide) {
      isAutoHiddenByFullscreen = false;
      if (!petState.isHidden && mainWindow && !mainWindow.isDestroyed()) {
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
      mainWindow.webContents.send('pet:eco-pause', true);
      mainWindow.hide();
    }
  } else if (isAutoHiddenByFullscreen) {
    fullscreenRestoreTimer = setTimeout(() => {
      fullscreenRestoreTimer = null;
      if (!isAutoHiddenByFullscreen || petState.isHidden || !mainWindow || mainWindow.isDestroyed()) return;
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

function shouldRunBridge() {
  return (
    (process.platform === 'win32' || process.platform === 'darwin') &&
    !petState.isHidden &&
    !isQuitting &&
    (petState.musicBarEnabled || petState.fullscreenAutoHide)
  );
}

function syncBridgeMonitorBounds() {
  if (!mediaBridge || process.platform !== 'win32') return;
  try {
    const display = getTargetDisplay();
    const phys = screen.dipToScreenRect ? screen.dipToScreenRect(null, display.bounds) : display.bounds;
    const l = Math.round(phys.x);
    const t = Math.round(phys.y);
    const r = Math.round(phys.x + phys.width);
    const b = Math.round(phys.y + phys.height);
    sendBridgeRaw(`fsbounds:${l},${t},${r},${b}`);
  } catch (_) {}
}

function handleBridgeMessage(data) {
  if (!data || typeof data !== 'object') return;
  smtcRetryCount = 0;
  if (data.kind === 'fullscreen') {
    handleFullscreenEvent(Boolean(data.fullscreen));
    return;
  }
  if (!petState.musicBarEnabled) return;
  if (typeof data.cover === 'string') {
    lastMediaCover = data.cover;
  } else if (data.active && data.trackKey === lastMediaTrackKey) {
    data.cover = lastMediaCover;
  }
  if (data.active && data.trackKey) {
    lastMediaTrackKey = data.trackKey;
    lastMusicBrief = data.artist ? `${data.title} - ${data.artist}` : data.title || '';
    if (chatVisible && chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:context-sync', getAiContextSnapshot());
    }
    if (petState.lyricsEnabled && data.trackKey !== lastLyricsTrackKey) {
      lastLyricsTrackKey = data.trackKey;
      fetchLyricsForTrack(data.trackKey, data.title, data.artist, data.duration).catch(() => {});
    }
  } else if (!data.active) {
    lastMediaTrackKey = '';
    lastMediaCover = '';
    lastMusicBrief = '';
    if (chatVisible && chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:context-sync', getAiContextSnapshot());
    }
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:media-update', data);
  }
}

function startSmtcBridge() {
  if (!shouldRunBridge()) return;
  if (mediaBridge) {
    sendBridgeRaw(petState.musicBarEnabled ? 'smtc:on' : 'smtc:off');
    syncBridgeMonitorBounds();
    return;
  }

  if (smtcRetryTimer) {
    clearTimeout(smtcRetryTimer);
    smtcRetryTimer = null;
  }

  smtcStopping = false;
  try {
    const bridge = platformAdapter.createMediaBridge(__dirname, {
      onMessage: handleBridgeMessage,
      onExit: () => {
        if (mediaBridge === bridge) mediaBridge = null;
        if (!smtcStopping && shouldRunBridge() && smtcRetryCount < 5) {
          smtcRetryCount++;
          smtcRetryTimer = setTimeout(() => startSmtcBridge(), 4000);
        }
      },
    });
    if (!bridge) return;
    mediaBridge = bridge;
    if (!petState.musicBarEnabled) {
      sendBridgeRaw('smtc:off');
    }
    syncBridgeMonitorBounds();
  } catch (err) {
    console.warn('[ChibiPet] Failed to start media bridge:', err.message);
  }
}

function stopSmtcBridge() {
  smtcStopping = true;
  if (smtcRetryTimer) {
    clearTimeout(smtcRetryTimer);
    smtcRetryTimer = null;
  }
  const bridge = mediaBridge;
  mediaBridge = null;
  if (bridge && typeof bridge.stop === 'function') {
    bridge.stop();
  }
}

function sendBridgeRaw(line) {
  if (mediaBridge && typeof mediaBridge.sendCommand === 'function') {
    mediaBridge.sendCommand(line);
  }
}

function sendSmtcCommand(cmd) {
  const c = String(cmd || '').trim();
  const allowed = new Set(['toggle', 'prev', 'next', 'repeat']);
  if (allowed.has(c)) {
    sendBridgeRaw(c);
    return;
  }
  if (c.startsWith('seek:')) {
    const sec = Number(c.slice(5));
    if (Number.isFinite(sec) && sec >= 0 && sec <= 86400) {
      sendBridgeRaw(`seek:${sec.toFixed(2)}`);
    }
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const wantSettings = Array.isArray(argv) && argv.some((a) => String(a).toLowerCase() === '--settings');
    if (characterPacks.length === 0) {
      openControlCenter('characters');
      return;
    }
    if (wantSettings) {
      openControlCenter('appearance');
      return;
    }
    if (petState.isHidden) setPetHidden(false);
    if (petState.clickThroughLock) setClickThroughLock(false);
    promoteAboveTaskbar();
    openControlCenter('appearance');
  });
}

function getTargetDisplay() {
  const displays = screen.getAllDisplays();
  if (displays.length === 0) return screen.getPrimaryDisplay();
  const idx = Math.max(0, Math.min(displays.length - 1, petState.displayIndex || 0));
  if (idx !== petState.displayIndex) petState.displayIndex = idx;
  return displays[idx];
}

function getOverlayBounds() {
  const display = getTargetDisplay();
  const full = display.bounds;
  const wa = display.workArea;
  const width = Math.max(200, full.width - 1);
  const height = full.height;
  const taskbarTopY = Math.max(120, wa.y + wa.height - full.y);
  return {
    x: full.x,
    y: full.y,
    width,
    height,
    taskbarTopY,
  };
}

function isPointInsideWin(win, pt, inset = WIN_GUTTER - 2) {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return false;
  try {
    const b = win.getBounds();
    const pad = Math.max(0, inset);
    return pt.x >= b.x + pad && pt.x <= b.x + b.width - pad && pt.y >= b.y + pad && pt.y <= b.y + b.height - pad;
  } catch (_) {
    return false;
  }
}

function setMouseIgnore(ignore, force = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (petState.clickThroughLock) {
    isIgnoringMouse = true;
    mainWindow.setIgnoreMouseEvents(true, { forward: false });
    return;
  }
  const next = Boolean(ignore);
  if (!force && next === isIgnoringMouse) return;
  isIgnoringMouse = next;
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

function startBackgroundTimers() {
  if (!cursorTrackerTimer) {
    cursorTrackerTimer = setInterval(() => {
      if (!mainWindow || mainWindow.isDestroyed() || petState.isHidden || isAutoHiddenByFullscreen) return;
      const pt = screen.getCursorScreenPoint();
      const b = mainWindow.getBounds();
      const relX = pt.x - b.x;
      const relY = pt.y - b.y;
      const insideOverlay = relX >= 0 && relX < b.width && relY >= 0 && relY < b.height;

      const overChildWin =
        isPointInsideWin(chatWindow, pt) ||
        isPointInsideWin(todoWindow, pt) ||
        isPointInsideWin(rigStudioWindow, pt) ||
        isPointInsideWin(controlCenterWindow, pt) ||
        isPointInsideWin(snipResultWindow, pt);

      if (!isDragging && !petState.clickThroughLock) {
        if (overChildWin || !insideOverlay) {
          if (!isIgnoringMouse) setMouseIgnore(true);
        }
      }

      // Always send on cursor movement, child-window occlusion change, main ignore-state change,
      // OR a lightweight 120ms heartbeat while inside bounds so stationary-cursor hover/desync is IMPOSSIBLE!
      cursorHeartbeatTick = (cursorHeartbeatTick + 1) % 6;
      const shouldSend =
        relX !== lastSentCursorX ||
        relY !== lastSentCursorY ||
        overChildWin !== lastSentOverChild ||
        isIgnoringMouse !== lastSentMainIgnoring ||
        (insideOverlay && !overChildWin && !petState.clickThroughLock && cursorHeartbeatTick === 0);

      if (shouldSend) {
        lastSentCursorX = relX;
        lastSentCursorY = relY;
        lastSentOverChild = overChildWin;
        lastSentMainIgnoring = isIgnoringMouse;
        mainWindow.webContents.send('pet:global-cursor', {
          x: relX,
          y: relY,
          blockedByChild: overChildWin,
          mainIgnoring: isIgnoringMouse,
        });
      }
    }, 16);
  }

  if (!zOrderTimer) {
    zOrderTimer = setInterval(() => {
      const studioOpen = Boolean(
        (rigStudioWindow && !rigStudioWindow.isDestroyed() && rigStudioWindow.isVisible() && !rigStudioWindow.isMinimized()) ||
        (controlCenterWindow && !controlCenterWindow.isDestroyed() && controlCenterWindow.isVisible() && !controlCenterWindow.isMinimized()) ||
        (snipWindow && !snipWindow.isDestroyed() && snipWindow.isVisible()) ||
        (snipResultWindow && !snipResultWindow.isDestroyed() && snipResultWindow.isVisible())
      );
      if (!todoVisible && !chatVisible && !studioOpen && !isMenuOpen && !isAutoHiddenByFullscreen && !petState.isHidden) {
        promoteAboveTaskbar();
      }
    }, 2500);
  }

  startSedentaryMonitor();
  startClipboardWatcher();
  if (shouldRunBridge()) {
    startSmtcBridge();
  }
}

function stopBackgroundTimers() {
  if (cursorTrackerTimer) {
    clearInterval(cursorTrackerTimer);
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
  stopSedentaryMonitor();
  stopClipboardWatcher();
  hideTodoWindow(true);
  destroySnipWindow();
  destroySnipResultWindow();
  stopSmtcBridge();
  if (pluginRefreshTimer) {
    clearInterval(pluginRefreshTimer);
    pluginRefreshTimer = null;
  }
}

function updateTrayTooltip() {
  if (!tray || tray.isDestroyed()) return;
  if (petState.isHidden) {
    tray.setToolTip('Chibi Live2D Desktop Pet（已隱藏，點擊選單顯示）');
  } else if (petState.clickThroughLock) {
    tray.setToolTip('Chibi Live2D Desktop Pet（已鎖定穿透）');
  } else {
    tray.setToolTip('Chibi Live2D Desktop Pet');
  }
}

function setClickThroughLock(locked) {
  petState.clickThroughLock = Boolean(locked);
  if (petState.clickThroughLock) {
    isDragging = false;
    hideTodoWindow();
    hideChatWindow();
    setMouseIgnore(true);
  } else if (mainWindow && !mainWindow.isDestroyed()) {
    isIgnoringMouse = true;
    mainWindow.setIgnoreMouseEvents(true, { forward: false });
    forceCursorResync();
    promoteAboveTaskbar();
  }
  broadcastState();
  updateTrayTooltip();
  refreshTrayMenu();
}

function setPetHidden(hidden) {
  petState.isHidden = Boolean(hidden);
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (petState.isHidden) {
    isDragging = false;
    isAutoHiddenByFullscreen = false;
    hideTodoWindow();
    hideChatWindow();
    stopBackgroundTimers();
    mainWindow.webContents.send('pet:eco-pause', true);
    mainWindow.hide();
  } else {
    isAutoHiddenByFullscreen = false;
    mainWindow.showInactive();
    mainWindow.webContents.send('pet:eco-pause', false);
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

function applyTopmostOnce() {
  if (!mainWindow || mainWindow.isDestroyed() || petState.isHidden || isAutoHiddenByFullscreen) return;
  platformAdapter.applyAlwaysOnTop(mainWindow, true);
}

function promoteAboveTaskbar() {
  if (!mainWindow || mainWindow.isDestroyed() || isMenuOpen || petState.isHidden || isAutoHiddenByFullscreen) return;
  try {
    platformAdapter.applyAlwaysOnTop(mainWindow, true);
    mainWindow.moveTop();
  } catch (_) {}
}

function syncOverlayBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = getOverlayBounds();
  mainWindow.setBounds({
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
  });
  syncBridgeMonitorBounds();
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
  if (snipResultWindow && !snipResultWindow.isDestroyed()) {
    snipResultWindow.webContents.send('snip-res:theme-sync', themePayload);
  }
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('pet:state', {
    mode: petState.mode,
    posture: petState.posture,
    sizeKey: petState.sizeKey,
    displaySize: SIZE_MAP[petState.sizeKey],
    musicBarEnabled: petState.musicBarEnabled,
    lyricsEnabled: petState.lyricsEnabled,
    musicBeatEnabled: petState.musicBeatEnabled,
    uiTheme: petState.uiTheme,
    customTheme: petState.customTheme,
    sfxEnabled: petState.sfxEnabled,
    sedentaryEnabled: petState.sedentaryEnabled,
    ecoIdleFps: petState.ecoIdleFps,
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

function initUpdater() {
  appUpdater = createUpdater({
    appDir: __dirname,
    portableRoot: PORTABLE_ROOT,
    netFetch: (url, init) => net.fetch(url, init),
    onStateChange: (st) => {
      refreshTrayMenu();
      if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
        controlCenterWindow.webContents.send('control:update-state', st);
      }
    },
  });
}

async function triggerManualUpdateCheck() {
  if (!appUpdater) return;
  const st = await appUpdater.checkForUpdates({ silent: false });
  const ccOpen = Boolean(controlCenterWindow && !controlCenterWindow.isDestroyed() && controlCenterWindow.isVisible());
  if (st.status === 'available') {
    openControlCenter('system');
    sendPetToast(`發現新版本 v${st.latestVersion}，可在控制中心一鍵更新`);
  } else if (st.status === 'up-to-date') {
    sendPetToast(`目前已是最新版本 (v${st.currentVersion})`);
    if (!ccOpen && petState.isHidden) {
      dialog.showMessageBox({
        type: 'info',
        title: 'Chibi 檢查更新',
        message: `目前已是最新版本 (v${st.currentVersion})`,
      }).catch(() => {});
    }
  } else if (st.status === 'error') {
    sendPetToast(st.error || '檢查更新失敗，請稍後再試');
    if (!ccOpen && petState.isHidden) {
      dialog.showMessageBox({
        type: 'warning',
        title: 'Chibi 檢查更新',
        message: st.error || '無法連線至 GitHub，請稍後再試',
      }).catch(() => {});
    }
  }
}

function relaunchUpdatedApp() {
  isQuitting = true;
  stopBackgroundTimers();
  if (updateInitialTimer) {
    clearTimeout(updateInitialTimer);
    updateInitialTimer = null;
  }
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
  globalShortcut.unregisterAll();
  destroyTray();
  saveSettings(true);
  const reopenSettings = Boolean(controlCenterWindow && !controlCenterWindow.isDestroyed());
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
      label: `立即重啟完成更新 (v${st.latestVersion})`,
      click: () => relaunchUpdatedApp(),
    };
  }
  if (st.status === 'available') {
    return {
      label: `發現新版 v${st.latestVersion}（點擊同步更新）`,
      click: () => openControlCenter('system'),
    };
  }
  if (st.status === 'checking') {
    return { label: '正在檢查更新…', enabled: false };
  }
  if (st.status === 'downloading') {
    return { label: '正在下載並套用更新…', enabled: false };
  }
  return {
    label: `檢查更新（v${st.currentVersion}）`,
    click: () => triggerManualUpdateCheck(),
  };
}

function buildContextMenu() {
  if (characterPacks.length === 0) {
    characterPacks = scanCharacterPacks(PORTABLE_ROOT);
  }
  const activePack = getActiveCharacterPack();
  const canSit = Boolean(activePack && activePack.capabilities && activePack.capabilities.sitting);

  const characterSubmenu =
    characterPacks.length > 0
      ? characterPacks.map((pack) => ({
          label: pack.name,
          type: 'radio',
          checked: activePack && pack.id === activePack.id,
          click: () => switchCharacter(pack.id),
        }))
      : [{ label: '尚未匯入角色包（請至工作台匯入）', enabled: false }];
  characterSubmenu.push(
    { type: 'separator' },
    {
      label: '角色包調校工作台…',
      click: () => openRigStudio(),
    }
  );

  return Menu.buildFromTemplate([
    {
      label: canSit ? '坐下休息' : '坐下休息（此角色無坐姿圖）',
      type: 'radio',
      enabled: canSit,
      checked: canSit && petState.posture === 'sitting',
      click: () => {
        if (!canSit) return;
        petState.posture = 'sitting';
        saveSettings();
        broadcastState();
        refreshTrayMenu();
      },
    },
    {
      label: '起身站立',
      type: 'radio',
      checked: !canSit || petState.posture === 'standing',
      click: () => {
        petState.posture = 'standing';
        saveSettings();
        broadcastState();
        refreshTrayMenu();
      },
    },
    {
      label: `切換角色（${activePack ? activePack.name : '未匯入'}）`,
      submenu: characterSubmenu,
    },
    { type: 'separator' },
    {
      label: '對話與本機助理',
      accelerator: 'CommandOrControl+Alt+C',
      click: () => toggleChatWindow('chat'),
    },
    {
      label: '框選螢幕翻譯',
      accelerator: 'CommandOrControl+Alt+S',
      click: () => startScreenSnip(),
    },
    {
      label: '速記待辦與剪貼簿',
      accelerator: 'CommandOrControl+Alt+T',
      click: () => toggleTodoWindow('todo'),
    },
    { type: 'separator' },
    {
      label: '開啟控制中心…',
      click: () => openControlCenter('appearance'),
    },
    buildUpdateMenuItem(),
    {
      label: '鎖定穿透',
      accelerator: 'CommandOrControl+Alt+L',
      type: 'checkbox',
      checked: petState.clickThroughLock,
      click: (item) => setClickThroughLock(item.checked),
    },
    {
      label: petState.isHidden ? '顯示桌寵' : '暫時隱藏',
      accelerator: 'CommandOrControl+Alt+H',
      click: () => setPetHidden(!petState.isHidden),
    },
    { type: 'separator' },
    {
      label: '退出',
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
  icon = icon.resize({ width: 16, height: 16, quality: 'best' });

  try {
    tray = new Tray(icon, TRAY_GUID);
  } catch (_) {
    tray = new Tray(icon);
  }
  tray.setToolTip('Chibi Live2D Desktop Pet');
  refreshTrayMenu();

  tray.on('click', () => {
    refreshTrayMenu();
    tray.popUpContextMenu();
  });
}

function createWindow() {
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
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.removeMenu();
  hardenWindow(mainWindow);
  if (process.platform === 'win32') {
    try {
      mainWindow.hookWindowMessage(0x0085, () => {});
      mainWindow.hookWindowMessage(0x0086, () => {});
    } catch (_) {}
  }

  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  mainWindow.setIgnoreMouseEvents(true, { forward: false });
  isIgnoringMouse = true;

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.showInactive();
    applyTopmostOnce();
    promoteAboveTaskbar();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    syncOverlayBounds();
    broadcastState();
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
}

ipcMain.on('pet:set-ignore-mouse', (event, ignore) => {
  if (!isFromWin(event, mainWindow)) return;
  if (petState.clickThroughLock) {
    setMouseIgnore(true);
    return;
  }
  const wantIgnore = Boolean(ignore);
  if (isDragging && wantIgnore) return;
  if (!wantIgnore) {
    // Guard against un-ignoring while cursor is currently inside an open child window
    const pt = screen.getCursorScreenPoint();
    if (
      isPointInsideWin(chatWindow, pt) ||
      isPointInsideWin(todoWindow, pt) ||
      isPointInsideWin(rigStudioWindow, pt) ||
      isPointInsideWin(controlCenterWindow, pt) ||
      isPointInsideWin(snipResultWindow, pt)
    ) {
      setMouseIgnore(true);
      return;
    }
  }
  // Always force OS WS_EX_TRANSPARENT sync when enabling mouse input (wantIgnore === false)
  // so Windows 10 DWM can NEVER leave the window silently click-through!
  setMouseIgnore(wantIgnore, !wantIgnore);
});

ipcMain.on('pet:set-dragging', (event, dragging) => {
  if (!isFromWin(event, mainWindow)) return;
  if (petState.clickThroughLock) {
    isDragging = false;
    setMouseIgnore(true, true);
    return;
  }
  isDragging = Boolean(dragging);
  if (isDragging) {
    setMouseIgnore(false, true);
  }
});

ipcMain.on('pet:posture-changed', (event, posture) => {
  if (!isFromWin(event, mainWindow)) return;
  if (posture === 'standing' || posture === 'sitting') {
    if (petState.posture !== posture) {
      petState.posture = posture;
      saveSettings();
      refreshTrayMenu();
    }
    promoteAboveTaskbar();
  }
});

ipcMain.on('pet:position-changed', (event, xRatio) => {
  if (!isFromWin(event, mainWindow)) return;
  if (typeof xRatio === 'number' && Number.isFinite(xRatio)) {
    petState.xRatio = Math.max(0.03, Math.min(0.97, xRatio));
    saveSettings();
  }
});

ipcMain.on('pet:media-cmd', (event, cmd) => {
  if (!isFromWin(event, mainWindow)) return;
  sendSmtcCommand(String(cmd || ''));
});

ipcMain.on('pet:open-plugin-url', (event, rawUrl) => {
  if (!isFromWin(event, mainWindow)) return;
  const url = String(rawUrl || '').trim();
  if (/^https?:\/\//i.test(url)) {
    shell.openExternal(url).catch(() => {});
  }
});

ipcMain.on('pet:music-beat-toggle', (event, enabled) => {
  if (!isFromWin(event, mainWindow)) return;
  petState.musicBeatEnabled = Boolean(enabled);
  saveSettings();
  broadcastState();
  refreshTrayMenu();
});

ipcMain.handle('todo:get-init', (event) => {
  if (!isFromWin(event, todoWindow)) return null;
  return {
    todos: petState.todos,
    clips: clipboardHistory,
    clipboardPaused,
    uiTheme: petState.uiTheme,
    customTheme: petState.customTheme,
  };
});

ipcMain.on('todo:set-clipboard-paused', (event, paused) => {
  if (!isFromWin(event, todoWindow)) return;
  clipboardPaused = Boolean(paused);
  if (!clipboardPaused) {
    try {
      lastClipboardText = (clipboard.readText() || '').trim();
    } catch (_) {}
  }
});

ipcMain.on('pet:todos-save', (event, todos) => {
  if (!isFromWin(event, todoWindow)) return;
  petState.todos = sanitizeTodos(todos);
  saveSettings();
});

ipcMain.on('todo:copy-clip', (event, text) => {
  if (!isFromWin(event, todoWindow)) return;
  const val = String(text || '');
  if (!val) return;
  try {
    lastClipboardText = val.trim();
    clipboard.writeText(val);
  } catch (_) {}
});

ipcMain.on('todo:clear-clips', (event) => {
  if (!isFromWin(event, todoWindow)) return;
  clipboardHistory.length = 0;
  if (todoWindow && !todoWindow.isDestroyed()) {
    todoWindow.webContents.send('todo:clipboard-sync', clipboardHistory);
  }
});

ipcMain.on('todo:celebrate', (event) => {
  if (!isFromWin(event, todoWindow)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:celebrate');
  }
});

ipcMain.on('todo:close', (event) => {
  if (!isFromWin(event, todoWindow)) return;
  hideTodoWindow();
});

ipcMain.on('pet:pomodoro-state', (event, st) => {
  if (!isFromWin(event, mainWindow)) return;
  if (!st || typeof st !== 'object') return;
  const nextActive = Boolean(st.active);
  const nextPaused = Boolean(st.paused);
  if (nextActive !== pomodoroState.active || nextPaused !== pomodoroState.paused) {
    pomodoroState = { active: nextActive, paused: nextPaused };
    refreshTrayMenu();
  }
});

ipcMain.on('pet:welcome-dismissed', (event) => {
  if (!isFromWin(event, mainWindow)) return;
  petState.hasSeenWelcome = true;
  saveSettings(true);
});

ipcMain.on('pet:show-context-menu', (event) => {
  if (!isFromWin(event, mainWindow)) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  isDragging = false;
  isMenuOpen = true;
  const menu = buildContextMenu();
  menu.popup({
    callback: () => {
      isMenuOpen = false;
      isDragging = false;
      promoteAboveTaskbar();
      forceCursorResync();
    },
  });
});

// Rig Studio Export IPC: writes aligned 512x512 PNGs + character.json into characters/<id>/
ipcMain.handle('studio:export-pack', (event, payload) => {
  if (!isFromWin(event, rigStudioWindow)) return { ok: false, error: '未授權來源' };
  try {
    if (!payload || typeof payload !== 'object') return { ok: false, error: '無效的匯出資料' };
    const rawId = String(payload.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
    const id = rawId || `char_${Date.now().toString(36)}`;
    const name = String(payload.name || id).trim().slice(0, 48);
    const pngs = payload.pngs || {};
    if (!pngs.idle || typeof pngs.idle !== 'string' || !pngs.idle.startsWith('data:image/png;base64,')) {
      return { ok: false, error: '請至少放入一張 idle.png（待機圖）' };
    }

    const targetDir = path.join(CHARACTERS_DIR, id);
    fs.mkdirSync(targetDir, { recursive: true });

    const fileMap = {
      idle: 'idle.png',
      blink: 'blink.png',
      happy: 'happy.png',
      sitting: 'sitting.png',
      sittingBlink: 'sitting_blink.png',
      sittingHappy: 'sitting_happy.png',
      dangling: 'dangling.png',
      danglingHigh: 'dangling_high.png',
      falling: 'falling.png',
      trayIcon: 'tray_icon.png',
    };

    for (const [key, fname] of Object.entries(fileMap)) {
      const dataUrl = pngs[key];
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
        const buf = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
        fs.writeFileSync(path.join(targetDir, fname), buf);
      }
    }

    const charJson = {
      id,
      name,
      rigProfile: payload.eyes || payload.cheeks ? 'custom_calibrated' : 'generic',
      spriteSize: 512,
      autoAlign: false,
      anchors: payload.anchors || { feetX: 256, feetY: 490, sitSeatY: 364, pinchX: 256, pinchY: 76 },
    };
    if (payload.eyes) charJson.eyes = payload.eyes;
    if (payload.cheeks) charJson.cheeks = payload.cheeks;

    fs.writeFileSync(path.join(targetDir, 'character.json'), JSON.stringify(charJson, null, 2), 'utf8');
    reloadCharacterPacks();
    if (payload.activateNow) {
      switchCharacter(id);
    }
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
    }
    return { ok: true, id, dir: targetDir };
  } catch (err) {
    return { ok: false, error: err.message || '匯出失敗' };
  }
});

ipcMain.handle('studio:get-theme', (event) => {
  if (!isFromWin(event, rigStudioWindow)) return null;
  return getThemePayload();
});

ipcMain.on('studio:win-action', (event, act) => {
  if (!isFromWin(event, rigStudioWindow)) return;
  if (act === 'minimize') rigStudioWindow.minimize();
  else if (act === 'close') rigStudioWindow.close();
});

ipcMain.handle('studio:list-packs', (event) => {
  if (!isFromWin(event, rigStudioWindow)) return [];
  characterPacks = scanCharacterPacks(PORTABLE_ROOT);
  return characterPacks.map((p) => ({ id: p.id, name: p.name, rigProfile: p.rigProfile }));
});

ipcMain.handle('studio:get-pack', (event, charId) => {
  if (!isFromWin(event, rigStudioWindow)) return { ok: false, error: '未授權來源' };
  try {
    const id = String(charId || '').trim();
    characterPacks = scanCharacterPacks(PORTABLE_ROOT);
    const pack = characterPacks.find((p) => p.id === id);
    if (!pack || !pack.dir) return { ok: false, error: '找不到指定角色包' };
    const fileMap = {
      idle: 'idle.png',
      blink: 'blink.png',
      happy: 'happy.png',
      sitting: 'sitting.png',
      sittingBlink: 'sitting_blink.png',
      sittingHappy: 'sitting_happy.png',
      dangling: 'dangling.png',
      danglingHigh: 'dangling_high.png',
      falling: 'falling.png',
    };
    const pngs = {};
    for (const [k, fname] of Object.entries(fileMap)) {
      const fp = path.join(pack.dir, fname);
      if (fs.existsSync(fp)) {
        pngs[k] = 'data:image/png;base64,' + fs.readFileSync(fp).toString('base64');
      }
    }
    return {
      ok: true,
      pack: {
        id: pack.id,
        name: pack.name,
        rigProfile: pack.rigProfile,
        anchors: pack.anchors,
        eyes: pack.eyes,
        cheeks: pack.cheeks,
        pngs,
      },
    };
  } catch (err) {
    return { ok: false, error: err.message || '讀取失敗' };
  }
});

ipcMain.handle('studio:delete-pack', (event, charId) => {
  if (!isFromWin(event, rigStudioWindow)) return { ok: false, error: '未授權來源' };
  try {
    const id = String(charId || '').trim();
    if (!id) {
      return { ok: false, error: '未指定角色包 ID' };
    }
    const targetDir = path.resolve(CHARACTERS_DIR, id);
    const rootDir = path.resolve(CHARACTERS_DIR);
    if (!targetDir.startsWith(rootDir + path.sep) || !fs.existsSync(targetDir)) {
      return { ok: false, error: '找不到該自訂角色資料夾' };
    }
    fs.rmSync(targetDir, { recursive: true, force: true });
    const wasActive = petState.characterId === id;
    reloadCharacterPacks();
    if (wasActive) {
      if (characterPacks.length > 0) switchCharacter(characterPacks[0].id);
      else clearActiveCharacter();
    }
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || '刪除失敗' };
  }
});

// === AI Chat & Universal OpenAI-Compatible API IPC ===
ipcMain.handle('chat:get-init', async (event) => {
  if (!isFromWin(event, chatWindow)) return null;
  if (aiService && aiService.readyPromise) await aiService.readyPromise;
  return {
    uiTheme: petState.uiTheme,
    customTheme: petState.customTheme,
    config: aiService ? aiService.getPublicConfig() : null,
    context: getAiContextSnapshot(),
  };
});

ipcMain.handle('chat:save-config', async (event, nextCfg) => {
  if (!isFromWin(event, chatWindow, controlCenterWindow)) return null;
  if (!aiService) return null;
  const saved = await aiService.saveConfig(nextCfg);
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
  }
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.webContents.send('chat:config-sync', saved);
  }
  return saved;
});

ipcMain.handle('chat:reencrypt-key', async (event) => {
  if (!isFromWin(event, chatWindow, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  if (!aiService) return { ok: false, error: 'AI 模組尚未初始化' };
  const res = await aiService.reencryptKey();
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
  }
  return res;
});

ipcMain.handle('chat:test-connection', async (event, draftCfg) => {
  if (!isFromWin(event, chatWindow, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  if (!aiService) return { ok: false, error: 'AI 模組尚未初始化' };
  return aiService.testConnection(draftCfg);
});

ipcMain.handle('chat:list-models', async (event, draftCfg) => {
  if (!isFromWin(event, chatWindow, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  if (!aiService) return { ok: false, error: 'AI 模組尚未初始化' };
  return aiService.fetchModels(draftCfg);
});

ipcMain.handle('chat:read-clipboard', (event) => {
  if (!isFromWin(event, chatWindow, controlCenterWindow)) return '';
  try {
    return String(clipboard.readText() || '').trim();
  } catch (_) {
    return '';
  }
});

ipcMain.handle('chat:capture-screen', async (event) => {
  if (!isFromWin(event, chatWindow)) return null;
  if (!aiService) return null;
  const target = getTargetDisplay();
  return aiService.captureScreenDataUrl(target ? target.id : null);
});

ipcMain.handle('chat:confirm-action', async (event, id) => {
  if (!isFromWin(event, chatWindow)) return { ok: false, error: '未授權來源' };
  return executeConfirmedAction(String(id || ''));
});

ipcMain.on('chat:cancel-action', (event, id) => {
  if (!isFromWin(event, chatWindow)) return;
  pendingConfirmations.delete(String(id || ''));
});

ipcMain.on('snip:start', (event) => {
  if (!isFromWin(event, chatWindow, controlCenterWindow, mainWindow)) return;
  startScreenSnip();
});

ipcMain.on('snip:cancel', (event) => {
  if (!isFromWin(event, snipWindow)) return;
  destroySnipWindow();
});

ipcMain.on('snip:complete', (event, payload) => {
  if (!isFromWin(event, snipWindow)) return;
  destroySnipWindow();
  if (!payload || !payload.imageDataUrl) return;
  showSnipResultWindow(payload.imageDataUrl, payload.rect || null);
});

ipcMain.on('snip-res:copy', (event, text) => {
  if (!isFromWin(event, snipResultWindow)) return;
  try {
    const val = String(text || '');
    if (val) {
      lastClipboardText = val.trim();
      clipboard.writeText(val);
    }
  } catch (_) {}
});

ipcMain.on('snip-res:ask-ai', (event, payload) => {
  if (!isFromWin(event, snipResultWindow)) return;
  destroySnipResultWindow();
  if (!payload || !payload.imageDataUrl) return;
  const prompt = payload.ocrText
    ? `請幫我詳細解釋並解答這張框選畫面中的內容（辨識文字：${String(payload.ocrText).slice(0, 260)}）`
    : '請幫我看看這個框選區域的畫面，解釋裡面的內容或幫我解題：';
  showChatWindow('chat');
  const deliver = () => {
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:attach-snip', {
        imageDataUrl: payload.imageDataUrl,
        prompt,
      });
    }
  };
  if (chatWindow && !chatWindow.isDestroyed() && chatWindow.webContents.isLoading()) {
    chatWindow.webContents.once('did-finish-load', deliver);
  } else {
    setTimeout(deliver, 80);
  }
});

ipcMain.on('snip-res:close', (event) => {
  if (!isFromWin(event, snipResultWindow)) return;
  destroySnipResultWindow();
});

ipcMain.on('chat:send', async (event, payload) => {
  if (!isFromWin(event, chatWindow)) return;
  if (!aiService || !payload) return;
  const text = String(payload.text || '').trim();
  const imageDataUrl = typeof payload.imageDataUrl === 'string' && payload.imageDataUrl.startsWith('data:image/')
    ? payload.imageDataUrl
    : '';
  if (!text && !imageDataUrl) return;

  const emitToChat = (ev) => {
    if (ev.type === 'emotion' && ev.emotion) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:ai-emotion', ev.emotion);
      }
      return;
    }
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:stream-event', ev);
    }
  };

  // === Layer 1: Zero-API-Key Local Command Engine (works 100% offline & without any API Key!) ===
  const aiReady = aiService.isConfigured();
  const localCmd = !imageDataUrl ? matchLocalCommand(text) : null;
  const alwaysLocal =
    localCmd &&
    (!aiReady ||
      localCmd.name === 'start_snip' ||
      localCmd.name === 'list_reminders' ||
      localCmd.name === 'cancel_reminders');

  if (alwaysLocal) {
    if (localCmd.type === 'confirm') {
      if (aiService && !aiService.isToolAllowed('open_website_or_app')) {
        emitToChat({ type: 'done', text: '目前「系統操作權限（進階）」已關閉，如需開啟網頁或程式請先到設定中開啟。' });
        return;
      }
      const confirmCard = createConfirmCard(localCmd.action);
      if (localCmd.emotion) emitToChat({ type: 'emotion', emotion: localCmd.emotion });
      emitToChat({ type: 'confirm', confirm: confirmCard });
      emitToChat({ type: 'done', text: localCmd.reply || '請確認是否執行此操作：' });
      return;
    }
    if (localCmd.type === 'tool') {
      const res = await executeAiTool(localCmd.name, localCmd.args || {});
      if (localCmd.emotion && res && res.ok !== false) {
        emitToChat({ type: 'emotion', emotion: localCmd.emotion });
      }
      if (res && res.label) emitToChat({ type: 'tool', label: res.label, ok: res.ok !== false });
      let reply = localCmd.reply || '';
      if (res && res.replyText) {
        reply = res.replyText;
      } else if (localCmd.name === 'get_system_status' && res && res.ok) {
        reply = `目前電腦狀態：CPU ${res.cpuPercent}%、記憶體 ${res.ramPercent}%、未完成待辦 ${res.unfinishedTodos} 項，音樂：${res.music}。`;
      } else if (res && res.ok === false) {
        reply = res.error || '目前無法執行這個指令。';
      }
      emitToChat({ type: 'done', text: reply || '已經幫你處理好囉！' });
      return;
    }
  }

  if (!aiReady) {
    emitToChat({
      type: 'done',
      text: '目前為免金鑰本機助理模式，可直接輸入：\n• 開 B站 / 開 YouTube / 開記事本 / 搜尋 關鍵字\n• 10分鐘後提醒我喝水 / 看提醒 / 取消提醒\n• 開 25 分鐘番茄鐘 / 下一首 / 音量調小 / 坐下 / 框選翻譯\n\n如需自由聊天或視覺解題，可在「設定」或控制中心填入 API Key。',
    });
    return;
  }

  // === Layer 2: Full AI Mode (streaming + tools + confirmation cards + emotion tags) ===
  aiService
    .sendMessage({
      text,
      imageDataUrl,
      contextInfo: getAiContextSnapshot(),
      executeTool: executeAiTool,
      onEvent: emitToChat,
    })
    .catch((err) => {
      emitToChat({ type: 'error', message: err.message || '呼叫失敗' });
    });
});

ipcMain.on('chat:open-control', (event, tab) => {
  if (!isFromWin(event, chatWindow)) return;
  openControlCenter(typeof tab === 'string' && tab ? tab : 'ai');
});

ipcMain.on('chat:abort', (event) => {
  if (!isFromWin(event, chatWindow)) return;
  if (aiService) aiService.abortActive();
});

ipcMain.on('chat:clear', (event) => {
  if (!isFromWin(event, chatWindow)) return;
  if (aiService) aiService.clearHistory();
});

ipcMain.on('chat:close', (event) => {
  if (!isFromWin(event, chatWindow)) return;
  hideChatWindow();
});

// === Standalone Chibi Control Center IPC ===
ipcMain.handle('control:get-all', async (event) => {
  if (!isFromWin(event, controlCenterWindow)) return null;
  if (aiService && aiService.readyPromise) await aiService.readyPromise;
  return buildControlCenterPayload();
});

ipcMain.handle('control:update-state', (event, patch) => {
  if (!isFromWin(event, controlCenterWindow)) return buildControlCenterPayload();
  if (!patch || typeof patch !== 'object') return buildControlCenterPayload();
  let bridgeDirty = false;
  let boundsDirty = false;
  let menuDirty = false;

  if (isValidUiTheme(patch.uiTheme)) petState.uiTheme = patch.uiTheme;
  if (patch.customTheme && typeof patch.customTheme === 'object') {
    petState.customTheme = sanitizeCustomTheme(patch.customTheme);
  }
  if (patch.sizeKey === 'small' || patch.sizeKey === 'medium' || patch.sizeKey === 'large') {
    petState.sizeKey = patch.sizeKey;
  }
  if (patch.mode === 'live2d' || patch.mode === 'quiet') petState.mode = patch.mode;
  if (patch.posture === 'standing' || patch.posture === 'sitting') {
    const activePack = getActiveCharacterPack();
    const canSit = Boolean(activePack && activePack.capabilities && activePack.capabilities.sitting);
    petState.posture = patch.posture === 'sitting' && !canSit ? 'standing' : patch.posture;
    menuDirty = true;
  }
  if (typeof patch.displayIndex === 'number' && Number.isInteger(patch.displayIndex) && patch.displayIndex >= 0) {
    petState.displayIndex = patch.displayIndex;
    boundsDirty = true;
  }
  if (typeof patch.sfxEnabled === 'boolean') petState.sfxEnabled = patch.sfxEnabled;
  if (typeof patch.musicBarEnabled === 'boolean') {
    petState.musicBarEnabled = patch.musicBarEnabled;
    bridgeDirty = true;
  }
  if (typeof patch.lyricsEnabled === 'boolean') petState.lyricsEnabled = patch.lyricsEnabled;
  if (typeof patch.musicBeatEnabled === 'boolean') petState.musicBeatEnabled = patch.musicBeatEnabled;
  if (typeof patch.sedentaryEnabled === 'boolean') {
    petState.sedentaryEnabled = patch.sedentaryEnabled;
    if (!petState.sedentaryEnabled) activeWorkSeconds = 0;
  }
  if (typeof patch.fullscreenAutoHide === 'boolean') {
    petState.fullscreenAutoHide = patch.fullscreenAutoHide;
    bridgeDirty = true;
    if (!petState.fullscreenAutoHide) handleFullscreenEvent(false);
  }
  if (typeof patch.ecoIdleFps === 'boolean') petState.ecoIdleFps = patch.ecoIdleFps;
  if (typeof patch.autoCheckUpdates === 'boolean') petState.autoCheckUpdates = patch.autoCheckUpdates;
  if (typeof patch.autoLaunch === 'boolean') setAutoLaunch(patch.autoLaunch);
  if (typeof patch.clickThroughLock === 'boolean') setClickThroughLock(patch.clickThroughLock);
  if (typeof patch.isHidden === 'boolean') setPetHidden(patch.isHidden);

  saveSettings();
  if (bridgeDirty) {
    if (shouldRunBridge()) startSmtcBridge();
    else stopSmtcBridge();
  }
  if (boundsDirty) syncOverlayBounds();
  broadcastState();
  if (menuDirty) refreshTrayMenu();
  return buildControlCenterPayload();
});

ipcMain.handle('control:action', async (event, payload) => {
  if (!isFromWin(event, controlCenterWindow)) return { ok: false, message: '未授權來源' };
  const act = payload && typeof payload === 'object' ? String(payload.action || '') : '';
  if (act === 'create-pet-shortcut' || act === 'create-settings-shortcut') {
    const ok = await createDesktopShortcut(true);
    return { ok, message: ok ? '已建立「Chibi 桌寵」單一智慧捷徑（執行中雙擊即開控制中心）' : '建立失敗' };
  }
  if (act === 'reset-position') {
    if (petState.isHidden) setPetHidden(false);
    petState.xRatio = 0.78;
    chatCustomPos = null;
    todoCustomPos = null;
    saveSettings();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:reset-position');
    }
    return { ok: true, message: '已重置桌寵位置' };
  }
  if (act === 'switch-char' && payload.id) {
    switchCharacter(String(payload.id));
    return { ok: true, data: buildControlCenterPayload() };
  }
  if (act === 'rescan-chars') {
    const prevId = petState.characterId;
    const active = reloadCharacterPacks();
    if (active && (!prevId || active.id !== prevId)) switchCharacter(active.id);
    else if (!active && prevId) clearActiveCharacter();
    return {
      ok: true,
      data: buildControlCenterPayload(),
      message: characterPacks.length > 0 ? `已載入 ${characterPacks.length} 個角色包` : '目前 characters 資料夾尚無角色包',
    };
  }
  if (act === 'open-chars-dir') {
    try {
      if (!fs.existsSync(CHARACTERS_DIR)) fs.mkdirSync(CHARACTERS_DIR, { recursive: true });
      await shell.openPath(CHARACTERS_DIR);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err.message };
    }
  }
  if (act === 'open-studio') {
    openRigStudio();
    return { ok: true };
  }
  if (act === 'open-chat') {
    showChatWindow('chat');
    return { ok: true };
  }
  if (act === 'open-todo') {
    showTodoWindow('todo');
    return { ok: true };
  }
  if (act === 'open-snip') {
    setTimeout(() => startScreenSnip(), 120);
    return { ok: true };
  }
  if (act === 'start-pomodoro') {
    const mins = Math.max(1, Math.min(120, Number(payload.minutes) || 25));
    const mode = payload.mode === 'break' ? 'start-break' : payload.mode === 'stop' ? 'stop' : 'start';
    sendPomodoroCmd(mode, mins);
    return { ok: true, message: mode === 'stop' ? '已結束番茄鐘' : `已啟動 ${mins} 分鐘計時` };
  }
  if (act === 'preview-music') {
    if (petState.isHidden) setPetHidden(false);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:preview-widget', 'music');
    }
    return { ok: true, message: '已在桌寵旁顯示音樂欄預覽' };
  }
  if (act === 'preview-sedentary') {
    if (petState.isHidden) setPetHidden(false);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:sedentary-nudge', { minutes: 50, preview: true });
    }
    return { ok: true, message: '已顯示久坐提醒預覽' };
  }
  if (act === 'show-welcome') {
    if (petState.isHidden) setPetHidden(false);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:show-welcome');
    }
    return { ok: true };
  }
  if (act === 'open-plugins-dir') {
    try {
      const pDir = path.join(PORTABLE_ROOT, 'plugins');
      if (!fs.existsSync(pDir)) fs.mkdirSync(pDir, { recursive: true });
      await shell.openPath(pDir);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err.message };
    }
  }
  if (act === 'rescan-plugins') {
    pluginManager.scan();
    broadcastPlugins();
    return { ok: true, data: buildControlCenterPayload(), message: `已掃描外掛資料夾（共 ${pluginManager.plugins.length} 個）` };
  }
  return { ok: false, message: '未知操作' };
});

// === .chibipack One-Click Installer / Exporter & Per-Character Dialogues IPC ===
ipcMain.handle('control:install-chibipack', async (event, payload) => {
  if (!isFromWin(event, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  try {
    let filePath = payload && typeof payload.filePath === 'string' ? payload.filePath.trim() : '';
    if (!filePath) {
      const pick = await dialog.showOpenDialog(controlCenterWindow, {
        title: '選擇 .chibipack 角色包檔案',
        filters: [{ name: 'Chibi 角色包 (.chibipack / .zip)', extensions: ['chibipack', 'zip'] }],
        properties: ['openFile'],
      });
      if (pick.canceled || !pick.filePaths || !pick.filePaths[0]) {
        return { ok: false, canceled: true };
      }
      filePath = pick.filePaths[0];
    }
    const res = installChibiPack(filePath, CHARACTERS_DIR, { protectedIds: [] });
    if (!res.ok) return res;
    reloadCharacterPacks();
    switchCharacter(res.id);
    return { ok: true, id: res.id, name: res.name, data: buildControlCenterPayload() };
  } catch (err) {
    return { ok: false, error: err.message || '安裝失敗' };
  }
});

ipcMain.handle('control:export-chibipack', async (event, charId) => {
  if (!isFromWin(event, controlCenterWindow, rigStudioWindow)) return { ok: false, error: '未授權來源' };
  try {
    const id = String(charId || '').trim();
    characterPacks = scanCharacterPacks(PORTABLE_ROOT);
    const pack = characterPacks.find((p) => p.id === id);
    if (!pack || !pack.dir) return { ok: false, error: '找不到指定的角色包' };
    const parentWin = event.sender === (rigStudioWindow && !rigStudioWindow.isDestroyed() && rigStudioWindow.webContents) ? rigStudioWindow : controlCenterWindow;
    const save = await dialog.showSaveDialog(parentWin, {
      title: '匯出單檔 .chibipack 角色包',
      defaultPath: `${pack.id}.chibipack`,
      filters: [{ name: 'Chibi 角色包 (.chibipack)', extensions: ['chibipack'] }],
    });
    if (save.canceled || !save.filePath) return { ok: false, canceled: true };
    return exportChibiPack(pack.dir, save.filePath, { id: pack.id, name: pack.name, rigProfile: pack.rigProfile });
  } catch (err) {
    return { ok: false, error: err.message || '匯出失敗' };
  }
});

ipcMain.handle('control:get-dialogues', (event, charId) => {
  if (!isFromWin(event, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  const id = String(charId || '').trim();
  const pack = characterPacks.find((p) => p.id === id);
  if (!pack || !pack.dir) return { ok: false, error: '找不到角色包' };
  return { ok: true, dialogues: loadDialoguesFromDir(pack.dir), name: pack.name, id: pack.id };
});

ipcMain.handle('control:save-dialogues', (event, payload) => {
  if (!isFromWin(event, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  if (!payload || typeof payload !== 'object') return { ok: false, error: '無效資料' };
  const id = String(payload.id || '').trim();
  const pack = characterPacks.find((p) => p.id === id);
  if (!pack || !pack.dir) return { ok: false, error: '找不到角色包' };
  const res = saveDialoguesToDir(pack.dir, payload.dialogues);
  if (!res.ok) return res;
  pack.dialogues = res.dialogues;
  if (petState.characterId === id && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:dialogues-update', res.dialogues);
  }
  return { ok: true, dialogues: res.dialogues };
});

// === Modular Plugin Controls IPC ===
ipcMain.handle('control:toggle-plugin', (event, payload) => {
  if (!isFromWin(event, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  const id = payload && String(payload.id || '').trim();
  if (!id) return { ok: false, error: '無效外掛 ID' };
  petState.enabledPlugins = { ...(petState.enabledPlugins || {}), [id]: Boolean(payload.enabled) };
  saveSettings();
  broadcastPlugins();
  return { ok: true, data: buildControlCenterPayload() };
});

ipcMain.handle('control:save-plugin-config', (event, payload) => {
  if (!isFromWin(event, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  const id = payload && String(payload.id || '').trim();
  if (!id || !payload.config || typeof payload.config !== 'object') return { ok: false, error: '無效設定' };
  petState.pluginConfigs = { ...(petState.pluginConfigs || {}), [id]: payload.config };
  saveSettings();
  broadcastPlugins();
  return { ok: true, data: buildControlCenterPayload() };
});

ipcMain.on('control:win-action', (event, act) => {
  if (!isFromWin(event, controlCenterWindow)) return;
  if (act === 'minimize') controlCenterWindow.minimize();
  else if (act === 'close') controlCenterWindow.close();
});

// === Auto-Updater IPC ===
ipcMain.handle('control:check-updates', async (event) => {
  if (!isFromWin(event, controlCenterWindow)) return null;
  if (!appUpdater) return null;
  return appUpdater.checkForUpdates({ silent: false });
});

ipcMain.handle('control:install-update', async (event) => {
  if (!isFromWin(event, controlCenterWindow)) return { ok: false, error: '未授權來源' };
  if (!appUpdater) return { ok: false, error: '更新模組尚未初始化' };
  return appUpdater.installUpdate();
});

ipcMain.handle('control:relaunch-app', (event) => {
  if (!isFromWin(event, controlCenterWindow)) return false;
  relaunchUpdatedApp();
  return true;
});

ipcMain.handle('control:open-release-page', async (event) => {
  if (!isFromWin(event, controlCenterWindow)) return false;
  const st = appUpdater ? appUpdater.getState() : null;
  const url = (st && isAllowedGithubUrl(st.releaseUrl) && st.releaseUrl) || 'https://github.com/mailjack2006-tech/chibi-desktop-pet/releases';
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('pet:get-init', (event) => {
  if (!isFromWin(event, mainWindow)) return null;
  const bounds = getOverlayBounds();
  const activePack = getActiveCharacterPack();
  if (activePack && !activePack.capabilities.sitting && petState.posture === 'sitting') {
    petState.posture = 'standing';
  }
  return {
    width: bounds.width,
    height: bounds.height,
    taskbarTopY: bounds.taskbarTopY,
    character: activePack,
    mode: petState.mode,
    posture: petState.posture,
    sizeKey: petState.sizeKey,
    displaySize: SIZE_MAP[petState.sizeKey],
    xRatio: petState.xRatio,
    autoLaunch: petState.autoLaunch,
    musicBarEnabled: petState.musicBarEnabled,
    lyricsEnabled: petState.lyricsEnabled,
    musicBeatEnabled: petState.musicBeatEnabled,
    uiTheme: petState.uiTheme,
    customTheme: petState.customTheme,
    sfxEnabled: petState.sfxEnabled,
    hasSeenWelcome: petState.hasSeenWelcome,
    sedentaryEnabled: petState.sedentaryEnabled,
    ecoIdleFps: petState.ecoIdleFps,
    clickThroughLock: petState.clickThroughLock,
    isHidden: petState.isHidden,
    plugins: getActivePluginWidgets(),
  };
});

app.whenReady().then(() => {
  loadSettings();
  initUpdater();
  aiService = new AiService(PORTABLE_ROOT);
  pluginManager.scan();
  syncPluginRefreshTimer();
  reloadCharacterPacks();
  createWindow();
  createTray();
  // NOTE: todoWindow & chatWindow are intentionally NOT pre-warmed at startup to save idle RAM!

  try {
    globalShortcut.register('CommandOrControl+Alt+L', () => setClickThroughLock(!petState.clickThroughLock));
    globalShortcut.register('CommandOrControl+Alt+H', () => setPetHidden(!petState.isHidden));
    globalShortcut.register('CommandOrControl+Alt+T', () => toggleTodoWindow('todo'));
    globalShortcut.register('CommandOrControl+Alt+C', () => toggleChatWindow('chat'));
    globalShortcut.register('CommandOrControl+Alt+S', () => startScreenSnip());
  } catch (err) {
    console.warn('[ChibiPet] Failed to register global shortcuts:', err.message);
  }

  if (process.argv.some((a) => String(a).toLowerCase() === '--settings')) {
    setTimeout(() => openControlCenter('appearance'), 260);
  } else if (characterPacks.length === 0) {
    setTimeout(() => openControlCenter('characters'), 320);
  }

  const runQuietUpdateCheck = async () => {
    if (!petState.autoCheckUpdates || !appUpdater || isQuitting) return;
    const st = await appUpdater.checkForUpdates({ silent: true });
    if (st && st.status === 'available') {
      sendPetToast(`發現新版本 v${st.latestVersion}，右鍵選單或控制中心可一鍵更新`);
    }
  };
  updateInitialTimer = setTimeout(runQuietUpdateCheck, 6500);
  updateCheckTimer = setInterval(runQuietUpdateCheck, 12 * 60 * 60 * 1000);
  if (updateCheckTimer.unref) updateCheckTimer.unref();

  screen.on('display-metrics-changed', () => {
    syncOverlayBounds();
    notifyRendererResetPointer();
    setMouseIgnore(true, true);
    forceCursorResync();
    refreshTrayMenu();
  });
  screen.on('display-added', () => refreshTrayMenu());
  screen.on('display-removed', () => {
    syncOverlayBounds();
    refreshTrayMenu();
  });
  const onPowerWake = () => {
    if (petState.isHidden || isAutoHiddenByFullscreen) return;
    notifyRendererResetPointer();
    setMouseIgnore(true, true);
    applyTopmostOnce();
    promoteAboveTaskbar();
    forceCursorResync();
  };
  powerMonitor.on('resume', onPowerWake);
  powerMonitor.on('unlock-screen', onPowerWake);
});

app.on('will-quit', () => {
  isQuitting = true;
  if (updateInitialTimer) {
    clearTimeout(updateInitialTimer);
    updateInitialTimer = null;
  }
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer);
    updateCheckTimer = null;
  }
  globalShortcut.unregisterAll();
  stopBackgroundTimers();
  cancelAllReminders();
  destroySnipWindow();
  destroySnipResultWindow();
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
  destroyTray();
  saveSettings(true);
});

app.on('before-quit', () => {
  isQuitting = true;
  stopBackgroundTimers();
  destroyTray();
});

process.on('SIGINT', () => {
  isQuitting = true;
  stopSmtcBridge();
  destroyTray();
  app.quit();
});

process.on('SIGTERM', () => {
  isQuitting = true;
  stopSmtcBridge();
  destroyTray();
  app.quit();
});

app.on('window-all-closed', () => {
  app.quit();
});
