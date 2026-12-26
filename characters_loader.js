const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { sanitizeDialogues } = require('./shared_presets');
const { isStrictSubpath } = require('./src/main/utils');
const { sanitizeParametricRig } = require('./src/shared/rig_schema');

const FALLBACK_LOCALE = 'zh-HK';
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const LAYERED_DANGLING_FILES = Object.freeze([
  'dangling_body.png',
  'dangling_arm_l.png',
  'dangling_arm_r.png',
]);
const LAYERED_DANGLING_HIGH_FILES = Object.freeze([
  'dangling_high_body.png',
  'dangling_high_head.png',
  'dangling_high_mask.png',
  'dangling_high_arm_l.png',
  'dangling_high_arm_r.png',
]);

const DEFAULT_ANCHORS = {
  feetX: 256,
  feetY: 490,
  sitAnchorX: 256,
  sitAnchorY: 486,
  sitSeatY: 364,
  pinchX: 256,
  pinchY: 76,
  highPinchX: 348,
  highPinchY: 171,
  highFeetX: 338,
  highFeetY: 466,
  fallAnchorX: 256,
  fallAnchorY: 485,
  fallHeadX: 236,
  fallHeadY: 177,
};

function sanitizeI18nKey(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().slice(0, 100);
  if (!cleaned || !/^[a-zA-Z0-9_.-]+$/.test(cleaned)) return '';
  const segs = cleaned.split('.');
  if (segs.some((s) => !s || FORBIDDEN_KEYS.has(s))) return '';
  return cleaned;
}

