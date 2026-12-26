// GitHub Releases lightweight app/ patch updater with SHA-256 verification and transactional rollback.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { parseZipBuffer } = require('./chibipack');
const { interpolate } = require('./utils');

const DEFAULT_REPO = 'mailjack2006-tech/chibi-desktop-pet';
const MAX_PATCH_BYTES = 25 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15000;
const DOWNLOAD_TIMEOUT_MS = 45000;

const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'codeload.github.com',
]);

const FORBIDDEN_PATCH_PREFIXES = [
  'characters/',
  'runtime/',
  'node_modules/',
  '.git/',
  'raw/',
  'settings.json',
  'ai_config.json',
  '.env',
];

const ALLOWED_PATCH_EXTS = new Set([
  '.js',
  '.html',
  '.css',
  '.json',
  '.ps1',
  '.md',
  '.png',
  '.ico',
  '.svg',
]);

const UPDATER_FALLBACK_MESSAGES = Object.freeze({
  'updater.defaultReleaseNotes': '包含功能優化與穩定性修復。',
  'updater.errEmptyPatch': '補丁壓縮包內沒有可用檔案',
  'updater.errUnsafePath': '補丁包含未授權或危險路徑：{path}',
  'updater.errDuplicatePath': '補丁包含重複檔案路徑：{path}',
  'updater.errMissingCore': '補丁內容缺少核心程式檔，已中止套用',
  'updater.errInvalidPackageJson': '補丁內的 package.json 格式無效',
  'updater.errUntrustedHost': '更新來源不在受信任的 GitHub 網域清單內',
  'updater.errUntrustedRedirect': '更新重新導向超出受信任網域',
  'updater.errRateLimit': 'GitHub 連線次數暫時達上限，請稍後再試',
  'updater.errNoRelease': '尚未在 GitHub 發佈可下載的 Release',
  'updater.errHttpStatus': '檢查更新失敗 (HTTP {status})',
  'updater.errTimeout': '連線逾時，請檢查網路狀態',
  'updater.errFileTooLarge': '更新檔案超過 {mb} MB 上限',
  'updater.errDownloadTimeout': '下載更新逾時，請檢查網路狀態',
  'updater.errIllegalTargetPath': '拒絕寫入非法目標路徑：{path}',
  'updater.errSymlinkEscape': '偵測到符號連結越界路徑：{path}',
  'updater.errOverwriteNonFile': '拒絕覆寫符號連結或資料夾：{path}',
  'updater.errParentOutOfBounds': '目標父目錄超出允許範圍：{path}',
  'updater.errInvalidRemoteVersion': '無法解析遠端版本號碼',
  'updater.errCheckFailed': '檢查更新失敗',
  'updater.errNoPatchAvailable': '目前沒有可一鍵套用的補丁更新',
  'updater.errMissingSha256': '缺少遠端 SHA-256 校驗碼，為確保安全已中止自動套用（請前往 GitHub Releases 手動下載）',
  'updater.errSha256Mismatch': '更新檔 SHA-256 校驗不符，為確保安全已取消安裝',
  'updater.errApplyFailed': '套用更新失敗',
});

function translateUpdater(tFn, key, vars) {
  if (typeof tFn === 'function') {
    const out = tFn(key, vars);
    if (typeof out === 'string' && out && out !== key) return out;
  }
  const fb = UPDATER_FALLBACK_MESSAGES[key];
  return fb ? interpolate(fb, vars) : key;
}

function makeUpdaterError(tFn, key, vars) {
  const err = new Error(translateUpdater(tFn, key, vars));
  err.i18nKey = key;
  err.i18nVars = vars || null;
  return err;
}

function readInstalledVersion(appDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
      return pkg.version.trim();
    }
  } catch (_) {}
  return '2.0.0';
}

function parseSemver(raw) {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const m = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] || '',
    normalized: `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}${m[4] ? '-' + m[4] : ''}`,
  };
}

function compareSemver(aRaw, bRaw) {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (!a || !b) return 0;
  for (const k of ['major', 'minor', 'patch']) {
    if (a[k] !== b[k]) return a[k] > b[k] ? 1 : -1;
  }
  if (!a.pre && b.pre) return 1;
  if (a.pre && !b.pre) return -1;
  if (a.pre === b.pre) return 0;
  return a.pre > b.pre ? 1 : -1;
}

function isAllowedGithubUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_GITHUB_HOSTS.has(host) || host.endsWith('.githubusercontent.com');
  } catch (_) {
    return false;
  }
}

const ALLOWED_BUILTIN_PLUGIN_PREFIXES = [
  'plugins/readme.md',
  'plugins/countdown/',
  'plugins/quick_links/',
];

function normalizePatchRelPath(relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  if (relPath.length > 200 || relPath.includes('\0') || relPath.includes('\\') || relPath.startsWith('/') || relPath.endsWith('/') || /^[a-zA-Z]:/.test(relPath)) {
    return null;
  }
  const stripped = relPath.replace(/^(?:\.\/)+/, '');
  if (!stripped || stripped === '.' || stripped === '..') return null;
  const rawSegs = stripped.split('/');
  for (const seg of rawSegs) {
    if (!seg || seg === '.' || seg === '..') return null;
  }
  const p = path.posix.normalize(stripped);
  if (!p || p.length > 200 || p === '.' || p === '..' || p.startsWith('../') || p.startsWith('/') || p.endsWith('/') || p.includes('\\') || /^[a-zA-Z]:/.test(p)) {
    return null;
  }
  const low = p.toLowerCase();
  if (FORBIDDEN_PATCH_PREFIXES.some((prefix) => low === prefix || low.startsWith(prefix))) {
    return null;
  }
  if (low.startsWith('plugins/')) {
    const isBuiltinPlugin = ALLOWED_BUILTIN_PLUGIN_PREFIXES.some((pref) => low === pref || low.startsWith(pref));
    if (!isBuiltinPlugin) return null;
  }
  if (low === 'license') return p;
  const ext = path.posix.extname(low);
  return ALLOWED_PATCH_EXTS.has(ext) ? p : null;
}

function isSafePatchRelPath(relPath) {
  return Boolean(normalizePatchRelPath(relPath));
}

function normalizePatchEntries(rawEntries, opts = {}) {
  const tFn = opts && typeof opts.t === 'function' ? opts.t : null;
  const pairs = Array.from(rawEntries.entries());
  if (pairs.length === 0) throw makeUpdaterError(tFn, 'updater.errEmptyPatch');

  // Pre-normalize every entry key cleanly before checking app/ prefix
  const preNormalized = [];
  for (const [rawKey, buf] of pairs) {
    if (!rawKey || typeof rawKey !== 'string' || rawKey.includes('\0') || rawKey.includes('\\') || rawKey.startsWith('/') || rawKey.endsWith('/') || /^[a-zA-Z]:/.test(rawKey)) {
      throw makeUpdaterError(tFn, 'updater.errUnsafePath', { path: rawKey });
    }
    const stripped = rawKey.replace(/^(?:\.\/)+/, '');
    if (!stripped || stripped.split('/').some((seg) => !seg || seg === '.' || seg === '..')) {
      throw makeUpdaterError(tFn, 'updater.errUnsafePath', { path: rawKey });
    }
    const normKey = path.posix.normalize(stripped);
    if (!normKey || normKey === '.' || normKey === '..' || normKey.startsWith('../') || normKey.startsWith('/')) {
      throw makeUpdaterError(tFn, 'updater.errUnsafePath', { path: rawKey });
    }
    preNormalized.push([normKey, buf]);
  }

  const allUnderApp = preNormalized.every(([k]) => k.toLowerCase().startsWith('app/'));
  const cleanMap = new Map();
  const seenLower = new Set();
  for (const [k, buf] of preNormalized) {
    const rel = allUnderApp ? k.slice(4) : k;
    const safeRel = normalizePatchRelPath(rel);
    if (!safeRel) {
      throw makeUpdaterError(tFn, 'updater.errUnsafePath', { path: rel });
    }
    const low = safeRel.toLowerCase();
    if (seenLower.has(low)) {
      throw makeUpdaterError(tFn, 'updater.errDuplicatePath', { path: safeRel });
    }
    seenLower.add(low);
    cleanMap.set(safeRel, buf);
  }
  const hasCode = Array.from(cleanMap.keys()).some((k) => k === 'main.js' || k.endsWith('.js') || k.endsWith('.html'));
  if (!hasCode) {
    throw makeUpdaterError(tFn, 'updater.errMissingCore');
  }
  if (cleanMap.has('package.json')) {
    try {
      JSON.parse(cleanMap.get('package.json').toString('utf8'));
    } catch (_) {
      throw makeUpdaterError(tFn, 'updater.errInvalidPackageJson');
    }
  }
  return cleanMap;
}

