// Cross-platform zero-dependency .chibipack (ZIP) packager/installer + dialogues.json manager.
// Uses Node built-in zlib only — works identically on Windows & macOS with zero npm dependencies!
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { sanitizeDialogues } = require('../../shared_presets');
const { interpolate, isStrictSubpath } = require('./utils');
const { sanitizeParametricRig } = require('../shared/rig_schema');

const MAX_PACK_BYTES = 50 * 1024 * 1024; // 50 MB hard cap
const MAX_SINGLE_PNG_BYTES = 15 * 1024 * 1024; // 15 MB hard cap for single PNG drop
const MAX_PERSONA_LEN = 4000;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_IHDR = Buffer.from('IHDR', 'ascii');
const MAX_PNG_DIM = 4096;
const SINGLE_PNG_CANVAS_SIZE = 512;
const SINGLE_PNG_TARGET_H = 420;
const SINGLE_PNG_MAX_W = 440;
const SINGLE_PNG_FEET_X = 256;
const SINGLE_PNG_FEET_Y = 490;
const TRAY_ICON_SIZE = 64;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const WIN_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const ALLOWED_RIG_PROFILES = new Set([
  'generic',
  'custom_calibrated',
  'parametric_9pose',
  'precision_9pose',
  'mask_girl_full',
]);
const ALLOWED_ANCHOR_KEYS = [
  'feetX', 'feetY',
  'sitAnchorX', 'sitAnchorY', 'sitSeatY',
  'pinchX', 'pinchY',
  'highPinchX', 'highPinchY', 'highFeetX', 'highFeetY',
  'fallAnchorX', 'fallAnchorY', 'fallHeadX', 'fallHeadY',
];
const ALLOWED_PACK_FILES = new Set([
  'idle.png',
  'blink.png',
  'happy.png',
  'sitting.png',
  'sitting_blink.png',
  'sitting_happy.png',
  'dangling.png',
  'dangling_body.png',
  'dangling_arm_l.png',
  'dangling_arm_r.png',
  'dangling_high.png',
  'dangling_high_body.png',
  'dangling_high_head.png',
  'dangling_high_mask.png',
  'dangling_high_arm_l.png',
  'dangling_high_arm_r.png',
  'falling.png',
  'tray_icon.png',
  'character.json',
  'dialogues.json',
]);

const CHIBIPACK_FALLBACK_MESSAGES = Object.freeze({
  'chibipack.errInvalidZip': '無效的壓縮檔',
  'chibipack.errMissingEocd': '找不到 ZIP 目錄表，請確認檔案未損毀',
  'chibipack.errInvalidDirectory': '壓縮檔內檔案數量或目錄位置異常',
  'chibipack.errCorruptDirectory': '壓縮檔目錄損毀',
  'chibipack.errTruncatedName': '壓縮檔檔名表截斷',
  'chibipack.errIllegalPath': '壓縮檔包含非法路徑：{path}',
  'chibipack.errDuplicatePath': '壓縮檔包含重複檔案路徑：{path}',
  'chibipack.errUnzipTooLarge': '壓縮檔解壓容量超過 {mb} MB 上限',
  'chibipack.errBadHeader': '檔案標頭異常：{file}',
  'chibipack.errTruncatedData': '檔案資料截斷：{file}',
  'chibipack.errInflateTooLarge': '壓縮檔解壓容量超過上限或資料異常：{file}',
  'chibipack.errInflateFailed': '壓縮檔解壓失敗：{file}',
  'chibipack.errUnsupportedMethod': '不支援的壓縮格式 (method={method})',
  'chibipack.errSizeMismatch': '解壓大小不一致：{file}',
  'chibipack.errCrcMismatch': '檔案校驗失敗 (CRC-32)：{file}',
  'chibipack.errPackNotFound': '找不到指定的 .chibipack 檔案',
  'chibipack.errNotAFile': '指定的路徑不是有效的 .chibipack 檔案（不可為資料夾）',
  'chibipack.errFileTooLarge': '檔案超過 {mb} MB 上限',
  'chibipack.errMissingIdle': '角色包內缺少必要的 idle.png',
  'chibipack.errInvalidPng': '角色包內的 {file} 不是有效的 PNG 圖檔',
  'chibipack.errInvalidSinglePng': '檔案不是有效的 PNG 圖檔，或圖片尺寸超過 4096×4096 上限',
  'chibipack.errEmptyTransparentPng': '這張 PNG 圖片完全透明，無法擷取角色圖案',
  'chibipack.errInspectFailed': '解析 .chibipack 失敗',
  'chibipack.errPackDirNotFound': '找不到角色包資料夾',
  'chibipack.errDirMissingIdle': '角色資料夾內缺少必要的 idle.png',
  'chibipack.errInvalidCharIdPath': '無效的角色 ID 路徑',
  'chibipack.errInstallFailed': '安裝 .chibipack 失敗',
  'chibipack.errCharDirNotFound': '找不到角色資料夾',
  'chibipack.errSaveDialoguesFailed': '儲存台詞失敗',
});

