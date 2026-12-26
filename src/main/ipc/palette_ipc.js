'use strict';

const { isFromWin } = require('../utils');

/**
 * Registers Command Palette IPC channels (all strictly sender-guarded to paletteWindow).
 * @param {import('./index').MainIpcContext} ctx
 */
function registerPaletteIpc(ctx) {
  const { ipcMain, t, windowManager, commandPaletteService } = ctx;

  ipcMain.handle('palette:get-init', (event) => {
    if (!isFromWin(event, windowManager.getPaletteWindow())) return null;
    return commandPaletteService.buildPayload();
  });

  ipcMain.handle('palette:execute', async (event, payload) => {
    if (!isFromWin(event, windowManager.getPaletteWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const id = payload && typeof payload === 'object' ? String(payload.id || '') : String(payload || '');
    try {
      return await commandPaletteService.executeCommand(id);
    } catch (err) {
      return { ok: false, error: (err && err.message) || t('palette.toast.execFailed') };
    }
  });

  ipcMain.on('palette:close', (event) => {
    if (!isFromWin(event, windowManager.getPaletteWindow())) return;
    windowManager.hidePaletteWindow();
  });
}

module.exports = { registerPaletteIpc };