function sanitizeCharI18n(rawI18n) {
  if (!rawI18n || typeof rawI18n !== 'object' || Array.isArray(rawI18n)) return null;
  const out = {};
  for (const [loc, block] of Object.entries(rawI18n)) {
    if (!loc || FORBIDDEN_KEYS.has(loc) || !/^[a-zA-Z0-9_-]{2,16}$/.test(loc)) continue;
    if (typeof block === 'string' && block.trim()) {
      out[loc] = { name: block.trim().slice(0, 48) };
    } else if (
      block &&
      typeof block === 'object' &&
      !Array.isArray(block) &&
      typeof block.name === 'string' &&
      block.name.trim()
    ) {
      out[loc] = { name: block.name.trim().slice(0, 48) };
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function resolveLocalizedCharName(cfg, defaultName, id, options = {}) {
  const locale =
    options && typeof options.locale === 'string' && options.locale.trim()
      ? options.locale.trim()
      : FALLBACK_LOCALE;
  const tFn = options && typeof options.t === 'function' ? options.t : null;

  const nameKey = sanitizeI18nKey(cfg && cfg.nameKey);
  if (nameKey && tFn) {
    try {
      const translated = tFn(nameKey);
      if (typeof translated === 'string' && translated.trim() && translated !== nameKey) {
        return translated.trim().slice(0, 48);
      }
    } catch (_) {}
  }

  const i18nMap = sanitizeCharI18n(cfg && cfg.i18n);
  if (i18nMap) {
    if (Object.prototype.hasOwnProperty.call(i18nMap, locale) && i18nMap[locale].name) {
      return i18nMap[locale].name;
    }
    if (
      locale !== FALLBACK_LOCALE &&
      Object.prototype.hasOwnProperty.call(i18nMap, FALLBACK_LOCALE) &&
      i18nMap[FALLBACK_LOCALE].name
    ) {
      return i18nMap[FALLBACK_LOCALE].name;
    }
  }

  return String((cfg && cfg.name) || defaultName || id).trim().slice(0, 48) || String(id);
}

function buildDirFileMap(dir) {
  const map = new Map();
  let dirReal;
  try {
    const dirStat = fs.lstatSync(dir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return map;
    dirReal = fs.realpathSync(dir);
  } catch (_) {
    return map;
  }

  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.isSymbolicLink() || !ent.isFile()) continue;
      const fullPath = path.join(dir, ent.name);
      try {
        const st = fs.lstatSync(fullPath);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        const realPath = fs.realpathSync(fullPath);
        if (!isStrictSubpath(realPath, dirReal)) continue;
      } catch (_) {
        continue;
      }
      const low = ent.name.toLowerCase();
      if (!map.has(low)) map.set(low, fullPath);
    }
  } catch (_) {}
  return map;
}

function toUrl(filePath) {
  return filePath ? pathToFileURL(filePath).href : null;
}

function clampNum(v, lo, hi, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
}

function sanitizeEyes(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const leftX = clampNum(raw.leftX, 30, 480, null);
  const leftY = clampNum(raw.leftY, 30, 480, null);
  const rightX = clampNum(raw.rightX, 30, 480, null);
  const rightY = clampNum(raw.rightY, 30, 480, null);
  if (leftX === null || leftY === null || rightX === null || rightY === null) return null;
  const radius = clampNum(raw.radius, 8, 42, 18);
  return { leftX, leftY, rightX, rightY, radius };
}

function buildPackFromDir(id, dirPath, defaultName, options = {}) {
  // Single readdirSync per character directory (12x faster startup & rescan!)
  const fileMap = buildDirFileMap(dirPath);
  const pick = (name) => fileMap.get(name) || null;
  const locale = options && options.locale ? options.locale : 'zh-HK';

  const idlePath = pick('idle.png');
  if (!idlePath) return null;

  let cfg = {};
  const jsonPath = pick('character.json');
  if (jsonPath) {
    try {
      const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      if (parsed && typeof parsed === 'object') cfg = parsed;
    } catch (_) {}
  }

  const eyes = sanitizeEyes(cfg.eyes);
  const rig = sanitizeParametricRig(cfg.rig);
  const hasValidCheeks = Boolean(
    cfg.cheeks &&
    typeof cfg.cheeks === 'object' &&
    cfg.cheeks.standing &&
    typeof cfg.cheeks.standing === 'object' &&
    typeof cfg.cheeks.standing.leftX === 'number' &&
    Number.isFinite(cfg.cheeks.standing.leftX)
  );
  let rigProfile = 'generic';
  if (cfg.rigProfile === 'mask_girl_full' || cfg.rigProfile === 'precision_9pose') {
    rigProfile = 'mask_girl_full';
  } else if (cfg.rigProfile === 'parametric_9pose') {
    rigProfile = 'parametric_9pose';
  } else if (cfg.rigProfile === 'custom_calibrated' || eyes || hasValidCheeks) {
    rigProfile = 'custom_calibrated';
  }

  const autoAlign =
    typeof cfg.autoAlign === 'boolean'
      ? cfg.autoAlign
      : rigProfile === 'generic';

  const blinkPath = pick('blink.png');
  const happyPath = pick('happy.png');
  const sittingPath = pick('sitting.png');
  const sittingBlinkPath = pick('sitting_blink.png');
  const sittingHappyPath = pick('sitting_happy.png');
  const danglingPath = pick('dangling.png');
  const danglingBodyPath = pick('dangling_body.png');
  const danglingArmLPath = pick('dangling_arm_l.png');
  const danglingArmRPath = pick('dangling_arm_r.png');
  const danglingHighPath = pick('dangling_high.png');
  const danglingHighBodyPath = pick('dangling_high_body.png');
  const danglingHighHeadPath = pick('dangling_high_head.png');
  const danglingHighMaskPath = pick('dangling_high_mask.png');
  const danglingHighArmLPath = pick('dangling_high_arm_l.png');
  const danglingHighArmRPath = pick('dangling_high_arm_r.png');
  const fallingPath = pick('falling.png');
  const trayPath = pick('tray_icon.png');

  const anchors = { ...DEFAULT_ANCHORS };
  const rawAnchors =
    cfg.anchors && typeof cfg.anchors === 'object' && !Array.isArray(cfg.anchors)
      ? cfg.anchors
      : null;
  if (rawAnchors) {
    for (const key of Object.keys(DEFAULT_ANCHORS)) {
      if (
        Object.prototype.hasOwnProperty.call(rawAnchors, key) &&
        typeof rawAnchors[key] === 'number' &&
        Number.isFinite(rawAnchors[key])
      ) {
        anchors[key] = clampNum(rawAnchors[key], 10, 510, DEFAULT_ANCHORS[key]);
      }
    }
  }

  const rawHeadRegion =
    cfg.headRegion && typeof cfg.headRegion === 'object' && !Array.isArray(cfg.headRegion)
      ? cfg.headRegion
      : null;
  const hasCustomHeadRegion = Boolean(
    rawHeadRegion &&
    ['minX', 'maxX', 'minY', 'maxY'].some(
      (k) =>
        Object.prototype.hasOwnProperty.call(rawHeadRegion, k) &&
        typeof rawHeadRegion[k] === 'number' &&
        Number.isFinite(rawHeadRegion[k])
    )
  );

  let headRegion = { minX: 96, maxX: 416, minY: 20, maxY: 210 };
  if (hasCustomHeadRegion) {
    let minX = clampNum(rawHeadRegion.minX, 0, 512, 100);
    let maxX = clampNum(rawHeadRegion.maxX, 0, 512, 412);
    let minY = clampNum(rawHeadRegion.minY, 0, 512, 20);
    let maxY = clampNum(rawHeadRegion.maxY, 0, 512, 210);
    if (minX > maxX) [minX, maxX] = [maxX, minX];
    if (minY > maxY) [minY, maxY] = [maxY, minY];
    headRegion = { minX, maxX, minY, maxY };
  }

  const sanitizeCheekPair = (pair, fallback) => {
    if (!pair || typeof pair !== 'object' || Array.isArray(pair)) return fallback;
    let leftX = clampNum(pair.leftX, 30, 480, fallback ? fallback.leftX : 196);
    let rightX = clampNum(pair.rightX, 30, 480, fallback ? fallback.rightX : 316);
    if (leftX > rightX) [leftX, rightX] = [rightX, leftX];
    const y = clampNum(pair.y, 40, 460, fallback ? fallback.y : 210);
    return { leftX, rightX, y };
  };

  let cheeks = null;
  if (rigProfile === 'mask_girl_full') {
    const rawCheeks = cfg.cheeks && typeof cfg.cheeks === 'object' && !Array.isArray(cfg.cheeks) ? cfg.cheeks : null;
    cheeks = {
      standing: sanitizeCheekPair(rawCheeks && rawCheeks.standing, { leftX: 193, rightX: 291, y: 206 }),
      sitting: sanitizeCheekPair(rawCheeks && rawCheeks.sitting, { leftX: 194, rightX: 290, y: 210 }),
    };
  } else if (hasValidCheeks) {
    cheeks = {
      standing: sanitizeCheekPair(cfg.cheeks.standing, { leftX: 196, rightX: 316, y: 210 }),
      sitting:
        cfg.cheeks.sitting && typeof cfg.cheeks.sitting === 'object' && !Array.isArray(cfg.cheeks.sitting)
          ? sanitizeCheekPair(cfg.cheeks.sitting, { leftX: 196, rightX: 316, y: 214 })
          : null,
    };
  }

  let dialogues = sanitizeDialogues(null, locale);
  let hasCustomDialogues = false;
  const dlgPath = pick('dialogues.json');
  if (dlgPath) {
    try {
      dialogues = sanitizeDialogues(JSON.parse(fs.readFileSync(dlgPath, 'utf8')), locale);
      hasCustomDialogues = true;
    } catch (_) {}
  }

  const hasCustomPinchX = Boolean(
    rawAnchors &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'pinchX') &&
    typeof rawAnchors.pinchX === 'number' &&
    Number.isFinite(rawAnchors.pinchX)
  );
  const hasCustomPinchY = Boolean(
    rawAnchors &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'pinchY') &&
    typeof rawAnchors.pinchY === 'number' &&
    Number.isFinite(rawAnchors.pinchY)
  );
  const hasCustomPinch = hasCustomPinchX || hasCustomPinchY;
  const hasCustomHighPinch = Boolean(
    rawAnchors &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'highPinchX') &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'highPinchY') &&
    typeof rawAnchors.highPinchX === 'number' &&
    Number.isFinite(rawAnchors.highPinchX) &&
    typeof rawAnchors.highPinchY === 'number' &&
    Number.isFinite(rawAnchors.highPinchY)
  );
  const hasCustomHighFeet = Boolean(
    rawAnchors &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'highFeetX') &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'highFeetY') &&
    typeof rawAnchors.highFeetX === 'number' &&
    Number.isFinite(rawAnchors.highFeetX) &&
    typeof rawAnchors.highFeetY === 'number' &&
    Number.isFinite(rawAnchors.highFeetY)
  );
  const hasCustomSitSeatY = Boolean(
    rawAnchors &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'sitSeatY') &&
    typeof rawAnchors.sitSeatY === 'number' &&
    Number.isFinite(rawAnchors.sitSeatY)
  );
  const hasCustomFallAnchor = Boolean(
    rawAnchors &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'fallAnchorX') &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'fallAnchorY') &&
    typeof rawAnchors.fallAnchorX === 'number' &&
    Number.isFinite(rawAnchors.fallAnchorX) &&
    typeof rawAnchors.fallAnchorY === 'number' &&
    Number.isFinite(rawAnchors.fallAnchorY)
  );
  const hasCustomFallHead = Boolean(
    rawAnchors &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'fallHeadX') &&
    Object.prototype.hasOwnProperty.call(rawAnchors, 'fallHeadY') &&
    typeof rawAnchors.fallHeadX === 'number' &&
    Number.isFinite(rawAnchors.fallHeadX) &&
    typeof rawAnchors.fallHeadY === 'number' &&
    Number.isFinite(rawAnchors.fallHeadY)
  );

  const layeredDanglingFiles = [];
  if (danglingBodyPath) layeredDanglingFiles.push('dangling_body.png');
  if (danglingArmLPath) layeredDanglingFiles.push('dangling_arm_l.png');
  if (danglingArmRPath) layeredDanglingFiles.push('dangling_arm_r.png');

  const layeredDanglingHighFiles = [];
  if (danglingHighBodyPath) layeredDanglingHighFiles.push('dangling_high_body.png');
  if (danglingHighHeadPath) layeredDanglingHighFiles.push('dangling_high_head.png');
  if (danglingHighMaskPath) layeredDanglingHighFiles.push('dangling_high_mask.png');
  if (danglingHighArmLPath) layeredDanglingHighFiles.push('dangling_high_arm_l.png');
  if (danglingHighArmRPath) layeredDanglingHighFiles.push('dangling_high_arm_r.png');

  const hasDanglingLayeredCap = Boolean(danglingBodyPath && (danglingArmLPath || danglingArmRPath));
  const hasDanglingHighLayeredCap = Boolean(
    danglingHighBodyPath &&
    (danglingHighHeadPath || danglingHighMaskPath || danglingHighArmLPath || danglingHighArmRPath)
  );

  return {
    id: String(id),
    name: resolveLocalizedCharName(cfg, defaultName, id, options),
    rigProfile,
    autoAlign,
    hasCustomPinch,
    hasCustomPinchX,
    hasCustomPinchY,
    hasCustomHighPinch,
    hasCustomHighFeet,
    hasCustomSitSeatY,
    hasCustomFallAnchor,
    hasCustomFallHead,
    hasCustomHeadRegion,
    layeredAssets: {
      hasAny: layeredDanglingFiles.length > 0 || layeredDanglingHighFiles.length > 0,
      dangling: hasDanglingLayeredCap,
      danglingHigh: hasDanglingHighLayeredCap,
      danglingFiles: layeredDanglingFiles,
      danglingHighFiles: layeredDanglingHighFiles,
    },
    dir: dirPath,
    trayIconPath: trayPath || idlePath,
    dialogues,
    hasCustomDialogues,
    files: {
      idle: toUrl(idlePath),
      blink: toUrl(blinkPath),
      happy: toUrl(happyPath),
      sitting: toUrl(sittingPath),
      sittingBlink: toUrl(sittingBlinkPath),
      sittingHappy: toUrl(sittingHappyPath),
      dangling: toUrl(danglingPath),
      danglingBody: toUrl(danglingBodyPath),
      danglingArmL: toUrl(danglingArmLPath),
      danglingArmR: toUrl(danglingArmRPath),
      danglingHigh: toUrl(danglingHighPath),
      danglingHighBody: toUrl(danglingHighBodyPath),
      danglingHighHead: toUrl(danglingHighHeadPath),
      danglingHighMask: toUrl(danglingHighMaskPath),
      danglingHighArmL: toUrl(danglingHighArmLPath),
      danglingHighArmR: toUrl(danglingHighArmRPath),
      falling: toUrl(fallingPath),
    },
    capabilities: {
      blink: Boolean(blinkPath),
      happy: Boolean(happyPath),
      sitting: Boolean(sittingPath),
      sittingBlink: Boolean(sittingBlinkPath),
      sittingHappy: Boolean(sittingHappyPath),
      dangling: Boolean(danglingPath),
      danglingLayered: hasDanglingLayeredCap,
      danglingHigh: Boolean(danglingHighPath),
      danglingHighLayered: hasDanglingHighLayeredCap,
      falling: Boolean(fallingPath),
      eyeTracking: rigProfile === 'mask_girl_full' || Boolean(eyes),
      cheekPinch: Boolean(cheeks),
    },
    anchors,
    eyes,
    headRegion,
    cheeks,
    rig,
    persona: typeof cfg.persona === 'string' && cfg.persona.trim() ? cfg.persona.trim().slice(0, 4000) : '',
  };
}

