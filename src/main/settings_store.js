'use strict';

const fs = require('fs');
const { DEFAULT_CUSTOM_THEME, HEX_COLOR_RE } = require('../../shared_presets');
const { normalizeLanguageSetting } = require('./i18n');

const DEFAULT_DESKTOP_LYRICS = Object.freeze({
  enabled: false,
  locked: false,
  size: 'medium', // 'medium' | 'large' | 'xlarge'
  style: 'plain', // 'plain' | 'glass'
  twoLine: true,
  opacity: 1.0, // 0.35 .. 1.0
  colorMode: 'white', // 'white' | 'gold' | 'theme' | 'cover'
  keepOnPetHide: false, // Keep standalone desktop lyrics visible even when pet is hidden
  xRatio: 0.5,
  yRatio: 0.06,
});

const VALID_DL_COLOR_MODES = new Set(['white', 'gold', 'theme', 'cover']);
const VALID_SINGLE_IMAGE_MOTIONS = new Set(['soft', 'standard', 'still']);
const MAX_LYRIC_OFFSETS = 40;
const MAX_SETTINGS_SAVE_RETRIES = 3;

const CUSTOMIZABLE_SHORTCUT_IDS = Object.freeze(['palette', 'chat', 'snip', 'todo', 'lock']);
const DEFAULT_CUSTOM_SHORTCUTS = Object.freeze({
  palette: 'CommandOrControl+Alt+K',
  chat: 'CommandOrControl+Alt+Shift+C',
  snip: 'CommandOrControl+Alt+Shift+S',
  todo: 'CommandOrControl+Alt+Shift+T',
  lock: 'CommandOrControl+Alt+Shift+L',
});
const FIXED_SHORTCUT_DEFAULTS = Object.freeze({
  toggleHide: 'CommandOrControl+Alt+Shift+H',
  desktopLyrics: 'CommandOrControl+Alt+Shift+Y',
  desktopLyricsLock: 'CommandOrControl+Alt+Shift+U',
});

const RESERVED_SYSTEM_SHORTCUTS = new Set([
  // Universal single-Cmd/Ctrl OS & editor shortcuts
  'CommandOrControl+A',
  'CommandOrControl+B',
  'CommandOrControl+C',
  'CommandOrControl+D',
  'CommandOrControl+E',
  'CommandOrControl+F',
  'CommandOrControl+G',
  'CommandOrControl+H',
  'CommandOrControl+I',
  'CommandOrControl+J',
  'CommandOrControl+K',
  'CommandOrControl+L',
  'CommandOrControl+M',
  'CommandOrControl+N',
  'CommandOrControl+O',
  'CommandOrControl+P',
  'CommandOrControl+Q',
  'CommandOrControl+R',
  'CommandOrControl+S',
  'CommandOrControl+T',
  'CommandOrControl+U',
  'CommandOrControl+V',
  'CommandOrControl+W',
  'CommandOrControl+X',
  'CommandOrControl+Y',
  'CommandOrControl+Z',
  'CommandOrControl+Space',
  'CommandOrControl+Tab',
  'CommandOrControl+Escape',
  'CommandOrControl+Enter',
  'CommandOrControl+Backspace',
  'CommandOrControl+Delete',
  'CommandOrControl+F4',
  // Common Cmd/Ctrl+Shift OS & browser shortcuts
  'CommandOrControl+Shift+Escape',
  'CommandOrControl+Shift+Tab',
  'CommandOrControl+Shift+Delete',
  'CommandOrControl+Shift+T',
  'CommandOrControl+Shift+N',
  'CommandOrControl+Shift+I',
  'CommandOrControl+Shift+J',
  'CommandOrControl+Shift+C',
  'CommandOrControl+Shift+P',
  'CommandOrControl+Shift+R',
  'CommandOrControl+Shift+Q',
  'CommandOrControl+Shift+W',
  'CommandOrControl+Shift+Z',
  'CommandOrControl+Shift+V',
  'CommandOrControl+Shift+S',
  // OS Alt window/system shortcuts
  'Alt+F4',
  'Alt+Tab',
  'Alt+Shift+Tab',
  'Alt+Escape',
  'Alt+Space',
  'Alt+Enter',
  'Alt+Left',
  'Alt+Right',
  // OS Ctrl+Alt critical combos
  'CommandOrControl+Alt+Delete',
  'CommandOrControl+Alt+Escape',
  'CommandOrControl+Alt+Tab',
  'CommandOrControl+Alt+End',
]);

