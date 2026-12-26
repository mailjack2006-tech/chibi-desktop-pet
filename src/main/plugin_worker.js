'use strict';

// On-demand Worker Thread Sandbox for Chibi Desktop Pet Plugins (P-04).
// Executes each plugin inside an isolated Node vm context inside a dedicated worker thread:
//   - Zero main-thread blocking (infinite loops / heavy compute cannot freeze Electron UI)
//   - Zero filesystem / network / env / Electron API access (code is validated & passed by main)
//   - Sealed VM realm with vm.compileFunction, shadowed Promise, 400ms timeout, 64 KB output cap
const vm = require('vm');
const crypto = require('crypto');
const util = require('util');
const { parentPort } = require('worker_threads');

const DEFAULT_TIMEOUT_MS = 400;
const MAX_PLUGIN_OUTPUT_CHARS = 64 * 1024;
const MAX_CODE_CHARS = 256 * 1024;

const loadedPlugins = new Map(); // pluginId -> { ctx, invokerKey, hasRender }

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

function extractWorkerError(err) {
  if (typeof err === 'string') {
    const s = err.trim();
    return { isTimeout: false, message: s ? s.slice(0, 200) : '__CHIBI_ERR_EXEC__' };
  }
  if (!err || typeof err !== 'object' || util.types.isProxy(err) || !util.types.isNativeError(err)) {
    return { isTimeout: false, message: '__CHIBI_ERR_EXEC__' };
  }
  if (isTimeoutError(err)) {
    return { isTimeout: true, message: '__CHIBI_ERR_TIMEOUT__' };
  }
  const msgDesc = Object.getOwnPropertyDescriptor(err, 'message');
  if (
    msgDesc &&
    Object.prototype.hasOwnProperty.call(msgDesc, 'value') &&
    typeof msgDesc.value === 'string' &&
    msgDesc.value.trim()
  ) {
    return { isTimeout: false, message: msgDesc.value.trim().slice(0, 200) };
  }
  return { isTimeout: false, message: '__CHIBI_ERR_EXEC__' };
}

function buildBootstrapCode(regKey, factoryKey, invokerKey) {
  return `(function(){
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
}

function handleLoad(msg) {
  const pluginId = typeof msg.pluginId === 'string' ? msg.pluginId.slice(0, 64) : '';
  const filename = typeof msg.filename === 'string' ? msg.filename.slice(0, 512) : 'plugin.js';
  const code = typeof msg.code === 'string' ? msg.code : '';
  const timeoutMs = Math.max(50, Math.min(5000, Number(msg.timeoutMs) || DEFAULT_TIMEOUT_MS));

  if (!pluginId || code.length > MAX_CODE_CHARS) {
    return { ok: false, errorKey: 'plugins.loader.errLoadFailed' };
  }

  loadedPlugins.delete(pluginId);

  try {
    const regKey = `__chibi_reg_${crypto.randomBytes(8).toString('hex')}__`;
    const factoryKey = `__chibi_fac_${crypto.randomBytes(8).toString('hex')}__`;
    const invokerKey = `__chibi_inv_${crypto.randomBytes(8).toString('hex')}__`;
    const sandbox = Object.create(null);
    const ctx = vm.createContext(sandbox, {
      name: `chibi-plugin:${pluginId}`,
      microtaskMode: 'afterEvaluate',
      codeGeneration: { strings: false, wasm: false },
    });

    vm.runInContext(buildBootstrapCode(regKey, factoryKey, invokerKey), ctx, { timeout: timeoutMs });

    const factoryFn = vm.compileFunction(code, ['module', 'exports'], {
      parsingContext: ctx,
      filename,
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
        { timeout: timeoutMs }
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
      return { ok: false, errorKey: 'plugins.loader.errInitReturnInvalid' };
    }
    const initRes = JSON.parse(initRaw);
    if (!initRes || typeof initRes !== 'object' || initRes.ok !== true) {
      const rawErr = initRes && typeof initRes.error === 'string' ? initRes.error : '';
      return { ok: false, rawErr, errorKey: 'plugins.loader.errInitFailed' };
    }

    const hasRender = Boolean(initRes.data && initRes.data.hasRender);
    loadedPlugins.set(pluginId, { ctx, invokerKey, hasRender });
    return { ok: true, hasRender };
  } catch (err) {
    loadedPlugins.delete(pluginId);
    const info = extractWorkerError(err);
    if (info.isTimeout) {
      return { ok: false, isTimeout: true, errorKey: 'plugins.loader.errTimeout' };
    }
    return { ok: false, rawErr: info.message, errorKey: 'plugins.loader.errLoadFailed' };
  }
}

function handleRender(msg) {
  const pluginId = typeof msg.pluginId === 'string' ? msg.pluginId.slice(0, 64) : '';
  const timeoutMs = Math.max(50, Math.min(5000, Number(msg.timeoutMs) || DEFAULT_TIMEOUT_MS));
  const slot = loadedPlugins.get(pluginId);
  if (!slot) {
    return { ok: false, notLoaded: true, errorKey: 'plugins.loader.errLoadFailed' };
  }
  if (!slot.hasRender) {
    return { ok: true, data: null };
  }

  try {
    const cfgJson = typeof msg.cfgJson === 'string' ? msg.cfgJson : '{}';
    const ctxJson = typeof msg.ctxJson === 'string' ? msg.ctxJson : '{}';
    const callCode = `globalThis[${toJsStringLiteral(slot.invokerKey)}](${toJsStringLiteral(cfgJson)}, ${toJsStringLiteral(ctxJson)})`;
    const resRaw = vm.runInContext(callCode, slot.ctx, { timeout: timeoutMs });
    if (typeof resRaw !== 'string' || resRaw.length > MAX_PLUGIN_OUTPUT_CHARS) {
      return { ok: false, errorKey: 'plugins.loader.errRenderReturnInvalid' };
    }
    const parsed = JSON.parse(resRaw);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, errorKey: 'plugins.loader.errRenderDataInvalid' };
    }
    if (parsed.ok !== true) {
      const rawErr = typeof parsed.error === 'string' ? parsed.error : '';
      return { ok: false, rawErr, errorKey: 'plugins.loader.errRenderError' };
    }
    return { ok: true, data: parsed.data };
  } catch (err) {
    const info = extractWorkerError(err);
    if (info.isTimeout) {
      loadedPlugins.delete(pluginId);
      return { ok: false, isTimeout: true, errorKey: 'plugins.loader.errTimeout' };
    }
    return { ok: false, rawErr: info.message, errorKey: 'plugins.loader.errRenderFailed' };
  }
}

process.on('unhandledRejection', () => {
  // Contained inside worker thread; never crashes host process
});

if (parentPort) {
  parentPort.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    const id = msg.id;
    let res;
    if (msg.op === 'load') {
      res = handleLoad(msg);
    } else if (msg.op === 'render') {
      res = handleRender(msg);
    } else if (msg.op === 'unload') {
      if (typeof msg.pluginId === 'string') loadedPlugins.delete(msg.pluginId);
      res = { ok: true };
    } else {
      res = { ok: false, errorKey: 'plugins.loader.errExecFailed' };
    }
    parentPort.postMessage({ id, ...res });
  });
}
