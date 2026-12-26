'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const WIN_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const DIAG_RING_CAPACITY = 200;

const SECRET_TOKEN_RE =
  /(?<![A-Za-z0-9_-])(?:sk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{16,}|(?:sk|rk)_live_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{24,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|ya29\.[0-9A-Za-z_-]{20,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,})(?![A-Za-z0-9_-])/i;
const AUTH_HEADER_SECRET_RE = /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/i;
const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/;
const CREDENTIAL_URI_RE = /\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s/@:]*:[^\s/@]+@/i;
const SECRET_ASSIGNMENT_CLIP_RE =
  /(?:^|[\s{,"';&?])(?:api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|secret[_-]?key|client[_-]?secret|password|passwd|private[_-]?key)["']?\s*[:=]\s*["']?(?!\[REDACTED)[^\s"',;}\]\r\n]{6,}/i;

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

function isStrictSubpath(childPath, rootPath) {
  const c = path.resolve(childPath);
  const r = path.resolve(rootPath);
  const cmpC = process.platform === 'win32' ? c.toLowerCase() : c;
  const cmpR = process.platform === 'win32' ? r.toLowerCase() : r;
  const prefix = cmpR.endsWith(path.sep) ? cmpR : cmpR + path.sep;
  return cmpC.startsWith(prefix);
}

function resolvePortableRoot(appDir) {
  return path.basename(appDir).toLowerCase() === 'app' &&
    fs.existsSync(path.join(appDir, '..', 'characters'))
    ? path.resolve(appDir, '..')
    : appDir;
}

function formatDuration(sec, t) {
  const s = Math.max(1, Math.round(Number(sec) || 0));
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return m > 0 ? t('time.durationHourMin', { hours: h, minutes: m }) : t('time.durationHour', { hours: h });
  }
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r > 0 ? t('time.durationMinSec', { minutes: m, seconds: r }) : t('time.durationMin', { minutes: m });
  }
  return t('time.durationSec', { seconds: s });
}

function getAppVersionSafe(app, appDir) {
  try {
    const v = app && typeof app.getVersion === 'function' ? String(app.getVersion() || '').trim() : '';
    if (v && v !== '0.0.0') return v;
  } catch (_) {}
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
      return pkg.version.trim();
    }
  } catch (_) {}
  return '2.0.0';
}

function getPluginMessages(i18n, pluginId) {
  if (!pluginId || typeof pluginId !== 'string' || !i18n || typeof i18n.getState !== 'function') return {};
  const st = i18n.getState();
  const fb =
    st.fallbackDict &&
    st.fallbackDict.plugins &&
    Object.prototype.hasOwnProperty.call(st.fallbackDict.plugins, pluginId)
      ? st.fallbackDict.plugins[pluginId]
      : null;
  const cur =
    st.dict &&
    st.dict.plugins &&
    Object.prototype.hasOwnProperty.call(st.dict.plugins, pluginId)
      ? st.dict.plugins[pluginId]
      : null;
  const merged = {};
  if (fb && typeof fb === 'object') {
    for (const [k, v] of Object.entries(fb)) {
      if (typeof v === 'string') merged[k] = v;
    }
  }
  if (cur && typeof cur === 'object') {
    for (const [k, v] of Object.entries(cur)) {
      if (typeof v === 'string') merged[k] = v;
    }
  }
  return merged;
}

function isFromWin(event, ...wins) {
  if (!event || !event.sender) return false;
  return wins.some((w) => w && !w.isDestroyed() && w.webContents === event.sender);
}

function hardenWindow(win) {
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => {
      e.preventDefault();
    });
  } catch (_) {}
}

async function readClipboardTextSafe(clipboard) {
  try {
    const val = await clipboard.readText();
    return typeof val === 'string' ? val : '';
  } catch (_) {
    return '';
  }
}

