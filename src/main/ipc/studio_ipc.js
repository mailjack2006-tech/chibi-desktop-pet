'use strict';

const fs = require('fs');
const path = require('path');
const {
  LAYERED_DANGLING_FILES,
  LAYERED_DANGLING_HIGH_FILES,
} = require('../../../characters_loader');
const {
  WIN_RESERVED_DEVICE_RE,
  isStrictSubpath,
  isFromWin,
} = require('../utils');
const { isValidPngBuffer, sanitizeCharacterConfig } = require('../chibipack');
const { sanitizeParametricRig } = require('../../shared/rig_schema');

/**
 * Registers Rig Studio IPC channels (character pack inspection, export, deletion, theme).
 * @param {import('./index').MainIpcContext} ctx
 */
function registerStudioIpc(ctx) {
  const {
    ipcMain,
    shell,
    t,
    petState,
    settingsStore,
    windowManager,
    aiToolsHost,
    charactersDir,
    maxStudioPngBytes,
    maxStudioTotalBytes,
    scanPacks,
    getCharacterPacks,
    setCharacterPacks,
    reloadCharacterPacks,
    switchCharacter,
    updateTrayIconForCharacter,
    refreshTrayMenu,
    buildControlCenterPayload,
    getInstallingPack,
  } = ctx;

  let deletingStudioPack = false;

  const readRegularJsonInDir = (dirReal, fname) => {
    const fp = path.join(dirReal, fname);
    try {
      const st = fs.lstatSync(fp);
      if (st.isSymbolicLink() || !st.isFile()) return null;
      const fpReal = fs.realpathSync(fp);
      if (!isStrictSubpath(fpReal, dirReal)) return null;
      const parsed = JSON.parse(fs.readFileSync(fpReal, 'utf8'));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (_) {
      return null;
    }
  };

  const readRegularFileInDir = (dirReal, fname, maxBytes = maxStudioPngBytes) => {
    const fp = path.join(dirReal, fname);
    try {
      const st = fs.lstatSync(fp);
      if (st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) return null;
      const fpReal = fs.realpathSync(fp);
      if (!isStrictSubpath(fpReal, dirReal)) return null;
      return fs.readFileSync(fpReal);
    } catch (_) {
      return null;
    }
  };

  ipcMain.handle('studio:export-pack', (event, payload) => {
    if (!isFromWin(event, windowManager.getRigStudioWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    if (deletingStudioPack || (typeof getInstallingPack === 'function' && getInstallingPack())) {
      return { ok: false, error: t('control.errors.installFailed') };
    }
    let stageDir = '';
    let backupDir = '';
    let targetDir = '';
    try {
      if (!payload || typeof payload !== 'object') {
        return { ok: false, error: t('studio.errors.invalidExportData') };
      }
      const rawId = String(payload.id || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
      const id = rawId || `char_${Date.now().toString(36)}`;
      if (id === 'mask_girl') return { ok: false, error: t('studio.errors.cannotOverwriteDefault') };
      if (WIN_RESERVED_DEVICE_RE.test(id)) {
        return { ok: false, error: t('studio.errors.reservedWinName', { id }) };
      }
      const name = String(payload.name || id).trim().slice(0, 48) || id;
      const pngs = payload.pngs || {};
      if (!pngs.idle || typeof pngs.idle !== 'string' || !pngs.idle.startsWith('data:image/png;base64,')) {
        return { ok: false, error: t('studio.errors.missingIdlePng') };
      }

      const rootDir = path.resolve(charactersDir);
      const logicalTarget = path.resolve(charactersDir, id);
      if (!isStrictSubpath(logicalTarget, rootDir)) {
        return { ok: false, error: t('studio.errors.invalidTargetPath') };
      }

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

      // Validate all PNG buffers (magic + IHDR dimensions) & total payload cap BEFORE touching disk
      const decodedPngs = new Map();
      let totalPngBytes = 0;
      for (const [key, fname] of Object.entries(fileMap)) {
        const dataUrl = pngs[key];
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/png;base64,')) {
          const b64 = dataUrl.slice('data:image/png;base64,'.length);
          if (b64.length > Math.ceil((maxStudioPngBytes * 4) / 3) + 16) {
            return { ok: false, error: t('studio.errors.pngTooLarge', { file: fname }) };
          }
          const buf = Buffer.from(b64, 'base64');
          if (buf.length > maxStudioPngBytes) {
            return { ok: false, error: t('studio.errors.pngTooLarge', { file: fname }) };
          }
          if (!isValidPngBuffer(buf)) {
            return { ok: false, error: t('studio.errors.invalidPng', { file: fname }) };
          }
          totalPngBytes += buf.length;
          if (totalPngBytes > maxStudioTotalBytes) {
            return { ok: false, error: t('studio.errors.totalTooLarge') };
          }
          decodedPngs.set(key, buf);
        }
      }
      if (!decodedPngs.has('idle')) {
        return { ok: false, error: t('studio.errors.idleValidationFailed') };
      }

      fs.mkdirSync(rootDir, { recursive: true });
      const rootStat = fs.lstatSync(rootDir);
      if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
        return { ok: false, error: t('studio.errors.invalidTargetPath') };
      }
      const rootDirReal = fs.realpathSync(rootDir);
      targetDir = path.resolve(rootDirReal, id);
      if (!isStrictSubpath(targetDir, rootDirReal)) {
        return { ok: false, error: t('studio.errors.invalidTargetPath') };
      }

      let targetExists = false;
      let targetDirReal = '';
      try {
        const existingTargetStat = fs.lstatSync(targetDir);
        if (existingTargetStat.isSymbolicLink() || !existingTargetStat.isDirectory()) {
          return { ok: false, error: t('studio.errors.invalidTargetPath') };
        }
        targetDirReal = fs.realpathSync(targetDir);
        if (!isStrictSubpath(targetDirReal, rootDirReal)) {
          return { ok: false, error: t('studio.errors.invalidTargetPath') };
        }
        targetExists = true;
      } catch (err) {
        if (!err || err.code !== 'ENOENT') {
          return { ok: false, error: t('studio.errors.invalidTargetPath') };
        }
      }

      const prevCfg = targetExists ? readRegularJsonInDir(targetDirReal, 'character.json') || {} : {};

      const sourcePackId = typeof payload.sourcePackId === 'string' ? payload.sourcePackId.trim() : '';
      const scannedPacks = sourcePackId ? scanPacks() : [];
      const sourcePack = sourcePackId ? scannedPacks.find((p) => p.id === sourcePackId) : null;
      let srcDirReal = '';
      if (sourcePack && sourcePack.dir) {
        try {
          const srcStat = fs.lstatSync(sourcePack.dir);
          if (!srcStat.isSymbolicLink() && srcStat.isDirectory()) {
            srcDirReal = fs.realpathSync(sourcePack.dir);
          }
        } catch (_) {}
      }
      const isSameDir =
        Boolean(srcDirReal && targetDirReal) &&
        (process.platform === 'win32'
          ? srcDirReal.toLowerCase() === targetDirReal.toLowerCase()
          : srcDirReal === targetDirReal);
      const sourceCfg =
        srcDirReal && !isSameDir ? readRegularJsonInDir(srcDirReal, 'character.json') || {} : {};

      // Layered dangling assets policy: preserve original layered PNGs or overwrite cleanly with single-layer sprites
      const preserveLayered = payload.preserveLayeredAssets === true;
      const overwriteSingleLayer = payload.preserveLayeredAssets === false;
      const clearLowLayered =
        overwriteSingleLayer ||
        Boolean(payload.clearLayeredDangling) ||
        (Boolean(payload.clearMissingOptional) && !preserveLayered);
      const clearHighLayered =
        overwriteSingleLayer ||
        Boolean(payload.clearLayeredDanglingHigh) ||
        (Boolean(payload.clearMissingOptional) && !preserveLayered);
      let layeredAction = 'none';
      let layeredClearedCount = 0;
      let layeredPreservedCount = 0;

      // Stage all output files in a unique sibling folder on the same volume before atomic swap
      stageDir = fs.mkdtempSync(path.join(rootDirReal, `.${id}.studio-`));

      // Preserve existing dialogues.json & unreplaced optional PNGs (if clearMissingOptional is false)
      if (targetExists) {
        const dlgBuf = readRegularFileInDir(targetDirReal, 'dialogues.json', 512 * 1024);
        if (dlgBuf) fs.writeFileSync(path.join(stageDir, 'dialogues.json'), dlgBuf);

        for (const [key, fname] of Object.entries(fileMap)) {
          if (decodedPngs.has(key)) continue;
          if (key === 'trayIcon' || !payload.clearMissingOptional) {
            const existingBuf = readRegularFileInDir(targetDirReal, fname, maxStudioPngBytes);
            if (existingBuf && isValidPngBuffer(existingBuf)) {
              fs.writeFileSync(path.join(stageDir, fname), existingBuf);
            }
          }
        }
      }

      for (const [key, fname] of Object.entries(fileMap)) {
        if (decodedPngs.has(key)) {
          fs.writeFileSync(path.join(stageDir, fname), decodedPngs.get(key));
        }
      }

      if (targetExists) {
        if (clearLowLayered) {
          for (const fname of LAYERED_DANGLING_FILES) {
            if (readRegularFileInDir(targetDirReal, fname, maxStudioPngBytes)) layeredClearedCount++;
          }
        }
        if (clearHighLayered) {
          for (const fname of LAYERED_DANGLING_HIGH_FILES) {
            if (readRegularFileInDir(targetDirReal, fname, maxStudioPngBytes)) layeredClearedCount++;
          }
        }
      }

      if (preserveLayered) {
        const filesToKeep = [
          ...(clearLowLayered ? [] : LAYERED_DANGLING_FILES),
          ...(clearHighLayered ? [] : LAYERED_DANGLING_HIGH_FILES),
        ];
        const copyOriginDir = srcDirReal && !isSameDir ? srcDirReal : targetExists ? targetDirReal : '';
        if (copyOriginDir) {
          for (const fname of filesToKeep) {
            const buf = readRegularFileInDir(copyOriginDir, fname, maxStudioPngBytes);
            if (buf && isValidPngBuffer(buf)) {
              fs.writeFileSync(path.join(stageDir, fname), buf);
              layeredPreservedCount++;
            }
          }
        }
        if (layeredPreservedCount > 0) layeredAction = 'preserved';
      } else if (
        overwriteSingleLayer ||
        Boolean(payload.clearLayeredDangling) ||
        Boolean(payload.clearLayeredDanglingHigh) ||
        layeredClearedCount > 0
      ) {
        layeredAction = 'overwritten';
      }

      const clampStudioNum = (v, lo, hi) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null;
      const sanitizeHeadRegionPayload = (raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        let minX = clampStudioNum(raw.minX, 0, 512);
        let maxX = clampStudioNum(raw.maxX, 0, 512);
        let minY = clampStudioNum(raw.minY, 0, 512);
        let maxY = clampStudioNum(raw.maxY, 0, 512);
        if (minX === null || maxX === null || minY === null || maxY === null) return null;
        if (minX > maxX) [minX, maxX] = [maxX, minX];
        if (minY > maxY) [minY, maxY] = [maxY, minY];
        if (maxX - minX < 20 || maxY - minY < 20) return null;
        return { minX, maxX, minY, maxY };
      };

      const explicitDropLayered =
        overwriteSingleLayer ||
        Boolean(payload.clearLayeredDangling) ||
        Boolean(payload.clearLayeredDanglingHigh);
      const rigSourceCfg =
        prevCfg.rigProfile === 'parametric_9pose'
          ? prevCfg
          : sourceCfg.rigProfile === 'parametric_9pose'
            ? sourceCfg
            : null;
      const prevCleanRig = rigSourceCfg ? sanitizeParametricRig(rigSourceCfg.rig) : null;
      const keepParametricRig = Boolean(rigSourceCfg) && !explicitDropLayered;

      const fallbackMetaCfg = Object.keys(prevCfg).length > 0 ? prevCfg : sourceCfg;
      const rawEyes =
        payload.eyes && typeof payload.eyes === 'object' && !Array.isArray(payload.eyes)
          ? payload.eyes
          : null;
      let rawCheeks = null;
      if (payload.cheeks && typeof payload.cheeks === 'object' && !Array.isArray(payload.cheeks)) {
        rawCheeks = {
          standing: payload.cheeks.standing,
          sitting:
            payload.cheeks.sitting ||
            (fallbackMetaCfg.cheeks && typeof fallbackMetaCfg.cheeks === 'object'
              ? fallbackMetaCfg.cheeks.sitting
              : undefined),
        };
      }

      const rawCharJson = {
        id,
        name,
        rigProfile: keepParametricRig
          ? 'parametric_9pose'
          : rawEyes || rawCheeks
            ? 'custom_calibrated'
            : 'generic',
        spriteSize: 512,
        autoAlign: false,
        anchors:
          payload.anchors && typeof payload.anchors === 'object' && !Array.isArray(payload.anchors)
            ? payload.anchors
            : { feetX: 256, feetY: 490, sitSeatY: 364, pinchX: 256, pinchY: 76 },
      };

      // Preserve localization metadata only when re-saving the same pack without renaming away from its display name
      if (targetExists && prevCfg) {
        const prevNameMatches =
          name === String(prevCfg.name || '').trim() ||
          (sourcePack && isSameDir && name === String(sourcePack.name || '').trim());
        if (prevNameMatches) {
          if (typeof prevCfg.nameKey === 'string') rawCharJson.nameKey = prevCfg.nameKey;
          if (prevCfg.i18n && typeof prevCfg.i18n === 'object') rawCharJson.i18n = prevCfg.i18n;
        }
      }

      if (keepParametricRig && prevCleanRig) {
        rawCharJson.rig = prevCleanRig;
      }
      if (rawEyes) rawCharJson.eyes = rawEyes;
      if (rawCheeks) rawCharJson.cheeks = rawCheeks;

      const cleanHeadRegion = sanitizeHeadRegionPayload(payload.headRegion);
      if (cleanHeadRegion) {
        rawCharJson.headRegion = cleanHeadRegion;
      } else if (
        payload.headRegion === undefined &&
        fallbackMetaCfg.headRegion &&
        typeof fallbackMetaCfg.headRegion === 'object'
      ) {
        const prevCleanHr = sanitizeHeadRegionPayload(fallbackMetaCfg.headRegion);
        if (prevCleanHr) rawCharJson.headRegion = prevCleanHr;
      }

      if (typeof payload.persona === 'string' && payload.persona.trim()) {
        rawCharJson.persona = payload.persona.trim().slice(0, 4000);
      } else if (
        payload.persona === undefined &&
        typeof fallbackMetaCfg.persona === 'string' &&
        fallbackMetaCfg.persona.trim()
      ) {
        rawCharJson.persona = fallbackMetaCfg.persona.trim().slice(0, 4000);
      }

      const charJson = sanitizeCharacterConfig(rawCharJson, id, name, { allowPersona: true });
      if (!charJson.rigProfile) {
        charJson.rigProfile = keepParametricRig
          ? 'parametric_9pose'
          : charJson.eyes || charJson.cheeks
            ? 'custom_calibrated'
            : 'generic';
      } else if (!keepParametricRig && charJson.rigProfile === 'custom_calibrated' && !charJson.eyes && !charJson.cheeks) {
        charJson.rigProfile = 'generic';
      }
      if (!charJson.anchors) {
        charJson.anchors = { feetX: 256, feetY: 490, sitSeatY: 364, pinchX: 256, pinchY: 76 };
      }

      fs.writeFileSync(path.join(stageDir, 'character.json'), JSON.stringify(charJson, null, 2), 'utf8');

      // Atomic install / swap with rollback protection (mirrors chibipack.installChibiPack)
      if (!targetExists) {
        fs.renameSync(stageDir, targetDir);
        stageDir = '';
      } else {
        const preSwapStat = fs.lstatSync(targetDir);
        if (preSwapStat.isSymbolicLink() || !preSwapStat.isDirectory()) {
          throw new Error(t('studio.errors.invalidTargetPath'));
        }
        if (!isStrictSubpath(fs.realpathSync(targetDir), rootDirReal)) {
          throw new Error(t('studio.errors.invalidTargetPath'));
        }
        backupDir = path.join(
          rootDirReal,
          `.${id}.backup_${Date.now()}_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
        );
        fs.renameSync(targetDir, backupDir);
        try {
          fs.renameSync(stageDir, targetDir);
          stageDir = '';
        } catch (swapErr) {
          try {
            if (backupDir && fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
              fs.renameSync(backupDir, targetDir);
              backupDir = '';
            }
          } catch (_) {}
          throw swapErr;
        }
        try {
          fs.rmSync(backupDir, { recursive: true, force: true });
        } catch (_) {}
        backupDir = '';
      }

      reloadCharacterPacks();
      if (payload.activateNow) {
        switchCharacter(id);
      } else {
        const controlCenterWindow = windowManager.getControlCenterWindow();
        if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
          controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
        }
      }
      return {
        ok: true,
        id,
        dir: targetDir,
        layeredAction,
        layeredPreservedCount,
        layeredClearedCount,
      };
    } catch (err) {
      if (backupDir && targetDir) {
        try {
          if (fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
            fs.renameSync(backupDir, targetDir);
            backupDir = '';
          }
        } catch (_) {}
      }
      if (stageDir) {
        try {
          fs.rmSync(stageDir, { recursive: true, force: true });
        } catch (_) {}
      }
      return { ok: false, error: err.message || t('studio.errors.exportFailed') };
    }
  });

  ipcMain.handle('studio:get-theme', (event) => {
    if (!isFromWin(event, windowManager.getRigStudioWindow())) return null;
    return settingsStore.getThemePayload();
  });

  ipcMain.on('studio:win-action', (event, act) => {
    const rigStudioWindow = windowManager.getRigStudioWindow();
    if (!isFromWin(event, rigStudioWindow)) return;
    if (act === 'minimize') rigStudioWindow.minimize();
    else if (act === 'close') rigStudioWindow.close();
  });

  ipcMain.handle('studio:list-packs', (event) => {
    if (!isFromWin(event, windowManager.getRigStudioWindow())) return [];
    const scanned = scanPacks();
    setCharacterPacks(scanned);
    return scanned.map((p) => ({
      id: p.id,
      name: p.name,
      rigProfile: p.rigProfile,
      hasLayeredAssets: Boolean(p.layeredAssets && p.layeredAssets.hasAny),
    }));
  });

  ipcMain.handle('studio:get-pack', (event, charId) => {
    if (!isFromWin(event, windowManager.getRigStudioWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    try {
      const id = String(charId || '').trim();
      const scanned = scanPacks();
      setCharacterPacks(scanned);
      const pack = scanned.find((p) => p.id === id);
      if (!pack || !pack.dir) return { ok: false, error: t('studio.errors.packNotFound') };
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
      const packDirStat = fs.lstatSync(pack.dir);
      if (packDirStat.isSymbolicLink() || !packDirStat.isDirectory()) {
        return { ok: false, error: t('studio.errors.invalidTargetPath') };
      }
      const packDirReal = fs.realpathSync(pack.dir);
      for (const [k, fname] of Object.entries(fileMap)) {
        const fp = path.join(packDirReal, fname);
        try {
          const fst = fs.lstatSync(fp);
          if (!fst.isSymbolicLink() && fst.isFile() && fst.size <= maxStudioPngBytes) {
            const realFp = fs.realpathSync(fp);
            if (isStrictSubpath(realFp, packDirReal)) {
              pngs[k] = 'data:image/png;base64,' + fs.readFileSync(realFp).toString('base64');
            }
          }
        } catch (_) {}
      }
      const rawCfg = readRegularJsonInDir(packDirReal, 'character.json');
      let rawAnchors = null;
      if (rawCfg && rawCfg.anchors && typeof rawCfg.anchors === 'object' && !Array.isArray(rawCfg.anchors)) {
        const cleanRaw = {};
        for (const [ak, av] of Object.entries(rawCfg.anchors)) {
          if (typeof av === 'number' && Number.isFinite(av)) {
            cleanRaw[ak] = av;
          }
        }
        if (Object.keys(cleanRaw).length > 0) rawAnchors = cleanRaw;
      }
      return {
        ok: true,
        pack: {
          id: pack.id,
          name: pack.name,
          rigProfile: pack.rigProfile,
          anchors: pack.anchors,
          rawAnchors,
          hasCustomPinch: Boolean(pack.hasCustomPinch),
          hasCustomHighPinch: Boolean(pack.hasCustomHighPinch),
          hasCustomHighFeet: Boolean(pack.hasCustomHighFeet),
          hasCustomSitSeatY: Boolean(pack.hasCustomSitSeatY),
          hasCustomFallAnchor: Boolean(pack.hasCustomFallAnchor),
          hasCustomFallHead: Boolean(pack.hasCustomFallHead),
          hasCustomHeadRegion: Boolean(pack.hasCustomHeadRegion),
          capabilities: pack.capabilities,
          layeredAssets: pack.layeredAssets || {
            hasAny: false,
            dangling: false,
            danglingHigh: false,
            danglingFiles: [],
            danglingHighFiles: [],
          },
          eyes: pack.eyes,
          cheeks: pack.cheeks,
          headRegion: pack.headRegion,
          persona: pack.persona || '',
          pngs,
        },
      };
    } catch (err) {
      return { ok: false, error: err.message || t('studio.errors.readFailed') };
    }
  });

  ipcMain.handle('studio:delete-pack', async (event, charId) => {
    if (!isFromWin(event, windowManager.getRigStudioWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    if (deletingStudioPack || (typeof getInstallingPack === 'function' && getInstallingPack())) {
      return { ok: false, error: t('control.errors.deleteInProgress') };
    }
    deletingStudioPack = true;
    try {
      const id = String(charId || '').trim();
      const idLower = id.toLowerCase();
      if (!id || idLower === 'mask_girl' || !/^[a-z0-9_-]{1,48}$/i.test(id)) {
        return { ok: false, error: t('studio.errors.cannotDeleteDefault') };
      }
      if (WIN_RESERVED_DEVICE_RE.test(id)) {
        return { ok: false, error: t('studio.errors.reservedWinName', { id }) };
      }
      const rootDir = path.resolve(charactersDir);
      const targetDir = path.resolve(charactersDir, id);
      if (
        !isStrictSubpath(targetDir, rootDir) ||
        path.basename(targetDir).toLowerCase() === 'mask_girl'
      ) {
        return { ok: false, error: t('studio.errors.customFolderNotFound') };
      }
      let rootReal = '';
      let targetReal = '';
      try {
        const rootStat = fs.lstatSync(rootDir);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
          return { ok: false, error: t('studio.errors.customFolderNotFound') };
        }
        rootReal = fs.realpathSync(rootDir);

        const targetStat = fs.lstatSync(targetDir);
        if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
          return { ok: false, error: t('studio.errors.customFolderNotFound') };
        }
        targetReal = fs.realpathSync(targetDir);
      } catch (_) {
        return { ok: false, error: t('studio.errors.customFolderNotFound') };
      }
      if (
        !isStrictSubpath(targetReal, rootReal) ||
        path.basename(targetReal).toLowerCase() === 'mask_girl'
      ) {
        return { ok: false, error: t('studio.errors.customFolderNotFound') };
      }
      if (shell && typeof shell.trashItem === 'function') {
        await shell.trashItem(targetReal);
      } else {
        fs.rmSync(targetReal, { recursive: true, force: true });
      }
      const wasActive = String(petState.characterId || '').toLowerCase() === idLower;
      reloadCharacterPacks();
      if (wasActive) {
        const packs = getCharacterPacks();
        const fallbackPack = packs.find((p) => p.id === 'mask_girl') || packs[0] || null;
        if (fallbackPack) {
          switchCharacter(fallbackPack.id);
        } else {
          petState.characterId = '';
          petState.posture = 'standing';
          settingsStore.saveSettings(true);
          updateTrayIconForCharacter(null);
          refreshTrayMenu();
          windowManager.broadcastState();
          const mainWindow = windowManager.getMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('pet:character-changed', null);
          }
          const chatWindow = windowManager.getChatWindow();
          if (chatWindow && !chatWindow.isDestroyed()) {
            chatWindow.webContents.send('chat:context-sync', aiToolsHost.getAiContextSnapshot());
          }
        }
      } else {
        const controlCenterWindow = windowManager.getControlCenterWindow();
        if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
          controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
        }
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || t('studio.errors.deleteFailed') };
    } finally {
      deletingStudioPack = false;
    }
  });
}

module.exports = { registerStudioIpc };
