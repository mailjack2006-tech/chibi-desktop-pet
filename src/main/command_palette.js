'use strict';

const { readClipboardTextSafe, isSensitiveClipboardText } = require('./utils');
const { isValidUiTheme } = require('./settings_store');

const MAX_RECENT_COMMANDS = 5;
const MAX_CLIPBOARD_PROMPT_CHARS = 2400;

/**
 * Formats an Electron accelerator string into a concise UI hint.
 * @param {string} accel
 * @param {string} platformName
 * @returns {string}
 */
function formatShortcutHint(accel, platformName) {
  if (!accel) return '';
  const mod = platformName === 'darwin' ? 'Cmd' : 'Ctrl';
  return String(accel).replace(/CommandOrControl/g, mod);
}

/**
 * Creates the Command Palette service responsible for building live, localized commands
 * and executing them cleanly against existing main-process services.
 * @param {Object} deps
 */
function createCommandPaletteService(deps) {
  const {
    clipboard,
    i18n,
    t,
    petState,
    settingsStore,
    windowManager,
    snipService,
    mediaBridgeService,
    pluginManager,
    platformName = process.platform,
    getActiveCharacterPack = () => null,
    getCharacterPacks = () => [],
    switchCharacter = () => {},
    getPomodoroState = () => ({ active: false, paused: false }),
    broadcastPlugins = async () => {},
    setAppLanguage = () => {},
    refreshTrayMenu = () => {},
    getShortcutAccelerator = () => '',
    toggleDesktopLyricsShortcut = () => {},
    toggleDesktopLyricsLockShortcut = () => {},
  } = deps;

  /** @type {string[]} */
  const recentIds = [];

  function recordRecent(id) {
    if (!id || typeof id !== 'string') return;
    const idx = recentIds.indexOf(id);
    if (idx !== -1) recentIds.splice(idx, 1);
    recentIds.unshift(id);
    if (recentIds.length > MAX_RECENT_COMMANDS) {
      recentIds.length = MAX_RECENT_COMMANDS;
    }
  }

  function getRecentRank(id) {
    return recentIds.indexOf(id);
  }

  function buildCommands() {
    const activePack = getActiveCharacterPack();
    const canSit = Boolean(activePack && activePack.capabilities && activePack.capabilities.sitting);
    const pomo = getPomodoroState() || { active: false, paused: false };
    const dlEnabled = Boolean(petState.desktopLyrics && petState.desktopLyrics.enabled);
    const dlLocked = Boolean(petState.desktopLyrics && petState.desktopLyrics.locked);
    const currentLang = (i18n && typeof i18n.getLocale === 'function' ? i18n.getLocale() : '') || petState.language || 'zh-HK';
    const shortcut = (id) => formatShortcutHint(getShortcutAccelerator(id), platformName);

    const catLabel = {
      quick: t('palette.cat.quick'),
      ai: t('palette.cat.ai'),
      widgets: t('palette.cat.widgets'),
      pet: t('palette.cat.pet'),
      character: t('palette.cat.character'),
      plugin: t('palette.cat.plugin'),
      theme: t('palette.cat.theme'),
    };

    const commands = [];
    const add = (entry) => {
      const recentRank = getRecentRank(entry.id);
      commands.push({
        id: entry.id,
        title: entry.title,
        subtitle: entry.subtitle || '',
        category: entry.category,
        categoryLabel: catLabel[entry.category] || entry.category,
        icon: entry.icon || 'spark',
        shortcut: entry.shortcut || '',
        badge: entry.badge || '',
        badgeTone: entry.badgeTone || '',
        keywords: entry.keywords || [],
        recentRank,
      });
    };

    // 1. Quick Tools
    add({
      id: 'tool:chat',
      title: t('palette.cmd.openChat'),
      subtitle: t('palette.cmd.openChatSub'),
      category: 'quick',
      icon: 'chat',
      shortcut: shortcut('chat'),
      keywords: ['chat', 'ai', 'assistant', 'talk', 'ask', 'duihua', 'liaotian', 'zhuli'],
    });
    add({
      id: 'tool:snip',
      title: t('palette.cmd.screenSnip'),
      subtitle: t('palette.cmd.screenSnipSub'),
      category: 'quick',
      icon: 'snip',
      shortcut: shortcut('snip'),
      keywords: ['snip', 'ocr', 'screenshot', 'translate', 'screen', 'kuangxuan', 'fanyi', 'jietu'],
    });
    add({
      id: 'tool:todo',
      title: t('palette.cmd.openTodo'),
      subtitle: t('palette.cmd.openTodoSub'),
      category: 'quick',
      icon: 'todo',
      shortcut: shortcut('todo'),
      keywords: ['todo', 'task', 'note', 'memo', 'daiban', 'suji'],
    });
    add({
      id: 'tool:clipboard',
      title: t('palette.cmd.openClipboard'),
      subtitle: t('palette.cmd.openClipboardSub'),
      category: 'quick',
      icon: 'clip',
      keywords: ['clipboard', 'clip', 'copy', 'history', 'jiantiebu', 'fuzhi'],
    });
    add({
      id: 'tool:control-center',
      title: t('palette.cmd.openControlCenter'),
      subtitle: t('palette.cmd.openControlCenterSub'),
      category: 'quick',
      icon: 'sliders',
      keywords: ['control', 'center', 'settings', 'preferences', 'config', 'kongzhi', 'shezhi'],
    });
    add({
      id: 'tool:rig-studio',
      title: t('palette.cmd.openRigStudio'),
      subtitle: t('palette.cmd.openRigStudioSub'),
      category: 'quick',
      icon: 'studio',
      keywords: ['studio', 'rig', 'character', 'workshop', 'edit', 'gongfang', 'gongzuotai', 'tiaojiao'],
    });

    // 2. AI & Clipboard Shortcuts
    add({
      id: 'ai:clip-translate',
      title: t('palette.cmd.clipTranslate'),
      subtitle: t('palette.cmd.clipTranslateSub'),
      category: 'ai',
      icon: 'spark',
      keywords: ['clipboard', 'clip', 'translate', 'ai', 'fanyi', 'jiantiebu'],
    });
    add({
      id: 'ai:clip-summarize',
      title: t('palette.cmd.clipSummarize'),
      subtitle: t('palette.cmd.clipSummarizeSub'),
      category: 'ai',
      icon: 'spark',
      keywords: ['clipboard', 'clip', 'summarize', 'summary', 'tldr', 'ai', 'zhaiyao', 'zongjie'],
    });
    add({
      id: 'ai:clip-explain',
      title: t('palette.cmd.clipExplain'),
      subtitle: t('palette.cmd.clipExplainSub'),
      category: 'ai',
      icon: 'spark',
      keywords: ['clipboard', 'clip', 'explain', 'error', 'debug', 'code', 'ai', 'jieshi', 'baocuo'],
    });
    add({
      id: 'nav:ai-settings',
      title: t('palette.cmd.openAiSettings'),
      subtitle: t('palette.cmd.openAiSettingsSub'),
      category: 'ai',
      icon: 'sliders',
      keywords: ['ai', 'api', 'key', 'model', 'persona', 'deepseek', 'openai', 'renshe'],
    });

    // 3. Widgets & Media
    add({
      id: 'pomo:toggle',
      title: pomo.active ? t('palette.cmd.pomoStop') : t('palette.cmd.pomoStart'),
      subtitle: t('palette.cmd.pomoSub'),
      category: 'widgets',
      icon: 'timer',
      badge: pomo.active ? t('palette.badge.running') : '',
      badgeTone: pomo.active ? 'active' : '',
      keywords: ['pomodoro', 'pomo', 'focus', 'timer', '25', 'fanqie', 'zhuanzhu', 'jishi'],
    });
    add({
      id: 'pomo:break',
      title: t('palette.cmd.pomoBreak'),
      subtitle: t('palette.cmd.pomoBreakSub'),
      category: 'widgets',
      icon: 'timer',
      keywords: ['pomodoro', 'pomo', 'break', 'rest', '5', 'xiuxi', 'fanqie'],
    });
    add({
      id: 'lyrics:toggle',
      title: t('palette.cmd.toggleDesktopLyrics'),
      subtitle: t('palette.cmd.toggleDesktopLyricsSub'),
      category: 'widgets',
      icon: 'music',
      shortcut: shortcut('desktopLyrics'),
      badge: dlEnabled ? t('palette.badge.on') : t('palette.badge.off'),
      badgeTone: dlEnabled ? 'active' : '',
      keywords: ['lyrics', 'desktop', 'subtitle', 'karaoke', 'geci', 'zimu'],
    });
    add({
      id: 'lyrics:lock',
      title: dlLocked ? t('palette.cmd.unlockDesktopLyrics') : t('palette.cmd.lockDesktopLyrics'),
      subtitle: t('palette.cmd.lockDesktopLyricsSub'),
      category: 'widgets',
      icon: 'lock',
      shortcut: shortcut('desktopLyricsLock'),
      badge: dlLocked ? t('palette.badge.locked') : '',
      badgeTone: dlLocked ? 'active' : '',
      keywords: ['lyrics', 'lock', 'unlock', 'passthrough', 'geci', 'suoding', 'chuantou'],
    });
    add({
      id: 'media:toggle',
      title: t('palette.cmd.mediaPlayPause'),
      subtitle: t('palette.cmd.mediaPlayPauseSub'),
      category: 'widgets',
      icon: 'music',
      keywords: ['music', 'media', 'play', 'pause', 'song', 'yinyue', 'bofang', 'zanting'],
    });
    add({
      id: 'media:next',
      title: t('palette.cmd.mediaNext'),
      subtitle: t('palette.cmd.mediaNextSub'),
      category: 'widgets',
      icon: 'music',
      keywords: ['music', 'media', 'next', 'skip', 'track', 'xiayishou', 'qiege'],
    });
    add({
      id: 'media:prev',
      title: t('palette.cmd.mediaPrev'),
      subtitle: t('palette.cmd.mediaPrevSub'),
      category: 'widgets',
      icon: 'music',
      keywords: ['music', 'media', 'prev', 'previous', 'back', 'shangyishou'],
    });
    add({
      id: 'media:beat',
      title: t('palette.cmd.toggleBeat'),
      subtitle: t('palette.cmd.toggleBeatSub'),
      category: 'widgets',
      icon: 'music',
      badge: petState.musicBeatEnabled ? t('palette.badge.on') : t('palette.badge.off'),
      badgeTone: petState.musicBeatEnabled ? 'active' : '',
      keywords: ['music', 'beat', 'nod', 'rhythm', 'jiepai', 'diantou'],
    });

    // 4. Pet Controls
    if (canSit) {
      const isSitting = petState.posture === 'sitting';
      add({
        id: 'pet:posture-toggle',
        title: isSitting ? t('palette.cmd.standUp') : t('palette.cmd.sitDown'),
        subtitle: t('palette.cmd.postureSub'),
        category: 'pet',
        icon: 'pet',
        badge: isSitting ? t('palette.badge.sitting') : t('palette.badge.standing'),
        keywords: ['sit', 'stand', 'posture', 'taskbar', 'zuoxia', 'zhanli', 'zishi'],
      });
    }
    add({
      id: 'pet:hide-toggle',
      title: petState.isHidden ? t('palette.cmd.showPet') : t('palette.cmd.hidePet'),
      subtitle: t('palette.cmd.hidePetSub'),
      category: 'pet',
      icon: 'pet',
      shortcut: shortcut('toggleHide'),
      badge: petState.isHidden ? t('palette.badge.hidden') : '',
      badgeTone: petState.isHidden ? 'active' : '',
      keywords: ['hide', 'show', 'pet', 'visible', 'yincang', 'xianshi'],
    });
    add({
      id: 'pet:lock-toggle',
      title: petState.clickThroughLock ? t('palette.cmd.unlockClickThrough') : t('palette.cmd.lockClickThrough'),
      subtitle: t('palette.cmd.lockClickThroughSub'),
      category: 'pet',
      icon: 'lock',
      shortcut: shortcut('lock'),
      badge: petState.clickThroughLock ? t('palette.badge.locked') : '',
      badgeTone: petState.clickThroughLock ? 'active' : '',
      keywords: ['lock', 'unlock', 'passthrough', 'click', 'suoding', 'chuantou'],
    });
    add({
      id: 'pet:sfx-toggle',
      title: t('palette.cmd.toggleSfx'),
      subtitle: t('palette.cmd.toggleSfxSub'),
      category: 'pet',
      icon: 'sound',
      badge: petState.sfxEnabled ? t('palette.badge.on') : t('palette.badge.off'),
      badgeTone: petState.sfxEnabled ? 'active' : '',
      keywords: ['sfx', 'sound', 'mute', 'audio', 'yinxiao', 'jingyin'],
    });
    add({
      id: 'pet:reset-pos',
      title: t('palette.cmd.resetPosition'),
      subtitle: t('palette.cmd.resetPositionSub'),
      category: 'pet',
      icon: 'pet',
      keywords: ['reset', 'position', 'center', 'chongzhi', 'weizhi'],
    });

    // 5. Dynamic Installed Characters
    const packs = getCharacterPacks() || [];
    for (const pack of packs) {
      if (!pack || !pack.id) continue;
      const isCurrent = Boolean(activePack && activePack.id === pack.id);
      add({
        id: `char:${pack.id}`,
        title: t('palette.cmd.switchCharacter', { name: pack.name || pack.id }),
        subtitle: t('palette.cmd.switchCharacterSub', { id: pack.id }),
        category: 'character',
        icon: 'user',
        badge: isCurrent ? t('palette.badge.active') : '',
        badgeTone: isCurrent ? 'active' : '',
        keywords: ['character', 'char', 'role', 'switch', 'juese', 'qiehuan', pack.id, pack.name || ''],
      });
    }

    // 6. Dynamic Plugins
    const plugins =
      pluginManager && typeof pluginManager.getListWithState === 'function'
        ? pluginManager.getListWithState(petState.enabledPlugins, petState.pluginConfigs)
        : [];
    for (const pl of plugins) {
      if (!pl || !pl.id) continue;
      const enabled = Boolean(pl.enabled);
      const displayName = pl.name || pl.id;
      add({
        id: `plugin:${pl.id}`,
        title: t('palette.cmd.togglePlugin', { name: displayName }),
        subtitle: pl.description || t('palette.cmd.togglePluginSub'),
        category: 'plugin',
        icon: 'plugin',
        badge: enabled ? t('palette.badge.on') : t('palette.badge.off'),
        badgeTone: enabled ? 'active' : '',
        keywords: ['plugin', 'widget', 'addon', 'extension', 'waigua', 'chajian', pl.id, displayName],
      });
    }

    // 7. Themes, Languages & Shortcuts Settings
    const themes = [
      { id: 'ios-light', key: 'palette.cmd.themeLight', kw: ['theme', 'light', 'white', 'bright', 'zhuti', 'mingliang', 'baitian'] },
      { id: 'ios-dark', key: 'palette.cmd.themeDark', kw: ['theme', 'dark', 'night', 'black', 'zhuti', 'heian', 'shense', 'yejian'] },
      { id: 'warm-editorial', key: 'palette.cmd.themeWarm', kw: ['theme', 'warm', 'paper', 'system', 'default', 'zhuti', 'nuanbai', 'tuijian'] },
      { id: 'custom', key: 'palette.cmd.themeCustom', kw: ['theme', 'custom', 'rgb', 'color', 'zhuti', 'ziding', 'secai'] },
    ];
    for (const th of themes) {
      const active = petState.uiTheme === th.id;
      add({
        id: `theme:${th.id}`,
        title: t(th.key),
        subtitle: t('palette.cmd.themeSub'),
        category: 'theme',
        icon: 'palette',
        badge: active ? t('palette.badge.active') : '',
        badgeTone: active ? 'active' : '',
        keywords: th.kw,
      });
    }

    const langs = [
      { id: 'zh-HK', key: 'control.language.zhHK', kw: ['language', 'lang', 'zh', 'tc', 'traditional', 'yuyan', 'fanti'] },
      { id: 'zh-CN', key: 'control.language.zhCN', kw: ['language', 'lang', 'zh', 'sc', 'simplified', 'yuyan', 'jianti'] },
      { id: 'en', key: 'control.language.en', kw: ['language', 'lang', 'en', 'english', 'yuyan', 'yingwen'] },
    ];
    for (const lg of langs) {
      const active = currentLang === lg.id;
      add({
        id: `lang:${lg.id}`,
        title: t('palette.cmd.switchLanguage', { lang: t(lg.key) }),
        subtitle: t('palette.cmd.switchLanguageSub'),
        category: 'theme',
        icon: 'globe',
        badge: active ? t('palette.badge.active') : '',
        badgeTone: active ? 'active' : '',
        keywords: lg.kw,
      });
    }

    add({
      id: 'nav:shortcuts',
      title: t('palette.cmd.openShortcuts'),
      subtitle: t('palette.cmd.openShortcutsSub'),
      category: 'theme',
      icon: 'sliders',
      keywords: ['shortcut', 'hotkey', 'keybind', 'keyboard', 'kuaijiejian', 'rejian'],
    });

    return commands;
  }

  function buildPayload() {
    return {
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
      platform: platformName,
      shortcut: formatShortcutHint(getShortcutAccelerator('palette'), platformName),
      commands: buildCommands(),
    };
  }

  async function runClipboardAiPrompt(promptKey) {
    const raw = (await readClipboardTextSafe(clipboard)).trim();
    if (!raw) {
      return { ok: false, keepOpen: true, error: t('palette.toast.clipboardEmpty') };
    }
    if (isSensitiveClipboardText(raw)) {
      return { ok: false, keepOpen: true, error: t('palette.toast.clipboardSensitive') };
    }
    const clipped = raw.length > MAX_CLIPBOARD_PROMPT_CHARS ? `${raw.slice(0, MAX_CLIPBOARD_PROMPT_CHARS)}...` : raw;
    const prompt = t(promptKey, { text: clipped });
    windowManager.hidePaletteWindow();
    windowManager.setPendingChatSnip({ prompt });
    windowManager.showChatWindow('chat');
    return { ok: true };
  }

  async function executeCommand(rawId) {
    const id = String(rawId || '').trim();
    if (!id) return { ok: false, error: t('control.errors.invalidData') };

    try {
      // Clipboard -> AI actions validate clipboard BEFORE closing so inline feedback stays visible
      if (id === 'ai:clip-translate') {
        const res = await runClipboardAiPrompt('palette.prompt.translate');
        if (res.ok) recordRecent(id);
        return res;
      }
      if (id === 'ai:clip-summarize') {
        const res = await runClipboardAiPrompt('palette.prompt.summarize');
        if (res.ok) recordRecent(id);
        return res;
      }
      if (id === 'ai:clip-explain') {
        const res = await runClipboardAiPrompt('palette.prompt.explain');
        if (res.ok) recordRecent(id);
        return res;
      }

      // Dynamic character switch
      if (id.startsWith('char:')) {
        const charId = id.slice(5);
        const pack = (getCharacterPacks() || []).find((p) => p && p.id === charId);
        if (!pack) return { ok: false, error: t('control.errors.packNotFound') };
        windowManager.hidePaletteWindow();
        switchCharacter(charId);
        recordRecent(id);
        return { ok: true };
      }

      // Dynamic plugin toggle
      if (id.startsWith('plugin:')) {
        const pluginId = id.slice(7);
        const plugins =
          pluginManager && typeof pluginManager.getListWithState === 'function'
            ? pluginManager.getListWithState(petState.enabledPlugins, petState.pluginConfigs)
            : [];
        const target = plugins.find((p) => p && p.id === pluginId);
        if (!target) return { ok: false, error: t('control.errors.invalidPluginId') };
        const nextEnabled = !target.enabled;
        petState.enabledPlugins = { ...(petState.enabledPlugins || {}), [pluginId]: nextEnabled };
        settingsStore.saveSettings();
        await broadcastPlugins();
        windowManager.broadcastState();
        windowManager.hidePaletteWindow();
        recordRecent(id);
        return { ok: true };
      }

      // Theme switch
      if (id.startsWith('theme:')) {
        const themeId = id.slice(6);
        if (!isValidUiTheme(themeId)) return { ok: false, error: t('control.errors.invalidData') };
        windowManager.hidePaletteWindow();
        petState.uiTheme = themeId;
        settingsStore.saveSettings();
        windowManager.broadcastState();
        recordRecent(id);
        return { ok: true };
      }

      // Language switch
      if (id.startsWith('lang:')) {
        const lang = id.slice(5);
        if (lang !== 'zh-HK' && lang !== 'zh-CN' && lang !== 'en') {
          return { ok: false, error: t('control.errors.invalidData') };
        }
        windowManager.hidePaletteWindow();
        setAppLanguage(lang);
        recordRecent(id);
        return { ok: true };
      }

      switch (id) {
        case 'tool:chat':
          windowManager.hidePaletteWindow();
          windowManager.showChatWindow('chat');
          recordRecent(id);
          return { ok: true };

        case 'tool:snip':
          windowManager.hidePaletteWindow();
          setTimeout(() => snipService.startScreenSnip(), 120);
          recordRecent(id);
          return { ok: true };

        case 'tool:todo':
          windowManager.hidePaletteWindow();
          windowManager.showTodoWindow('todo');
          recordRecent(id);
          return { ok: true };

        case 'tool:clipboard':
          windowManager.hidePaletteWindow();
          windowManager.showTodoWindow('clip');
          recordRecent(id);
          return { ok: true };

        case 'tool:control-center':
          windowManager.hidePaletteWindow();
          windowManager.openControlCenter('appearance');
          recordRecent(id);
          return { ok: true };

        case 'tool:rig-studio':
          windowManager.hidePaletteWindow();
          windowManager.openRigStudio();
          recordRecent(id);
          return { ok: true };

        case 'nav:ai-settings':
          windowManager.hidePaletteWindow();
          windowManager.openControlCenter('ai');
          recordRecent(id);
          return { ok: true };

        case 'nav:shortcuts':
          windowManager.hidePaletteWindow();
          windowManager.openControlCenter('system');
          recordRecent(id);
          return { ok: true };

        case 'pomo:toggle': {
          const pomo = getPomodoroState() || { active: false };
          windowManager.hidePaletteWindow();
          if (pomo.active) {
            windowManager.sendPomodoroCmd('stop', 25);
          } else {
            windowManager.sendPomodoroCmd('start', 25);
          }
          recordRecent(id);
          return { ok: true };
        }

        case 'pomo:break':
          windowManager.hidePaletteWindow();
          windowManager.sendPomodoroCmd('start-break', 5);
          recordRecent(id);
          return { ok: true };

        case 'lyrics:toggle':
          windowManager.hidePaletteWindow();
          toggleDesktopLyricsShortcut();
          recordRecent(id);
          return { ok: true };

        case 'lyrics:lock':
          windowManager.hidePaletteWindow();
          toggleDesktopLyricsLockShortcut();
          recordRecent(id);
          return { ok: true };

        case 'media:toggle':
        case 'media:next':
        case 'media:prev': {
          const mediaCmd = id.slice(6);
          const sent = mediaBridgeService.sendSmtcCommand(mediaCmd);
          if (sent === false) {
            return { ok: false, keepOpen: true, error: t('palette.toast.execFailed') };
          }
          windowManager.hidePaletteWindow();
          recordRecent(id);
          return { ok: true };
        }

        case 'media:beat':
          windowManager.hidePaletteWindow();
          petState.musicBeatEnabled = !petState.musicBeatEnabled;
          settingsStore.saveSettings();
          windowManager.broadcastState();
          recordRecent(id);
          return { ok: true };

        case 'pet:posture-toggle': {
          const activePack = getActiveCharacterPack();
          const canSit = Boolean(activePack && activePack.capabilities && activePack.capabilities.sitting);
          if (!canSit) return { ok: false, error: t('menu.tray.sitUnavailable') };
          windowManager.hidePaletteWindow();
          if (petState.isHidden) windowManager.setPetHidden(false);
          petState.posture = petState.posture === 'sitting' ? 'standing' : 'sitting';
          settingsStore.saveSettings();
          windowManager.broadcastState();
          refreshTrayMenu();
          recordRecent(id);
          return { ok: true };
        }

        case 'pet:hide-toggle':
          windowManager.hidePaletteWindow();
          windowManager.setPetHidden(!petState.isHidden);
          recordRecent(id);
          return { ok: true };

        case 'pet:lock-toggle':
          windowManager.hidePaletteWindow();
          windowManager.setClickThroughLock(!petState.clickThroughLock);
          recordRecent(id);
          return { ok: true };

        case 'pet:sfx-toggle':
          windowManager.hidePaletteWindow();
          petState.sfxEnabled = !petState.sfxEnabled;
          settingsStore.saveSettings();
          windowManager.broadcastState();
          recordRecent(id);
          return { ok: true };

        case 'pet:reset-pos': {
          windowManager.hidePaletteWindow();
          if (petState.isHidden) windowManager.setPetHidden(false);
          petState.xRatio = 0.78;
          windowManager.clearCustomPositions();
          settingsStore.saveSettings();
          const mainWindow = windowManager.getMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('pet:reset-position');
          }
          windowManager.sendPetToast(t('control.toast.positionReset'));
          recordRecent(id);
          return { ok: true };
        }

        default:
          return { ok: false, error: t('control.errors.invalidData') };
      }
    } catch (err) {
      return { ok: false, error: (err && err.message) || t('palette.toast.execFailed') };
    }
  }

  return {
    buildCommands,
    buildPayload,
    executeCommand,
    getRecentIds: () => recentIds.slice(),
    clearRecent: () => {
      recentIds.length = 0;
    },
  };
}

module.exports = {
  MAX_RECENT_COMMANDS,
  MAX_CLIPBOARD_PROMPT_CHARS,
  formatShortcutHint,
  createCommandPaletteService,
};
