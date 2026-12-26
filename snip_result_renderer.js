(() => {
  'use strict';

  const api = window.snipResultAPI || null;
  const i18n = window.ChibiI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : String(key || ''));

  const modeTitle = document.getElementById('mode-title');
  const targetLangSel = document.getElementById('target-lang-sel');
  const thumbEl = document.getElementById('thumb');
  const srcTextEl = document.getElementById('src-text');
  const resultEl = document.getElementById('result-text');
  const btnCopy = document.getElementById('btn-copy');
  const copyLabel = document.getElementById('copy-label');
  const btnAskAi = document.getElementById('btn-ask-ai');
  const btnResnip = document.getElementById('btn-resnip');
  const btnClose = document.getElementById('btn-close');

  const SAFE_DATA_IMG_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
  const TITLE_MODE = Object.freeze({
    LOADING: 'loading',
    TRANSLATING: 'translating',
    OCR_ONLY: 'ocr_only',
    TRANSLATE_LANG: 'translate_lang',
    TRANSLATE_DEFAULT: 'translate_default',
    CUSTOM: 'custom',
  });
  const KNOWN_LANG_CODES = new Set(['en', 'ja', 'ko', 'fr', 'de', 'es', 'ru', 'zh']);
  const SUPPORTED_TARGET_LANGS = new Set(['zh-TW', 'zh-CN', 'en', 'ja']);
  const OCR_ERROR_CODE_KEYS = Object.freeze({
    no_ocr_language_pack: 'platform.ocrErrNoLangPack',
    image_not_found: 'platform.ocrErrImageNotFound',
    read_failed: 'platform.ocrErrDarwinReadFailed',
    vision_failed: 'platform.ocrErrDarwinVisionFailed',
  });

  let currentData = { imageDataUrl: '', ocrText: '', translatedText: '', targetLang: '' };
  let isLoading = true;
  let isCopiedFeedback = false;
  let copyResetTimer = null;
  let retranslateSeq = 0;
  let i18nHydrated = false;
  let initialUpdateReceived = false;
  let titleState = { mode: TITLE_MODE.LOADING, langCode: '', targetLang: '', customText: '' };
  let srcDisplay = { kind: 'initial', text: '', key: '', vars: null, fallback: '', errorCode: '' };
  let resultDisplay = { kind: 'initial', text: '', key: '', vars: null, fallback: '' };

  function applyResultTheme(themePayload, customCfg) {
    if (!window.ChibiTheme) return;
    const rootEl = document.documentElement;
    window.ChibiTheme.applyPayload(rootEl, themePayload, customCfg);
    if (rootEl.dataset.theme === 'custom' && typeof window.ChibiTheme.isDarkCustomTheme === 'function') {
      const cfg =
        customCfg ||
        (themePayload && typeof themePayload === 'object' ? themePayload.customTheme : null);
      rootEl.style.colorScheme = window.ChibiTheme.isDarkCustomTheme(cfg) ? 'dark' : 'light';
    } else {
      rootEl.style.removeProperty('color-scheme');
    }
  }

  function maybeMarkPrehydrateReady() {
    if (i18nHydrated && initialUpdateReceived && i18n && typeof i18n.markReady === 'function') {
      i18n.markReady();
    }
  }

  function isSafeImageDataUrl(url) {
    return typeof url === 'string' && SAFE_DATA_IMG_RE.test(url.trim());
  }

  function tryT(key, vars) {
    if (!key || !i18n) return '';
    const out = i18n.t(key, vars);
    return out && out !== key ? out : '';
  }

  function normalizeLangCode(raw) {
    const m = String(raw || '').trim().toLowerCase().match(/^([a-z]{2})(?:-[a-z0-9]+)?$/);
    return m ? m[1] : '';
  }

  function normalizeLangVariant(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    if (s === 'zh-cn' || s.startsWith('zh-hans')) return 'zh-CN';
    if (s === 'zh-tw' || s === 'zh-hk' || s.startsWith('zh-hant')) return 'zh-TW';
    return normalizeLangCode(s);
  }

  function normalizeTargetLang(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const low = s.toLowerCase();
    if (low === 'zh-cn' || low.startsWith('zh-hans')) return 'zh-CN';
    if (low === 'zh-tw' || low === 'zh-hk' || low.startsWith('zh-hant')) return 'zh-TW';
    if (low === 'en' || low.startsWith('en-')) return 'en';
    if (low === 'ja' || low === 'jp' || low.startsWith('ja-')) return 'ja';
    const base = normalizeLangCode(low);
    return base || s;
  }

  function inferDefaultTargetLang() {
    const loc = String((i18n && typeof i18n.getLocale === 'function' && i18n.getLocale()) || '')
      .trim()
      .toLowerCase();
    if (loc === 'zh-cn' || loc.startsWith('zh-hans')) return 'zh-CN';
    if (loc === 'en' || loc.startsWith('en-')) return 'en';
    return 'zh-TW';
  }

  function formatLangLabel(code) {
    const base = normalizeLangCode(code);
    if (!base) return '';
    if (KNOWN_LANG_CODES.has(base)) {
      return tryT(`snip.result.lang.${base}`) || base.toUpperCase();
    }
    return base.toUpperCase();
  }

  function formatTargetLangLabel(targetLang) {
    const norm = normalizeTargetLang(targetLang) || inferDefaultTargetLang();
    const low = norm.toLowerCase();
    const uiLoc = String((i18n && typeof i18n.getLocale === 'function' && i18n.getLocale()) || '')
      .trim()
      .toLowerCase();

    if (low === 'zh-tw' || low === 'zh-hk' || low === 'zh-hant') {
      const specific = tryT('snip.result.lang.zhTW') || tryT('snip.result.lang.zhHant');
      if (specific) return specific;
      if (uiLoc === 'zh-hk' || uiLoc.startsWith('zh-hant')) {
        return tryT('control.language.zhHK') || formatLangLabel('zh');
      }
      return formatLangLabel('zh');
    }

    if (low === 'zh-cn' || low === 'zh-hans') {
      const specific = tryT('snip.result.lang.zhCN') || tryT('snip.result.lang.zhHans');
      if (specific) return specific;
      if (uiLoc === 'zh-cn' || uiLoc.startsWith('zh-hans')) {
        return tryT('control.language.zhCN') || formatLangLabel('zh');
      }
      return formatLangLabel('zh');
    }

    return formatLangLabel(norm) || norm.toUpperCase();
  }

  function resolveLocalizedEntry(entry) {
    if (!entry) return '';
    if (entry.kind === 'i18n' && entry.key) {
      let vars = entry.vars && typeof entry.vars === 'object' ? entry.vars : undefined;
      if (vars && vars.targetLang && !vars.target) {
        vars = { ...vars, target: formatTargetLangLabel(vars.targetLang) };
      }
      const out = tryT(entry.key, vars);
      if (out) return out;
      if (entry.fallback) return entry.fallback;
      return t(entry.key, vars);
    }
    return entry.text || '';
  }

  function resolveOcrErrorText(errorCode, fallbackError) {
    const key = errorCode && OCR_ERROR_CODE_KEYS[errorCode];
    const localized = key ? tryT(key) : '';
    return localized || String(fallbackError || '');
  }

  function resolveTitleState(d) {
    const resolvedTarget = normalizeTargetLang(d.targetLang) || currentData.targetLang || '';
    const effectiveTarget = resolvedTarget || inferDefaultTargetLang();
    const targetBase = normalizeLangCode(effectiveTarget);

    if (
      d.mode === TITLE_MODE.OCR_ONLY ||
      d.mode === TITLE_MODE.LOADING ||
      d.mode === TITLE_MODE.TRANSLATING ||
      d.mode === TITLE_MODE.TRANSLATE_DEFAULT
    ) {
      return { mode: d.mode, langCode: '', targetLang: resolvedTarget, customText: '' };
    }

    const explicitVariant = normalizeLangVariant(d.detectedLang);
    const explicitLang = normalizeLangCode(d.detectedLang);
    if (explicitLang) {
      const targetVariant = normalizeLangVariant(effectiveTarget);
      const isSameScript =
        Boolean(targetVariant) &&
        (explicitVariant === targetVariant || (explicitLang === targetBase && explicitLang !== 'zh'));
      if (isSameScript) {
        return { mode: TITLE_MODE.OCR_ONLY, langCode: '', targetLang: resolvedTarget, customText: '' };
      }
      return {
        mode: TITLE_MODE.TRANSLATE_LANG,
        langCode: explicitLang === 'zh' && targetBase === 'zh' ? explicitVariant : explicitLang,
        targetLang: resolvedTarget,
        customText: '',
      };
    }

    const badgeStr = typeof d.badge === 'string' ? d.badge.trim() : '';
    if (badgeStr) {
      const langMatch = badgeStr.match(/\b([a-z]{2})(?:-[a-z0-9]+)?\s*→/i);
      if (langMatch) {
        const parsedLang = langMatch[1].toLowerCase();
        if (targetBase && parsedLang === targetBase) {
          return { mode: TITLE_MODE.OCR_ONLY, langCode: '', targetLang: resolvedTarget, customText: '' };
        }
        return {
          mode: TITLE_MODE.TRANSLATE_LANG,
          langCode: parsedLang,
          targetLang: resolvedTarget,
          customText: '',
        };
      }
    }

    if (d.loading === true) {
      return typeof d.ocrText === 'string' && d.ocrText.trim()
        ? { mode: TITLE_MODE.TRANSLATING, langCode: '', targetLang: resolvedTarget, customText: '' }
        : { mode: TITLE_MODE.LOADING, langCode: '', targetLang: resolvedTarget, customText: '' };
    }

    if (d.loading === false) {
      const hasOcr = typeof d.ocrText === 'string' && d.ocrText.length > 0;
      const hasTranslated = typeof d.translatedText === 'string' && d.translatedText.length > 0;
      const hasOcrError = typeof d.ocrError === 'string' && d.ocrError.trim().length > 0;
      if (
        hasOcrError ||
        !hasOcr ||
        (hasTranslated && d.translatedText === d.ocrText) ||
        /\bOCR\b/i.test(badgeStr)
      ) {
        return { mode: TITLE_MODE.OCR_ONLY, langCode: '', targetLang: resolvedTarget, customText: '' };
      }
      if (hasTranslated || badgeStr) {
        return { mode: TITLE_MODE.TRANSLATE_DEFAULT, langCode: '', targetLang: resolvedTarget, customText: '' };
      }
    }

    if (badgeStr) {
      if (/\bOCR\b/i.test(badgeStr)) {
        return { mode: TITLE_MODE.OCR_ONLY, langCode: '', targetLang: resolvedTarget, customText: '' };
      }
      return { mode: TITLE_MODE.CUSTOM, langCode: '', targetLang: resolvedTarget, customText: badgeStr };
    }

    return null;
  }

  function renderTitle() {
    if (!modeTitle) return;
    const st = titleState || { mode: TITLE_MODE.TRANSLATE_DEFAULT, langCode: '', targetLang: '', customText: '' };
    if (st.mode === TITLE_MODE.LOADING) {
      modeTitle.textContent = tryT('snip.result.titleLoading') || modeTitle.textContent;
    } else if (st.mode === TITLE_MODE.TRANSLATING) {
      modeTitle.textContent = tryT('snip.result.titleTranslating') || modeTitle.textContent;
    } else if (st.mode === TITLE_MODE.OCR_ONLY) {
      modeTitle.textContent = tryT('snip.result.titleOcrOnly') || modeTitle.textContent;
    } else if (st.mode === TITLE_MODE.TRANSLATE_LANG && st.langCode) {
      const targetLang = st.targetLang || currentData.targetLang || inferDefaultTargetLang();
      const targetVariant = normalizeLangVariant(targetLang);
      const targetBase = normalizeLangCode(targetLang);
      const srcVariant = normalizeLangVariant(st.langCode);
      const srcBase = normalizeLangCode(st.langCode);
      if (
        targetVariant &&
        (srcVariant === targetVariant || (srcBase === targetBase && srcBase !== 'zh'))
      ) {
        modeTitle.textContent = tryT('snip.result.titleOcrOnly') || modeTitle.textContent;
        return;
      }
      const source =
        srcVariant === 'zh-CN' || srcVariant === 'zh-TW'
          ? formatTargetLangLabel(srcVariant)
          : formatLangLabel(srcBase);
      const target = formatTargetLangLabel(targetLang);
      const probe = tryT('snip.result.titleLangPair', { source: '__SRC__', target: '__TGT__' });
      if (probe && probe.includes('__TGT__')) {
        modeTitle.textContent = t('snip.result.titleLangPair', { source, target });
      } else {
        modeTitle.textContent = `${source} → ${target}`;
      }
    } else if (st.mode === TITLE_MODE.CUSTOM && st.customText) {
      modeTitle.textContent = st.customText;
    } else {
      const targetLang = st.targetLang || currentData.targetLang;
      if (targetLang) {
        const target = formatTargetLangLabel(targetLang);
        const probe = tryT('snip.result.titleDefault', { target: '__TGT__' });
        if (probe && probe.includes('__TGT__')) {
          modeTitle.textContent = t('snip.result.titleDefault', { target });
        } else {
          const baseTitle = tryT('snip.result.windowTitle');
          modeTitle.textContent = baseTitle ? `${baseTitle} · ${target}` : t('snip.result.titleDefault');
        }
      } else {
        modeTitle.textContent = tryT('snip.result.titleDefault') || modeTitle.textContent;
      }
    }
  }

  function renderSrcDisplay() {
    if (!srcTextEl) return;
    srcTextEl.classList.toggle('is-error', srcDisplay.kind === 'ocr_error');
    if (srcDisplay.kind === 'ocr_text' || srcDisplay.kind === 'custom') {
      srcTextEl.textContent = srcDisplay.text;
    } else if (srcDisplay.kind === 'i18n') {
      srcTextEl.textContent = resolveLocalizedEntry(srcDisplay);
    } else if (srcDisplay.kind === 'ocr_error') {
      srcTextEl.textContent = resolveOcrErrorText(srcDisplay.errorCode, srcDisplay.text);
    } else if (srcDisplay.kind === 'no_text') {
      srcTextEl.textContent = tryT('snip.result.ocrNoText') || srcTextEl.textContent;
    } else {
      srcTextEl.textContent = tryT('snip.result.ocrLoadingInitial') || srcTextEl.textContent;
    }
  }

  function renderResultDisplay() {
    if (!resultEl) return;
    if (resultDisplay.kind === 'custom') {
      resultEl.textContent = resultDisplay.text;
    } else if (resultDisplay.kind === 'i18n') {
      resultEl.textContent = resolveLocalizedEntry(resultDisplay);
    } else if (resultDisplay.kind === 'loading_default') {
      resultEl.textContent = tryT('snip.result.resultLoadingDefault') || resultEl.textContent;
    } else if (resultDisplay.kind === 'empty_fallback') {
      resultEl.textContent = tryT('snip.result.resultEmptyFallback') || resultEl.textContent;
    } else {
      resultEl.textContent = tryT('snip.result.resultLoadingInitial') || resultEl.textContent;
    }
  }

  function renderCopyLabel() {
    if (!copyLabel) return;
    const key = isCopiedFeedback ? 'snip.result.copied' : 'snip.result.copy';
    copyLabel.textContent = tryT(key) || copyLabel.textContent;
  }

  function resetCopyFeedback() {
    if (copyResetTimer) {
      clearTimeout(copyResetTimer);
      copyResetTimer = null;
    }
    isCopiedFeedback = false;
    btnCopy.classList.remove('is-copied');
    renderCopyLabel();
  }

  function syncCopyButton() {
    const hasCopyable = Boolean(currentData.translatedText || currentData.ocrText);
    btnCopy.disabled = isLoading || !hasCopyable;
  }

  function syncTargetLangSelect() {
    if (!targetLangSel) return;
    const effective = normalizeTargetLang(currentData.targetLang) || inferDefaultTargetLang();
    if (SUPPORTED_TARGET_LANGS.has(effective) && targetLangSel.value !== effective) {
      targetLangSel.value = effective;
    }
    targetLangSel.disabled = !currentData.ocrText;
  }

  function applyOcrText(text) {
    currentData.ocrText = text;
    if (text) {
      srcDisplay = { kind: 'ocr_text', text, key: '', vars: null, fallback: '', errorCode: '' };
      thumbEl.classList.remove('is-visible');
    } else {
      srcDisplay = { kind: 'no_text', text: '', key: '', vars: null, fallback: '', errorCode: '' };
      if (currentData.imageDataUrl) thumbEl.classList.add('is-visible');
      else thumbEl.classList.remove('is-visible');
    }
    renderSrcDisplay();
  }

  function applyData(d) {
    if (!d || typeof d !== 'object') return;
    if (d.isNewCapture === true) {
      retranslateSeq = 0;
    } else if (retranslateSeq > 0) {
      const incomingSeq = Number.isInteger(d.requestSeq) ? d.requestSeq : 0;
      if (incomingSeq < retranslateSeq) return;
    }

    if (d.theme) applyResultTheme(d.theme, d.customTheme);

    if (typeof d.targetLang === 'string' && d.targetLang.trim()) {
      currentData.targetLang = normalizeTargetLang(d.targetLang);
    }

    if (Object.prototype.hasOwnProperty.call(d, 'imageDataUrl')) {
      if (isSafeImageDataUrl(d.imageDataUrl)) {
        currentData.imageDataUrl = d.imageDataUrl.trim();
        thumbEl.src = currentData.imageDataUrl;
      } else {
        currentData.imageDataUrl = '';
        thumbEl.removeAttribute('src');
        thumbEl.classList.remove('is-visible');
      }
    }

    const nextTitle = resolveTitleState(d);
    if (nextTitle) {
      titleState = nextTitle;
      renderTitle();
    }

    const statusKey = typeof d.statusKey === 'string' ? d.statusKey.trim() : '';
    const statusVars = d.statusVars && typeof d.statusVars === 'object' ? d.statusVars : null;
    const statusText = typeof d.statusText === 'string' ? d.statusText.trim() : '';
    const resultKey = typeof d.resultKey === 'string' ? d.resultKey.trim() : '';
    const resultVars = d.resultVars && typeof d.resultVars === 'object' ? d.resultVars : null;
    const resultText = typeof d.resultText === 'string' ? d.resultText : '';
    const ocrError = typeof d.ocrError === 'string' ? d.ocrError.trim() : '';
    const ocrErrorCode = typeof d.ocrErrorCode === 'string' ? d.ocrErrorCode.trim() : '';

    if (d.loading) {
      isLoading = true;
      currentData.translatedText = '';
      resetCopyFeedback();

      const hasNonEmptyOcr = typeof d.ocrText === 'string' && d.ocrText.trim().length > 0;
      if (hasNonEmptyOcr) {
        applyOcrText(d.ocrText);
        resultDisplay = statusKey
          ? { kind: 'i18n', key: statusKey, vars: statusVars, fallback: statusText, text: '' }
          : statusText
            ? { kind: 'custom', text: statusText, key: '', vars: null, fallback: '' }
            : { kind: 'loading_default', text: '', key: '', vars: null, fallback: '' };
      } else {
        currentData.ocrText = '';
        thumbEl.classList.remove('is-visible');
        if (d.mode === TITLE_MODE.TRANSLATING) {
          srcDisplay = { kind: 'initial', text: '', key: '', vars: null, fallback: '', errorCode: '' };
          resultDisplay = statusKey
            ? { kind: 'i18n', key: statusKey, vars: statusVars, fallback: statusText, text: '' }
            : statusText
              ? { kind: 'custom', text: statusText, key: '', vars: null, fallback: '' }
              : { kind: 'loading_default', text: '', key: '', vars: null, fallback: '' };
        } else {
          srcDisplay = statusKey
            ? { kind: 'i18n', key: statusKey, vars: statusVars, fallback: statusText, text: '', errorCode: '' }
            : statusText
              ? { kind: 'custom', text: statusText, key: '', vars: null, fallback: '', errorCode: '' }
              : { kind: 'initial', text: '', key: '', vars: null, fallback: '', errorCode: '' };
          resultDisplay = { kind: 'initial', text: '', key: '', vars: null, fallback: '' };
        }
        renderSrcDisplay();
      }
      resultEl.classList.add('is-loading');
      renderResultDisplay();
    } else {
      isLoading = false;
      resultEl.classList.remove('is-loading');

      if (ocrError) {
        currentData.ocrText = '';
        currentData.translatedText = '';
        srcDisplay = { kind: 'ocr_error', errorCode: ocrErrorCode, text: ocrError, key: '', vars: null, fallback: '' };
        if (currentData.imageDataUrl) thumbEl.classList.add('is-visible');
        else thumbEl.classList.remove('is-visible');
        renderSrcDisplay();

        resultDisplay = resultKey
          ? { kind: 'i18n', key: resultKey, vars: resultVars, fallback: resultText, text: '' }
          : { kind: 'empty_fallback', text: '', key: '', vars: null, fallback: '' };
        renderResultDisplay();
      } else {
        if (typeof d.ocrText === 'string') {
          applyOcrText(d.ocrText);
        }
        const nextTranslated =
          (typeof d.translatedText === 'string' ? d.translatedText : '') ||
          (typeof d.ocrText === 'string' ? d.ocrText : currentData.ocrText) ||
          '';
        currentData.translatedText = nextTranslated;

        if (resultKey) {
          resultDisplay = { kind: 'i18n', key: resultKey, vars: resultVars, fallback: resultText, text: '' };
        } else {
          const resolvedText = resultText || currentData.translatedText;
          resultDisplay = resolvedText
            ? { kind: 'custom', text: resolvedText, key: '', vars: null, fallback: '' }
            : { kind: 'empty_fallback', text: '', key: '', vars: null, fallback: '' };
        }
        renderResultDisplay();
      }
    }

    syncCopyButton();
    syncTargetLangSelect();
    if (!initialUpdateReceived) {
      initialUpdateReceived = true;
      maybeMarkPrehydrateReady();
    }
  }

  function refreshLocalizedDynamicUi() {
    if (thumbEl) thumbEl.alt = t('snip.result.thumbAlt');
    renderTitle();
    renderSrcDisplay();
    renderResultDisplay();
    renderCopyLabel();
    syncTargetLangSelect();
  }

  syncCopyButton();
  syncTargetLangSelect();

  if (targetLangSel) {
    targetLangSel.addEventListener('change', () => {
      if (!api || typeof api.retranslate !== 'function') return;
      if (!currentData.ocrText) {
        syncTargetLangSelect();
        return;
      }
      const nextTarget = normalizeTargetLang(targetLangSel.value);
      if (!SUPPORTED_TARGET_LANGS.has(nextTarget)) {
        syncTargetLangSelect();
        return;
      }
      const prevTarget = currentData.targetLang || inferDefaultTargetLang();
      const mySeq = ++retranslateSeq;
      currentData.targetLang = nextTarget;
      syncTargetLangSelect();
      api
        .retranslate({ targetLang: nextTarget, requestSeq: mySeq })
        .then((res) => {
          if (mySeq !== retranslateSeq) return;
          if (res && !res.ok && !res.stale && res.reason === 'no_cached_ocr') {
            currentData.targetLang = prevTarget;
            syncTargetLangSelect();
          }
        })
        .catch(() => {
          if (mySeq !== retranslateSeq) return;
          currentData.targetLang = prevTarget;
          syncTargetLangSelect();
        });
    });
  }

  btnCopy.addEventListener('click', () => {
    if (isLoading || btnCopy.disabled) return;
    const toCopy = currentData.translatedText || currentData.ocrText || '';
    if (!toCopy) return;
    if (api) api.copyText(toCopy);
    if (copyResetTimer) {
      clearTimeout(copyResetTimer);
      copyResetTimer = null;
    }
    isCopiedFeedback = true;
    btnCopy.classList.add('is-copied');
    renderCopyLabel();
    copyResetTimer = setTimeout(() => {
      copyResetTimer = null;
      isCopiedFeedback = false;
      btnCopy.classList.remove('is-copied');
      renderCopyLabel();
    }, 1400);
  });

  btnAskAi.addEventListener('click', () => {
    if (!api) return;
    api.askAi({
      imageDataUrl: currentData.imageDataUrl,
      ocrText: currentData.ocrText,
    });
  });

  btnResnip.addEventListener('click', () => api && api.resnip());
  btnClose.addEventListener('click', () => api && api.close());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && api) {
      if (targetLangSel && typeof targetLangSel.matches === 'function') {
        try {
          if (targetLangSel.matches(':open')) return;
        } catch (_) {}
      }
      api.close();
    }
  });

  const qcEnabled = Boolean(api && api.qcEnabled === true);
  if (qcEnabled) {
    window.__snipResultQC = { setMock: (d) => applyData(d) };
  }

  if (api) {
    const i18nReady = i18n
      ? i18n.init(api, () => refreshLocalizedDynamicUi(), { prehydrate: true, deferReady: true })
      : Promise.resolve();
    i18nReady.finally(() => {
      i18nHydrated = true;
      refreshLocalizedDynamicUi();
      maybeMarkPrehydrateReady();
    });
    api.onUpdate((d) => applyData(d));
    api.onThemeSync((payload) => applyResultTheme(payload));
  }
})();