const SPECIAL_KEY_MAP = Object.freeze({
  space: 'Space',
  ' ': 'Space',
  spacebar: 'Space',
  up: 'Up',
  arrowup: 'Up',
  down: 'Down',
  arrowdown: 'Down',
  left: 'Left',
  arrowleft: 'Left',
  right: 'Right',
  arrowright: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  insert: 'Insert',
  delete: 'Delete',
  del: 'Delete',
  backspace: 'Backspace',
  tab: 'Tab',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  plus: 'Plus',
  minus: '-',
  '-': '-',
  '=': '=',
  equal: '=',
});

function validateShortcutAccelerator(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, accelerator: '', reason: 'invalid' };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) {
    return { ok: false, accelerator: '', reason: 'invalid' };
  }
  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2 || parts.length > 4) {
    return { ok: false, accelerator: '', reason: parts.length < 2 ? 'need_modifier' : 'invalid' };
  }

  let hasCmdOrCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';

  for (const token of parts) {
    const low = token.toLowerCase();
    if (
      low === 'commandorcontrol' ||
      low === 'cmdorctrl' ||
      low === 'control' ||
      low === 'ctrl' ||
      low === 'command' ||
      low === 'cmd'
    ) {
      hasCmdOrCtrl = true;
      continue;
    }
    if (low === 'alt' || low === 'option') {
      hasAlt = true;
      continue;
    }
    if (low === 'shift') {
      hasShift = true;
      continue;
    }
    if (low === 'super' || low === 'meta' || low === 'win' || low === 'windows' || low === 'os') {
      return { ok: false, accelerator: '', reason: 'reserved_system' };
    }
    if (mainKey) {
      return { ok: false, accelerator: '', reason: 'invalid' };
    }
    if (/^[a-z]$/i.test(token)) {
      mainKey = token.toUpperCase();
    } else if (/^[0-9]$/.test(token)) {
      mainKey = token;
    } else if (/^f([1-9]|1[0-2])$/i.test(token)) {
      mainKey = token.toUpperCase();
    } else if (Object.prototype.hasOwnProperty.call(SPECIAL_KEY_MAP, low)) {
      mainKey = SPECIAL_KEY_MAP[low];
    } else {
      return { ok: false, accelerator: '', reason: 'invalid' };
    }
  }

  if (!mainKey) {
    return { ok: false, accelerator: '', reason: 'invalid' };
  }
  if (!hasCmdOrCtrl && !hasAlt) {
    return { ok: false, accelerator: '', reason: 'need_modifier' };
  }

  const canonicalParts = [];
  if (hasCmdOrCtrl) canonicalParts.push('CommandOrControl');
  if (hasAlt) canonicalParts.push('Alt');
  if (hasShift) canonicalParts.push('Shift');
  canonicalParts.push(mainKey);
  const canonical = canonicalParts.join('+');

  if (RESERVED_SYSTEM_SHORTCUTS.has(canonical)) {
    return { ok: false, accelerator: canonical, reason: 'reserved_system' };
  }
  // Protect bare Alt+<A-Z> menu mnemonics (e.g. Alt+F / Alt+E / Alt+D) on Windows/Linux
  if (hasAlt && !hasCmdOrCtrl && !hasShift && /^[A-Z]$/.test(mainKey)) {
    return { ok: false, accelerator: canonical, reason: 'reserved_system' };
  }

  return { ok: true, accelerator: canonical, reason: '' };
}

