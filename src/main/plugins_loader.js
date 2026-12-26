// Modular Plugin Loader & Runtime for Chibi Desktop Pet Engine.
// Scans <root>/plugins/<id>/manifest.json (+ optional index.js) with zero core-code edits required.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const util = require('util');
const { URL } = require('url');
let Worker = null;
try {
  ({ Worker } = require('worker_threads'));
} catch (_) {
  Worker = null;
}
const { interpolate, isStrictSubpath } = require('./utils');

const PLUGIN_TIMEOUT_MS = 400;
const WORKER_HARD_TIMEOUT_GRACE_MS = 250;
const WORKER_RESOURCE_LIMITS = Object.freeze({
  maxOldGenerationSizeMb: 64,
  maxYoungGenerationSizeMb: 16,
  codeRangeSizeMb: 16,
});
const PLUGIN_WORKER_PATH = path.join(__dirname, 'plugin_worker.js');
const MAX_RENDER_FAILURES = 2;
const MAX_MANIFEST_BYTES = 256 * 1024;
const MAX_ENTRY_BYTES = 256 * 1024;
const MAX_PLUGIN_OUTPUT_CHARS = 64 * 1024;
const MAX_PLUGIN_URL_LEN = 2048;
const ALLOWED_PLUGIN_ACTION_TYPES = Object.freeze([
  'start_pomodoro',
  'open_chat',
  'add_todo',
  'celebrate',
]);
const ALLOWED_PLUGIN_ACTION_SET = new Set(ALLOWED_PLUGIN_ACTION_TYPES);
const ALLOWED_SCHEMA_TYPES = new Set(['text', 'textarea', 'date', 'number', 'url']);
const FORBIDDEN_SCHEMA_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FALLBACK_LOCALE = 'zh-HK';
const LOADER_ERR_SYM = Symbol('chibiLoaderErr');

let vmRejectionGuardInstalled = false;

const LOADER_FALLBACK_MESSAGES = Object.freeze({
  'plugins.loader.errExecFailed': '外掛執行失敗',
  'plugins.loader.errTimeout': '外掛執行逾時（超過 {ms}ms）',
  'plugins.loader.errInvalidManifest': 'manifest.json 格式錯誤',
  'plugins.loader.errInvalidEntryPath': '外掛入口檔案路徑無效',
  'plugins.loader.errEntryNotFound': '找不到外掛程式檔：{entry}',
  'plugins.loader.errEntryNotFile': '外掛入口不是有效檔案',
  'plugins.loader.errInitReturnInvalid': '外掛初始化回傳異常',
  'plugins.loader.errInitFailed': '外掛初始化失敗',
  'plugins.loader.errRenderReturnInvalid': '外掛渲染回傳格式異常',
  'plugins.loader.errRenderDataInvalid': '外掛渲染資料異常',
  'plugins.loader.errRenderError': '外掛渲染發生錯誤',
  'plugins.loader.errLoadFailed': '外掛載入失敗',
  'plugins.loader.errRenderFailed': '外掛渲染失敗',
  'plugins.loader.errSerializeFailed': '外掛輸出序列化失敗',
  'plugins.loader.errDuplicateInit': '重複初始化外掛',
});

const VM_ERR_SENTINELS = Object.freeze({
  __CHIBI_ERR_EXEC__: 'plugins.loader.errExecFailed',
  __CHIBI_ERR_SERIALIZE__: 'plugins.loader.errSerializeFailed',
  __CHIBI_ERR_DUP_INIT__: 'plugins.loader.errDuplicateInit',
});

function translateLoader(tFn, key, vars) {
  if (typeof tFn === 'function') {
    const out = tFn(key, vars);
    if (typeof out === 'string' && out && out !== key) return out;
  }
  const fb = LOADER_FALLBACK_MESSAGES[key];
  return fb ? interpolate(fb, vars) : key;
}

function resolveSortLocale(locale) {
  if (locale === 'zh-CN') return 'zh-Hans';
  if (locale === 'en') return 'en';
  return 'zh-Hant';
}

function sanitizeI18nKey(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().slice(0, 100);
  if (!cleaned || !/^[a-zA-Z0-9_.-]+$/.test(cleaned)) return '';
  const segs = cleaned.split('.');
  if (segs.some((s) => !s || FORBIDDEN_SCHEMA_KEYS.has(s))) return '';
  return cleaned;
}