function parseSha256FromText(text, targetAssetName = '') {
  const s = String(text || '');
  if (!s) return '';
  if (targetAssetName) {
    const escaped = targetAssetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const reSpecific = new RegExp(`([a-fA-F0-9]{64})\\s+\\*?${escaped}`, 'i');
    const m1 = s.match(reSpecific);
    if (m1) return m1[1].toLowerCase();
    const reTagged = new RegExp(`${escaped}[^\\r\\n]{0,80}?([a-fA-F0-9]{64})`, 'i');
    const m2 = s.match(reTagged);
    if (m2) return m2[1].toLowerCase();
  }
  const mExplicit = s.match(/(?:sha-?256|digest)\s*[:=]\s*([a-fA-F0-9]{64})/i);
  if (mExplicit) return mExplicit[1].toLowerCase();
  const lines = s.trim().split(/\r?\n/);
  if (lines.length === 1) {
    const mSolo = lines[0].match(/^([a-fA-F0-9]{64})(?:\s|$)/);
    if (mSolo) return mSolo[1].toLowerCase();
  }
  return '';
}

function summarizeReleaseNotes(body, tFn = null) {
  const cleaned = String(body || '')
    .replace(/\r\n/g, '\n')
    .replace(/^#+\s*/gm, '')
    .replace(/SHA-?256\s*[:=]\s*[a-fA-F0-9]{64}.*$/gim, '')
    .trim();
  if (!cleaned) return { text: translateUpdater(tFn, 'updater.defaultReleaseNotes'), isDefault: true };
  return { text: cleaned.length > 600 ? cleaned.slice(0, 600) + '…' : cleaned, isDefault: false };
}

function selectReleaseAssets(release) {
  const assets = Array.isArray(release && release.assets) ? release.assets : [];
  const validAssets = assets.filter((a) => a && a.name && isAllowedGithubUrl(a.browser_download_url));
  const patchAsset =
    validAssets.find((a) => /patch/i.test(a.name) && /\.zip$/i.test(a.name) && !/portable/i.test(a.name)) || null;
  const fullAsset =
    validAssets.find((a) => /portable/i.test(a.name) && /\.zip$/i.test(a.name)) || null;
  const shaAsset =
    validAssets.find((a) => /patch/i.test(a.name) && /\.sha256(\.txt)?$/i.test(a.name)) ||
    validAssets.find((a) => /\.sha256(\.txt)?$/i.test(a.name)) ||
    null;
  return { patchAsset, fullAsset, shaAsset };
}

const MAX_UPDATER_REDIRECTS = 5;

async function fetchWithTimeout(fetchFn, url, timeoutMs, headers, tFn = null) {
  if (!isAllowedGithubUrl(url)) {
    throw makeUpdaterError(tFn, 'updater.errUntrustedHost');
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    let currentUrl = String(url);
    for (let hop = 0; hop <= MAX_UPDATER_REDIRECTS; hop++) {
      const res = await fetchFn(currentUrl, { headers, signal: ac.signal, redirect: 'manual' });
      if (res.url && !isAllowedGithubUrl(res.url)) {
        throw makeUpdaterError(tFn, 'updater.errUntrustedRedirect');
      }
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : '';
        if (!loc || hop >= MAX_UPDATER_REDIRECTS) {
          throw makeUpdaterError(tFn, 'updater.errUntrustedRedirect');
        }
        let nextUrl = '';
        try {
          nextUrl = new URL(loc, currentUrl).href;
        } catch (_) {
          throw makeUpdaterError(tFn, 'updater.errUntrustedRedirect');
        }
        if (!isAllowedGithubUrl(nextUrl)) {
          throw makeUpdaterError(tFn, 'updater.errUntrustedRedirect');
        }
        currentUrl = nextUrl;
        continue;
      }
      if (!res.ok) {
        if (res.status === 403 || res.status === 429) {
          throw makeUpdaterError(tFn, 'updater.errRateLimit');
        }
        if (res.status === 404) {
          throw makeUpdaterError(tFn, 'updater.errNoRelease');
        }
        throw makeUpdaterError(tFn, 'updater.errHttpStatus', { status: res.status });
      }
      return res;
    }
    throw makeUpdaterError(tFn, 'updater.errUntrustedRedirect');
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw makeUpdaterError(tFn, 'updater.errTimeout');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function readBoundedBuffer(res, maxBytes, timeoutMs = DOWNLOAD_TIMEOUT_MS, tFn = null) {
  const maxMb = Math.round(maxBytes / 1048576);
  const cl = Number(res.headers && res.headers.get && res.headers.get('content-length'));
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw makeUpdaterError(tFn, 'updater.errFileTooLarge', { mb: maxMb });
  }

  if (res && res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    let timedOut = false;
    let timer = null;
    const armTimer = () => {
      if (timer) clearTimeout(timer);
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          timedOut = true;
          try { reader.cancel(); } catch (_) {}
        }, timeoutMs);
      }
    };

    try {
      while (true) {
        armTimer();
        const { done, value } = await reader.read();
        if (timedOut) {
          throw makeUpdaterError(tFn, 'updater.errDownloadTimeout');
        }
        if (done) break;
        if (!value) continue;
        const chunk = Buffer.isBuffer(value)
          ? value
          : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        total += chunk.length;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (_) {}
          throw makeUpdaterError(tFn, 'updater.errFileTooLarge', { mb: maxMb });
        }
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, total);
    } finally {
      if (timer) clearTimeout(timer);
      try { reader.releaseLock(); } catch (_) {}
    }
  }

  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length > maxBytes) {
    throw makeUpdaterError(tFn, 'updater.errFileTooLarge', { mb: maxMb });
  }
  return buf;
}