function sanitizeCustomShortcuts(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const fixedSet = new Set(Object.values(FIXED_SHORTCUT_DEFAULTS));
  // First pass: validate explicit custom entries and reject fixed-shortcut collisions up front
  const candidates = {};
  for (const id of CUSTOMIZABLE_SHORTCUT_IDS) {
    if (!Object.prototype.hasOwnProperty.call(raw, id)) continue;
    const val = raw[id];
    if (typeof val !== 'string' || !val.trim()) continue;
    const check = validateShortcutAccelerator(val);
    if (!check.ok) continue;
    if (check.accelerator === DEFAULT_CUSTOM_SHORTCUTS[id]) continue;
    if (fixedSet.has(check.accelerator)) continue;
    candidates[id] = check.accelerator;
  }

  // Converge to a collision-free fixed point: any rejected entry falls back to its default,
  // which must also not collide with any remaining accepted override.
  for (let pass = 0; pass <= CUSTOMIZABLE_SHORTCUT_IDS.length; pass++) {
    let changed = false;
    const reserved = new Set(fixedSet);
    for (const id of CUSTOMIZABLE_SHORTCUT_IDS) {
      if (!candidates[id]) reserved.add(DEFAULT_CUSTOM_SHORTCUTS[id]);
    }
    for (const id of CUSTOMIZABLE_SHORTCUT_IDS) {
      const acc = candidates[id];
      if (!acc) continue;
      if (reserved.has(acc)) {
        delete candidates[id];
        changed = true;
      } else {
        reserved.add(acc);
      }
    }
    if (!changed) break;
  }

  for (const id of CUSTOMIZABLE_SHORTCUT_IDS) {
    if (candidates[id]) out[id] = candidates[id];
  }
  return out;
}

function sanitizeSingleImageMotion(raw, fallback = 'standard') {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_SINGLE_IMAGE_MOTIONS.has(val)) return val;
  return VALID_SINGLE_IMAGE_MOTIONS.has(fallback) ? fallback : 'standard';
}

const SIZE_MAP = Object.freeze({
  small: 192,
  medium: 256,
  large: 340,
});

function sanitizeDesktopLyrics(raw, base = DEFAULT_DESKTOP_LYRICS) {
  const prev = base && typeof base === 'object' ? base : DEFAULT_DESKTOP_LYRICS;
  const src = raw && typeof raw === 'object' ? raw : {};
  const validSize = src.size === 'medium' || src.size === 'large' || src.size === 'xlarge' ? src.size : prev.size;
  const validStyle = src.style === 'plain' || src.style === 'glass' ? src.style : prev.style;
  const validColor = VALID_DL_COLOR_MODES.has(src.colorMode)
    ? src.colorMode
    : VALID_DL_COLOR_MODES.has(prev.colorMode)
      ? prev.colorMode
      : 'white';
  const nextOpacity =
    typeof src.opacity === 'number' && Number.isFinite(src.opacity)
      ? Math.max(0.35, Math.min(1.0, Number(src.opacity.toFixed(2))))
      : typeof prev.opacity === 'number' && Number.isFinite(prev.opacity)
        ? Math.max(0.35, Math.min(1.0, Number(prev.opacity.toFixed(2))))
        : 1.0;
  const nextX =
    typeof src.xRatio === 'number' && Number.isFinite(src.xRatio)
      ? Math.max(0.05, Math.min(0.95, Number(src.xRatio.toFixed(4))))
      : prev.xRatio;
  const nextY =
    typeof src.yRatio === 'number' && Number.isFinite(src.yRatio)
      ? Math.max(0.01, Math.min(0.92, Number(src.yRatio.toFixed(4))))
      : prev.yRatio;
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : Boolean(prev.enabled),
    locked: typeof src.locked === 'boolean' ? src.locked : Boolean(prev.locked),
    size: validSize === 'medium' || validSize === 'large' || validSize === 'xlarge' ? validSize : 'medium',
    style: validStyle === 'plain' || validStyle === 'glass' ? validStyle : 'plain',
    twoLine: typeof src.twoLine === 'boolean' ? src.twoLine : prev.twoLine !== false,
    opacity: nextOpacity,
    colorMode: validColor,
    keepOnPetHide: typeof src.keepOnPetHide === 'boolean' ? src.keepOnPetHide : Boolean(prev.keepOnPetHide),
    xRatio: nextX,
    yRatio: nextY,
  };
}