async function writeClipboardTextSafe(clipboard, text) {
  const val = String(text || '');
  if (!val) return false;
  try {
    await clipboard.writeText(val);
    return true;
  } catch (_) {
    return false;
  }
}

function getClipboardFingerprint(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const digest = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  return `${raw.length}:${digest}`;
}

function isSensitiveClipboardText(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  // Common API keys, tokens, auth headers, JWTs, PEM private keys, credential URIs, secret assignments
  if (SECRET_TOKEN_RE.test(s) || AUTH_HEADER_SECRET_RE.test(s)) {
    return true;
  }
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i.test(s)) return true;
  if (JWT_TOKEN_RE.test(s)) return true;
  if (CREDENTIAL_URI_RE.test(s)) return true;
  if (SECRET_ASSIGNMENT_CLIP_RE.test(s)) return true;
  // Compact single-token high-entropy password (no whitespace, not URL/path, 10..64 chars, >=3 char classes + symbol)
  if (
    s.length >= 10 &&
    s.length <= 64 &&
    !/\s/.test(s) &&
    !/^https?:\/\//i.test(s) &&
    !/^[a-zA-Z]:[\\/]/.test(s) &&
    !/[\u4e00-\u9fff]/.test(s)
  ) {
    const hasLower = /[a-z]/.test(s);
    const hasUpper = /[A-Z]/.test(s);
    const hasDigit = /\d/.test(s);
    const hasSpecial = /[^A-Za-z0-9._-]/.test(s);
    const classes = Number(hasLower) + Number(hasUpper) + Number(hasDigit) + Number(hasSpecial);
    if (classes >= 3 && hasSpecial) return true;
  }
  return false;
}

