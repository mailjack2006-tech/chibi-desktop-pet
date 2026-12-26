// Single Source of Truth for Parametric Adjustable Live2D Rig Schema, Sanitizer & Proportion-Aware Resolver.
// Dual-mode UMD module: works in Electron main / Node tests (require) and browser renderers (window.ChibiRigSchema).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiRigSchema = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, () => {
  'use strict';

  const RIG_SCHEMA_VERSION = 1;
  const SPRITE_SIZE = 512;

  const FEATURE_KEYS = Object.freeze([
    'headTurn',
    'headTilt',
    'hairSway',
    'skirtFlutter',
    'sitLegSwing',
    'lowArmSwing',
    'lowLegKick',
    'highClothPull',
    'highArmSwing',
    'highLegSwing',
    'highHairSway',
    'highDizzySpin',
    'fallMotion',
  ]);

  function isPlainObject(v) {
    return Boolean(v && typeof v === 'object' && !Array.isArray(v));
  }

  function clampNum(v, lo, hi, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
  }

  function clampCoord(v, lo = 0, hi = SPRITE_SIZE) {
    return clampNum(v, lo, hi, null);
  }

  function sanitizeSectionNumbers(rawSection, spec) {
    if (!isPlainObject(rawSection)) return null;
    const out = {};
    let count = 0;
    for (const [key, range] of Object.entries(spec)) {
      if (!Object.prototype.hasOwnProperty.call(rawSection, key)) continue;
      const val = clampNum(rawSection[key], range[0], range[1], null);
      if (val !== null) {
        out[key] = Math.round(val * 100) / 100;
        count++;
      }
    }
    return count > 0 ? out : null;
  }

  const FACE_SPEC = Object.freeze({
    centerX: [30, 482],
    centerY: [30, 460],
    sitCenterX: [30, 482],
    sitCenterY: [30, 460],
    radiusX: [24, 180],
    radiusY: [20, 150],
    neckPivotX: [40, 472],
    neckPivotY: [60, 450],
    sitNeckPivotX: [40, 472],
    sitNeckPivotY: [60, 450],
    neckBandHalf: [10, 64],
  });

  const HAIR_SPEC = Object.freeze({
    centerX: [40, 472],
    innerHalfWidth: [24, 210],
    outerHalfWidth: [36, 250],
    topY: [20, 420],
    standBottomY: [60, 504],
    sitBottomY: [60, 504],
    amp: [0, 10],
  });

  const BODY_SPEC = Object.freeze({
    centerX: [40, 472],
    chestY: [80, 460],
    skirtTopY: [100, 470],
    skirtBottomY: [120, 504],
    skirtAmp: [0, 6],
  });

  const SITTING_SPEC = Object.freeze({
    seatY: [140, 480],
    kneeY: [140, 482],
    legSplitX: [60, 452],
    legLeftMinX: [20, 440],
    legLeftPivotX: [30, 450],
    legRightPivotX: [60, 480],
    legRightMaxX: [70, 492],
  });

  const DANGLING_SPEC = Object.freeze({
    headCenterX: [40, 472],
    headCenterY: [40, 440],
    armLeftPivotX: [20, 450],
    armLeftPivotY: [80, 460],
    armLeftSplitX: [20, 450],
    armRightPivotX: [60, 492],
    armRightPivotY: [80, 460],
    armRightSplitX: [60, 492],
    legTopY: [160, 484],
    legPivotY: [160, 486],
    legSplitX: [60, 452],
    legLeftMinX: [20, 440],
    legLeftPivotX: [30, 450],
    legRightPivotX: [60, 480],
    legRightMaxX: [70, 492],
    torsoY: [120, 460],
    hairTopY: [40, 420],
    hairBottomY: [80, 504],
  });

  const DANGLING_HIGH_SPEC = Object.freeze({
    headCenterX: [30, 482],
    headCenterY: [30, 460],
    bodyCenterX: [30, 482],
    bodyCenterY: [40, 460],
    armLeftPivotX: [20, 492],
    armLeftPivotY: [60, 470],
    armRightPivotX: [20, 492],
    armRightPivotY: [60, 470],
    hairMaxX: [40, 472],
    hairTopY: [30, 440],
    hairBottomY: [80, 504],
    collarProtectX: [20, 492],
    collarProtectY: [40, 480],
    legTopY: [140, 480],
    legPivotY: [140, 484],
    legSplitX: [60, 480],
    legLeftMinX: [20, 460],
    legLeftPivotX: [30, 470],
    legRightPivotX: [50, 490],
    legRightMaxX: [60, 504],
    clothConeY: [48, 220],
    clothConeLeft: [24, 160],
    clothConeRight: [24, 160],
    dizzyLeftX: [20, 492],
    dizzyLeftY: [20, 492],
    dizzyRightX: [20, 492],
    dizzyRightY: [20, 492],
    dizzyRadius: [6, 44],
    mouthX: [20, 492],
    mouthY: [20, 492],
  });

  const FALLING_SPEC = Object.freeze({
    pivotX: [40, 472],
    pivotY: [60, 450],
    armLeftPivotX: [20, 450],
    armLeftPivotY: [60, 450],
    armLeftMinX: [0, 440],
    armLeftMaxX: [10, 460],
    armLeftMinY: [20, 440],
    armLeftMaxY: [40, 470],
    armRightPivotX: [60, 492],
    armRightPivotY: [60, 450],
    armRightMinX: [50, 500],
    armRightMaxX: [60, 512],
    armRightMinY: [20, 440],
    armRightMaxY: [40, 470],
    hairTopY: [40, 420],
    hairBottomY: [80, 504],
    skirtTopY: [120, 470],
    skirtBottomY: [140, 504],
    legTopY: [160, 482],
    legPivotY: [160, 486],
    legSplitX: [60, 452],
    legLeftMinX: [20, 440],
    legLeftPivotX: [30, 450],
    legRightPivotX: [60, 480],
    legRightMaxX: [70, 492],
  });

  /**
   * Strictly sanitize an untrusted `character.json` `rig` block.
   * Strips unknown/prototype keys, clamps every finite number, and drops invalid sections.
   * @param {unknown} rawRig
   * @returns {Object | null}
   */
  function sanitizeParametricRig(rawRig) {
    if (!isPlainObject(rawRig)) return null;
    const out = {};
    let hasContent = false;

    const ver = clampNum(rawRig.version, 1, 10, null);
    if (ver !== null) out.version = Math.round(ver);

    if (isPlainObject(rawRig.features)) {
      const cleanFeat = {};
      let featCount = 0;
      for (const k of FEATURE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(rawRig.features, k) && typeof rawRig.features[k] === 'boolean') {
          cleanFeat[k] = rawRig.features[k];
          featCount++;
        }
      }
      if (featCount > 0) {
        out.features = cleanFeat;
        hasContent = true;
      }
    }

    const sections = [
      ['face', FACE_SPEC],
      ['hair', HAIR_SPEC],
      ['body', BODY_SPEC],
      ['sitting', SITTING_SPEC],
      ['dangling', DANGLING_SPEC],
      ['danglingHigh', DANGLING_HIGH_SPEC],
      ['falling', FALLING_SPEC],
    ];
    for (const [secKey, spec] of sections) {
      const cleanSec = sanitizeSectionNumbers(rawRig[secKey], spec);
      if (cleanSec) {
        out[secKey] = cleanSec;
        hasContent = true;
      }
    }

    if (!hasContent) return null;
    if (!out.version) out.version = RIG_SCHEMA_VERSION;
    return out;
  }

  function normalizeLegGroup(g, fallbackSplitX, minSpan = 20) {
    const splitX = clampNum(g.legSplitX, 60, 452, fallbackSplitX);
    let leftMinX = clampNum(g.legLeftMinX, 16, splitX - 12, Math.max(16, splitX - 62));
    let leftPivotX = clampNum(g.legLeftPivotX, leftMinX + 4, splitX - 4, Math.round((leftMinX + splitX) * 0.5));
    let rightMaxX = clampNum(g.legRightMaxX, splitX + 12, 496, Math.min(496, splitX + 62));
    let rightPivotX = clampNum(g.legRightPivotX, splitX + 4, rightMaxX - 4, Math.round((splitX + rightMaxX) * 0.5));
    if (rightPivotX - leftPivotX < minSpan) {
      leftPivotX = Math.max(24, splitX - minSpan * 0.5);
      rightPivotX = Math.min(488, splitX + minSpan * 0.5);
    }
    if (leftMinX > leftPivotX - 4) leftMinX = Math.max(16, leftPivotX - 18);
    if (rightMaxX < rightPivotX + 4) rightMaxX = Math.min(496, rightPivotX + 18);
    return {
      legSplitX: splitX,
      legLeftMinX: leftMinX,
      legLeftPivotX: leftPivotX,
      legRightPivotX: rightPivotX,
      legRightMaxX: rightMaxX,
    };
  }

  /**
   * Build a 100% complete, finite, GPU-ready parametric rig definition from character metadata,
   * opaque sprite bounds, anchors, and optional layered arm bounds.
   *
   * @param {Object} pack
   * @param {{minX:number,maxX:number,minY:number,maxY:number}} standBounds
   * @param {{minX:number,maxX:number,minY:number,maxY:number}} sitBounds
   * @param {Object} anchors
   * @param {Object} [layerBounds]
   * @returns {Object}
   */
  function resolveParametricRig(pack, standBounds, sitBounds, anchors, layerBounds = null) {
    const raw = sanitizeParametricRig(pack && pack.rig) || {};
    const rawFeat = raw.features || {};
    const sb = standBounds || { minX: 96, maxX: 416, minY: 42, maxY: 490 };
    const sitb = sitBounds || sb;
    const anc = anchors || {};
    const lb = isPlainObject(layerBounds) ? layerBounds : {};

    const bodyW = Math.max(80, sb.maxX - sb.minX);
    const bodyH = Math.max(120, sb.maxY - sb.minY);
    const centerX = clampNum(anc.feetX, 80, 432, Math.round((sb.minX + sb.maxX) * 0.5));
    const feetY = clampNum(anc.feetY, 180, 506, sb.maxY || 490);
    const sitAnchorY = clampNum(anc.sitAnchorY, 180, 506, sitb.maxY || 486);
    const sitSeatY = clampNum(anc.sitSeatY, 160, sitAnchorY - 24, Math.round(sitb.minY + (sitb.maxY - sitb.minY) * 0.78));

    const eyes = pack && isPlainObject(pack.eyes) ? pack.eyes : null;
    const cheeks = pack && isPlainObject(pack.cheeks) ? pack.cheeks : null;
    const standCheeks = cheeks && isPlainObject(cheeks.standing) ? cheeks.standing : null;
    const sitCheeks = cheeks && isPlainObject(cheeks.sitting) ? cheeks.sitting : null;

    const autoFaceCx = eyes ? (eyes.leftX + eyes.rightX) * 0.5 : centerX;
    const autoFaceCy = eyes ? (eyes.leftY + eyes.rightY) * 0.5 : sb.minY + bodyH * 0.36;
    const autoEyeSpan = eyes ? Math.max(40, Math.abs(eyes.rightX - eyes.leftX)) : bodyW * 0.34;
    const autoSitDy =
      standCheeks && sitCheeks
        ? clampNum(sitCheeks.y - standCheeks.y, -48, 48, 0)
        : clampNum(sitb.minY - sb.minY, -48, 48, 0);

    const autoNeckY = clampNum(
      standCheeks ? standCheeks.y + Math.max(24, autoEyeSpan * 0.34) : autoFaceCy + autoEyeSpan * 0.72,
      sb.minY + bodyH * 0.34,
      sb.minY + bodyH * 0.68,
      256
    );

    const rf = raw.face || {};
    const resolvedCenterX = clampNum(rf.centerX, 30, 482, autoFaceCx);
    const resolvedCenterY = clampNum(rf.centerY, 30, 460, autoFaceCy);
    const resolvedSitCenterY = clampNum(
      rf.sitCenterY,
      30,
      460,
      clampNum(resolvedCenterY + autoSitDy, 30, 460, resolvedCenterY)
    );
    const resolvedNeckPivotX = clampNum(rf.neckPivotX, 40, 472, autoFaceCx);
    const resolvedNeckPivotY = Math.max(
      clampNum(rf.neckPivotY, 60, 450, autoNeckY),
      Math.min(450, resolvedCenterY + 12)
    );
    const resolvedSitNeckPivotY = Math.max(
      clampNum(
        rf.sitNeckPivotY,
        60,
        450,
        clampNum(resolvedNeckPivotY + autoSitDy, 60, 450, resolvedNeckPivotY)
      ),
      Math.min(450, resolvedSitCenterY + 12)
    );
    const face = {
      centerX: resolvedCenterX,
      centerY: resolvedCenterY,
      sitCenterX: clampNum(rf.sitCenterX, 30, 482, resolvedCenterX),
      sitCenterY: resolvedSitCenterY,
      radiusX: clampNum(rf.radiusX, 24, 180, Math.max(54, autoEyeSpan * 0.78)),
      radiusY: clampNum(rf.radiusY, 20, 150, Math.max(40, autoEyeSpan * 0.56)),
      neckPivotX: resolvedNeckPivotX,
      neckPivotY: resolvedNeckPivotY,
      sitNeckPivotX: clampNum(rf.sitNeckPivotX, 40, 472, resolvedNeckPivotX),
      sitNeckPivotY: resolvedSitNeckPivotY,
      neckBandHalf: clampNum(rf.neckBandHalf, 10, 64, 22),
    };

    const rh = raw.hair || {};
    const autoHairInner = clampNum(autoEyeSpan * 0.68, 42, 140, 72);
    const autoHairOuter = clampNum(bodyW * 0.38, autoHairInner + 20, 210, 112);
    const hairInner = clampNum(rh.innerHalfWidth, 24, 210, autoHairInner);
    const hairOuter = Math.max(hairInner + 14, clampNum(rh.outerHalfWidth, 36, 250, autoHairOuter));
    const hairTopY = clampNum(rh.topY, 20, 420, Math.max(sb.minY + 30, face.centerY - 12));
    const hairStandBot = Math.max(hairTopY + 36, clampNum(rh.standBottomY, 60, 504, Math.min(feetY - 60, face.neckPivotY + bodyH * 0.28)));
    const hairSitBot = Math.max(hairTopY + 36, clampNum(rh.sitBottomY, 60, 504, Math.min(sitSeatY - 8, hairStandBot - 8)));
    const hair = {
      centerX: clampNum(rh.centerX, 40, 472, face.centerX),
      innerHalfWidth: hairInner,
      outerHalfWidth: hairOuter,
      topY: hairTopY,
      standBottomY: hairStandBot,
      sitBottomY: hairSitBot,
      amp: clampNum(rh.amp, 0, 10, 4.0),
    };

    const rb = raw.body || {};
    const autoChestY = clampNum(face.neckPivotY + (feetY - face.neckPivotY) * 0.28, face.neckPivotY + 20, feetY - 60, 320);
    const skirtTopY = clampNum(rb.skirtTopY, 100, 470, clampNum(autoChestY + 12, face.neckPivotY + 30, feetY - 50, 336));
    const maxSafeSkirtBottomY = Math.max(skirtTopY + 24, Math.min(504, feetY - 22));
    const skirtBottomY = Math.min(
      maxSafeSkirtBottomY,
      Math.max(skirtTopY + 24, clampNum(rb.skirtBottomY, 120, 504, Math.min(feetY - 26, sitSeatY + 8)))
    );
    const body = {
      centerX: clampNum(rb.centerX, 40, 472, centerX),
      chestY: clampNum(rb.chestY, 80, 460, autoChestY),
      skirtTopY,
      skirtBottomY,
      skirtAmp: clampNum(rb.skirtAmp, 0, 6, 2.2),
    };

    const rs = raw.sitting || {};
    const resolvedSitSeatY = clampNum(rs.seatY, 140, 480, sitSeatY);
    const sitLegs = normalizeLegGroup(rs, centerX);
    const sitting = {
      seatY: resolvedSitSeatY,
      kneeY: clampNum(rs.kneeY, 140, 482, Math.min(sitAnchorY - 24, resolvedSitSeatY + 2)),
      ...sitLegs,
    };

    const rd = raw.dangling || {};
    const autoLowArmLPivX = lb.danglingArmL
      ? clampNum(lb.danglingArmL.maxX - 7, 40, 250, centerX - 52)
      : centerX - 52;
    const autoLowArmLPivY = lb.danglingArmL
      ? clampNum(lb.danglingArmL.minY + (lb.danglingArmL.maxY - lb.danglingArmL.minY) * 0.48, 120, 420, body.chestY - 12)
      : body.chestY - 12;
    const autoLowArmRPivX = lb.danglingArmR
      ? clampNum(lb.danglingArmR.minX + 7, 260, 472, centerX + 52)
      : centerX + 52;
    const autoLowArmRPivY = lb.danglingArmR
      ? clampNum(lb.danglingArmR.minY + (lb.danglingArmR.maxY - lb.danglingArmR.minY) * 0.48, 120, 420, body.chestY - 12)
      : body.chestY - 12;
    const lowLegs = normalizeLegGroup(rd, centerX);
    const lowLegTopY = clampNum(rd.legTopY, 160, 484, Math.min(feetY - 36, body.skirtBottomY + 8));
    const lowArmLPivX = clampNum(rd.armLeftPivotX, 20, 450, autoLowArmLPivX);
    const lowArmRPivX = clampNum(rd.armRightPivotX, 60, 492, autoLowArmRPivX);
    const dangling = {
      headCenterX: clampNum(rd.headCenterX, 40, 472, face.centerX),
      headCenterY: clampNum(rd.headCenterY, 40, 440, face.centerY),
      armLeftPivotX: lowArmLPivX,
      armLeftPivotY: clampNum(rd.armLeftPivotY, 80, 460, autoLowArmLPivY),
      armLeftSplitX: clampNum(rd.armLeftSplitX, 20, 450, lb.danglingArmL ? lb.danglingArmL.maxX : lowArmLPivX + 7),
      armRightPivotX: lowArmRPivX,
      armRightPivotY: clampNum(rd.armRightPivotY, 80, 460, autoLowArmRPivY),
      armRightSplitX: clampNum(rd.armRightSplitX, 60, 492, lb.danglingArmR ? lb.danglingArmR.minX : lowArmRPivX - 7),
      legTopY: lowLegTopY,
      legPivotY: clampNum(rd.legPivotY, 160, 486, Math.min(feetY - 28, lowLegTopY + 5)),
      ...lowLegs,
      torsoY: Math.max(clampNum(rd.torsoY, 120, 460, body.chestY), Math.min(460, face.neckPivotY)),
      hairTopY: clampNum(rd.hairTopY, 40, 420, hair.topY),
      hairBottomY: Math.max(
        clampNum(rd.hairTopY, 40, 420, hair.topY) + 32,
        clampNum(rd.hairBottomY, 80, 504, hair.standBottomY)
      ),
    };

    const rdh = raw.danglingHigh || {};
    const highPinchX = clampNum(anc.highPinchX, 40, 472, 320);
    const highPinchY = clampNum(anc.highPinchY, 20, 380, 120);
    const highFeetX = clampNum(anc.highFeetX, 80, 472, Math.min(440, highPinchX + 36));
    const highFeetY = clampNum(anc.highFeetY, highPinchY + 120, 504, 456);
    const autoHighArmLPivX = lb.danglingHighArmL
      ? clampNum((lb.danglingHighArmL.minX + lb.danglingHighArmL.maxX) * 0.5, 40, 472, 200)
      : 200;
    const autoHighArmLPivY = lb.danglingHighArmL
      ? clampNum(lb.danglingHighArmL.minY + 10, 80, 440, 312)
      : 312;
    const autoHighArmRPivX = lb.danglingHighArmR
      ? clampNum((lb.danglingHighArmR.minX + lb.danglingHighArmR.maxX) * 0.5, 40, 472, 286)
      : 286;
    const autoHighArmRPivY = lb.danglingHighArmR
      ? clampNum(lb.danglingHighArmR.minY + 12, 80, 440, 272)
      : 272;
    const highLegs = normalizeLegGroup(rdh, highFeetX);
    const highLegTopY = clampNum(rdh.legTopY, 140, 480, Math.max(highPinchY + 140, highFeetY - 84));
    const hasDizzyCoords =
      typeof rdh.dizzyLeftX === 'number' &&
      typeof rdh.dizzyLeftY === 'number' &&
      typeof rdh.dizzyRightX === 'number' &&
      typeof rdh.dizzyRightY === 'number';
    const highHairTopY = clampNum(rdh.hairTopY, 30, 440, 210);
    const danglingHigh = {
      headCenterX: clampNum(rdh.headCenterX, 30, 482, Math.max(90, highPinchX - 135)),
      headCenterY: clampNum(rdh.headCenterY, 30, 460, Math.min(320, highPinchY + 110)),
      bodyCenterX: clampNum(rdh.bodyCenterX, 30, 482, Math.round((highPinchX + highFeetX) * 0.5)),
      bodyCenterY: clampNum(rdh.bodyCenterY, 40, 460, Math.round((highPinchY + highFeetY) * 0.5)),
      armLeftPivotX: clampNum(rdh.armLeftPivotX, 20, 492, autoHighArmLPivX),
      armLeftPivotY: clampNum(rdh.armLeftPivotY, 60, 470, autoHighArmLPivY),
      armRightPivotX: clampNum(rdh.armRightPivotX, 20, 492, autoHighArmRPivX),
      armRightPivotY: clampNum(rdh.armRightPivotY, 60, 470, autoHighArmRPivY),
      hairMaxX: clampNum(rdh.hairMaxX, 40, 472, 232),
      hairTopY: highHairTopY,
      hairBottomY: Math.max(highHairTopY + 40, clampNum(rdh.hairBottomY, 80, 504, 410)),
      collarProtectX: clampNum(rdh.collarProtectX, 20, 492, 174),
      collarProtectY: clampNum(rdh.collarProtectY, 40, 480, 326),
      legTopY: highLegTopY,
      legPivotY: clampNum(rdh.legPivotY, 140, 484, Math.min(highFeetY - 24, highLegTopY + 6)),
      ...highLegs,
      clothConeY: clampNum(rdh.clothConeY, 48, 220, 120),
      clothConeLeft: clampNum(rdh.clothConeLeft, 24, 160, 58),
      clothConeRight: clampNum(rdh.clothConeRight, 24, 160, 84),
      dizzyLeftX: clampNum(rdh.dizzyLeftX, 20, 492, 148),
      dizzyLeftY: clampNum(rdh.dizzyLeftY, 20, 492, 232),
      dizzyRightX: clampNum(rdh.dizzyRightX, 20, 492, 218),
      dizzyRightY: clampNum(rdh.dizzyRightY, 20, 492, 204),
      dizzyRadius: clampNum(rdh.dizzyRadius, 6, 44, hasDizzyCoords ? 18 : 0),
      mouthX: clampNum(rdh.mouthX, 20, 492, 194),
      mouthY: clampNum(rdh.mouthY, 20, 492, 256),
      highFeetY,
    };

    const rfall = raw.falling || {};
    const fallLegs = normalizeLegGroup(rfall, centerX);
    const fallLegTopY = clampNum(rfall.legTopY, 160, 482, Math.min(feetY - 36, body.skirtBottomY + 6));
    const fallArmLMinX = clampNum(rfall.armLeftMinX, 0, 440, Math.max(30, centerX - 156));
    const fallArmLMaxX = Math.max(fallArmLMinX + 24, clampNum(rfall.armLeftMaxX, 10, 460, Math.max(70, centerX - 64)));
    const fallArmLMinY = clampNum(rfall.armLeftMinY, 20, 440, Math.max(80, face.neckPivotY - 60));
    const fallArmLMaxY = Math.max(fallArmLMinY + 24, clampNum(rfall.armLeftMaxY, 40, 470, face.neckPivotY + 28));
    const fallArmRMinX = clampNum(rfall.armRightMinX, 50, 500, Math.min(440, centerX + 64));
    const fallArmRMaxX = Math.max(fallArmRMinX + 24, clampNum(rfall.armRightMaxX, 60, 512, Math.min(482, centerX + 156)));
    const fallArmRMinY = clampNum(rfall.armRightMinY, 20, 440, fallArmLMinY);
    const fallArmRMaxY = Math.max(fallArmRMinY + 24, clampNum(rfall.armRightMaxY, 40, 470, fallArmLMaxY));
    const fallHairTopY = clampNum(rfall.hairTopY, 40, 420, hair.topY);
    const fallSkirtTopY = clampNum(rfall.skirtTopY, 120, 470, body.skirtTopY);
    const falling = {
      pivotX: clampNum(rfall.pivotX, 40, 472, centerX),
      pivotY: clampNum(rfall.pivotY, 60, 450, Math.round((sb.minY + feetY) * 0.48)),
      armLeftPivotX: clampNum(rfall.armLeftPivotX, 20, 450, fallArmLMaxX - 4),
      armLeftPivotY: clampNum(rfall.armLeftPivotY, 60, 450, Math.round((fallArmLMinY + fallArmLMaxY) * 0.6)),
      armLeftMinX: fallArmLMinX,
      armLeftMaxX: fallArmLMaxX,
      armLeftMinY: fallArmLMinY,
      armLeftMaxY: fallArmLMaxY,
      armRightPivotX: clampNum(rfall.armRightPivotX, 60, 492, fallArmRMinX + 4),
      armRightPivotY: clampNum(rfall.armRightPivotY, 60, 450, Math.round((fallArmRMinY + fallArmRMaxY) * 0.6)),
      armRightMinX: fallArmRMinX,
      armRightMaxX: fallArmRMaxX,
      armRightMinY: fallArmRMinY,
      armRightMaxY: fallArmRMaxY,
      hairTopY: fallHairTopY,
      hairBottomY: Math.max(fallHairTopY + 36, clampNum(rfall.hairBottomY, 80, 504, hair.standBottomY)),
      skirtTopY: fallSkirtTopY,
      skirtBottomY: Math.max(fallSkirtTopY + 24, clampNum(rfall.skirtBottomY, 140, 504, body.skirtBottomY)),
      legTopY: fallLegTopY,
      legPivotY: clampNum(rfall.legPivotY, 160, 486, Math.min(feetY - 26, fallLegTopY + 6)),
      ...fallLegs,
    };

    const features = {
      headTurn: rawFeat.headTurn !== undefined ? rawFeat.headTurn : true,
      headTilt: rawFeat.headTilt !== undefined ? rawFeat.headTilt : true,
      hairSway: rawFeat.hairSway !== undefined ? rawFeat.hairSway : true,
      skirtFlutter: rawFeat.skirtFlutter !== undefined ? rawFeat.skirtFlutter : true,
      sitLegSwing: rawFeat.sitLegSwing !== undefined ? rawFeat.sitLegSwing : true,
      lowArmSwing: rawFeat.lowArmSwing !== undefined ? rawFeat.lowArmSwing : true,
      lowLegKick: rawFeat.lowLegKick !== undefined ? rawFeat.lowLegKick : true,
      highClothPull: rawFeat.highClothPull !== undefined ? rawFeat.highClothPull : true,
      highArmSwing: rawFeat.highArmSwing !== undefined ? rawFeat.highArmSwing : true,
      highLegSwing: rawFeat.highLegSwing !== undefined ? rawFeat.highLegSwing : true,
      highHairSway: rawFeat.highHairSway !== undefined ? rawFeat.highHairSway : true,
      highDizzySpin:
        rawFeat.highDizzySpin !== undefined ? Boolean(rawFeat.highDizzySpin && hasDizzyCoords) : hasDizzyCoords,
      fallMotion: rawFeat.fallMotion !== undefined ? rawFeat.fallMotion : true,
    };

    return {
      version: raw.version || RIG_SCHEMA_VERSION,
      features,
      face,
      hair,
      body,
      sitting,
      dangling,
      danglingHigh,
      falling,
    };
  }

  return {
    RIG_SCHEMA_VERSION,
    FEATURE_KEYS,
    clampCoord,
    sanitizeParametricRig,
    resolveParametricRig,
  };
});
