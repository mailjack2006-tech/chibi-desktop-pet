'use strict';

const {
  readClipboardTextSafe,
  writeClipboardTextSafe,
  getClipboardFingerprint,
  isSensitiveClipboardText,
} = require('./utils');

const DEFAULT_POLL_INTERVAL_MS = 1000;
const DEFAULT_MAX_ITEMS = 8;

/**
 * @typedef {Object} ClipboardHistoryDeps
 * @property {import('electron').Clipboard} clipboard
 * @property {() => boolean} [isSystemInactive]
 * @property {() => boolean} [isTodoVisible]
 * @property {() => import('electron').BrowserWindow | null} [getTodoWindow]
 * @property {number} [pollIntervalMs]
 * @property {number} [maxItems]
 */

/**
 * Memory-only clipboard quick-history watcher (never persisted to disk for privacy).
 * @param {ClipboardHistoryDeps} deps
 */
function createClipboardHistory(deps) {
  const {
    clipboard,
    isSystemInactive = () => false,
    isTodoVisible = () => false,
    getTodoWindow = () => null,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    maxItems = DEFAULT_MAX_ITEMS,
  } = deps;

  /** @type {Array<{ id: string, text: string, ts: number }>} */
  const history = [];
  let lastClipboardText = '';
  let lastClipboardFingerprint = '';
  let timer = null;
  let paused = false;
  let pollInFlight = false;
  let watcherGen = 0;

  async function pollOnce(expectedGen = watcherGen) {
    if (expectedGen !== watcherGen || paused || isSystemInactive() || pollInFlight) return false;
    pollInFlight = true;
    try {
      const raw = await readClipboardTextSafe(clipboard);
      if (expectedGen !== watcherGen || paused || isSystemInactive()) return false;
      if (!raw) {
        lastClipboardFingerprint = '';
        lastClipboardText = '';
        return false;
      }
      const fp = getClipboardFingerprint(raw);
      if (fp === lastClipboardFingerprint) return false;
      lastClipboardFingerprint = fp;
      if (raw.length > 4000) return false;
      const text = raw.trim();
      if (!text || text.length > 2000 || text === lastClipboardText) return false;
      if (isSensitiveClipboardText(text)) {
        // Never keep sensitive secrets in RAM plaintext; SHA-256 fingerprint prevents re-processing
        lastClipboardText = '';
        return false;
      }
      lastClipboardText = text;

      const existingIdx = history.findIndex((item) => item.text === text);
      if (existingIdx !== -1) history.splice(existingIdx, 1);
      history.unshift({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        ts: Date.now(),
      });
      if (history.length > maxItems) history.length = maxItems;

      const todoWin = getTodoWindow();
      if (isTodoVisible() && todoWin && !todoWin.isDestroyed()) {
        todoWin.webContents.send('todo:clipboard-sync', history);
      }
      return true;
    } catch (_) {
      return false;
    } finally {
      if (expectedGen === watcherGen) {
        pollInFlight = false;
      }
    }
  }

  function start() {
    if (timer) return;
    const myGen = ++watcherGen;
    pollInFlight = true;
    readClipboardTextSafe(clipboard)
      .then((initRaw) => {
        if (myGen !== watcherGen) return;
        lastClipboardFingerprint = getClipboardFingerprint(initRaw);
        const trimmed = initRaw.length <= 4000 ? initRaw.trim() : '';
        lastClipboardText = trimmed && !isSensitiveClipboardText(trimmed) ? trimmed : '';
      })
      .catch(() => {})
      .finally(() => {
        if (myGen === watcherGen) {
          pollInFlight = false;
        }
      });

    timer = setInterval(() => {
      pollOnce(myGen);
    }, pollIntervalMs);
  }

  function stop() {
    watcherGen += 1;
    pollInFlight = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function setPaused(nextPaused) {
    paused = Boolean(nextPaused);
    if (!paused) {
      const myGen = watcherGen;
      pollInFlight = true;
      readClipboardTextSafe(clipboard)
        .then((raw) => {
          if (myGen !== watcherGen || paused) return;
          lastClipboardFingerprint = getClipboardFingerprint(raw);
          const trimmed = raw.length <= 4000 ? raw.trim() : '';
          lastClipboardText = trimmed && !isSensitiveClipboardText(trimmed) ? trimmed : '';
        })
        .catch(() => {})
        .finally(() => {
          if (myGen === watcherGen) {
            pollInFlight = false;
          }
        });
    }
  }

  async function copyText(text) {
    const val = String(text || '');
    if (!val) return false;
    const ok = await writeClipboardTextSafe(clipboard, val);
    if (ok) {
      lastClipboardFingerprint = getClipboardFingerprint(val);
      const trimmed = val.trim();
      lastClipboardText = trimmed && !isSensitiveClipboardText(trimmed) ? trimmed : '';
    }
    return ok;
  }

  function clear() {
    history.length = 0;
    const todoWin = getTodoWindow();
    if (todoWin && !todoWin.isDestroyed()) {
      todoWin.webContents.send('todo:clipboard-sync', history);
    }
  }

  return {
    getHistory: () => history,
    isPaused: () => paused,
    start,
    stop,
    pollOnce,
    setPaused,
    copyText,
    clear,
  };
}

module.exports = {
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_MAX_ITEMS,
  createClipboardHistory,
};