function translatePack(tFn, key, vars) {
  if (typeof tFn === 'function') {
    const out = tFn(key, vars);
    if (typeof out === 'string' && out && out !== key) return out;
  }
  const fb = CHIBIPACK_FALLBACK_MESSAGES[key];
  return fb ? interpolate(fb, vars) : key;
}

function makePackError(tFn, key, vars) {
  const err = new Error(translatePack(tFn, key, vars));
  err.i18nKey = key;
  err.i18nVars = vars || null;
  return err;
}

function hasPngMagic(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC);
}

function isValidPngBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33) return false;
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) return false;
  if (buf.readUInt32BE(8) !== 13) return false;
  if (!buf.subarray(12, 16).equals(PNG_IHDR)) return false;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width >= 1 && width <= MAX_PNG_DIM && height >= 1 && height <= MAX_PNG_DIM;
}

function measureBgraAlphaBounds(bmp, width, height) {
  if (!Buffer.isBuffer(bmp) || width < 1 || height < 1 || bmp.length < width * height * 4) {
    return null;
  }
  const scan = (threshold) => {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      const rowOff = y * width * 4;
      for (let x = 0; x < width; x++) {
        if (bmp[rowOff + x * 4 + 3] > threshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return maxX >= minX && maxY >= minY ? { minX, minY, maxX, maxY } : null;
  };
  return scan(16) || scan(0);
}

function prepareSinglePngAssets(rawBuf, nativeImage, tFn) {
  if (!isValidPngBuffer(rawBuf)) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
  }
  if (!nativeImage || typeof nativeImage.createFromBuffer !== 'function') {
    return { ok: true, idlePng: rawBuf, trayPng: rawBuf, autoAlign: true };
  }
  try {
    const srcImg = nativeImage.createFromBuffer(rawBuf);
    if (!srcImg || srcImg.isEmpty()) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
    }
    const size = srcImg.getSize();
    const iw = size && typeof size.width === 'number' ? size.width : 0;
    const ih = size && typeof size.height === 'number' ? size.height : 0;
    if (iw < 1 || ih < 1 || iw > MAX_PNG_DIM || ih > MAX_PNG_DIM) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
    }
    const bmp = srcImg.toBitmap();
    if (!Buffer.isBuffer(bmp) || bmp.length < iw * ih * 4) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
    }
    const bounds = measureBgraAlphaBounds(bmp, iw, ih);
    if (!bounds) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errEmptyTransparentPng') };
    }
    const cropW = bounds.maxX - bounds.minX + 1;
    const cropH = bounds.maxY - bounds.minY + 1;
    const cropped =
      bounds.minX === 0 && bounds.minY === 0 && cropW === iw && cropH === ih
        ? srcImg
        : srcImg.crop({ x: bounds.minX, y: bounds.minY, width: cropW, height: cropH });

    const scale = Math.min(SINGLE_PNG_TARGET_H / cropH, SINGLE_PNG_MAX_W / cropW);
    const targetW = Math.max(1, Math.min(SINGLE_PNG_CANVAS_SIZE, Math.round(cropW * scale)));
    const targetH = Math.max(1, Math.min(SINGLE_PNG_CANVAS_SIZE, Math.round(cropH * scale)));
    const scaled =
      cropW === targetW && cropH === targetH
        ? cropped
        : cropped.resize({ width: targetW, height: targetH, quality: 'best' });

    const scaledSize = scaled.getSize();
    const sw = Math.max(1, Math.min(SINGLE_PNG_CANVAS_SIZE, scaledSize.width || targetW));
    const sh = Math.max(1, Math.min(SINGLE_PNG_CANVAS_SIZE, scaledSize.height || targetH));
    const scaledBmp = scaled.toBitmap();
    if (!Buffer.isBuffer(scaledBmp) || scaledBmp.length < sw * sh * 4) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
    }

    const dstX = Math.max(
      0,
      Math.min(SINGLE_PNG_CANVAS_SIZE - sw, Math.round(SINGLE_PNG_FEET_X - sw * 0.5))
    );
    const dstY = Math.max(
      0,
      Math.min(SINGLE_PNG_CANVAS_SIZE - sh, Math.round(SINGLE_PNG_FEET_Y - sh))
    );
    const canvasBmp = Buffer.alloc(SINGLE_PNG_CANVAS_SIZE * SINGLE_PNG_CANVAS_SIZE * 4);
    const srcStride = (scaledSize.width || sw) * 4;
    const dstStride = SINGLE_PNG_CANVAS_SIZE * 4;
    const copyBytes = Math.min(sw, SINGLE_PNG_CANVAS_SIZE - dstX) * 4;
    const copyRows = Math.min(sh, SINGLE_PNG_CANVAS_SIZE - dstY);
    for (let row = 0; row < copyRows; row++) {
      const srcOff = row * srcStride;
      const dstOff = (dstY + row) * dstStride + dstX * 4;
      scaledBmp.copy(canvasBmp, dstOff, srcOff, srcOff + copyBytes);
    }

    const centeredImg = nativeImage.createFromBitmap(canvasBmp, {
      width: SINGLE_PNG_CANVAS_SIZE,
      height: SINGLE_PNG_CANVAS_SIZE,
    });
    const idlePng = centeredImg.toPNG();
    if (!isValidPngBuffer(idlePng)) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
    }

    // Generate crisp 64x64 tray_icon.png framed around the upper/head section of the centered sprite
    const traySide = Math.max(
      160,
      Math.min(SINGLE_PNG_CANVAS_SIZE, Math.round(Math.max(sw, sh) * 0.78))
    );
    const trayX = Math.max(
      0,
      Math.min(SINGLE_PNG_CANVAS_SIZE - traySide, Math.round(SINGLE_PNG_FEET_X - traySide * 0.5))
    );
    const trayY = Math.max(
      0,
      Math.min(SINGLE_PNG_CANVAS_SIZE - traySide, Math.round(dstY - traySide * 0.05))
    );
    const trayCrop = centeredImg.crop({ x: trayX, y: trayY, width: traySide, height: traySide });
    const trayImg = trayCrop.resize({ width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE, quality: 'best' });
    const trayPng = trayImg.toPNG();

    return {
      ok: true,
      idlePng,
      trayPng: isValidPngBuffer(trayPng) ? trayPng : idlePng,
      autoAlign: false,
      width: iw,
      height: ih,
      bounds,
    };
  } catch (_) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
  }
}

