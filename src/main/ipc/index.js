'use strict';

const { registerPetAndTodoIpc } = require('./pet_ipc');
const { registerStudioIpc } = require('./studio_ipc');
const { registerChatSnipI18nIpc } = require('./chat_snip_ipc');
const { registerControlIpc } = require('./control_ipc');
const { registerPaletteIpc } = require('./palette_ipc');

/**
 * Explicit dependency contract passed from `main.js` into all modular IPC registrars.
 * Mutable state living in `main.js` is accessed strictly through getter/setter functions
 * so handlers never observe stale snapshots.
 *
 * @typedef {Object} MainIpcContext
 * @property {import('electron').IpcMain} ipcMain
 * @property {import('electron').Screen} screen
 * @property {import('electron').Shell} shell
 * @property {import('electron').Dialog} dialog
 * @property {import('electron').Clipboard} clipboard
 * @property {import('electron').NativeImage} nativeImage
 * @property {{ getState: () => any, getLocale: () => string, t: (k: string, v?: any) => string }} i18n
 * @property {(key: string, vars?: Record<string, any>) => string} t
 * @property {Record<string, any>} petState
 * @property {Record<string, any>} settingsStore
 * @property {Record<string, any>} windowManager
 * @property {Record<string, any>} snipService
 * @property {Record<string, any>} mediaBridgeService
 * @property {Record<string, any>} aiToolsHost
 * @property {Record<string, any>} pluginManager
 * @property {Record<string, any>} commandPaletteService
 * @property {string} portableRoot
 * @property {string} charactersDir
 * @property {number} maxStudioPngBytes
 * @property {number} maxStudioTotalBytes
 * @property {boolean} qcEnabled
 * @property {boolean} debugLogEnabled
 * @property {Map<string, number>} externalTodoAddedAt
 * @property {Map<string, number>} lastPluginActionAt
 * @property {Array<Record<string, any>>} globalShortcutSpecs
 * @property {() => any} getAiService
 * @property {() => any} getAppUpdater
 * @property {() => Array<Record<string, any>>} scanPacks
 * @property {() => Array<Record<string, any>>} getCharacterPacks
 * @property {(packs: Array<Record<string, any>>) => void} setCharacterPacks
 * @property {() => Record<string, any> | null} getActiveCharacterPack
 * @property {() => void} reloadCharacterPacks
 * @property {(id: string) => void} switchCharacter
 * @property {(pack: any) => void} updateTrayIconForCharacter
 * @property {() => Promise<Array<any>>} getActivePluginWidgetsAsync
 * @property {() => number} incrementPluginBroadcastSeq
 * @property {() => number} getPluginBroadcastSeq
 * @property {() => Array<any>} getLastActivePluginWidgets
 * @property {(widgets: Array<any>) => void} setLastActivePluginWidgets
 * @property {() => { active: boolean, paused: boolean }} getPomodoroState
 * @property {(st: { active: boolean, paused: boolean }) => void} setPomodoroState
 * @property {() => boolean} getInstallingPack
 * @property {(v: boolean) => void} setInstallingPack
 * @property {() => boolean} isQuitting
 * @property {() => Promise<void>} broadcastPlugins
 * @property {(lang: string) => any} setAppLanguage
 * @property {() => void} refreshTrayMenu
 * @property {() => import('electron').Menu} buildContextMenu
 * @property {(showNotify?: boolean) => Promise<boolean>} createDesktopShortcut
 * @property {() => Record<string, any>} buildControlCenterPayload
 * @property {(spec: Record<string, any>) => string} getConfiguredShortcutAccelerator
 * @property {() => void} pauseGlobalShortcutsForRecording
 * @property {() => void} resumeGlobalShortcutsIfPaused
 * @property {() => void} registerGlobalShortcuts
 * @property {() => Array<Record<string, any>>} getFailedShortcuts
 * @property {() => void} relaunchUpdatedApp
 */

/**
 * Registers all main-process IPC handlers across Pet, Todo, Studio, Chat, Snip, i18n, and Control Center.
 * @param {MainIpcContext} ctx
 */
function registerAllIpc(ctx) {
  registerPetAndTodoIpc(ctx);
  registerStudioIpc(ctx);
  registerChatSnipI18nIpc(ctx);
  registerControlIpc(ctx);
  if (ctx && ctx.commandPaletteService) {
    registerPaletteIpc(ctx);
  }
}

module.exports = {
  registerAllIpc,
  registerPetAndTodoIpc,
  registerStudioIpc,
  registerChatSnipI18nIpc,
  registerControlIpc,
  registerPaletteIpc,
};
