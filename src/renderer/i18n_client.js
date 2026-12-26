(() => {
  'use strict';

  const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const DEFAULT_PREHYDRATE_TIMEOUT_MS = 350;
  const listeners = new Set();

  let initialized = false;
  let unsubscribeIpc = null;
  let initListener = null;
  let changeEventSeq = 0;
  let initReqSeq = 0;
  let stateVersion = 0;

  let readyResolved = false;
  let readyResolveFn = null;
  let readySafetyTimer = null;
  let prehydrateHidden = false;
  const readyPromise = new Promise((resolve) => {
    readyResolveFn = resolve;
  });

  let state = {
    setting: 'auto',
    locale: 'zh-HK',
    dict: {},
    fallbackDict: {},
  };

  function hideForPrehydrate() {
    if (prehydrateHidden || readyResolved) return;
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.style) {
      document.documentElement.style.visibility = 'hidden';
      prehydrateHidden = true;
    }
  }

  function revealAfterPrehydrate() {
    if (!prehydrateHidden) return;
    prehydrateHidden = false;
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.style) {
      document.documentElement.style.visibility = '';
      // Flush style/layout synchronously so the first painted frame already reflects hydrated text
      try {
        void document.documentElement.offsetHeight;
      } catch (_) {}
    }
  }

  function markReady() {
    if (readySafetyTimer) {
      clearTimeout(readySafetyTimer);
      readySafetyTimer = null;
    }
    revealAfterPrehydrate();
    if (!readyResolved) {
      readyResolved = true;
      if (readyResolveFn) readyResolveFn(true);
    }
    return true;
  }

  function whenReady(timeoutMs = 400) {
    if (readyResolved) {
      revealAfterPrehydrate();
      return Promise.resolve(true);
    }
    const safeMs = Math.max(50, Math.min(2000, Number(timeoutMs) || 400));
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!ok) revealAfterPrehydrate();
        resolve(Boolean(ok));
      };
      const timer = setTimeout(() => finish(false), safeMs);
      readyPromise.then(() => finish(true));
    });
  }

  function isPlainDictEqual(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
      const k = keysA[i];
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      const va = a[k];
      const vb = b[k];
      if (va === vb) continue;
      if (
        va &&
        vb &&
        typeof va === 'object' &&
        typeof vb === 'object' &&
        !Array.isArray(va) &&
        !Array.isArray(vb)
      ) {
        if (!isPlainDictEqual(va, vb)) return false;
      } else {
        return false;
      }
    }
    return true;
  }

  function lookup(dict, key) {
    if (!dict || typeof dict !== 'object' || typeof key !== 'string' || !key) {
      return null;
    }
    if (Object.prototype.hasOwnProperty.call(dict, key) && typeof dict[key] === 'string') {
      return dict[key];
    }
    const parts = key.split('.');
    let cur = dict;
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      if (!seg || UNSAFE_KEYS.has(seg)) return null;
      if (!cur || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, seg)) {
        return null;
      }
      cur = cur[seg];
    }
    return typeof cur === 'string' ? cur : null;
  }

  function interpolate(template, vars) {
    if (typeof template !== 'string') return '';
    if (!vars || typeof vars !== 'object') return template;
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
      if (
        !UNSAFE_KEYS.has(name) &&
        Object.prototype.hasOwnProperty.call(vars, name) &&
        vars[name] !== undefined &&
        vars[name] !== null
      ) {
        return String(vars[name]);
      }
      return match;
    });
  }

  /**
   * Translate key with fallback order: current locale -> zh-HK -> key itself.
   * Never returns undefined.
   */
  function t(key, vars) {
    const k = typeof key === 'string' ? key : String(key || '');
    if (!k) return '';
    const primary = lookup(state.dict, k);
    if (primary !== null) return interpolate(primary, vars);
    const fallback = lookup(state.fallbackDict, k);
    if (fallback !== null) return interpolate(fallback, vars);
    return k;
  }

  function applyElement(el) {
    if (!el || typeof el.getAttribute !== 'function') return;
    const textKey = el.getAttribute('data-i18n');
    if (textKey) {
      el.textContent = t(textKey);
    }
    const titleKey = el.getAttribute('data-i18n-title');
    if (titleKey) {
      el.setAttribute('title', t(titleKey));
    }
    const phKey = el.getAttribute('data-i18n-placeholder');
    if (phKey) {
      el.setAttribute('placeholder', t(phKey));
    }
    const ariaKey = el.getAttribute('data-i18n-aria-label');
    if (ariaKey) {
      el.setAttribute('aria-label', t(ariaKey));
    }
    const altKey = el.getAttribute('data-i18n-alt');
    if (altKey) {
      el.setAttribute('alt', t(altKey));
    }
  }

  /**
   * Apply translations safely using only textContent and setAttribute (never innerHTML).
   */
  function applyI18n(root) {
    const target = root || document;
    if (!target) return;
    if (target.nodeType === 1) {
      applyElement(target);
    }
    if (typeof target.querySelectorAll !== 'function') return;
    const nodes = target.querySelectorAll(
      '[data-i18n], [data-i18n-title], [data-i18n-placeholder], [data-i18n-aria-label], [data-i18n-alt]'
    );
    for (let i = 0; i < nodes.length; i++) {
      applyElement(nodes[i]);
    }
  }

  function syncDocumentLang(locale) {
    if (typeof document !== 'undefined' && document.documentElement && locale) {
      document.documentElement.lang = String(locale);
    }
  }

  function setState(next, options) {
    if (!next || typeof next !== 'object') return getState();
    const nextSetting = typeof next.setting === 'string' ? next.setting : state.setting;
    const nextLocale = typeof next.locale === 'string' ? next.locale : state.locale;
    const nextDict = next.dict && typeof next.dict === 'object' ? next.dict : state.dict;
    const nextFallbackDict =
      next.fallbackDict && typeof next.fallbackDict === 'object'
        ? next.fallbackDict
        : state.fallbackDict;

    const force = Boolean(options && options.force === true);
    const sameLocaleAndDict =
      initialized &&
      nextLocale === state.locale &&
      isPlainDictEqual(nextDict, state.dict) &&
      isPlainDictEqual(nextFallbackDict, state.fallbackDict);
    const sameAll = sameLocaleAndDict && nextSetting === state.setting;

    if (sameAll && !force) {
      return getState();
    }

    state = {
      setting: nextSetting,
      locale: nextLocale,
      dict: nextDict,
      fallbackDict: nextFallbackDict,
    };
    initialized = true;
    stateVersion += 1;
    syncDocumentLang(state.locale);

    if ((!sameLocaleAndDict || force) && (!options || options.apply !== false)) {
      applyI18n(document);
    }
    const snap = getState();
    listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch (_) {}
    });
    return snap;
  }

  function getState() {
    return {
      setting: state.setting,
      locale: state.locale,
    };
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function init(bridgeApi, onChangeCb, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const prehydrate = Boolean(opts.prehydrate);
    const deferReady = Boolean(opts.deferReady);
    const hasBridgeGetter = Boolean(bridgeApi && typeof bridgeApi.getI18nState === 'function');

    if (prehydrate && hasBridgeGetter && !readyResolved) {
      hideForPrehydrate();
      if (!readySafetyTimer) {
        const fallbackMs = Math.max(50, Math.min(2000, Number(opts.fallbackTimeoutMs) || DEFAULT_PREHYDRATE_TIMEOUT_MS));
        readySafetyTimer = setTimeout(() => {
          readySafetyTimer = null;
          markReady();
        }, fallbackMs);
      }
    }

    if (initListener) {
      listeners.delete(initListener);
      initListener = null;
    }
    if (typeof onChangeCb === 'function') {
      initListener = onChangeCb;
      listeners.add(onChangeCb);
    }
    if (typeof unsubscribeIpc === 'function') {
      try {
        unsubscribeIpc();
      } catch (_) {}
      unsubscribeIpc = null;
    }
    if (bridgeApi && typeof bridgeApi.onI18nChanged === 'function') {
      const unsub = bridgeApi.onI18nChanged((payload) => {
        changeEventSeq += 1;
        setState(payload);
      });
      if (typeof unsub === 'function') {
        unsubscribeIpc = unsub;
      }
    }
    if (hasBridgeGetter) {
      const myInitSeq = ++initReqSeq;
      const seqAtStart = changeEventSeq;
      const versionAtStart = stateVersion;
      return bridgeApi
        .getI18nState()
        .then((payload) => {
          if (
            myInitSeq !== initReqSeq ||
            changeEventSeq !== seqAtStart ||
            stateVersion !== versionAtStart
          ) {
            return getState();
          }
          if (payload) setState(payload);
          return getState();
        })
        .catch(() => getState())
        .finally(() => {
          if (myInitSeq === initReqSeq && !deferReady) {
            markReady();
          }
        });
    }
    markReady();
    return Promise.resolve(getState());
  }

  window.ChibiI18n = {
    t,
    applyI18n,
    setState,
    getState,
    getLocale: () => state.locale,
    getSetting: () => state.setting,
    isHydrated: () => initialized,
    isReady: () => readyResolved,
    markReady,
    whenReady,
    onChange,
    init,
  };
})();