function normalizeZipEntryPath(rawStr) {
  if (typeof rawStr !== 'string' || !rawStr) return { kind: 'invalid' };
  if (rawStr.includes('\0') || rawStr.includes('\\') || rawStr.startsWith('/') || /^[a-zA-Z]:/.test(rawStr)) {
    return { kind: 'invalid' };
  }
  if (rawStr.endsWith('/')) {
    const dirBody = rawStr.slice(0, -1).replace(/^(?:\.\/)+/, '');
    if (dirBody.includes('..')) return { kind: 'invalid' };
    return { kind: 'dir' };
  }
  const stripped = rawStr.replace(/^(?:\.\/)+/, '');
  if (!stripped || stripped === '.' || stripped === '..') return { kind: 'invalid' };
  const rawSegs = stripped.split('/');
  for (const seg of rawSegs) {
    if (!seg || seg === '.' || seg === '..') return { kind: 'invalid' };
  }
  const normalized = path.posix.normalize(stripped);
  if (
    !normalized ||
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.startsWith('/') ||
    normalized.includes('\\') ||
    /^[a-zA-Z]:/.test(normalized)
  ) {
    return { kind: 'invalid' };
  }
  return { kind: 'file', path: normalized };
}

function clampFinite(v, lo, hi, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
}

function sanitizeCharacterConfig(rawCfg, id, name, { allowPersona = false } = {}) {
  const cfg = rawCfg && typeof rawCfg === 'object' && !Array.isArray(rawCfg) ? rawCfg : {};
  const out = { id, name };

  if (typeof cfg.nameKey === 'string') {
    const nk = cfg.nameKey.trim().slice(0, 100);
    if (nk && /^[a-zA-Z0-9_.-]+$/.test(nk) && !nk.split('.').some((s) => !s || FORBIDDEN_KEYS.has(s))) {
      out.nameKey = nk;
    }
  }
  if (cfg.i18n && typeof cfg.i18n === 'object' && !Array.isArray(cfg.i18n)) {
    const cleanI18n = {};
    for (const [loc, block] of Object.entries(cfg.i18n)) {
      if (!loc || FORBIDDEN_KEYS.has(loc) || !/^[a-zA-Z0-9_-]{2,16}$/.test(loc)) continue;
      if (typeof block === 'string' && block.trim()) {
        cleanI18n[loc] = { name: block.trim().slice(0, 48) };
      } else if (
        block &&
        typeof block === 'object' &&
        !Array.isArray(block) &&
        typeof block.name === 'string' &&
        block.name.trim()
      ) {
        cleanI18n[loc] = { name: block.name.trim().slice(0, 48) };
      }
    }
    if (Object.keys(cleanI18n).length > 0) out.i18n = cleanI18n;
  }

  if (typeof cfg.rigProfile === 'string' && ALLOWED_RIG_PROFILES.has(cfg.rigProfile)) {
    out.rigProfile = cfg.rigProfile;
  }
  if (typeof cfg.spriteSize === 'number' && Number.isFinite(cfg.spriteSize)) {
    out.spriteSize = Math.round(Math.max(64, Math.min(2048, cfg.spriteSize)));
  }
  if (typeof cfg.autoAlign === 'boolean') {
    out.autoAlign = cfg.autoAlign;
  }

  if (cfg.eyes && typeof cfg.eyes === 'object' && !Array.isArray(cfg.eyes)) {
    const leftX = clampFinite(cfg.eyes.leftX, 30, 480, null);
    const leftY = clampFinite(cfg.eyes.leftY, 30, 480, null);
    const rightX = clampFinite(cfg.eyes.rightX, 30, 480, null);
    const rightY = clampFinite(cfg.eyes.rightY, 30, 480, null);
    if (leftX !== null && leftY !== null && rightX !== null && rightY !== null) {
      out.eyes = {
        leftX,
        leftY,
        rightX,
        rightY,
        radius: clampFinite(cfg.eyes.radius, 8, 42, 18),
      };
    }
  }

  if (cfg.anchors && typeof cfg.anchors === 'object' && !Array.isArray(cfg.anchors)) {
    const anchors = {};
    for (const k of ALLOWED_ANCHOR_KEYS) {
      const val = clampFinite(cfg.anchors[k], 10, 510, null);
      if (val !== null) anchors[k] = val;
    }
    if (Object.keys(anchors).length > 0) out.anchors = anchors;
  }

  if (cfg.headRegion && typeof cfg.headRegion === 'object' && !Array.isArray(cfg.headRegion)) {
    let minX = clampFinite(cfg.headRegion.minX, 0, 512, 96);
    let maxX = clampFinite(cfg.headRegion.maxX, 0, 512, 416);
    let minY = clampFinite(cfg.headRegion.minY, 0, 512, 20);
    let maxY = clampFinite(cfg.headRegion.maxY, 0, 512, 210);
    if (minX > maxX) [minX, maxX] = [maxX, minX];
    if (minY > maxY) [minY, maxY] = [maxY, minY];
    out.headRegion = { minX, maxX, minY, maxY };
  }

  if (cfg.cheeks && typeof cfg.cheeks === 'object' && !Array.isArray(cfg.cheeks)) {
    const sanitizePair = (pair) => {
      if (!pair || typeof pair !== 'object' || Array.isArray(pair)) return null;
      let leftX = clampFinite(pair.leftX, 30, 480, null);
      let rightX = clampFinite(pair.rightX, 30, 480, null);
      const y = clampFinite(pair.y, 40, 460, null);
      if (leftX === null || rightX === null || y === null) return null;
      if (leftX > rightX) [leftX, rightX] = [rightX, leftX];
      return { leftX, rightX, y };
    };
    const standing = sanitizePair(cfg.cheeks.standing);
    const sitting = sanitizePair(cfg.cheeks.sitting);
    if (standing) {
      out.cheeks = sitting ? { standing, sitting } : { standing };
    }
  }

  if (cfg.rig && typeof cfg.rig === 'object' && !Array.isArray(cfg.rig)) {
    const cleanRig = sanitizeParametricRig(cfg.rig);
    if (cleanRig) out.rig = cleanRig;
  }

  if (allowPersona && typeof cfg.persona === 'string' && cfg.persona.trim()) {
    out.persona = cfg.persona.trim().slice(0, MAX_PERSONA_LEN);
  }

  return out;
}

