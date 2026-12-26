'use strict';

const { isFromWin, readClipboardTextSafe } = require('../utils');

/**
 * Registers AI Chat, Screen Snip / OCR Result Card, and Unified i18n IPC channels.
 * @param {import('./index').MainIpcContext} ctx
 */
function registerChatSnipI18nIpc(ctx) {
  const {
    ipcMain,
    clipboard,
    i18n,
    t,
    petState,
    windowManager,
    snipService,
    aiToolsHost,
    getAiService,
    setAppLanguage,
    buildControlCenterPayload,
  } = ctx;

  // --- AI Chat & Universal OpenAI-Compatible API IPC ---
  ipcMain.handle('chat:get-init', async (event) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return null;
    const aiService = getAiService();
    if (aiService && aiService.readyPromise) await aiService.readyPromise;
    return {
      uiTheme: petState.uiTheme,
      customTheme: petState.customTheme,
      config: aiService ? aiService.getPublicConfig() : null,
      context: aiToolsHost.getAiContextSnapshot(),
      history: aiToolsHost.getSanitizedChatHistory(),
    };
  });

  ipcMain.handle('chat:save-config', async (event, nextCfg) => {
    const chatWindow = windowManager.getChatWindow();
    const controlCenterWindow = windowManager.getControlCenterWindow();
    if (!isFromWin(event, chatWindow, controlCenterWindow)) return null;
    const aiService = getAiService();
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
    const chatWindow = windowManager.getChatWindow();
    const controlCenterWindow = windowManager.getControlCenterWindow();
    if (!isFromWin(event, chatWindow, controlCenterWindow)) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const aiService = getAiService();
    if (!aiService) return { ok: false, error: t('control.errors.aiNotReady') };
    const res = await aiService.reencryptKey();
    if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
      controlCenterWindow.webContents.send('control:state-sync', buildControlCenterPayload());
    }
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.webContents.send('chat:config-sync', aiService.getPublicConfig());
    }
    return res;
  });

  ipcMain.handle('chat:test-connection', async (event, draftCfg) => {
    if (!isFromWin(event, windowManager.getChatWindow(), windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const aiService = getAiService();
    if (!aiService) return { ok: false, error: t('control.errors.aiNotReady') };
    return aiService.testConnection(draftCfg);
  });

  ipcMain.handle('chat:list-models', async (event, draftCfg) => {
    if (!isFromWin(event, windowManager.getChatWindow(), windowManager.getControlCenterWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    const aiService = getAiService();
    if (!aiService) return { ok: false, error: t('control.errors.aiNotReady') };
    return aiService.fetchModels(draftCfg);
  });

  ipcMain.handle('chat:read-clipboard', async (event) => {
    if (!isFromWin(event, windowManager.getChatWindow(), windowManager.getControlCenterWindow())) return '';
    return (await readClipboardTextSafe(clipboard)).trim();
  });

  ipcMain.handle('chat:capture-screen', async (event) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return null;
    const aiService = getAiService();
    if (!aiService) return null;
    const target = windowManager.getTargetDisplay();
    return aiService.captureScreenDataUrl(target ? target.id : null);
  });

  ipcMain.handle('chat:confirm-action', async (event, id) => {
    if (!isFromWin(event, windowManager.getChatWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    return aiToolsHost.executeConfirmedAction(String(id || ''));
  });

  ipcMain.on('chat:cancel-action', (event, id) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return;
    aiToolsHost.cancelConfirmation(id);
  });

  ipcMain.on('chat:send', async (event, payload) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return;
    await aiToolsHost.handleChatSend(payload);
  });

  ipcMain.on('chat:open-control', (event, tab) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return;
    windowManager.openControlCenter(typeof tab === 'string' && tab ? tab : 'ai');
  });

  ipcMain.on('chat:abort', (event) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return;
    const aiService = getAiService();
    if (aiService) aiService.abortActive();
  });

  ipcMain.on('chat:clear', (event) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return;
    const aiService = getAiService();
    if (aiService) aiService.clearHistory();
  });

  ipcMain.on('chat:close', (event) => {
    if (!isFromWin(event, windowManager.getChatWindow())) return;
    windowManager.hideChatWindow();
  });

  // --- Screen Snip & OCR Result Card IPC ---
  ipcMain.on('snip:start', (event) => {
    if (
      !isFromWin(
        event,
        windowManager.getChatWindow(),
        windowManager.getControlCenterWindow(),
        windowManager.getMainWindow(),
        snipService.getSnipResultWindow()
      )
    ) {
      return;
    }
    snipService.startScreenSnip();
  });

  ipcMain.on('snip:cancel', (event) => {
    if (!isFromWin(event, snipService.getSnipWindow())) return;
    snipService.destroySnipWindow(true);
  });

  ipcMain.on('snip:complete', (event, payload) => {
    if (!isFromWin(event, snipService.getSnipWindow())) return;
    snipService.destroySnipWindow(true);
    if (!payload || !payload.imageDataUrl) return;
    snipService.showSnipResultWindow(payload.imageDataUrl, payload.rect || null);
  });

  ipcMain.on('snip-res:copy', (event, text) => {
    if (!isFromWin(event, snipService.getSnipResultWindow())) return;
    windowManager.copyClipboardText(text);
  });

  ipcMain.on('snip-res:ask-ai', (event, payload) => {
    if (!isFromWin(event, snipService.getSnipResultWindow())) return;
    snipService.destroySnipResultWindow();
    if (!payload || !payload.imageDataUrl) return;
    const prompt = payload.ocrText
      ? t('snip.main.askAiWithOcr', { text: String(payload.ocrText).slice(0, 260) })
      : t('snip.main.askAiImageOnly');
    windowManager.setPendingChatSnip({
      imageDataUrl: payload.imageDataUrl,
      prompt,
    });
    windowManager.showChatWindow('chat');
  });

  ipcMain.on('snip-res:close', (event) => {
    if (!isFromWin(event, snipService.getSnipResultWindow())) return;
    snipService.destroySnipResultWindow();
  });

  ipcMain.handle('snip-res:retranslate', async (event, payload) => {
    if (!isFromWin(event, snipService.getSnipResultWindow())) {
      return { ok: false, error: t('control.errors.unauthorized') };
    }
    return snipService.retranslateSnipResult(payload);
  });

  // --- Unified i18n IPC ---
  ipcMain.handle('i18n:get-state', (event) => {
    if (!windowManager.isFromAnyAppWindow(event)) return null;
    return i18n.getState();
  });

  ipcMain.handle('i18n:set-language', (event, lang) => {
    if (!isFromWin(event, windowManager.getControlCenterWindow())) return null;
    return setAppLanguage(lang);
  });
}

module.exports = { registerChatSnipI18nIpc };
