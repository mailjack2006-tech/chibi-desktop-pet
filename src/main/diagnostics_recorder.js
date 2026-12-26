'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  DIAG_RING_CAPACITY,
  sanitizeDebugLine,
  buildRedactionContext,
  sanitizeDiagText,
  createDiagRingBuffer,
} = require('./utils');
const { CUSTOMIZABLE_SHORTCUT_IDS } = require('./settings_store');

const MAX_DEBUG_LINE_LEN = 2400;
const MAX_DEBUG_QUEUE = 200;
const DIAG_RECORD_DURATION_MS = 30000;

/**
 * @typedef {Object} DiagnosticsRecorderDeps
 * @property {import('electron').App} app
 * @property {import('electron').Screen} screen
 * @property {typeof os} [osModule]
 * @property {typeof fs} [fsModule]
 * @property {string} [platform]
 * @property {string} appDir
 * @property {string} [portableRoot]
 * @property {boolean} [debugLogEnabled]
 * @property {(key: string, vars?: Record<string, any>) => string} t
 * @property {Record<string, any>} petState
 * @property {() => import('electron').BrowserWindow | null} getMainWindow
 * @property {() => string} getMainDiagSummary
 * @property {() => string} [getAppVersion]
 * @property {() => string} [getLocale]
 * @property {() => Record<string, any> | null} [getActiveCharacterPack]
 * @property {() => Record<string, any> | null} [getAiService]
 * @property {() => Record<string, string>} [getActiveShortcuts]
 * @property {() => Array<Record<string, any>>} [getFailedShortcuts]
 * @property {() => boolean} [isAutoHiddenByFullscreen]
 * @property {() => boolean} [isOnBattery]
 * @property {() => { pollMs: number, pollMode: string }} [getCursorPollInfo]
 * @property {() => number} [getClipboardHistoryCount]
 * @property {(text: string) => Promise<boolean>} copyClipboardText
 * @property {() => void} [onStateChanged]
 * @property {number} [recordDurationMs]
 */

/**
 * In-memory diagnostic ring buffer, optional disk debug-log queue (`pet-debug.log`),
 * and 30-second interactive diagnostic recording & privacy-redacted report exporter.
 * @param {DiagnosticsRecorderDeps} deps
 */