// --- Minimal CRC32 table for standard ZIP compliance ---
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Write a standard ZIP archive from [{ name: string, data: Buffer }]
function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const checksum = crc32(raw);
    const deflated = zlib.deflateRawSync(raw, { level: 6 });
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;

    // Local File Header (30 bytes + name)
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(checksum, 14);
    lh.writeUInt32LE(payload.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localParts.push(lh, nameBuf, payload);

    // Central Directory Header (46 bytes + name)
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(checksum, 16);
    ch.writeUInt32LE(payload.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);

    centralParts.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

// Parse standard ZIP buffer (supports STORE=0 & DEFLATE=8, with CRC-32 & ZIP-bomb guards)
function parseZipBuffer(buf, opts = {}) {
  const tFn = opts && typeof opts.t === 'function' ? opts.t : null;
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw makePackError(tFn, 'chibipack.errInvalidZip');
  }
  const maxEntries = Math.max(1, Number(opts.maxEntries) || 128);
  const maxBytes = Math.max(1024, Number(opts.maxBytes) || MAX_PACK_BYTES);
  const maxMb = Math.round(maxBytes / 1048576);
  const preservePath = Boolean(opts.preservePath);
  const filterPath = typeof opts.filterPath === 'function' ? opts.filterPath : null;

  // Find End of Central Directory (EOCD) with strict comment-length alignment to EOF
  let eocdPos = -1;
  const searchStart = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= searchStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      const zipCommentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + zipCommentLen === buf.length) {
        eocdPos = i;
        break;
      }
    }
  }
  if (eocdPos < 0) throw makePackError(tFn, 'chibipack.errMissingEocd');

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (totalEntries === 0 || totalEntries > maxEntries || cdOffset >= eocdPos || cdOffset + cdSize > eocdPos) {
    throw makePackError(tFn, 'chibipack.errInvalidDirectory');
  }

  const files = new Map();
  const seenLower = new Set();
  let pos = cdOffset;
  let actualTotal = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > eocdPos || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw makePackError(tFn, 'chibipack.errCorruptDirectory');
    }
    const method = buf.readUInt16LE(pos + 10);
    const expectedCrc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);

    if (pos + 46 + nameLen + extraLen + commentLen > eocdPos) {
      throw makePackError(tFn, 'chibipack.errTruncatedName');
    }
    const rawStr = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    const normResult = normalizeZipEntryPath(rawStr);
    if (normResult.kind === 'dir') continue;
    if (normResult.kind !== 'file') {
      if (preservePath) {
        throw makePackError(tFn, 'chibipack.errIllegalPath', { path: rawStr });
      }
      continue;
    }

    const normPath = normResult.path;
    if (!preservePath && (normPath.startsWith('__MACOSX/') || normPath.includes('/__MACOSX/'))) {
      continue;
    }

    const entryKey = preservePath ? normPath : path.posix.basename(normPath).toLowerCase();
    if (filterPath) {
      if (!filterPath(entryKey)) continue;
    } else if (!preservePath && !ALLOWED_PACK_FILES.has(entryKey)) {
      continue;
    }

    const lowerKey = entryKey.toLowerCase();
    if (seenLower.has(lowerKey)) {
      throw makePackError(tFn, 'chibipack.errDuplicatePath', { path: entryKey });
    }
    seenLower.add(lowerKey);

    const remainingQuota = maxBytes - actualTotal;
    if (remainingQuota <= 0 || uncompSize > remainingQuota) {
      throw makePackError(tFn, 'chibipack.errUnzipTooLarge', { mb: maxMb });
    }

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw makePackError(tFn, 'chibipack.errBadHeader', { file: entryKey });
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    if (dataStart < 0 || dataStart + compSize > buf.length) {
      throw makePackError(tFn, 'chibipack.errTruncatedData', { file: entryKey });
    }
    const compBuf = buf.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) {
      if (compBuf.length > remainingQuota) {
        throw makePackError(tFn, 'chibipack.errUnzipTooLarge', { mb: maxMb });
      }
      data = Buffer.from(compBuf);
    } else if (method === 8) {
      const inflateCap = Math.min(uncompSize + 1, remainingQuota);
      try {
        data = zlib.inflateRawSync(compBuf, { maxOutputLength: inflateCap });
      } catch (err) {
        if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|length/i.test(String(err.message || '')))) {
          throw makePackError(tFn, 'chibipack.errInflateTooLarge', { file: entryKey });
        }
        throw makePackError(tFn, 'chibipack.errInflateFailed', { file: entryKey });
      }
    } else {
      throw makePackError(tFn, 'chibipack.errUnsupportedMethod', { method });
    }
    if (data.length !== uncompSize) {
      throw makePackError(tFn, 'chibipack.errSizeMismatch', { file: entryKey });
    }
    actualTotal += data.length;
    if (actualTotal > maxBytes) {
      throw makePackError(tFn, 'chibipack.errUnzipTooLarge', { mb: maxMb });
    }
    if (crc32(data) !== expectedCrc) {
      throw makePackError(tFn, 'chibipack.errCrcMismatch', { file: entryKey });
    }
    files.set(entryKey, data);
  }
  return files;
}

