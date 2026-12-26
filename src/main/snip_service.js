'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { hardenWindow, isSensitiveClipboardText, isValidPngMagic } = require('./utils');

const SUPPORTED_SNIP_TARGET_LANGS = new Set(['zh-TW', 'zh-CN', 'en', 'ja']);
const MAX_SNIP_PNG_BYTES = 20 * 1024 * 1024;
const MAX_TRANSLATE_RESP_BYTES = 256 * 1024;
const SAFE_SNIP_PNG_DATA_URL_RE = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/i;

function getSnipTargetLang(appLocale) {
  const loc = String(appLocale || '').trim().toLowerCase();
  if (loc === 'zh-cn' || loc.startsWith('zh-hans')) return 'zh-CN';
  if (loc === 'en' || loc.startsWith('en-')) return 'en';
  return 'zh-TW';
}

function normalizeSnipTargetLang(raw, fallbackLocale = '', strict = false) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'zh-tw' || s === 'zh-hk' || s === 'zh-hant') return 'zh-TW';
  if (s === 'zh-cn' || s === 'zh-hans') return 'zh-CN';
  if (s === 'en' || s.startsWith('en-')) return 'en';
  if (s === 'ja' || s === 'jp' || s.startsWith('ja-')) return 'ja';
  return strict ? '' : getSnipTargetLang(fallbackLocale);
}