function isPathWithinRoot(candidatePath, rootPath, { allowSame = false } = {}) {
  const c = path.resolve(candidatePath);
  const r = path.resolve(rootPath);
  const cmpC = process.platform === 'win32' ? c.toLowerCase() : c;
  const cmpR = process.platform === 'win32' ? r.toLowerCase() : r;
  const prefix = cmpR.endsWith(path.sep) ? cmpR : cmpR + path.sep;
  if (allowSame && cmpC === cmpR) return true;
  return cmpC.startsWith(prefix);
}

function verifyRealParentWithinRoot(targetParentDir, realAppRoot) {
  let cursor = path.resolve(targetParentDir);
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  const realExisting = fs.realpathSync(cursor);
  return isPathWithinRoot(realExisting, realAppRoot, { allowSame: true });
}

function rollbackBackup(replacedFiles, createdFiles, pendingTmpFiles = null) {
  if (pendingTmpFiles) {
    for (const tmpFile of pendingTmpFiles) {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch (_) {}
    }
  }
  for (const target of createdFiles) {
    try {
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch (_) {}
  }
  for (const entry of replacedFiles) {
    try {
      if (entry && entry.backupPath && entry.targetPath && fs.existsSync(entry.backupPath)) {
        fs.mkdirSync(path.dirname(entry.targetPath), { recursive: true });
        fs.copyFileSync(entry.backupPath, entry.targetPath);
      }
    } catch (_) {}
  }
}

function applyFilesWithRollback(appDir, portableRoot, filesMap, opts = {}) {
  const tFn = opts && typeof opts.t === 'function' ? opts.t : null;
  const appRoot = fs.realpathSync(path.resolve(appDir));
  const preserveCustomAssets =
    Boolean(portableRoot && fs.existsSync(path.join(portableRoot, 'characters', 'mask_girl'))) ||
    fs.existsSync(path.join(appRoot, 'assets', 'idle.png'));

  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chibi-pet-backup-'));
  try {
    fs.chmodSync(backupDir, 0o700);
  } catch (_) {}
  const replacedFiles = [];
  const createdFiles = [];
  const pendingTmpFiles = new Set();
  let appliedCount = 0;

  const writeFileTransactionally = (rootReal, rel, data, backupSubdir, { skipIfPreservedAsset = false } = {}) => {
    const normRel = rel.replace(/\//g, path.sep);
    const targetPath = path.resolve(rootReal, normRel);
    if (!isPathWithinRoot(targetPath, rootReal, { allowSame: false })) {
      throw makeUpdaterError(tFn, 'updater.errIllegalTargetPath', { path: rel });
    }
    const targetParent = path.dirname(targetPath);
    if (!verifyRealParentWithinRoot(targetParent, rootReal)) {
      throw makeUpdaterError(tFn, 'updater.errSymlinkEscape', { path: rel });
    }

    let targetExists = false;
    try {
      const lstat = fs.lstatSync(targetPath);
      if (lstat.isSymbolicLink() || lstat.isDirectory()) {
        throw makeUpdaterError(tFn, 'updater.errOverwriteNonFile', { path: rel });
      }
      targetExists = true;
    } catch (statErr) {
      if (statErr && statErr.code !== 'ENOENT') throw statErr;
    }

    if (skipIfPreservedAsset && preserveCustomAssets && rel.toLowerCase().startsWith('assets/') && targetExists) {
      return false;
    }

    if (targetExists) {
      const bakPath = path.join(backupDir, backupSubdir, normRel);
      fs.mkdirSync(path.dirname(bakPath), { recursive: true });
      fs.copyFileSync(targetPath, bakPath);
      replacedFiles.push({ targetPath, backupPath: bakPath });
    } else {
      fs.mkdirSync(targetParent, { recursive: true });
      createdFiles.push(targetPath);
    }

    const realParentAfterMkdir = fs.realpathSync(targetParent);
    if (!isPathWithinRoot(realParentAfterMkdir, rootReal, { allowSame: true })) {
      throw makeUpdaterError(tFn, 'updater.errParentOutOfBounds', { path: rel });
    }

    const tmpFile = `${targetPath}.upd_tmp`;
    pendingTmpFiles.add(tmpFile);
    try {
      fs.writeFileSync(tmpFile, data);
      try {
        fs.renameSync(tmpFile, targetPath);
        pendingTmpFiles.delete(tmpFile);
      } catch (_) {
        fs.writeFileSync(targetPath, data);
      }
    } finally {
      if (pendingTmpFiles.has(tmpFile)) {
        try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_) {}
        pendingTmpFiles.delete(tmpFile);
      }
    }
    return true;
  };

  let portableReal = '';
  if (portableRoot) {
    try {
      const candReal = fs.realpathSync(path.resolve(portableRoot));
      const sameRoot =
        process.platform === 'win32'
          ? candReal.toLowerCase() === appRoot.toLowerCase()
          : candReal === appRoot;
      if (!sameRoot) portableReal = candReal;
    } catch (_) {}
  }

  let portablePluginsReal = '';
  if (portableReal) {
    try {
      const pDir = path.join(portableReal, 'plugins');
      const pStat = fs.lstatSync(pDir);
      if (!pStat.isSymbolicLink() && pStat.isDirectory()) {
        const pReal = fs.realpathSync(pDir);
        if (isPathWithinRoot(pReal, portableReal, { allowSame: false })) {
          portablePluginsReal = pReal;
        }
      }
    } catch (_) {}
  }

  try {
    for (const [rel, data] of filesMap.entries()) {
      if (writeFileTransactionally(appRoot, rel, data, 'app', { skipIfPreservedAsset: true })) {
        appliedCount++;
      }
    }

    // Legacy portable compatibility: if old portable builds had built-in plugin copies under
    // PORTABLE_ROOT/plugins/<builtin>, sync updated built-in plugin files there too so they
    // no longer shadow app/plugins/<builtin>.
    if (portableReal && portablePluginsReal) {
      for (const [rel, data] of filesMap.entries()) {
        const low = rel.toLowerCase();
        if (!low.startsWith('plugins/')) continue;
        const isBuiltinPlugin = ALLOWED_BUILTIN_PLUGIN_PREFIXES.some(
          (pref) => low === pref || low.startsWith(pref)
        );
        if (!isBuiltinPlugin) continue;

        if (low === 'plugins/readme.md') {
          const readmePath = path.resolve(portableReal, rel.replace(/\//g, path.sep));
          try {
            const st = fs.lstatSync(readmePath);
            if (!st.isSymbolicLink() && st.isFile()) {
              writeFileTransactionally(portableReal, rel, data, 'portable');
            }
          } catch (_) {}
          continue;
        }

        const segs = rel.split('/');
        if (segs.length < 3) continue;
        const builtinDir = path.join(portablePluginsReal, segs[1]);
        let hasLegacyDir = false;
        try {
          const dStat = fs.lstatSync(builtinDir);
          if (!dStat.isSymbolicLink() && dStat.isDirectory()) {
            const dReal = fs.realpathSync(builtinDir);
            hasLegacyDir = isPathWithinRoot(dReal, portablePluginsReal, { allowSame: false });
          }
        } catch (_) {}
        if (hasLegacyDir) {
          writeFileTransactionally(portableReal, rel, data, 'portable');
        }
      }
    }
  } catch (err) {
    rollbackBackup(replacedFiles, createdFiles, pendingTmpFiles);
    try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (_) {}
    throw err;
  }

  try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (_) {}
  return appliedCount;
}

function createUpdater({ appDir, portableRoot, repo = DEFAULT_REPO, netFetch, onStateChange, t = null } = {}) {
  const tFn = typeof t === 'function' ? t : null;
  const tr = (key, vars) => translateUpdater(tFn, key, vars);
  const fetchFn =
    netFetch ||
    ((url, init) => {
      const electron = require('electron');
      return electron.net.fetch(url, init);
    });

  let checkPromise = null;
  let activeCheckSilent = true;
  let installPromise = null;
  let pendingPatch = null; // { version, url, sha256, assetName }
  let errorKey = '';
  let errorVars = null;
  let isDefaultReleaseNotes = false;

  const state = {
    repo,
    currentVersion: readInstalledVersion(appDir),
    status: 'idle', // 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready-restart' | 'error'
    latestVersion: '',
    releaseName: '',
    releaseNotes: '',
    releaseUrl: `https://github.com/${repo}/releases`,
    publishedAt: '',
    patchSizeBytes: 0,
    patchAssetName: '',
    requiresFullDownload: false,
    lastCheckedAt: 0,
    error: '',
  };

  function getState() {
    const snap = { ...state };
    if (isDefaultReleaseNotes) {
      snap.releaseNotes = tr('updater.defaultReleaseNotes');
    }
    if (snap.status === 'error' && errorKey) {
      snap.error = tr(errorKey, errorVars);
    }
    return snap;
  }

  function emit() {
    if (typeof onStateChange === 'function') {
      try { onStateChange(getState()); } catch (_) {}
    }
  }

  function setErrorFrom(err, fallbackKey) {
    if (err && typeof err.i18nKey === 'string' && err.i18nKey) {
      errorKey = err.i18nKey;
      errorVars = err.i18nVars || null;
      state.error = tr(errorKey, errorVars);
    } else if (err && typeof err.message === 'string' && err.message.trim()) {
      errorKey = '';
      errorVars = null;
      state.error = err.message.trim();
    } else {
      errorKey = fallbackKey;
      errorVars = null;
      state.error = tr(fallbackKey);
    }
  }

  async function checkForUpdates(opts = {}) {
    const silent = Boolean(opts && opts.silent);
    if (state.status === 'ready-restart') return getState();
    if (checkPromise) {
      if (!silent && activeCheckSilent) {
        activeCheckSilent = false;
        state.status = 'checking';
        state.error = '';
        errorKey = '';
        errorVars = null;
        emit();
      }
      return checkPromise;
    }
    if (installPromise) return getState();

    activeCheckSilent = silent;
    const userAgent = `ChibiDesktopPet/${state.currentVersion}`;
    if (!activeCheckSilent) {
      state.status = 'checking';
      state.error = '';
      errorKey = '';
      errorVars = null;
      emit();
    }

    checkPromise = (async () => {
      try {
        const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
        const res = await fetchWithTimeout(fetchFn, apiUrl, REQUEST_TIMEOUT_MS, {
          Accept: 'application/vnd.github+json',
          'User-Agent': userAgent,
        }, tFn);
        const release = await res.json();
        if (state.status === 'ready-restart') return getState();
        const verInfo = parseSemver(release.tag_name || release.name);
        if (!verInfo) {
          throw makeUpdaterError(tFn, 'updater.errInvalidRemoteVersion');
        }

        const { patchAsset, shaAsset } = selectReleaseAssets(release);
        const rawBody = String(release.body || '');
        const needsFull = !patchAsset || /\[FULL[_ -]?UPGRADE\]/i.test(rawBody);
        const notesSummary = summarizeReleaseNotes(rawBody, tFn);

        state.latestVersion = verInfo.normalized;
        state.releaseName = String(release.name || `v${verInfo.normalized}`).trim();
        state.releaseNotes = notesSummary.text;
        isDefaultReleaseNotes = notesSummary.isDefault;
        state.releaseUrl = isAllowedGithubUrl(release.html_url)
          ? release.html_url
          : `https://github.com/${repo}/releases`;
        state.publishedAt = String(release.published_at || '');
        state.lastCheckedAt = Date.now();
        state.patchSizeBytes = patchAsset ? Number(patchAsset.size) || 0 : 0;
        state.patchAssetName = patchAsset ? patchAsset.name : '';
        state.requiresFullDownload = Boolean(needsFull);
        state.error = '';
        errorKey = '';
        errorVars = null;

        if (compareSemver(verInfo.normalized, state.currentVersion) > 0) {
          state.status = 'available';
          pendingPatch = patchAsset && !needsFull
            ? {
                version: verInfo.normalized,
                url: patchAsset.browser_download_url,
                assetName: patchAsset.name,
                shaAssetUrl: shaAsset ? shaAsset.browser_download_url : '',
                inlineSha256: parseSha256FromText(rawBody, patchAsset.name),
              }
            : null;
        } else {
          state.status = 'up-to-date';
          pendingPatch = null;
        }
        emit();
        return getState();
      } catch (err) {
        if (!activeCheckSilent) {
          state.status = 'error';
          setErrorFrom(err, 'updater.errCheckFailed');
          state.lastCheckedAt = Date.now();
          emit();
        }
        return getState();
      } finally {
        checkPromise = null;
        activeCheckSilent = true;
      }
    })();

    return checkPromise;
  }

  async function installUpdate() {
    if (installPromise) return installPromise;
    if (state.status !== 'available' || !pendingPatch || state.requiresFullDownload) {
      return { ok: false, error: tr('updater.errNoPatchAvailable') };
    }

    const target = { ...pendingPatch };
    const userAgent = `ChibiDesktopPet/${state.currentVersion}`;
    state.status = 'downloading';
    state.error = '';
    errorKey = '';
    errorVars = null;
    emit();

    installPromise = (async () => {
      try {
        let expectedSha = target.inlineSha256 || '';
        if (!expectedSha && target.shaAssetUrl) {
          try {
            const shaRes = await fetchWithTimeout(fetchFn, target.shaAssetUrl, REQUEST_TIMEOUT_MS, {
              'User-Agent': userAgent,
            }, tFn);
            const shaTxt = (await readBoundedBuffer(shaRes, 64 * 1024, DOWNLOAD_TIMEOUT_MS, tFn)).toString('utf8');
            expectedSha = parseSha256FromText(shaTxt, target.assetName);
          } catch (_) {}
        }

        if (!expectedSha) {
          throw makeUpdaterError(tFn, 'updater.errMissingSha256');
        }

        const zipRes = await fetchWithTimeout(fetchFn, target.url, DOWNLOAD_TIMEOUT_MS, {
          Accept: 'application/octet-stream',
          'User-Agent': userAgent,
        }, tFn);
        const zipBuf = await readBoundedBuffer(zipRes, MAX_PATCH_BYTES, DOWNLOAD_TIMEOUT_MS, tFn);

        const actualSha = crypto.createHash('sha256').update(zipBuf).digest('hex').toLowerCase();
        if (actualSha !== expectedSha) {
          throw makeUpdaterError(tFn, 'updater.errSha256Mismatch');
        }

        const rawMap = parseZipBuffer(zipBuf, {
          preservePath: true,
          maxEntries: 512,
          maxBytes: MAX_PATCH_BYTES,
          filterPath: (p) => !p.includes('..') && !p.startsWith('/'),
          t: tFn,
        });
        const filesMap = normalizePatchEntries(rawMap, { t: tFn });
        const count = applyFilesWithRollback(appDir, portableRoot, filesMap, { t: tFn });

        state.status = 'ready-restart';
        state.error = '';
        errorKey = '';
        errorVars = null;
        pendingPatch = null;
        emit();
        return { ok: true, version: target.version, fileCount: count, state: getState() };
      } catch (err) {
        state.status = 'error';
        setErrorFrom(err, 'updater.errApplyFailed');
        emit();
        return { ok: false, error: state.error, state: getState() };
      } finally {
        installPromise = null;
      }
    })();

    return installPromise;
  }

  return {
    getState,
    checkForUpdates,
    installUpdate,
  };
}

module.exports = {
  DEFAULT_REPO,
  parseSemver,
  compareSemver,
  isAllowedGithubUrl,
  normalizePatchRelPath,
  isSafePatchRelPath,
  normalizePatchEntries,
  parseSha256FromText,
  selectReleaseAssets,
  readBoundedBuffer,
  applyFilesWithRollback,
  createUpdater,
};