function sanitizePackId(raw, fallbackPrefix = 'char') {
  let clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  if (!clean) {
    return `${fallbackPrefix}_${Date.now().toString(36)}`;
  }
  if (WIN_RESERVED_DEVICE_RE.test(clean)) {
    clean = `${fallbackPrefix}_${clean}`.slice(0, 42);
  }
  return clean;
}

function readAndValidateChibiPack(packFilePath, opts = {}) {
  const tFn = opts && typeof opts.t === 'function' ? opts.t : null;
  if (!packFilePath || !fs.existsSync(packFilePath)) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errPackNotFound') };
  }
  const stat = fs.statSync(packFilePath);
  if (!stat.isFile()) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errNotAFile') };
  }
  if (stat.size > MAX_PACK_BYTES) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errFileTooLarge', { mb: Math.round(MAX_PACK_BYTES / 1048576) }) };
  }
  const rawBuf = fs.readFileSync(packFilePath);
  const files = parseZipBuffer(rawBuf, { t: tFn });
  if (!files.has('idle.png')) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errMissingIdle') };
  }
  for (const [fname, data] of files.entries()) {
    if (fname.endsWith('.png') && !isValidPngBuffer(data)) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidPng', { file: fname }) };
    }
  }

  let cfg = {};
  if (files.has('character.json')) {
    try {
      const parsed = JSON.parse(files.get('character.json').toString('utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cfg = parsed;
    } catch (_) {}
  }

  const baseFileId = path.basename(packFilePath, path.extname(packFilePath));
  const id = sanitizePackId(cfg.id || baseFileId);
  const name = String(cfg.name || baseFileId || id).trim().slice(0, 48) || id;
  const persona = typeof cfg.persona === 'string' ? cfg.persona.trim().slice(0, MAX_PERSONA_LEN) : '';
  return { ok: true, files, cfg, id, name, persona };
}

function inspectChibiPack(packFilePath, opts = {}) {
  const tFn = opts && typeof opts.t === 'function' ? opts.t : null;
  try {
    const parsed = readAndValidateChibiPack(packFilePath, { t: tFn });
    if (!parsed.ok) return parsed;
    const personaPreview =
      parsed.persona.length > 200 ? `${parsed.persona.slice(0, 200)}…` : parsed.persona;
    return {
      ok: true,
      id: parsed.id,
      name: parsed.name,
      hasPersona: Boolean(parsed.persona),
      personaLength: parsed.persona.length,
      personaPreview,
      fileCount: parsed.files.size,
    };
  } catch (err) {
    return { ok: false, error: (err && err.message) || translatePack(tFn, 'chibipack.errInspectFailed') };
  }
}

function exportChibiPack(packDir, outPath, meta = {}) {
  const tFn = meta && typeof meta.t === 'function' ? meta.t : null;
  if (!packDir) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errPackDirNotFound') };
  }
  let dirStat;
  try {
    dirStat = fs.lstatSync(packDir);
  } catch (_) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errPackDirNotFound') };
  }
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errPackDirNotFound') };
  }
  let packDirReal;
  try {
    packDirReal = fs.realpathSync(packDir);
  } catch (_) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errPackDirNotFound') };
  }

  const entries = [];
  const dirEntries = fs.readdirSync(packDir, { withFileTypes: true });
  let hasIdle = false;
  let hasCharJson = false;

  for (const ent of dirEntries) {
    if (ent.isSymbolicLink() || !ent.isFile()) continue;
    const low = ent.name.toLowerCase();
    if (!ALLOWED_PACK_FILES.has(low)) continue;
    const fp = path.join(packDir, ent.name);
    let fpStat;
    let fpReal;
    try {
      fpStat = fs.lstatSync(fp);
      if (fpStat.isSymbolicLink() || !fpStat.isFile()) continue;
      fpReal = fs.realpathSync(fp);
    } catch (_) {
      continue;
    }
    if (!isStrictSubpath(fpReal, packDirReal)) continue;
    if (low === 'idle.png') hasIdle = true;
    if (low === 'character.json') hasCharJson = true;
    entries.push({ name: low, data: fs.readFileSync(fpReal) });
  }
  if (!hasIdle) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errDirMissingIdle') };
  }
  if (!hasCharJson) {
    const synth = {
      id: sanitizePackId(meta.id || path.basename(packDir)),
      name: String(meta.name || path.basename(packDir)).trim().slice(0, 48),
      rigProfile: meta.rigProfile || 'generic',
    };
    entries.push({ name: 'character.json', data: Buffer.from(JSON.stringify(synth, null, 2), 'utf8') });
  }

  try {
    const outStat = fs.lstatSync(outPath);
    if (outStat.isSymbolicLink() || !outStat.isFile()) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errNotAFile') };
    }
  } catch (e) {
    if (!e || e.code !== 'ENOENT') {
      return { ok: false, error: (e && e.message) || translatePack(tFn, 'chibipack.errNotAFile') };
    }
  }

  const zipBuf = createZipBuffer(entries);
  fs.writeFileSync(outPath, zipBuf);
  return { ok: true, outPath, sizeBytes: zipBuf.length, fileCount: entries.length };
}