function clampLyricOffset(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  const stepped = Math.round(n * 2) / 2;
  return Math.max(-15, Math.min(15, stepped));
}

function sanitizeLyricOffsets(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const entries = Object.entries(raw);
  const slice = entries.slice(-MAX_LYRIC_OFFSETS);
  for (const [k, v] of slice) {
    const key = String(k || '').trim().slice(0, 220);
    if (!key || key === '__preview__') continue;
    const off = clampLyricOffset(v);
    if (Math.abs(off) >= 0.25) {
      out[key] = off;
    }
  }
  return out;
}

function isValidUiTheme(theme) {
  return theme === 'ios-light' || theme === 'ios-dark' || theme === 'warm-editorial' || theme === 'custom';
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

function createSettingsStore(deps) {
  const {
    settingsPath,
    portableRoot,
    i18n,
    app,
    platformAdapter,
    isQuitting = () => false,
    onAutoLaunchChanged = () => {},
    defaultCharacterId = 'mask_girl',
    fsModule = fs,
  } = deps;

  const petState = {
    characterId: typeof defaultCharacterId === 'string' && defaultCharacterId.trim() ? defaultCharacterId.trim() : 'mask_girl',
    displayIndex: 0, // Multi-monitor docking index (0 = primary)
    displayId: null, // Stable Electron display.id to survive monitor reorder/hotplug
    mode: 'live2d', // 'live2d' | 'quiet'
    posture: 'standing', // 'standing' | 'sitting'
    sizeKey: 'medium', // 'small' | 'medium' | 'large'
    xRatio: 0.78, // saved horizontal position across restarts (0..1 of overlay width)
    autoLaunch: false, // Windows login autostart
    musicBarEnabled: true, // Windows SMTC Smart Music Status Bar
    lyricsEnabled: true, // Free zero-login LRCLIB synced lyrics
    desktopLyrics: { ...DEFAULT_DESKTOP_LYRICS }, // Opt-in standalone floating top-center desktop lyrics (default OFF)
    lyricOffsets: {}, // Per-track synced lyric timing offsets in seconds (max 40 entries)
    musicBeatEnabled: false, // Optional subtle head-nod & foot-tap beat mode (zero background clutter)
    singleImageMotion: 'standard', // 'soft' | 'standard' | 'still' — subtle rigid micro-motion intensity for single-image / calibrated characters
    uiTheme: 'ios-light', // 'ios-light' | 'ios-dark' | 'warm-editorial' | 'custom'
    customTheme: { bg: '#F6F8F7', accent: '#0F766E', text: '' },
    sfxEnabled: false, // Optional gentle WebAudio micro-SFX (default muted)
    hasSeenWelcome: false, // First-run onboarding guide card state
    sedentaryEnabled: true, // Activity-aware 50-min continuous work detector
    fullscreenAutoHide: true, // Auto-hide & pause rendering during fullscreen games / videos
    ecoIdleFps: true, // Dynamic 30fps calm idle / 60fps active interaction
    todos: [], // Persisted quick todo items [{ id, text, done }]
    enabledPlugins: {}, // { [pluginId]: boolean } (opt-in, default OFF -> 0 idle RAM)
    pluginConfigs: {}, // { [pluginId]: { ...fields } }
    customShortcuts: {}, // { [shortcutId]: canonical Electron accelerator } for 4 core shortcuts
    autoCheckUpdates: true, // Quiet background check on GitHub Releases
    language: 'auto', // 'auto' | 'zh-HK' | 'zh-CN' | 'en'
    clickThroughLock: false, // Ephemeral pass-through lock
    isHidden: false, // Ephemeral manual hide
  };

  let saveTimer = null;
  let saveInFlight = false;
  let saveQueued = false;
  let settingsSaveSeq = 0;
  let lastPersistedSeq = 0;
  let saveRetryCount = 0;

  function setLyricOffsetEntry(trackKey, offsetVal) {
    const key = String(trackKey || '').trim().slice(0, 220);
    if (!key || key === '__preview__') return false;
    const next = { ...(petState.lyricOffsets || {}) };
    delete next[key];
    const off = clampLyricOffset(offsetVal);
    if (Math.abs(off) >= 0.25) {
      next[key] = off;
    }
    const keys = Object.keys(next);
    while (keys.length > MAX_LYRIC_OFFSETS) {
      const oldest = keys.shift();
      if (oldest !== undefined) delete next[oldest];
    }
    petState.lyricOffsets = next;
    return true;
  }

  function getThemePayload() {
    return {
      theme: petState.uiTheme,
      customTheme: petState.customTheme,
    };
  }

  function getLoginLaunchConfig() {
    return platformAdapter.getLoginLaunchConfig(portableRoot, app.getAppPath(), process.execPath);
  }

  function loadSettings() {
    try {
      if (fsModule.existsSync(settingsPath)) {
        const raw = JSON.parse(fsModule.readFileSync(settingsPath, 'utf8'));
        if (typeof raw.characterId === 'string' && raw.characterId.trim()) {
          petState.characterId = raw.characterId.trim();
        }
        if (typeof raw.displayIndex === 'number' && Number.isInteger(raw.displayIndex) && raw.displayIndex >= 0) {
          petState.displayIndex = raw.displayIndex;
        }
        if (typeof raw.displayId === 'number' && Number.isFinite(raw.displayId)) {
          petState.displayId = raw.displayId;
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
        if (raw.desktopLyrics && typeof raw.desktopLyrics === 'object') {
          petState.desktopLyrics = sanitizeDesktopLyrics(raw.desktopLyrics, DEFAULT_DESKTOP_LYRICS);
        }
        if (raw.lyricOffsets && typeof raw.lyricOffsets === 'object') {
          petState.lyricOffsets = sanitizeLyricOffsets(raw.lyricOffsets);
        }
        if (typeof raw.musicBeatEnabled === 'boolean') petState.musicBeatEnabled = raw.musicBeatEnabled;
        if (typeof raw.singleImageMotion === 'string') {
          petState.singleImageMotion = sanitizeSingleImageMotion(raw.singleImageMotion, 'standard');
        }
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
        if (raw.customShortcuts && typeof raw.customShortcuts === 'object') {
          petState.customShortcuts = sanitizeCustomShortcuts(raw.customShortcuts);
        }
        if (typeof raw.autoCheckUpdates === 'boolean') petState.autoCheckUpdates = raw.autoCheckUpdates;
        if (typeof raw.language === 'string') {
          petState.language = normalizeLanguageSetting(raw.language);
        }
      }
    } catch (err) {
      console.warn('[ChibiPet] Failed to load settings.json, using defaults:', err.message);
    }
    if (i18n && typeof i18n.setLanguage === 'function') {
      i18n.setLanguage(petState.language);
    }
    try {
      const launchCfg = getLoginLaunchConfig();
      const login = app.getLoginItemSettings(launchCfg);
      if (typeof login.openAtLogin === 'boolean') {
        petState.autoLaunch = login.openAtLogin;
      }
    } catch (_) {}
  }

  function buildSettingsPayload() {
    return JSON.stringify(
      {
        characterId: petState.characterId,
        displayIndex: petState.displayIndex,
        displayId: petState.displayId,
        mode: petState.mode,
        posture: petState.posture,
        sizeKey: petState.sizeKey,
        xRatio: Number(petState.xRatio.toFixed(4)),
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
        fullscreenAutoHide: petState.fullscreenAutoHide,
        ecoIdleFps: petState.ecoIdleFps,
        todos: petState.todos,
        enabledPlugins: petState.enabledPlugins,
        pluginConfigs: petState.pluginConfigs,
        customShortcuts: petState.customShortcuts,
        autoCheckUpdates: petState.autoCheckUpdates,
        language: petState.language,
      },
      null,
      2
    );
  }

  function writeSettingsAtomicSync(payload, seq) {
    const tmpPath = `${settingsPath}.sync.${process.pid}.${seq}.tmp`;
    try {
      fsModule.writeFileSync(tmpPath, payload, 'utf8');
      try {
        fsModule.renameSync(tmpPath, settingsPath);
      } catch (_) {
        fsModule.writeFileSync(settingsPath, payload, 'utf8');
      }
      if (seq > lastPersistedSeq) lastPersistedSeq = seq;
      saveRetryCount = 0;
    } catch (err) {
      console.warn('[ChibiPet] Failed to save settings.json:', err.message);
    } finally {
      try {
        if (fsModule.existsSync(tmpPath)) fsModule.unlinkSync(tmpPath);
      } catch (_) {}
    }
  }

  async function flushSettingsAsync() {
    if (isQuitting()) return;
    if (saveInFlight) {
      saveQueued = true;
      return;
    }
    const mySeq = settingsSaveSeq;
    if (mySeq <= lastPersistedSeq) return;
    saveInFlight = true;
    let failed = false;
    const payload = buildSettingsPayload();
    const tmpPath = `${settingsPath}.async.${process.pid}.${mySeq}.tmp`;
    try {
      await fsModule.promises.writeFile(tmpPath, payload, 'utf8');
      if (isQuitting()) return;
      if (mySeq !== settingsSaveSeq || mySeq <= lastPersistedSeq) {
        if (settingsSaveSeq > lastPersistedSeq) saveQueued = true;
        return;
      }
      try {
        if (isQuitting()) return;
        await fsModule.promises.rename(tmpPath, settingsPath);
        if (mySeq === settingsSaveSeq) {
          if (mySeq > lastPersistedSeq) lastPersistedSeq = mySeq;
        } else {
          // A newer saveSettings() ran concurrently while rename was in flight; re-flush latest state.
          lastPersistedSeq = Math.min(lastPersistedSeq, mySeq);
          saveQueued = true;
        }
        saveRetryCount = 0;
      } catch (_renameErr) {
        if (isQuitting()) return;
        if (mySeq !== settingsSaveSeq || mySeq <= lastPersistedSeq) {
          if (settingsSaveSeq > lastPersistedSeq) saveQueued = true;
          return;
        }
        await fsModule.promises.writeFile(settingsPath, payload, 'utf8');
        if (mySeq === settingsSaveSeq) {
          if (mySeq > lastPersistedSeq) lastPersistedSeq = mySeq;
        } else {
          lastPersistedSeq = Math.min(lastPersistedSeq, mySeq);
          saveQueued = true;
        }
        saveRetryCount = 0;
      }
    } catch (err) {
      failed = true;
      saveRetryCount += 1;
      console.warn(
        `[ChibiPet] Failed to save settings.json (attempt ${saveRetryCount}/${MAX_SETTINGS_SAVE_RETRIES + 1}):`,
        err.message
      );
    } finally {
      try {
        await fsModule.promises.unlink(tmpPath);
      } catch (_) {}
      saveInFlight = false;
      const hasPending = saveQueued || settingsSaveSeq > lastPersistedSeq;
      saveQueued = false;
      if (hasPending && !isQuitting() && !saveTimer) {
        if (failed) {
          if (saveRetryCount <= MAX_SETTINGS_SAVE_RETRIES) {
            const backoffMs = 500 * Math.pow(3, saveRetryCount - 1);
            saveTimer = setTimeout(() => {
              saveTimer = null;
              flushSettingsAsync();
            }, backoffMs);
          } else {
            console.warn(
              `[ChibiPet] Pausing settings.json auto-retry after ${MAX_SETTINGS_SAVE_RETRIES} failed retries; will retry on next setting change.`
            );
          }
        } else {
          saveTimer = setTimeout(() => {
            saveTimer = null;
            flushSettingsAsync();
          }, 50);
        }
      }
    }
  }

  function saveSettings(immediate = false) {
    const mySeq = ++settingsSaveSeq;
    saveRetryCount = 0;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (immediate) {
      writeSettingsAtomicSync(buildSettingsPayload(), mySeq);
    } else {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        flushSettingsAsync();
      }, 240);
    }
  }

  function cancelPendingSave() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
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
    onAutoLaunchChanged();
  }

  function applyTodosMutation(payload, externalTodoAddedAt) {
    const nowTs = Date.now();
    if (externalTodoAddedAt) {
      for (const [k, ts] of externalTodoAddedAt.entries()) {
        if (nowTs - ts > 10000) externalTodoAddedAt.delete(k);
      }
    }

    let changed = false;
    if (Array.isArray(payload)) {
      const incoming = sanitizeTodos(payload);
      const incomingIds = new Set(incoming.map((item) => item.id));
      // Preserve any concurrent externally-added items (e.g. AI add_todo) that crossed in-flight
      for (const existing of petState.todos) {
        const addedTs = externalTodoAddedAt ? externalTodoAddedAt.get(existing.id) : 0;
        if (addedTs && nowTs - addedTs < 500 && !incomingIds.has(existing.id)) {
          if (incoming.length >= 30) incoming.shift();
          incoming.push(existing);
          incomingIds.add(existing.id);
        }
      }
      petState.todos = incoming;
      changed = true;
    } else if (payload && typeof payload === 'object' && typeof payload.op === 'string') {
      const op = payload.op;
      if (op === 'add') {
        const src = payload.item && typeof payload.item === 'object' ? payload.item : payload;
        const text = String(src.text || '').trim().slice(0, 120);
        if (text) {
          const id = String(src.id || `${nowTs}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 48);
          const existingIdx = petState.todos.findIndex((item) => item.id === id);
          if (existingIdx !== -1) {
            petState.todos[existingIdx] = { id, text, done: Boolean(src.done) };
          } else {
            if (petState.todos.length >= 30) petState.todos.shift();
            petState.todos.push({ id, text, done: Boolean(src.done) });
          }
          changed = true;
        }
      } else if (op === 'toggle') {
        const id = String(payload.id || '').slice(0, 48);
        const target = petState.todos.find((item) => item.id === id);
        if (target) {
          target.done = typeof payload.done === 'boolean' ? payload.done : !target.done;
          changed = true;
        }
      } else if (op === 'update') {
        const id = String(payload.id || '').slice(0, 48);
        const target = petState.todos.find((item) => item.id === id);
        if (target) {
          if (typeof payload.text === 'string' && payload.text.trim()) {
            target.text = payload.text.trim().slice(0, 120);
          }
          if (typeof payload.done === 'boolean') {
            target.done = payload.done;
          }
          changed = true;
        }
      } else if (op === 'delete') {
        const id = String(payload.id || '').slice(0, 48);
        const before = petState.todos.length;
        petState.todos = petState.todos.filter((item) => item.id !== id);
        if (externalTodoAddedAt) externalTodoAddedAt.delete(id);
        if (petState.todos.length !== before) changed = true;
      } else if (op === 'replace' && Array.isArray(payload.todos)) {
        petState.todos = sanitizeTodos(payload.todos);
        changed = true;
      }
    }

    return changed;
  }

  return {
    state: petState,
    setLyricOffsetEntry,
    getThemePayload,
    getLoginLaunchConfig,
    loadSettings,
    buildSettingsPayload,
    writeSettingsAtomicSync,
    flushSettingsAsync,
    saveSettings,
    cancelPendingSave,
    setAutoLaunch,
    applyTodosMutation,
    getSaveStats: () => ({
      settingsSaveSeq,
      lastPersistedSeq,
      saveRetryCount,
      saveInFlight,
      hasPendingTimer: Boolean(saveTimer),
    }),
  };
}

module.exports = {
  DEFAULT_DESKTOP_LYRICS,
  VALID_DL_COLOR_MODES,
  VALID_SINGLE_IMAGE_MOTIONS,
  MAX_LYRIC_OFFSETS,
  MAX_SETTINGS_SAVE_RETRIES,
  CUSTOMIZABLE_SHORTCUT_IDS,
  DEFAULT_CUSTOM_SHORTCUTS,
  FIXED_SHORTCUT_DEFAULTS,
  SIZE_MAP,
  sanitizeDesktopLyrics,
  sanitizeSingleImageMotion,
  clampLyricOffset,
  sanitizeLyricOffsets,
  isValidUiTheme,
  sanitizeCustomTheme,
  sanitizeTodos,
  validateShortcutAccelerator,
  sanitizeCustomShortcuts,
  createSettingsStore,
};
