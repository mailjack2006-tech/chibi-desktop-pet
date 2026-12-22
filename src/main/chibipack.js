// Cross-platform zero-dependency .chibipack (ZIP) packager/installer + dialogues.json manager.
// Uses Node built-in zlib only — works identically on Windows & macOS with zero npm dependencies!
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { sanitizeDialogues } = require('../../shared_presets');

const MAX_PACK_BYTES = 50 * 1024 * 1024; // 50 MB hard cap
const ALLOWED_PACK_FILES = new Set([
  'idle.png',
  'blink.png',
  'happy.png',
  'sitting.png',
  'sitting_blink.png',
  'sitting_happy.png',
  'dangling.png',
  'dangling_high.png',
  'dangling_high_body.png',
  'dangling_high_arm_l.png',
  'dangling_high_arm_r.png',
  'falling.png',
  'tray_icon.png',
  'character.json',
  'dialogues.json',
]);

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
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('無效的壓縮檔');
  }
  const maxEntries = Math.max(1, Number(opts.maxEntries) || 128);
  const maxBytes = Math.max(1024, Number(opts.maxBytes) || MAX_PACK_BYTES);
  const preservePath = Boolean(opts.preservePath);
  const filterPath = typeof opts.filterPath === 'function' ? opts.filterPath : null;

  // Find End of Central Directory (EOCD)
  let eocdPos = -1;
  const searchStart = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= searchStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) throw new Error('找不到 ZIP 目錄表，請確認檔案未損毀');

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (totalEntries === 0 || totalEntries > maxEntries || cdOffset >= eocdPos) {
    throw new Error('壓縮檔內檔案數量或目錄位置異常');
  }

  const files = new Map();
  let pos = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('壓縮檔目錄損毀');
    }
    const method = buf.readUInt16LE(pos + 10);
    const expectedCrc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);

    if (pos + 46 + nameLen > buf.length) {
      throw new Error('壓縮檔檔名表截斷');
    }
    const rawName = buf
      .slice(pos + 46, pos + 46 + nameLen)
      .toString('utf8')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');
    pos += 46 + nameLen + extraLen + commentLen;

    if (!rawName || rawName.endsWith('/') || rawName.includes('..') || rawName.includes('\0') || rawName.startsWith('/') || /^[a-zA-Z]:/.test(rawName)) {
      continue;
    }

    const entryKey = preservePath ? rawName : path.posix.basename(rawName).toLowerCase();
    if (filterPath) {
      if (!filterPath(entryKey)) continue;
    } else if (!ALLOWED_PACK_FILES.has(entryKey)) {
      continue;
    }

    if (uncompSize > maxBytes || totalUncompressed + uncompSize > maxBytes) {
      throw new Error(`壓縮檔解壓容量超過 ${Math.round(maxBytes / 1048576)} MB 上限`);
    }
    totalUncompressed += uncompSize;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`檔案標頭異常：${entryKey}`);
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    if (dataStart < 0 || dataStart + compSize > buf.length) {
      throw new Error(`檔案資料截斷：${entryKey}`);
    }
    const compBuf = buf.slice(dataStart, dataStart + compSize);

    let data;
    if (method === 0) {
      data = Buffer.from(compBuf);
    } else if (method === 8) {
      data = zlib.inflateRawSync(compBuf, { maxOutputLength: maxBytes });
    } else {
      throw new Error(`不支援的壓縮格式 (method=${method})`);
    }
    if (data.length !== uncompSize) {
      throw new Error(`解壓大小不一致：${entryKey}`);
    }
    if (crc32(data) !== expectedCrc) {
      throw new Error(`檔案校驗失敗 (CRC-32)：${entryKey}`);
    }
    files.set(entryKey, data);
  }
  return files;
}

function sanitizePackId(raw, fallbackPrefix = 'char') {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  return clean || `${fallbackPrefix}_${Date.now().toString(36)}`;
}