function createDiagnosticsRecorder(deps) {
  const {
    app,
    screen,
    osModule = os,
    fsModule = fs,
    platform = process.platform,
    appDir,
    portableRoot = '',
    debugLogEnabled = false,
    t,
    petState,
    getMainWindow,
    getMainDiagSummary,
    getAppVersion = () => '2.0.0',
    getLocale = () => 'zh-HK',
    getActiveCharacterPack = () => null,
    getAiService = () => null,
    getActiveShortcuts = () => ({}),
    getFailedShortcuts = () => [],
    isAutoHiddenByFullscreen = () => false,
    isOnBattery = () => false,
    getCursorPollInfo = () => ({ pollMs: 16, pollMode: 'active' }),
    getClipboardHistoryCount = () => 0,
    copyClipboardText,
    onStateChanged = () => {},
    recordDurationMs = DIAG_RECORD_DURATION_MS,
  } = deps;

  const redactionCtx = buildRedactionContext({
    osModule,
    app,
    portableRoot: portableRoot || appDir,
    appDir,
    platform,
  });
  const diagRing = createDiagRingBuffer(DIAG_RING_CAPACITY, redactionCtx);
  let diagRecordActive = false;
  let diagRecordStartedAt = 0;
  let diagRecordEndsAt = 0;
  let diagRecordStartSeq = 0;
  let diagRecordLastSummary = null;
  let diagRecordTimer = null;
  let latestRendererSnapshot = null; // { ts, text }
  const pendingSnapshotResolvers = [];

  const debugLogQueue = [];
  let debugLogFlushing = false;

  function recordMainDiag(ev) {
    diagRing.push('main', ev);
  }

  async function flushDebugLogQueue() {
    if (!debugLogEnabled || debugLogFlushing || debugLogQueue.length === 0) return;
    debugLogFlushing = true;
    try {
      const p = path.join(app.getPath('userData'), 'pet-debug.log');
      while (debugLogQueue.length > 0) {
        const batch = debugLogQueue.splice(0, 50).join('');
        try {
          const st = await fsModule.promises.stat(p).catch(() => null);
          if (st && st.size > 512 * 1024) {
            await fsModule.promises.writeFile(p, '', 'utf8');
          }
          await fsModule.promises.appendFile(p, batch, 'utf8');
        } catch (_) {}
      }
    } catch (_) {
    } finally {
      debugLogFlushing = false;
      if (debugLogEnabled && debugLogQueue.length > 0) {
        flushDebugLogQueue().catch(() => {});
      }
    }
  }

  function writeDebugLog(line, source = 'main') {
    const clean = sanitizeDebugLine(line, MAX_DEBUG_LINE_LEN);
    if (!clean) return;
    const entry = diagRing.push(source, clean);
    if (!debugLogEnabled) return;
    if (debugLogQueue.length >= MAX_DEBUG_QUEUE) {
      debugLogQueue.shift();
    }
    const safeDiskPayload = sanitizeDiagText(
      `${getMainDiagSummary()} ${(entry && entry.msg) || clean}`,
      redactionCtx
    );
    debugLogQueue.push(`${new Date().toISOString()} ${safeDiskPayload}\n`);
    flushDebugLogQueue().catch(() => {});
  }

  function resolveSnapshotWaiters(snapshotText) {
    while (pendingSnapshotResolvers.length > 0) {
      const fn = pendingSnapshotResolvers.shift();
      try {
        fn(snapshotText);
      } catch (_) {}
    }
  }

  function recordRendererDiag(rawLine) {
    const clean = sanitizeDebugLine(rawLine, MAX_DEBUG_LINE_LEN);
    if (!clean) return;
    const isSnap = clean.startsWith('diag-ren(');
    if (!debugLogEnabled && !diagRecordActive && pendingSnapshotResolvers.length === 0 && !isSnap) {
      return;
    }
    const entry = diagRing.push('renderer', clean);
    const safeLine = (entry && entry.msg) || sanitizeDiagText(clean, redactionCtx);
    if (isSnap) {
      latestRendererSnapshot = { ts: Date.now(), text: safeLine };
      resolveSnapshotWaiters(safeLine);
    }
    if (debugLogEnabled) {
      if (debugLogQueue.length >= MAX_DEBUG_QUEUE) {
        debugLogQueue.shift();
      }
      const safeDiskPayload = sanitizeDiagText(`${getMainDiagSummary()} ${safeLine}`, redactionCtx);
      debugLogQueue.push(`${new Date().toISOString()} ${safeDiskPayload}\n`);
      flushDebugLogQueue().catch(() => {});
    }
  }

  function requestDiagDump(reason) {
    if (!debugLogEnabled && !diagRecordActive) return;
    const cleanReason = sanitizeDebugLine(reason || 'manual', 120);
    const recentStr = diagRing
      .getEntries(20)
      .map((e) => `${new Date(e.ts).toISOString().slice(11, 23)} ${e.msg}`)
      .join(' | ');
    if (debugLogEnabled) {
      writeDebugLog(`diag-main(${cleanReason}) recent=[${recentStr}]`, 'main');
    } else {
      diagRing.push('diag', `diag-dump(${cleanReason})`);
    }
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('pet:diag-dump-request', cleanReason);
      } catch (_) {}
    }
  }

  function getDiagState() {
    const stats = diagRing.getStats();
    const now = Date.now();
    const remainingMs = diagRecordActive ? Math.max(0, diagRecordEndsAt - now) : 0;
    const capturedCount = diagRecordActive
      ? Math.max(0, stats.latestSeq - diagRecordStartSeq)
      : diagRecordLastSummary
        ? diagRecordLastSummary.capturedCount
        : 0;
    const pollInfo = getCursorPollInfo() || { pollMs: 16, pollMode: 'active' };
    const pollMs = Number(pollInfo.pollMs) || 16;
    return {
      recording: diagRecordActive,
      startedAt: diagRecordStartedAt,
      endsAt: diagRecordEndsAt,
      remainingMs,
      durationMs: recordDurationMs,
      bufferCount: stats.count,
      bufferCapacity: stats.capacity,
      capturedCount,
      lastCompleted: diagRecordLastSummary ? { ...diagRecordLastSummary } : null,
      diskLogging: Boolean(debugLogEnabled),
      powerSource: isOnBattery() ? 'battery' : 'ac',
      cursorPollMs: pollMs,
      cursorPollHz: Math.round(1000 / Math.max(1, pollMs)),
      cursorPollMode: pollInfo.pollMode || 'active',
    };
  }

  function notifyDiagRecordingToRenderer(active, endsAt) {
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('pet:diag-recording', {
          active: Boolean(active),
          endsAt: Number(endsAt) || 0,
        });
      } catch (_) {}
    }
  }

  function startDiagRecording() {
    if (diagRecordActive) return getDiagState();
    const now = Date.now();
    diagRecordActive = true;
    diagRecordStartedAt = now;
    diagRecordEndsAt = now + recordDurationMs;
    diagRecordStartSeq = diagRing.getStats().latestSeq;
    diagRing.push('diag', `record-start duration=${Math.round(recordDurationMs / 1000)}s`);
    notifyDiagRecordingToRenderer(true, diagRecordEndsAt);
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('pet:diag-dump-request', 'record-start');
      } catch (_) {}
    }
    if (diagRecordTimer) clearTimeout(diagRecordTimer);
    diagRecordTimer = setTimeout(() => {
      diagRecordTimer = null;
      stopDiagRecording(false);
    }, recordDurationMs);
    onStateChanged();
    return getDiagState();
  }

  function stopDiagRecording(stoppedEarly = true) {
    if (diagRecordTimer) {
      clearTimeout(diagRecordTimer);
      diagRecordTimer = null;
    }
    if (!diagRecordActive) return getDiagState();
    const now = Date.now();
    const maxDurSec = Math.max(1, Math.round(recordDurationMs / 1000));
    const durationSec = Math.max(1, Math.min(maxDurSec, Math.round((now - diagRecordStartedAt) / 1000)));
    diagRing.push('diag', stoppedEarly ? `record-stop early=true dur=${durationSec}s` : `record-complete dur=${durationSec}s`);
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('pet:diag-dump-request', 'record-end');
      } catch (_) {}
    }
    notifyDiagRecordingToRenderer(false, 0);
    const capturedCount = Math.max(0, diagRing.getStats().latestSeq - diagRecordStartSeq);
    diagRecordActive = false;
    diagRecordEndsAt = 0;
    diagRecordLastSummary = {
      completedAt: now,
      durationSec,
      capturedCount,
      stoppedEarly: Boolean(stoppedEarly),
    };
    onStateChanged();
    return getDiagState();
  }

  function stopDiagRecordingForQuit() {
    if (diagRecordTimer) {
      clearTimeout(diagRecordTimer);
      diagRecordTimer = null;
    }
    diagRecordActive = false;
    resolveSnapshotWaiters('');
  }

  function requestFreshRendererSnapshot(reason = 'copy-export', timeoutMs = 350) {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) {
      return Promise.resolve(latestRendererSnapshot ? latestRendererSnapshot.text : '');
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = (snap) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(snap || (latestRendererSnapshot ? latestRendererSnapshot.text : ''));
      };
      const timer = setTimeout(() => {
        const idx = pendingSnapshotResolvers.indexOf(done);
        if (idx !== -1) pendingSnapshotResolvers.splice(idx, 1);
        done('');
      }, Math.max(80, Math.min(1500, Number(timeoutMs) || 350)));
      pendingSnapshotResolvers.push(done);
      try {
        mainWindow.webContents.send('pet:diag-dump-request', sanitizeDebugLine(reason, 64));
      } catch (_) {
        const idx = pendingSnapshotResolvers.indexOf(done);
        if (idx !== -1) pendingSnapshotResolvers.splice(idx, 1);
        done('');
      }
    });
  }

  async function buildSanitizedDiagSummary() {
    const rendererSnap = await requestFreshRendererSnapshot('copy-export', 350);
    const nowIso = new Date().toISOString();
    const diagSt = getDiagState();
    const entries = diagRing.getEntries(DIAG_RING_CAPACITY);
    const activePack = getActiveCharacterPack();
    const aiSvc = getAiService();
    const aiPub = aiSvc && typeof aiSvc.getPublicConfig === 'function' ? aiSvc.getPublicConfig() : null;
    const failedList = getFailedShortcuts() || [];
    const activeSc = getActiveShortcuts() || {};
    const customScCount =
      petState.customShortcuts && typeof petState.customShortcuts === 'object'
        ? Object.keys(petState.customShortcuts).length
        : 0;
    const displays = screen && typeof screen.getAllDisplays === 'function' ? screen.getAllDisplays() : [];
    const cap = (activePack && activePack.capabilities) || {};
    const conflictSummary =
      failedList.length > 0
        ? failedList.map((f) => `${f.id}:${f.accelerator}`).join(', ')
        : 'none';
    const shortcutSummary = Object.entries(activeSc)
      .map(([id, acc]) => `${id}=${acc}`)
      .join(', ');
    const recordSummary = diagSt.recording
      ? `active (remaining ${Math.ceil(diagSt.remainingMs / 1000)}s, captured ${diagSt.capturedCount} events)`
      : diagSt.lastCompleted
        ? `completed (${diagSt.lastCompleted.durationSec}s, captured ${diagSt.lastCompleted.capturedCount} events${diagSt.lastCompleted.stoppedEarly ? ', stopped early' : ''})`
        : 'idle (ring buffer always-on, 0 disk writes)';

    const lines = [
      '=== Chibi Desktop Pet Diagnostic Summary (Sanitized) ===',
      `Generated: ${nowIso}`,
      `App: v${getAppVersion()} | Electron: ${process.versions.electron || 'n/a'} | Node: ${process.versions.node || 'n/a'} | OS: ${platform} ${process.arch} ${typeof osModule.release === 'function' ? osModule.release() : ''}`,
      `Locale: setting=${petState.language || 'auto'} resolved=${getLocale()} | Theme: ${petState.uiTheme || 'ios-light'} | Displays: ${displays.length}`,
      `Power & Polling: source=${diagSt.powerSource} | poll=${diagSt.cursorPollMs}ms (~${diagSt.cursorPollHz}Hz, ${diagSt.cursorPollMode}) | ecoIdleFps=${Boolean(petState.ecoIdleFps)} | mode=${petState.mode}`,
      `Pet State: char=${(activePack && activePack.id) || petState.characterId || 'none'}(rig=${(activePack && activePack.rigProfile) || 'generic'},sit=${Boolean(cap.sitting)},blink=${Boolean(cap.blink)},happy=${Boolean(cap.happy)}) | posture=${petState.posture} | size=${petState.sizeKey} | lock=${Boolean(petState.clickThroughLock)} | hidden=${Boolean(petState.isHidden)} | fsAutoHide=${Boolean(petState.fullscreenAutoHide)}(active=${Boolean(isAutoHiddenByFullscreen())})`,
      `Main State: ${getMainDiagSummary()}`,
      `Shortcuts: custom=${customScCount}/${CUSTOMIZABLE_SHORTCUT_IDS.length} | conflicts=${conflictSummary} | active=[${shortcutSummary}]`,
      `Privacy & Storage: aiConfigured=${Boolean(aiPub && aiPub.hasApiKey)}(provider=${(aiPub && aiPub.provider) || 'none'},keyStorage=${(aiPub && (aiPub.keyStorageState || aiPub.keyStorageMode)) || 'none'},key=[REDACTED]) | clipHistoryCount=${getClipboardHistoryCount()}(content=[REDACTED]) | diskDebugLog=${Boolean(debugLogEnabled)}`,
      `Recording Session: ${recordSummary}`,
      `Renderer Snapshot: ${rendererSnap || 'unavailable'}`,
      '',
      `--- In-Memory Ring Buffer (${entries.length}/${diagSt.bufferCapacity}, total=${diagRing.getStats().totalWritten}) ---`,
    ];

    for (const e of entries) {
      const tsStr = new Date(e.ts).toISOString().slice(11, 23);
      lines.push(`[${tsStr}] [${e.src}] ${e.msg}`);
    }

    const rawReport = lines.join('\n');
    const sanitizedReport = sanitizeDiagText(rawReport, redactionCtx);
    const copied = await copyClipboardText(sanitizedReport);
    if (!copied) {
      return {
        ok: false,
        error: t('control.diag.copyFailed'),
        diagState: getDiagState(),
      };
    }
    return {
      ok: true,
      lineCount: entries.length,
      charCount: sanitizedReport.length,
      diagState: getDiagState(),
    };
  }

  return {
    recordMainDiag,
    recordRendererDiag,
    writeDebugLog,
    requestDiagDump,
    getDiagState,
    startDiagRecording,
    stopDiagRecording,
    stopDiagRecordingForQuit,
    buildSanitizedDiagSummary,
    isDiagRecording: () => diagRecordActive,
  };
}

module.exports = {
  MAX_DEBUG_LINE_LEN,
  MAX_DEBUG_QUEUE,
  DIAG_RECORD_DURATION_MS,
  createDiagnosticsRecorder,
};