function resolveSortLocale(locale) {
  if (locale === 'zh-CN') return 'zh-Hans';
  if (locale === 'en') return 'en';
  return 'zh-Hant';
}

function scanCharacterPacks(appRoot, options = {}) {
  const charsDir = path.join(appRoot, 'characters');
  const packs = [];
  const tFn = options && typeof options.t === 'function' ? options.t : null;
  const sortLocale = resolveSortLocale(options && options.locale);

  let charsDirReal = '';
  try {
    const charsStat = fs.lstatSync(charsDir);
    if (!charsStat.isSymbolicLink() && charsStat.isDirectory()) {
      charsDirReal = fs.realpathSync(charsDir);
    }
  } catch (_) {}

  if (charsDirReal) {
    let entries = [];
    try {
      entries = fs.readdirSync(charsDir, { withFileTypes: true });
    } catch (_) {}

    for (const ent of entries) {
      if (ent.isSymbolicLink() || !ent.isDirectory()) continue;
      if (ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
      const fullDir = path.join(charsDir, ent.name);
      try {
        const st = fs.lstatSync(fullDir);
        if (st.isSymbolicLink() || !st.isDirectory()) continue;
        if (!isStrictSubpath(fs.realpathSync(fullDir), charsDirReal)) continue;
      } catch (_) {
        continue;
      }
      const pack = buildPackFromDir(ent.name, fullDir, ent.name, {
        locale: options && options.locale,
        t: tFn,
      });
      if (pack) packs.push(pack);
    }
  }

  packs.sort((a, b) => {
    if (a.id === 'mask_girl') return -1;
    if (b.id === 'mask_girl') return 1;
    return a.name.localeCompare(b.name, sortLocale);
  });

  return packs;
}

module.exports = {
  scanCharacterPacks,
  buildPackFromDir,
  LAYERED_DANGLING_FILES,
  LAYERED_DANGLING_HIGH_FILES,
};