function sanitizeDebugLine(line, maxLen = 2400) {
  return String(line == null ? '' : line)
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildRedactionContext(opts = {}) {
  const osMod = opts.osModule || os;
  const app = opts.app || null;
  const dirs = [];
  const addDir = (dirVal, label) => {
    const clean = typeof dirVal === 'string' ? dirVal.trim() : '';
    if (!clean || clean.length < 3) return;
    const normalized = clean.replace(/[\\/]+$/, '');
    if (!normalized) return;
    dirs.push({ raw: normalized, label });
    const slashAlt = normalized.includes('\\')
      ? normalized.replace(/\\/g, '/')
      : normalized.replace(/\//g, '\\');
    if (slashAlt !== normalized) {
      dirs.push({ raw: slashAlt, label });
    }
  };

  try {
    if (app && typeof app.getPath === 'function') {
      addDir(app.getPath('userData'), '<USER_DATA>');
    }
  } catch (_) {}
  addDir(opts.portableRoot, '<APP_ROOT>');
  addDir(opts.appDir, '<APP_DIR>');
  try {
    if (osMod && typeof osMod.homedir === 'function') {
      addDir(osMod.homedir(), '<HOME>');
    }
  } catch (_) {}

  // Sort longest paths first so nested directories match before parent paths
  dirs.sort((a, b) => b.raw.length - a.raw.length);

  let username = '';
  try {
    if (osMod && typeof osMod.userInfo === 'function') {
      username = String((osMod.userInfo() || {}).username || '').trim();
    }
  } catch (_) {}
  if (!username && process && process.env) {
    username = String(process.env.USERNAME || process.env.USER || '').trim();
  }

  let hostname = '';
  try {
    if (osMod && typeof osMod.hostname === 'function') {
      hostname = String(osMod.hostname() || '').trim();
    }
  } catch (_) {}

  const extraSecrets = Array.isArray(opts.extraSecrets)
    ? opts.extraSecrets
        .map((s) => String(s || '').trim())
        .filter((s) => s.length >= 6)
        .sort((a, b) => b.length - a.length)
    : [];

  return {
    dirs,
    username,
    hostname,
    extraSecrets,
    isWin: (opts.platform || process.platform) === 'win32',
  };
}

function sanitizeDiagText(rawText, ctx = {}) {
  let text = String(rawText == null ? '' : rawText).replace(/\0+/g, '');
  if (!text) return '';

  // 1. Private key PEM blocks (including truncated RSA-4096 blocks missing END footer) & JWTs
  text = text.replace(
    /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|[\s\S]*)/gi,
    '[REDACTED_PEM]'
  );
  text = text.replace(
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g,
    '[REDACTED_JWT]'
  );

  // 2. Known API key formats & Bearer/Basic tokens
  text = text.replace(
    /(?<![A-Za-z0-9_-])(?:sk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{10,}|(?:sk|rk)_live_[A-Za-z0-9]{12,}|AIza[0-9A-Za-z_-]{16,}|gh[pousr]_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{12,}|xox[baprs]-[A-Za-z0-9-]{12,}|(?:AKIA|ASIA)[0-9A-Z]{16}|ya29\.[0-9A-Za-z_-]{16,}|npm_[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{16,})(?![A-Za-z0-9_-])/gi,
    '[REDACTED_KEY]'
  );
  text = text.replace(/\b((?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1[REDACTED_KEY]');

  // 3. Explicit key/secret/clipboard assignments (key=value or "apiKey": "...") — handles escaped quotes & cookies
  text = text.replace(
    /((?:["']?(?:api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|authorization|secret(?:[_-]?key)?|client[_-]?secret|password|passwd|set-cookie|cookie|clipboard(?:Text|Content)?|clip(?:Text|Content))["']?\s*[:=]\s*))(?:"(?!\[REDACTED)(?:\\.|[^"\\\r\n])*"|'(?!\[REDACTED)(?:\\.|[^'\\\r\n])*'|(?!\[REDACTED)[^\s"',;}\]\r\n]+)/gi,
    (match, prefix) => {
      const val = match.slice(prefix.length);
      if (val.startsWith('"') && val.endsWith('"')) return `${prefix}"[REDACTED]"`;
      if (val.startsWith("'") && val.endsWith("'")) return `${prefix}'[REDACTED]'`;
      return `${prefix}[REDACTED]`;
    }
  );

  // 4. Caller-supplied explicit secrets (e.g. active session secrets)
  if (Array.isArray(ctx.extraSecrets)) {
    for (const secret of ctx.extraSecrets) {
      if (secret && secret.length >= 6 && text.includes(secret)) {
        text = text.split(secret).join('[REDACTED_KEY]');
      }
    }
  }

  // 5. URI credentials (HTTP/HTTPS + DB/broker schemes like postgres/redis/ftp/ssh) & sensitive query parameters
  text = text.replace(/\b([a-z][a-z0-9+.-]{1,15}:\/\/)([^\s/@:]*:[^\s/@]+)@/gi, '$1[REDACTED]@');
  text = text.replace(
    /([?&](?:api[_-]?key|key|token|access_token|refresh_token|secret|auth|password)=)[^&#\s"'<>]+/gi,
    '$1[REDACTED]'
  );

  // 6. file:// URLs
  text = text.replace(/\bfile:\/\/\/[^\s"'<>)\]]+/gi, '<FILE_URL>');

  // 7. Known app / user directories (strict path-segment boundary so prefix paths cannot leak suffixes)
  const dirFlags = ctx.isWin ? 'gi' : 'g';
  if (Array.isArray(ctx.dirs)) {
    for (const d of ctx.dirs) {
      if (!d || !d.raw) continue;
      const re = new RegExp(escapeRegExp(d.raw) + '(?=$|[\\\\/\\s"\'`<>|;,)\\]])', dirFlags);
      text = text.replace(re, d.label);
    }
  }

  // 8. OS user profile directories (handles 1-char names AND usernames containing spaces before a slash)
  text = text.replace(
    /\b[A-Za-z]:[\\/]+Users[\\/]+(?:[^\\/\r\n"'`<>|;,)\]]+(?=[\\/])|[^\\/\s"'`<>|;,)\]]+)/gi,
    '<DRIVE>:\\Users\\<USER>'
  );
  text = text.replace(/\/Users\/(?:[^/\r\n"'`<>|;,)\]]+(?=\/)|[^/\s"'`<>|;,)\]]+)/g, '/Users/<USER>');
  text = text.replace(/\/home\/(?:[^/\r\n"'`<>|;,)\]]+(?=\/)|[^/\s"'`<>|;,)\]]+)/g, '/home/<USER>');

  // 9. Remaining disk paths (Windows drive paths & UNC paths)
  text = text.replace(/\\\\[^\\/\s"'`<>|;,)\]]+\\[^\\/\s"'`<>|;,)\]]+(?:\\[^\s"'`<>|;,)\]]*)*/g, '<UNC_PATH>');
  text = text.replace(/\b[A-Za-z]:[\\/][^\s"'`<>|;,)\]]+/g, '<PATH>');

  // 10. Standalone username (>= 3 chars) & hostname (>= 3 chars)
  if (typeof ctx.username === 'string' && ctx.username.length >= 3) {
    const uRe = new RegExp(
      `(?<![A-Za-z0-9_-])${escapeRegExp(ctx.username)}(?![A-Za-z0-9_-])`,
      ctx.isWin ? 'gi' : 'g'
    );
    text = text.replace(uRe, '<USER>');
  }
  if (typeof ctx.hostname === 'string' && ctx.hostname.length >= 3) {
    const hRe = new RegExp(
      `(?<![A-Za-z0-9_-])${escapeRegExp(ctx.hostname)}(?![A-Za-z0-9_-])`,
      'gi'
    );
    text = text.replace(hRe, '<HOST>');
  }

  return text;
}

function createDiagRingBuffer(capacity = DIAG_RING_CAPACITY, redactionCtx = null) {
  const maxEntries = Math.max(10, Math.min(2000, Math.floor(Number(capacity) || DIAG_RING_CAPACITY)));
  const entries = [];
  let seq = 0;

  function push(src, msg) {
    const cleanRaw = sanitizeDebugLine(msg, 2400);
    if (!cleanRaw) return null;
    const redacted = redactionCtx ? sanitizeDiagText(cleanRaw, redactionCtx) : cleanRaw;
    const entry = {
      seq: ++seq,
      ts: Date.now(),
      src: String(src || 'main').slice(0, 16),
      msg: redacted,
    };
    if (entries.length >= maxEntries) {
      entries.shift();
    }
    entries.push(entry);
    return entry;
  }

  function getEntries(limit = maxEntries) {
    const n = Math.max(1, Math.min(maxEntries, Math.floor(Number(limit) || maxEntries)));
    return entries.slice(-n);
  }

  function getEntriesSince(startSeq) {
    const minSeq = Number(startSeq) || 0;
    return entries.filter((e) => e.seq > minSeq);
  }

  function getStats() {
    return {
      count: entries.length,
      capacity: maxEntries,
      totalWritten: seq,
      latestSeq: seq,
    };
  }

  function clear() {
    entries.length = 0;
  }

  return {
    push,
    getEntries,
    getEntriesSince,
    getStats,
    clear,
  };
}

function isValidPngMagic(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

module.exports = {
  UNSAFE_KEYS,
  WIN_RESERVED_DEVICE_RE,
  DIAG_RING_CAPACITY,
  interpolate,
  isStrictSubpath,
  resolvePortableRoot,
  formatDuration,
  getAppVersionSafe,
  getPluginMessages,
  isFromWin,
  hardenWindow,
  readClipboardTextSafe,
  writeClipboardTextSafe,
  getClipboardFingerprint,
  isSensitiveClipboardText,
  sanitizeDebugLine,
  escapeRegExp,
  buildRedactionContext,
  sanitizeDiagText,
  createDiagRingBuffer,
  isValidPngMagic,
};
