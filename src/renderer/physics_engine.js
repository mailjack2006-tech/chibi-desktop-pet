// Live2D & Zero-Jelly Single-Image Physics Engine, Anchor Geometry & Pointer Hit-Testing
// Extracted from renderer.js (P-07) — zero-bundler CSP-safe IIFE mounted on window.ChibiPhysicsEngine.
(function (root) {
  'use strict';

  const STAGE_CONSTS =
    root && root.ChibiWebGLStage && root.ChibiWebGLStage.SPRITE_CONSTANTS
      ? root.ChibiWebGLStage.SPRITE_CONSTANTS
      : {
          SPRITE_SIZE: 512,
          FEET_X: 256,
          FEET_Y: 490,
          SIT_ANCHOR_X: 256,
          SIT_ANCHOR_Y: 486,
          SIT_SEAT_Y: 364,
          PINCH_X: 256,
          PINCH_Y: 76,
          HIGH_PINCH_X: 348,
          HIGH_PINCH_Y: 171,
          HIGH_FEET_X: 338,
          HIGH_FEET_Y: 466,
          FALL_ANCHOR_X: 256,
          FALL_ANCHOR_Y: 485,
          FALL_HEAD_X: 236,
          FALL_HEAD_Y: 177,
        };

  const {
    SPRITE_SIZE,
    FEET_X,
    FEET_Y,
    SIT_ANCHOR_X,
    SIT_ANCHOR_Y,
    SIT_SEAT_Y,
    PINCH_X,
    PINCH_Y,
    HIGH_PINCH_X,
    HIGH_PINCH_Y,
    HIGH_FEET_X,
    HIGH_FEET_Y,
    FALL_ANCHOR_X,
    FALL_ANCHOR_Y,
    FALL_HEAD_X,
    FALL_HEAD_Y,
  } = STAGE_CONSTS;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const randRange = (lo, hi) => lo + Math.random() * (hi - lo);

  function createPhysicsEngine(opts) {
    const {
      pet,
      activeChar,
      smartUI,
      getViewport,
      getElapsed,
      getAlphaMaps,
      getStageStatus,
      callbacks = {},
    } = opts || {};

    let lastRemotePosture = 'standing';
    let beatNoteCooldown = 1.6;

    function getGroundY() {
      const vp = getViewport();
      return Math.max(80, vp.taskbarTopY - 1);
    }

    function getFeetAnchor() {
      const a = activeChar.anchors;
      return {
        x: a && typeof a.feetX === 'number' ? a.feetX : FEET_X,
        y: a && typeof a.feetY === 'number' ? a.feetY : FEET_Y,
      };
    }

    function getSitAnchor() {
      const a = activeChar.anchors;
      return {
        x: a && typeof a.sitAnchorX === 'number' ? a.sitAnchorX : SIT_ANCHOR_X,
        y: a && typeof a.sitAnchorY === 'number' ? a.sitAnchorY : SIT_ANCHOR_Y,
      };
    }

    function getPinchAnchor() {
      const a = activeChar.anchors;
      return {
        x: a && typeof a.pinchX === 'number' ? a.pinchX : PINCH_X,
        y: a && typeof a.pinchY === 'number' ? a.pinchY : PINCH_Y,
      };
    }

    function getHighPinchAnchor() {
      const a = activeChar.anchors;
      if (activeChar.rigType !== 1) {
        const pa = getPinchAnchor();
        return {
          x: a && typeof a.highPinchX === 'number' ? a.highPinchX : pa.x,
          y: a && typeof a.highPinchY === 'number' ? a.highPinchY : pa.y,
        };
      }
      return {
        x: a && typeof a.highPinchX === 'number' ? a.highPinchX : HIGH_PINCH_X,
        y: a && typeof a.highPinchY === 'number' ? a.highPinchY : HIGH_PINCH_Y,
      };
    }

    function getHighFeetAnchor() {
      const a = activeChar.anchors;
      if (activeChar.rigType !== 1) {
        const feet = getFeetAnchor();
        return {
          x: a && typeof a.highFeetX === 'number' ? a.highFeetX : feet.x,
          y: a && typeof a.highFeetY === 'number' ? a.highFeetY : feet.y,
        };
      }
      return {
        x: a && typeof a.highFeetX === 'number' ? a.highFeetX : HIGH_FEET_X,
        y: a && typeof a.highFeetY === 'number' ? a.highFeetY : HIGH_FEET_Y,
      };
    }

    function getFallAnchor() {
      const a = activeChar.anchors;
      if (activeChar.rigType === 1) {
        return { x: FALL_ANCHOR_X, y: FALL_ANCHOR_Y };
      }
      const feet = getFeetAnchor();
      return {
        x: a && typeof a.fallAnchorX === 'number' ? a.fallAnchorX : feet.x,
        y: a && typeof a.fallAnchorY === 'number' ? a.fallAnchorY : feet.y,
      };
    }

    function getSittingY() {
      const vp = getViewport();
      const s = pet.displaySize / SPRITE_SIZE;
      const sitAnchorY = (activeChar.anchors && activeChar.anchors.sitAnchorY) || SIT_ANCHOR_Y;
      const sitSeatY = (activeChar.anchors && activeChar.anchors.sitSeatY) || SIT_SEAT_Y;
      return vp.taskbarTopY + (sitAnchorY - sitSeatY) * s;
    }

    function getRestY() {
      return pet.posture === 'sitting' ? getSittingY() : getGroundY();
    }

    function getHorizontalBounds() {
      const vp = getViewport();
      const margin = Math.max(52, pet.displaySize * 0.34);
      return {
        minX: margin,
        maxX: Math.max(margin, vp.viewW - margin),
      };
    }

    function notifyPosture(nextP) {
      lastRemotePosture = nextP;
      if (typeof callbacks.onNotifyPosture === 'function') {
        callbacks.onNotifyPosture(nextP);
      }
    }

    function setPosture(nextPosture, withTransition = true, fromRemote = false) {
      if (nextPosture !== 'standing' && nextPosture !== 'sitting') return;
      const requested = nextPosture;
      if (nextPosture === 'sitting' && !activeChar.capabilities.sitting) {
        nextPosture = 'standing';
      }
      const ecoPaused = typeof callbacks.getEcoPaused === 'function' ? callbacks.getEcoPaused() : false;
      if (!withTransition || pet.isDragging || pet.isFallingFromDrag || pet.isHidden || ecoPaused) {
        pet.pendingPosture = null;
        pet.pendingPostureFromRemote = false;
        pet.postureSwapTimer = 0;
        if (pet.isDragging) {
          pet.dragStartPosture = nextPosture;
        }
        if (pet.posture === nextPosture) {
          if (requested !== nextPosture) notifyPosture(nextPosture);
          return;
        }
        pet.posture = nextPosture;
        pet.autoSitTimer = 18.0;
        if (!pet.isDragging && !pet.isAirborne && !pet.isFallingFromDrag) {
          pet.y = getRestY();
        }
        if (!fromRemote || requested !== nextPosture) {
          notifyPosture(nextPosture);
        }
        return;
      }

      const effectivePosture = pet.pendingPosture || pet.posture;
      if (effectivePosture === nextPosture) {
        if (requested !== nextPosture) notifyPosture(nextPosture);
        return;
      }
      pet.autoSitTimer = 18.0;

      if (pet.posture === nextPosture && pet.pendingPosture) {
        pet.pendingPosture = null;
        pet.pendingPostureFromRemote = false;
        pet.postureSwapTimer = 0;
        if (!fromRemote || requested !== nextPosture) {
          notifyPosture(nextPosture);
        }
        return;
      }

      if (pet.isAirborne && !pet.isFallingFromDrag) {
        pet.isAirborne = false;
        pet.vx = 0;
        pet.vy = 0;
      }
      pet.pendingPosture = nextPosture;
      pet.pendingPostureFromRemote = Boolean(fromRemote);
      pet.postureSwapTimer = 0.085;
      if (nextPosture === 'sitting') {
        pet.bodySquashVel = -2.4;
        pet.headBounceVel = 120;
        pet.hairFloatVel -= 145;
        pet.coatFloatVel -= 175;
      } else {
        pet.bodySquashVel = -2.0;
        pet.headBounceVel = 72;
        pet.hairFloatVel -= 95;
        pet.coatFloatVel -= 120;
      }
    }

    function clientToSpriteCoordsAt(clientX, clientY, petX, petY) {
      const s = pet.displaySize / SPRITE_SIZE;
      if (pet.isDragging) {
        const dx = clientX - (pet.pinchX + pet.poseSlideX);
        const dy = clientY - (pet.pinchY + pet.poseSlideY);
        const cos = Math.cos(-pet.dangleAngle);
        const sin = Math.sin(-pet.dangleAngle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        const pa = getPinchAnchor();
        const hp = getHighPinchAnchor();
        const px0 = pet.isHighLift ? hp.x : pa.x;
        const py0 = pet.isHighLift ? hp.y : pa.y;
        return { sx: lx / s + px0, sy: ly / s + py0 };
      }
      if (pet.isFallingFromDrag) {
        if (activeChar.rigType === 1) {
          const sx = (clientX - petX) / s + FALL_ANCHOR_X;
          const sy = (clientY - petY) / s + FALL_ANCHOR_Y;
          return { sx, sy };
        }
        const fa = activeChar.rigType === 3 ? getFallAnchor() : getFeetAnchor();
        const px = (clientX - petX) / s + fa.x;
        const py = (clientY - petY) / s + fa.y;
        const pRig = activeChar.rigType === 3 ? activeChar.parametricRig : null;
        const pivotX = pRig && pRig.falling ? pRig.falling.pivotX : fa.x;
        const pivotY = pRig && pRig.falling ? pRig.falling.pivotY : 256;
        const dx = px - pivotX;
        const dy = py - pivotY;
        const cos = Math.cos(-pet.fallTilt);
        const sin = Math.sin(-pet.fallTilt);
        return {
          sx: pivotX + (dx * cos - dy * sin),
          sy: pivotY + (dx * sin + dy * cos),
        };
      }
      const anchor = pet.posture === 'sitting' ? getSitAnchor() : getFeetAnchor();
      const scaleY = clamp(1 + pet.bodySquash, 0.76, 1.22);
      const scaleX = 1 / Math.sqrt(scaleY);
      const sx = (clientX - petX) / (s * scaleX) + anchor.x;
      const sy = (clientY - petY) / (s * scaleY) + anchor.y;
      return { sx, sy };
    }

    function clientToSpriteCoords(clientX, clientY) {
      return clientToSpriteCoordsAt(clientX, clientY, pet.x, pet.y);
    }

    function sampleAlphaHalo(activeMap, sx, sy) {
      const offsets = [
        [0, 0],
        [-16, 0],
        [16, 0],
        [0, -16],
        [0, 16],
        [0, 26],
      ];
      for (let i = 0; i < offsets.length; i++) {
        const ix = Math.floor(sx + offsets[i][0]);
        const iy = Math.floor(sy + offsets[i][1]);
        if (ix < 0 || ix >= SPRITE_SIZE || iy < 0 || iy >= SPRITE_SIZE) continue;
        if (activeMap[iy * SPRITE_SIZE + ix] > 16) return true;
      }
      return false;
    }

    function hitTest(clientX, clientY) {
      const st = getStageStatus();
      if (pet.clickThroughLock || pet.isHidden || st.glContextLost || !st.glPipelineReady) return false;
      const alphaMaps = getAlphaMaps();
      const activeMap = pet.isDragging
        ? (pet.isHighLift ? alphaMaps.danglingHigh : alphaMaps.dangling)
        : pet.isFallingFromDrag
          ? alphaMaps.falling
          : pet.posture === 'sitting'
            ? alphaMaps.sitting
            : alphaMaps.standing;
      if (!st.assetsReady || !activeMap) return false;

      const { sx, sy } = clientToSpriteCoordsAt(clientX, clientY, pet.x, pet.y);
      if (sampleAlphaHalo(activeMap, sx, sy)) return true;

      if (!pet.isDragging && !pet.isFallingFromDrag && performance.now() - pet.lastClickTime < 480) {
        const pre = clientToSpriteCoordsAt(
          clientX,
          clientY,
          pet.lastClickPetX || pet.x,
          pet.lastClickPetY || getRestY()
        );
        if (sampleAlphaHalo(activeMap, pre.sx, pre.sy)) return true;
      }
      return false;
    }

    function isOnHeadRegion(clientX, clientY) {
      const { sx, sy } = clientToSpriteCoords(clientX, clientY);
      const hr =
        pet.posture === 'sitting' && activeChar.sitHeadRegion
          ? activeChar.sitHeadRegion
          : activeChar.headRegion || { minX: 100, maxX: 412, minY: 20, maxY: 200 };
      return sx >= hr.minX && sx <= hr.maxX && sy >= hr.minY && sy <= hr.maxY;
    }

    function detectCheekZone(clientX, clientY) {
      if (!activeChar.capabilities.cheekPinch || !activeChar.cheeks) return null;
      if (pet.isDragging || pet.isAirborne) return null;
      const { sx, sy } = clientToSpriteCoords(clientX, clientY);
      const cDef =
        pet.posture === 'sitting' && activeChar.cheeks.sitting
          ? activeChar.cheeks.sitting
          : activeChar.cheeks.standing;
      const cy = cDef.y;
      const leftCx = cDef.leftX;
      const rightCx = cDef.rightX;

      const dl = ((sx - leftCx) / 24) ** 2 + ((sy - cy) / 19) ** 2;
      if (dl <= 1.0) return { side: -1, ox: leftCx, oy: cy };

      const dr = ((sx - rightCx) / 24) ** 2 + ((sy - cy) / 19) ** 2;
      if (dr <= 1.0) return { side: 1, ox: rightCx, oy: cy };

      return null;
    }

    function beginLiftDrag(clientX, clientY, nowMs = performance.now()) {
      const vp = getViewport();
      const isPrecisionRig = activeChar.rigType === 1;
      const isParametricRig = activeChar.rigType === 3;
      const pRig = isParametricRig ? activeChar.parametricRig : null;
      const isFullLive2D = isPrecisionRig || isParametricRig;
      const allowHighPull = isPrecisionRig || (isParametricRig && (!pRig || pRig.features.highClothPull));
      const wasFalling = pet.isFallingFromDrag;
      const wasAirborneStanding = pet.isAirborne && !wasFalling && pet.posture !== 'sitting';
      const preAirTilt = wasAirborneStanding ? clamp(pet.vx * 0.0004, -0.18, 0.18) : 0;
      const s = pet.displaySize / SPRITE_SIZE;
      const feet = getFeetAnchor();
      const pa = getPinchAnchor();

      const basePinchY = getGroundY() - Math.max(24, feet.y - pa.y) * s;
      const enterHigh = vp.taskbarTopY * 0.13;
      const directHighCatch = activeChar.capabilities.danglingHigh && wasFalling && basePinchY - clientY > enterHigh;

      pet.isDragging = true;
      pet.busyUiCooldown = 1.2;
      pet.dragStartPosture = wasFalling ? 'standing' : pet.posture;
      pet.isHighLift = directHighCatch;
      pet.targetHighLift = directHighCatch;
      pet.pendingPosture = null;
      pet.pendingPostureFromRemote = false;
      pet.postureSwapTimer = 0;
      pet.swapPreTimer = 0;
      pet.poseSlideX = 0;
      pet.poseSlideY = 0;
      pet.dangleSquash = isFullLive2D ? (directHighCatch ? -0.10 : 0.07) : (directHighCatch ? -0.06 : 0.04);
      pet.dangleSquashVel = isFullLive2D ? (directHighCatch ? 2.8 : 1.4) : (directHighCatch ? 1.8 : 1.0);
      pet.clothPullX = 0;
      pet.clothPullY = isFullLive2D && (!directHighCatch || allowHighPull) ? (directHighCatch ? 10 : 6) : 0;
      pet.clothPullVx = 0;
      pet.clothPullVy = isFullLive2D && (!directHighCatch || allowHighPull) ? (directHighCatch ? 170 : 145) : 0;
      pet.dizzyRecoverTimer = 0;
      pet.isAirborne = false;
      pet.isFallingFromDrag = false;
      pet.happyTimer = 0;
      pet.patTimer = 0;
      pet.poutTimer = 0;
      pet.autoSitTimer = 18.0;

      if (isPrecisionRig) {
        let curHeadX;
        let curHeadY;
        if (wasFalling) {
          curHeadX = pet.x + (FALL_HEAD_X - FALL_ANCHOR_X) * s;
          curHeadY = pet.y + (FALL_HEAD_Y - FALL_ANCHOR_Y) * s;
        } else if (pet.dragStartPosture === 'sitting') {
          curHeadX = pet.x + (242 - SIT_ANCHOR_X) * s;
          curHeadY = pet.y + (186 - SIT_ANCHOR_Y) * s;
        } else {
          curHeadX = pet.x + (248 - FEET_X) * s;
          curHeadY = pet.y + (184 - FEET_Y) * s;
        }
        if (directHighCatch) {
          const hp = getHighPinchAnchor();
          const targetPinchX = curHeadX + (hp.x - 216) * s;
          const targetPinchY = curHeadY + (hp.y - 204) * s;
          pet.pinchOffsetX = clamp(targetPinchX - clientX, -pet.displaySize * 0.48, pet.displaySize * 0.48);
          pet.pinchOffsetY = clamp(targetPinchY - clientY, -pet.displaySize * 0.48, pet.displaySize * 0.48);
        } else {
          const currentPinchX = curHeadX + (pa.x - 256) * s;
          const currentPinchY = curHeadY - (176 - pa.y) * s;
          pet.pinchOffsetX = clamp(currentPinchX - clientX, -pet.displaySize * 0.36, pet.displaySize * 0.36);
          pet.pinchOffsetY = clamp(currentPinchY - clientY, -pet.displaySize * 0.84, pet.displaySize * 0.25);
        }
        pet.dangleAngle = wasFalling ? clamp(pet.fallTilt, -0.35, 0.35) : 0;
      } else if (isParametricRig && pRig) {
        const a = activeChar.anchors || {};
        let curHeadX;
        let curHeadY;
        if (wasFalling) {
          const fa = getFallAnchor();
          const fallHeadX = typeof a.fallHeadX === 'number' ? a.fallHeadX : pRig.face.centerX;
          const fallHeadY = typeof a.fallHeadY === 'number' ? a.fallHeadY : pRig.face.centerY;
          const pivX = pRig.falling.pivotX;
          const pivY = pRig.falling.pivotY;
          const cF = Math.cos(pet.fallTilt);
          const sF = Math.sin(pet.fallTilt);
          const rx = fallHeadX - pivX;
          const ry = fallHeadY - pivY;
          const rotHeadX = pivX + (rx * cF - ry * sF);
          const rotHeadY = pivY + (rx * sF + ry * cF);
          curHeadX = pet.x + (rotHeadX - fa.x) * s;
          curHeadY = pet.y + (rotHeadY - fa.y) * s;
        } else if (pet.dragStartPosture === 'sitting') {
          const sitA = getSitAnchor();
          curHeadX = pet.x + (pRig.face.sitCenterX - sitA.x) * s;
          curHeadY = pet.y + (pRig.face.sitCenterY - sitA.y) * s;
        } else {
          const rx = pRig.face.centerX - feet.x;
          const ry = pRig.face.centerY - feet.y;
          const cA = Math.cos(preAirTilt);
          const sA = Math.sin(preAirTilt);
          curHeadX = pet.x + (rx * cA - ry * sA) * s;
          curHeadY = pet.y + (rx * sA + ry * cA) * s;
        }
        if (directHighCatch) {
          const hp = getHighPinchAnchor();
          const targetPinchX = curHeadX + (hp.x - pRig.danglingHigh.headCenterX) * s;
          const targetPinchY = curHeadY + (hp.y - pRig.danglingHigh.headCenterY) * s;
          pet.pinchOffsetX = clamp(targetPinchX - clientX, -pet.displaySize * 0.52, pet.displaySize * 0.52);
          pet.pinchOffsetY = clamp(targetPinchY - clientY, -pet.displaySize * 0.52, pet.displaySize * 0.52);
        } else {
          const currentPinchX = curHeadX + (pa.x - pRig.dangling.headCenterX) * s;
          const currentPinchY = curHeadY + (pa.y - pRig.dangling.headCenterY) * s;
          pet.pinchOffsetX = clamp(currentPinchX - clientX, -pet.displaySize * 0.42, pet.displaySize * 0.42);
          pet.pinchOffsetY = clamp(currentPinchY - clientY, -pet.displaySize * 0.88, pet.displaySize * 0.35);
        }
        pet.dangleAngle = wasFalling ? clamp(pet.fallTilt, -0.35, 0.35) : preAirTilt;
      } else {
        // Universal exact pixel-continuous pickup for all non-mask_girl characters
        const targetPinch = directHighCatch ? getHighPinchAnchor() : pa;
        let currentPinchX;
        let currentPinchY;
        if (wasFalling) {
          const pivotX = feet.x;
          const pivotY = 256;
          const cF = Math.cos(pet.fallTilt);
          const sF = Math.sin(pet.fallTilt);
          const rx = targetPinch.x - pivotX;
          const ry = targetPinch.y - pivotY;
          const rotX = pivotX + (rx * cF - ry * sF);
          const rotY = pivotY + (rx * sF + ry * cF);
          currentPinchX = pet.x + (rotX - feet.x) * s;
          currentPinchY = pet.y + (rotY - feet.y) * s;
          pet.dangleAngle = clamp(pet.fallTilt, -0.52, 0.52);
        } else if (pet.dragStartPosture === 'sitting') {
          const sitA = getSitAnchor();
          const standB = activeChar.autoBounds;
          const sitB = activeChar.sitAutoBounds;
          const dxHead = standB && sitB ? (sitB.minX + sitB.maxX - (standB.minX + standB.maxX)) * 0.5 : 0;
          const dyHead = standB && sitB ? sitB.minY - standB.minY : 0;
          currentPinchX = pet.x + (targetPinch.x + dxHead - sitA.x) * s;
          currentPinchY = pet.y + (targetPinch.y + dyHead - sitA.y) * s;
          pet.dangleAngle = 0;
        } else {
          const rx = targetPinch.x - feet.x;
          const ry = targetPinch.y - feet.y;
          const cA = Math.cos(preAirTilt);
          const sA = Math.sin(preAirTilt);
          currentPinchX = pet.x + (rx * cA - ry * sA) * s;
          currentPinchY = pet.y + (rx * sA + ry * cA) * s;
          pet.dangleAngle = preAirTilt;
        }
        pet.pinchOffsetX = clamp(currentPinchX - clientX, -pet.displaySize * 0.65, pet.displaySize * 0.65);
        pet.pinchOffsetY = clamp(currentPinchY - clientY, -pet.displaySize * 0.92, pet.displaySize * 0.50);
      }

      pet.pinchX = clientX + pet.pinchOffsetX;
      pet.pinchY = clientY + pet.pinchOffsetY;
      pet.lastDragX = clientX;
      pet.lastDragY = clientY;
      pet.lastDragTime = nowMs;
      pet.dragVxSmooth = 0;
      pet.dragVySmooth = 0;
      pet.dangleAngleVel = 0;
      pet.whipBend = 0;
      pet.whipBendVel = 0;
    }

    function updateLiftDrag(clientX, clientY, nowMs = performance.now()) {
      const vp = getViewport();
      const dtDrag = clamp((nowMs - pet.lastDragTime) / 1000, 0.004, 0.05);
      pet.lastDragTime = nowMs;

      const instVx = (clientX - pet.lastDragX) / dtDrag;
      const instVy = (clientY - pet.lastDragY) / dtDrag;
      pet.dragVxSmooth = pet.dragVxSmooth * 0.62 + instVx * 0.38;
      pet.dragVySmooth = pet.dragVySmooth * 0.62 + instVy * 0.38;

      pet.lastDragX = clientX;
      pet.lastDragY = clientY;

      const isPrecisionRig = activeChar.rigType === 1;
      const isParametricRig = activeChar.rigType === 3;
      const isFullLive2D = isPrecisionRig || isParametricRig;
      const s = pet.displaySize / SPRITE_SIZE;
      const { minX, maxX } = getHorizontalBounds();

      const feet = getFeetAnchor();
      const pa = getPinchAnchor();
      const basePinchY = getGroundY() - Math.max(24, feet.y - pa.y) * s;
      const liftHeight = basePinchY - (clientY + pet.pinchOffsetY);
      const enterHigh = vp.taskbarTopY * 0.13;
      const exitHigh = vp.taskbarTopY * 0.09;

      if (activeChar.capabilities.danglingHigh) {
        if (!pet.targetHighLift && liftHeight > enterHigh) {
          pet.targetHighLift = true;
        } else if (pet.targetHighLift && liftHeight < exitHigh) {
          pet.targetHighLift = false;
        }
      } else {
        pet.targetHighLift = false;
        pet.isHighLift = false;
      }

      const highFactor = pet.isHighLift ? 1 : 0;
      const hp = getHighPinchAnchor();
      const hf = getHighFeetAnchor();
      const activePinch = highFactor ? hp : pa;
      const activeFeet = highFactor ? hf : feet;
      const minPinchX = isPrecisionRig && highFactor
        ? Math.max(minX, 316 * s)
        : isParametricRig && highFactor
          ? Math.max(minX, Math.min(hp.x, SPRITE_SIZE - 96) * s)
          : minX;
      const maxPinchX = isPrecisionRig && highFactor
        ? Math.min(vp.viewW - 112 * s, maxX)
        : isParametricRig && highFactor
          ? Math.min(vp.viewW - Math.max(88, SPRITE_SIZE - hp.x) * s, maxX)
          : maxX;
      const minPinchY = isPrecisionRig
        ? Math.max(24, (highFactor ? Math.max(100, hp.y - 38) : 54) * s)
        : isParametricRig && highFactor
          ? Math.max(24, Math.max(54, hp.y - 24) * s)
          : Math.max(24, Math.max(24, activePinch.y - activeChar.autoTopY + 12) * s);
      const maxPinchY = getGroundY() - Math.max(24, activeFeet.y - activePinch.y) * s;

      const offsetDecay = Math.pow(0.0018, dtDrag);
      pet.pinchOffsetX *= offsetDecay;
      const targetOffsetY = isFullLive2D ? (highFactor ? 0 : -10) : 0;
      pet.pinchOffsetY = lerp(targetOffsetY, pet.pinchOffsetY, offsetDecay);
      pet.pinchX = clamp(clientX + pet.pinchOffsetX, minPinchX, maxPinchX);
      pet.pinchY = clamp(clientY + pet.pinchOffsetY, minPinchY, maxPinchY);
    }

    function releaseLiftDrag() {
      const vp = getViewport();
      const isPrecisionRig = activeChar.rigType === 1;
      const isParametricRig = activeChar.rigType === 3;
      const pRig = isParametricRig ? activeChar.parametricRig : null;
      const isFullLive2D = isPrecisionRig || isParametricRig;
      const groundY = getGroundY();
      const s = pet.displaySize / SPRITE_SIZE;
      const { minX, maxX } = getHorizontalBounds();

      const effPinchX = pet.pinchX + pet.poseSlideX;
      const effPinchY = pet.pinchY + pet.poseSlideY;
      const cA = Math.cos(pet.dangleAngle);
      const sA = Math.sin(pet.dangleAngle);
      let nextFallX;
      let nextFallY;
      let nextFallModeX;
      let nextFallModeY;
      let nextFallTilt;

      if (!isFullLive2D || (isParametricRig && !pRig)) {
        const activePinch = pet.isHighLift ? getHighPinchAnchor() : getPinchAnchor();
        const activeFeet = pet.isHighLift ? getHighFeetAnchor() : getFeetAnchor();
        const qx = (activeFeet.x - activePinch.x) * s;
        const qy = (activeFeet.y - activePinch.y) * s;
        const feetWorldX = effPinchX + (qx * cA - qy * sA);
        const feetWorldY = effPinchY + (qx * sA + qy * cA);
        nextFallX = clamp(feetWorldX, minX, maxX);
        nextFallY = feetWorldY;

        // Compensate u_mode == 5 rotation around pivot=(fallAnchor.x, 256) so feet & every pixel match at 0.0px error!
        nextFallTilt = clamp(pet.dangleAngle, -0.52, 0.52);
        const fallAnchor = getFeetAnchor();
        const dyP = (fallAnchor.y - 256) * s;
        const cF = Math.cos(nextFallTilt);
        const sF = Math.sin(nextFallTilt);
        nextFallModeX = clamp(feetWorldX + dyP * sF, minX, maxX);
        nextFallModeY = feetWorldY + dyP * (1 - cF);
      } else if (isParametricRig) {
        const a = activeChar.anchors || {};
        const pullOn = pRig.features.highClothPull;
        let curHeadX;
        let curHeadY;
        if (pet.isHighLift) {
          const hp = getHighPinchAnchor();
          const qx = (pRig.danglingHigh.headCenterX - hp.x - (pullOn ? pet.clothPullX : 0)) * s;
          const qy = (pRig.danglingHigh.headCenterY - hp.y + (pullOn ? pet.clothPullY : 0)) * s;
          curHeadX = effPinchX + (qx * cA - qy * sA);
          curHeadY = effPinchY + (qx * sA + qy * cA);
        } else {
          const pa = getPinchAnchor();
          const qx = (pRig.dangling.headCenterX - pa.x) * s;
          const qy = (pRig.dangling.headCenterY - pa.y) * s;
          curHeadX = effPinchX + (qx * cA - qy * sA);
          curHeadY = effPinchY + (qx * sA + qy * cA);
        }
        const fa = getFallAnchor();
        const fallHeadX = typeof a.fallHeadX === 'number' ? a.fallHeadX : pRig.face.centerX;
        const fallHeadY = typeof a.fallHeadY === 'number' ? a.fallHeadY : pRig.face.centerY;
        nextFallX = clamp(curHeadX + (fa.x - fallHeadX) * s, minX, maxX);
        nextFallY = curHeadY + (fa.y - fallHeadY) * s;
        nextFallModeX = nextFallX;
        nextFallModeY = nextFallY;
        nextFallTilt = clamp(pet.dangleAngle * 0.72 + (pet.isHighLift ? -0.14 : 0), -0.42, 0.42);
      } else {
        let curHeadX;
        let curHeadY;
        if (pet.isHighLift) {
          const hp = getHighPinchAnchor();
          const qx = (216 - hp.x - pet.clothPullX) * s;
          const qy = (204 - hp.y + pet.clothPullY) * s;
          curHeadX = effPinchX + (qx * cA - qy * sA);
          curHeadY = effPinchY + (qx * sA + qy * cA);
        } else {
          const pa = getPinchAnchor();
          const qx = (256 - pa.x) * s;
          const qy = (176 - pa.y) * s;
          curHeadX = effPinchX + (qx * cA - qy * sA);
          curHeadY = effPinchY + (qx * sA + qy * cA);
        }
        nextFallX = clamp(curHeadX + (FALL_ANCHOR_X - FALL_HEAD_X) * s, minX, maxX);
        nextFallY = curHeadY + (FALL_ANCHOR_Y - FALL_HEAD_Y) * s;
        nextFallModeX = nextFallX;
        nextFallModeY = nextFallY;
        nextFallTilt = clamp(pet.dangleAngle * 0.72 + (pet.isHighLift ? -0.14 : 0), -0.42, 0.42);
      }

      const dropHeight = groundY - nextFallY;
      const minDramaticDrop = Math.max(42, pet.displaySize * 0.20);

      if (activeChar.capabilities.falling && (pet.isHighLift || dropHeight > minDramaticDrop)) {
        pet.x = nextFallModeX;
        pet.y = Math.min(nextFallModeY, groundY - 14);
        pet.isAirborne = true;
        pet.isFallingFromDrag = true;
        pet.vx = clamp(pet.dragVxSmooth * 0.24, -260, 260);
        pet.vy = clamp(pet.dragVySmooth * 0.18, -190, 120);
        pet.fallTilt = nextFallTilt;
        pet.fallTiltVel = isFullLive2D && pet.isHighLift ? 1.6 : 0;
        pet.fallWind = 0.42;
        pet.dangleSquash = isFullLive2D ? -0.11 : -0.06;
        pet.dangleSquashVel = isFullLive2D ? 3.2 : 2.0;
      } else if (dropHeight > 6) {
        pet.x = nextFallX;
        pet.y = nextFallY;
        pet.isAirborne = true;
        pet.isFallingFromDrag = false;
        pet.isHighLift = false;
        pet.targetHighLift = false;
        pet.vx = clamp(pet.dragVxSmooth * 0.16, -140, 140);
        pet.vy = clamp(pet.dragVySmooth * 0.12, -80, 90);
        setPosture('standing', false);
      } else {
        pet.x = nextFallX;
        pet.isAirborne = false;
        pet.isFallingFromDrag = false;
        pet.isHighLift = false;
        pet.targetHighLift = false;
        if (pet.dragStartPosture === 'sitting') {
          pet.y = getSittingY();
          setPosture('sitting', false);
        } else {
          pet.y = groundY;
          setPosture('standing', false);
        }
        pet.bodySquash = -0.12;
        pet.bodySquashVel = -1.3;
        pet.headBounceVel = 80;
        pet.dizzyEnergy = 0;
        const sd = Math.random() < 0.5 ? -1 : 1;
        pet.hairSwayVel += sd * 28;
        pet.coatSwayVel += sd * 36;
        pet.hairFloatVel -= 140;
        pet.coatFloatVel -= 175;
        if (typeof callbacks.onNotifyPosition === 'function') {
          callbacks.onNotifyPosition(pet.x / Math.max(1, vp.viewW));
        }
      }
    }

    function resetTransientsForHotSwap() {
      pet.isHighLift = false;
      pet.targetHighLift = false;
      pet.isFallingFromDrag = false;
      pet.isAirborne = false;
      pet.vx = 0;
      pet.vy = 0;
      pet.fallTilt = 0;
      pet.fallTiltVel = 0;
      pet.pendingPosture = null;
      pet.pendingPostureFromRemote = false;
      pet.postureSwapTimer = 0;
      pet.autoSitTimer = 18.0;

      pet.isPinchingCheek = false;
      pet.cheekDownOnCheek = false;
      pet.cheekPullX = 0;
      pet.cheekPullY = 0;
      pet.cheekPullVx = 0;
      pet.cheekPullVy = 0;
      pet.cheekBlush = 0;
      pet.cheekHoldTime = 0;
      pet.cheekSparkleCooldown = 0;
      pet.recentPinches.length = 0;
      const nextCheekDef = activeChar.cheeks && (activeChar.cheeks.standing || activeChar.cheeks.sitting);
      pet.cheekOriginX = nextCheekDef ? nextCheekDef.leftX : 193;
      pet.cheekOriginY = nextCheekDef ? nextCheekDef.y : 206;

      pet.patEnergy = 0;
      pet.patTimer = 0;
      pet.patBlush = 0;
      pet.patHeartCooldown = 0;
      pet.lastPatX = null;
      pet.poutTimer = 0;
      pet.dizzyEnergy = 0;
      pet.dizzySpin = 0;
      pet.dizzyRecoverTimer = 0;
      pet.happyTimer = 0;
      pet.happyBlend = 0;
      pet.reliefBlinkTimer = 0;
      pet.blinkPhase = 'open';
      pet.blinkPhaseTime = 0;
      pet.blinkAmount = 0;
      pet.doubleBlinkPending = false;
      pet.doubleBlinkGap = 0;

      pet.headTilt = 0;
      pet.headTiltVel = 0;
      pet.idleTargetTilt = 0;
      pet.headBounceY = 0;
      pet.lookX = 0;
      pet.lookY = 0;
      pet.lookVx = 0;
      pet.lookVy = 0;
      pet.idleTargetLookX = 0;
      pet.idleTargetLookY = 0;
      pet.bodyLean = 0;
      pet.hairSway = 0;
      pet.hairSwayVel = 0;
      pet.hairFloat = 0;
      pet.hairFloatVel = 0;
      pet.coatSway = 0;
      pet.coatSwayVel = 0;
      pet.coatFloat = 0;
      pet.coatFloatVel = 0;
      pet.sitKickBurstTimer = 0;
      pet.busyUiCooldown = 0;

      pet.y = getRestY();
      pet.bodySquash = -0.11;
      pet.bodySquashVel = 2.0;
      pet.headBounceVel = -65;
    }

    function updateSmoothBlink(dt) {
      const elapsed = getElapsed();
      if (pet.isDragging || pet.happyTimer > 0) {
        pet.blinkPhase = 'open';
        pet.blinkAmount = 0;
        pet.doubleBlinkPending = false;
        pet.doubleBlinkGap = 0;
        return;
      }

      if (pet.isPinchingCheek) {
        const pullMag = Math.hypot(pet.cheekPullX, pet.cheekPullY);
        const targetSquint = pullMag > 12.5 ? 1.0 : 0.0;
        pet.blinkAmount = lerp(pet.blinkAmount, targetSquint, clamp(dt * 26, 0, 1));
        return;
      }

      if (pet.patTimer > 0 || pet.reliefBlinkTimer > 0 || pet.poutTimer > 0.45) {
        pet.blinkAmount = lerp(pet.blinkAmount, 1, clamp(dt * 18, 0, 1));
        return;
      }

      if (pet.dizzyRecoverTimer > 0) {
        const wave = Math.sin(elapsed * 11.0);
        const targetWoozyBlink = wave > 0.72 ? 1.0 : 0.0;
        pet.blinkAmount = lerp(pet.blinkAmount, targetWoozyBlink, clamp(dt * 28, 0, 1));
        return;
      }

      if (pet.blinkPhase === 'closing') {
        pet.blinkPhaseTime += dt;
        const bt = clamp(pet.blinkPhaseTime / 0.036, 0, 1);
        pet.blinkAmount = bt * bt;
        if (bt >= 1) {
          pet.blinkPhase = 'closed';
          pet.blinkPhaseTime = 0;
        }
      } else if (pet.blinkPhase === 'closed') {
        pet.blinkPhaseTime += dt;
        pet.blinkAmount = 1;
        if (pet.blinkPhaseTime >= 0.105) {
          pet.blinkPhase = 'opening';
          pet.blinkPhaseTime = 0;
        }
      } else if (pet.blinkPhase === 'opening') {
        pet.blinkPhaseTime += dt;
        const bt = clamp(pet.blinkPhaseTime / 0.046, 0, 1);
        pet.blinkAmount = 1 - bt * (2 - bt);
        if (bt >= 1) {
          pet.blinkPhase = 'open';
          pet.blinkAmount = 0;
          if (pet.doubleBlinkPending) {
            pet.doubleBlinkPending = false;
            pet.doubleBlinkGap = 0.095;
          }
        }
      } else {
        pet.blinkAmount = lerp(pet.blinkAmount, 0, clamp(dt * 20, 0, 1));
        if (pet.doubleBlinkGap > 0) {
          pet.doubleBlinkGap -= dt;
          if (pet.doubleBlinkGap <= 0) {
            pet.blinkPhase = 'closing';
            pet.blinkPhaseTime = 0;
          }
          return;
        }
        pet.blinkWait -= dt;
        if (pet.blinkWait <= 0) {
          pet.blinkPhase = 'closing';
          pet.blinkPhaseTime = 0;
          pet.doubleBlinkPending = Math.random() < 0.26;
          pet.blinkWait = randRange(2.5, 5.0);
        }
      }
    }

    function updatePhysics(dt) {
      const vp = getViewport();
      const elapsed = getElapsed();
      const groundY = getGroundY();
      const { minX, maxX } = getHorizontalBounds();

      if (pet.happyTimer > 0) pet.happyTimer = Math.max(0, pet.happyTimer - dt);
      if (pet.reliefBlinkTimer > 0) pet.reliefBlinkTimer = Math.max(0, pet.reliefBlinkTimer - dt);
      if (pet.patTimer > 0) pet.patTimer = Math.max(0, pet.patTimer - dt);
      if (pet.poutTimer > 0) pet.poutTimer = Math.max(0, pet.poutTimer - dt);
      if (pet.dizzyRecoverTimer > 0) pet.dizzyRecoverTimer = Math.max(0, pet.dizzyRecoverTimer - dt);
      if (pet.isDragging || pet.isPinchingCheek || pet.isAirborne || pet.isFallingFromDrag) {
        pet.busyUiCooldown = 1.15;
      } else if (pet.busyUiCooldown > 0) {
        pet.busyUiCooldown = Math.max(0, pet.busyUiCooldown - dt);
      }
      if (pet.toastTimer > 0 && typeof callbacks.onSyncToastWallClock === 'function') {
        callbacks.onSyncToastWallClock(dt);
      }
      if (pet.patHeartCooldown > 0) pet.patHeartCooldown = Math.max(0, pet.patHeartCooldown - dt);
      if (pet.cheekSparkleCooldown > 0) pet.cheekSparkleCooldown = Math.max(0, pet.cheekSparkleCooldown - dt);
      pet.patEnergy *= Math.pow(0.12, dt);

      const targetPatBlush = pet.patTimer > 0
        ? 1.0
        : pet.poutTimer > 0
          ? 0.82 * clamp(pet.poutTimer / 0.8, 0, 1)
          : pet.dizzyRecoverTimer > 0
            ? 0.55 * clamp(pet.dizzyRecoverTimer, 0, 1)
            : 0;
      pet.patBlush = lerp(pet.patBlush, targetPatBlush, clamp(dt * 11, 0, 1));
      pet.happyBlend = lerp(pet.happyBlend, pet.happyTimer > 0 ? 1 : 0, clamp(dt * 22, 0, 1));
      updateSmoothBlink(dt);

      if (pet.isPinchingCheek) {
        pet.cheekHoldTime += dt;
        const pullMag = Math.hypot(pet.cheekPullX, pet.cheekPullY);
        const targetBlush = clamp(pullMag / 16, 0.25, 1.0);
        pet.cheekBlush = lerp(pet.cheekBlush, targetBlush, clamp(dt * 12, 0, 1));

        if (pullMag > 16 && pet.cheekSparkleCooldown <= 0) {
          if (typeof callbacks.onSpawnParticles === 'function') {
            callbacks.onSpawnParticles(pet.x + pet.cheekSide * pet.displaySize * 0.16, pet.y - pet.displaySize * 0.58, 1, 'hearts');
          }
          pet.cheekSparkleCooldown = 0.45;
        }

        if (pet.cheekHoldTime > 2.5 && pullMag > 14) {
          if (typeof callbacks.onTriggerCheekPopProtest === 'function') {
            callbacks.onTriggerCheekPopProtest(true);
          }
        }
      } else {
        pet.cheekHoldTime = 0;
        const cheekK = 310;
        const cheekDamp = 7.4;
        pet.cheekPullVx += (-cheekK * pet.cheekPullX - cheekDamp * pet.cheekPullVx) * dt;
        pet.cheekPullVy += (-cheekK * pet.cheekPullY - cheekDamp * pet.cheekPullVy) * dt;
        pet.cheekPullX += pet.cheekPullVx * dt;
        pet.cheekPullY += pet.cheekPullVy * dt;
        if (Math.hypot(pet.cheekPullX, pet.cheekPullY) < 0.05 && Math.hypot(pet.cheekPullVx, pet.cheekPullVy) < 0.2) {
          pet.cheekPullX = 0;
          pet.cheekPullY = 0;
          pet.cheekPullVx = 0;
          pet.cheekPullVy = 0;
        }
        const targetBlush = pet.poutTimer > 0 ? 0.75 : pet.patTimer > 0 ? 0.5 : 0;
        pet.cheekBlush = lerp(pet.cheekBlush, targetBlush, clamp(dt * 5.5, 0, 1));
      }

      if (pet.posture === 'sitting' && !pet.isDragging && !pet.isAirborne) {
        if (pet.sitKickBurstTimer > 0) {
          pet.sitKickBurstTimer = Math.max(0, pet.sitKickBurstTimer - dt);
        } else if (pet.happyTimer <= 0 && pet.patTimer <= 0 && !pet.isPinchingCheek) {
          pet.sitKickCooldown -= dt;
          if (pet.sitKickCooldown <= 0) {
            pet.sitKickBurstTimer = randRange(1.4, 2.2);
            pet.sitKickCooldown = randRange(10.0, 17.0);
            pet.headBounceVel = -36;
            pet.hairFloatVel += 65;
            pet.coatFloatVel += 80;
          }
        }
        const targetLegSpeed =
          pet.happyTimer > 0 ? 6.8 : pet.patTimer > 0 ? 4.8 : pet.isPinchingCheek ? 5.6 : pet.sitKickBurstTimer > 0 ? 5.2 : 2.55;
        const targetLegAmp =
          pet.happyTimer > 0 ? 0.175 : pet.patTimer > 0 ? 0.145 : pet.isPinchingCheek ? 0.15 : pet.sitKickBurstTimer > 0 ? 0.155 : 0.115;
        pet.legSpeed = lerp(pet.legSpeed, targetLegSpeed, clamp(dt * 5, 0, 1));
        pet.legAmp = lerp(pet.legAmp, targetLegAmp, clamp(dt * 5, 0, 1));
        pet.legPhase += dt * pet.legSpeed;
      }

      const isDangleNow = pet.isDragging;
      const isPrecisionRig = activeChar.rigType === 1;
      const isParametricRig = activeChar.rigType === 3;
      const pRig = isParametricRig ? activeChar.parametricRig : null;
      const isFullLive2D = isPrecisionRig || isParametricRig;
      if (isDangleNow) {
        if (pet.targetHighLift !== pet.isHighLift) {
          if (pet.swapPreTimer <= 0) {
            pet.swapPreTimer = isFullLive2D ? 0.065 : 0.055;
            pet.dangleSquashVel = isFullLive2D ? -3.0 : -2.2;
            if (isFullLive2D) {
              pet.dangleAngleVel += pet.targetHighLift ? -1.4 : 1.4;
            }
          } else {
            pet.swapPreTimer -= dt;
            if (pet.swapPreTimer <= 0) {
              pet.swapPreTimer = 0;
              const s = pet.displaySize / SPRITE_SIZE;
              const pa = getPinchAnchor();
              const hp = getHighPinchAnchor();
              if (isPrecisionRig || (isParametricRig && pRig)) {
                const highHeadX = isParametricRig ? pRig.danglingHigh.headCenterX : 216;
                const highHeadY = isParametricRig ? pRig.danglingHigh.headCenterY : 204;
                const lowHeadX = isParametricRig ? pRig.dangling.headCenterX : 256;
                const lowHeadY = isParametricRig ? pRig.dangling.headCenterY : 176;
                const slideDx = hp.x - highHeadX - (pa.x - lowHeadX);
                const slideDy = hp.y - highHeadY - (pa.y - lowHeadY);
                if (pet.targetHighLift) {
                  pet.isHighLift = true;
                  pet.poseSlideX += (slideDx + pet.clothPullX) * s;
                  pet.poseSlideY += (slideDy - pet.clothPullY) * s;
                  pet.dangleAngle = clamp(pet.dangleAngle + 0.16, -0.5, 0.5);
                } else {
                  pet.isHighLift = false;
                  pet.poseSlideX -= (slideDx + pet.clothPullX) * s;
                  pet.poseSlideY -= (slideDy - pet.clothPullY) * s;
                  pet.dangleAngle = clamp(pet.dangleAngle - 0.16, -0.5, 0.5);
                }
                pet.dangleSquash = -0.10;
                pet.dangleSquashVel = 2.6;
                pet.clothPullVy += 155;
              } else {
                const oldPinch = pet.isHighLift ? hp : pa;
                const newPinch = pet.targetHighLift ? hp : pa;
                const dxP = (newPinch.x - oldPinch.x) * s;
                const dyP = (newPinch.y - oldPinch.y) * s;
                const cA = Math.cos(pet.dangleAngle);
                const sA = Math.sin(pet.dangleAngle);
                pet.isHighLift = pet.targetHighLift;
                pet.poseSlideX += dxP * cA - dyP * sA;
                pet.poseSlideY += dxP * sA + dyP * cA;
                pet.dangleSquash = -0.07;
                pet.dangleSquashVel = 2.0;
              }
            }
          }
        } else {
          pet.swapPreTimer = 0;
        }

        const glideDecay = Math.pow(0.0008, dt);
        pet.poseSlideX *= glideDecay;
        pet.poseSlideY *= glideDecay;
        if (Math.abs(pet.poseSlideX) < 0.2) pet.poseSlideX = 0;
        if (Math.abs(pet.poseSlideY) < 0.2) pet.poseSlideY = 0;

        pet.dangleSquashVel += (-260 * pet.dangleSquash - 14.5 * pet.dangleSquashVel) * dt;
        pet.dangleSquash += pet.dangleSquashVel * dt;

        const enableClothPull =
          isPrecisionRig || (isParametricRig && (!pet.isHighLift || !pRig || pRig.features.highClothPull));
        if (enableClothPull) {
          const baseY = pet.isDragging ? 13.5 + Math.sin(elapsed * 2.9) * 3.8 : -3.0;
          const vertYank = pet.isDragging ? clamp(-pet.dragVySmooth * 0.042, -18, 30) : 0;
          const swingCentrifugal = pet.isDragging
            ? clamp(Math.abs(pet.dragVxSmooth) * 0.016 + Math.abs(pet.dangleAngle) * 16, 0, 15)
            : 0;
          const targetPullY = clamp(baseY + vertYank + swingCentrifugal, -10, 42);

          const dragPullX = pet.isDragging ? clamp(pet.dragVxSmooth * 0.044, -22, 28) : 0;
          const gravityPullX = pet.isDragging ? Math.sin(pet.dangleAngle) * 28 : 0;
          const ambientPullX = pet.isDragging ? Math.sin(elapsed * 2.15) * 4.5 : 0;
          const targetPullX = clamp(dragPullX + gravityPullX + ambientPullX, -22, 28);

          pet.clothPullVx += (125 * (targetPullX - pet.clothPullX) - 6.8 * pet.clothPullVx) * dt;
          pet.clothPullVy += (145 * (targetPullY - pet.clothPullY) - 7.6 * pet.clothPullVy) * dt;
          pet.clothPullX += pet.clothPullVx * dt;
          pet.clothPullY += pet.clothPullVy * dt;
        } else {
          pet.clothPullX = 0;
          pet.clothPullY = 0;
          pet.clothPullVx = 0;
          pet.clothPullVy = 0;
        }

        if (pet.isHighLift) {
          const dragSpeed = Math.hypot(pet.dragVxSmooth, pet.dragVySmooth);
          const spinSpeed = 3.8 + clamp(Math.abs(pet.dragVxSmooth) * 0.0085 + Math.abs(pet.dragVySmooth) * 0.005, 0, 8.0);
          pet.dizzySpin += spinSpeed * dt;
          if (dragSpeed > 200) {
            pet.dizzyEnergy = clamp(pet.dizzyEnergy + (dragSpeed / 920) * dt, 0, 1.5);
          } else {
            pet.dizzyEnergy = Math.max(0, pet.dizzyEnergy - dt * 0.28);
          }
        } else {
          pet.dizzyEnergy = Math.max(0, pet.dizzyEnergy - dt * 0.5);
        }
      } else {
        pet.swapPreTimer = 0;
        pet.poseSlideX = 0;
        pet.poseSlideY = 0;
        pet.clothPullX = 0;
        pet.clothPullY = 0;
        pet.clothPullVx = 0;
        pet.clothPullVy = 0;
        if (pet.isFallingFromDrag) {
          pet.dangleSquashVel += (-210 * pet.dangleSquash - 12.5 * pet.dangleSquashVel) * dt;
          pet.dangleSquash += pet.dangleSquashVel * dt;
        } else {
          pet.dangleSquash = 0;
          pet.dangleSquashVel = 0;
        }
      }

      let targetLookX = 0;
      let targetLookY = 0;
      let targetHeadTilt = 0;

      if (pet.isDragging) {
        pet.dragVxSmooth *= Math.pow(0.012, dt);
        pet.dragVySmooth *= Math.pow(0.012, dt);

        const targetSwing = clamp(pet.dragVxSmooth * 0.00072, -0.52, 0.52);
        const swingAcc = 155 * (targetSwing - pet.dangleAngle) - 10.5 * pet.dangleAngleVel;
        pet.dangleAngleVel += swingAcc * dt;
        pet.dangleAngle += pet.dangleAngleVel * dt;

        const whipTarget = clamp(pet.dragVxSmooth * 0.022 - pet.dangleAngleVel * 12, -32, 32);
        const whipAcc = 115 * (whipTarget - pet.whipBend) - 8.5 * pet.whipBendVel;
        pet.whipBendVel += whipAcc * dt;
        pet.whipBend += pet.whipBendVel * dt;

        const s = pet.displaySize / SPRITE_SIZE;
        const effPinchX = pet.pinchX + pet.poseSlideX;
        const effPinchY = pet.pinchY + pet.poseSlideY;
        const cA = Math.cos(pet.dangleAngle);
        const sA = Math.sin(pet.dangleAngle);
        if (pet.isHighLift) {
          const hp = getHighPinchAnchor();
          const hf = getHighFeetAnchor();
          const dxF = (hf.x - hp.x) * s;
          const dyF = Math.max(24, hf.y - hp.y) * s;
          pet.x = clamp(effPinchX + (dxF * cA - dyF * sA), minX, maxX);
          pet.y = clamp(effPinchY + (dxF * sA + dyF * cA), 100, groundY);
        } else {
          const pa = getPinchAnchor();
          const feet = getFeetAnchor();
          const dxF = (feet.x - pa.x) * s;
          const dyF = Math.max(24, feet.y - pa.y) * s;
          pet.x = clamp(effPinchX + (dxF * cA - dyF * sA), minX, maxX);
          pet.y = clamp(effPinchY + (dxF * sA + dyF * cA), 100, groundY);
        }
      } else if (pet.isAirborne) {
        const GRAVITY = pet.isFallingFromDrag ? 1320 : 1950;
        pet.vy += GRAVITY * dt;
        if (pet.isFallingFromDrag && pet.vy > 760) {
          pet.vy = lerp(pet.vy, 760, clamp(dt * 4.5, 0, 1));
        }
        pet.x += pet.vx * dt;
        pet.y += pet.vy * dt;
        pet.vx *= Math.pow(0.45, dt);

        if (pet.x < minX) {
          const hitSpeed = Math.abs(pet.vx);
          pet.x = minX;
          pet.vx = hitSpeed * 0.55;
          if (hitSpeed > 45) {
            pet.fallTiltVel += 3.8;
            pet.dangleSquash = -0.09;
            pet.dangleSquashVel = 2.2;
            if (typeof callbacks.onSpawnParticles === 'function') {
              callbacks.onSpawnParticles(minX - 6, pet.y - pet.displaySize * 0.45, 4, 'mixed');
            }
          }
        } else if (pet.x > maxX) {
          const hitSpeed = Math.abs(pet.vx);
          pet.x = maxX;
          pet.vx = -hitSpeed * 0.55;
          if (hitSpeed > 45) {
            pet.fallTiltVel -= 3.8;
            pet.dangleSquash = -0.09;
            pet.dangleSquashVel = 2.2;
            if (typeof callbacks.onSpawnParticles === 'function') {
              callbacks.onSpawnParticles(maxX + 6, pet.y - pet.displaySize * 0.45, 4, 'mixed');
            }
          }
        }

        pet.dangleAngle *= Math.pow(0.06, dt);
        pet.whipBend *= Math.pow(0.06, dt);
        if (pet.isFallingFromDrag) {
          const targetFallTilt = clamp(pet.vx * 0.00055, -0.18, 0.18) + Math.sin(elapsed * 5.2) * 0.04;
          pet.fallTiltVel += (78 * (targetFallTilt - pet.fallTilt) - 9.2 * pet.fallTiltVel) * dt;
          pet.fallTilt += pet.fallTiltVel * dt;
          const targetWind = clamp(0.32 + Math.max(0, pet.vy) / 620, 0.30, 1.38);
          pet.fallWind = lerp(pet.fallWind, targetWind, clamp(dt * 8, 0, 1));
        }
        targetHeadTilt = clamp(pet.vx * 0.00035, -0.12, 0.12);

        if (pet.y >= groundY) {
          const impactSpeed = Math.max(0, pet.vy);
          const wasDragDrop = pet.isFallingFromDrag;
          pet.y = groundY;
          pet.vy = 0;
          pet.vx = 0;
          pet.isAirborne = false;
          pet.isFallingFromDrag = false;
          pet.isHighLift = false;
          pet.targetHighLift = false;
          pet.swapPreTimer = 0;
          pet.poseSlideX = 0;
          pet.poseSlideY = 0;
          pet.fallTilt = 0;
          pet.fallTiltVel = 0;

          if (wasDragDrop) {
            setPosture('standing', false);
          }
          if (typeof callbacks.onNotifyPosition === 'function') {
            callbacks.onNotifyPosition(pet.x / Math.max(1, vp.viewW));
          }

          const impact = clamp(impactSpeed / 780, 0.28, 1.0);
          pet.bodySquash = -0.16 * impact;
          pet.bodySquashVel = -1.9 * impact;
          pet.headBounceVel = 165 * impact;
          const swayDir = Math.random() < 0.5 ? -1 : 1;
          pet.hairSwayVel += swayDir * 44 * impact;
          pet.coatSwayVel += swayDir * 56 * impact;
          pet.hairFloatVel -= 265 * impact;
          pet.coatFloatVel -= 325 * impact;

          if (wasDragDrop && pet.dizzyEnergy > 0.32 && pet.happyTimer <= 0) {
            pet.dizzyRecoverTimer = clamp(0.68 + pet.dizzyEnergy * 0.55, 0.78, 1.45);
            pet.dizzyEnergy = 0;
            if (typeof callbacks.onSpawnParticles === 'function') {
              callbacks.onSpawnParticles(pet.x, pet.y - pet.displaySize * 0.80, 3, 'stars');
            }
          } else {
            pet.dizzyEnergy = 0;
            if (wasDragDrop && impact > 0.30 && pet.happyTimer <= 0) {
              pet.reliefBlinkTimer = 0.26;
            }
          }
          if (impact > 0.30 && typeof callbacks.onSpawnLandingDust === 'function') {
            callbacks.onSpawnLandingDust(pet.x, groundY, impact);
          }
        }
      } else {
        if (pet.pendingPosture) {
          pet.postureSwapTimer -= dt;
          if (pet.postureSwapTimer <= 0) {
            const nextP = pet.pendingPosture;
            pet.pendingPosture = null;
            pet.pendingPostureFromRemote = false;
            pet.postureSwapTimer = 0;
            if (pet.posture !== nextP) {
              pet.posture = nextP;
              const sDir = Math.random() < 0.5 ? -1 : 1;
              if (nextP === 'sitting') {
                pet.y = lerp(pet.y, getSittingY(), 0.72);
                pet.bodySquash = -0.11;
                pet.bodySquashVel = -0.9;
                pet.headBounceVel = 95;
                pet.hairSwayVel += sDir * 30;
                pet.coatSwayVel += sDir * 40;
                pet.hairFloatVel -= 175;
                pet.coatFloatVel -= 215;
              } else {
                pet.y = lerp(pet.y, getGroundY(), 0.72);
                pet.bodySquash = 0.11;
                pet.bodySquashVel = 2.1;
                pet.headBounceVel = -82;
                pet.hairSwayVel += sDir * 26;
                pet.coatSwayVel += sDir * 34;
                pet.hairFloatVel += 120;
                pet.coatFloatVel += 155;
              }
              notifyPosture(nextP);
            }
          }
        }

        const targetRestY = getRestY();
        pet.y = Math.abs(targetRestY - pet.y) < 0.4 ? targetRestY : lerp(pet.y, targetRestY, clamp(dt * 14, 0, 1));

        if (activeChar.capabilities.sitting && pet.posture === 'standing' && !pet.pendingPosture && !pet.isPinchingCheek && pet.happyTimer <= 0 && pet.poutTimer <= 0) {
          pet.autoSitTimer -= dt;
          if (pet.autoSitTimer <= 0) {
            setPosture('sitting', true);
          }
        }

        pet.idleActionTimer -= dt;
        if (pet.idleActionTimer <= 0) {
          pet.idleActionTimer = randRange(3.2, 6.2);
          const roll = Math.random();
          if (roll < 0.35) {
            const dir = Math.random() < 0.5 ? -1 : 1;
            pet.idleTargetTilt = dir * randRange(0.04, 0.075);
            pet.idleTargetLookX = dir * randRange(0.25, 0.55);
            pet.idleTargetLookY = randRange(-0.22, 0.15);
          } else if (roll < 0.65) {
            pet.idleTargetTilt = 0;
            pet.idleTargetLookX = 0;
            pet.idleTargetLookY = 0;
          } else {
            pet.idleTargetTilt = randRange(-0.035, 0.035);
            pet.idleTargetLookX = randRange(-0.45, 0.45);
            pet.idleTargetLookY = randRange(-0.32, 0.18);
          }
        }

        if (pet.isPinchingCheek) {
          const pullMag = Math.hypot(pet.cheekPullX, pet.cheekPullY);
          const shiver = pullMag > 14 ? Math.sin(elapsed * 30) * 0.018 : 0;
          targetHeadTilt = clamp(pet.cheekPullX * 0.0042, -0.14, 0.14) + shiver;
          targetLookX = clamp(pet.cheekPullX / 24, -0.9, 0.9);
          targetLookY = clamp(pet.cheekPullY / 28, -0.6, 0.6);
        } else if (pet.poutTimer > 0) {
          targetHeadTilt = Math.sin(elapsed * 16.5) * 0.085 * clamp(pet.poutTimer, 0, 1);
          targetLookX = Math.sin(elapsed * 16.5) * 0.4;
          targetLookY = 0.15;
        } else if (pet.dizzyRecoverTimer > 0) {
          const fade = clamp(pet.dizzyRecoverTimer / 0.85, 0, 1);
          targetHeadTilt = Math.sin(elapsed * 9.2) * 0.135 * fade;
          targetLookX = Math.cos(elapsed * 8.5) * 0.72 * fade;
          targetLookY = Math.sin(elapsed * 8.5) * 0.52 * fade;
        } else if (pet.happyTimer > 0) {
          targetHeadTilt = Math.sin(elapsed * 10.2) * 0.085;
          targetLookX = Math.sin(elapsed * 5.0) * 0.35;
          targetLookY = -0.35;
        } else if (pet.patTimer > 0) {
          const dxPat = clamp((pet.localMouseX - pet.x) / (pet.displaySize * 0.28), -1, 1);
          targetHeadTilt = dxPat * 0.145 + Math.sin(elapsed * 5.2) * 0.032;
          targetLookX = dxPat * 0.50;
          targetLookY = -0.32;
        } else if (pet.mode === 'live2d' && elapsed - pet.lastCursorMoveTime < 4.0) {
          const s = pet.displaySize / SPRITE_SIZE;
          let headWorldX;
          let headWorldY;
          if (activeChar.rigType === 1) {
            headWorldX = pet.x - 12 * s;
            headWorldY = pet.y - pet.displaySize * 0.60;
          } else if (isParametricRig && pRig) {
            const isSit = pet.posture === 'sitting';
            const anchor = isSit ? getSitAnchor() : getFeetAnchor();
            const faceSpriteX = isSit ? pRig.face.sitCenterX : pRig.face.centerX;
            const faceSpriteY = isSit ? pRig.face.sitCenterY : pRig.face.centerY;
            headWorldX = pet.x + (faceSpriteX - anchor.x) * s;
            headWorldY = pet.y + (faceSpriteY - anchor.y) * s;
          } else {
            const isSit = pet.posture === 'sitting';
            const anchor = isSit ? getSitAnchor() : getFeetAnchor();
            const b = isSit && activeChar.sitAutoBounds ? activeChar.sitAutoBounds : activeChar.autoBounds;
            const faceSpriteX = activeChar.eyes
              ? (activeChar.eyes.leftX + activeChar.eyes.rightX) * 0.5
              : b
                ? (b.minX + b.maxX) * 0.5
                : anchor.x;
            const faceSpriteY = activeChar.eyes
              ? (activeChar.eyes.leftY + activeChar.eyes.rightY) * 0.5
              : b
                ? b.minY + (b.maxY - b.minY) * 0.34
                : 196;
            headWorldX = pet.x + (faceSpriteX - anchor.x) * s;
            headWorldY = pet.y + (faceSpriteY - anchor.y) * s;
          }
          const dx = pet.globalCursorX - headWorldX;
          const dy = pet.globalCursorY - headWorldY;
          const dist = Math.hypot(dx, dy);

          const baseRangeX = Math.max(150, pet.displaySize * 0.78);
          const availSide =
            dx >= 0 ? Math.max(75, vp.viewW - headWorldX - 14) : Math.max(75, headWorldX - 14);
          const rangeX = Math.min(baseRangeX, availSide * 0.80);
          const rangeY = Math.max(170, pet.displaySize * 0.95);

          const strength = clamp(1 - Math.max(0, dist - baseRangeX * 4.5) / 1400, 0.45, 1.0);
          targetLookX = Math.tanh((dx / rangeX) * 1.45) * strength;
          targetLookY = Math.tanh((dy / rangeY) * 1.25) * strength;
          const allowHeadTilt = isPrecisionRig || (isParametricRig && (!pRig || pRig.features.headTilt));
          targetHeadTilt =
            allowHeadTilt ? (targetLookX > 0.0 ? targetLookX * 0.145 : targetLookX * 0.112) : 0;
        } else {
          targetLookX = pet.idleTargetLookX;
          targetLookY = pet.idleTargetLookY;
          const allowHeadTilt = isPrecisionRig || (isParametricRig && (!pRig || pRig.features.headTilt));
          targetHeadTilt = allowHeadTilt ? pet.idleTargetTilt : 0;
        }
      }

      pet.lookVx += (48 * (targetLookX - pet.lookX) - 11.5 * pet.lookVx) * dt;
      pet.lookVy += (48 * (targetLookY - pet.lookY) - 11.5 * pet.lookVy) * dt;
      pet.lookX += pet.lookVx * dt;
      pet.lookY += pet.lookVy * dt;

      const breathTilt = Math.sin(elapsed * 1.55) * 0.011;
      const isMusicBeatActive =
        smartUI.music.beatEnabled &&
        smartUI.music.visible &&
        smartUI.music.status === 'Playing' &&
        !pet.isDragging &&
        !pet.isPinchingCheek &&
        !pet.isAirborne &&
        pet.dizzyRecoverTimer <= 0;
      let beatTilt = 0;
      let beatBounce = 0;
      if (isMusicBeatActive) {
        beatTilt = Math.sin(elapsed * 5.6) * 0.046;
        beatBounce = Math.abs(Math.sin(elapsed * 2.8)) * -2.2;
        if (pet.posture === 'sitting') {
          pet.legPhase += dt * 1.45;
        }
        beatNoteCooldown -= dt;
        if (beatNoteCooldown <= 0) {
          beatNoteCooldown = randRange(2.1, 3.3);
          if (typeof callbacks.onSpawnMusicNote === 'function') {
            callbacks.onSpawnMusicNote(pet.x, pet.y - pet.displaySize * 0.72);
          }
        }
      }
      const prevTilt = pet.headTilt;
      pet.headTiltVel += (72 * (targetHeadTilt + breathTilt + beatTilt - pet.headTilt) - 11.5 * pet.headTiltVel) * dt;
      pet.headTilt += pet.headTiltVel * dt;

      const nuzzleLiftY = (pet.patTimer > 0 ? -3.2 : 0) + beatBounce;
      pet.headBounceVel += (180 * (nuzzleLiftY - pet.headBounceY) - 14.0 * pet.headBounceVel) * dt;
      pet.headBounceY += pet.headBounceVel * dt;

      pet.bodySquashVel += (-210 * pet.bodySquash - 15.5 * pet.bodySquashVel) * dt;
      pet.bodySquash += pet.bodySquashVel * dt;

      const tiltDelta = (pet.headTilt - prevTilt) / Math.max(dt, 0.001);
      const breeze = Math.sin(elapsed * 1.8) * 3.0 + Math.sin(elapsed * 0.78) * 1.8;
      const hairTargetX = breeze - pet.headTilt * 20;
      pet.hairSwayVel += (44 * (hairTargetX - pet.hairSway) - 6.0 * pet.hairSwayVel - tiltDelta * 10) * dt;
      pet.hairSway += pet.hairSwayVel * dt;

      const airFloatTarget = pet.isAirborne && !pet.isFallingFromDrag ? clamp(-pet.vy * 0.018, -14, 10) : 0;
      const vertDrive = airFloatTarget - pet.headBounceVel * 0.032 + pet.bodySquashVel * 3.2;
      pet.hairFloatVel += (54 * (vertDrive - pet.hairFloat) - 5.6 * pet.hairFloatVel) * dt;
      pet.hairFloat = clamp(pet.hairFloat + pet.hairFloatVel * dt, -20, 12);

      const coatBreeze = Math.sin(elapsed * 2.15 - 0.65) * 2.6 + Math.sin(elapsed * 1.05) * 1.4;
      const coatTargetX = coatBreeze - pet.headTilt * 14 + pet.hairSway * 0.25;
      pet.coatSwayVel += (62 * (coatTargetX - pet.coatSway) - 6.8 * pet.coatSwayVel - tiltDelta * 7) * dt;
      pet.coatSway += pet.coatSwayVel * dt;

      const coatVertDrive = airFloatTarget * 1.15 - pet.headBounceVel * 0.042 + pet.bodySquashVel * 4.5;
      pet.coatFloatVel += (68 * (coatVertDrive - pet.coatFloat) - 6.2 * pet.coatFloatVel) * dt;
      pet.coatFloat = clamp(pet.coatFloat + pet.coatFloatVel * dt, -18, 10);

      pet.bodyLean = lerp(pet.bodyLean, pet.lookX * 0.032, clamp(dt * 6, 0, 1));

      if (typeof callbacks.onUpdateParticles === 'function') callbacks.onUpdateParticles(dt);
      if (typeof callbacks.onUpdateSmartWidgets === 'function') callbacks.onUpdateSmartWidgets(dt);

      const pointerBusy = typeof callbacks.isPointerBusy === 'function' ? callbacks.isPointerBusy() : false;
      if (!pet.isDragging && !pet.isPinchingCheek && !pet.pointerDown && !pointerBusy && pet.localMouseX > -9000) {
        if (typeof callbacks.onUpdateHover === 'function') {
          callbacks.onUpdateHover(pet.localMouseX, pet.localMouseY);
        }
      }
    }

    function isPetCalmForEco() {
      const ecoIdleFps = typeof callbacks.getEcoIdleFps === 'function' ? callbacks.getEcoIdleFps() : true;
      const onBattery = typeof callbacks.getOnBattery === 'function' ? Boolean(callbacks.getOnBattery()) : false;
      const qcFrozen = typeof callbacks.getQcFrozen === 'function' ? callbacks.getQcFrozen() : false;
      const particleCount = typeof callbacks.getParticleCount === 'function' ? callbacks.getParticleCount() : 0;
      if ((!ecoIdleFps && !onBattery) || qcFrozen) return false;
      if (
        pet.isDragging ||
        pet.isPinchingCheek ||
        pet.pointerDown ||
        pet.isAirborne ||
        pet.isHovered ||
        pet.happyTimer > 0 ||
        pet.patTimer > 0 ||
        pet.poutTimer > 0 ||
        pet.dizzyRecoverTimer > 0 ||
        pet.toastTimer > 0 ||
        particleCount > 0 ||
        smartUI.music.hovered
      ) {
        return false;
      }
      const calmHoldSec = onBattery ? 0.6 : 1.2;
      if (getElapsed() - pet.lastCursorMoveTime < calmHoldSec) return false;
      return true;
    }

    return {
      getGroundY,
      getFeetAnchor,
      getSitAnchor,
      getPinchAnchor,
      getHighPinchAnchor,
      getHighFeetAnchor,
      getFallAnchor,
      getSittingY,
      getRestY,
      getHorizontalBounds,
      setPosture,
      getLastRemotePosture: () => lastRemotePosture,
      setLastRemotePosture: (p) => {
        lastRemotePosture = p;
      },
      clientToSpriteCoordsAt,
      clientToSpriteCoords,
      sampleAlphaHalo,
      hitTest,
      isOnHeadRegion,
      detectCheekZone,
      beginLiftDrag,
      updateLiftDrag,
      releaseLiftDrag,
      resetTransientsForHotSwap,
      updateSmoothBlink,
      updatePhysics,
      isPetCalmForEco,
    };
  }

  const api = {
    SPRITE_CONSTANTS: STAGE_CONSTS,
    clamp,
    lerp,
    randRange,
    createPhysicsEngine,
  };

  root.ChibiPhysicsEngine = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
