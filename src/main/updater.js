// GitHub Releases lightweight app/ patch updater with SHA-256 verification and transactional rollback.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { parseZipBuffer } = require('./chibipack');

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

function isSafePatchRelPath(relPath) {
  if (!relPath || typeof relPath !== 'string') return false;
  const p = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.length > 200 || p.endsWith('/') || p.startsWith('/') || p.includes('..') || p.includes('\0') || /^[a-zA-Z]:/.test(p)) {
    return false;
  }
  const low = p.toLowerCase();
  if (FORBIDDEN_PATCH_PREFIXES.some((prefix) => low === prefix || low.startsWith(prefix))) {
    return false;
  }
  if (low === 'license') return true;
  const ext = path.posix.extname(low);
  return ALLOWED_PATCH_EXTS.has(ext);
}

function normalizePatchEntries(rawEntries) {
  const keys = Array.from(rawEntries.keys());
  if (keys.length === 0) throw new Error('補丁壓縮包內沒有可用檔案');
  const allUnderApp = keys.every((k) => k.toLowerCase().startsWith('app/'));
  const cleanMap = new Map();
  for (const [k, buf] of rawEntries.entries()) {
    const rel = allUnderApp ? k.slice(4) : k;
    if (!isSafePatchRelPath(rel)) {
      throw new Error(`補丁包含未授權或危險路徑：${rel}`);
    }
    cleanMap.set(rel, buf);
  }
  const hasCode = Array.from(cleanMap.keys()).some((k) => k === 'main.js' || k.endsWith('.js') || k.endsWith('.html'));
  if (!hasCode) {
    throw new Error('補丁內容缺少核心程式檔，已中止套用');
  }
  if (cleanMap.has('package.json')) {
    try {
      JSON.parse(cleanMap.get('package.json').toString('utf8'));
    } catch (_) {
      throw new Error('補丁內的 package.json 格式無效');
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

function summarizeReleaseNotes(body) {
  const cleaned = String(body || '')
    .replace(/\r\n/g, '\n')
    .replace(/^#+\s*/gm, '')
    .replace(/SHA-?256\s*[:=]\s*[a-fA-F0-9]{64}.*$/gim, '')
    .trim();
  if (!cleaned) return '包含功能優化與穩定性修復。';
  return cleaned.length > 600 ? cleaned.slice(0, 600) + '…' : cleaned;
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

async function fetchWithTimeout(fetchFn, url, timeoutMs, headers) {
  if (!isAllowedGithubUrl(url)) {
    throw new Error('更新來源不在受信任的 GitHub 網域清單內');
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { headers, signal: ac.signal });
    if (res.url && !isAllowedGithubUrl(res.url)) {
      throw new Error('更新重新導向超出受信任網域');
    }
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) {
        throw new Error('GitHub 連線次數暫時達上限，請稍後再試');
      }
      if (res.status === 404) {
        throw new Error('尚未在 GitHub 發佈可下載的 Release');
      }
      throw new Error(`檢查更新失敗 (HTTP ${res.status})`);
    }
    return res;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('連線逾時，請檢查網路狀態');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function readBoundedBuffer(res, maxBytes) {
  const cl = Number(res.headers && res.headers.get && res.headers.get('content-length'));
  if (Number.isFinite(cl) && cl > maxBytes) {
    throw new Error(`更新檔案超過 ${Math.round(maxBytes / 1048576)} MB 上限`);
  }
  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length > maxBytes) {
    throw new Error(`更新檔案超過 ${Math.round(maxBytes / 1048576)} MB 上限`);
  }
  return buf;
}

function rollbackBackup(appRoot, backupDir, replacedFiles, createdFiles) {
  for (const rel of createdFiles) {
    try {
      const target = path.join(appRoot, rel);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch (_) {}
  }
  for (const rel of replacedFiles) {
    try {
      const src = path.join(backupDir, rel);
      const dst = path.join(appRoot, rel);
      if (fs.existsSync(src)) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }
    } catch (_) {}
  }
}

function applyFilesWithRollback(appDir, portableRoot, filesMap) {
  const appRoot = path.resolve(appDir);
  const preserveCustomAssets =
    fs.existsSync(path.join(portableRoot, 'characters', 'mask_girl')) ||
    fs.existsSync(path.join(appRoot, 'assets', 'idle.png'));

  const backupDir = path.join(os.tmpdir(), `chibi-pet-backup-${Date.now()}`);
  fs.mkdirSync(backupDir, { recursive: true });
  const replacedFiles = [];
  const createdFiles = [];
  let appliedCount = 0;

  try {
    for (const [rel, data] of filesMap.entries()) {
      const normRel = rel.replace(/\//g, path.sep);
      const targetPath = path.resolve(appRoot, normRel);
      if (!targetPath.startsWith(appRoot + path.sep)) {
        throw new Error(`拒絕寫入非法目標路徑：${rel}`);
      }
      if (preserveCustomAssets && rel.toLowerCase().startsWith('assets/') && fs.existsSync(targetPath)) {
        continue;
      }

      if (fs.existsSync(targetPath)) {
        const bakPath = path.join(backupDir, normRel);
        fs.mkdirSync(path.dirname(bakPath), { recursive: true });
        fs.copyFileSync(targetPath, bakPath);
        replacedFiles.push(normRel);
      } else {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        createdFiles.push(normRel);
      }

      const tmpFile = `${targetPath}.upd_tmp`;
      fs.writeFileSync(tmpFile, data);
      try {
        fs.renameSync(tmpFile, targetPath);
      } catch (_) {
        fs.writeFileSync(targetPath, data);
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      }
      appliedCount++;
    }
  } catch (err) {
    rollbackBackup(appRoot, backupDir, replacedFiles, createdFiles);
    try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (_) {}
    throw err;
  }

  try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (_) {}
  return appliedCount;
}

function createUpdater({ appDir, portableRoot, repo = DEFAULT_REPO, netFetch, onStateChange } = {}) {
  const fetchFn =
    netFetch ||
    ((url, init) => {
      const electron = require('electron');
      return electron.net.fetch(url, init);
    });

  let checkPromise = null;
  let installPromise = null;
  let pendingPatch = null; // { version, url, sha256, assetName }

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

  function emit() {
    if (typeof onStateChange === 'function') {
      try { onStateChange({ ...state }); } catch (_) {}
    }
  }

  function getState() {
    return { ...state };
  }

  async function checkForUpdates(opts = {}) {
    const silent = Boolean(opts && opts.silent);
    if (checkPromise) return checkPromise;
    if (installPromise) return getState();

    const userAgent = `ChibiDesktopPet/${state.currentVersion}`;
    if (!silent) {
      state.status = 'checking';
      state.error = '';
      emit();
    }

    checkPromise = (async () => {
      try {
        const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
        const res = await fetchWithTimeout(fetchFn, apiUrl, REQUEST_TIMEOUT_MS, {
          Accept: 'application/vnd.github+json',
          'User-Agent': userAgent,
        });
        const release = await res.json();
        const verInfo = parseSemver(release.tag_name || release.name);
        if (!verInfo) {
          throw new Error('無法解析遠端版本號碼');
        }

        const { patchAsset, shaAsset } = selectReleaseAssets(release);
        const rawBody = String(release.body || '');
        const needsFull = !patchAsset || /\[FULL[_ -]?UPGRADE\]/i.test(rawBody);

        state.latestVersion = verInfo.normalized;
        state.releaseName = String(release.name || `v${verInfo.normalized}`).trim();
        state.releaseNotes = summarizeReleaseNotes(rawBody);
        state.releaseUrl = isAllowedGithubUrl(release.html_url)
          ? release.html_url
          : `https://github.com/${repo}/releases`;
        state.publishedAt = String(release.published_at || '');
        state.lastCheckedAt = Date.now();
        state.patchSizeBytes = patchAsset ? Number(patchAsset.size) || 0 : 0;
        state.patchAssetName = patchAsset ? patchAsset.name : '';
        state.requiresFullDownload = Boolean(needsFull);
        state.error = '';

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
        if (!silent) {
          state.status = 'error';
          state.error = (err && err.message) || '檢查更新失敗';
          state.lastCheckedAt = Date.now();
          emit();
        }
        return getState();
      } finally {
        checkPromise = null;
      }
    })();

    return checkPromise;
  }

  async function installUpdate() {
    if (installPromise) return installPromise;
    if (state.status !== 'available' || !pendingPatch || state.requiresFullDownload) {
      return { ok: false, error: '目前沒有可一鍵套用的補丁更新' };
    }

    const target = { ...pendingPatch };
    const userAgent = `ChibiDesktopPet/${state.currentVersion}`;
    state.status = 'downloading';
    state.error = '';
    emit();

    installPromise = (async () => {
      try {
        let expectedSha = target.inlineSha256 || '';
        if (!expectedSha && target.shaAssetUrl) {
          try {
            const shaRes = await fetchWithTimeout(fetchFn, target.shaAssetUrl, REQUEST_TIMEOUT_MS, {
              'User-Agent': userAgent,
            });
            const shaTxt = (await readBoundedBuffer(shaRes, 64 * 1024)).toString('utf8');
            expectedSha = parseSha256FromText(shaTxt, target.assetName);
          } catch (_) {}
        }

        const zipRes = await fetchWithTimeout(fetchFn, target.url, DOWNLOAD_TIMEOUT_MS, {
          Accept: 'application/octet-stream',
          'User-Agent': userAgent,
        });
        const zipBuf = await readBoundedBuffer(zipRes, MAX_PATCH_BYTES);

        if (expectedSha) {
          const actualSha = crypto.createHash('sha256').update(zipBuf).digest('hex').toLowerCase();
          if (actualSha !== expectedSha) {
            throw new Error('更新檔 SHA-256 校驗不符，為確保安全已取消安裝');
          }
        }

        const rawMap = parseZipBuffer(zipBuf, {
          preservePath: true,
          maxEntries: 512,
          maxBytes: MAX_PATCH_BYTES,
          filterPath: (p) => !p.includes('..') && !p.startsWith('/'),
        });
        const filesMap = normalizePatchEntries(rawMap);
        const count = applyFilesWithRollback(appDir, portableRoot, filesMap);

        state.status = 'ready-restart';
        state.error = '';
        pendingPatch = null;
        emit();
        return { ok: true, version: target.version, fileCount: count, state: getState() };
      } catch (err) {
        state.status = 'error';
        state.error = (err && err.message) || '套用更新失敗';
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
  isSafePatchRelPath,
  normalizePatchEntries,
  parseSha256FromText,
  selectReleaseAssets,
  createUpdater,
};
