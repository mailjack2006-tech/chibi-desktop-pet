'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  MAX_SINGLE_PNG_BYTES,
  exportChibiPack,
  inspectChibiPack,
  installChibiPack,
  installSinglePngPack,
  hasPngMagic,
  loadDialoguesFromDir,
  saveDialoguesToDir,
} = require('../chibipack');
const { isAllowedGithubUrl } = require('../updater');
const {
  CUSTOMIZABLE_SHORTCUT_IDS,
  DEFAULT_CUSTOM_SHORTCUTS,
  sanitizeDesktopLyrics,
  sanitizeSingleImageMotion,
  isValidUiTheme,
  sanitizeCustomTheme,
  validateShortcutAccelerator,
} = require('../settings_store');
const { isFromWin, isStrictSubpath } = require('../utils');

/**
 * Registers Control Center IPC channels: state sync, quick actions, .chibipack import/export,
 * per-character dialogues, plugin toggles/configs, global shortcut customization,
 * diagnostics recording, and auto-updater actions.
 * @param {import('./index').MainIpcContext} ctx
 */
function registerControlIpc(ctx) {
  const {
    ipcMain,
    screen,
    shell,
    dialog,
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
    portableRoot,
    charactersDir,
    globalShortcutSpecs,
    getAiService,
    getAppUpdater,
    getActiveCharacterPack,
    scanPacks,
    getCharacterPacks,
    setCharacterPacks,
    reloadCharacterPacks,
    switchCharacter,
    updateTrayIconForCharacter,
    getInstallingPack,
    setInstallingPack,
    broadcastPlugins,
    refreshTrayMenu,
    createDesktopShortcut,
    buildControlCenterPayload,
    getConfiguredShortcutAccelerator,
    pauseGlobalShortcutsForRecording,
    resumeGlobalShortcutsIfPaused,
    registerGlobalShortcuts,
    getFailedShortcuts,
    relaunchUpdatedApp,
  } = ctx;

  // --- Standalone Chibi Control Center IPC ---
  ipcMain.handle('control:get-all', async (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) return null;
    const aiService = getAiService();
    if (aiService && aiService.readyPromise) await aiService.readyPromise;
    return buildControlCenterPayload();
  });

  ipcMain.handle('control:update-state', (event, patch) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) return null;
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
      const displays = screen.getAllDisplays();
      const clampedIdx = displays.length > 0 ? Math.min(displays.length - 1, patch.displayIndex) : 0;
      const nextDisplay = displays[clampedIdx] || null;
      const nextId = nextDisplay ? nextDisplay.id : null;
      if (clampedIdx !== petState.displayIndex || nextId !== petState.displayId) {
        petState.displayIndex = clampedIdx;
        petState.displayId = nextId;
        windowManager.clearCustomPositions();
        boundsDirty = true;
      }
    }
    if (typeof patch.sfxEnabled === 'boolean') petState.sfxEnabled = patch.sfxEnabled;
    if (typeof patch.musicBarEnabled === 'boolean') {
      petState.musicBarEnabled = patch.musicBarEnabled;
      bridgeDirty = true;
      if (!petState.musicBarEnabled) {
        mediaBridgeService.clearMediaCache(true);
      }
    }
    if (typeof patch.lyricsEnabled === 'boolean') {
      petState.lyricsEnabled = patch.lyricsEnabled;
      if (!petState.lyricsEnabled) {
        mediaBridgeService.clearLyricsTrackCache();
      }
    }
    if (patch.desktopLyrics && typeof patch.desktopLyrics === 'object') {
      petState.desktopLyrics = sanitizeDesktopLyrics(patch.desktopLyrics, petState.desktopLyrics);
    }
    if (typeof patch.musicBeatEnabled === 'boolean') petState.musicBeatEnabled = patch.musicBeatEnabled;
    if (typeof patch.singleImageMotion === 'string') {
      petState.singleImageMotion = sanitizeSingleImageMotion(patch.singleImageMotion, petState.singleImageMotion);
    }
    if (typeof patch.sedentaryEnabled === 'boolean') {
      petState.sedentaryEnabled = patch.sedentaryEnabled;
      if (!petState.sedentaryEnabled) windowManager.resetActiveWorkSeconds();
    }
    if (typeof patch.fullscreenAutoHide === 'boolean') {
      petState.fullscreenAutoHide = patch.fullscreenAutoHide;
      bridgeDirty = true;
      windowManager.syncPetFullscreenVisibility();
      if (!petState.fullscreenAutoHide) windowManager.handleFullscreenEvent(false);
    }
    if (typeof patch.ecoIdleFps === 'boolean') petState.ecoIdleFps = patch.ecoIdleFps;
    if (typeof patch.autoCheckUpdates === 'boolean') petState.autoCheckUpdates = patch.autoCheckUpdates;
    if (typeof patch.autoLaunch === 'boolean') settingsStore.setAutoLaunch(patch.autoLaunch);
    if (typeof patch.clickThroughLock === 'boolean') windowManager.setClickThroughLock(patch.clickThroughLock);
    if (typeof patch.isHidden === 'boolean') windowManager.setPetHidden(patch.isHidden);
    else if (
      petState.isHidden &&
      (typeof patch.musicBarEnabled === 'boolean' ||
        typeof patch.lyricsEnabled === 'boolean' ||
        (patch.desktopLyrics && typeof patch.desktopLyrics === 'object'))
    ) {
      windowManager.syncHiddenLyricsOverlayState();
    }

    settingsStore.saveSettings();
    if (bridgeDirty) {
      if (mediaBridgeService.shouldRunBridge()) mediaBridgeService.startSmtcBridge();
      else mediaBridgeService.stopSmtcBridge();
    }
    if (boundsDirty) {
      windowManager.syncOverlayBounds();
      windowManager.repositionFloatingWindows();
    }
    windowManager.broadcastState();
    if (menuDirty) refreshTrayMenu();
    return buildControlCenterPayload();
  });

  ipcMain.handle('control:action', async (event, payload) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, message: t('control.errors.unauthorized') };
    }
    const act = payload && typeof payload === 'object' ? String(payload.action || '') : '';
    if (act === 'create-pet-shortcut' || act === 'create-settings-shortcut') {
      const ok = await createDesktopShortcut(true);
      return {
        ok,
        message: ok ? t('control.toast.shortcutCreated') : t('control.toast.shortcutFailed'),
      };
    }
    if (act === 'reset-position') {
      if (petState.isHidden) windowManager.setPetHidden(false);
      petState.xRatio = 0.78;
      windowManager.clearCustomPositions();
      settingsStore.saveSettings();
      const mainWindow = windowManager.getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:reset-position');
      }
      return { ok: true, message: t('control.toast.positionReset') };
    }
    if (act === 'switch-char' && payload.id) {
      switchCharacter(String(payload.id));
      return { ok: true, data: buildControlCenterPayload() };
    }
    if (act === 'rescan-chars') {
      reloadCharacterPacks();
      return { ok: true, data: buildControlCenterPayload(), message: t('control.toast.charsRescanned') };
    }
    if (act === 'open-chars-dir') {
      try {
        if (!fs.existsSync(charactersDir)) fs.mkdirSync(charactersDir, { recursive: true });
        await shell.openPath(charactersDir);
        return { ok: true };
      } catch (err) {
        return { ok: false, message: err.message };
      }
    }
    if (act === 'open-studio') {
      windowManager.openRigStudio();
      return { ok: true };
    }
    if (act === 'open-palette') {
      windowManager.showPaletteWindow();
      return { ok: true };
    }
    if (act === 'open-chat') {
      windowManager.showChatWindow('chat');
      return { ok: true };
    }
    if (act === 'open-todo') {
      windowManager.showTodoWindow('todo');
      return { ok: true };
    }
    if (act === 'open-snip') {
      setTimeout(() => snipService.startScreenSnip(), 120);
      return { ok: true };
    }
    if (act === 'start-pomodoro') {
      const mins = Math.max(1, Math.min(120, Number(payload.minutes) || 25));
      const mode = payload.mode === 'break' ? 'start-break' : payload.mode === 'stop' ? 'stop' : 'start';
      windowManager.sendPomodoroCmd(mode, mins);
      return {
        ok: true,
        message: mode === 'stop' ? t('control.toast.pomodoroStopped') : t('control.toast.pomodoroStarted', { minutes: mins }),
      };
    }
    if (act === 'preview-music') {
      if (petState.isHidden) windowManager.setPetHidden(false);
      const mainWindow = windowManager.getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:preview-widget', 'music');
      }
      return { ok: true, message: t('control.toast.previewMusic') };
    }
    if (act === 'preview-sedentary') {
      if (petState.isHidden) windowManager.setPetHidden(false);
      const mainWindow = windowManager.getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:sedentary-nudge', { minutes: 50, preview: true });
      }
      return { ok: true, message: t('control.toast.previewSedentary') };
    }
    if (act === 'show-welcome') {
      if (petState.isHidden) windowManager.setPetHidden(false);
      const mainWindow = windowManager.getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pet:show-welcome');
      }
      return { ok: true };
    }
    if (act === 'open-plugins-dir') {
      try {
        const pDir = path.join(portableRoot, 'plugins');
        if (!fs.existsSync(pDir)) fs.mkdirSync(pDir, { recursive: true });
        await shell.openPath(pDir);
        return { ok: true };
      } catch (err) {
        return { ok: false, message: err.message };
      }
    }
    if (act === 'rescan-plugins') {
      pluginManager.scan();
      await broadcastPlugins();
      return {
        ok: true,
        data: buildControlCenterPayload(),
        message: t('control.toast.pluginsRescanned', { count: pluginManager.plugins.length }),
      };
    }
    return { ok: false, message: t('control.errors.unknownAction') };
  });

  // --- .chibipack Installer / Exporter & Per-Character Dialogues IPC ---
  ipcMain.handle('control:install-chibipack', async (event, payload) => {
    const controlCenterWindow = windowManager.getControlCenterWindow();
    if (!isFromWin(event, controlCenterWindow)) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    if (getInstallingPack()) return { ok: false, error: t('control.errors.installFailed') };
    setInstallingPack(true);
    let tmpStageDir = '';
    try {
      let filePath = payload && typeof payload.filePath === 'string' ? payload.filePath.trim() : '';
      if (!filePath) {
        const pick = await dialog.showOpenDialog(controlCenterWindow, {
          title: t('dialog.installChibiPackTitle'),
          filters: [{ name: t('dialog.chibiPackOpenFilter'), extensions: ['chibipack', 'zip', 'png'] }],
          properties: ['openFile'],
        });
        if (pick.canceled || !pick.filePaths || !pick.filePaths[0]) {
          return { ok: false, canceled: true };
        }
        filePath = pick.filePaths[0];
      }

      const origExt = path.extname(filePath).toLowerCase();
      const origBaseName = path.basename(filePath, path.extname(filePath));
      let isPngCandidate = origExt === '.png';

      // Snapshot file once into a private temp directory to avoid TOCTOU across validation/dialogs
      let effectivePath = filePath;
      try {
        const fd = fs.openSync(filePath, 'r');
        try {
          const st = fs.fstatSync(fd);
          if (st.isFile()) {
            const headBuf = Buffer.alloc(8);
            const headRead = fs.readSync(fd, headBuf, 0, 8, 0);
            if (headRead >= 8 && hasPngMagic(headBuf)) {
              isPngCandidate = true;
            }
            const maxBytes = isPngCandidate ? MAX_SINGLE_PNG_BYTES : 50 * 1024 * 1024;
            if (st.size <= maxBytes) {
              tmpStageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chibi-pack-import-'));
              try {
                fs.chmodSync(tmpStageDir, 0o700);
              } catch (_) {}
              const safeBase =
                path.basename(filePath).replace(/[\\/:*?"<>|\0]/g, '_') ||
                (isPngCandidate ? 'sprite.png' : 'pack.chibipack');
              const stagedPath = path.join(tmpStageDir, safeBase);
              const buf = Buffer.allocUnsafe(st.size);
              let offset = 0;
              while (offset < st.size) {
                const n = fs.readSync(fd, buf, offset, st.size - offset, offset);
                if (n <= 0) break;
                offset += n;
              }
              fs.writeFileSync(stagedPath, offset === st.size ? buf : buf.subarray(0, offset), { mode: 0o600 });
              effectivePath = stagedPath;
            }
          }
        } finally {
          fs.closeSync(fd);
        }
      } catch (_) {
        // Let installer return its standard localized error
      }

      if (isPngCandidate) {
        const res = installSinglePngPack(effectivePath, charactersDir, {
          protectedIds: ['mask_girl'],
          baseName: origBaseName,
          t,
          nativeImage,
        });
        if (!res.ok) return res;
        reloadCharacterPacks();
        switchCharacter(res.id);
        return {
          ok: true,
          kind: 'single-png',
          id: res.id,
          name: res.name,
          personaApplied: false,
          data: buildControlCenterPayload(),
        };
      }

      const info = inspectChibiPack(effectivePath, { t });
      if (!info.ok) return info;
      let allowPersona = false;
      if (info.hasPersona) {
        const currentCc = windowManager.getControlCenterWindow();
        const parentWin = currentCc && !currentCc.isDestroyed() ? currentCc : undefined;
        const choice = await dialog.showMessageBox(parentWin, {
          type: 'question',
          title: t('dialog.personaPromptTitle'),
          message: t('dialog.personaPromptMessage', { name: info.name, length: info.personaLength }),
          detail: t('dialog.personaPromptDetail', { preview: info.personaPreview }),
          buttons: [
            t('dialog.personaBtnApply'),
            t('dialog.personaBtnSkip'),
            t('dialog.personaBtnCancel'),
          ],
          defaultId: 1,
          cancelId: 2,
        });
        if (choice.response === 2) return { ok: false, canceled: true };
        allowPersona = choice.response === 0;
      }
      const res = installChibiPack(effectivePath, charactersDir, {
        protectedIds: ['mask_girl'],
        allowPersona,
        t,
        locale: i18n.getLocale(),
      });
      if (!res.ok) return res;
      reloadCharacterPacks();
      switchCharacter(res.id);
      return {
        ok: true,
        id: res.id,
        name: res.name,
        personaApplied: Boolean(res.personaApplied),
        data: buildControlCenterPayload(),
      };
    } catch (err) {
      return { ok: false, error: err.message || t('control.errors.installFailed') };
    } finally {
      setInstallingPack(false);
      if (tmpStageDir) {
        try {
          fs.rmSync(tmpStageDir, { recursive: true, force: true });
        } catch (_) {}
      }
    }
  });

  let deletingCharacterPack = false;

  ipcMain.handle('control:delete-character', async (event, charId) => {
    const controlCenterWindow = windowManager.getControlCenterWindow();
    if (!isFromWin(event, controlCenterWindow)) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    if (deletingCharacterPack || getInstallingPack()) {
      return { ok: false, error: t('control.errors.deleteInProgress') };
    }
    deletingCharacterPack = true;
    try {
      const id = String(charId || '').trim();
      const idLower = id.toLowerCase();
      if (!id || idLower === 'mask_girl') {
        return { ok: false, error: t('control.errors.cannotDeleteDefault') };
      }

      const scanned = scanPacks();
      setCharacterPacks(scanned);
      const pack = scanned.find((p) => p.id === id);
      if (!pack || !pack.dir) {
        return { ok: false, error: t('control.errors.packNotFound') };
      }

      let rootReal = '';
      let targetReal = '';
      try {
        const rootStat = fs.lstatSync(charactersDir);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
          return { ok: false, error: t('control.errors.packNotFound') };
        }
        rootReal = fs.realpathSync(charactersDir);

        const targetStat = fs.lstatSync(pack.dir);
        if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
          return { ok: false, error: t('control.errors.packNotFound') };
        }
        targetReal = fs.realpathSync(pack.dir);
      } catch (_) {
        return { ok: false, error: t('control.errors.packNotFound') };
      }

      if (path.basename(targetReal).toLowerCase() === 'mask_girl') {
        return { ok: false, error: t('control.errors.cannotDeleteDefault') };
      }
      if (!isStrictSubpath(targetReal, rootReal)) {
        return { ok: false, error: t('control.errors.packNotFound') };
      }

      const displayName = String(pack.name || pack.id);
      const parentWin = controlCenterWindow && !controlCenterWindow.isDestroyed() ? controlCenterWindow : undefined;
      const choice = await dialog.showMessageBox(parentWin, {
        type: 'warning',
        title: t('dialog.deleteCharTitle'),
        message: t('dialog.deleteCharMessage', { name: displayName }),
        detail: t('dialog.deleteCharDetail', { id: pack.id }),
        buttons: [t('dialog.deleteCharBtnConfirm'), t('dialog.deleteCharBtnCancel')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
      if (!choice || choice.response !== 0) {
        return { ok: false, canceled: true };
      }

      // Re-verify right before moving to Recycle Bin / Trash (TOCTOU guard)
      try {
        const preStat = fs.lstatSync(pack.dir);
        if (preStat.isSymbolicLink() || !preStat.isDirectory()) {
          return { ok: false, error: t('control.errors.packNotFound') };
        }
        const preReal = fs.realpathSync(pack.dir);
        if (
          path.basename(preReal).toLowerCase() === 'mask_girl' ||
          !isStrictSubpath(preReal, rootReal)
        ) {
          return { ok: false, error: t('control.errors.cannotDeleteDefault') };
        }
        targetReal = preReal;
      } catch (_) {
        return { ok: false, error: t('control.errors.packNotFound') };
      }

      if (!shell || typeof shell.trashItem !== 'function') {
        return { ok: false, error: t('control.errors.deleteFailed') };
      }
      await shell.trashItem(targetReal);

      const wasActive = String(petState.characterId || '').toLowerCase() === idLower;
      reloadCharacterPacks();
      if (wasActive) {
        const remaining = getCharacterPacks();
        const fallbackPack = remaining.find((p) => p.id === 'mask_girl') || remaining[0] || null;
        if (fallbackPack) {
          switchCharacter(fallbackPack.id);
        } else {
          petState.characterId = '';
          petState.posture = 'standing';
          settingsStore.saveSettings(true);
          if (typeof updateTrayIconForCharacter === 'function') {
            updateTrayIconForCharacter(null);
          }
          refreshTrayMenu();
          windowManager.broadcastState();
          const mainWindow = windowManager.getMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('pet:character-changed', null);
          }
          const chatWindow = windowManager.getChatWindow();
          if (chatWindow && !chatWindow.isDestroyed() && aiToolsHost) {
            chatWindow.webContents.send('chat:context-sync', aiToolsHost.getAiContextSnapshot());
          }
        }
      }

      return {
        ok: true,
        id: pack.id,
        name: displayName,
        switchedFallback: wasActive,
        data: buildControlCenterPayload(),
      };
    } catch (err) {
      return { ok: false, error: (err && err.message) || t('control.errors.deleteFailed') };
    } finally {
      deletingCharacterPack = false;
    }
  });

  ipcMain.handle('control:export-chibipack', async (event, charId) => {
    const controlCenterWindow = windowManager.getControlCenterWindow();
    const rigStudioWindow = windowManager.getRigStudioWindow();
    if (!isFromWin(event, controlCenterWindow, rigStudioWindow)) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    try {
      const id = String(charId || '').trim();
      const scanned = scanPacks();
      setCharacterPacks(scanned);
      const pack = scanned.find((p) => p.id === id);
      if (!pack || !pack.dir) return { ok: false, error: t('control.errors.packNotFound') };
      const parentWin =
        event.sender === (rigStudioWindow && !rigStudioWindow.isDestroyed() && rigStudioWindow.webContents)
          ? rigStudioWindow
          : controlCenterWindow;
      const save = await dialog.showSaveDialog(parentWin, {
        title: t('dialog.exportChibiPackTitle'),
        defaultPath: `${pack.id}.chibipack`,
        filters: [{ name: t('dialog.chibiPackSaveFilter'), extensions: ['chibipack'] }],
      });
      if (save.canceled || !save.filePath) return { ok: false, canceled: true };
      return exportChibiPack(pack.dir, save.filePath, {
        id: pack.id,
        name: pack.name,
        rigProfile: pack.rigProfile,
        t,
      });
    } catch (err) {
      return { ok: false, error: err.message || t('control.errors.exportFailed') };
    }
  });

  ipcMain.handle('control:get-dialogues', (event, charId) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const id = String(charId || '').trim();
    const pack = getCharacterPacks().find((p) => p.id === id);
    if (!pack || !pack.dir) return { ok: false, error: t('control.errors.packNotFound') };
    return {
      ok: true,
      dialogues: loadDialoguesFromDir(pack.dir, { locale: i18n.getLocale() }),
      name: pack.name,
      id: pack.id,
    };
  });

  ipcMain.handle('control:save-dialogues', (event, payload) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    if (!payload || typeof payload !== 'object') return { ok: false, error: t('control.errors.invalidData') };
    const id = String(payload.id || '').trim();
    const pack = getCharacterPacks().find((p) => p.id === id);
    if (!pack || !pack.dir) return { ok: false, error: t('control.errors.packNotFound') };
    const res = saveDialoguesToDir(pack.dir, payload.dialogues, { t, locale: i18n.getLocale() });
    if (!res.ok) return res;
    pack.dialogues = res.dialogues;
    pack.hasCustomDialogues = true;
    const mainWindow = windowManager.getMainWindow();
    if (petState.characterId === id && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:dialogues-update', res.dialogues);
    }
    return { ok: true, dialogues: res.dialogues };
  });

  // --- Modular Plugin Controls IPC ---
  ipcMain.handle('control:toggle-plugin', async (event, payload) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const id = payload && String(payload.id || '').trim();
    if (!id) return { ok: false, error: t('control.errors.invalidPluginId') };
    petState.enabledPlugins = { ...(petState.enabledPlugins || {}), [id]: Boolean(payload.enabled) };
    settingsStore.saveSettings();
    await broadcastPlugins();
    return { ok: true, data: buildControlCenterPayload() };
  });

  ipcMain.handle('control:save-plugin-config', async (event, payload) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const id = payload && String(payload.id || '').trim();
    if (!id || !payload.config || typeof payload.config !== 'object') {
      return { ok: false, error: t('control.errors.invalidConfig') };
    }
    petState.pluginConfigs = { ...(petState.pluginConfigs || {}), [id]: payload.config };
    settingsStore.saveSettings();
    await broadcastPlugins();
    return { ok: true, data: buildControlCenterPayload() };
  });

  ipcMain.on('control:win-action', (event, act) => {
    const controlCenterWindow = windowManager.getControlCenterWindow();
    if (!isFromWin(event, controlCenterWindow)) return;
    if (act === 'minimize') controlCenterWindow.minimize();
    else if (act === 'close') controlCenterWindow.close();
  });

  // --- Customizable Global Shortcuts (P-03) IPC ---
  ipcMain.handle('control:update-shortcuts', (event, payload) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const req = payload && typeof payload === 'object' ? payload : {};
    const action = String(req.action || '');

    if (action === 'pause') {
      pauseGlobalShortcutsForRecording();
      return { ok: true };
    }
    if (action === 'resume') {
      resumeGlobalShortcutsIfPaused();
      return { ok: true, data: buildControlCenterPayload() };
    }
    if (action === 'reset-all') {
      petState.customShortcuts = {};
      settingsStore.saveSettings(true);
      registerGlobalShortcuts();
      refreshTrayMenu();
      const data = buildControlCenterPayload();
      const ccWin = windowManager.getControlCenterWindow();
      if (ccWin && !ccWin.isDestroyed()) {
        ccWin.webContents.send('control:state-sync', data);
      }
      return { ok: true, data };
    }
    if (action === 'reset-one') {
      const id = String(req.id || '').trim();
      if (!CUSTOMIZABLE_SHORTCUT_IDS.includes(id)) {
        resumeGlobalShortcutsIfPaused();
        return { ok: false, error: t('control.errors.invalidData') };
      }
      const defaultAccel = DEFAULT_CUSTOM_SHORTCUTS[id];
      const dupSpec = globalShortcutSpecs.find(
        (s) => s.id !== id && getConfiguredShortcutAccelerator(s) === defaultAccel
      );
      if (dupSpec) {
        resumeGlobalShortcutsIfPaused();
        const conflictLabel = dupSpec.labelKey ? t(dupSpec.labelKey) : dupSpec.id;
        return {
          ok: false,
          reason: 'duplicate',
          conflictWithId: dupSpec.id,
          error: t('control.system.kbdErrDuplicate', { label: conflictLabel }),
          data: buildControlCenterPayload(),
        };
      }
      const next = { ...(petState.customShortcuts || {}) };
      delete next[id];
      petState.customShortcuts = next;
      settingsStore.saveSettings(true);
      registerGlobalShortcuts();
      refreshTrayMenu();
      const data = buildControlCenterPayload();
      const ccWin = windowManager.getControlCenterWindow();
      if (ccWin && !ccWin.isDestroyed()) {
        ccWin.webContents.send('control:state-sync', data);
      }
      return { ok: true, data };
    }
    if (action === 'set') {
      const id = String(req.id || '').trim();
      if (!CUSTOMIZABLE_SHORTCUT_IDS.includes(id)) {
        resumeGlobalShortcutsIfPaused();
        return { ok: false, error: t('control.errors.invalidData') };
      }
      const check = validateShortcutAccelerator(req.accelerator);
      if (!check.ok) {
        resumeGlobalShortcutsIfPaused();
        const errKey =
          check.reason === 'reserved_system'
            ? 'control.system.kbdErrReserved'
            : check.reason === 'need_modifier'
              ? 'control.system.kbdErrNeedModifier'
              : 'control.system.kbdErrInvalid';
        return {
          ok: false,
          reason: check.reason,
          error: t(errKey),
          data: buildControlCenterPayload(),
        };
      }

      // Check against all other 6 shortcuts (other customizable + built-in fixed shortcuts)
      const dupSpec = globalShortcutSpecs.find(
        (s) => s.id !== id && getConfiguredShortcutAccelerator(s) === check.accelerator
      );
      if (dupSpec) {
        resumeGlobalShortcutsIfPaused();
        const conflictLabel = dupSpec.labelKey ? t(dupSpec.labelKey) : dupSpec.id;
        return {
          ok: false,
          reason: 'duplicate',
          conflictWithId: dupSpec.id,
          error: t('control.system.kbdErrDuplicate', { label: conflictLabel }),
          data: buildControlCenterPayload(),
        };
      }

      const next = { ...(petState.customShortcuts || {}) };
      if (check.accelerator === DEFAULT_CUSTOM_SHORTCUTS[id]) {
        delete next[id];
      } else {
        next[id] = check.accelerator;
      }
      petState.customShortcuts = next;
      settingsStore.saveSettings(true);
      registerGlobalShortcuts();
      refreshTrayMenu();
      const osConflict = getFailedShortcuts().some((f) => f.id === id);
      const data = buildControlCenterPayload();
      const ccWin = windowManager.getControlCenterWindow();
      if (ccWin && !ccWin.isDestroyed()) {
        ccWin.webContents.send('control:state-sync', data);
      }
      return {
        ok: true,
        accelerator: check.accelerator,
        osConflict,
        data,
      };
    }

    return { ok: false, error: t('control.errors.unknownAction') };
  });

  // --- Unified Memory Ring Buffer & 30s Diagnostic Recording (P-10 + P-16) IPC ---
  ipcMain.handle('control:diag-start', (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const diagState = windowManager.startDiagRecording();
    return { ok: true, diagState, data: buildControlCenterPayload() };
  });

  ipcMain.handle('control:diag-stop', (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const diagState = windowManager.stopDiagRecording(true);
    return { ok: true, diagState, data: buildControlCenterPayload() };
  });

  ipcMain.handle('control:diag-copy', async (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    try {
      return await windowManager.buildSanitizedDiagSummary();
    } catch (err) {
      return { ok: false, error: (err && err.message) || t('control.diag.copyFailed') };
    }
  });

  // --- Auto-Updater IPC ---
  ipcMain.handle('control:check-updates', async (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) return null;
    const appUpdater = getAppUpdater();
    if (!appUpdater) return null;
    return appUpdater.checkForUpdates({ silent: false });
  });

  ipcMain.handle('control:install-update', async (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const appUpdater = getAppUpdater();
    if (!appUpdater) return { ok: false, error: t('control.errors.updaterNotReady') };
    return appUpdater.installUpdate();
  });

  ipcMain.handle('control:relaunch-app', (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) return false;
    relaunchUpdatedApp();
    return true;
  });

  ipcMain.handle('control:open-release-page', async (event) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) return false;
    const appUpdater = getAppUpdater();
    const st = appUpdater ? appUpdater.getState() : null;
    const url =
      (st && isAllowedGithubUrl(st.releaseUrl) && st.releaseUrl) ||
      'https://github.com/mailjack2006-tech/chibi-desktop-pet/releases';
    await shell.openExternal(url);
    return true;
  });
}

module.exports = { registerControlIpc };
