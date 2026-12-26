(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiAiSettings = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, () => {
  'use strict';

  const DEFAULT_MAX_PERSONA_LEN = 4000;

  function getPresetsSource(presetsMod) {
    if (presetsMod) return presetsMod;
    if (typeof window !== 'undefined' && window.ChibiPresets) return window.ChibiPresets;
    return null;
  }

  /**
   * Returns localized AI provider presets from ChibiPresets.
   * @param {any} [presetsMod]
   * @param {any} [i18n]
   */
  function getProviderPresetsSafe(presetsMod, i18n) {
    const src = getPresetsSource(presetsMod);
    if (src && typeof src.getProviderPresets === 'function') {
      return src.getProviderPresets(i18n);
    }
    return (src && src.PROVIDER_PRESETS) || {};
  }

  /**
   * Returns localized AI persona presets from ChibiPresets.
   * @param {any} [presetsMod]
   * @param {any} [i18n]
   */
  function getPersonaPresetsSafe(presetsMod, i18n) {
    const src = getPresetsSource(presetsMod);
    if (src && typeof src.getPersonaPresets === 'function') {
      return src.getPersonaPresets(i18n);
    }
    return (src && src.PERSONA_PRESETS) || {};
  }

  /**
   * Detects whether `text` matches a built-in persona preset across locales.
   * @param {string} text
   * @param {any} [presetsMod]
   * @param {any} [i18n]
   * @returns {string}
   */
  function detectPersonaPreset(text, presetsMod, i18n) {
    const src = getPresetsSource(presetsMod);
    if (src && typeof src.matchBuiltInPersonaPreset === 'function') {
      return src.matchBuiltInPersonaPreset(text) || 'custom';
    }
    const trimmed = String(text || '').trim();
    for (const [k, v] of Object.entries(getPersonaPresetsSafe(src, i18n))) {
      if (v && typeof v.text === 'string' && v.text.trim() === trimmed) return k;
    }
    return 'custom';
  }

  /**
   * Updates `<option>` labels and titles of an AI provider `<select>` element in place.
   * @param {HTMLSelectElement | null} selectEl
   * @param {any} [presetsMod]
   * @param {any} [i18n]
   */
  function syncProviderSelectLabels(selectEl, presetsMod, i18n) {
    if (!selectEl) return;
    const providers = getProviderPresetsSafe(presetsMod, i18n);
    for (const opt of Array.from(selectEl.options || [])) {
      const p = providers[opt.value];
      if (!p) continue;
      if (p.label) opt.textContent = p.label;
      if (p.hint) opt.title = p.hint;
    }
    const curProvider = providers[selectEl.value];
    selectEl.title = (curProvider && curProvider.hint) || '';
  }

  /**
   * When the persona textarea is not dirty and matches a built-in preset, refreshes it
   * to the active locale's wording and updates the character counter.
   * @param {HTMLTextAreaElement | null} textareaEl
   * @param {HTMLElement | null} countEl
   * @param {{ dirty?: boolean, presetsMod?: any, i18n?: any, maxLen?: number }} [opts]
   * @returns {string | null} Matched preset key when refreshed, otherwise null.
   */
  function syncBuiltInPersonaInput(textareaEl, countEl, opts = {}) {
    if (!textareaEl || opts.dirty) return null;
    const src = getPresetsSource(opts.presetsMod);
    const matched =
      src && typeof src.matchBuiltInPersonaPreset === 'function'
        ? src.matchBuiltInPersonaPreset(textareaEl.value)
        : null;
    if (!matched) return null;
    const personas = getPersonaPresetsSafe(src, opts.i18n);
    if (!personas[matched] || !personas[matched].text) return null;
    const maxLen = Number(opts.maxLen) || (src && src.MAX_PERSONA_LEN) || DEFAULT_MAX_PERSONA_LEN;
    textareaEl.value = personas[matched].text;
    if (countEl) {
      countEl.textContent = `${textareaEl.value.length} / ${maxLen}`;
    }
    return matched;
  }

  /**
   * Strips Electron's `Error invoking remote method '...':` wrapper from IPC errors.
   * @param {any} err
   * @param {string} [fallback]
   * @returns {string}
   */
  function cleanIpcError(err, fallback = '') {
    const raw = String((err && err.message) || err || '').trim();
    if (!raw) return fallback;
    return raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '') || fallback;
  }

  /**
   * Extracts a normalized lowercase URL origin (`https://host[:port]`), or empty string if invalid.
   * @param {string} rawUrl
   * @returns {string}
   */
  function getUrlOriginSafe(rawUrl) {
    let u = String(rawUrl || '').trim();
    if (!u || /[\x00-\x1f\x7f\s]/.test(u)) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) {
      if (!/^https?:\/\//i.test(u)) return '';
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^localhost:\d/i.test(u) && !/^127\./.test(u) && !/^\[::1\]:\d/i.test(u)) {
      return '';
    } else {
      u = 'https://' + u;
    }
    try {
      const parsed = new URL(u);
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) return '';
      if (parsed.username || parsed.password) return '';
      return parsed.origin.toLowerCase();
    } catch (_) {
      return '';
    }
  }

  /**
   * Builds a normalized AI config draft object from form values.
   * @param {Object} fields
   */
  function buildAiDraftConfig(fields) {
    const f = fields || {};
    const draft = {
      provider: String(f.provider || ''),
      baseUrl: String(f.baseUrl || '').trim(),
      model: String(f.model || '').trim(),
      apiKey: String(f.apiKey || '').trim() || undefined,
      personaPreset: String(f.personaPreset || 'custom'),
      persona: String(f.persona || ''),
      allowContext: Boolean(f.allowContext),
      allowTools: Boolean(f.allowTools),
      allowSystemTools: Boolean(f.allowSystemTools),
    };
    if (typeof f.useCharPersona === 'boolean') {
      draft.useCharPersona = f.useCharPersona;
    }
    return draft;
  }

  /**
   * Renders clickable model suggestion chips into `containerEl` (using safe `textContent`).
   * @param {HTMLElement | null} containerEl
   * @param {string[]} models
   * @param {{ maxCount?: number, chipClass?: string, onSelect?: (model: string) => void, doc?: Document }} [opts]
   */
  function renderModelChips(containerEl, models, opts = {}) {
    if (!containerEl) return;
    const doc = opts.doc || containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const maxCount = typeof opts.maxCount === 'number' && opts.maxCount > 0 ? opts.maxCount : 12;
    const chipClass = opts.chipClass || 'chip';
    containerEl.textContent = '';
    const list = Array.isArray(models) ? models.slice(0, maxCount) : [];
    for (const modelName of list) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = chipClass;
      btn.textContent = String(modelName);
      if (typeof opts.onSelect === 'function') {
        btn.addEventListener('click', () => opts.onSelect(String(modelName)));
      }
      containerEl.appendChild(btn);
    }
  }

  return {
    DEFAULT_MAX_PERSONA_LEN,
    getProviderPresetsSafe,
    getPersonaPresetsSafe,
    detectPersonaPreset,
    syncProviderSelectLabels,
    syncBuiltInPersonaInput,
    cleanIpcError,
    getUrlOriginSafe,
    buildAiDraftConfig,
    renderModelChips,
  };
});