function installChibiPack(
  packFilePath,
  charactersDir,
  { protectedIds = [], allowPersona = false, t = null, locale = 'zh-HK' } = {}
) {
  const tFn = typeof t === 'function' ? t : null;
  const effectiveLocale = typeof locale === 'string' && locale.trim() ? locale.trim() : 'zh-HK';
  let stageDir = '';
  let backupDir = '';
  let targetDir = '';
  try {
    const parsed = readAndValidateChibiPack(packFilePath, { t: tFn });
    if (!parsed.ok) return parsed;

    const { files, cfg, name, persona } = parsed;
    let id = parsed.id;
    const protectedSet = new Set(protectedIds);
    if (protectedSet.has(id)) {
      id = sanitizePackId(`${id}_custom`);
    }

    const rootDir = path.resolve(charactersDir);
    fs.mkdirSync(rootDir, { recursive: true });
    const rootStat = fs.lstatSync(rootDir);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
    }
    const rootReal = fs.realpathSync(rootDir);
    const logicalTarget = path.resolve(rootDir, id);
    targetDir = path.resolve(rootReal, id);
    if (!isStrictSubpath(logicalTarget, rootDir) || !isStrictSubpath(targetDir, rootReal)) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
    }

    let targetExists = false;
    try {
      const targetStat = fs.lstatSync(targetDir);
      if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
        return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
      }
      const targetReal = fs.realpathSync(targetDir);
      if (!isStrictSubpath(targetReal, rootReal)) {
        return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
      }
      targetExists = true;
    } catch (e) {
      if (!e || e.code !== 'ENOENT') throw e;
    }

    const finalCfg = sanitizeCharacterConfig(cfg, id, name, { allowPersona: Boolean(allowPersona) });

    // Stage all validated files in a unique sibling folder on the same volume first
    stageDir = fs.mkdtempSync(path.join(rootReal, `.${id}.install-`));

    for (const [fname, data] of files.entries()) {
      if (fname === 'character.json') continue;
      if (fname === 'dialogues.json') {
        try {
          const cleanDlg = sanitizeDialogues(JSON.parse(data.toString('utf8')), effectiveLocale);
          fs.writeFileSync(path.join(stageDir, 'dialogues.json'), JSON.stringify(cleanDlg, null, 2), 'utf8');
        } catch (_) {}
        continue;
      }
      fs.writeFileSync(path.join(stageDir, fname), data);
    }
    fs.writeFileSync(path.join(stageDir, 'character.json'), JSON.stringify(finalCfg, null, 2), 'utf8');

    if (!targetExists) {
      fs.renameSync(stageDir, targetDir);
      stageDir = '';
    } else {
      // Re-verify existing targetDir is a real directory inside rootReal immediately before atomic swap
      const preSwapStat = fs.lstatSync(targetDir);
      if (preSwapStat.isSymbolicLink() || !preSwapStat.isDirectory()) {
        throw makePackError(tFn, 'chibipack.errInvalidCharIdPath');
      }
      if (!isStrictSubpath(fs.realpathSync(targetDir), rootReal)) {
        throw makePackError(tFn, 'chibipack.errInvalidCharIdPath');
      }

      backupDir = path.join(
        rootReal,
        `.${id}.backup_${Date.now()}_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
      );
      fs.renameSync(targetDir, backupDir);
      try {
        fs.renameSync(stageDir, targetDir);
        stageDir = '';
      } catch (swapErr) {
        // Restore original character folder if moving staged folder into place failed
        try {
          if (backupDir && fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
            fs.renameSync(backupDir, targetDir);
            backupDir = '';
          }
        } catch (_) {}
        throw swapErr;
      }

      // Swap succeeded; clean up backup directory (best-effort so transient AV/shell locks never fail install)
      try {
        fs.rmSync(backupDir, { recursive: true, force: true });
      } catch (_) {}
      backupDir = '';
    }

    return {
      ok: true,
      id,
      name,
      dir: targetDir,
      fileCount: files.size,
      personaApplied: Boolean(allowPersona && persona),
    };
  } catch (err) {
    if (backupDir && targetDir) {
      try {
        if (fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
          fs.renameSync(backupDir, targetDir);
          backupDir = '';
        }
      } catch (_) {}
    }
    if (stageDir) {
      try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch (_) {}
    }
    return { ok: false, error: (err && err.message) || translatePack(tFn, 'chibipack.errInstallFailed') };
  }
}

function resolveUniquePackId(rootReal, baseId, protectedSet) {
  let base = baseId;
  if (protectedSet.has(base)) {
    base = sanitizePackId(`${base}_png`, 'png');
  }
  const existsInRoot = (cand) => {
    try {
      fs.lstatSync(path.join(rootReal, cand));
      return true;
    } catch (e) {
      return !(e && e.code === 'ENOENT');
    }
  };
  if (!existsInRoot(base)) return base;
  const stem = base.slice(0, 36);
  for (let n = 2; n <= 99; n++) {
    const cand = sanitizePackId(`${stem}_${n}`, 'png');
    if (!protectedSet.has(cand) && !existsInRoot(cand)) return cand;
  }
  return sanitizePackId(`png_${Date.now().toString(36)}`, 'png');
}

function installSinglePngPack(
  pngFilePath,
  charactersDir,
  { protectedIds = [], baseName = '', t = null, nativeImage = null, processPng = null } = {}
) {
  const tFn = typeof t === 'function' ? t : null;
  let stageDir = '';
  try {
    if (!pngFilePath || !fs.existsSync(pngFilePath)) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errPackNotFound') };
    }
    const stat = fs.statSync(pngFilePath);
    if (!stat.isFile()) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errNotAFile') };
    }
    if (stat.size > MAX_SINGLE_PNG_BYTES) {
      return {
        ok: false,
        error: translatePack(tFn, 'chibipack.errFileTooLarge', {
          mb: Math.round(MAX_SINGLE_PNG_BYTES / 1048576),
        }),
      };
    }

    const rawBuf = fs.readFileSync(pngFilePath);
    if (!isValidPngBuffer(rawBuf)) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidSinglePng') };
    }

    const prepared =
      typeof processPng === 'function'
        ? processPng(rawBuf)
        : prepareSinglePngAssets(rawBuf, nativeImage, tFn);
    if (!prepared || !prepared.ok || !isValidPngBuffer(prepared.idlePng)) {
      return {
        ok: false,
        error: (prepared && prepared.error) || translatePack(tFn, 'chibipack.errInvalidSinglePng'),
      };
    }

    const rootDir = path.resolve(charactersDir);
    fs.mkdirSync(rootDir, { recursive: true });
    const rootStat = fs.lstatSync(rootDir);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
    }
    const rootReal = fs.realpathSync(rootDir);

    const rawBaseName = String(
      baseName || path.basename(pngFilePath, path.extname(pngFilePath)) || ''
    ).trim();
    const protectedSet = new Set(protectedIds);
    const id = resolveUniquePackId(rootReal, sanitizePackId(rawBaseName, 'png'), protectedSet);
    const name = rawBaseName.slice(0, 48) || id;

    const logicalTarget = path.resolve(rootDir, id);
    const targetDir = path.resolve(rootReal, id);
    if (!isStrictSubpath(logicalTarget, rootDir) || !isStrictSubpath(targetDir, rootReal)) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
    }

    const charCfg = {
      id,
      name,
      rigProfile: 'generic',
      spriteSize: SINGLE_PNG_CANVAS_SIZE,
      autoAlign: Boolean(prepared.autoAlign),
      anchors: {
        feetX: SINGLE_PNG_FEET_X,
        feetY: SINGLE_PNG_FEET_Y,
      },
    };

    stageDir = fs.mkdtempSync(path.join(rootReal, `.${id}.install-`));
    fs.writeFileSync(path.join(stageDir, 'idle.png'), prepared.idlePng);
    fs.writeFileSync(
      path.join(stageDir, 'tray_icon.png'),
      isValidPngBuffer(prepared.trayPng) ? prepared.trayPng : prepared.idlePng
    );
    fs.writeFileSync(path.join(stageDir, 'character.json'), JSON.stringify(charCfg, null, 2), 'utf8');

    fs.renameSync(stageDir, targetDir);
    stageDir = '';

    return {
      ok: true,
      kind: 'single-png',
      id,
      name,
      dir: targetDir,
      fileCount: 3,
      personaApplied: false,
    };
  } catch (err) {
    if (stageDir) {
      try {
        fs.rmSync(stageDir, { recursive: true, force: true });
      } catch (_) {}
    }
    return {
      ok: false,
      error: (err && err.message) || translatePack(tFn, 'chibipack.errInstallFailed'),
    };
  }
}

function loadDialoguesFromDir(dirPath, opts = {}) {
  const locale = opts && opts.locale ? opts.locale : 'zh-HK';
  if (!dirPath) return sanitizeDialogues(null, locale);
  const fp = path.join(dirPath, 'dialogues.json');
  try {
    const dirStat = fs.lstatSync(dirPath);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return sanitizeDialogues(null, locale);
    const dirReal = fs.realpathSync(dirPath);
    const fpStat = fs.lstatSync(fp);
    if (fpStat.isSymbolicLink() || !fpStat.isFile()) return sanitizeDialogues(null, locale);
    const fpReal = fs.realpathSync(fp);
    if (!isStrictSubpath(fpReal, dirReal)) return sanitizeDialogues(null, locale);
    const parsed = JSON.parse(fs.readFileSync(fpReal, 'utf8'));
    return sanitizeDialogues(parsed, locale);
  } catch (_) {}
  return sanitizeDialogues(null, locale);
}

function saveDialoguesToDir(dirPath, rawDialogues, opts = {}) {
  const tFn = opts && typeof opts.t === 'function' ? opts.t : null;
  const locale = opts && opts.locale ? opts.locale : 'zh-HK';
  if (!dirPath) {
    return { ok: false, error: translatePack(tFn, 'chibipack.errCharDirNotFound') };
  }
  try {
    const dirStat = fs.lstatSync(dirPath);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      return { ok: false, error: translatePack(tFn, 'chibipack.errCharDirNotFound') };
    }
    const dirReal = fs.realpathSync(dirPath);
    const fp = path.join(dirReal, 'dialogues.json');
    try {
      const fpStat = fs.lstatSync(fp);
      if (fpStat.isSymbolicLink() || !fpStat.isFile()) {
        return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
      }
      if (!isStrictSubpath(fs.realpathSync(fp), dirReal)) {
        return { ok: false, error: translatePack(tFn, 'chibipack.errInvalidCharIdPath') };
      }
    } catch (e) {
      if (!e || e.code !== 'ENOENT') throw e;
    }
    const clean = sanitizeDialogues(rawDialogues, locale);
    fs.writeFileSync(fp, JSON.stringify(clean, null, 2), 'utf8');
    return { ok: true, dialogues: clean };
  } catch (err) {
    return { ok: false, error: (err && err.message) || translatePack(tFn, 'chibipack.errSaveDialoguesFailed') };
  }
}

module.exports = {
  MAX_SINGLE_PNG_BYTES,
  createZipBuffer,
  parseZipBuffer,
  exportChibiPack,
  inspectChibiPack,
  installChibiPack,
  installSinglePngPack,
  prepareSinglePngAssets,
  measureBgraAlphaBounds,
  loadDialoguesFromDir,
  saveDialoguesToDir,
  sanitizeCharacterConfig,
  sanitizePackId,
  hasPngMagic,
  isValidPngBuffer,
  normalizeZipEntryPath,
};
