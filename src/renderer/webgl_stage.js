// WebGL2 Continuous Live2D Warp-Mesh Stage, Character Pack Loader & Ground Shadow Renderer
// Extracted from renderer.js (P-07) — zero-bundler CSP-safe IIFE mounted on window.ChibiWebGLStage.
(function (root) {
  'use strict';

  const RigSchema =
    (root && root.ChibiRigSchema) ||
    (typeof require === 'function' ? require('../shared/rig_schema') : null);

  const SPRITE_CONSTANTS = Object.freeze({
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
    MESH_COLS: 36,
    MESH_ROWS: 48,
  });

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
    MESH_COLS,
    MESH_ROWS,
  } = SPRITE_CONSTANTS;

  const PACK_IMAGE_KEYS = Object.freeze([
    'idle',
    'blink',
    'happy',
    'dangling',
    'danglingBody',
    'danglingArmL',
    'danglingArmR',
    'danglingHigh',
    'danglingHighBody',
    'danglingHighHead',
    'danglingHighMask',
    'danglingHighArmL',
    'danglingHighArmR',
    'falling',
    'sitting',
    'sittingBlink',
    'sittingHappy',
  ]);

  const SINGLE_IMAGE_MOTION_PROFILES = Object.freeze({
    still: Object.freeze({
      breathAmp: 0,
      patSquish: 0,
      beatSquish: 0,
      beatSwayRad: 0,
    }),
    soft: Object.freeze({
      breathAmp: 0.0045,
      patSquish: -0.011,
      beatSquish: -0.007,
      beatSwayRad: 0.014,
    }),
    standard: Object.freeze({
      breathAmp: 0.009,
      patSquish: -0.022,
      beatSquish: -0.014,
      beatSwayRad: 0.026,
    }),
  });

  function getSingleImageMotionProfile(level) {
    const key = typeof level === 'string' ? level.trim().toLowerCase() : 'standard';
    return SINGLE_IMAGE_MOTION_PROFILES[key] || SINGLE_IMAGE_MOTION_PROFILES.standard;
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function buildMeshGeometry() {
    const verts = new Float32Array((MESH_COLS + 1) * (MESH_ROWS + 1) * 2);
    let vi = 0;
    for (let r = 0; r <= MESH_ROWS; r++) {
      const v = r / MESH_ROWS;
      for (let c = 0; c <= MESH_COLS; c++) {
        verts[vi++] = c / MESH_COLS;
        verts[vi++] = v;
      }
    }

    const indices = new Uint16Array(MESH_COLS * MESH_ROWS * 6);
    let ii = 0;
    const stride = MESH_COLS + 1;
    for (let r = 0; r < MESH_ROWS; r++) {
      for (let c = 0; c < MESH_COLS; c++) {
        const a = r * stride + c;
        const b = a + 1;
        const d = a + stride;
        const e = d + 1;
        indices[ii++] = a;
        indices[ii++] = d;
        indices[ii++] = b;
        indices[ii++] = b;
        indices[ii++] = d;
        indices[ii++] = e;
      }
    }
    return { verts, indices };
  }

  function measureSpriteOpaqueBounds(alphaData) {
    if (!alphaData) return { minX: 96, maxX: 416, minY: 42, maxY: 490 };
    const scanWithStep = (step) => {
      let minX = SPRITE_SIZE;
      let minY = SPRITE_SIZE;
      let maxX = -1;
      let maxY = -1;
      for (let y = 0; y < SPRITE_SIZE; y += step) {
        const row = y * SPRITE_SIZE;
        for (let x = 0; x < SPRITE_SIZE; x += step) {
          if (alphaData[row + x] > 24) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      return maxX >= minX && maxY >= minY ? { minX, maxX, minY, maxY } : null;
    };
    return scanWithStep(2) || scanWithStep(1) || { minX: 96, maxX: 416, minY: 42, maxY: 490 };
  }

  function resolveCharacterRigMetadata(pack, standBounds, sitBounds, layerBounds = null) {
    const isPrecisionRig =
      pack.rigProfile === 'mask_girl_full' || pack.rigProfile === 'precision_9pose';
    const isParametricRig = pack.rigProfile === 'parametric_9pose';
    const rigProfile = isPrecisionRig
      ? pack.rigProfile
      : isParametricRig
        ? 'parametric_9pose'
        : pack.rigProfile === 'custom_calibrated' || pack.eyes
          ? 'custom_calibrated'
          : 'generic';
    const rigType = isPrecisionRig ? 1 : isParametricRig ? 3 : rigProfile === 'custom_calibrated' ? 2 : 0;

    const autoPinchX = Math.round((standBounds.minX + standBounds.maxX) * 0.5);
    const maxAutoPinchY = Math.max(32, Math.min(460, standBounds.maxY - 24));
    const autoPinchY = clamp(
      standBounds.minY + Math.round((standBounds.maxY - standBounds.minY) * 0.08),
      32,
      maxAutoPinchY
    );
    const hasCustomPinchX =
      typeof pack.hasCustomPinchX === 'boolean' ? pack.hasCustomPinchX : Boolean(pack.hasCustomPinch);
    const hasCustomPinchY =
      typeof pack.hasCustomPinchY === 'boolean' ? pack.hasCustomPinchY : Boolean(pack.hasCustomPinch);
    const useAutoPinchX = rigType !== 1 && !hasCustomPinchX;
    const useAutoPinchY = rigType !== 1 && !hasCustomPinchY;

    const feetX = (pack.anchors && pack.anchors.feetX) || FEET_X;
    const feetY = (pack.anchors && pack.anchors.feetY) || FEET_Y;
    const resolvedPinchX = useAutoPinchX ? autoPinchX : (pack.anchors && pack.anchors.pinchX) || PINCH_X;
    const resolvedPinchY = useAutoPinchY ? autoPinchY : (pack.anchors && pack.anchors.pinchY) || PINCH_Y;

    const rawHighPinchX =
      pack.anchors && typeof pack.anchors.highPinchX === 'number' && Number.isFinite(pack.anchors.highPinchX)
        ? pack.anchors.highPinchX
        : null;
    const rawHighPinchY =
      pack.anchors && typeof pack.anchors.highPinchY === 'number' && Number.isFinite(pack.anchors.highPinchY)
        ? pack.anchors.highPinchY
        : null;
    const hasExplicitHighPinch =
      typeof pack.hasCustomHighPinch === 'boolean'
        ? pack.hasCustomHighPinch
        : Boolean(
            rawHighPinchX !== null &&
            rawHighPinchY !== null &&
            (rawHighPinchX !== HIGH_PINCH_X || rawHighPinchY !== HIGH_PINCH_Y)
          );
    const resolvedHighPinchX =
      rigType === 1
        ? rawHighPinchX || HIGH_PINCH_X
        : hasExplicitHighPinch
          ? rawHighPinchX
          : resolvedPinchX;
    const resolvedHighPinchY =
      rigType === 1
        ? rawHighPinchY || HIGH_PINCH_Y
        : hasExplicitHighPinch
          ? rawHighPinchY
          : resolvedPinchY;

    const rawHighFeetX =
      pack.anchors && typeof pack.anchors.highFeetX === 'number' && Number.isFinite(pack.anchors.highFeetX)
        ? pack.anchors.highFeetX
        : null;
    const rawHighFeetY =
      pack.anchors && typeof pack.anchors.highFeetY === 'number' && Number.isFinite(pack.anchors.highFeetY)
        ? pack.anchors.highFeetY
        : null;
    const hasExplicitHighFeet =
      typeof pack.hasCustomHighFeet === 'boolean'
        ? pack.hasCustomHighFeet
        : Boolean(
            rawHighFeetX !== null &&
            rawHighFeetY !== null &&
            (rawHighFeetX !== HIGH_FEET_X || rawHighFeetY !== HIGH_FEET_Y)
          );
    const resolvedHighFeetX =
      rigType === 1
        ? rawHighFeetX || HIGH_FEET_X
        : hasExplicitHighFeet
          ? rawHighFeetX
          : feetX;
    const resolvedHighFeetY =
      rigType === 1
        ? rawHighFeetY || HIGH_FEET_Y
        : hasExplicitHighFeet
          ? rawHighFeetY
          : feetY;

    const rawFallAnchorX =
      pack.anchors && typeof pack.anchors.fallAnchorX === 'number' && Number.isFinite(pack.anchors.fallAnchorX)
        ? pack.anchors.fallAnchorX
        : null;
    const rawFallAnchorY =
      pack.anchors && typeof pack.anchors.fallAnchorY === 'number' && Number.isFinite(pack.anchors.fallAnchorY)
        ? pack.anchors.fallAnchorY
        : null;
    const hasExplicitFallAnchor =
      typeof pack.hasCustomFallAnchor === 'boolean'
        ? pack.hasCustomFallAnchor
        : Boolean(
            rawFallAnchorX !== null &&
            rawFallAnchorY !== null &&
            (rawFallAnchorX !== FALL_ANCHOR_X || rawFallAnchorY !== FALL_ANCHOR_Y)
          );
    const rawFallHeadX =
      pack.anchors && typeof pack.anchors.fallHeadX === 'number' && Number.isFinite(pack.anchors.fallHeadX)
        ? pack.anchors.fallHeadX
        : null;
    const rawFallHeadY =
      pack.anchors && typeof pack.anchors.fallHeadY === 'number' && Number.isFinite(pack.anchors.fallHeadY)
        ? pack.anchors.fallHeadY
        : null;
    const hasExplicitFallHead =
      typeof pack.hasCustomFallHead === 'boolean'
        ? pack.hasCustomFallHead
        : Boolean(
            rawFallHeadX !== null &&
            rawFallHeadY !== null &&
            (rawFallHeadX !== SPRITE_CONSTANTS.FALL_HEAD_X || rawFallHeadY !== SPRITE_CONSTANTS.FALL_HEAD_Y)
          );

    const anchors = {
      feetX,
      feetY,
      sitAnchorX: (pack.anchors && pack.anchors.sitAnchorX) || SIT_ANCHOR_X,
      sitAnchorY: (pack.anchors && pack.anchors.sitAnchorY) || SIT_ANCHOR_Y,
      sitSeatY: (pack.anchors && pack.anchors.sitSeatY) || SIT_SEAT_Y,
      pinchX: resolvedPinchX,
      pinchY: resolvedPinchY,
      highPinchX: resolvedHighPinchX,
      highPinchY: resolvedHighPinchY,
      highFeetX: resolvedHighFeetX,
      highFeetY: resolvedHighFeetY,
      fallAnchorX: rigType === 1 ? rawFallAnchorX || FALL_ANCHOR_X : hasExplicitFallAnchor ? rawFallAnchorX : feetX,
      fallAnchorY: rigType === 1 ? rawFallAnchorY || FALL_ANCHOR_Y : hasExplicitFallAnchor ? rawFallAnchorY : feetY,
      fallHeadX: rigType === 1 ? rawFallHeadX || SPRITE_CONSTANTS.FALL_HEAD_X : hasExplicitFallHead ? rawFallHeadX : null,
      fallHeadY: rigType === 1 ? rawFallHeadY || SPRITE_CONSTANTS.FALL_HEAD_Y : hasExplicitFallHead ? rawFallHeadY : null,
    };

    const buildAutoHeadRegion = (bounds) => {
      const bh = Math.max(40, bounds.maxY - bounds.minY);
      return {
        minX: Math.max(0, bounds.minX - 10),
        maxX: Math.min(SPRITE_SIZE, bounds.maxX + 10),
        minY: Math.max(0, bounds.minY - 8),
        maxY: Math.min(SPRITE_SIZE, bounds.minY + Math.round(bh * 0.48)),
      };
    };

    const hasCustomHeadRegion = Boolean(pack.hasCustomHeadRegion);
    let headRegion;
    let sitHeadRegion;
    if (rigType !== 1 && !hasCustomHeadRegion) {
      headRegion = buildAutoHeadRegion(standBounds);
      sitHeadRegion = buildAutoHeadRegion(sitBounds);
    } else {
      headRegion = pack.headRegion || { minX: 96, maxX: 416, minY: 20, maxY: 210 };
      sitHeadRegion = headRegion;
    }

    const parametricRig =
      rigType === 3 && RigSchema && typeof RigSchema.resolveParametricRig === 'function'
        ? RigSchema.resolveParametricRig(pack, standBounds, sitBounds, anchors, layerBounds)
        : null;

    return {
      rigProfile,
      rigType,
      anchors,
      hasCustomHeadRegion,
      headRegion,
      sitHeadRegion,
      parametricRig,
    };
  }

  function createWebGLStage(opts) {
    const {
      glCanvas,
      shadowCanvas,
      fxCanvas,
      activeChar,
      pet,
      smartUI,
      getViewport,
      getElapsed,
      getAnchors,
      t,
      callbacks = {},
    } = opts || {};

    const shadowCtx = shadowCanvas ? shadowCanvas.getContext('2d', { alpha: true }) : null;
    const fxCtx = fxCanvas ? fxCanvas.getContext('2d', { alpha: true }) : null;
    const gl = glCanvas
      ? glCanvas.getContext('webgl2', {
          alpha: true,
          premultipliedAlpha: true,
          antialias: true,
          preserveDrawingBuffer: false,
        })
      : null;

    const { verts, indices } = buildMeshGeometry();

    let program = null;
    let uniforms = null;
    let vao = null;
    let vbo = null;
    let ebo = null;
    let glContextLost = false;
    let glPipelineReady = false;
    let currentPackInput = null;

    const textures = {};
    const alphaMaps = { standing: null, sitting: null, falling: null, dangling: null, danglingHigh: null };
    let assetsReady = false;
    let loadGeneration = 0;
    let lastShadowKey = '';

    let alphaScratchCanvas = null;
    let alphaScratchCtx = null;

    function clearTextureRefs(deleteFromGl = false) {
      if (deleteFromGl && gl && !glContextLost && !gl.isContextLost()) {
        const unique = new Set(Object.values(textures).filter(Boolean));
        for (const tex of unique) {
          try {
            gl.deleteTexture(tex);
          } catch (_) {}
        }
      }
      for (const k of Object.keys(textures)) {
        delete textures[k];
      }
    }

    function initPipeline() {
      glPipelineReady = false;
      if (!gl || glContextLost || gl.isContextLost()) return false;

      try {
        if (vao) gl.deleteVertexArray(vao);
        if (vbo) gl.deleteBuffer(vbo);
        if (ebo) gl.deleteBuffer(ebo);
        if (program) gl.deleteProgram(program);
      } catch (_) {}
      vao = null;
      vbo = null;
      ebo = null;
      program = null;
      uniforms = null;

      try {
        program = root.ChibiShaders.createProgram(gl);
      } catch (err) {
        console.error('[ChibiPet] WebGL2 shader pipeline compile/link failed:', err);
        return false;
      }

      uniforms = {
        resolution: gl.getUniformLocation(program, 'u_resolution'),
        anchor: gl.getUniformLocation(program, 'u_anchor'),
        standAnchor: gl.getUniformLocation(program, 'u_standAnchor'),
        scale: gl.getUniformLocation(program, 'u_scale'),
        mode: gl.getUniformLocation(program, 'u_mode'),
        rigType: gl.getUniformLocation(program, 'u_rigType'),
        layerMode: gl.getUniformLocation(program, 'u_layerMode'),
        time: gl.getUniformLocation(program, 'u_time'),
        breath: gl.getUniformLocation(program, 'u_breath'),
        bodyScaleX: gl.getUniformLocation(program, 'u_bodyScaleX'),
        bodyScaleY: gl.getUniformLocation(program, 'u_bodyScaleY'),
        bodyLean: gl.getUniformLocation(program, 'u_bodyLean'),
        headTilt: gl.getUniformLocation(program, 'u_headTilt'),
        headBounceY: gl.getUniformLocation(program, 'u_headBounceY'),
        lookX: gl.getUniformLocation(program, 'u_lookX'),
        lookY: gl.getUniformLocation(program, 'u_lookY'),
        hairVec: gl.getUniformLocation(program, 'u_hairVec'),
        coatVec: gl.getUniformLocation(program, 'u_coatVec'),
        airTilt: gl.getUniformLocation(program, 'u_airTilt'),
        legPhase: gl.getUniformLocation(program, 'u_legPhase'),
        legAmp: gl.getUniformLocation(program, 'u_legAmp'),
        sitSeatY: gl.getUniformLocation(program, 'u_sitSeatY'),
        cheekOrigin: gl.getUniformLocation(program, 'u_cheekOrigin'),
        cheekPull: gl.getUniformLocation(program, 'u_cheekPull'),
        cheekBlush: gl.getUniformLocation(program, 'u_cheekBlush'),
        patBlush: gl.getUniformLocation(program, 'u_patBlush'),
        dangleAngle: gl.getUniformLocation(program, 'u_dangleAngle'),
        whipBend: gl.getUniformLocation(program, 'u_whipBend'),
        dangleScale: gl.getUniformLocation(program, 'u_dangleScale'),
        clothPull: gl.getUniformLocation(program, 'u_clothPull'),
        pinchAnchor: gl.getUniformLocation(program, 'u_pinchAnchor'),
        dizzySpin: gl.getUniformLocation(program, 'u_dizzySpin'),
        eyeL: gl.getUniformLocation(program, 'u_eyeL'),
        eyeR: gl.getUniformLocation(program, 'u_eyeR'),
        eyeRad: gl.getUniformLocation(program, 'u_eyeRad'),
        texBase: gl.getUniformLocation(program, 'u_texBase'),
        texBlink: gl.getUniformLocation(program, 'u_texBlink'),
        texHappy: gl.getUniformLocation(program, 'u_texHappy'),
        blink: gl.getUniformLocation(program, 'u_blink'),
        happy: gl.getUniformLocation(program, 'u_happy'),
        rigFlagsA: gl.getUniformLocation(program, 'u_rigFlagsA'),
        rigFlagsB: gl.getUniformLocation(program, 'u_rigFlagsB'),
        rigFlagsC: gl.getUniformLocation(program, 'u_rigFlagsC'),
        rigFlagsD: gl.getUniformLocation(program, 'u_rigFlagsD'),
        pFace: gl.getUniformLocation(program, 'u_pFace'),
        pNeck: gl.getUniformLocation(program, 'u_pNeck'),
        pHair: gl.getUniformLocation(program, 'u_pHair'),
        pHair2: gl.getUniformLocation(program, 'u_pHair2'),
        pBody: gl.getUniformLocation(program, 'u_pBody'),
        pLegsA: gl.getUniformLocation(program, 'u_pLegsA'),
        pLegsB: gl.getUniformLocation(program, 'u_pLegsB'),
        pArms: gl.getUniformLocation(program, 'u_pArms'),
        pArms2: gl.getUniformLocation(program, 'u_pArms2'),
        pExtraA: gl.getUniformLocation(program, 'u_pExtraA'),
        pDizzy: gl.getUniformLocation(program, 'u_pDizzy'),
        pDizzy2: gl.getUniformLocation(program, 'u_pDizzy2'),
        pCheekPair: gl.getUniformLocation(program, 'u_pCheekPair'),
      };

      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

      const aUvLoc = gl.getAttribLocation(program, 'a_uv');
      if (aUvLoc >= 0 && !gl.isContextLost()) {
        gl.enableVertexAttribArray(aUvLoc);
        gl.vertexAttribPointer(aUvLoc, 2, gl.FLOAT, false, 0, 0);
      }

      ebo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);

      const vp = getViewport();
      const pw = Math.max(1, glCanvas.width || Math.round(vp.viewW * vp.dpr));
      const ph = Math.max(1, glCanvas.height || Math.round(vp.viewH * vp.dpr));
      gl.viewport(0, 0, pw, ph);

      glPipelineReady = Boolean(program && vao && vbo && ebo && aUvLoc >= 0 && !gl.isContextLost());
      return glPipelineReady;
    }

    function uploadTexture(img) {
      if (!gl || glContextLost || gl.isContextLost()) return null;
      const tex = gl.createTexture();
      if (!tex) return null;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    }

    function buildAlphaMap(source) {
      if (!alphaScratchCanvas) {
        alphaScratchCanvas = document.createElement('canvas');
        alphaScratchCanvas.width = SPRITE_SIZE;
        alphaScratchCanvas.height = SPRITE_SIZE;
        alphaScratchCtx = alphaScratchCanvas.getContext('2d', { willReadFrequently: true });
      }
      alphaScratchCtx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
      alphaScratchCtx.drawImage(source, 0, 0, SPRITE_SIZE, SPRITE_SIZE);
      const rgba = alphaScratchCtx.getImageData(0, 0, SPRITE_SIZE, SPRITE_SIZE).data;
      // Compact single-channel alpha map: 256 KB instead of 1 MB RGBA (4x lower RAM!)
      const total = SPRITE_SIZE * SPRITE_SIZE;
      const alphaOnly = new Uint8Array(total);
      for (let i = 0; i < total; i++) {
        alphaOnly[i] = rgba[i * 4 + 3];
      }
      return alphaOnly;
    }

    function measureAlphaBounds(img) {
      const iw = img.naturalWidth || img.width || SPRITE_SIZE;
      const ih = img.naturalHeight || img.height || SPRITE_SIZE;
      const maxDim = Math.max(iw, ih);
      const scanScale = maxDim > SPRITE_SIZE ? SPRITE_SIZE / maxDim : 1;
      const sw = Math.max(1, Math.round(iw * scanScale));
      const sh = Math.max(1, Math.round(ih * scanScale));
      const off = document.createElement('canvas');
      off.width = sw;
      off.height = sh;
      try {
        const ctx = off.getContext('2d', { willReadFrequently: true });
        ctx.clearRect(0, 0, sw, sh);
        ctx.drawImage(img, 0, 0, sw, sh);
        const data = ctx.getImageData(0, 0, sw, sh).data;
        let minX = sw;
        let minY = sh;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < sh; y++) {
          const row = y * sw;
          for (let x = 0; x < sw; x++) {
            if (data[(row + x) * 4 + 3] > 16) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX < minX || maxY < minY) {
          return { iw, ih, minX: 0, minY: 0, maxX: iw - 1, maxY: ih - 1 };
        }
        if (scanScale < 1) {
          const inv = 1 / scanScale;
          return {
            iw,
            ih,
            minX: clamp(Math.floor(minX * inv), 0, iw - 1),
            minY: clamp(Math.floor(minY * inv), 0, ih - 1),
            maxX: clamp(Math.ceil((maxX + 1) * inv) - 1, 0, iw - 1),
            maxY: clamp(Math.ceil((maxY + 1) * inv) - 1, 0, ih - 1),
          };
        }
        return { iw, ih, minX, minY, maxX, maxY };
      } finally {
        off.width = 0;
        off.height = 0;
      }
    }

    function normalizeImageTo512(img, sharedBox = null) {
      const iw = img.naturalWidth || img.width || SPRITE_SIZE;
      const ih = img.naturalHeight || img.height || SPRITE_SIZE;
      const box = sharedBox && sharedBox.iw === iw && sharedBox.ih === ih ? sharedBox : measureAlphaBounds(img);
      const bw = Math.max(1, box.maxX - box.minX + 1);
      const bh = Math.max(1, box.maxY - box.minY + 1);
      const targetH = 420;
      const maxW = 440;
      const sc = Math.min(targetH / bh, maxW / bw);
      const drawW = iw * sc;
      const drawH = ih * sc;
      const centerSrcX = (box.minX + box.maxX) * 0.5;
      const dx = Math.round(FEET_X - centerSrcX * sc);
      const dy = Math.round(FEET_Y - (box.maxY + 1) * sc);

      const out = document.createElement('canvas');
      out.width = SPRITE_SIZE;
      out.height = SPRITE_SIZE;
      const ctx = out.getContext('2d');
      ctx.clearRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, dx, dy, drawW, drawH);
      return { canvas: out, box };
    }

    function loadImageElement(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = (err) => reject(new Error(`Failed to load ${src}: ${err}`));
        img.src = src;
      });
    }

    function buildDefaultLegacyPack() {
      return {
        id: 'default',
        name: t('pet.defaultCharacter'),
        rigProfile: 'precision_9pose',
        autoAlign: false,
        files: {
          idle: './assets/idle.png',
          blink: './assets/blink.png',
          happy: './assets/happy.png',
          dangling: './assets/dangling.png',
          danglingHigh: './assets/dangling_high.png',
          falling: './assets/falling.png',
          sitting: './assets/sitting.png',
          sittingBlink: './assets/sitting_blink.png',
          sittingHappy: './assets/sitting_happy.png',
        },
        capabilities: {
          blink: true,
          happy: true,
          sitting: true,
          dangling: true,
          danglingHigh: true,
          falling: true,
          cheekPinch: true,
        },
        headRegion: { minX: 130, maxX: 375, minY: 30, maxY: 176 },
        cheeks: {
          standing: { leftX: 193, rightX: 291, y: 206 },
          sitting: { leftX: 194, rightX: 290, y: 210 },
        },
      };
    }

    async function loadCharacterPack(packInput, isHotSwap = false, { preserveDialogues = false } = {}) {
      const usedLegacyFallback = !(packInput && packInput.files && packInput.files.idle);
      const pack = usedLegacyFallback ? buildDefaultLegacyPack() : packInput;
      const myGen = ++loadGeneration;
      if (glContextLost || !gl || gl.isContextLost() || !glPipelineReady) {
        if (!usedLegacyFallback) currentPackInput = pack;
        assetsReady = false;
        return;
      }

      const loadedImgs = {};
      try {
        await Promise.all(
          PACK_IMAGE_KEYS.map(async (k) => {
            const src = pack.files[k];
            if (!src) return;
            try {
              loadedImgs[k] = await loadImageElement(src);
            } catch (err) {
              if (k === 'idle') throw err;
            }
          })
        );
      } catch (err) {
        if (usedLegacyFallback) {
          // OpenSource / empty-characters environment has no legacy ./assets/idle.png: fail gracefully
          if (myGen === loadGeneration) {
            clearTextureRefs(true);
            assetsReady = false;
            activeChar.id = '';
            currentPackInput = null;
          }
          return;
        }
        throw err;
      }

      if (myGen !== loadGeneration || !loadedImgs.idle || glContextLost || !gl || gl.isContextLost() || !glPipelineReady) {
        return;
      }

      const doAutoAlign = Boolean(pack.autoAlign);
      const prepared = {};
      const scratchCanvases = [];
      const trackPrepared = (canvas) => {
        if (canvas) scratchCanvases.push(canvas);
        return canvas;
      };
      const releaseScratchCanvases = () => {
        while (scratchCanvases.length > 0) {
          const c = scratchCanvases.pop();
          try {
            c.width = 0;
            c.height = 0;
          } catch (_) {}
        }
      };

      try {
        let idleBox = null;

        if (doAutoAlign) {
          const resIdle = normalizeImageTo512(loadedImgs.idle, null);
          prepared.idle = trackPrepared(resIdle.canvas);
          idleBox = resIdle.box;
          let sittingBox = null;
          if (loadedImgs.sitting) {
            const resSit = normalizeImageTo512(loadedImgs.sitting, null);
            prepared.sitting = trackPrepared(resSit.canvas);
            sittingBox = resSit.box;
          }
          for (const k of PACK_IMAGE_KEYS) {
            if (k === 'idle' || k === 'sitting' || !loadedImgs[k]) continue;
            const shared =
              k === 'blink' || k === 'happy'
                ? idleBox
                : k === 'sittingBlink' || k === 'sittingHappy'
                  ? sittingBox
                  : null;
            prepared[k] = trackPrepared(normalizeImageTo512(loadedImgs[k], shared).canvas);
          }
        } else {
          for (const k of PACK_IMAGE_KEYS) {
            if (loadedImgs[k]) prepared[k] = loadedImgs[k];
          }
        }

        // Safely upload new GPU textures and free old ones without leaking on context loss
        const oldTexSet = new Set(Object.values(textures).filter(Boolean));
        const nextTex = {};
        nextTex.idle = uploadTexture(prepared.idle);
        if (myGen !== loadGeneration || glContextLost || !gl || gl.isContextLost() || !nextTex.idle) {
          if (gl && !gl.isContextLost() && nextTex.idle) {
            try { gl.deleteTexture(nextTex.idle); } catch (_) {}
          }
          if (!isHotSwap) assetsReady = false;
          return;
        }
        const uploadOrFallback = (src, fallback) => (src ? uploadTexture(src) || fallback : fallback);
        nextTex.blink = uploadOrFallback(prepared.blink, nextTex.idle);
        nextTex.happy = uploadOrFallback(prepared.happy, nextTex.idle);
        nextTex.dangling = uploadOrFallback(prepared.dangling, nextTex.idle);
        nextTex.danglingBody = prepared.danglingBody ? uploadTexture(prepared.danglingBody) : null;
        nextTex.danglingArmL = prepared.danglingArmL ? uploadTexture(prepared.danglingArmL) : null;
        nextTex.danglingArmR = prepared.danglingArmR ? uploadTexture(prepared.danglingArmR) : null;
        nextTex.danglingHigh = uploadOrFallback(prepared.danglingHigh, nextTex.dangling);
        nextTex.danglingHighBody = prepared.danglingHighBody ? uploadTexture(prepared.danglingHighBody) : null;
        nextTex.danglingHighHead = prepared.danglingHighHead ? uploadTexture(prepared.danglingHighHead) : null;
        nextTex.danglingHighMask = prepared.danglingHighMask ? uploadTexture(prepared.danglingHighMask) : null;
        nextTex.danglingHighArmL = prepared.danglingHighArmL ? uploadTexture(prepared.danglingHighArmL) : null;
        nextTex.danglingHighArmR = prepared.danglingHighArmR ? uploadTexture(prepared.danglingHighArmR) : null;
        nextTex.falling = uploadOrFallback(prepared.falling, nextTex.dangling);
        nextTex.sitting = uploadOrFallback(prepared.sitting, nextTex.idle);
        nextTex.sittingBlink = uploadOrFallback(prepared.sittingBlink, nextTex.sitting);
        nextTex.sittingHappy = uploadOrFallback(prepared.sittingHappy, nextTex.sitting);

        if (myGen !== loadGeneration || glContextLost || !gl || gl.isContextLost()) {
          if (gl && !gl.isContextLost()) {
            const abortSet = new Set(Object.values(nextTex).filter(Boolean));
            for (const tx of abortSet) {
              try { gl.deleteTexture(tx); } catch (_) {}
            }
          }
          if (!isHotSwap) assetsReady = false;
          return;
        }

        currentPackInput = pack;

        for (const k of PACK_IMAGE_KEYS) {
          textures[k] = nextTex[k];
        }
        for (const oldT of oldTexSet) {
          try {
            gl.deleteTexture(oldT);
          } catch (_) {}
        }

        const declaredHighHead = Boolean(pack.files.danglingHighHead);
        const declaredHighMask = Boolean(pack.files.danglingHighMask);
        const declaredHighArmL = Boolean(pack.files.danglingHighArmL);
        const declaredHighArmR = Boolean(pack.files.danglingHighArmR);
        const hasAnyHighPart = declaredHighHead || declaredHighMask || declaredHighArmL || declaredHighArmR;
        const highLayeredComplete = Boolean(
          nextTex.danglingHighBody &&
          hasAnyHighPart &&
          (!declaredHighHead || nextTex.danglingHighHead) &&
          (!declaredHighMask || nextTex.danglingHighMask) &&
          (!declaredHighArmL || nextTex.danglingHighArmL) &&
          (!declaredHighArmR || nextTex.danglingHighArmR)
        );
        const declaredLowArmL = Boolean(pack.files.danglingArmL);
        const declaredLowArmR = Boolean(pack.files.danglingArmR);
        const lowLayeredComplete = Boolean(
          nextTex.danglingBody &&
          (declaredLowArmL || declaredLowArmR) &&
          (!declaredLowArmL || nextTex.danglingArmL) &&
          (!declaredLowArmR || nextTex.danglingArmR)
        );
        activeChar.layeredReady = {
          high: highLayeredComplete,
          highHead: Boolean(highLayeredComplete && nextTex.danglingHighHead),
          low: lowLayeredComplete,
        };

        alphaMaps.standing = buildAlphaMap(prepared.idle);
        alphaMaps.sitting = prepared.sitting ? buildAlphaMap(prepared.sitting) : alphaMaps.standing;
        alphaMaps.falling = prepared.falling ? buildAlphaMap(prepared.falling) : alphaMaps.standing;
        alphaMaps.dangling = prepared.dangling ? buildAlphaMap(prepared.dangling) : alphaMaps.standing;
        alphaMaps.danglingHigh = prepared.danglingHigh ? buildAlphaMap(prepared.danglingHigh) : alphaMaps.dangling;

        const standBounds = measureSpriteOpaqueBounds(alphaMaps.standing);
        const sitBounds = prepared.sitting ? measureSpriteOpaqueBounds(alphaMaps.sitting) : standBounds;
        const layerBounds =
          pack.rigProfile === 'parametric_9pose'
            ? {
                danglingArmL: prepared.danglingArmL
                  ? measureSpriteOpaqueBounds(buildAlphaMap(prepared.danglingArmL))
                  : null,
                danglingArmR: prepared.danglingArmR
                  ? measureSpriteOpaqueBounds(buildAlphaMap(prepared.danglingArmR))
                  : null,
                danglingHighArmL: prepared.danglingHighArmL
                  ? measureSpriteOpaqueBounds(buildAlphaMap(prepared.danglingHighArmL))
                  : null,
                danglingHighArmR: prepared.danglingHighArmR
                  ? measureSpriteOpaqueBounds(buildAlphaMap(prepared.danglingHighArmR))
                  : null,
              }
            : null;
        const meta = resolveCharacterRigMetadata(pack, standBounds, sitBounds, layerBounds);

        activeChar.id = pack.id || 'default';
        activeChar.name = pack.name || activeChar.id;
        activeChar.rigProfile = meta.rigProfile;
        activeChar.rigType = meta.rigType;
        activeChar.parametricRig = meta.parametricRig || null;
        activeChar.autoAlign = doAutoAlign;
        activeChar.autoBounds = standBounds;
        activeChar.autoTopY = standBounds.minY;
        activeChar.sitAutoBounds = sitBounds;
        activeChar.sitAutoTopY = sitBounds.minY;
        activeChar.anchors = meta.anchors;
        activeChar.eyes = pack.eyes || null;
        activeChar.capabilities = {
          blink: Boolean(prepared.blink && nextTex.blink && nextTex.blink !== nextTex.idle),
          happy: Boolean(prepared.happy && nextTex.happy && nextTex.happy !== nextTex.idle),
          sitting: Boolean(prepared.sitting && nextTex.sitting && nextTex.sitting !== nextTex.idle),
          sittingBlink: Boolean(prepared.sittingBlink && nextTex.sittingBlink && nextTex.sittingBlink !== nextTex.sitting),
          sittingHappy: Boolean(prepared.sittingHappy && nextTex.sittingHappy && nextTex.sittingHappy !== nextTex.sitting),
          dangling: Boolean(prepared.dangling && nextTex.dangling && nextTex.dangling !== nextTex.idle),
          danglingHigh: Boolean(prepared.danglingHigh && nextTex.danglingHigh && nextTex.danglingHigh !== nextTex.dangling),
          falling: Boolean(prepared.falling && nextTex.falling && nextTex.falling !== nextTex.dangling),
          cheekPinch: Boolean(pack.cheeks && (activeChar.rigType === 1 || activeChar.rigType === 2 || activeChar.rigType === 3)),
        };
        activeChar.hasCustomHeadRegion = meta.hasCustomHeadRegion;
        activeChar.headRegion = meta.headRegion;
        activeChar.sitHeadRegion = meta.sitHeadRegion;
        activeChar.cheeks = pack.cheeks || null;

        if (!preserveDialogues && typeof callbacks.onDialoguesLoaded === 'function') {
          callbacks.onDialoguesLoaded(pack.hasCustomDialogues === false ? null : (pack.dialogues || null));
        }

        if (!activeChar.capabilities.sitting && (pet.posture === 'sitting' || pet.pendingPosture === 'sitting')) {
          if (typeof callbacks.onSittingUnavailableFallback === 'function') {
            callbacks.onSittingUnavailableFallback();
          }
        }

        assetsReady = true;

        if (isHotSwap) {
          lastShadowKey = '';
          if (typeof callbacks.onHotSwapComplete === 'function') {
            callbacks.onHotSwapComplete();
          }
        }
      } finally {
        releaseScratchCanvases();
      }
    }

    function renderShadow() {
      if (!shadowCtx) return;
      const vp = getViewport();
      const isStaticShadow =
        assetsReady &&
        !pet.isDragging &&
        !pet.isAirborne &&
        !pet.isFallingFromDrag;
      if (isStaticShadow) {
        const shadowKey = `${Math.round(pet.x)}|${Math.round(pet.y)}|${pet.posture}|${pet.displaySize}|${vp.taskbarTopY}|${vp.viewW}x${vp.viewH}|${vp.dpr}`;
        if (shadowKey === lastShadowKey) {
          return;
        }
        lastShadowKey = shadowKey;
      } else {
        lastShadowKey = '';
      }

      shadowCtx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
      shadowCtx.clearRect(0, 0, vp.viewW, vp.viewH);

      if (!assetsReady) return;
      const isSitting = pet.posture === 'sitting' && !pet.isDragging && !pet.isFallingFromDrag;
      if (isSitting) {
        shadowCtx.save();
        shadowCtx.globalAlpha = 0.22;
        shadowCtx.fillStyle = '#141118';
        shadowCtx.beginPath();
        shadowCtx.ellipse(pet.x, vp.taskbarTopY + 1, pet.displaySize * 0.21, Math.max(2.5, pet.displaySize * 0.018), 0, 0, Math.PI * 2);
        shadowCtx.fill();
        shadowCtx.restore();
      } else {
        const anchors = getAnchors();
        let shadowX = pet.x;
        let shadowRefY = pet.y;
        if ((activeChar.rigType === 1 || activeChar.rigType === 3) && pet.isDragging && pet.isHighLift) {
          const s = pet.displaySize / SPRITE_SIZE;
          const hp = anchors.getHighPinchAnchor();
          const dh = activeChar.rigType === 3 && activeChar.parametricRig ? activeChar.parametricRig.danglingHigh : null;
          const bodyCx = dh ? dh.bodyCenterX : 278;
          const bodyCy = dh ? dh.bodyCenterY : 295;
          const feetOffY = dh ? Math.max(80, dh.highFeetY - bodyCy) : 170;
          const pullOn = !dh || activeChar.parametricRig.features.highClothPull;
          const pullX = pullOn ? pet.clothPullX : 0;
          const pullY = pullOn ? pet.clothPullY : 0;
          const qx = (bodyCx - hp.x - pullX) * s;
          const qy = (bodyCy - hp.y + pullY) * s;
          const cA = Math.cos(pet.dangleAngle);
          const sA = Math.sin(pet.dangleAngle);
          shadowX = pet.pinchX + pet.poseSlideX + (qx * cA - qy * sA);
          shadowRefY = pet.pinchY + pet.poseSlideY + (qx * sA + qy * cA) + feetOffY * s;
        }
        const groundY = anchors.getGroundY();
        const heightAbove = Math.max(0, groundY - shadowRefY);
        const fade = clamp(1 - heightAbove / (pet.displaySize * 1.8), 0.02, 1);
        if (fade > 0.03) {
          shadowCtx.save();
          shadowCtx.globalAlpha = 0.18 * fade;
          shadowCtx.fillStyle = '#18141c';
          const rx = pet.displaySize * 0.18 * (0.72 + 0.28 * fade);
          const ry = Math.max(2.5, pet.displaySize * 0.019 * fade);
          shadowCtx.beginPath();
          shadowCtx.ellipse(shadowX, groundY - 1, rx, ry, 0, 0, Math.PI * 2);
          shadowCtx.fill();
          shadowCtx.restore();
        }
      }
    }

    function renderWebGL() {
      if (!gl || glContextLost || gl.isContextLost()) return;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!assetsReady || !glPipelineReady || !program || !vao) return;

      const vp = getViewport();
      const elapsed = getElapsed();
      const anchors = getAnchors();

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(program);
      gl.bindVertexArray(vao);

      const isDangle = pet.isDragging;
      const isFalling = !isDangle && pet.isFallingFromDrag;
      const isSitting = !isDangle && !isFalling && pet.posture === 'sitting';
      const s = pet.displaySize / SPRITE_SIZE;
      const isPrecisionRig = activeChar.rigType === 1;
      const isParametricRig = activeChar.rigType === 3 && Boolean(activeChar.parametricRig);
      const isFullLive2D = isPrecisionRig || isParametricRig;
      const singleMotion = isFullLive2D ? null : getSingleImageMotionProfile(pet.singleImageMotion);
      const breathWave = Math.sin(elapsed * 2.05);
      const headBreathWave = Math.sin(elapsed * 2.05 - 0.42);
      const breathAmp = isFullLive2D ? 0.013 : singleMotion.breathAmp;
      const patSquish = !isFullLive2D && !isDangle && !isFalling ? singleMotion.patSquish * pet.patBlush : 0;
      const singleBeatActive =
        !isFullLive2D &&
        !isDangle &&
        !isFalling &&
        !pet.isAirborne &&
        smartUI.music.beatEnabled &&
        smartUI.music.visible &&
        smartUI.music.status === 'Playing' &&
        pet.dizzyRecoverTimer <= 0;
      const beatSquish = singleBeatActive ? Math.abs(Math.sin(elapsed * 2.8)) * singleMotion.beatSquish : 0;
      const beatRigidSway = singleBeatActive ? Math.sin(elapsed * 2.8) * singleMotion.beatSwayRad : 0;
      const bodyScaleY = clamp(1.0 + breathWave * breathAmp + pet.bodySquash + patSquish + beatSquish, 0.76, 1.22);
      const bodyScaleX = clamp(1.0 / Math.sqrt(bodyScaleY), 0.84, 1.24);

      const effectiveRigType =
        activeChar.rigType === 3
          ? isParametricRig
            ? 3
            : activeChar.eyes || activeChar.cheeks
              ? 2
              : 0
          : activeChar.rigType;
      gl.uniform2f(uniforms.resolution, vp.viewW, vp.viewH);
      gl.uniform1f(uniforms.scale, s);
      gl.uniform1i(uniforms.rigType, effectiveRigType);
      gl.uniform1i(uniforms.layerMode, 0);
      if (activeChar.eyes) {
        const sitEyeDx = isParametricRig && isSitting
          ? activeChar.parametricRig.face.sitCenterX - activeChar.parametricRig.face.centerX
          : 0;
        const sitEyeDy = isParametricRig && isSitting
          ? activeChar.parametricRig.face.sitCenterY - activeChar.parametricRig.face.centerY
          : 0;
        gl.uniform2f(uniforms.eyeL, activeChar.eyes.leftX + sitEyeDx, activeChar.eyes.leftY + sitEyeDy);
        gl.uniform2f(uniforms.eyeR, activeChar.eyes.rightX + sitEyeDx, activeChar.eyes.rightY + sitEyeDy);
        gl.uniform1f(uniforms.eyeRad, activeChar.eyes.radius || 18);
      } else {
        gl.uniform2f(uniforms.eyeL, 204, 183);
        gl.uniform2f(uniforms.eyeR, 277, 179);
        gl.uniform1f(uniforms.eyeRad, 0);
      }
      gl.uniform1f(uniforms.time, elapsed % (Math.PI * 400));

      function uploadParametricUniforms(renderMode) {
        if (!isParametricRig) return;
        const rig = activeChar.parametricRig;
        const f = rig.features;
        gl.uniform4f(
          uniforms.rigFlagsA,
          f.headTurn ? 1 : 0,
          f.headTilt ? 1 : 0,
          f.hairSway ? 1 : 0,
          f.skirtFlutter ? 1 : 0
        );
        gl.uniform4f(
          uniforms.rigFlagsB,
          f.sitLegSwing ? 1 : 0,
          f.lowArmSwing ? 1 : 0,
          f.lowLegKick ? 1 : 0,
          f.highClothPull ? 1 : 0
        );
        gl.uniform4f(
          uniforms.rigFlagsC,
          f.highArmSwing ? 1 : 0,
          f.highLegSwing ? 1 : 0,
          f.highHairSway ? 1 : 0,
          f.highDizzySpin ? 1 : 0
        );
        gl.uniform4f(uniforms.rigFlagsD, f.fallMotion ? 1 : 0, 0, 0, 0);

        const cDef =
          activeChar.cheeks &&
          (renderMode === 2 && activeChar.cheeks.sitting
            ? activeChar.cheeks.sitting
            : activeChar.cheeks.standing || activeChar.cheeks.sitting);
        if (cDef) {
          gl.uniform4f(uniforms.pCheekPair, cDef.leftX, cDef.y, cDef.rightX, cDef.y);
        } else {
          gl.uniform4f(uniforms.pCheekPair, 0, 0, 0, 0);
        }

        if (renderMode === 4) {
          const dh = rig.danglingHigh;
          gl.uniform4f(uniforms.pFace, dh.headCenterX, dh.headCenterY, dh.bodyCenterX, dh.bodyCenterY);
          gl.uniform4f(uniforms.pNeck, dh.clothConeY, dh.clothConeLeft, dh.clothConeRight, dh.highFeetY);
          gl.uniform4f(uniforms.pHair, dh.hairMaxX, dh.hairTopY, dh.hairBottomY, rig.hair.amp);
          gl.uniform4f(uniforms.pHair2, dh.collarProtectX, dh.collarProtectY, 0, 0);
          gl.uniform4f(uniforms.pBody, dh.legTopY, dh.legPivotY, 0, 0);
          gl.uniform4f(uniforms.pLegsA, dh.legLeftMinX, dh.legLeftPivotX, dh.legSplitX, dh.legRightPivotX);
          gl.uniform4f(uniforms.pLegsB, dh.legRightMaxX, 0, 0, 0);
          gl.uniform4f(uniforms.pArms, dh.armLeftPivotX, dh.armLeftPivotY, dh.armRightPivotX, dh.armRightPivotY);
          gl.uniform4f(uniforms.pDizzy, dh.dizzyLeftX, dh.dizzyLeftY, dh.dizzyRightX, dh.dizzyRightY);
          gl.uniform4f(uniforms.pDizzy2, dh.dizzyRadius, dh.mouthX, dh.mouthY, 0);
        } else if (renderMode === 1) {
          const d = rig.dangling;
          gl.uniform4f(uniforms.pFace, d.headCenterX, d.headCenterY, d.torsoY, rig.body.centerX);
          gl.uniform4f(uniforms.pNeck, rig.face.neckPivotY, d.torsoY, d.hairTopY, d.hairBottomY);
          gl.uniform4f(uniforms.pHair, rig.hair.centerX, rig.hair.innerHalfWidth, rig.hair.outerHalfWidth, rig.hair.amp);
          gl.uniform4f(uniforms.pHair2, rig.body.skirtTopY, rig.body.skirtBottomY, rig.body.skirtAmp, rig.face.neckBandHalf);
          gl.uniform4f(uniforms.pBody, d.legTopY, d.legPivotY, d.armLeftSplitX, d.armRightSplitX);
          gl.uniform4f(uniforms.pLegsA, d.legLeftMinX, d.legLeftPivotX, d.legSplitX, d.legRightPivotX);
          gl.uniform4f(uniforms.pLegsB, d.legRightMaxX, 0, 0, 0);
          gl.uniform4f(uniforms.pArms, d.armLeftPivotX, d.armLeftPivotY, d.armRightPivotX, d.armRightPivotY);
        } else if (renderMode === 5) {
          const fl = rig.falling;
          gl.uniform4f(uniforms.pFace, fl.pivotX, fl.pivotY, rig.body.centerX, rig.face.centerY);
          gl.uniform4f(uniforms.pNeck, fl.hairTopY, fl.hairBottomY, fl.skirtTopY, fl.skirtBottomY);
          gl.uniform4f(uniforms.pHair, rig.hair.centerX, rig.hair.innerHalfWidth, rig.hair.outerHalfWidth, rig.hair.amp);
          gl.uniform4f(uniforms.pHair2, rig.body.skirtAmp, 0, 0, 0);
          gl.uniform4f(uniforms.pBody, fl.legTopY, fl.legPivotY, 0, 0);
          gl.uniform4f(uniforms.pLegsA, fl.legLeftMinX, fl.legLeftPivotX, fl.legSplitX, fl.legRightPivotX);
          gl.uniform4f(uniforms.pLegsB, fl.legRightMaxX, 0, 0, 0);
          gl.uniform4f(uniforms.pArms, fl.armLeftPivotX, fl.armLeftPivotY, fl.armRightPivotX, fl.armRightPivotY);
          gl.uniform4f(uniforms.pArms2, fl.armLeftMinX, fl.armLeftMaxX, fl.armLeftMinY, fl.armLeftMaxY);
          gl.uniform4f(uniforms.pExtraA, fl.armRightMinX, fl.armRightMaxX, fl.armRightMinY, fl.armRightMaxY);
        } else if (renderMode === 2) {
          const sit = rig.sitting;
          gl.uniform4f(uniforms.pFace, rig.face.sitCenterX, rig.face.sitCenterY, rig.face.radiusX, rig.face.radiusY);
          gl.uniform4f(uniforms.pNeck, rig.face.sitNeckPivotX, rig.face.sitNeckPivotY, rig.face.neckBandHalf, rig.body.chestY);
          gl.uniform4f(uniforms.pHair, rig.hair.centerX, rig.hair.innerHalfWidth, rig.hair.outerHalfWidth, rig.hair.topY);
          gl.uniform4f(uniforms.pHair2, rig.hair.sitBottomY, rig.hair.amp, rig.body.skirtTopY, rig.body.skirtBottomY);
          gl.uniform4f(uniforms.pBody, rig.body.centerX, rig.body.skirtAmp, sit.seatY, sit.kneeY);
          gl.uniform4f(uniforms.pLegsA, sit.legLeftMinX, sit.legLeftPivotX, sit.legSplitX, sit.legRightPivotX);
          gl.uniform4f(uniforms.pLegsB, sit.legRightMaxX, 0, 0, 0);
        } else {
          gl.uniform4f(uniforms.pFace, rig.face.centerX, rig.face.centerY, rig.face.radiusX, rig.face.radiusY);
          gl.uniform4f(uniforms.pNeck, rig.face.neckPivotX, rig.face.neckPivotY, rig.face.neckBandHalf, rig.body.chestY);
          gl.uniform4f(uniforms.pHair, rig.hair.centerX, rig.hair.innerHalfWidth, rig.hair.outerHalfWidth, rig.hair.topY);
          gl.uniform4f(uniforms.pHair2, rig.hair.standBottomY, rig.hair.amp, rig.body.skirtTopY, rig.body.skirtBottomY);
          gl.uniform4f(uniforms.pBody, rig.body.centerX, rig.body.skirtAmp, 0, 0);
        }
      }

      gl.uniform1f(uniforms.breath, breathWave);
      gl.uniform1f(uniforms.bodyScaleX, bodyScaleX);
      gl.uniform1f(uniforms.bodyScaleY, bodyScaleY);
      gl.uniform1f(uniforms.bodyLean, pet.bodyLean);
      gl.uniform1f(uniforms.headTilt, pet.headTilt);
      gl.uniform1f(uniforms.headBounceY, pet.headBounceY + headBreathWave * -2.0);
      gl.uniform1f(uniforms.lookX, pet.lookX);
      gl.uniform1f(uniforms.lookY, pet.lookY);
      gl.uniform2f(uniforms.hairVec, pet.hairSway, pet.hairFloat);
      gl.uniform2f(uniforms.coatVec, pet.coatSway, pet.coatFloat);
      const rigidTilt =
        pet.isAirborne && !isDangle
          ? clamp(pet.vx * 0.0004, -0.18, 0.18)
          : !isFullLive2D && !isDangle && !isFalling
            ? beatRigidSway
            : 0;
      gl.uniform1f(uniforms.airTilt, rigidTilt);

      gl.uniform1f(uniforms.legPhase, pet.legPhase);
      gl.uniform1f(uniforms.legAmp, pet.legAmp);
      gl.uniform1f(uniforms.sitSeatY, (activeChar.anchors && activeChar.anchors.sitSeatY) || SIT_SEAT_Y);

      const canCheek = Boolean(activeChar.capabilities.cheekPinch);
      gl.uniform2f(uniforms.cheekOrigin, pet.cheekOriginX, pet.cheekOriginY);
      gl.uniform2f(uniforms.cheekPull, canCheek ? pet.cheekPullX : 0, canCheek ? pet.cheekPullY : 0);
      gl.uniform1f(uniforms.cheekBlush, canCheek ? pet.cheekBlush : 0);
      gl.uniform1f(uniforms.patBlush, pet.patBlush);

      const hasBlinkTex = isSitting ? activeChar.capabilities.sittingBlink : activeChar.capabilities.blink;
      const hasHappyTex = isSitting ? activeChar.capabilities.sittingHappy : activeChar.capabilities.happy;
      gl.uniform1f(uniforms.blink, hasBlinkTex ? pet.blinkAmount : 0);
      gl.uniform1f(uniforms.happy, hasHappyTex ? pet.happyBlend : 0);

      if (isDangle) {
        const dScaleY = clamp(1.0 + pet.dangleSquash, 0.82, 1.18);
        const dScaleX = clamp(1.0 / Math.sqrt(dScaleY), 0.86, 1.18);
        const useLayeredHighHead = Boolean(
          pet.isHighLift &&
          activeChar.layeredReady &&
          activeChar.layeredReady.highHead &&
          textures.danglingHighBody &&
          textures.danglingHighHead
        );
        const useLayeredHigh = Boolean(
          pet.isHighLift &&
          activeChar.layeredReady &&
          activeChar.layeredReady.high &&
          textures.danglingHighBody
        );
        const useLayeredLow = Boolean(
          !pet.isHighLift &&
          activeChar.layeredReady &&
          activeChar.layeredReady.low &&
          textures.danglingBody
        );
        const useLayered = useLayeredHigh || useLayeredLow;
        const tex = pet.isHighLift
          ? (useLayeredHigh ? textures.danglingHighBody : textures.danglingHigh)
          : (useLayeredLow ? textures.danglingBody : textures.dangling);
        const mode = pet.isHighLift ? 4 : 1;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(uniforms.texBase, 0);
        gl.uniform1i(uniforms.mode, mode);
        uploadParametricUniforms(mode);
        gl.uniform1i(uniforms.layerMode, useLayeredHighHead ? 5 : useLayered ? 1 : 0);
        gl.uniform2f(uniforms.anchor, pet.pinchX + pet.poseSlideX, pet.pinchY + pet.poseSlideY);
        const feetA = anchors.getFeetAnchor();
        gl.uniform2f(uniforms.standAnchor, feetA.x, feetA.y);
        gl.uniform1f(uniforms.dangleAngle, pet.dangleAngle);
        gl.uniform1f(uniforms.whipBend, isFullLive2D ? pet.whipBend : 0);
        gl.uniform2f(uniforms.dangleScale, dScaleX, dScaleY);
        gl.uniform2f(uniforms.clothPull, isFullLive2D ? pet.clothPullX : 0, isFullLive2D ? pet.clothPullY : 0);
        const activePinch = pet.isHighLift ? anchors.getHighPinchAnchor() : anchors.getPinchAnchor();
        gl.uniform2f(uniforms.pinchAnchor, activePinch.x, activePinch.y);
        gl.uniform1f(uniforms.dizzySpin, isFullLive2D ? pet.dizzySpin : 0);
        const dragMoveFactor = clamp(Math.hypot(pet.dragVxSmooth, pet.dragVySmooth) / 700, 0, 1);
        const liftFluster = pet.isHighLift
          ? clamp(0.18 + pet.dizzyEnergy * 0.65 + dragMoveFactor * 0.25, 0, 1)
          : clamp(0.30 + dragMoveFactor * 0.70, 0, 1);
        gl.uniform1f(uniforms.patBlush, liftFluster);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);

        if (useLayered) {
          if (useLayeredHighHead) {
            gl.bindTexture(gl.TEXTURE_2D, textures.danglingHighHead);
            gl.uniform1i(uniforms.layerMode, 4);
            gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
          }
          if (pet.isHighLift && textures.danglingHighMask) {
            gl.bindTexture(gl.TEXTURE_2D, textures.danglingHighMask);
            gl.uniform1i(uniforms.layerMode, 6);
            gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
          }
          const armLTex = pet.isHighLift ? textures.danglingHighArmL : textures.danglingArmL;
          const armRTex = pet.isHighLift ? textures.danglingHighArmR : textures.danglingArmR;
          if (armLTex) {
            gl.bindTexture(gl.TEXTURE_2D, armLTex);
            gl.uniform1i(uniforms.layerMode, 2);
            gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
          }
          if (armRTex) {
            gl.bindTexture(gl.TEXTURE_2D, armRTex);
            gl.uniform1i(uniforms.layerMode, 3);
            gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
          }
          gl.uniform1i(uniforms.layerMode, 0);
        }
      } else if (isFalling) {
        const speedStretch = clamp(Math.max(0, pet.vy) / 5200, 0, 0.05);
        const fScaleY = clamp(1.0 + pet.dangleSquash + speedStretch, 0.84, 1.18);
        const fScaleX = clamp(1.0 / Math.sqrt(fScaleY), 0.86, 1.18);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, textures.falling);
        gl.uniform1i(uniforms.texBase, 0);
        gl.uniform1i(uniforms.mode, 5);
        uploadParametricUniforms(5);
        gl.uniform2f(uniforms.anchor, pet.x, pet.y);
        const fallAnchor = isPrecisionRig
          ? { x: FALL_ANCHOR_X, y: FALL_ANCHOR_Y }
          : anchors.getFallAnchor
            ? anchors.getFallAnchor()
            : anchors.getFeetAnchor();
        gl.uniform2f(uniforms.standAnchor, fallAnchor.x, fallAnchor.y);
        gl.uniform1f(uniforms.dangleAngle, pet.fallTilt);
        gl.uniform1f(uniforms.whipBend, 0);
        gl.uniform2f(uniforms.dangleScale, fScaleX, fScaleY);
        gl.uniform2f(
          uniforms.clothPull,
          isFullLive2D ? pet.fallWind : 0,
          isFullLive2D ? clamp(pet.vx * 0.015, -4, 4) : 0
        );
        gl.uniform1f(uniforms.dizzySpin, 0);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      } else {
        const texBase = isSitting ? textures.sitting : textures.idle;
        const texBlink = isSitting ? textures.sittingBlink : textures.blink;
        const texHappy = isSitting ? textures.sittingHappy : textures.happy;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texBase);
        gl.uniform1i(uniforms.texBase, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texBlink);
        gl.uniform1i(uniforms.texBlink, 1);

        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, texHappy);
        gl.uniform1i(uniforms.texHappy, 2);

        const a = activeChar.anchors;
        const saX = isSitting
          ? (a && typeof a.sitAnchorX === 'number' ? a.sitAnchorX : SIT_ANCHOR_X)
          : (a && typeof a.feetX === 'number' ? a.feetX : FEET_X);
        const saY = isSitting
          ? (a && typeof a.sitAnchorY === 'number' ? a.sitAnchorY : SIT_ANCHOR_Y)
          : (a && typeof a.feetY === 'number' ? a.feetY : FEET_Y);
        const renderMode = isSitting ? 2 : 0;
        gl.uniform2f(uniforms.anchor, pet.x, pet.y);
        gl.uniform2f(uniforms.standAnchor, saX, saY);
        gl.uniform1i(uniforms.mode, renderMode);
        uploadParametricUniforms(renderMode);
        gl.uniform1f(uniforms.dangleAngle, 0);
        gl.uniform1f(uniforms.whipBend, 0);
        gl.uniform2f(uniforms.dangleScale, 1.0, 1.0);
        gl.uniform2f(uniforms.clothPull, 0, 0);
        gl.uniform1f(uniforms.dizzySpin, 0);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      }

      gl.bindVertexArray(null);
    }

    function resize(viewW, viewH, dpr) {
      const pw = Math.round(viewW * dpr);
      const ph = Math.round(viewH * dpr);

      if (shadowCanvas) {
        shadowCanvas.width = pw;
        shadowCanvas.height = ph;
        shadowCanvas.style.width = `${viewW}px`;
        shadowCanvas.style.height = `${viewH}px`;
      }
      lastShadowKey = '';

      if (glCanvas) {
        glCanvas.width = pw;
        glCanvas.height = ph;
        glCanvas.style.width = `${viewW}px`;
        glCanvas.style.height = `${viewH}px`;
      }
      if (gl && !glContextLost && !gl.isContextLost()) {
        gl.viewport(0, 0, pw, ph);
      }

      if (fxCanvas) {
        fxCanvas.width = pw;
        fxCanvas.height = ph;
        fxCanvas.style.width = `${viewW}px`;
        fxCanvas.style.height = `${viewH}px`;
      }
    }

    function clearCanvasesForHidden() {
      try {
        if (shadowCtx && shadowCanvas) shadowCtx.clearRect(0, 0, shadowCanvas.width, shadowCanvas.height);
        if (gl && !glContextLost && !gl.isContextLost()) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        if (fxCtx && fxCanvas) fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
      } catch (_) {}
    }

    function handleContextLost() {
      glContextLost = true;
      glPipelineReady = false;
      assetsReady = false;
      ++loadGeneration;
      program = null;
      uniforms = null;
      vao = null;
      vbo = null;
      ebo = null;
      clearTextureRefs(false);
      lastShadowKey = '';
      if (shadowCtx) {
        const vp = getViewport();
        shadowCtx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);
        shadowCtx.clearRect(0, 0, vp.viewW, vp.viewH);
      }
    }

    function handleContextRestored() {
      glContextLost = false;
      if (!initPipeline()) {
        return false;
      }
      const vp = getViewport();
      const pw = Math.max(1, glCanvas.width || Math.round(vp.viewW * vp.dpr));
      const ph = Math.max(1, glCanvas.height || Math.round(vp.viewH * vp.dpr));
      gl.viewport(0, 0, pw, ph);
      lastShadowKey = '';
      return true;
    }

    function updateCurrentPackDialogues(dlg) {
      if (currentPackInput && typeof currentPackInput === 'object') {
        currentPackInput = {
          ...currentPackInput,
          dialogues: dlg,
          hasCustomDialogues: Boolean(dlg),
        };
      }
    }

    return {
      isSupported: () => Boolean(gl),
      initPipeline,
      clearTextureRefs,
      buildDefaultLegacyPack,
      loadCharacterPack,
      renderShadow,
      renderWebGL,
      resize,
      clearCanvasesForHidden,
      invalidateShadowCache: () => {
        lastShadowKey = '';
      },
      handleContextLost,
      handleContextRestored,
      updateCurrentPackDialogues,
      getAlphaMaps: () => alphaMaps,
      getContexts: () => ({ gl, shadowCtx, fxCtx }),
      getStatus: () => ({
        assetsReady,
        glPipelineReady,
        glContextLost,
        currentPackInput,
      }),
    };
  }

  const api = {
    SPRITE_CONSTANTS,
    PACK_IMAGE_KEYS,
    SINGLE_IMAGE_MOTION_PROFILES,
    getSingleImageMotionProfile,
    buildMeshGeometry,
    measureSpriteOpaqueBounds,
    resolveCharacterRigMetadata,
    createWebGLStage,
  };

  root.ChibiWebGLStage = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