function isAlreadyTargetLanguage(text, targetLang) {
  const s = String(text || '');
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const kana = (s.match(/[\u3040-\u30ff]/g) || []).length;
  const hangul = (s.match(/[\uac00-\ud7af]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  if (targetLang === 'en') {
    const otherScripts = (s.match(/[\u00c0-\u024f\u0370-\u04ff\u0590-\u06ff\u0e00-\u0e7f]/g) || []).length;
    return latin >= 4 && cjk === 0 && kana === 0 && hangul === 0 && otherScripts === 0;
  }
  if (targetLang === 'ja') {
    return kana >= 2 && hangul === 0 && latin < 4;
  }
  if (targetLang === 'zh-TW' || targetLang === 'zh-CN') {
    return cjk >= 4 && kana === 0 && hangul === 0 && latin < 4;
  }
  return false;
}

function computeSnipOverlayBounds(display) {
  const b = (display && display.bounds) || { x: 0, y: 0, width: 1280, height: 720 };
  return {
    x: Math.round(Number(b.x) || 0),
    y: Math.round(Number(b.y) || 0),
    width: Math.max(1, Math.round(Number(b.width) || 1280)),
    height: Math.max(1, Math.round(Number(b.height) || 720)),
  };
}

function computeSnipResultBounds(display, rect, winGutter = 10) {
  const b = (display && display.bounds) || { x: 0, y: 0, width: 1280, height: 720 };
  const wa = (display && display.workArea) || b;
  const W = 372 + winGutter * 2;
  const H = 296 + winGutter * 2;
  const hasRect =
    rect &&
    typeof rect === 'object' &&
    Number.isFinite(Number(rect.x)) &&
    Number.isFinite(Number(rect.y)) &&
    Number.isFinite(Number(rect.w)) &&
    Number.isFinite(Number(rect.h));
  const rectX = hasRect ? Number(rect.x) : 0;
  const rectY = hasRect ? Number(rect.y) : 0;
  const rectW = hasRect ? Math.max(0, Number(rect.w)) : 0;

  let rx = hasRect
    ? b.x + rectX + rectW + 14
    : wa.x + Math.round((wa.width - W) * 0.5);
  if (hasRect && rx + W > wa.x + wa.width - 12) {
    rx = b.x + rectX - W - 14;
  }
  const minX = wa.x + 12;
  const maxX = Math.max(minX, wa.x + wa.width - W - 12);
  rx = Math.max(minX, Math.min(maxX, rx));

  let ry = hasRect
    ? b.y + rectY
    : wa.y + Math.round((wa.height - H) * 0.35);
  const minY = wa.y + 12;
  const maxY = Math.max(minY, wa.y + wa.height - H - 12);
  ry = Math.max(minY, Math.min(maxY, ry));

  return {
    x: Math.round(rx),
    y: Math.round(ry),
    width: W,
    height: H,
  };
}

function createSnipService(deps) {
  const {
    BrowserWindow,
    desktopCapturer,
    screen = null,
    net,
    platformAdapter,
    appDir,
    winGutter = 10,
    t,
    getLocale,
    getTargetDisplay,
    getThemePayload,
    waitForWindowI18nReady = async () => true,
    notifyRendererResetPointer = () => {},
    setMouseIgnore = () => {},
    forceCursorResync = () => {},
    promoteAboveTaskbar = () => {},
    isQuitting = () => false,
    fsModule = fs,
  } = deps;

  let snipWindow = null;
  let snipResultWindow = null;
  let snipStartToken = 0;
  let snipResultSeq = 0;
  let retranslateReqSeq = 0;
  let activeSnipResultAbort = null;
  let activeSnipDisplay = null;
  let cachedSnipSession = null;
  const activeTempDirs = new Set();

  function removeTempDirBestEffort(dirPath, retries = 3) {
    if (!dirPath) return;
    try {
      if (fsModule.existsSync(dirPath)) {
        fsModule.rmSync(dirPath, { recursive: true, force: true });
      }
      activeTempDirs.delete(dirPath);
    } catch (_) {
      if (retries > 0) {
        const timer = setTimeout(() => removeTempDirBestEffort(dirPath, retries - 1), 150);
        if (timer && typeof timer.unref === 'function') timer.unref();
      }
    }
  }

  function cleanupTempFiles() {
    for (const dirPath of Array.from(activeTempDirs)) {
      removeTempDirBestEffort(dirPath, 0);
    }
  }

  function snapshotDisplay(display) {
    if (!display || !display.bounds) return null;
    return {
      id: display.id,
      scaleFactor: Number.isFinite(display.scaleFactor) && display.scaleFactor > 0 ? display.scaleFactor : 1,
      bounds: {
        x: Math.round(Number(display.bounds.x) || 0),
        y: Math.round(Number(display.bounds.y) || 0),
        width: Math.max(1, Math.round(Number(display.bounds.width) || 1280)),
        height: Math.max(1, Math.round(Number(display.bounds.height) || 720)),
      },
      workArea: display.workArea
        ? {
            x: Math.round(Number(display.workArea.x) || 0),
            y: Math.round(Number(display.workArea.y) || 0),
            width: Math.max(1, Math.round(Number(display.workArea.width) || 1280)),
            height: Math.max(1, Math.round(Number(display.workArea.height) || 720)),
          }
        : {
            x: Math.round(Number(display.bounds.x) || 0),
            y: Math.round(Number(display.bounds.y) || 0),
            width: Math.max(1, Math.round(Number(display.bounds.width) || 1280)),
            height: Math.max(1, Math.round(Number(display.bounds.height) || 720)),
          },
    };
  }

  function resolveCursorDisplay() {
    try {
      if (
        screen &&
        typeof screen.getCursorScreenPoint === 'function' &&
        typeof screen.getDisplayNearestPoint === 'function'
      ) {
        const pt = screen.getCursorScreenPoint();
        if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          const nearest = screen.getDisplayNearestPoint(pt);
          if (nearest && nearest.bounds) return nearest;
        }
      }
    } catch (_) {}
    return getTargetDisplay();
  }

  function resolveSnipResultDisplay() {
    if (activeSnipDisplay) {
      try {
        if (screen && typeof screen.getAllDisplays === 'function') {
          const live = screen.getAllDisplays().find((d) => d && d.id === activeSnipDisplay.id);
          if (live && live.bounds) return live;
        }
      } catch (_) {}
      return activeSnipDisplay;
    }
    return resolveCursorDisplay();
  }

  function getOcrTagLabel() {
    return typeof platformAdapter.getOcrLabel === 'function'
      ? platformAdapter.getOcrLabel(t)
      : platformAdapter.ocrLabel || t('snip.main.ocrDefaultLabel');
  }

  function ensureWindowBounds(win, targetBounds) {
    if (!win || win.isDestroyed() || !targetBounds) return;
    try {
      const applyOnce = () => {
        const actual = win.getBounds();
        if (
          actual.x !== targetBounds.x ||
          actual.y !== targetBounds.y ||
          actual.width !== targetBounds.width ||
          actual.height !== targetBounds.height
        ) {
          const wasResizable = typeof win.isResizable === 'function' ? win.isResizable() : true;
          if (!wasResizable && typeof win.setResizable === 'function') {
            win.setResizable(true);
          }
          try {
            win.setBounds(targetBounds);
          } finally {
            if (!wasResizable && typeof win.setResizable === 'function') {
              win.setResizable(false);
            }
          }
          return true;
        }
        return false;
      };
      // Re-apply once if a cross-DPI Windows move altered dimensions on the first pass
      if (applyOnce()) applyOnce();
    } catch (_) {}
  }

  function isSnipOverlayActive() {
    return Boolean(snipWindow && !snipWindow.isDestroyed() && snipWindow.isVisible());
  }

  function destroySnipWindow(cancelPending = false) {
    if (cancelPending) {
      snipStartToken += 1;
    }
    if (snipWindow && !snipWindow.isDestroyed()) {
      snipWindow.destroy();
    }
    snipWindow = null;
    forceCursorResync();
  }

  function abortActiveSnipResultWork() {
    if (activeSnipResultAbort) {
      try {
        activeSnipResultAbort.abort();
      } catch (_) {}
      activeSnipResultAbort = null;
    }
  }

  function destroySnipResultWindow() {
    snipResultSeq += 1;
    retranslateReqSeq += 1;
    cachedSnipSession = null;
    abortActiveSnipResultWork();
    if (snipResultWindow && !snipResultWindow.isDestroyed()) {
      snipResultWindow.destroy();
    }
    snipResultWindow = null;
    cleanupTempFiles();
    forceCursorResync();
  }

  async function runWindowsNativeOcr(pngDataUrl, signal = null) {
    if (signal && signal.aborted) return { ok: false, aborted: true, text: '', error: '', errorCode: '' };
    const rawStr = typeof pngDataUrl === 'string' ? pngDataUrl.trim() : '';
    const m = rawStr.match(SAFE_SNIP_PNG_DATA_URL_RE);
    if (!m || !m[1]) return { ok: false, text: '', error: 'empty_image', errorCode: 'empty_image' };
    const base64 = m[1].replace(/\s+/g, '');
    if (!base64 || base64.length > Math.ceil((MAX_SNIP_PNG_BYTES * 4) / 3) + 16) {
      return { ok: false, text: '', error: 'invalid_image', errorCode: 'invalid_image' };
    }
    const pngBuf = Buffer.from(base64, 'base64');
    if (pngBuf.length < 8 || pngBuf.length > MAX_SNIP_PNG_BYTES || !isValidPngMagic(pngBuf)) {
      return { ok: false, text: '', error: 'invalid_image', errorCode: 'invalid_image' };
    }

    let tmpDir = '';
    try {
      tmpDir = fsModule.mkdtempSync(path.join(os.tmpdir(), 'chibi-snip-'));
      activeTempDirs.add(tmpDir);
      try {
        fsModule.chmodSync(tmpDir, 0o700);
      } catch (_) {}
      const tmpFile = path.join(tmpDir, 'capture.png');
      fsModule.writeFileSync(tmpFile, pngBuf, { mode: 0o600, flag: 'wx' });
      if (signal && signal.aborted) return { ok: false, aborted: true, text: '', error: '', errorCode: '' };
      const parsed = await platformAdapter.runNativeOcr(appDir, tmpFile, {
        signal,
        t,
        locale: getLocale(),
      });
      return {
        ok: Boolean(parsed && parsed.ok),
        aborted: Boolean(parsed && parsed.aborted),
        text: String((parsed && parsed.text) || '').trim(),
        lang: (parsed && parsed.lang) || '',
        error: String((parsed && parsed.error) || ''),
        errorCode: String((parsed && parsed.errorCode) || ''),
      };
    } catch (err) {
      return { ok: false, text: '', error: err.message, errorCode: '' };
    } finally {
      if (tmpDir) removeTempDirBestEffort(tmpDir, 4);
    }
  }

  async function translateTextFree(rawText, externalSignal = null, targetLang = getSnipTargetLang(getLocale())) {
    const tl = targetLang || getSnipTargetLang(getLocale());
    if (externalSignal && externalSignal.aborted) return { ok: false, aborted: true, translated: '', targetLang: tl };
    const text = String(rawText || '').trim().slice(0, 1200);
    if (!text) return { ok: false, translated: '', targetLang: tl };
    if (isSensitiveClipboardText(text)) {
      return { ok: false, skippedSensitive: true, translated: '', targetLang: tl };
    }
    const fetcher = net && typeof net.fetch === 'function' ? net.fetch.bind(net) : global.fetch;
    if (typeof fetcher !== 'function') return { ok: false, translated: '', targetLang: tl };

    const fetchJsonTimed = async (url, timeoutMs) => {
      if (externalSignal && externalSignal.aborted) return null;
      const ctrl = new AbortController();
      const onExtAbort = () => ctrl.abort();
      if (externalSignal) externalSignal.addEventListener('abort', onExtAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetcher(url, { signal: ctrl.signal, redirect: 'manual' });
        if (!res || !res.ok || (res.status >= 300 && res.status < 400)) return null;
        const cl = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('content-length')) : NaN;
        if (Number.isFinite(cl) && cl > MAX_TRANSLATE_RESP_BYTES) {
          if (res.body && typeof res.body.cancel === 'function') {
            try { Promise.resolve(res.body.cancel()).catch(() => {}); } catch (_) {}
          }
          return null;
        }
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let total = 0;
          let raw = '';
          let done = false;
          try {
            while (true) {
              const chunk = await reader.read();
              if (chunk.done) {
                done = true;
                break;
              }
              total += chunk.value ? chunk.value.byteLength : 0;
              if (total > MAX_TRANSLATE_RESP_BYTES) return null;
              raw += decoder.decode(chunk.value, { stream: true });
            }
            raw += decoder.decode();
            return JSON.parse(raw);
          } finally {
            if (!done) {
              try { Promise.resolve(reader.cancel()).catch(() => {}); } catch (_) {}
            }
          }
        }
        if (typeof res.text === 'function') {
          const raw = await res.text();
          if (Buffer.byteLength(String(raw || ''), 'utf8') > MAX_TRANSLATE_RESP_BYTES) return null;
          return JSON.parse(raw);
        }
        return await res.json();
      } catch (_) {
        return null;
      } finally {
        clearTimeout(timer);
        if (externalSignal) {
          try {
            externalSignal.removeEventListener('abort', onExtAbort);
          } catch (_) {}
        }
      }
    };

    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
      const data = await fetchJsonTimed(url, 5000);
      if (externalSignal && externalSignal.aborted) return { ok: false, aborted: true, translated: '', targetLang: tl };
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('').trim();
        const detected = typeof data[2] === 'string' ? data[2] : '';
        if (joined) return { ok: true, translated: joined, detectedLang: detected, targetLang: tl };
      }
    } catch (_) {}

    if (externalSignal && externalSignal.aborted) return { ok: false, aborted: true, translated: '', targetLang: tl };

    try {
      let srcLang = '';
      if (/[\u3040-\u30ff]/.test(text)) srcLang = 'ja';
      else if (/[\uac00-\ud7af]/.test(text)) srcLang = 'ko';
      else if (/[\u4e00-\u9fff]/.test(text)) srcLang = tl === 'zh-CN' ? 'zh-TW' : 'zh-CN';
      else if (/[\u0400-\u04ff]/.test(text)) srcLang = 'ru';
      else if (tl !== 'en') srcLang = 'en';

      if (srcLang && srcLang.toLowerCase() !== tl.toLowerCase()) {
        const pair = `${srcLang}|${tl}`;
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=${encodeURIComponent(pair)}`;
        const data = await fetchJsonTimed(url, 5500);
        if (externalSignal && externalSignal.aborted) return { ok: false, aborted: true, translated: '', targetLang: tl };
        const tr = data && data.responseData && data.responseData.translatedText;
        if (tr && typeof tr === 'string' && !/^PLEASE SELECT|^INVALID/i.test(tr)) {
          return { ok: true, translated: tr.trim(), detectedLang: srcLang, targetLang: tl };
        }
      }
    } catch (_) {}

    return { ok: false, translated: '', targetLang: tl };
  }

  function sendTranslationOutcome(win, { ocrText, targetLang, ocrTag, tr, requestSeq = 0 }) {
    if (!win || win.isDestroyed()) return;
    if (tr && tr.ok && tr.translated) {
      const detLow = String(tr.detectedLang || '').toLowerCase();
      const targetLow = String(targetLang || '').toLowerCase();
      const detBase = detLow.split('-')[0];
      const targetBase = targetLow.split('-')[0];
      const textChanged = tr.translated.trim().toLowerCase() !== ocrText.trim().toLowerCase();
      const isZhScriptConvert = detBase === 'zh' && targetBase === 'zh' && textChanged;
      const sameLangUnchanged =
        !isZhScriptConvert && Boolean(detBase) && detBase === targetBase && !textChanged;
      const effectiveDetectedLang =
        isZhScriptConvert && detLow === targetLow
          ? targetLow === 'zh-cn'
            ? 'zh-TW'
            : 'zh-CN'
          : tr.detectedLang || '';
      if (sameLangUnchanged) {
        win.webContents.send('snip-res:update', {
          targetLang,
          ocrText,
          translatedText: tr.translated,
          detectedLang: effectiveDetectedLang,
          ocrError: '',
          loading: false,
          mode: 'ocr_only',
          requestSeq,
          badge: t('snip.main.badgeOcrOnly', { ocrTag }),
          resultKey: '',
          resultVars: null,
          resultText: tr.translated,
        });
      } else {
        win.webContents.send('snip-res:update', {
          targetLang,
          ocrText,
          translatedText: tr.translated,
          detectedLang: effectiveDetectedLang,
          ocrError: '',
          loading: false,
          requestSeq,
          badge: effectiveDetectedLang
            ? t('snip.main.badgeTranslatedLang', { lang: effectiveDetectedLang })
            : t('snip.main.badgeTranslated'),
          resultKey: '',
          resultVars: null,
          resultText: tr.translated,
        });
      }
    } else if (tr && tr.skippedSensitive) {
      win.webContents.send('snip-res:update', {
        targetLang,
        ocrText,
        translatedText: ocrText,
        ocrError: '',
        loading: false,
        mode: 'ocr_only',
        requestSeq,
        badge: t('snip.main.badgeOcrOnly', { ocrTag }),
        resultKey: 'snip.main.sensitiveSkippedResult',
        resultVars: { text: ocrText },
        resultText: t('snip.main.sensitiveSkippedResult', { text: ocrText }),
      });
    } else {
      win.webContents.send('snip-res:update', {
        targetLang,
        ocrText,
        translatedText: ocrText,
        ocrError: '',
        loading: false,
        mode: 'ocr_only',
        requestSeq,
        badge: t('snip.main.badgeOcrDone'),
        resultKey: 'snip.main.translateOfflineResult',
        resultVars: { text: ocrText },
        resultText: t('snip.main.translateOfflineResult', { text: ocrText }),
      });
    }
  }

  async function startScreenSnip() {
    if (isQuitting()) return;
    const myToken = ++snipStartToken;
    notifyRendererResetPointer();
    destroySnipWindow(false);
    destroySnipResultWindow();
    try {
      const display = resolveCursorDisplay();
      activeSnipDisplay = snapshotDisplay(display);
      const overlayBounds = computeSnipOverlayBounds(display);
      const sf = Number.isFinite(display.scaleFactor) && display.scaleFactor > 0 ? display.scaleFactor : 1;
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.max(1, Math.round(overlayBounds.width * sf)),
          height: Math.max(1, Math.round(overlayBounds.height * sf)),
        },
      });
      if (myToken !== snipStartToken || isQuitting()) return;
      if (!sources || sources.length === 0) return;

      let picked = sources.find((s) => String(s.display_id) === String(display.id));
      if (!picked && screen && typeof screen.getAllDisplays === 'function') {
        try {
          const allDisplays = screen.getAllDisplays();
          const dispIdx = allDisplays.findIndex((d) => d && d.id === display.id);
          if (dispIdx >= 0 && sources.length === allDisplays.length) {
            picked = sources[dispIdx];
          }
        } catch (_) {}
      }
      if (!picked) picked = sources[0];
      if (!picked.thumbnail || picked.thumbnail.isEmpty()) return;
      const screenDataUrl = `data:image/jpeg;base64,${picked.thumbnail.toJPEG(90).toString('base64')}`;

      // Re-ensure zero existing snipWindow right before spawning a new overlay
      destroySnipWindow(false);
      if (myToken !== snipStartToken || isQuitting()) return;

      const win = new BrowserWindow({
        x: overlayBounds.x,
        y: overlayBounds.y,
        width: overlayBounds.width,
        height: overlayBounds.height,
        frame: false,
        thickFrame: false,
        transparent: false,
        resizable: true,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        enableLargerThanScreen: true,
        skipTaskbar: true,
        alwaysOnTop: true,
        focusable: true,
        show: false,
        backgroundColor: '#000000',
        webPreferences: {
          preload: path.join(appDir, 'snip_preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      snipWindow = win;
      win.removeMenu();
      hardenWindow(win);
      platformAdapter.applyAlwaysOnTop(win, true, { visibleOnFullScreen: true });
      ensureWindowBounds(win, overlayBounds);
      win.webContents.once('did-finish-load', async () => {
        if (myToken !== snipStartToken || win !== snipWindow || win.isDestroyed()) {
          if (!win.isDestroyed()) win.destroy();
          return;
        }
        setMouseIgnore(true, true);
        win.webContents.send('snip:init', { screenDataUrl });
        await waitForWindowI18nReady(win);
        if (myToken !== snipStartToken || win !== snipWindow || win.isDestroyed()) {
          if (!win.isDestroyed()) win.destroy();
          return;
        }
        ensureWindowBounds(win, overlayBounds);
        win.show();
        ensureWindowBounds(win, overlayBounds);
        win.focus();
        forceCursorResync();
      });
      win.loadFile(path.join(appDir, 'snip.html'));
      win.on('closed', () => {
        if (snipWindow === win) {
          snipWindow = null;
        }
        forceCursorResync();
        promoteAboveTaskbar();
      });
    } catch (err) {
      console.warn('[ChibiPet] startScreenSnip failed:', err.message);
      if (myToken === snipStartToken) {
        destroySnipWindow(false);
      }
    }
  }

  function showSnipResultWindow(imageDataUrl, rect) {
    destroySnipResultWindow();
    const mySeq = ++snipResultSeq;
    const abortCtrl = new AbortController();
    activeSnipResultAbort = abortCtrl;

    const display = resolveSnipResultDisplay();
    const resultBounds = computeSnipResultBounds(display, rect, winGutter);

    const win = new BrowserWindow({
      x: resultBounds.x,
      y: resultBounds.y,
      width: resultBounds.width,
      height: resultBounds.height,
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
        preload: path.join(appDir, 'snip_result_preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    snipResultWindow = win;
    win.removeMenu();
    hardenWindow(win);
    platformAdapter.applyAlwaysOnTop(win, true, { visibleOnFullScreen: true });
    ensureWindowBounds(win, resultBounds);

    const myInitialRetranslateSeq = retranslateReqSeq;
    const isStale = () =>
      mySeq !== snipResultSeq ||
      myInitialRetranslateSeq !== retranslateReqSeq ||
      win !== snipResultWindow ||
      win.isDestroyed() ||
      abortCtrl.signal.aborted;

    win.webContents.once('did-finish-load', async () => {
      try {
        if (isStale()) return;
        const targetLang = getSnipTargetLang(getLocale());
        const themePayload = getThemePayload();
        const ocrTag = getOcrTagLabel();

        // Launch OCR immediately in parallel with i18n pre-hydration so we add zero latency
        const ocrPromise = runWindowsNativeOcr(imageDataUrl, abortCtrl.signal);

        win.webContents.send('snip-res:update', {
          isNewCapture: true,
          theme: themePayload.theme,
          customTheme: themePayload.customTheme,
          imageDataUrl,
          targetLang,
          mode: 'loading',
          badge: t('snip.main.badgeTranslating', { ocrTag }),
          loading: true,
          ocrError: '',
          statusKey: 'snip.main.statusRecognizing',
          statusVars: { ocrTag },
          statusText: t('snip.main.statusRecognizing', { ocrTag }),
        });

        await waitForWindowI18nReady(win);
        if (mySeq !== snipResultSeq || win !== snipResultWindow || win.isDestroyed()) return;
        ensureWindowBounds(win, resultBounds);
        win.show();
        ensureWindowBounds(win, resultBounds);
        win.focus();

        const ocr = await ocrPromise;
        if (isStale()) return;
        if (!ocr.ok && ocr.error) {
          const aiHint = t('snip.result.resultEmptyFallback');
          const errDisplay = `${ocr.error}\n\n${aiHint}`;
          win.webContents.send('snip-res:update', {
            targetLang,
            mode: 'ocr_only',
            ocrText: '',
            ocrError: ocr.error,
            ocrErrorCode: ocr.errorCode || '',
            loading: false,
            badge: t('snip.main.badgeOcrOnly', { ocrTag }),
            resultKey: '',
            resultVars: null,
            resultText: errDisplay,
          });
          return;
        }

        const ocrText = (ocr && ocr.text) || '';
        if (!ocrText) {
          win.webContents.send('snip-res:update', {
            targetLang,
            mode: 'ocr_only',
            ocrText: '',
            ocrError: '',
            loading: false,
            resultKey: 'snip.main.noTextResult',
            resultVars: null,
            resultText: t('snip.main.noTextResult'),
          });
          return;
        }

        cachedSnipSession = {
          winSeq: mySeq,
          ocrText,
          ocrLang: (ocr && ocr.lang) || '',
          imageDataUrl,
        };

        if (isAlreadyTargetLanguage(ocrText, targetLang)) {
          const isZhTarget = targetLang === 'zh-TW' || targetLang === 'zh-CN';
          win.webContents.send('snip-res:update', {
            targetLang,
            ocrText,
            translatedText: ocrText,
            ocrError: '',
            loading: false,
            mode: 'ocr_only',
            badge: t('snip.main.badgeOcrOnly', { ocrTag }),
            resultKey: isZhTarget ? 'snip.main.cjkOnlyResult' : '',
            resultVars: isZhTarget ? { text: ocrText } : null,
            resultText: isZhTarget ? t('snip.main.cjkOnlyResult', { text: ocrText }) : ocrText,
          });
          return;
        }

        win.webContents.send('snip-res:update', {
          targetLang,
          ocrText,
          ocrError: '',
          loading: true,
          mode: 'translating',
          statusKey: 'snip.main.statusTranslating',
          statusVars: { targetLang },
          statusText: t('snip.main.statusTranslating'),
        });
        const tr = await translateTextFree(ocrText, abortCtrl.signal, targetLang);
        if (isStale()) return;
        sendTranslationOutcome(win, { ocrText, targetLang, ocrTag, tr, requestSeq: 0 });
      } finally {
        if (activeSnipResultAbort === abortCtrl) {
          activeSnipResultAbort = null;
        }
      }
    });
    win.loadFile(path.join(appDir, 'snip_result.html'));
    win.on('closed', () => {
      try {
        abortCtrl.abort();
      } catch (_) {}
      if (activeSnipResultAbort === abortCtrl) {
        activeSnipResultAbort = null;
      }
      if (snipResultWindow === win) {
        abortActiveSnipResultWork();
        snipResultSeq += 1;
        retranslateReqSeq += 1;
        cachedSnipSession = null;
        snipResultWindow = null;
        forceCursorResync();
        promoteAboveTaskbar();
      }
    });
  }

  async function retranslateSnipResult(payload) {
    const win = snipResultWindow;
    if (!win || win.isDestroyed()) {
      return { ok: false, reason: 'no_window' };
    }
    const rawTarget = payload && typeof payload === 'object' ? payload.targetLang : payload;
    const targetLang = normalizeSnipTargetLang(rawTarget, '', true);
    if (!targetLang || !SUPPORTED_SNIP_TARGET_LANGS.has(targetLang)) {
      return { ok: false, reason: 'invalid_target' };
    }
    const clientReqSeq =
      payload && typeof payload === 'object' && Number.isInteger(payload.requestSeq) && payload.requestSeq > 0
        ? payload.requestSeq
        : 0;

    if (
      !cachedSnipSession ||
      cachedSnipSession.winSeq !== snipResultSeq ||
      !cachedSnipSession.ocrText
    ) {
      return { ok: false, reason: 'no_cached_ocr', targetLang, requestSeq: clientReqSeq };
    }

    const ocrText = cachedSnipSession.ocrText;
    const ocrTag = getOcrTagLabel();

    abortActiveSnipResultWork();
    const myWinSeq = snipResultSeq;
    const myRetranslateSeq = ++retranslateReqSeq;
    const abortCtrl = new AbortController();
    activeSnipResultAbort = abortCtrl;

    const isStale = () =>
      myWinSeq !== snipResultSeq ||
      myRetranslateSeq !== retranslateReqSeq ||
      win !== snipResultWindow ||
      win.isDestroyed() ||
      abortCtrl.signal.aborted;

    try {
      // Short-circuit offline-safe same-language retranslation for EN/JA (Chinese variants may still convert Trad<->Simp)
      if ((targetLang === 'en' || targetLang === 'ja') && isAlreadyTargetLanguage(ocrText, targetLang)) {
        win.webContents.send('snip-res:update', {
          targetLang,
          ocrText,
          translatedText: ocrText,
          detectedLang: targetLang,
          ocrError: '',
          loading: false,
          mode: 'ocr_only',
          requestSeq: clientReqSeq,
          badge: t('snip.main.badgeOcrOnly', { ocrTag }),
          resultKey: '',
          resultVars: null,
          resultText: ocrText,
        });
        return { ok: true, targetLang, requestSeq: clientReqSeq };
      }

      win.webContents.send('snip-res:update', {
        targetLang,
        ocrText,
        ocrError: '',
        loading: true,
        mode: 'translating',
        requestSeq: clientReqSeq,
        statusKey: 'snip.main.statusTranslating',
        statusVars: { targetLang },
        statusText: t('snip.main.statusTranslating'),
      });

      const tr = await translateTextFree(ocrText, abortCtrl.signal, targetLang);
      if (isStale()) {
        return { ok: false, stale: true, targetLang, requestSeq: clientReqSeq };
      }
      sendTranslationOutcome(win, { ocrText, targetLang, ocrTag, tr, requestSeq: clientReqSeq });
      return {
        ok: Boolean(tr && tr.ok && tr.translated),
        targetLang,
        requestSeq: clientReqSeq,
      };
    } finally {
      if (activeSnipResultAbort === abortCtrl) {
        activeSnipResultAbort = null;
      }
    }
  }

  return {
    getSnipWindow: () => snipWindow,
    getSnipResultWindow: () => snipResultWindow,
    getCachedOcrText: () => (cachedSnipSession ? cachedSnipSession.ocrText : ''),
    isSnipOverlayActive,
    destroySnipWindow,
    abortActiveSnipResultWork,
    destroySnipResultWindow,
    cleanupTempFiles,
    runWindowsNativeOcr,
    translateTextFree,
    startScreenSnip,
    showSnipResultWindow,
    retranslateSnipResult,
  };
}

module.exports = {
  SUPPORTED_SNIP_TARGET_LANGS,
  getSnipTargetLang,
  normalizeSnipTargetLang,
  isAlreadyTargetLanguage,
  computeSnipOverlayBounds,
  computeSnipResultBounds,
  createSnipService,
};