function exportChibiPack(packDir, outPath, meta = {}) {
  if (!packDir || !fs.existsSync(packDir)) {
    return { ok: false, error: '找不到角色包資料夾' };
  }
  const entries = [];
  const dirFiles = fs.readdirSync(packDir);
  let hasIdle = false;
  let hasCharJson = false;

  for (const f of dirFiles) {
    const low = f.toLowerCase();
    if (!ALLOWED_PACK_FILES.has(low)) continue;
    const fp = path.join(packDir, f);
    if (!fs.statSync(fp).isFile()) continue;
    if (low === 'idle.png') hasIdle = true;
    if (low === 'character.json') hasCharJson = true;
    entries.push({ name: low, data: fs.readFileSync(fp) });
  }
  if (!hasIdle) {
    return { ok: false, error: '角色資料夾內缺少必要的 idle.png' };
  }
  if (!hasCharJson) {
    const synth = {
      id: sanitizePackId(meta.id || path.basename(packDir)),
      name: String(meta.name || path.basename(packDir)).trim().slice(0, 48),
      rigProfile: meta.rigProfile || 'generic',
    };
    entries.push({ name: 'character.json', data: Buffer.from(JSON.stringify(synth, null, 2), 'utf8') });
  }

  const zipBuf = createZipBuffer(entries);
  fs.writeFileSync(outPath, zipBuf);
  return { ok: true, outPath, sizeBytes: zipBuf.length, fileCount: entries.length };
}

function installChibiPack(packFilePath, charactersDir, { protectedIds = [] } = {}) {
  try {
    if (!packFilePath || !fs.existsSync(packFilePath)) {
      return { ok: false, error: '找不到指定的 .chibipack 檔案' };
    }
    const stat = fs.statSync(packFilePath);
    if (stat.size > MAX_PACK_BYTES) {
      return { ok: false, error: '檔案超過 50 MB 上限' };
    }
    const rawBuf = fs.readFileSync(packFilePath);
    const files = parseZipBuffer(rawBuf);
    if (!files.has('idle.png')) {
      return { ok: false, error: '角色包內缺少必要的 idle.png' };
    }

    let cfg = {};
    if (files.has('character.json')) {
      try {
        const parsed = JSON.parse(files.get('character.json').toString('utf8'));
        if (parsed && typeof parsed === 'object') cfg = parsed;
      } catch (_) {}
    }

    const baseFileId = path.basename(packFilePath, path.extname(packFilePath));
    let id = sanitizePackId(cfg.id || baseFileId);
    const protectedSet = new Set(protectedIds);
    if (protectedSet.has(id)) {
      id = `${id}_custom`;
    }
    const name = String(cfg.name || baseFileId || id).trim().slice(0, 48);

    const rootDir = path.resolve(charactersDir);
    fs.mkdirSync(rootDir, { recursive: true });
    const targetDir = path.resolve(rootDir, id);
    if (!targetDir.startsWith(rootDir + path.sep)) {
      return { ok: false, error: '無效的角色 ID 路徑' };
    }
    fs.mkdirSync(targetDir, { recursive: true });

    for (const [fname, data] of files.entries()) {
      if (fname === 'character.json') continue;
      if (fname === 'dialogues.json') {
        try {
          const cleanDlg = sanitizeDialogues(JSON.parse(data.toString('utf8')));
          fs.writeFileSync(path.join(targetDir, 'dialogues.json'), JSON.stringify(cleanDlg, null, 2), 'utf8');
        } catch (_) {}
        continue;
      }
      fs.writeFileSync(path.join(targetDir, fname), data);
    }

    const finalCfg = { ...cfg, id, name };
    fs.writeFileSync(path.join(targetDir, 'character.json'), JSON.stringify(finalCfg, null, 2), 'utf8');

    return { ok: true, id, name, dir: targetDir, fileCount: files.size };
  } catch (err) {
    return { ok: false, error: err.message || '安裝 .chibipack 失敗' };
  }
}

function loadDialoguesFromDir(dirPath) {
  if (!dirPath) return sanitizeDialogues(null);
  const fp = path.join(dirPath, 'dialogues.json');
  try {
    if (fs.existsSync(fp)) {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      return sanitizeDialogues(parsed);
    }
  } catch (_) {}
  return sanitizeDialogues(null);
}

function saveDialoguesToDir(dirPath, rawDialogues) {
  if (!dirPath || !fs.existsSync(dirPath)) {
    return { ok: false, error: '找不到角色資料夾' };
  }
  try {
    const clean = sanitizeDialogues(rawDialogues);
    fs.writeFileSync(path.join(dirPath, 'dialogues.json'), JSON.stringify(clean, null, 2), 'utf8');
    return { ok: true, dialogues: clean };
  } catch (err) {
    return { ok: false, error: err.message || '儲存台詞失敗' };
  }
}

module.exports = {
  createZipBuffer,
  parseZipBuffer,
  exportChibiPack,
  installChibiPack,
  loadDialoguesFromDir,
  saveDialoguesToDir,
};