function sanitizeManifestI18n(rawI18n) {
  if (!rawI18n || typeof rawI18n !== 'object' || Array.isArray(rawI18n)) return null;
  const out = {};
  for (const [loc, block] of Object.entries(rawI18n)) {
    if (!loc || FORBIDDEN_SCHEMA_KEYS.has(loc) || !/^[a-zA-Z0-9_-]{2,16}$/.test(loc)) continue;
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    const entry = {};
    if (typeof block.name === 'string' && block.name.trim()) {
      entry.name = block.name.trim().slice(0, 40);
    }
    if (typeof block.description === 'string' && block.description.trim()) {
      entry.description = block.description.trim().slice(0, 140);
    }
    if (block.fields && typeof block.fields === 'object' && !Array.isArray(block.fields)) {
      const fields = {};
      for (const [fkey, fval] of Object.entries(block.fields)) {
        if (!fkey || FORBIDDEN_SCHEMA_KEYS.has(fkey) || !fval || typeof fval !== 'object' || Array.isArray(fval)) continue;
        const cleanField = {};
        if (typeof fval.label === 'string' && fval.label.trim()) {
          cleanField.label = fval.label.trim().slice(0, 60);
        }
        if (typeof fval.placeholder === 'string' && fval.placeholder.trim()) {
          cleanField.placeholder = fval.placeholder.trim().slice(0, 80);
        }
        if (typeof fval.default === 'string') {
          cleanField.default = fval.default.slice(0, 2000);
        }
        if (Object.keys(cleanField).length > 0) fields[fkey] = cleanField;
      }
      if (Object.keys(fields).length > 0) entry.fields = fields;
    }
    if (Object.keys(entry).length > 0) out[loc] = entry;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function sanitizeErrorVars(vars) {
  if (!vars || typeof vars !== 'object' || util.types.isProxy(vars)) return null;
  const out = Object.create(null);
  let count = 0;
  for (const key of Object.keys(vars)) {
    if (count >= 16) break;
    if (!key || FORBIDDEN_SCHEMA_KEYS.has(key)) continue;
    const desc = Object.getOwnPropertyDescriptor(vars, key);
    if (!desc || !Object.prototype.hasOwnProperty.call(desc, 'value')) continue;
    const val = desc.value;
    if (typeof val === 'string') {
      out[key] = val.slice(0, 200);
      count++;
    } else if (typeof val === 'number' && Number.isFinite(val)) {
      out[key] = val;
      count++;
    } else if (typeof val === 'boolean') {
      out[key] = val;
      count++;
    }
  }
  return count > 0 ? out : null;
}

function makeLoaderError(tFn, key, vars) {
  const safeKey = typeof key === 'string' && key ? key : 'plugins.loader.errExecFailed';
  const safeVars = sanitizeErrorVars(vars);
  const err = new Error(translateLoader(tFn, safeKey, safeVars));
  Object.defineProperty(err, LOADER_ERR_SYM, {
    value: true,
    writable: false,
    configurable: false,
    enumerable: false,
  });
  err.i18nKey = safeKey;
  err.i18nVars = safeVars;
  return err;
}

function isHostLoaderError(err) {
  if (!err || typeof err !== 'object' || util.types.isProxy(err)) return false;
  if (!util.types.isNativeError(err)) return false;
  if (Object.getPrototypeOf(err) !== Error.prototype) return false;
  if (!(err instanceof Error)) return false;
  const symDesc = Object.getOwnPropertyDescriptor(err, LOADER_ERR_SYM);
  return Boolean(symDesc && Object.prototype.hasOwnProperty.call(symDesc, 'value') && symDesc.value === true);
}

function isHostPromise(p) {
  if (!p || typeof p !== 'object' || util.types.isProxy(p) || !util.types.isPromise(p)) return false;
  let cur = Object.getPrototypeOf(p);
  for (let depth = 0; depth < 8 && cur && typeof cur === 'object'; depth++) {
    if (util.types.isProxy(cur)) return false;
    if (cur === Promise.prototype) return true;
    cur = Object.getPrototypeOf(cur);
  }
  return false;
}

function ensureVmRejectionGuard() {
  if (vmRejectionGuardInstalled) return;
  vmRejectionGuardInstalled = true;
  process.on('unhandledRejection', (reason, promise) => {
    if (promise && util.types.isPromise(promise) && !isHostPromise(promise)) {
      const info = extractSafeErrorInfo(reason, 'plugins.loader.errExecFailed');
      const msg = formatErrorInfo(info, null);
      console.warn('[ChibiPlugins] Suppressed unhandled plugin Promise rejection:', msg);
      return;
    }
    if (process.listenerCount('unhandledRejection') <= 1) {
      setImmediate(() => {
        throw reason;
      });
    }
  });
}

function parseSafeHttpUrl(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s || s.length > MAX_PLUGIN_URL_LEN || /[\s\u0000-\u001f\u007f]/.test(s)) return '';
  try {
    const u = new URL(s);
    if (
      (u.protocol === 'https:' || u.protocol === 'http:') &&
      u.hostname &&
      !u.username &&
      !u.password &&
      u.href.length <= MAX_PLUGIN_URL_LEN
    ) {
      return u.href;
    }
  } catch (_) {}
  return '';
}

function safeCloneJson(val) {
  try {
    return JSON.parse(JSON.stringify(val || {}));
  } catch (_) {
    return {};
  }
}

function toJsStringLiteral(str) {
  return JSON.stringify(String(str))
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function isTimeoutError(err) {
  if (!err || typeof err !== 'object' || util.types.isProxy(err)) return false;
  if (!util.types.isNativeError(err)) return false;
  const codeDesc = Object.getOwnPropertyDescriptor(err, 'code');
  if (
    codeDesc &&
    Object.prototype.hasOwnProperty.call(codeDesc, 'value') &&
    codeDesc.value === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
  ) {
    return true;
  }
  const msgDesc = Object.getOwnPropertyDescriptor(err, 'message');
  if (
    msgDesc &&
    Object.prototype.hasOwnProperty.call(msgDesc, 'value') &&
    typeof msgDesc.value === 'string' &&
    /timed out/i.test(msgDesc.value)
  ) {
    return true;
  }
  return false;
}

function extractSafeErrorInfo(err, fallbackKey = 'plugins.loader.errExecFailed') {
  if (typeof err === 'string') {
    const s = err.trim();
    if (VM_ERR_SENTINELS[s]) return { key: VM_ERR_SENTINELS[s], vars: null };
    return s ? { raw: s.slice(0, 200) } : { key: fallbackKey, vars: null };
  }
  if (!err || typeof err !== 'object' || util.types.isProxy(err)) {
    return { key: fallbackKey, vars: null };
  }
  if (!util.types.isNativeError(err)) {
    return { key: fallbackKey, vars: null };
  }
  if (isHostLoaderError(err)) {
    const i18nKeyDesc = Object.getOwnPropertyDescriptor(err, 'i18nKey');
    if (
      i18nKeyDesc &&
      Object.prototype.hasOwnProperty.call(i18nKeyDesc, 'value') &&
      typeof i18nKeyDesc.value === 'string' &&
      i18nKeyDesc.value
    ) {
      const varsDesc = Object.getOwnPropertyDescriptor(err, 'i18nVars');
      const safeVars =
        varsDesc && Object.prototype.hasOwnProperty.call(varsDesc, 'value')
          ? sanitizeErrorVars(varsDesc.value)
          : null;
      return {
        key: i18nKeyDesc.value,
        vars: safeVars,
      };
    }
  }
  const codeDesc = Object.getOwnPropertyDescriptor(err, 'code');
  if (
    codeDesc &&
    Object.prototype.hasOwnProperty.call(codeDesc, 'value') &&
    codeDesc.value === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
  ) {
    return { key: 'plugins.loader.errTimeout', vars: { ms: PLUGIN_TIMEOUT_MS } };
  }
  const msgDesc = Object.getOwnPropertyDescriptor(err, 'message');
  if (
    msgDesc &&
    Object.prototype.hasOwnProperty.call(msgDesc, 'value') &&
    typeof msgDesc.value === 'string' &&
    msgDesc.value.trim()
  ) {
    const msg = msgDesc.value.trim();
    if (VM_ERR_SENTINELS[msg]) return { key: VM_ERR_SENTINELS[msg], vars: null };
    return { raw: msg.slice(0, 200) };
  }
  return { key: fallbackKey, vars: null };
}

function formatErrorInfo(info, tFn) {
  if (!info) return '';
  if (typeof info === 'string') return info;
  try {
    if (info.key) return translateLoader(tFn, info.key, sanitizeErrorVars(info.vars));
    return typeof info.raw === 'string' ? info.raw : '';
  } catch (_) {
    return LOADER_FALLBACK_MESSAGES['plugins.loader.errExecFailed'];
  }
}

function extractSafeErrorMessage(err, fallback = '外掛執行失敗', tFn = null) {
  const info = extractSafeErrorInfo(err, 'plugins.loader.errExecFailed');
  if (info.key === 'plugins.loader.errExecFailed' && !tFn && fallback) return fallback;
  return formatErrorInfo(info, tFn) || fallback;
}

function sanitizePluginId(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 42);
}

function sanitizeSettingsSchema(rawSchema) {
  if (!Array.isArray(rawSchema)) return [];
  const out = [];
  const seenKeys = new Set();
  for (const field of rawSchema) {
    if (out.length >= 8) break;
    if (!field || typeof field !== 'object' || Array.isArray(field)) continue;
    const key = String(field.key || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40);
    if (!key || FORBIDDEN_SCHEMA_KEYS.has(key) || seenKeys.has(key)) continue;
    seenKeys.add(key);

    const rawType = typeof field.type === 'string' ? field.type.trim().toLowerCase() : 'text';
    const type = ALLOWED_SCHEMA_TYPES.has(rawType) ? rawType : 'text';
    const label = String(field.label || key).trim().slice(0, 60) || key;
    const defVal =
      field.default !== undefined && field.default !== null
        ? String(field.default).slice(0, 2000)
        : '';
    const placeholder =
      typeof field.placeholder === 'string' ? field.placeholder.trim().slice(0, 80) : '';

    const cleanField = { key, label, type, default: defVal };
    if (placeholder) cleanField.placeholder = placeholder;
    const labelKey = sanitizeI18nKey(field.labelKey);
    const placeholderKey = sanitizeI18nKey(field.placeholderKey);
    const defaultKey = sanitizeI18nKey(field.defaultKey);
    if (labelKey) cleanField.labelKey = labelKey;
    if (placeholderKey) cleanField.placeholderKey = placeholderKey;
    if (defaultKey) cleanField.defaultKey = defaultKey;
    out.push(cleanField);
  }
  return out;
}

function buildDefaultConfig(schema) {
  const out = {};
  if (!Array.isArray(schema)) return out;
  for (const field of schema) {
    if (!field || !field.key || FORBIDDEN_SCHEMA_KEYS.has(field.key)) continue;
    out[field.key] = field.default !== undefined ? field.default : '';
  }
  return out;
}

function sanitizeControlText(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizePluginAction(raw, { requireLabel = true } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const label = sanitizeControlText(raw.label, 24);
  if (requireLabel && !label) return null;

  const rawAction =
    typeof raw.action === 'string' && raw.action.trim()
      ? raw.action.trim().toLowerCase()
      : typeof raw.type === 'string' && raw.type.trim()
        ? raw.type.trim().toLowerCase()
        : '';

  if (rawAction && rawAction !== 'open_url') {
    if (!ALLOWED_PLUGIN_ACTION_SET.has(rawAction)) return null;
    const srcPayload =
      raw.payload && typeof raw.payload === 'object' && !Array.isArray(raw.payload)
        ? raw.payload
        : raw.args && typeof raw.args === 'object' && !Array.isArray(raw.args)
          ? raw.args
          : raw;

    let payload = {};
    if (rawAction === 'start_pomodoro') {
      const mode = srcPayload.mode === 'break' ? 'break' : 'focus';
      const maxMin = mode === 'break' ? 30 : 120;
      const defMin = mode === 'break' ? 5 : 25;
      const rawMin = Number(srcPayload.minutes);
      const minutes = Number.isFinite(rawMin) && rawMin > 0 ? Math.max(1, Math.min(maxMin, Math.round(rawMin))) : defMin;
      payload = { mode, minutes };
    } else if (rawAction === 'open_chat') {
      const tab = srcPayload.tab === 'settings' ? 'settings' : 'chat';
      payload = { tab };
    } else if (rawAction === 'add_todo') {
      const text = sanitizeControlText(srcPayload.text, 120);
      if (!text) return null;
      payload = { text };
    } else if (rawAction === 'celebrate') {
      const message = sanitizeControlText(srcPayload.message, 64);
      payload = message ? { message } : {};
    }

    return requireLabel ? { label, action: rawAction, payload } : { action: rawAction, payload };
  }

  if (!requireLabel) return null;
  const url = parseSafeHttpUrl(raw.url);
  if (!url) return null;
  return { label, url };
}

function isActionAuthorizedInWidgets(widgets, pluginId, sanitizedAction) {
  if (!Array.isArray(widgets) || typeof pluginId !== 'string' || !pluginId) return false;
  if (!sanitizedAction || typeof sanitizedAction !== 'object' || !ALLOWED_PLUGIN_ACTION_SET.has(sanitizedAction.action)) {
    return false;
  }
  const widget = widgets.find((w) => w && w.id === pluginId);
  if (!widget || !Array.isArray(widget.actions)) return false;
  const targetSig = JSON.stringify(sanitizedAction.payload || {});
  return widget.actions.some(
    (act) =>
      act &&
      act.action === sanitizedAction.action &&
      JSON.stringify(act.payload || {}) === targetSig
  );
}

function isUrlAuthorizedInWidgets(widgets, normalizedUrl) {
  if (!Array.isArray(widgets) || typeof normalizedUrl !== 'string' || !normalizedUrl) return false;
  return widgets.some(
    (w) =>
      w &&
      Array.isArray(w.actions) &&
      w.actions.some((act) => act && typeof act.url === 'string' && act.url === normalizedUrl)
  );
}

function sanitizeWidgetView(raw, manifest) {
  if (!raw || typeof raw !== 'object') return null;
  const actions = Array.isArray(raw.actions)
    ? raw.actions
        .slice(0, 6)
        .map((a) => sanitizePluginAction(a, { requireLabel: true }))
        .filter(Boolean)
    : [];

  return {
    id: manifest.id,
    name: manifest.name,
    icon: String(raw.icon || manifest.icon || 'spark').slice(0, 24),
    badge: String(raw.badge || '').trim().slice(0, 28),
    title: String(raw.title || manifest.name).trim().slice(0, 48),
    subtitle: String(raw.subtitle || '').trim().slice(0, 64),
    actions,
  };
}

class PluginManager {
  constructor(portableRoot, fallbackAppDir = '', i18nOptions = {}) {
    this.appRoot = portableRoot;
    this.pluginsDir = path.join(portableRoot, 'plugins');
    this.fallbackDir = fallbackAppDir && path.resolve(fallbackAppDir) !== path.resolve(portableRoot)
      ? path.join(fallbackAppDir, 'plugins')
      : '';
    this.i18n = i18nOptions && typeof i18nOptions === 'object' ? i18nOptions : {};
    this._isolationMode = this.i18n.isolationMode === 'vm' ? 'vm' : 'worker';
    const rawTimeout = Number(this.i18n.timeoutMs);
    this._timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0
      ? Math.max(50, Math.min(5000, Math.round(rawTimeout)))
      : PLUGIN_TIMEOUT_MS;
    this._worker = null;
    this._workerGen = 0;
    this._workerReqSeq = 0;
    this._workerPending = null;
    this._workerRestarts = 0;
    this._workerQueue = Promise.resolve();
    this._scanGen = 0;
    this.plugins = []; // [{ id, dir, manifest, hasCustomEntry, moduleRef, loadError, loadErrorInfo, lastError, lastErrorInfo, failCount, tripped }]
  }

  getRuntimeStats() {
    return {
      isolation: Worker && this._isolationMode === 'worker' ? 'worker_threads' : 'vm',
      workerActive: Boolean(this._worker),
      workerRestarts: this._workerRestarts,
    };
  }

  terminateWorker(reason = 'terminated') {
    const pending = this._workerPending;
    this._workerPending = null;
    if (pending) {
      clearTimeout(pending.timer);
      const err = new Error(reason);
      err.code = reason === 'timeout' ? 'ERR_SCRIPT_EXECUTION_TIMEOUT' : 'ERR_WORKER_TERMINATED';
      pending.reject(err);
    }
    const w = this._worker;
    this._worker = null;
    this._workerGen += 1;
    if (w) {
      try {
        w.removeAllListeners('message');
        w.removeAllListeners('error');
        w.removeAllListeners('exit');
        // Keep a silent error sink during async teardown so late OOM/V8 errors cannot crash Electron
        w.on('error', () => {});
      } catch (_) {}
      try {
        const term = w.terminate();
        if (term && typeof term.catch === 'function') term.catch(() => {});
      } catch (_) {}
    }
  }

  dispose() {
    this._scanGen += 1;
    this.terminateWorker('disposed');
    for (const old of this.plugins) {
      old.moduleRef = null;
      old.workerGen = 0;
      old.workerHasRender = false;
      old.workerStaticOnly = false;
    }
  }

  _ensureWorker() {
    if (this._worker) return this._worker;
    if (!Worker) return null;
    const worker = new Worker(PLUGIN_WORKER_PATH, {
      env: {},
      resourceLimits: WORKER_RESOURCE_LIMITS,
    });
    if (typeof worker.unref === 'function') worker.unref();
    worker.on('message', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const pending = this._workerPending;
      if (pending && msg.id === pending.id) {
        this._workerPending = null;
        clearTimeout(pending.timer);
        pending.resolve(msg);
      }
    });
    worker.on('error', (err) => {
      if (this._worker !== worker) return;
      this._workerRestarts += 1;
      const pending = this._workerPending;
      this._workerPending = null;
      if (pending) {
        clearTimeout(pending.timer);
        pending.reject(err);
      }
      this._worker = null;
      this._workerGen += 1;
      try {
        const term = worker.terminate();
        if (term && typeof term.catch === 'function') term.catch(() => {});
      } catch (_) {}
    });
    worker.on('exit', (code) => {
      if (this._worker !== worker) return;
      this._worker = null;
      this._workerGen += 1;
      const pending = this._workerPending;
      this._workerPending = null;
      if (pending) {
        this._workerRestarts += 1;
        clearTimeout(pending.timer);
        const err = new Error(`Plugin worker exited (${code})`);
        err.code = 'ERR_WORKER_EXIT';
        pending.reject(err);
      }
    });
    this._worker = worker;
    this._workerGen += 1;
    return worker;
  }

  _callWorker(payload, timeoutMs = this._timeoutMs) {
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = this._ensureWorker();
      } catch (err) {
        return reject(err);
      }
      if (!worker) return reject(new Error('worker_threads unavailable'));

      const id = ++this._workerReqSeq;
      const hardMs = Math.max(100, timeoutMs) + WORKER_HARD_TIMEOUT_GRACE_MS;
      const timer = setTimeout(() => {
        if (this._workerPending && this._workerPending.id === id) {
          this._workerRestarts += 1;
          this.terminateWorker('timeout');
        }
      }, hardMs);
      if (timer.unref) timer.unref();

      this._workerPending = { id, resolve, reject, timer };
      try {
        worker.postMessage({ id, ...payload });
      } catch (err) {
        this._workerPending = null;
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  _buildWorkerFailureError(res, fallbackKey) {
    if (res && res.isTimeout) {
      const err = makeLoaderError(this.i18n.t, 'plugins.loader.errTimeout', { ms: this._timeoutMs });
      err.code = 'ERR_SCRIPT_EXECUTION_TIMEOUT';
      return err;
    }
    const rawErr = res && typeof res.rawErr === 'string' ? res.rawErr : '';
    if (rawErr && VM_ERR_SENTINELS[rawErr]) {
      return makeLoaderError(this.i18n.t, VM_ERR_SENTINELS[rawErr]);
    }
    if (rawErr) {
      return new Error(rawErr);
    }
    const errKey = res && typeof res.errorKey === 'string' && res.errorKey ? res.errorKey : fallbackKey;
    return makeLoaderError(this.i18n.t, errKey);
  }

  _readValidatedEntryFile(entryObj) {
    const dirRoot = path.resolve(entryObj.dir);
    const entryPath = path.resolve(dirRoot, entryObj.manifest.entry);
    if (!isStrictSubpath(entryPath, dirRoot)) {
      entryObj.loadErrorInfo = { key: 'plugins.loader.errInvalidEntryPath', vars: null };
      entryObj.loadError = formatErrorInfo(entryObj.loadErrorInfo, this.i18n.t);
      entryObj.lastErrorInfo = entryObj.loadErrorInfo;
      entryObj.lastError = entryObj.loadError;
      entryObj.failCount = (entryObj.failCount || 0) + 1;
      entryObj.tripped = true;
      return { status: 'error' };
    }

    let dirReal;
    try {
      const dirStat = fs.lstatSync(dirRoot);
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
        throw makeLoaderError(this.i18n.t, 'plugins.loader.errInvalidEntryPath');
      }
      dirReal = fs.realpathSync(dirRoot);
    } catch (err) {
      const info = extractSafeErrorInfo(err, 'plugins.loader.errInvalidEntryPath');
      const msg = formatErrorInfo(info, this.i18n.t);
      entryObj.failCount = (entryObj.failCount || 0) + 1;
      entryObj.tripped = true;
      entryObj.moduleRef = null;
      entryObj.loadErrorInfo = info;
      entryObj.loadError = msg;
      entryObj.lastErrorInfo = info;
      entryObj.lastError = msg;
      return { status: 'error' };
    }

    let stat;
    try {
      stat = fs.lstatSync(entryPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        if (entryObj.hasCustomEntry) {
          entryObj.loadErrorInfo = {
            key: 'plugins.loader.errEntryNotFound',
            vars: { entry: entryObj.manifest.entry },
          };
          entryObj.loadError = formatErrorInfo(entryObj.loadErrorInfo, this.i18n.t);
          entryObj.lastErrorInfo = entryObj.loadErrorInfo;
          entryObj.lastError = entryObj.loadError;
          entryObj.failCount = (entryObj.failCount || 0) + 1;
          entryObj.tripped = true;
          return { status: 'error' };
        }
        return { status: 'static' };
      }
      const info = extractSafeErrorInfo(err, 'plugins.loader.errLoadFailed');
      const msg = formatErrorInfo(info, this.i18n.t);
      entryObj.failCount = (entryObj.failCount || 0) + 1;
      entryObj.tripped = true;
      entryObj.moduleRef = null;
      entryObj.loadErrorInfo = info;
      entryObj.loadError = msg;
      entryObj.lastErrorInfo = info;
      entryObj.lastError = msg;
      return { status: 'error' };
    }

    try {
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw makeLoaderError(this.i18n.t, 'plugins.loader.errEntryNotFile');
      }
      const entryReal = fs.realpathSync(entryPath);
      if (!isStrictSubpath(entryReal, dirReal)) {
        throw makeLoaderError(this.i18n.t, 'plugins.loader.errInvalidEntryPath');
      }
      if (stat.size > MAX_ENTRY_BYTES) {
        console.warn(`[ChibiPlugins] Plugin script exceeds ${MAX_ENTRY_BYTES} bytes: ${entryObj.id}`);
        throw makeLoaderError(this.i18n.t, 'plugins.loader.errLoadFailed');
      }
      const code = fs.readFileSync(entryReal, 'utf8');
      return { status: 'ready', entryReal, entryPath, code };
    } catch (err) {
      entryObj.failCount = (entryObj.failCount || 0) + 1;
      entryObj.tripped = true;
      entryObj.moduleRef = null;
      const info = extractSafeErrorInfo(err, 'plugins.loader.errLoadFailed');
      const msg = formatErrorInfo(info, this.i18n.t);
      entryObj.loadErrorInfo = info;
      entryObj.loadError = msg;
      entryObj.lastErrorInfo = info;
      entryObj.lastError = msg;
      console.warn(`[ChibiPlugins] Failed loading ${entryObj.id}:`, msg);
      return { status: 'error' };
    }
  }

  _t(key, vars) {
    const fn = typeof this.i18n.t === 'function' ? this.i18n.t : null;
    return translateLoader(fn, key, vars);
  }

  _tryT(key, vars) {
    if (!key || typeof this.i18n.t !== 'function') return '';
    const out = this.i18n.t(key, vars);
    return typeof out === 'string' && out && out !== key ? out : '';
  }

  _getLocale() {
    if (typeof this.i18n.getLocale === 'function') {
      const loc = this.i18n.getLocale();
      if (typeof loc === 'string' && loc) return loc;
    }
    return FALLBACK_LOCALE;
  }

  _getPluginMessages(pluginId) {
    if (typeof this.i18n.getPluginMessages === 'function') {
      try {
        const msgs = this.i18n.getPluginMessages(pluginId);
        if (msgs && typeof msgs === 'object' && !Array.isArray(msgs)) {
          return msgs;
        }
      } catch (_) {}
    }
    return {};
  }

  resolveLocalizedManifest(manifest) {
    const locale = this._getLocale();
    const i18nMap = manifest.i18n || null;
    const locBlock = i18nMap && Object.prototype.hasOwnProperty.call(i18nMap, locale) ? i18nMap[locale] : null;
    const fbBlock =
      i18nMap && locale !== FALLBACK_LOCALE && Object.prototype.hasOwnProperty.call(i18nMap, FALLBACK_LOCALE)
        ? i18nMap[FALLBACK_LOCALE]
        : null;

    const name =
      this._tryT(manifest.nameKey) ||
      (locBlock && locBlock.name) ||
      (fbBlock && fbBlock.name) ||
      manifest.name;

    const description =
      this._tryT(manifest.descriptionKey) ||
      (locBlock && locBlock.description) ||
      (fbBlock && fbBlock.description) ||
      manifest.description;

    const settingsSchema = (manifest.settingsSchema || []).map((field) => {
      const locField =
        locBlock && locBlock.fields && Object.prototype.hasOwnProperty.call(locBlock.fields, field.key)
          ? locBlock.fields[field.key]
          : null;
      const fbField =
        fbBlock && fbBlock.fields && Object.prototype.hasOwnProperty.call(fbBlock.fields, field.key)
          ? fbBlock.fields[field.key]
          : null;

      const label =
        this._tryT(field.labelKey) ||
        (locField && locField.label) ||
        (fbField && fbField.label) ||
        field.label;

      const placeholder =
        this._tryT(field.placeholderKey) ||
        (locField && locField.placeholder) ||
        (fbField && fbField.placeholder) ||
        field.placeholder ||
        '';

      const defVal =
        this._tryT(field.defaultKey) ||
        (locField && typeof locField.default === 'string' ? locField.default : '') ||
        (fbField && typeof fbField.default === 'string' ? fbField.default : '') ||
        field.default;

      const outField = {
        key: field.key,
        label: String(label || field.key).trim().slice(0, 60) || field.key,
        type: field.type,
        default: defVal !== undefined && defVal !== null ? String(defVal).slice(0, 2000) : '',
      };
      if (placeholder) outField.placeholder = String(placeholder).trim().slice(0, 80);
      return outField;
    });

    return {
      id: manifest.id,
      name: String(name || manifest.id).trim().slice(0, 40) || manifest.id,
      version: manifest.version,
      author: manifest.author,
      description: String(description || '').trim().slice(0, 140),
      icon: manifest.icon,
      category: manifest.category,
      entry: manifest.entry,
      settingsSchema,
    };
  }

  scan() {
    // Release any previous VM contexts & terminate active worker before rescanning
    this._scanGen += 1;
    this.terminateWorker('rescan');
    for (const old of this.plugins) {
      old.moduleRef = null;
    }
    this.plugins = [];
    const seenIds = new Set();
    const dirsToScan = [this.pluginsDir];
    if (this.fallbackDir) dirsToScan.push(this.fallbackDir);

    for (const scanDir of dirsToScan) {
      let scanDirReal;
      try {
        const scanStat = fs.lstatSync(scanDir);
        if (scanStat.isSymbolicLink() || !scanStat.isDirectory()) continue;
        scanDirReal = fs.realpathSync(scanDir);
      } catch (_) {
        continue;
      }

      let entries = [];
      try {
        entries = fs.readdirSync(scanDir, { withFileTypes: true });
      } catch (_) {
        continue;
      }

      for (const ent of entries) {
        if (ent.isSymbolicLink() || !ent.isDirectory()) continue;
        if (ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
        const dir = path.join(scanDir, ent.name);
        let dirReal;
        try {
          const dirStat = fs.lstatSync(dir);
          if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
          dirReal = fs.realpathSync(dir);
          if (!isStrictSubpath(dirReal, scanDirReal)) continue;
        } catch (_) {
          continue;
        }

        const manifestPath = path.join(dir, 'manifest.json');
        let manifestStat;
        try {
          manifestStat = fs.lstatSync(manifestPath);
        } catch (_) {
          continue;
        }
        if (manifestStat.isSymbolicLink() || !manifestStat.isFile()) {
          console.warn(`[ChibiPlugins] Refused non-regular manifest in ${ent.name}`);
          continue;
        }
        try {
          const manifestReal = fs.realpathSync(manifestPath);
          if (!isStrictSubpath(manifestReal, dirReal)) {
            console.warn(`[ChibiPlugins] Refused out-of-bounds manifest in ${ent.name}`);
            continue;
          }
        } catch (_) {
          continue;
        }
        if (manifestStat.size > MAX_MANIFEST_BYTES) {
          console.warn(`[ChibiPlugins] Manifest exceeds ${MAX_MANIFEST_BYTES} bytes in ${ent.name}`);
          continue;
        }

        try {
          const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
          const id = sanitizePluginId(raw.id || ent.name);
          if (!id || seenIds.has(id)) continue;
          seenIds.add(id);
          const hasCustomEntry = typeof raw.entry === 'string' && Boolean(raw.entry.trim());
          const manifest = {
            id,
            name: String(raw.name || id).trim().slice(0, 40),
            nameKey: sanitizeI18nKey(raw.nameKey),
            version: String(raw.version || '1.0.0').trim().slice(0, 16),
            author: String(raw.author || 'Community').trim().slice(0, 32),
            description: String(raw.description || '').trim().slice(0, 140),
            descriptionKey: sanitizeI18nKey(raw.descriptionKey),
            icon: String(raw.icon || 'puzzle').trim().slice(0, 24),
            category: String(raw.category || 'widget').trim().slice(0, 20),
            entry: hasCustomEntry ? path.basename(raw.entry.trim()) : 'index.js',
            settingsSchema: sanitizeSettingsSchema(raw.settingsSchema),
            i18n: sanitizeManifestI18n(raw.i18n),
          };
          this.plugins.push({
            id,
            dir,
            manifest,
            hasCustomEntry,
            moduleRef: null,
            workerGen: 0,
            workerHasRender: false,
            workerStaticOnly: false,
            loadError: '',
            loadErrorInfo: null,
            lastError: '',
            lastErrorInfo: null,
            failCount: 0,
            tripped: false,
          });
        } catch (err) {
          console.warn(
            `[ChibiPlugins] Invalid manifest in ${ent.name}:`,
            extractSafeErrorMessage(err, this._t('plugins.loader.errInvalidManifest'), this.i18n.t)
          );
        }
      }
    }

    const sortLoc = resolveSortLocale(this._getLocale());
    this.plugins.sort((a, b) =>
      this.resolveLocalizedManifest(a.manifest).name.localeCompare(
        this.resolveLocalizedManifest(b.manifest).name,
        sortLoc
      )
    );
    return this.plugins;
  }

  getPluginModule(entryObj) {
    if (entryObj.loadError || entryObj.tripped) return null;
    if (entryObj.moduleRef) return entryObj.moduleRef;

    const checked = this._readValidatedEntryFile(entryObj);
    if (checked.status === 'error') return null;
    if (checked.status === 'static') {
      entryObj.moduleRef = { render: null, staticOnly: true };
      return entryObj.moduleRef;
    }

    try {
      const { entryPath, code } = checked;
      const regKey = `__chibi_reg_${crypto.randomBytes(8).toString('hex')}__`;
      const factoryKey = `__chibi_fac_${crypto.randomBytes(8).toString('hex')}__`;
      const invokerKey = `__chibi_inv_${crypto.randomBytes(8).toString('hex')}__`;
      ensureVmRejectionGuard();
      const sandbox = Object.create(null);
      const ctx = vm.createContext(sandbox, {
        name: `chibi-plugin:${entryObj.id}`,
        microtaskMode: 'afterEvaluate',
        codeGeneration: { strings: false, wasm: false },
      });

      // Bootstrap sealed native JSON/String/Error references strictly inside VM realm BEFORE guest code runs.
      // Never inject host strings/objects onto sandbox; pass JSON literals directly into vm.runInContext.
      const bootstrapCode = `(function(){
        "use strict";
        const _parse = JSON.parse;
        const _stringify = JSON.stringify;
        const _create = Object.create;
        const _defineProperty = Object.defineProperty;
        const _isArray = Array.isArray;
        const _fnCall = Function.prototype.call;
        const _fnBind = Function.prototype.bind;
        const _uncurry = function (fn) { return _fnCall.call(_fnBind, _fnCall, fn); };
        const _strTrim = _uncurry(String.prototype.trim);
        const _strSlice = _uncurry(String.prototype.slice);
        const _errToString = _uncurry(Error.prototype.toString);
        const _LIMIT_ERR = _create(null);
        const _MAX_OUT = ${MAX_PLUGIN_OUTPUT_CHARS};
        let _renderFn = null;
        let _registered = false;

        // Synchronous plugins do not need Promise; shadow it to prevent unhandled microtask rejections.
        try {
          _defineProperty(globalThis, "Promise", {
            value: undefined,
            writable: false,
            configurable: false,
            enumerable: false
          });
        } catch (_) {}

        function _pack(ok, payload) {
          try {
            const env = _create(null);
            env.ok = Boolean(ok);
            if (env.ok) env.data = payload === undefined ? null : payload;
            else env.error = typeof payload === "string" ? payload : "__CHIBI_ERR_EXEC__";
            let nodes = 0;
            let charBudget = _MAX_OUT;
            const out = _stringify(env, function (_k, v) {
              nodes += 1;
              if (nodes > 256) throw _LIMIT_ERR;
              if (typeof v === "string") {
                if (v.length > _MAX_OUT) throw _LIMIT_ERR;
                charBudget -= v.length;
                if (charBudget < 0) throw _LIMIT_ERR;
              } else if (_isArray(v) && v.length > 64) {
                throw _LIMIT_ERR;
              }
              return v;
            });
            if (typeof out === "string" && out.length <= _MAX_OUT) return out;
          } catch (_) {}
          return '{"ok":false,"error":"__CHIBI_ERR_SERIALIZE__"}';
        }
        function _safeErr(e) {
          try {
            if (typeof e === "string") {
              const trimmed = _strTrim(e);
              return trimmed ? _strSlice(trimmed, 0, 200) : "__CHIBI_ERR_EXEC__";
            }
            if (e && (typeof e === "object" || typeof e === "function")) {
              try {
                const m = e.message;
                if (typeof m === "string") {
                  const trimmed = _strTrim(m);
                  if (trimmed) return _strSlice(trimmed, 0, 200);
                }
              } catch (_) {}
              try {
                const s = _errToString(e);
                if (typeof s === "string") {
                  const trimmed = _strTrim(s);
                  if (trimmed) return _strSlice(trimmed, 0, 200);
                }
              } catch (_) {}
            }
          } catch (_) {}
          return "__CHIBI_ERR_EXEC__";
        }
        _defineProperty(globalThis, ${toJsStringLiteral(regKey)}, {
          value: function (factory) {
            if (_registered) return _pack(false, "__CHIBI_ERR_DUP_INIT__");
            _registered = true;
            try { delete globalThis[${toJsStringLiteral(regKey)}]; } catch (_) {}
            try { delete globalThis[${toJsStringLiteral(factoryKey)}]; } catch (_) {}
            if (typeof factory !== "function") return _pack(false, "__CHIBI_ERR_EXEC__");
            try {
              const mod = { exports: {} };
              factory(mod, mod.exports);
              const exp = mod && mod.exports;
              _renderFn =
                exp && (typeof exp === "object" || typeof exp === "function") && typeof exp.render === "function"
                  ? exp.render
                  : null;
              return _pack(true, { hasRender: _renderFn !== null });
            } catch (e) {
              return _pack(false, _safeErr(e));
            }
          },
          writable: false,
          configurable: true,
          enumerable: false
        });
        _defineProperty(globalThis, ${toJsStringLiteral(invokerKey)}, {
          value: function (cfgStr, ctxStr) {
            if (!_renderFn) return _pack(true, null);
            try {
              const res = _renderFn(_parse(cfgStr), _parse(ctxStr));
              return _pack(true, res);
            } catch (e) {
              return _pack(false, _safeErr(e));
            }
          },
          writable: false,
          configurable: false,
          enumerable: false
        });
      })();`;

      vm.runInContext(bootstrapCode, ctx, { timeout: PLUGIN_TIMEOUT_MS });

      const factoryFn = vm.compileFunction(code, ['module', 'exports'], {
        parsingContext: ctx,
        filename: entryPath,
      });
      Object.defineProperty(ctx, factoryKey, {
        value: factoryFn,
        writable: false,
        configurable: true,
        enumerable: false,
      });

      let initRaw;
      try {
        initRaw = vm.runInContext(
          `globalThis[${toJsStringLiteral(regKey)}](globalThis[${toJsStringLiteral(factoryKey)}])`,
          ctx,
          { timeout: PLUGIN_TIMEOUT_MS }
        );
      } finally {
        try {
          vm.runInContext(
            `delete globalThis[${toJsStringLiteral(regKey)}]; delete globalThis[${toJsStringLiteral(factoryKey)}];`,
            ctx,
            { timeout: 100 }
          );
        } catch (_) {}
      }

      if (typeof initRaw !== 'string' || initRaw.length > MAX_PLUGIN_OUTPUT_CHARS) {
        throw makeLoaderError(this.i18n.t, 'plugins.loader.errInitReturnInvalid');
      }
      const initRes = JSON.parse(initRaw);
      if (!initRes || typeof initRes !== 'object' || initRes.ok !== true) {
        const rawErr = initRes && typeof initRes.error === 'string' ? initRes.error : '';
        if (VM_ERR_SENTINELS[rawErr]) {
          throw makeLoaderError(this.i18n.t, VM_ERR_SENTINELS[rawErr]);
        }
        if (rawErr) throw new Error(rawErr);
        throw makeLoaderError(this.i18n.t, 'plugins.loader.errInitFailed');
      }

      const hasRender = Boolean(initRes.data && initRes.data.hasRender);
      const wrapped = {
        render: hasRender
          ? (cfg, context) => {
              const cfgJson = JSON.stringify(safeCloneJson(cfg));
              const ctxJson = JSON.stringify(safeCloneJson(context));
              const callCode = `globalThis[${toJsStringLiteral(invokerKey)}](${toJsStringLiteral(cfgJson)}, ${toJsStringLiteral(ctxJson)})`;
              const resRaw = vm.runInContext(callCode, ctx, { timeout: PLUGIN_TIMEOUT_MS });
              if (typeof resRaw !== 'string' || resRaw.length > MAX_PLUGIN_OUTPUT_CHARS) {
                throw makeLoaderError(this.i18n.t, 'plugins.loader.errRenderReturnInvalid');
              }
              const parsed = JSON.parse(resRaw);
              if (!parsed || typeof parsed !== 'object') {
                throw makeLoaderError(this.i18n.t, 'plugins.loader.errRenderDataInvalid');
              }
              if (parsed.ok !== true) {
                const rawErr = typeof parsed.error === 'string' ? parsed.error : '';
                if (VM_ERR_SENTINELS[rawErr]) {
                  throw makeLoaderError(this.i18n.t, VM_ERR_SENTINELS[rawErr]);
                }
                if (rawErr) throw new Error(rawErr);
                throw makeLoaderError(this.i18n.t, 'plugins.loader.errRenderError');
              }
              return parsed.data;
            }
          : null,
      };
      entryObj.moduleRef = wrapped;
      entryObj.loadError = '';
      entryObj.loadErrorInfo = null;
      return wrapped;
    } catch (err) {
      entryObj.failCount = (entryObj.failCount || 0) + 1;
      entryObj.tripped = true;
      entryObj.moduleRef = null;
      const info = extractSafeErrorInfo(err, 'plugins.loader.errLoadFailed');
      const msg = formatErrorInfo(info, this.i18n.t);
      entryObj.loadErrorInfo = info;
      entryObj.loadError = msg;
      entryObj.lastErrorInfo = info;
      entryObj.lastError = msg;
      console.warn(`[ChibiPlugins] Failed loading ${entryObj.id}:`, msg);
      return null;
    }
  }

  getListWithState(enabledMap = {}, configMap = {}) {
    const sortLoc = resolveSortLocale(this._getLocale());
    const list = this.plugins.map((p) => {
      const locManifest = this.resolveLocalizedManifest(p.manifest);
      const defaults = buildDefaultConfig(locManifest.settingsSchema);
      const userCfg = configMap && typeof configMap[p.id] === 'object' ? configMap[p.id] : {};
      const errInfo = p.loadErrorInfo || p.lastErrorInfo || null;
      const errText = errInfo ? formatErrorInfo(errInfo, this.i18n.t) : (p.loadError || p.lastError || '');
      return {
        ...locManifest,
        enabled: Boolean(enabledMap && enabledMap[p.id]),
        config: { ...defaults, ...userCfg },
        error: errText,
        failCount: p.failCount || 0,
      };
    });
    list.sort((a, b) => a.name.localeCompare(b.name, sortLoc));
    return list;
  }

  buildActiveWidgets(enabledMap = {}, configMap = {}, context = {}) {
    const widgets = [];
    const currentLocale = (context && typeof context.locale === 'string' && context.locale) || this._getLocale();
    for (const p of this.plugins) {
      if (!enabledMap || !enabledMap[p.id]) {
        // Release VM context & memory when plugin is disabled
        if (p.moduleRef) p.moduleRef = null;
        continue;
      }
      if (p.loadError || p.tripped) {
        continue;
      }
      const locManifest = this.resolveLocalizedManifest(p.manifest);
      const defaults = buildDefaultConfig(locManifest.settingsSchema);
      const userCfg = configMap && typeof configMap[p.id] === 'object' ? configMap[p.id] : {};
      const mergedCfg = { ...defaults, ...userCfg };
      const mod = this.getPluginModule(p);
      if (p.loadError || p.tripped) {
        continue;
      }
      if (mod && typeof mod.render === 'function') {
        try {
          const renderContext = {
            ...(context && typeof context === 'object' ? context : {}),
            locale: currentLocale,
            i18n: this._getPluginMessages(p.id),
          };
          const view = sanitizeWidgetView(mod.render(mergedCfg, renderContext), locManifest);
          p.lastError = '';
          p.lastErrorInfo = null;
          p.failCount = 0;
          if (view) widgets.push(view);
        } catch (err) {
          const timedOut = isTimeoutError(err);
          p.failCount = (p.failCount || 0) + 1;
          if (timedOut || p.failCount >= MAX_RENDER_FAILURES) {
            p.tripped = true;
            p.moduleRef = null;
          }
          const info = extractSafeErrorInfo(err, 'plugins.loader.errRenderFailed');
          const msg = formatErrorInfo(info, this.i18n.t);
          p.lastErrorInfo = info;
          p.lastError = msg;
          console.warn(`[ChibiPlugins] render() failed for ${p.id}:`, msg);
        }
      } else if (mod && mod.staticOnly) {
        widgets.push(
          sanitizeWidgetView(
            {
              title: locManifest.name,
              subtitle: locManifest.description,
            },
            locManifest
          )
        );
      }
    }
    return widgets;
  }

  buildActiveWidgetsAsync(enabledMap = {}, configMap = {}, context = {}) {
    const enabledSnapshot = enabledMap && typeof enabledMap === 'object' ? { ...enabledMap } : {};
    const configSnapshot = configMap && typeof configMap === 'object' ? safeCloneJson(configMap) : {};
    const contextSnapshot = context && typeof context === 'object' ? safeCloneJson(context) : {};

    const task = this._workerQueue.then(() =>
      this._buildActiveWidgetsWorkerImpl(enabledSnapshot, configSnapshot, contextSnapshot)
    );
    this._workerQueue = task.catch(() => {});
    return task;
  }

  async _buildActiveWidgetsWorkerImpl(enabledMap, configMap, context) {
    if (!Worker || this._isolationMode === 'vm') {
      return this.buildActiveWidgets(enabledMap, configMap, context);
    }

    const myScanGen = this._scanGen;
    const widgets = [];
    const currentLocale = (context && typeof context.locale === 'string' && context.locale) || this._getLocale();
    let activeJsPlugins = 0;

    for (const p of this.plugins) {
      if (myScanGen !== this._scanGen) return [];

      if (!enabledMap || !enabledMap[p.id]) {
        if (p.moduleRef) p.moduleRef = null;
        if (this._worker && p.workerGen === this._workerGen && p.workerGen > 0) {
          try {
            await this._callWorker({ op: 'unload', pluginId: p.id }, 200);
          } catch (_) {}
        }
        p.workerGen = 0;
        p.workerHasRender = false;
        p.workerStaticOnly = false;
        continue;
      }

      if (p.loadError || p.tripped) {
        continue;
      }

      const locManifest = this.resolveLocalizedManifest(p.manifest);
      const defaults = buildDefaultConfig(locManifest.settingsSchema);
      const userCfg = configMap && typeof configMap[p.id] === 'object' ? configMap[p.id] : {};
      const mergedCfg = { ...defaults, ...userCfg };

      // Static manifest-only plugins never need a worker thread
      if (p.workerStaticOnly) {
        widgets.push(
          sanitizeWidgetView(
            {
              title: locManifest.name,
              subtitle: locManifest.description,
            },
            locManifest
          )
        );
        continue;
      }

      // Load plugin into current worker generation if not yet loaded
      if (!this._worker || p.workerGen !== this._workerGen) {
        const checked = this._readValidatedEntryFile(p);
        if (myScanGen !== this._scanGen) return [];
        if (checked.status === 'error') {
          continue;
        }
        if (checked.status === 'static') {
          p.workerStaticOnly = true;
          widgets.push(
            sanitizeWidgetView(
              {
                title: locManifest.name,
                subtitle: locManifest.description,
              },
              locManifest
            )
          );
          continue;
        }

        try {
          const loadRes = await this._callWorker(
            {
              op: 'load',
              pluginId: p.id,
              filename: checked.entryPath,
              code: checked.code,
              timeoutMs: this._timeoutMs,
            },
            this._timeoutMs
          );
          if (myScanGen !== this._scanGen) return [];
          if (!loadRes || loadRes.ok !== true) {
            throw this._buildWorkerFailureError(loadRes, 'plugins.loader.errInitFailed');
          }
          p.workerGen = this._workerGen;
          p.workerHasRender = Boolean(loadRes.hasRender);
          p.loadError = '';
          p.loadErrorInfo = null;
        } catch (err) {
          if (myScanGen !== this._scanGen) return [];
          p.failCount = (p.failCount || 0) + 1;
          p.tripped = true;
          p.moduleRef = null;
          p.workerGen = 0;
          p.workerHasRender = false;
          const info = extractSafeErrorInfo(err, 'plugins.loader.errLoadFailed');
          const msg = formatErrorInfo(info, this.i18n.t);
          p.loadErrorInfo = info;
          p.loadError = msg;
          p.lastErrorInfo = info;
          p.lastError = msg;
          console.warn(`[ChibiPlugins] Failed loading ${p.id} (worker):`, msg);
          continue;
        }
      }

      activeJsPlugins += 1;
      if (!p.workerHasRender) continue;

      try {
        const renderContext = {
          ...(context && typeof context === 'object' ? context : {}),
          locale: currentLocale,
          i18n: this._getPluginMessages(p.id),
        };
        const renderRes = await this._callWorker(
          {
            op: 'render',
            pluginId: p.id,
            cfgJson: JSON.stringify(safeCloneJson(mergedCfg)),
            ctxJson: JSON.stringify(safeCloneJson(renderContext)),
            timeoutMs: this._timeoutMs,
          },
          this._timeoutMs
        );
        if (myScanGen !== this._scanGen) return [];
        if (!renderRes || renderRes.ok !== true) {
          throw this._buildWorkerFailureError(renderRes, 'plugins.loader.errRenderError');
        }
        const view = sanitizeWidgetView(renderRes.data, locManifest);
        p.lastError = '';
        p.lastErrorInfo = null;
        p.failCount = 0;
        if (view) widgets.push(view);
      } catch (err) {
        if (myScanGen !== this._scanGen) return [];
        const timedOut = isTimeoutError(err);
        const fatalWorkerCrash = Boolean(
          err && (err.code === 'ERR_WORKER_OUT_OF_MEMORY' || err.code === 'ERR_WORKER_EXIT')
        );
        p.failCount = (p.failCount || 0) + 1;
        if (timedOut || fatalWorkerCrash || p.failCount >= MAX_RENDER_FAILURES) {
          p.tripped = true;
          p.moduleRef = null;
          p.workerGen = 0;
          p.workerHasRender = false;
          activeJsPlugins = Math.max(0, activeJsPlugins - 1);
          if (this._worker) {
            try {
              await this._callWorker({ op: 'unload', pluginId: p.id }, 200);
            } catch (_) {}
          }
        }
        const info = extractSafeErrorInfo(err, 'plugins.loader.errRenderFailed');
        const msg = formatErrorInfo(info, this.i18n.t);
        p.lastErrorInfo = info;
        p.lastError = msg;
        console.warn(`[ChibiPlugins] render() failed for ${p.id} (worker):`, msg);
      }
    }

    // Zero idle memory: terminate worker whenever no active JS plugins remain
    if (myScanGen === this._scanGen && activeJsPlugins === 0 && this._worker) {
      this.terminateWorker('idle');
    }

    return widgets;
  }
}

module.exports = {
  PluginManager,
  parseSafeHttpUrl,
  sanitizeSettingsSchema,
  sanitizePluginAction,
  isActionAuthorizedInWidgets,
  isUrlAuthorizedInWidgets,
  ALLOWED_PLUGIN_ACTION_TYPES,
};
