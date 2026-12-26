'use strict';

const fs = require('fs');
const path = require('path');
const { UNSAFE_KEYS, interpolate } = require('./utils');

const SUPPORTED_LOCALES = Object.freeze(['zh-HK', 'zh-CN', 'en']);
const VALID_SETTINGS = Object.freeze(['auto', 'zh-HK', 'zh-CN', 'en']);
const SETTING_CANONICAL_MAP = Object.freeze({
  auto: 'auto',
  'zh-hk': 'zh-HK',
  'zh-cn': 'zh-CN',
  en: 'en',
});
const FALLBACK_LOCALE = 'zh-HK';

/**
 * Case-insensitive normalization for persisted or IPC language settings
 * (e.g. "zh-hk", "ZH_CN", "EN", "AUTO" -> canonical value; unknown -> "auto").
 */
function normalizeLanguageSetting(raw) {
  if (typeof raw !== 'string') return 'auto';
  const key = raw.trim().toLowerCase().replace(/_/g, '-');
  return Object.prototype.hasOwnProperty.call(SETTING_CANONICAL_MAP, key)
    ? SETTING_CANONICAL_MAP[key]
    : 'auto';
}

/**
 * Resolve effective locale from user setting and OS/Electron locale.
 * auto mapping:
 *   zh-HK / zh-TW / zh-MO / zh-Hant -> zh-HK
 *   zh-CN / zh-SG / zh-MY / zh-Hans -> zh-CN
 *   bare "zh" (or other zh-*)       -> zh-HK (FALLBACK_LOCALE)
 *   everything else                 -> en
 */
function resolveLocale(setting, systemLocale) {
  const normalized = normalizeLanguageSetting(setting);
  if (normalized !== 'auto') return normalized;

  const sys = String(systemLocale || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');

  if (/^zh-(?:hk|tw|mo|hant)(?:-|$)/i.test(sys)) {
    return 'zh-HK';
  }
  if (/^zh-(?:cn|sg|my|hans)(?:-|$)/i.test(sys)) {
    return 'zh-CN';
  }
  if (sys === 'zh' || sys.startsWith('zh-')) {
    return FALLBACK_LOCALE;
  }
  return 'en';
}

function lookupMessage(dict, key) {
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

function loadLocaleDict(localesDir, locale) {
  const filePath = path.join(localesDir, `${locale}.json`);
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    console.warn(`[ChibiPet][i18n] Failed to load locale "${locale}" from ${filePath}:`, err.message);
    return {};
  }
}

function createI18n(options = {}) {
  const localesDir = options.localesDir || path.resolve(__dirname, '..', '..', 'locales');
  const getSystemLocale =
    typeof options.getSystemLocale === 'function' ? options.getSystemLocale : () => 'en';

  const dicts = {};
  for (const loc of SUPPORTED_LOCALES) {
    dicts[loc] = loadLocaleDict(localesDir, loc);
  }

  let currentSetting = 'auto';
  let currentLocale = resolveLocale(currentSetting, getSystemLocale());

  function setLanguage(setting) {
    currentSetting = normalizeLanguageSetting(setting);
    currentLocale = resolveLocale(currentSetting, getSystemLocale());
    return getState();
  }

  /**
   * Re-evaluate effective locale against getSystemLocale() (useful when OS locale
   * changes at runtime while setting === 'auto', or in unit tests).
   */
  function refreshSystemLocale() {
    currentLocale = resolveLocale(currentSetting, getSystemLocale());
    return getState();
  }

  function t(key, vars) {
    const k = typeof key === 'string' ? key : String(key || '');
    if (!k) return '';
    const primary = lookupMessage(dicts[currentLocale], k);
    if (primary !== null) return interpolate(primary, vars);
    if (currentLocale !== FALLBACK_LOCALE) {
      const fallback = lookupMessage(dicts[FALLBACK_LOCALE], k);
      if (fallback !== null) return interpolate(fallback, vars);
    }
    return k;
  }

  function getState() {
    return {
      setting: currentSetting,
      locale: currentLocale,
      dict: dicts[currentLocale] || {},
      fallbackDict: dicts[FALLBACK_LOCALE] || {},
    };
  }

  return {
    t,
    setLanguage,
    refreshSystemLocale,
    getState,
    getSetting: () => currentSetting,
    getLocale: () => currentLocale,
  };
}

module.exports = {
  SUPPORTED_LOCALES,
  VALID_SETTINGS,
  FALLBACK_LOCALE,
  normalizeLanguageSetting,
  resolveLocale,
  lookupMessage,
  interpolate,
  createI18n,
};
