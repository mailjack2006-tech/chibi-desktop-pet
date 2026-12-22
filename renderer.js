(() => {
  'use strict';

  const petAPI = window.petAPI || null;

  // Sprite geometry constants (512x512 verified aligned PNGs)
  const SPRITE_SIZE = 512;
  const FEET_X = 256;
  const FEET_Y = 490;
  const SIT_ANCHOR_X = 256;
  const SIT_ANCHOR_Y = 486;
  const SIT_SEAT_Y = 364; // Exact row of resting palms & hips in 512x512 sitting.png
  const PINCH_X = 256;
  const PINCH_Y = 76;
  const HIGH_PINCH_X = 348; // Exact pointy cloth peak on back of jacket in dangling_high.png
  const HIGH_PINCH_Y = 171;
  const HIGH_FEET_X = 338;
  const HIGH_FEET_Y = 466;
  const FALL_ANCHOR_X = 256; // Exact aligned bottom-shoe baseline in falling.png
  const FALL_ANCHOR_Y = 485;
  const FALL_HEAD_X = 236;   // Exact eye-midpoint head center in falling.png
  const FALL_HEAD_Y = 177;

  // Dense continuous GPU Live2D mesh resolution (36 x 48 = 3,456 smooth triangles)
  const MESH_COLS = 36;
  const MESH_ROWS = 48;

  const glCanvas = document.getElementById('pet-gl');
  const fxCanvas = document.getElementById('pet-fx');
  const fxCtx = fxCanvas.getContext('2d', { alpha: true });

  const gl = glCanvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: true,
    preserveDrawingBuffer: false,
  });

  if (!gl) {
    console.error('[ChibiPet] WebGL2 is required but unavailable.');
    return;
  }

  let viewW = window.innerWidth || 1280;
  let viewH = window.innerHeight || 720;
  let taskbarTopY = viewH; // Exact top edge of Windows taskbar in CSS px
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // =========================================================================
  // WebGL2 Continuous Live2D Warp-Mesh Shader Pipeline
  // Modes:
  //   u_mode == 0 : Standing Live2D rig (feet locked on taskbar top)
  //   u_mode == 1 : Low-lift dangling pendulum (pinched upright at head/collar, < 1/5 screen)
  //   u_mode == 2 : Sitting on Windows taskbar edge (legs dangling over taskbar!)
  //   u_mode == 4 : High-lift back-pinched limp droop (pinched at jacket back peak, > 1/5 screen)
  //   u_mode == 5 : Mid-air free-fall parachute drop (upward-blown hair, coat-tails, flailing limbs!)
  // =========================================================================
  const program = window.ChibiShaders.createProgram(gl);
  const uniforms = {
    resolution: gl.getUniformLocation(program, 'u_resolution'),
    anchor: gl.getUniformLocation(program, 'u_anchor'),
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
    alpha: gl.getUniformLocation(program, 'u_alpha'),
  };

  // Build continuous 36 x 48 triangle mesh VAO
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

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

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

  const aUvLoc = gl.getAttribLocation(program, 'a_uv');
  gl.enableVertexAttribArray(aUvLoc);
  gl.vertexAttribPointer(aUvLoc, 2, gl.FLOAT, false, 0, 0);

  const ebo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  const textures = {};
  const alphaMaps = { standing: null, sitting: null, falling: null, dangling: null, danglingHigh: null };
  let assetsReady = false;
  let loadGeneration = 0;

  const activeChar = {
    id: '',
    name: '',
    rigProfile: 'generic',
    rigType: 0, // 1 = precision_9pose, 2 = custom_calibrated, 0 = generic
    autoAlign: true,
    autoTopY: 42,
    anchors: {
      feetX: FEET_X,
      feetY: FEET_Y,
      sitAnchorX: SIT_ANCHOR_X,
      sitAnchorY: SIT_ANCHOR_Y,
      sitSeatY: SIT_SEAT_Y,
      pinchX: PINCH_X,
      pinchY: PINCH_Y,
      highPinchX: HIGH_PINCH_X,
      highPinchY: HIGH_PINCH_Y,
      highFeetX: HIGH_FEET_X,
      highFeetY: HIGH_FEET_Y,
    },
    eyes: null,
    capabilities: {
      blink: false,
      happy: false,
      sitting: false,
      dangling: false,
      danglingHigh: false,
      falling: false,
      cheekPinch: false,
    },
    headRegion: { minX: 96, maxX: 416, minY: 20, maxY: 210 },
    cheeks: null,
  };

  function uploadTexture(img) {
    const tex = gl.createTexture();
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

  let alphaScratchCanvas = null;
  let alphaScratchCtx = null;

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
    const off = document.createElement('canvas');
    off.width = iw;
    off.height = ih;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, iw, ih);
    ctx.drawImage(img, 0, 0, iw, ih);
    const data = ctx.getImageData(0, 0, iw, ih).data;
    let minX = iw;
    let minY = ih;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < ih; y++) {
      for (let x = 0; x < iw; x++) {
        if (data[(y * iw + x) * 4 + 3] > 16) {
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
    return { iw, ih, minX, minY, maxX, maxY };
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

  function measureTopOpaqueY(alphaData) {
    if (!alphaData) return 42;
    for (let y = 0; y < SPRITE_SIZE; y++) {
      const row = y * SPRITE_SIZE;
      for (let x = 0; x < SPRITE_SIZE; x += 2) {
        if (alphaData[row + x] > 24) {
          return y;
        }
      }
    }
    return 42;
  }

  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(new Error(`Failed to load ${src}: ${err}`));
      img.src = src;
    });
  }

  function unloadCharacterPack() {
    loadGeneration++;
    const oldTexSet = new Set(Object.values(textures).filter(Boolean));
    for (const k of Object.keys(textures)) delete textures[k];
    for (const oldT of oldTexSet) {
      try { gl.deleteTexture(oldT); } catch (_) {}
    }
    alphaMaps.standing = null;
    alphaMaps.sitting = null;
    alphaMaps.falling = null;
    alphaMaps.dangling = null;
    alphaMaps.danglingHigh = null;
    activeChar.id = '';
    activeChar.name = '';
    activeChar.rigProfile = 'generic';
    activeChar.rigType = 0;
    activeChar.eyes = null;
    activeChar.cheeks = null;
    activeChar.capabilities = {
      blink: false, happy: false, sitting: false, dangling: false, danglingHigh: false, falling: false, cheekPinch: false,
    };
    assetsReady = false;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (petAPI && petAPI.setIgnoreMouse) petAPI.setIgnoreMouse(true);
  }

  async function loadCharacterPack(packInput, isHotSwap = false) {
    if (!packInput || !packInput.files || !packInput.files.idle) {
      unloadCharacterPack();
      return;
    }
    const pack = packInput;
    const myGen = ++loadGeneration;
    const keys = [
      'idle',
      'blink',
      'happy',
      'dangling',
      'danglingHigh',
      'danglingHighBody',
      'danglingHighArmL',
      'danglingHighArmR',
      'falling',
      'sitting',
      'sittingBlink',
      'sittingHappy',
    ];

    const loadedImgs = {};
    await Promise.all(
      keys.map(async (k) => {
        const src = pack.files[k];
        if (!src) return;
        try {
          loadedImgs[k] = await loadImageElement(src);
        } catch (err) {
          if (k === 'idle') throw err;
        }
      })
    );

    if (myGen !== loadGeneration || !loadedImgs.idle) return;

    const doAutoAlign = Boolean(pack.autoAlign);
    const prepared = {};
    let idleBox = null;

    if (doAutoAlign) {
      const resIdle = normalizeImageTo512(loadedImgs.idle, null);
      prepared.idle = resIdle.canvas;
      idleBox = resIdle.box;
      for (const k of keys) {
        if (k === 'idle' || !loadedImgs[k]) continue;
        // Share exact idle bounding box for blink/happy expressions so facial alignment has zero jitter!
        const shared = k === 'blink' || k === 'happy' ? idleBox : null;
        prepared[k] = normalizeImageTo512(loadedImgs[k], shared).canvas;
      }
    } else {
      for (const k of keys) {
        if (loadedImgs[k]) prepared[k] = loadedImgs[k];
      }
    }

    // Safely delete old GPU textures before replacing
    const oldTexSet = new Set(Object.values(textures).filter(Boolean));
    const nextTex = {};
    nextTex.idle = uploadTexture(prepared.idle);
    nextTex.blink = prepared.blink ? uploadTexture(prepared.blink) : nextTex.idle;
    nextTex.happy = prepared.happy ? uploadTexture(prepared.happy) : nextTex.idle;
    nextTex.dangling = prepared.dangling ? uploadTexture(prepared.dangling) : nextTex.idle;
    nextTex.danglingHigh = prepared.danglingHigh ? uploadTexture(prepared.danglingHigh) : nextTex.dangling;
    nextTex.danglingHighBody = prepared.danglingHighBody ? uploadTexture(prepared.danglingHighBody) : null;
    nextTex.danglingHighArmL = prepared.danglingHighArmL ? uploadTexture(prepared.danglingHighArmL) : null;
    nextTex.danglingHighArmR = prepared.danglingHighArmR ? uploadTexture(prepared.danglingHighArmR) : null;
    nextTex.falling = prepared.falling ? uploadTexture(prepared.falling) : nextTex.dangling;
    nextTex.sitting = prepared.sitting ? uploadTexture(prepared.sitting) : nextTex.idle;
    nextTex.sittingBlink = prepared.sittingBlink ? uploadTexture(prepared.sittingBlink) : nextTex.sitting;
    nextTex.sittingHappy = prepared.sittingHappy ? uploadTexture(prepared.sittingHappy) : nextTex.sitting;

    for (const k of keys) {
      textures[k] = nextTex[k];
    }
    for (const oldT of oldTexSet) {
      try {
        gl.deleteTexture(oldT);
      } catch (_) {}
    }

    alphaMaps.standing = buildAlphaMap(prepared.idle);
    alphaMaps.sitting = prepared.sitting ? buildAlphaMap(prepared.sitting) : alphaMaps.standing;
    alphaMaps.falling = prepared.falling ? buildAlphaMap(prepared.falling) : alphaMaps.standing;
    alphaMaps.dangling = prepared.dangling ? buildAlphaMap(prepared.dangling) : alphaMaps.standing;
    alphaMaps.danglingHigh = prepared.danglingHigh ? buildAlphaMap(prepared.danglingHigh) : alphaMaps.dangling;

    activeChar.id = pack.id || 'custom_character';
    activeChar.name = pack.name || activeChar.id;
    activeChar.rigProfile =
      pack.rigProfile === 'precision_9pose'
        ? 'precision_9pose'
        : pack.rigProfile === 'custom_calibrated' || pack.eyes
          ? 'custom_calibrated'
          : 'generic';
    activeChar.rigType =
      activeChar.rigProfile === 'precision_9pose' ? 1 : activeChar.rigProfile === 'custom_calibrated' ? 2 : 0;
    activeChar.autoAlign = doAutoAlign;
    activeChar.autoTopY = measureTopOpaqueY(alphaMaps.standing);
    activeChar.anchors = {
      feetX: (pack.anchors && pack.anchors.feetX) || FEET_X,
      feetY: (pack.anchors && pack.anchors.feetY) || FEET_Y,
      sitAnchorX: (pack.anchors && pack.anchors.sitAnchorX) || SIT_ANCHOR_X,
      sitAnchorY: (pack.anchors && pack.anchors.sitAnchorY) || SIT_ANCHOR_Y,
      sitSeatY: (pack.anchors && pack.anchors.sitSeatY) || SIT_SEAT_Y,
      pinchX: (pack.anchors && pack.anchors.pinchX) || PINCH_X,
      pinchY: (pack.anchors && pack.anchors.pinchY) || PINCH_Y,
      highPinchX: (pack.anchors && pack.anchors.highPinchX) || HIGH_PINCH_X,
      highPinchY: (pack.anchors && pack.anchors.highPinchY) || HIGH_PINCH_Y,
      highFeetX: (pack.anchors && pack.anchors.highFeetX) || HIGH_FEET_X,
      highFeetY: (pack.anchors && pack.anchors.highFeetY) || HIGH_FEET_Y,
    };
    activeChar.eyes = pack.eyes || null;
    activeChar.capabilities = {
      blink: Boolean(prepared.blink),
      happy: Boolean(prepared.happy),
      sitting: Boolean(prepared.sitting),
      dangling: Boolean(prepared.dangling),
      danglingHigh: Boolean(prepared.danglingHigh),
      falling: Boolean(prepared.falling),
      cheekPinch: Boolean(pack.cheeks && (activeChar.rigType === 1 || activeChar.rigType === 2)),
    };
    activeChar.headRegion = pack.headRegion || { minX: 96, maxX: 416, minY: 20, maxY: 210 };
    activeChar.cheeks = pack.cheeks || null;
    if (dialogueCtrl) {
      dialogueCtrl.setDialogues(pack.dialogues || null);
    }

    if (!activeChar.capabilities.sitting && pet.posture === 'sitting') {
      pet.posture = 'standing';
      pet.pendingPosture = null;
      pet.postureSwapTimer = 0;
      pet.y = getGroundY();
    }

    assetsReady = true;

    if (isHotSwap) {
      pet.isDragging = false;
      pet.isPinchingCheek = false;
      pet.isHighLift = false;
      pet.targetHighLift = false;
      pet.isFallingFromDrag = false;
      pet.isAirborne = false;
      pet.y = getRestY();
      pet.bodySquash = -0.11;
      pet.bodySquashVel = 2.0;
      pet.headBounceVel = -65;
      pet.toastText = `已切換角色：${activeChar.name}`;
      pet.toastDuration = 2.2;
      pet.toastTimer = 2.2;
      spawnParticles(pet.x, pet.y - pet.displaySize * 0.72, 12, 'mixed');
    }
  }

  // =========================================================================
  // Live2D Physics, Sitting Leg-Swing, Cheek Pinching & Interactions State
  // =========================================================================
  const pet = {
    mode: 'live2d', // 'live2d' | 'quiet'
    posture: 'standing', // 'standing' | 'sitting'
    pendingPosture: null, // 2-stage anticipation crouch/pop transition target
    postureSwapTimer: 0,
    sizeKey: 'medium',
    displaySize: 256,
    sfxEnabled: false,
    clickThroughLock: false,
    isHidden: false,
    toastText: '',
    toastTimer: 0,
    toastDuration: 2.8,

    // World anchor on taskbar
    x: viewW * 0.78,
    y: viewH - 1,
    vx: 0,
    vy: 0,
    isAirborne: false,
    isFallingFromDrag: false,

    // Auto-sit timer (sits down naturally after resting quietly for ~18s)
    autoSitTimer: 18.0,

    // Sitting alternating leg-swing physics + autonomous playful kick bursts
    legPhase: 0,
    legSpeed: 2.55,
    legAmp: 0.115, // ~6.6° playful swing
    sitKickCooldown: 11.0,
    sitKickBurstTimer: 0,
    dragStartPosture: 'standing',

    // Live2D continuous spring parameters
    lookX: 0,
    lookY: 0,
    lookVx: 0,
    lookVy: 0,
    headTilt: 0,
    headTiltVel: 0,
    headBounceY: 0,
    headBounceVel: 0,
    bodySquash: 0,
    bodySquashVel: 0,
    // Independent 2D Hair & 2D Coat-Tail secondary physics (horizontal sway + vertical float!)
    hairSway: 0,
    hairSwayVel: 0,
    hairFloat: 0,
    hairFloatVel: 0,
    coatSway: 0,
    coatSwayVel: 0,
    coatFloat: 0,
    coatFloatVel: 0,
    bodyLean: 0,

    // Autonomous subtle idle curiosity
    idleActionTimer: 3.4,
    idleTargetTilt: 0,
    idleTargetLookX: 0,
    idleTargetLookY: 0,

    // Smooth blinking & happy crossfade
    blinkWait: 3.0,
    blinkPhase: 'open',
    blinkPhaseTime: 0,
    blinkAmount: 0,
    doubleBlinkPending: false,
    doubleBlinkGap: 0,
    happyTimer: 0,
    happyBlend: 0,
    reliefBlinkTimer: 0,

    // Head-patting nuzzle & rosy blush interaction
    patEnergy: 0,
    patTimer: 0,
    patBlush: 0,
    patHeartCooldown: 0,
    lastPatX: null,

    // Q-Bounce Mochi Cheek-Pinch physics!
    isPinchingCheek: false,
    cheekDownOnCheek: false,
    cheekOriginX: 193,
    cheekOriginY: 206,
    cheekSide: -1, // -1 viewer-left cheek, +1 viewer-right cheek
    cheekPullX: 0,
    cheekPullY: 0,
    cheekPullVx: 0,
    cheekPullVy: 0,
    cheekBlush: 0,
    cheekHoldTime: 0,
    cheekSparkleCooldown: 0,
    poutTimer: 0, // cute indignant head-shake + 💢 after over-pinching
    recentPinches: [],

    // Click / double-click detection
    lastClickTime: 0,
    lastClickPetX: 0,
    lastClickPetY: 0,

    // Picked-up / dangling pinch-point pendulum & zero-ghost head-continuous swap state
    pointerDown: false,
    pointerId: null,
    isDragging: false,
    isHighLift: false,       // currently displayed lift pose (false=low upright, true=high back-lifted)
    targetHighLift: false,   // desired lift pose from altitude threshold
    swapPreTimer: 0,         // brief 65ms anticipation squish before crisp 1-frame pose swap
    poseSlideX: 0,           // compensates head offset at swap moment & smoothly glides grip to new pinch!
    poseSlideY: 0,
    dangleSquash: 0,         // elastic squash/stretch spring for pickup & low<->high pose pop
    dangleSquashVel: 0,
    clothPullX: 0,           // 2D elastic fabric stretch vector (left/right & up/down in 512px space!)
    clothPullY: 0,
    clothPullVx: 0,
    clothPullVy: 0,
    dizzySpin: 0,            // cumulative spin angle (rad) for high-lift @_@ spiral eyes!
    dizzyEnergy: 0,          // builds up when shaken fast while high-lifted
    dizzyRecoverTimer: 0,    // cute woozy head-shake & circling eyes after landing from a wild shake!
    fallTilt: 0,             // smooth air-righting tilt angle while free-falling
    fallTiltVel: 0,
    fallWind: 0.4,           // upward air-resistance wind intensity during free-fall
    downX: 0,
    downY: 0,
    downTime: 0,
    lastPointerEventTime: 0,
    pinchX: 0,
    pinchY: 0,
    pinchOffsetX: 0,
    pinchOffsetY: 0,
    lastDragX: 0,
    lastDragY: 0,
    lastDragTime: 0,
    dragVxSmooth: 0,
    dragVySmooth: 0,
    dangleAngle: 0,
    dangleAngleVel: 0,
    whipBend: 0,
    whipBendVel: 0,

    // Cursor & pass-through state
    globalCursorX: viewW * 0.5,
    globalCursorY: viewH * 0.5,
    lastCursorMoveTime: -999,
    localMouseX: -9999,
    localMouseY: -9999,
    isHovered: false,
    ignoreMouse: true,
    lastMainIgnoring: true,
    busyUiCooldown: 0, // Keeps head widgets cleanly hidden briefly after drag/drop/pinch!
  };

  const particles = [];
  let elapsed = 0;
  let frameCount = 0;
  let lastFrameTime = performance.now();
  let lastRenderTime = 0;
  let ecoPaused = false;
  let ecoIdleFps = true;
  let lastFxKey = '';
  let beatNoteCooldown = 1.6;
  let qcFrozen = false;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const randRange = (lo, hi) => lo + Math.random() * (hi - lo);

  // Standing feet baseline = top edge of the Windows taskbar
  function getGroundY() {
    return Math.max(80, taskbarTopY - 1);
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
    return {
      x: a && typeof a.highPinchX === 'number' ? a.highPinchX : HIGH_PINCH_X,
      y: a && typeof a.highPinchY === 'number' ? a.highPinchY : HIGH_PINCH_Y,
    };
  }

  function getHighFeetAnchor() {
    const a = activeChar.anchors;
    return {
      x: a && typeof a.highFeetX === 'number' ? a.highFeetX : HIGH_FEET_X,
      y: a && typeof a.highFeetY === 'number' ? a.highFeetY : HIGH_FEET_Y,
    };
  }

  // Optional zero-asset WebAudio cozy micro-SFX (delegated to src/renderer/audio_fx.js)
  function playMicroSfx(kind) {
    if (window.ChibiAudioFx) {
      window.ChibiAudioFx.play(kind, pet.sfxEnabled && !qcFrozen);
    }
  }

  function showToast(text, duration = 2.6) {
    if (!text) return;
    pet.toastText = String(text);
    pet.toastDuration = duration;
    pet.toastTimer = duration;
  }

  const dialogueCtrl = window.ChibiDialogues
    ? window.ChibiDialogues.createDialogueController({
        onSpeak: (text, dur) => {
          if (!qcFrozen && !pet.isHidden) showToast(text, dur);
        },
      })
    : null;

  function showTimeGreeting() {
    if (qcFrozen || pet.isHidden) return;
    if (dialogueCtrl) {
      dialogueCtrl.speakGreeting();
      return;
    }
    showToast('早安！今天也一起加油 ✨', 3.6);
  }

  // Sitting anchor Y so her palms & hips (y=364) rest strictly flush on the Windows taskbar top edge
  // while her two asymmetric-sock calves dangle naturally down in front of the taskbar!
  function getSittingY() {
    const s = pet.displaySize / SPRITE_SIZE;
    const sitAnchorY = (activeChar.anchors && activeChar.anchors.sitAnchorY) || SIT_ANCHOR_Y;
    const sitSeatY = (activeChar.anchors && activeChar.anchors.sitSeatY) || SIT_SEAT_Y;
    return taskbarTopY + (sitAnchorY - sitSeatY) * s;
  }

  function getRestY() {
    return pet.posture === 'sitting' ? getSittingY() : getGroundY();
  }

  function getHorizontalBounds() {
    const margin = Math.max(52, pet.displaySize * 0.34);
    return {
      minX: margin,
      maxX: Math.max(margin, viewW - margin),
    };
  }

  function setPosture(nextPosture, withTransition = true) {
    if (nextPosture !== 'standing' && nextPosture !== 'sitting') return;
    if (nextPosture === 'sitting' && !activeChar.capabilities.sitting) {
      nextPosture = 'standing';
    }
    if (!withTransition) {
      pet.pendingPosture = null;
      pet.postureSwapTimer = 0;
      if (pet.posture === nextPosture) return;
      pet.posture = nextPosture;
      pet.autoSitTimer = 18.0;
      if (petAPI) petAPI.notifyPosture(nextPosture);
      return;
    }

    if (pet.posture === nextPosture && !pet.pendingPosture) return;
    pet.autoSitTimer = 18.0;
    // If double-clicked right during a Click #1 happy hop, land cleanly right away so Sit/Stand never delays!
    if (pet.isAirborne && !pet.isFallingFromDrag) {
      pet.isAirborne = false;
      pet.vx = 0;
      pet.vy = 0;
    }
    // 2-stage anticipation crouch/gather (85ms) -> crisp pose swap -> bouncy settle with 2D hair/coat float!
    pet.pendingPosture = nextPosture;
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

  function resizeCanvases(w, h, nextTaskbarTopY) {
    viewW = Math.max(200, Math.round(w));
    viewH = Math.max(200, Math.round(h));
    if (typeof nextTaskbarTopY === 'number' && nextTaskbarTopY > 0) {
      taskbarTopY = Math.round(nextTaskbarTopY);
    } else if (taskbarTopY > viewH || taskbarTopY <= 0) {
      taskbarTopY = viewH;
    }
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pw = Math.round(viewW * dpr);
    const ph = Math.round(viewH * dpr);

    glCanvas.width = pw;
    glCanvas.height = ph;
    glCanvas.style.width = `${viewW}px`;
    glCanvas.style.height = `${viewH}px`;
    gl.viewport(0, 0, pw, ph);

    fxCanvas.width = pw;
    fxCanvas.height = ph;
    fxCanvas.style.width = `${viewW}px`;
    fxCanvas.style.height = `${viewH}px`;

    const { minX, maxX } = getHorizontalBounds();
    pet.x = clamp(pet.x, minX, maxX);
    if (!pet.isAirborne && !pet.isDragging) {
      pet.y = getRestY();
    } else {
      pet.y = Math.min(pet.y, getGroundY());
    }
  }

  function resetPosition() {
    const { minX, maxX } = getHorizontalBounds();
    pet.x = clamp(viewW * 0.78, minX, maxX);
    pet.y = getRestY();
    pet.pendingPosture = null;
    pet.postureSwapTimer = 0;
    pet.vx = 0;
    pet.vy = 0;
    pet.isAirborne = false;
    pet.isFallingFromDrag = false;
    pet.isDragging = false;
    pet.isHighLift = false;
    pet.targetHighLift = false;
    pet.swapPreTimer = 0;
    pet.poseSlideX = 0;
    pet.poseSlideY = 0;
    pet.dangleSquash = 0;
    pet.dangleSquashVel = 0;
    pet.clothPullX = 0;
    pet.clothPullY = 0;
    pet.clothPullVx = 0;
    pet.clothPullVy = 0;
    pet.dizzyEnergy = 0;
    pet.dizzyRecoverTimer = 0;
    pet.fallTilt = 0;
    pet.fallTiltVel = 0;
    pet.hairFloat = 0;
    pet.hairFloatVel = -120;
    pet.coatFloat = 0;
    pet.coatFloatVel = -150;
    pet.isPinchingCheek = false;
    pet.pointerDown = false;
    pet.dangleAngle = 0;
    pet.dangleAngleVel = 0;
    pet.whipBend = 0;
    pet.whipBendVel = 0;
    pet.cheekPullX = 0;
    pet.cheekPullY = 0;
    pet.cheekPullVx = 0;
    pet.cheekPullVy = 0;
    pet.bodySquash = -0.10;
    pet.bodySquashVel = 1.6;
    pet.headBounceVel = 45;
    pet.autoSitTimer = 18.0;
    if (petAPI) {
      petAPI.setDragging(false);
      petAPI.notifyPosition(pet.x / Math.max(1, viewW));
    }
    spawnParticles(pet.x, pet.y - pet.displaySize * 0.72, 8, 'mixed');
  }

  function setIgnoreMouse(ignore, force = false) {
    const next = Boolean(ignore);
    if (!force && next === pet.ignoreMouse && next === pet.lastMainIgnoring) return;
    pet.ignoreMouse = next;
    pet.lastMainIgnoring = next;
    if (petAPI) petAPI.setIgnoreMouse(next);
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
      const sx = (clientX - petX) / s + FALL_ANCHOR_X;
      const sy = (clientY - petY) / s + FALL_ANCHOR_Y;
      return { sx, sy };
    }
    const anchorX = pet.posture === 'sitting' ? SIT_ANCHOR_X : FEET_X;
    const anchorY = pet.posture === 'sitting' ? SIT_ANCHOR_Y : FEET_Y;
    const scaleY = clamp(1 + pet.bodySquash, 0.76, 1.22);
    const scaleX = 1 / Math.sqrt(scaleY);
    const sx = (clientX - petX) / (s * scaleX) + anchorX;
    const sy = (clientY - petY) / (s * scaleY) + anchorY;
    return { sx, sy };
  }

  function clientToSpriteCoords(clientX, clientY) {
    return clientToSpriteCoordsAt(clientX, clientY, pet.x, pet.y);
  }

  function sampleAlphaHalo(activeMap, sx, sy) {
    // Check exact pixel + generous 16px cross halo in 512px space (~6px at small, ~8px at medium)
    // so tiny hair/collar edges and breathing sway NEVER miss grabs or clicks!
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
    if (pet.clickThroughLock || pet.isHidden) return false;
    const activeMap = pet.isDragging
      ? (pet.isHighLift ? alphaMaps.danglingHigh : alphaMaps.dangling)
      : pet.isFallingFromDrag
        ? alphaMaps.falling
        : pet.posture === 'sitting'
          ? alphaMaps.sitting
          : alphaMaps.standing;
    if (!assetsReady || !activeMap) return false;

    const { sx, sy } = clientToSpriteCoordsAt(clientX, clientY, pet.x, pet.y);
    if (sampleAlphaHalo(activeMap, sx, sy)) return true;

    // Double-click mid-air jump protection: Click #1 launches her upward;
    // keep Click #2 hittable at her pre-jump grounded spot during the 480ms double-click window!
    if (!pet.isDragging && !pet.isFallingFromDrag && performance.now() - pet.lastClickTime < 480) {
      const pre = clientToSpriteCoordsAt(clientX, clientY, pet.lastClickPetX || pet.x, pet.lastClickPetY || getRestY());
      if (sampleAlphaHalo(activeMap, pre.sx, pre.sy)) return true;
    }
    return false;
  }

  function isOnHeadRegion(clientX, clientY) {
    const { sx, sy } = clientToSpriteCoords(clientX, clientY);
    const hr = activeChar.headRegion || { minX: 100, maxX: 412, minY: 20, maxY: 200 };
    return sx >= hr.minX && sx <= hr.maxX && sy >= hr.minY && sy <= hr.maxY;
  }

  // Detect whether pointer is over viewer-left or viewer-right rosy cheek (returns info or null)
  function detectCheekZone(clientX, clientY) {
    if (!activeChar.capabilities.cheekPinch || !activeChar.cheeks) return null;
    if (pet.isDragging || pet.isAirborne) return null;
    const { sx, sy } = clientToSpriteCoords(clientX, clientY);
    const cDef = pet.posture === 'sitting' && activeChar.cheeks.sitting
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

  function updateHoverFromCoords(mx, my) {
    if (pet.clickThroughLock || pet.isHidden) {
      pet.isHovered = false;
      setIgnoreMouse(true);
      glCanvas.style.cursor = 'default';
      return;
    }
    if (pet.isDragging || pet.isPinchingCheek || pet.pointerDown) {
      pet.isHovered = true;
      setIgnoreMouse(false);
      glCanvas.style.cursor = 'grabbing';
      return;
    }
    const hitWidget = isPointOverVisibleWidget(mx, my);
    const hitPet = !hitWidget && hitTest(mx, my);
    pet.isHovered = hitPet;
    setIgnoreMouse(!(hitPet || hitWidget));
    glCanvas.style.cursor = hitPet ? 'grab' : 'default';
  }

  // =========================================================================
  // Vector 2D Overlay: Soft Ground Shadow + Stars, Hearts, Blush & 💢 Particles
  // =========================================================================
  const STAR_HEART_COLORS = ['#FFE156', '#FF6B8B', '#FF9B71', '#72B7FF', '#FFF3B0', '#FF85A1'];
  const PAT_HEART_COLORS = ['#FF7597', '#FF9EBB', '#FFB7CE', '#FF6B8B'];

  function spawnParticles(originX, originY, count = 12, style = 'mixed') {
    const scale = pet.displaySize / 256;
    for (let i = 0; i < count; i++) {
      const angle =
        style === 'hearts'
          ? randRange(-Math.PI * 0.78, -Math.PI * 0.22)
          : randRange(-Math.PI * 0.92, -Math.PI * 0.08);
      const speed = (style === 'hearts' ? randRange(42, 90) : randRange(75, 195)) * scale;
      const kind = style === 'hearts' ? 'heart' : style === 'stars' ? 'star' : Math.random() < 0.52 ? 'star' : 'heart';
      const palette = style === 'hearts' ? PAT_HEART_COLORS : STAR_HEART_COLORS;
      particles.push({
        kind,
        x: originX + randRange(-pet.displaySize * 0.18, pet.displaySize * 0.18),
        y: originY + randRange(-pet.displaySize * 0.08, pet.displaySize * 0.08),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - randRange(20, 65) * scale,
        size: (style === 'hearts' ? randRange(6, 10) : randRange(7, 13.5)) * scale,
        color: palette[Math.floor(Math.random() * palette.length)],
        rotation: randRange(-0.4, 0.4),
        rotSpeed: randRange(-2.2, 2.2),
        life: 0,
        maxLife: style === 'hearts' ? randRange(0.95, 1.4) : randRange(0.85, 1.45),
        swayPhase: randRange(0, Math.PI * 2),
      });
    }
  }

  function spawnMusicNote(originX, originY) {
    const scale = pet.displaySize / 256;
    const side = Math.random() < 0.5 ? -1 : 1;
    particles.push({
      kind: 'note',
      x: originX + side * randRange(24, 52) * scale,
      y: originY + randRange(-10, 12) * scale,
      vx: side * randRange(10, 22) * scale,
      vy: -randRange(26, 44) * scale,
      size: randRange(7.5, 10.5) * scale,
      color: Math.random() < 0.5 ? '#7CC8FF' : '#FF8FB1',
      rotation: randRange(-0.22, 0.22),
      rotSpeed: randRange(-0.5, 0.5),
      life: 0,
      maxLife: randRange(1.5, 2.1),
      swayPhase: randRange(0, Math.PI * 2),
    });
  }

  function drawMusicNote(c, r) {
    c.beginPath();
    c.ellipse(-r * 0.25, r * 0.42, r * 0.36, r * 0.26, -0.35, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = Math.max(1.5, r * 0.19);
    c.strokeStyle = c.fillStyle;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(r * 0.04, r * 0.36);
    c.lineTo(r * 0.04, -r * 0.65);
    c.lineTo(r * 0.62, -r * 0.42);
    c.stroke();
  }

  function spawnAngerVein(originX, originY) {
    const scale = pet.displaySize / 256;
    particles.push({
      kind: 'anger',
      x: originX,
      y: originY,
      vx: randRange(8, 18) * scale,
      vy: -randRange(16, 26) * scale,
      size: 13 * scale,
      color: '#FF5468',
      rotation: randRange(-0.18, 0.18),
      rotSpeed: 0,
      life: 0,
      maxLife: 1.15,
      swayPhase: 0,
    });
  }

  function spawnLandingDust(originX, originY, impact) {
    const scale = pet.displaySize / 256;
    const count = impact > 0.6 ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? -1 : 1;
      particles.push({
        kind: 'puff',
        x: originX + dir * randRange(12, 28) * scale,
        y: originY - randRange(2, 7),
        vx: dir * randRange(35, 95) * impact,
        vy: -randRange(18, 52) * impact,
        size: randRange(4.5, 8) * scale,
        color: '#FFF6EE',
        rotation: 0,
        rotSpeed: 0,
        life: 0,
        maxLife: randRange(0.35, 0.55),
        swayPhase: 0,
      });
    }
  }

  function drawFourPointStar(c, r) {
    const inner = r * 0.36;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : inner;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    c.lineWidth = Math.max(1, r * 0.14);
    c.stroke();
  }

  function drawHeart(c, r) {
    c.beginPath();
    const topCurve = r * 0.32;
    c.moveTo(0, r * 0.85);
    c.bezierCurveTo(-r * 1.15, r * 0.2, -r * 1.1, -r * 0.75, 0, -topCurve);
    c.bezierCurveTo(r * 1.1, -r * 0.75, r * 1.15, r * 0.2, 0, r * 0.85);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    c.lineWidth = Math.max(1, r * 0.12);
    c.stroke();
  }

  // Cute anime comic cross-vein 💢 when over-pinched!
  function drawAngerMark(c, r) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const drawBrackets = (strokeStyle, width) => {
      c.strokeStyle = strokeStyle;
      c.lineWidth = width;
      const q = r * 0.22;
      const out = r * 0.82;
      const dirs = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      for (const [sx, sy] of dirs) {
        c.beginPath();
        c.moveTo(sx * out, sy * q);
        c.quadraticCurveTo(sx * q, sy * q, sx * q, sy * out);
        c.stroke();
      }
    };
    drawBrackets('rgba(255, 255, 255, 0.95)', Math.max(3.6, r * 0.36));
    drawBrackets('#FF4D6A', Math.max(2.0, r * 0.20));
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'puff') {
        p.vx *= Math.pow(0.08, dt);
        p.vy *= Math.pow(0.15, dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      } else if (p.kind === 'anger') {
        p.vx *= Math.pow(0.18, dt);
        p.vy *= Math.pow(0.22, dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      } else if (p.kind === 'note') {
        p.vx *= Math.pow(0.45, dt);
        p.x += (p.vx + Math.sin(p.life * 3.6 + p.swayPhase) * 14) * dt;
        p.y += p.vy * dt;
        p.rotation += p.rotSpeed * dt;
      } else {
        p.vx *= Math.pow(0.28, dt);
        p.vy += 85 * dt;
        p.x += (p.vx + Math.sin(p.life * 6.0 + p.swayPhase) * 20) * dt;
        p.y += p.vy * dt;
        p.rotation += p.rotSpeed * dt;
      }
    }
  }

  function renderOverlayFX() {
    const isFallingWind = pet.isFallingFromDrag && pet.vy > 210;
    const isStaticShadow =
      assetsReady &&
      particles.length === 0 &&
      pet.toastTimer <= 0 &&
      !isFallingWind &&
      !pet.isDragging &&
      !pet.isAirborne;
    if (isStaticShadow) {
      const fxKey = `${Math.round(pet.x)}|${Math.round(pet.y)}|${pet.posture}|${pet.displaySize}|${taskbarTopY}|${viewW}x${viewH}`;
      if (fxKey === lastFxKey) {
        return;
      }
      lastFxKey = fxKey;
    } else {
      lastFxKey = '';
    }

    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxCtx.clearRect(0, 0, viewW, viewH);

    // Subtle soft ground/seat contact shadow strictly along the Windows taskbar top edge!
    if (assetsReady) {
      const isSitting = pet.posture === 'sitting' && !pet.isDragging && !pet.isFallingFromDrag;
      if (isSitting) {
        fxCtx.save();
        fxCtx.globalAlpha = 0.22;
        fxCtx.fillStyle = '#141118';
        fxCtx.beginPath();
        fxCtx.ellipse(pet.x, taskbarTopY + 1, pet.displaySize * 0.21, Math.max(2.5, pet.displaySize * 0.018), 0, 0, Math.PI * 2);
        fxCtx.fill();
        fxCtx.restore();
      } else {
        // Project ground shadow strictly beneath her real suspended center of mass!
        let shadowX = pet.x;
        let shadowRefY = pet.y;
        if (pet.isDragging && pet.isHighLift) {
          const s = pet.displaySize / SPRITE_SIZE;
          const hp = getHighPinchAnchor();
          const qx = (278 - hp.x - pet.clothPullX) * s;
          const qy = (295 - hp.y + pet.clothPullY) * s;
          const cA = Math.cos(pet.dangleAngle);
          const sA = Math.sin(pet.dangleAngle);
          shadowX = pet.pinchX + pet.poseSlideX + (qx * cA - qy * sA);
          shadowRefY = pet.pinchY + pet.poseSlideY + (qx * sA + qy * cA) + 170 * s;
        }
        const heightAbove = Math.max(0, getGroundY() - shadowRefY);
        const fade = clamp(1 - heightAbove / (pet.displaySize * 1.8), 0.02, 1);
        if (fade > 0.03) {
          fxCtx.save();
          fxCtx.globalAlpha = 0.18 * fade;
          fxCtx.fillStyle = '#18141c';
          const rx = pet.displaySize * 0.18 * (0.72 + 0.28 * fade);
          const ry = Math.max(2.5, pet.displaySize * 0.019 * fade);
          fxCtx.beginPath();
          fxCtx.ellipse(shadowX, getGroundY() - 1, rx, ry, 0, 0, Math.PI * 2);
          fxCtx.fill();
          fxCtx.restore();
        }
      }

      // Delicate anime vertical wind-rush streaks during fast mid-air free-fall!
      if (pet.isFallingFromDrag && pet.vy > 210) {
        const windAlpha = clamp((pet.vy - 210) / 520, 0, 1) * 0.28;
        const sc = pet.displaySize / 256;
        const streakOffsets = [-0.46, 0.48, -0.34, 0.36];
        fxCtx.save();
        fxCtx.lineCap = 'round';
        for (let i = 0; i < streakOffsets.length; i++) {
          const cycle = (elapsed * (3.8 + i * 0.45) + i * 0.37) % 1;
          const sx = pet.x + streakOffsets[i] * pet.displaySize;
          const sy = pet.y - pet.displaySize * (0.15 + cycle * 0.92);
          const len = (18 + (i % 2) * 14) * sc;
          const fadeS = Math.sin(cycle * Math.PI);
          const grad = fxCtx.createLinearGradient(sx, sy - len, sx, sy + len * 0.5);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          grad.addColorStop(0.5, `rgba(255, 255, 255, ${(windAlpha * fadeS).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          fxCtx.strokeStyle = grad;
          fxCtx.lineWidth = Math.max(1.2, 1.8 * sc);
          fxCtx.beginPath();
          fxCtx.moveTo(sx, sy - len);
          fxCtx.lineTo(sx, sy + len * 0.5);
          fxCtx.stroke();
        }
        fxCtx.restore();
      }
    }

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const t = p.life / p.maxLife;
      const popIn = Math.min(1, t / 0.14);
      const fadeOut = t > 0.58 ? 1 - (t - 0.58) / 0.42 : 1;
      const alpha = clamp(popIn * fadeOut, 0, 1);

      fxCtx.save();
      fxCtx.globalAlpha = alpha;
      fxCtx.translate(p.x, p.y);
      fxCtx.rotate(p.rotation);
      fxCtx.fillStyle = p.color;

      if (p.kind === 'star') {
        drawFourPointStar(fxCtx, p.size * (0.75 + 0.35 * popIn));
      } else if (p.kind === 'heart') {
        drawHeart(fxCtx, p.size * (0.7 + 0.35 * popIn));
      } else if (p.kind === 'anger') {
        const pulse = 1 + Math.sin(p.life * 20) * 0.12;
        drawAngerMark(fxCtx, p.size * popIn * pulse);
      } else if (p.kind === 'note') {
        drawMusicNote(fxCtx, p.size * (0.82 + 0.25 * popIn));
      } else {
        fxCtx.beginPath();
        fxCtx.arc(0, 0, p.size * (0.6 + 0.7 * t), 0, Math.PI * 2);
        fxCtx.fill();
      }
      fxCtx.restore();
    }

    // Theme-aware frosted status toast (matches Light & Dark glass appearance cleanly!)
    if (pet.toastTimer > 0 && pet.toastText) {
      const elapsedToast = pet.toastDuration - pet.toastTimer;
      const fadeIn = clamp(elapsedToast / 0.18, 0, 1);
      const fadeOut = clamp(pet.toastTimer / 0.45, 0, 1);
      const alpha = fadeIn * fadeOut;
      if (alpha > 0.01) {
        const isDark = uiLayer && uiLayer.dataset.theme === 'ios-dark';
        fxCtx.save();
        fxCtx.globalAlpha = alpha;
        fxCtx.font = '600 12.5px -apple-system, "Segoe UI", "Microsoft JhengHei UI", sans-serif';
        const metrics = fxCtx.measureText(pet.toastText);
        const padX = 15;
        const boxW = Math.ceil(metrics.width) + padX * 2;
        const boxH = 31;
        const cx = clamp(pet.x, boxW * 0.5 + 12, viewW - boxW * 0.5 - 12);
        const baseTop = pet.posture === 'sitting' ? taskbarTopY - pet.displaySize * 0.74 : pet.y - pet.displaySize * 0.96;
        const anchorTop = smartUI && smartUI.lastStackTopY > 0 ? Math.min(baseTop, smartUI.lastStackTopY) : baseTop;
        const cy = clamp(anchorTop - 18 - (1 - fadeIn) * 8, 24, viewH - 60);
        const rx = cx - boxW * 0.5;
        const ry = cy - boxH * 0.5;
        const r = boxH * 0.5;

        fxCtx.beginPath();
        fxCtx.moveTo(rx + r, ry);
        fxCtx.lineTo(rx + boxW - r, ry);
        fxCtx.quadraticCurveTo(rx + boxW, ry, rx + boxW, ry + r);
        fxCtx.lineTo(rx + boxW, ry + boxH - r);
        fxCtx.quadraticCurveTo(rx + boxW, ry + boxH, rx + boxW - r, ry + boxH);
        fxCtx.lineTo(rx + r, ry + boxH);
        fxCtx.quadraticCurveTo(rx, ry + boxH, rx, ry + boxH - r);
        fxCtx.lineTo(rx, ry + r);
        fxCtx.quadraticCurveTo(rx, ry, rx + r, ry);
        fxCtx.closePath();

        fxCtx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(15, 23, 42, 0.16)';
        fxCtx.shadowBlur = 14;
        fxCtx.shadowOffsetY = 4;
        fxCtx.fillStyle = isDark ? 'rgba(26, 30, 42, 0.90)' : 'rgba(250, 252, 255, 0.92)';
        fxCtx.fill();
        fxCtx.shadowColor = 'transparent';
        fxCtx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.94)';
        fxCtx.lineWidth = 1;
        fxCtx.stroke();

        fxCtx.fillStyle = isDark ? '#F6F8FC' : '#14171F';
        fxCtx.textAlign = 'center';
        fxCtx.textBaseline = 'middle';
        fxCtx.fillText(pet.toastText, cx, cy + 0.5);
        fxCtx.restore();
      }
    }
  }

  function triggerHappyClick() {
    pet.happyTimer = 1.6;
    pet.patTimer = 0;
    pet.poutTimer = 0;
    pet.reliefBlinkTimer = 0;
    pet.isFallingFromDrag = false;
    pet.blinkPhase = 'open';
    pet.blinkAmount = 0;
    pet.autoSitTimer = 18.0;

    if (pet.posture === 'sitting') {
      // Joyful sitting bounce & happy fast leg kicks!
      pet.bodySquash = 0.07;
      pet.bodySquashVel = 1.6;
      pet.headBounceVel = -45;
      pet.headTiltVel += (Math.random() < 0.5 ? -1 : 1) * 2.3;
      pet.hairSwayVel += (Math.random() < 0.5 ? -1 : 1) * 26;
      pet.hairFloatVel += 85;
      pet.coatFloatVel += 110;
    } else {
      const groundY = getGroundY();
      if (!pet.isAirborne) {
        pet.y = groundY;
        pet.isAirborne = true;
      }
      pet.vy = -Math.max(255, pet.displaySize * 1.2);
      pet.vx = 0;
      pet.bodySquash = 0.08;
      pet.bodySquashVel = 1.8;
      pet.headBounceVel = -50;
      pet.headTiltVel += (Math.random() < 0.5 ? -1 : 1) * 2.1;
      pet.hairSwayVel += (Math.random() < 0.5 ? -1 : 1) * 28;
      pet.hairFloatVel += 120;
      pet.coatFloatVel += 145;
    }

    spawnParticles(pet.x, pet.y - pet.displaySize * 0.72, 13, 'mixed');
    playMicroSfx('tap');
  }

  function triggerCheekPopProtest(bigSnap = false) {
    playMicroSfx('pop');
    pet.isPinchingCheek = false;
    pet.pointerDown = false;
    pet.pointerId = null;
    if (petAPI) petAPI.setDragging(false);

    // Elastic recoil velocity!
    pet.cheekPullVx -= pet.cheekPullX * (bigSnap ? 9.5 : 5.5);
    pet.cheekPullVy -= pet.cheekPullY * (bigSnap ? 9.5 : 5.5);

    const now = performance.now();
    pet.recentPinches = pet.recentPinches.filter((ts) => now - ts < 6500);
    pet.recentPinches.push(now);

    if (bigSnap || pet.recentPinches.length >= 3) {
      pet.poutTimer = 1.15;
      pet.headTiltVel += -pet.cheekSide * 4.2;
      pet.hairSwayVel += -pet.cheekSide * 38;
      const headTopX = pet.x + pet.displaySize * 0.19;
      const headTopY = pet.y - pet.displaySize * 0.80;
      spawnAngerVein(headTopX, headTopY);
      spawnParticles(pet.x, pet.y - pet.displaySize * 0.65, 5, 'mixed');
      if (dialogueCtrl) dialogueCtrl.speakEvent('cheekPinch', 4000);
      if (pet.recentPinches.length >= 3) pet.recentPinches.length = 0;
    } else {
      pet.headTiltVel += -pet.cheekSide * 2.0;
      spawnParticles(pet.x + pet.cheekSide * pet.displaySize * 0.14, pet.y - pet.displaySize * 0.58, 4, 'hearts');
    }
  }

  function updateSmoothBlink(dt) {
    if (pet.isDragging || pet.happyTimer > 0) {
      pet.blinkPhase = 'open';
      pet.blinkAmount = 0;
      pet.doubleBlinkPending = false;
      pet.doubleBlinkGap = 0;
      return;
    }

    // Crisp eyes-open on gentle pinch, cleanly closed tight on hard pull (NEVER half-wiped lashes!)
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

    // Crisp woozy blink pulse during post-shake dizzy recovery (never hovers half-wiped!)
    if (pet.dizzyRecoverTimer > 0) {
      const wave = Math.sin(elapsed * 11.0);
      const targetWoozyBlink = wave > 0.72 ? 1.0 : 0.0;
      pet.blinkAmount = lerp(pet.blinkAmount, targetWoozyBlink, clamp(dt * 28, 0, 1));
      return;
    }

    if (pet.blinkPhase === 'closing') {
      pet.blinkPhaseTime += dt;
      const t = clamp(pet.blinkPhaseTime / 0.036, 0, 1);
      pet.blinkAmount = t * t;
      if (t >= 1) {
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
      const t = clamp(pet.blinkPhaseTime / 0.046, 0, 1);
      pet.blinkAmount = 1 - t * (2 - t);
      if (t >= 1) {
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
    if (pet.toastTimer > 0) pet.toastTimer = Math.max(0, pet.toastTimer - dt);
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

    // Soft-body Mochi Cheek Jello Spring (when not actively pinched, snaps back with 3-4 squishy wobbles!)
    if (pet.isPinchingCheek) {
      pet.cheekHoldTime += dt;
      const pullMag = Math.hypot(pet.cheekPullX, pet.cheekPullY);
      const targetBlush = clamp(pullMag / 16, 0.25, 1.0);
      pet.cheekBlush = lerp(pet.cheekBlush, targetBlush, clamp(dt * 12, 0, 1));

      if (pullMag > 16 && pet.cheekSparkleCooldown <= 0) {
        spawnParticles(pet.x + pet.cheekSide * pet.displaySize * 0.16, pet.y - pet.displaySize * 0.58, 1, 'hearts');
        pet.cheekSparkleCooldown = 0.45;
      }

      // If held stretched past 2.5s -> playfully pop free!
      if (pet.cheekHoldTime > 2.5 && pullMag > 14) {
        triggerCheekPopProtest(true);
      }
    } else {
      pet.cheekHoldTime = 0;
      const cheekK = 310;
      const cheekDamp = 7.4; // lightly damped -> satisfying "ㄉㄨㄞ ㄉㄨㄞ" jello wobble!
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

    // Update sitting leg-swing rhythm (with occasional cute autonomous playful double-kick bursts!)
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
      const targetLegSpeed = pet.happyTimer > 0 ? 6.8 : pet.patTimer > 0 ? 4.8 : pet.isPinchingCheek ? 5.6 : pet.sitKickBurstTimer > 0 ? 5.2 : 2.55;
      const targetLegAmp = pet.happyTimer > 0 ? 0.175 : pet.patTimer > 0 ? 0.145 : pet.isPinchingCheek ? 0.15 : pet.sitKickBurstTimer > 0 ? 0.155 : 0.115;
      pet.legSpeed = lerp(pet.legSpeed, targetLegSpeed, clamp(dt * 5, 0, 1));
      pet.legAmp = lerp(pet.legAmp, targetLegAmp, clamp(dt * 5, 0, 1));
      pet.legPhase += dt * pet.legSpeed;
    }

    // Zero-ghost head-continuous squash-pop transition for low <-> high lift & free-fall unfold!
    const isDangleNow = pet.isDragging;
    if (isDangleNow) {
      if (pet.targetHighLift !== pet.isHighLift) {
        if (pet.swapPreTimer <= 0) {
          // Kick off quick 65ms anticipation squish & subtle lean before crisp head-anchored swap
          pet.swapPreTimer = 0.065;
          pet.dangleSquashVel = -3.0;
          pet.dangleAngleVel += pet.targetHighLift ? -1.4 : 1.4;
        } else {
          pet.swapPreTimer -= dt;
          if (pet.swapPreTimer <= 0) {
            pet.swapPreTimer = 0;
            const s = pet.displaySize / SPRITE_SIZE;
            const pa = getPinchAnchor();
            const hp = getHighPinchAnchor();
            const slideDx = (hp.x - 216) - (pa.x - 256);
            const slideDy = (hp.y - 204) - (pa.y - 176);
            // Exact head-center offset including active clothPullX/Y -> 0.0px head teleport even mid-stretch!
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
            // Juicy elastic pop out of anticipation squish + instant cloth tension tug!
            pet.dangleSquash = -0.10;
            pet.dangleSquashVel = 2.6;
            pet.clothPullVy += 155;
          }
        }
      } else {
        pet.swapPreTimer = 0;
      }

      // Smoothly glide poseSlide -> (0, 0) so grip settles naturally onto the exact pinch peak
      const glideDecay = Math.pow(0.0008, dt);
      pet.poseSlideX *= glideDecay;
      pet.poseSlideY *= glideDecay;
      if (Math.abs(pet.poseSlideX) < 0.2) pet.poseSlideX = 0;
      if (Math.abs(pet.poseSlideY) < 0.2) pet.poseSlideY = 0;

      // Elastic squash/stretch rebound spring
      pet.dangleSquashVel += (-260 * pet.dangleSquash - 14.5 * pet.dangleSquashVel) * dt;
      pet.dangleSquash += pet.dangleSquashVel * dt;

      // 2D Elastic clothing tension spring (visibly stretches LEFT, RIGHT, UP, and DOWN!)
      const baseY = pet.isDragging ? 13.5 + Math.sin(elapsed * 2.9) * 3.8 : -3.0;
      const vertYank = pet.isDragging ? clamp(-pet.dragVySmooth * 0.042, -18, 30) : 0;
      const swingCentrifugal = pet.isDragging
        ? clamp(Math.abs(pet.dragVxSmooth) * 0.016 + Math.abs(pet.dangleAngle) * 16, 0, 15)
        : 0;
      const targetPullY = clamp(baseY + vertYank + swingCentrifugal, -10, 42);

      // Horizontal left/right cloth pull driven by mouse drag, pendulum gravity lag & gentle idle sway!
      const dragPullX = pet.isDragging ? clamp(pet.dragVxSmooth * 0.044, -22, 28) : 0;
      const gravityPullX = pet.isDragging ? Math.sin(pet.dangleAngle) * 28 : 0;
      const ambientPullX = pet.isDragging ? Math.sin(elapsed * 2.15) * 4.5 : 0;
      const targetPullX = clamp(dragPullX + gravityPullX + ambientPullX, -22, 28);

      pet.clothPullVx += (125 * (targetPullX - pet.clothPullX) - 6.8 * pet.clothPullVx) * dt;
      pet.clothPullVy += (145 * (targetPullY - pet.clothPullY) - 7.6 * pet.clothPullVy) * dt;
      pet.clothPullX += pet.clothPullVx * dt;
      pet.clothPullY += pet.clothPullVy * dt;

      // Spin @_@ spiral eyes continuously while high-lifted & accumulate dizzyEnergy when shaken!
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
      // Keep elastic squash-pop spring alive during free-fall release unfold!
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
      if (pet.isHighLift) {
        const hp = getHighPinchAnchor();
        const hf = getHighFeetAnchor();
        const dxF = (hf.x - hp.x) * s;
        const dyF = (hf.y - hp.y) * s;
        const cA = Math.cos(pet.dangleAngle);
        const sA = Math.sin(pet.dangleAngle);
        pet.x = clamp(effPinchX + (dxF * cA - dyF * sA), minX, maxX);
        pet.y = clamp(effPinchY + (dxF * sA + dyF * cA), 100, groundY);
      } else {
        const pa = getPinchAnchor();
        const bodyLen = (FEET_Y - pa.y) * s;
        pet.x = clamp(effPinchX - Math.sin(pet.dangleAngle) * bodyLen, minX, maxX);
        pet.y = clamp(effPinchY + Math.cos(pet.dangleAngle) * bodyLen, 100, groundY);
      }
    } else if (pet.isAirborne) {
      // Gentle parachute-drag gravity during free-fall from drag so billowing hair & coat-tails shine!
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
          spawnParticles(minX - 6, pet.y - pet.displaySize * 0.45, 4, 'mixed');
        }
      } else if (pet.x > maxX) {
        const hitSpeed = Math.abs(pet.vx);
        pet.x = maxX;
        pet.vx = -hitSpeed * 0.55;
        if (hitSpeed > 45) {
          pet.fallTiltVel -= 3.8;
          pet.dangleSquash = -0.09;
          pet.dangleSquashVel = 2.2;
          spawnParticles(maxX + 6, pet.y - pet.displaySize * 0.45, 4, 'mixed');
        }
      }

      pet.dangleAngle *= Math.pow(0.06, dt);
      pet.whipBend *= Math.pow(0.06, dt);
      if (pet.isFallingFromDrag) {
        // Smoothly right herself upright from release angle with buoyant air sway!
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
        if (petAPI) petAPI.notifyPosition(pet.x / Math.max(1, viewW));

        const impact = clamp(impactSpeed / 780, 0.28, 1.0);
        pet.bodySquash = -0.16 * impact;
        pet.bodySquashVel = -1.9 * impact;
        pet.headBounceVel = 165 * impact;
        const swayDir = Math.random() < 0.5 ? -1 : 1;
        pet.hairSwayVel += swayDir * 44 * impact;
        pet.coatSwayVel += swayDir * 56 * impact;
        // Vertical Follow-Through: hair & coat-tails puff UPWARD on touchdown then settle softly!
        pet.hairFloatVel -= 265 * impact;
        pet.coatFloatVel -= 325 * impact;

        if (wasDragDrop && pet.dizzyEnergy > 0.32 && pet.happyTimer <= 0) {
          pet.dizzyRecoverTimer = clamp(0.68 + pet.dizzyEnergy * 0.55, 0.78, 1.45);
          pet.dizzyEnergy = 0;
          spawnParticles(pet.x, pet.y - pet.displaySize * 0.80, 3, 'stars');
        } else {
          pet.dizzyEnergy = 0;
          if (wasDragDrop && impact > 0.30 && pet.happyTimer <= 0) {
            pet.reliefBlinkTimer = 0.26;
          }
        }
        if (impact > 0.30) {
          spawnLandingDust(pet.x, groundY, impact);
        }
      }
    } else {
      // Complete 2-stage anticipation crouch/gather -> crisp posture swap -> bouncy settle!
      if (pet.pendingPosture) {
        pet.postureSwapTimer -= dt;
        if (pet.postureSwapTimer <= 0) {
          const nextP = pet.pendingPosture;
          pet.pendingPosture = null;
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
            if (petAPI) petAPI.notifyPosture(nextP);
          }
        }
      }

      // Smoothly transition vertical position between standing on taskbar & sitting flush on taskbar edge!
      const targetRestY = getRestY();
      pet.y = Math.abs(targetRestY - pet.y) < 0.4 ? targetRestY : lerp(pet.y, targetRestY, clamp(dt * 14, 0, 1));

      // Auto-sit after standing calmly for ~18 seconds without click/pinch/drag (only if character has sitting.png!)
      if (activeChar.capabilities.sitting && pet.posture === 'standing' && !pet.isPinchingCheek && pet.happyTimer <= 0 && pet.poutTimer <= 0) {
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
        // Sympathetic head lean toward pulled cheek + cute micro-shiver when pulled hard!
        const pullMag = Math.hypot(pet.cheekPullX, pet.cheekPullY);
        const shiver = pullMag > 14 ? Math.sin(elapsed * 30) * 0.018 : 0;
        targetHeadTilt = clamp(pet.cheekPullX * 0.0042, -0.14, 0.14) + shiver;
        targetLookX = clamp(pet.cheekPullX / 24, -0.9, 0.9);
        targetLookY = clamp(pet.cheekPullY / 28, -0.6, 0.6);
      } else if (pet.poutTimer > 0) {
        // Playful indignant head-shake after being over-pinched!
        targetHeadTilt = Math.sin(elapsed * 16.5) * 0.085 * clamp(pet.poutTimer, 0, 1);
        targetLookX = Math.sin(elapsed * 16.5) * 0.4;
        targetLookY = 0.15;
      } else if (pet.dizzyRecoverTimer > 0) {
        // Post-shake woozy recovery: gentle dazed head sway + circling eyes before clearing!
        const fade = clamp(pet.dizzyRecoverTimer / 0.85, 0, 1);
        targetHeadTilt = Math.sin(elapsed * 9.2) * 0.135 * fade;
        targetLookX = Math.cos(elapsed * 8.5) * 0.72 * fade;
        targetLookY = Math.sin(elapsed * 8.5) * 0.52 * fade;
      } else if (pet.happyTimer > 0) {
        targetHeadTilt = Math.sin(elapsed * 10.2) * 0.085;
        targetLookX = Math.sin(elapsed * 5.0) * 0.35;
        targetLookY = -0.35;
      } else if (pet.patTimer > 0) {
        // Cozy head-pat nuzzle: leans affectionately into your hand with rosy dual-cheek blush!
        const dxPat = clamp((pet.localMouseX - pet.x) / (pet.displaySize * 0.28), -1, 1);
        targetHeadTilt = dxPat * 0.145 + Math.sin(elapsed * 5.2) * 0.032;
        targetLookX = dxPat * 0.50;
        targetLookY = -0.32;
      } else if (pet.mode === 'live2d' && elapsed - pet.lastCursorMoveTime < 4.0) {
        const s = pet.displaySize / SPRITE_SIZE;
        // Exact face-center in world coordinates (accounts for -15px left offset of face center in 512px sprite!)
        const headWorldX = pet.x - 12 * s;
        const headWorldY = pet.y - pet.displaySize * 0.60;
        const dx = pet.globalCursorX - headWorldX;
        const dy = pet.globalCursorY - headWorldY;
        const dist = Math.hypot(dx, dy);

        // Adaptive horizontal range: adapts smoothly to available space on the left/right screen edge,
        // so even when parked near the right corner of the monitor, looking RIGHT reaches full 100% gaze!
        const baseRangeX = Math.max(150, pet.displaySize * 0.78);
        const availSide = dx >= 0
          ? Math.max(75, viewW - headWorldX - 14)
          : Math.max(75, headWorldX - 14);
        const rangeX = Math.min(baseRangeX, availSide * 0.80);
        const rangeY = Math.max(170, pet.displaySize * 0.95);

        const strength = clamp(1 - Math.max(0, dist - baseRangeX * 4.5) / 1400, 0.45, 1.0);
        // Smooth tanh response feels snappy near her without harsh clamp corners
        targetLookX = Math.tanh((dx / rangeX) * 1.45) * strength;
        targetLookY = Math.tanh((dy / rangeY) * 1.25) * strength;
        // Visually balanced head-tilt (subtle +X counterbalance for the top-left white smiley mask weight!)
        targetHeadTilt = targetLookX > 0.0 ? targetLookX * 0.145 : targetLookX * 0.112;
      } else {
        targetLookX = pet.idleTargetLookX;
        targetLookY = pet.idleTargetLookY;
        targetHeadTilt = pet.idleTargetTilt;
      }
    }

    // Integrate damped Live2D springs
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
        spawnMusicNote(pet.x, pet.y - pet.displaySize * 0.72);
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

    // Independent 2D Hair (silky heavier follow-through) & 2D Coat-Tail (lighter faster flutter!)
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

    updateParticles(dt);
    updateSmartWidgets(dt);

    if (!pet.isDragging && !pet.isPinchingCheek && !pet.pointerDown && pet.localMouseX > -9000) {
      updateHoverFromCoords(pet.localMouseX, pet.localMouseY);
    }
  }

  function renderWebGL() {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!assetsReady) return;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(program);
    gl.bindVertexArray(vao);

    const isDangle = pet.isDragging;
    const isFalling = !isDangle && pet.isFallingFromDrag;
    const isSitting = !isDangle && !isFalling && pet.posture === 'sitting';
    const s = pet.displaySize / SPRITE_SIZE;
    const breathWave = Math.sin(elapsed * 2.05);
    const headBreathWave = Math.sin(elapsed * 2.05 - 0.42);
    const bodyScaleY = clamp(1.0 + breathWave * 0.013 + pet.bodySquash, 0.76, 1.22);
    const bodyScaleX = clamp(1.0 / Math.sqrt(bodyScaleY), 0.84, 1.24);

    gl.uniform2f(uniforms.resolution, viewW, viewH);
    gl.uniform1f(uniforms.scale, s);
    gl.uniform1i(uniforms.rigType, activeChar.rigType);
    gl.uniform1i(uniforms.layerMode, 0);
    if (activeChar.eyes) {
      gl.uniform2f(uniforms.eyeL, activeChar.eyes.leftX, activeChar.eyes.leftY);
      gl.uniform2f(uniforms.eyeR, activeChar.eyes.rightX, activeChar.eyes.rightY);
      gl.uniform1f(uniforms.eyeRad, activeChar.eyes.radius || 18);
    } else {
      gl.uniform2f(uniforms.eyeL, 204, 183);
      gl.uniform2f(uniforms.eyeR, 277, 179);
      gl.uniform1f(uniforms.eyeRad, 0);
    }
    gl.uniform1f(uniforms.time, elapsed);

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
    gl.uniform1f(uniforms.airTilt, pet.isAirborne && !isDangle ? clamp(pet.vx * 0.0004, -0.18, 0.18) : 0);

    gl.uniform1f(uniforms.legPhase, pet.legPhase);
    gl.uniform1f(uniforms.legAmp, pet.legAmp);
    gl.uniform1f(uniforms.sitSeatY, (activeChar.anchors && activeChar.anchors.sitSeatY) || SIT_SEAT_Y);

    gl.uniform2f(uniforms.cheekOrigin, pet.cheekOriginX, pet.cheekOriginY);
    gl.uniform2f(uniforms.cheekPull, pet.cheekPullX, pet.cheekPullY);
    gl.uniform1f(uniforms.cheekBlush, pet.cheekBlush);
    gl.uniform1f(uniforms.patBlush, pet.patBlush);

    gl.uniform1f(uniforms.blink, pet.blinkAmount);
    gl.uniform1f(uniforms.happy, pet.happyBlend);

    if (isDangle) {
      // Single 100% opaque crisp render — ZERO double-exposure ghosts, ZERO head teleport!
      const dScaleY = clamp(1.0 + pet.dangleSquash, 0.82, 1.18);
      const dScaleX = clamp(1.0 / Math.sqrt(dScaleY), 0.86, 1.18);
      const useLayeredHigh = Boolean(
        pet.isHighLift &&
        textures.danglingHighBody &&
        (textures.danglingHighArmL || textures.danglingHighArmR)
      );
      const tex = pet.isHighLift
        ? (useLayeredHigh ? textures.danglingHighBody : textures.danglingHigh)
        : textures.dangling;
      const mode = pet.isHighLift ? 4 : 1;

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uniforms.texBase, 0);
      gl.uniform1i(uniforms.mode, mode);
      gl.uniform1i(uniforms.layerMode, useLayeredHigh ? 1 : 0);
      gl.uniform2f(uniforms.anchor, pet.pinchX + pet.poseSlideX, pet.pinchY + pet.poseSlideY);
      gl.uniform1f(uniforms.dangleAngle, pet.dangleAngle);
      gl.uniform1f(uniforms.whipBend, pet.whipBend);
      gl.uniform2f(uniforms.dangleScale, dScaleX, dScaleY);
      gl.uniform2f(uniforms.clothPull, pet.clothPullX, pet.clothPullY);
      const activePinch = pet.isHighLift ? getHighPinchAnchor() : getPinchAnchor();
      gl.uniform2f(uniforms.pinchAnchor, activePinch.x, activePinch.y);
      gl.uniform1f(uniforms.dizzySpin, pet.dizzySpin);
      // Pass live fluster/dizzy blush intensity into low-lift & high-lift expressive shaders!
      const dragMoveFactor = clamp(Math.hypot(pet.dragVxSmooth, pet.dragVySmooth) / 700, 0, 1);
      const liftFluster = pet.isHighLift
        ? clamp(0.18 + pet.dizzyEnergy * 0.65 + dragMoveFactor * 0.25, 0, 1)
        : clamp(0.30 + dragMoveFactor * 0.70, 0, 1);
      gl.uniform1f(uniforms.patBlush, liftFluster);
      gl.uniform1f(uniforms.alpha, 1.0);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);

      if (useLayeredHigh) {
        if (textures.danglingHighArmL) {
          gl.bindTexture(gl.TEXTURE_2D, textures.danglingHighArmL);
          gl.uniform1i(uniforms.layerMode, 2);
          gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
        }
        if (textures.danglingHighArmR) {
          gl.bindTexture(gl.TEXTURE_2D, textures.danglingHighArmR);
          gl.uniform1i(uniforms.layerMode, 3);
          gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
        }
        gl.uniform1i(uniforms.layerMode, 0);
      }
    } else if (isFalling) {
      // Dedicated mid-air free-falling parachute pose (mode=5): upward-blown hair, coat-tails & flailing limbs!
      const speedStretch = clamp(Math.max(0, pet.vy) / 5200, 0, 0.05);
      const fScaleY = clamp(1.0 + pet.dangleSquash + speedStretch, 0.84, 1.18);
      const fScaleX = clamp(1.0 / Math.sqrt(fScaleY), 0.86, 1.18);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.falling);
      gl.uniform1i(uniforms.texBase, 0);
      gl.uniform1i(uniforms.mode, 5);
      gl.uniform2f(uniforms.anchor, pet.x, pet.y);
      gl.uniform1f(uniforms.dangleAngle, pet.fallTilt);
      gl.uniform1f(uniforms.whipBend, 0);
      gl.uniform2f(uniforms.dangleScale, fScaleX, fScaleY);
      gl.uniform2f(uniforms.clothPull, pet.fallWind, clamp(pet.vx * 0.015, -4, 4));
      gl.uniform1f(uniforms.dizzySpin, 0);
      gl.uniform1f(uniforms.alpha, 1.0);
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

      gl.uniform2f(uniforms.anchor, pet.x, pet.y);
      gl.uniform1i(uniforms.mode, isSitting ? 2 : 0);
      gl.uniform1f(uniforms.dangleAngle, 0);
      gl.uniform1f(uniforms.whipBend, 0);
      gl.uniform2f(uniforms.dangleScale, 1.0, 1.0);
      gl.uniform2f(uniforms.clothPull, 0, 0);
      gl.uniform1f(uniforms.dizzySpin, 0);
      gl.uniform1f(uniforms.alpha, 1.0);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    }

    gl.bindVertexArray(null);
  }

  function render() {
    renderWebGL();
    renderOverlayFX();
    layoutSmartWidgets();
  }

  function isPetCalmForEco() {
    if (!ecoIdleFps || qcFrozen) return false;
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
      particles.length > 0 ||
      smartUI.music.hovered
    ) {
      return false;
    }
    if (elapsed - pet.lastCursorMoveTime < 1.2) return false;
    return true;
  }

  let rafId = null;

  function ensureLoopRunning() {
    if (rafId === null && (!ecoPaused || qcFrozen)) {
      lastFrameTime = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  }

  function loop(now) {
    rafId = null;
    if (ecoPaused && !qcFrozen) {
      // True zero-wakeup pause during fullscreen games / hidden mode -> 0.00% CPU/GPU usage!
      return;
    }

    // Smart Eco Mode: full 60fps during interaction/particles, smooth 30fps during calm breathing idle!
    if (isPetCalmForEco() && now - lastRenderTime < 31) {
      rafId = requestAnimationFrame(loop);
      return;
    }
    lastRenderTime = now;

    const dt = clamp((now - lastFrameTime) / 1000, 0.001, 0.05);
    lastFrameTime = now;
    if (!qcFrozen) {
      elapsed += dt;
      frameCount += 1;
      updatePhysics(dt);
    }
    render();
    rafId = requestAnimationFrame(loop);
  }

  // =========================================================================
  // Pointer & Mouse Interactions (Cheek Pinch, Lift/Dangle, Click, Double-Click, Pat)
  // =========================================================================
  window.addEventListener('pointermove', (e) => {
    pet.localMouseX = e.clientX;
    pet.localMouseY = e.clientY;
    pet.globalCursorX = e.clientX;
    pet.globalCursorY = e.clientY;
    pet.lastCursorMoveTime = elapsed;
    pet.lastPointerEventTime = performance.now();

    if (pet.pointerDown && (e.buttons & 1) === 0) {
      // Self-heal if left button was released outside capture (Alt+Tab / taskbar / notification)
      handlePointerRelease(e);
      return;
    }

    if (pet.pointerDown && e.pointerId === pet.pointerId) {
      const dxDown = e.clientX - pet.downX;
      const dyDown = e.clientY - pet.downY;
      const distSq = dxDown * dxDown + dyDown * dyDown;

      // === CHEEK PINCH MODE (sideways/outward pull on rosy cheek; pulling UP yields immediately to LIFT!) ===
      if (pet.cheekDownOnCheek) {
        // If user pulls upward (especially in small size!), seamlessly switch to picking her up!
        if (dyDown < -12 && Math.abs(dyDown) > Math.abs(dxDown) * 1.1) {
          pet.cheekDownOnCheek = false;
          pet.isPinchingCheek = false;
          pet.cheekPullX = 0;
          pet.cheekPullY = 0;
          pet.cheekPullVx = 0;
          pet.cheekPullVy = 0;
        } else {
          if (!pet.isPinchingCheek && distSq >= 49) {
            pet.isPinchingCheek = true;
            pet.happyTimer = 0;
            pet.poutTimer = 0;
            pet.autoSitTimer = 18.0;
          }
          if (pet.isPinchingCheek) {
            const s = pet.displaySize / SPRITE_SIZE;
            const rawX = dxDown / s;
            const rawY = dyDown / s;
            const rawMag = Math.hypot(rawX, rawY);

            // If user pulls REALLY far past elastic threshold -> pop free indignantly!
            if (rawMag > 74) {
              triggerCheekPopProtest(true);
              updateHoverFromCoords(e.clientX, e.clientY);
              return;
            }

            // Smooth mochi tanh elastic stretch curve (max ~34px in 512 space — extra squishy, never tears!)
            const maxPull = 34;
            const scaleFactor = rawMag > 0.01 ? (maxPull * Math.tanh(rawMag / maxPull)) / rawMag : 1;
            pet.cheekPullX = rawX * scaleFactor;
            pet.cheekPullY = rawY * scaleFactor * 0.78;
            pet.cheekPullVx = 0;
            pet.cheekPullVy = 0;
            glCanvas.style.cursor = 'grabbing';
            return;
          }
          return;
        }
      }

      // === LIFT / DANGLING MODE (grabbed outside cheeks) ===
      if (!pet.isDragging && distSq >= 64) {
        const wasFalling = pet.isFallingFromDrag;
        const s = pet.displaySize / SPRITE_SIZE;

        // Compute exact current head center BEFORE drag starts -> zero snap regardless of grab spot!
        let curHeadX, curHeadY;
        if (wasFalling) {
          curHeadX = pet.x + (FALL_HEAD_X - FALL_ANCHOR_X) * s;
          curHeadY = pet.y + (FALL_HEAD_Y - FALL_ANCHOR_Y) * s;
        } else if (pet.posture === 'sitting') {
          curHeadX = pet.x + (242 - SIT_ANCHOR_X) * s;
          curHeadY = pet.y + (186 - SIT_ANCHOR_Y) * s;
        } else {
          curHeadX = pet.x + (248 - FEET_X) * s;
          curHeadY = pet.y + (184 - FEET_Y) * s;
        }

        // Check altitude immediately: catching her high in mid-air enters High Back-Lift DIRECTLY (zero low-lift flash!)
        const pa = getPinchAnchor();
        const basePinchY = getGroundY() - (FEET_Y - pa.y) * s;
        const enterHigh = taskbarTopY * 0.13;
        const directHighCatch = activeChar.capabilities.danglingHigh && wasFalling && (basePinchY - e.clientY) > enterHigh;

        pet.isDragging = true;
        pet.busyUiCooldown = 1.2;
        if (smartUI && smartUI.music) {
          smartUI.music.expanded = false;
          smartUI.music.hoverExpandTimer = 0;
          smartUI.music.hovered = false;
          syncMusicDOM();
        }
        pet.dragStartPosture = wasFalling ? 'standing' : pet.posture;
        pet.isHighLift = directHighCatch;
        pet.targetHighLift = directHighCatch;
        pet.pendingPosture = null;
        pet.postureSwapTimer = 0;
        pet.swapPreTimer = 0;
        pet.poseSlideX = 0;
        pet.poseSlideY = 0;
        pet.dangleSquash = directHighCatch ? -0.10 : 0.07;
        pet.dangleSquashVel = directHighCatch ? 2.8 : 1.4;
        pet.clothPullX = 0;
        pet.clothPullY = directHighCatch ? 10 : 6;
        pet.clothPullVx = 0;
        pet.clothPullVy = directHighCatch ? 170 : 145;
        pet.dizzyRecoverTimer = 0;
        pet.isAirborne = false;
        pet.isFallingFromDrag = false;
        pet.happyTimer = 0;
        pet.patTimer = 0;
        pet.poutTimer = 0;
        pet.autoSitTimer = 18.0;

        if (directHighCatch) {
          const hp = getHighPinchAnchor();
          const targetPinchX = curHeadX + (hp.x - 216) * s;
          const targetPinchY = curHeadY + (hp.y - 204) * s;
          pet.pinchOffsetX = clamp(targetPinchX - e.clientX, -pet.displaySize * 0.48, pet.displaySize * 0.48);
          pet.pinchOffsetY = clamp(targetPinchY - e.clientY, -pet.displaySize * 0.48, pet.displaySize * 0.48);
        } else {
          const currentPinchX = curHeadX + (pa.x - 256) * s;
          const currentPinchY = curHeadY - (176 - pa.y) * s;
          // Generous initial grab offset prevents any Frame-0 upward pop even if grabbed by skirt/legs!
          pet.pinchOffsetX = clamp(currentPinchX - e.clientX, -pet.displaySize * 0.36, pet.displaySize * 0.36);
          pet.pinchOffsetY = clamp(currentPinchY - e.clientY, -pet.displaySize * 0.84, pet.displaySize * 0.25);
        }
        pet.pinchX = e.clientX + pet.pinchOffsetX;
        pet.pinchY = e.clientY + pet.pinchOffsetY;

        pet.lastDragX = e.clientX;
        pet.lastDragY = e.clientY;
        pet.lastDragTime = performance.now();
        pet.dragVxSmooth = 0;
        pet.dragVySmooth = 0;
        pet.dangleAngle = wasFalling ? clamp(pet.fallTilt, -0.35, 0.35) : 0;
        pet.dangleAngleVel = 0;
        pet.whipBend = 0;
        pet.whipBendVel = 0;

        if (petAPI) petAPI.setDragging(true);
      }

      if (pet.isDragging) {
        const now = performance.now();
        const dtDrag = clamp((now - pet.lastDragTime) / 1000, 0.004, 0.05);
        pet.lastDragTime = now;

        const instVx = (e.clientX - pet.lastDragX) / dtDrag;
        const instVy = (e.clientY - pet.lastDragY) / dtDrag;
        pet.dragVxSmooth = pet.dragVxSmooth * 0.62 + instVx * 0.38;
        pet.dragVySmooth = pet.dragVySmooth * 0.62 + instVy * 0.38;

        pet.lastDragX = e.clientX;
        pet.lastDragY = e.clientY;

        const s = pet.displaySize / SPRITE_SIZE;
        const { minX, maxX } = getHorizontalBounds();

        // Bottom-1/5 screen altitude threshold with clean hysteresis (only when character has dangling_high.png!)
        const pa = getPinchAnchor();
        const basePinchY = getGroundY() - (FEET_Y - pa.y) * s;
        const liftHeight = basePinchY - (e.clientY + pet.pinchOffsetY);
        const enterHigh = taskbarTopY * 0.13;
        const exitHigh = taskbarTopY * 0.09;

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
        // Account for max horizontal clothPullX (+28) so head/mask NEVER clips off left monitor edge!
        const minPinchX = highFactor ? Math.max(minX, 316 * s) : minX;
        const maxPinchX = highFactor ? Math.min(viewW - 112 * s, maxX) : maxX;
        const minPinchY = Math.max(24, (highFactor ? Math.max(100, hp.y - 38) : 54) * s);
        const maxPinchY = getGroundY() - (highFactor ? (hf.y - hp.y) : (FEET_Y - pa.y)) * s;

        // Smoothly glide any initial lower-body grab offset right onto the pinch peak over ~170ms!
        const offsetDecay = Math.pow(0.0018, dtDrag);
        pet.pinchOffsetX *= offsetDecay;
        pet.pinchOffsetY = lerp(highFactor ? 0 : -10, pet.pinchOffsetY, offsetDecay);
        pet.pinchX = clamp(e.clientX + pet.pinchOffsetX, minPinchX, maxPinchX);
        pet.pinchY = clamp(e.clientY + pet.pinchOffsetY, minPinchY, maxPinchY);

        glCanvas.style.cursor = 'grabbing';
        return;
      }
    }

    // Gentle head-patting detection (works in BOTH standing & sitting!)
    if (!pet.isDragging && !pet.isPinchingCheek && !pet.pointerDown && !pet.isAirborne && hitTest(e.clientX, e.clientY)) {
      if (isOnHeadRegion(e.clientX, e.clientY)) {
        if (pet.lastPatX !== null) {
          const stroke = Math.abs(e.clientX - pet.lastPatX);
          if (stroke > 1.5 && stroke < 45) {
            pet.patEnergy += stroke;
            if (pet.patEnergy > 75) {
              pet.patTimer = 0.65;
              pet.patEnergy = 55;
              if (pet.patHeartCooldown <= 0) {
                spawnParticles(pet.x, pet.y - pet.displaySize * 0.82, 2, 'hearts');
                pet.patHeartCooldown = 0.36;
                if (dialogueCtrl) dialogueCtrl.speakEvent('headpat', 6500);
              }
            }
          }
        }
        pet.lastPatX = e.clientX;
      } else {
        pet.lastPatX = null;
      }
    } else {
      pet.lastPatX = null;
    }

    updateHoverFromCoords(e.clientX, e.clientY);
  });

  function abortStuckPointer() {
    if (!pet.pointerDown && !pet.isDragging && !pet.isPinchingCheek) return;
    const wasDragging = pet.isDragging;
    const prevId = pet.pointerId;
    pet.pointerDown = false;
    pet.isDragging = false;
    pet.isPinchingCheek = false;
    pet.cheekDownOnCheek = false;
    pet.pointerId = null;
    if (wasDragging && pet.y < getGroundY() - 8) {
      pet.isAirborne = true;
      pet.isFallingFromDrag = false;
      pet.vy = 0;
    }
    if (prevId !== null) {
      try {
        glCanvas.releasePointerCapture(prevId);
      } catch (_) {}
    }
    if (petAPI) petAPI.setDragging(false);
    updateHoverFromCoords(pet.globalCursorX, pet.globalCursorY);
  }

  glCanvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      if (pet.pointerDown) abortStuckPointer();
      return;
    }
    if (e.button !== 0) return;
    if (!hitTest(e.clientX, e.clientY)) return;
    if (pet.pointerDown) abortStuckPointer();

    e.preventDefault();
    pet.pointerDown = true;
    pet.pointerId = e.pointerId;
    pet.isDragging = false;
    pet.isPinchingCheek = false;
    pet.downX = e.clientX;
    pet.downY = e.clientY;
    pet.downTime = performance.now();
    pet.lastPointerEventTime = pet.downTime;

    const cheek = detectCheekZone(e.clientX, e.clientY);
    if (cheek) {
      pet.cheekDownOnCheek = true;
      pet.cheekSide = cheek.side;
      pet.cheekOriginX = cheek.ox;
      pet.cheekOriginY = cheek.oy;
    } else {
      pet.cheekDownOnCheek = false;
    }

    try {
      glCanvas.setPointerCapture(e.pointerId);
    } catch (_) {}
    if (petAPI) petAPI.setDragging(true);
    setIgnoreMouse(false);
    glCanvas.style.cursor = 'grabbing';
  });

  function handlePointerRelease(e) {
    if (!pet.pointerDown || (pet.pointerId !== null && e.pointerId !== pet.pointerId)) return;

    const wasDragging = pet.isDragging;
    const wasPinching = pet.isPinchingCheek;
    const heldMs = performance.now() - pet.downTime;

    pet.pointerDown = false;
    pet.isDragging = false;
    pet.isPinchingCheek = false;
    pet.cheekDownOnCheek = false;
    pet.pointerId = null;

    try {
      glCanvas.releasePointerCapture(e.pointerId);
    } catch (_) {}
    if (petAPI) petAPI.setDragging(false);

    if (wasPinching) {
      triggerCheekPopProtest(false);
    } else if (wasDragging) {
      const groundY = getGroundY();
      const s = pet.displaySize / SPRITE_SIZE;
      const { minX, maxX } = getHorizontalBounds();

      // Compute EXACT current screen position of her head right before release so
      // switching from lifted pose -> free-fall pose has ZERO head jump/teleport!
      const effPinchX = pet.pinchX + pet.poseSlideX;
      const effPinchY = pet.pinchY + pet.poseSlideY;
      const cA = Math.cos(pet.dangleAngle);
      const sA = Math.sin(pet.dangleAngle);
      let curHeadX, curHeadY;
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

      const nextFallX = clamp(curHeadX + (FALL_ANCHOR_X - FALL_HEAD_X) * s, minX, maxX);
      const nextFallY = curHeadY + (FALL_ANCHOR_Y - FALL_HEAD_Y) * s;
      const dropHeight = groundY - nextFallY;
      const minDramaticDrop = Math.max(42, pet.displaySize * 0.20);

      if (activeChar.capabilities.falling && (pet.isHighLift || dropHeight > minDramaticDrop)) {
        pet.x = nextFallX;
        pet.y = Math.min(nextFallY, groundY - 14);
        pet.isAirborne = true;
        pet.isFallingFromDrag = true;
        pet.vx = clamp(pet.dragVxSmooth * 0.24, -260, 260);
        pet.vy = clamp(pet.dragVySmooth * 0.18, -190, 120);
        // Smoothly carry release angle into buoyant air-righting tilt + crisp unfold elastic pop!
        pet.fallTilt = clamp(pet.dangleAngle * 0.72 + (pet.isHighLift ? -0.14 : 0), -0.42, 0.42);
        pet.fallTiltVel = pet.isHighLift ? 1.6 : 0;
        pet.fallWind = 0.42;
        pet.dangleSquash = -0.11;
        pet.dangleSquashVel = 3.2;
      } else if (dropHeight > 6) {
        // Gentle low-hover drop (<42px): settle cleanly upright with zero 5-frame falling.png flash!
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
        // If she was gently nudged while sitting right on the taskbar edge, settle right back sitting!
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
        if (petAPI) petAPI.notifyPosition(pet.x / Math.max(1, viewW));
      }
    } else if (heldMs < 420) {
      const now = performance.now();
      if (now - pet.lastClickTime < 450) {
        // Double-click toggles sitting <-> standing!
        pet.lastClickTime = 0;
        setPosture(pet.posture === 'sitting' ? 'standing' : 'sitting', true);
      } else {
        pet.lastClickTime = now;
        pet.lastClickPetX = pet.x;
        pet.lastClickPetY = getRestY();
        triggerHappyClick();
      }
    }

    updateHoverFromCoords(e.clientX, e.clientY);
  }

  window.addEventListener('pointerup', handlePointerRelease);
  window.addEventListener('pointercancel', handlePointerRelease);
  glCanvas.addEventListener('lostpointercapture', (e) => {
    if (pet.pointerDown && (pet.pointerId === null || e.pointerId === pet.pointerId)) {
      handlePointerRelease(e);
    }
  });
  window.addEventListener('blur', () => {
    if (pet.pointerDown) abortStuckPointer();
  });

  document.addEventListener('mouseleave', () => {
    // Do NOT call setIgnoreMouse(true) here — main.js cursorTrackerTimer is the single 20ms authority!
    // Otherwise context menus or tooltips triggering WM_MOUSELEAVE lock out clicks under a stationary cursor!
    pet.localMouseX = -9999;
    pet.localMouseY = -9999;
    pet.lastPatX = null;
  });

  glCanvas.addEventListener('contextmenu', (e) => {
    if (pet.pointerDown) abortStuckPointer();
    if (hitTest(e.clientX, e.clientY)) {
      e.preventDefault();
      if (petAPI) petAPI.showContextMenu();
    }
  });

  // =========================================================================
  // Windows 11 Dark Frosted-Glass Smart Assistant Widgets
  // 1) Smart Music Status Bar (SMTC auto-detect + LRCLIB lyrics + auto-collapse)
  // 2) Mini Pomodoro Focus Pill (+ completion bounce celebration)
  // 3) Activity-Aware 50-Min Sedentary Nudge Card
  // 4) Slide-Out Quick Todo + Live System Vitals Card (Ctrl+Alt+T)
  // =========================================================================
  const uiLayer = document.getElementById('pet-ui');
  const wPomodoro = document.getElementById('w-pomodoro');
  const pomoTimeEl = document.getElementById('pomo-time');
  const pomoToggleBtn = document.getElementById('pomo-toggle');
  const pomoStopBtn = document.getElementById('pomo-stop');
  const pomoIconPause = document.getElementById('pomo-icon-pause');
  const pomoIconPlay = document.getElementById('pomo-icon-play');
  const pomoProgressFill = document.getElementById('pomo-progress-fill');
  const pomoCelebrateText = document.getElementById('pomo-celebrate-text');

  const wSedentary = document.getElementById('w-sedentary');
  const sedTitleEl = document.getElementById('sed-title');
  const sedCloseBtn = document.getElementById('sed-close');
  const wWelcome = document.getElementById('w-welcome');
  const wPlugins = document.getElementById('w-plugins');
  const pluginsHost = window.ChibiPluginsHost
    ? window.ChibiPluginsHost.createPluginsHost(wPlugins, {
        onOpenUrl: (url) => {
          if (petAPI && petAPI.openPluginUrl) petAPI.openPluginUrl(url);
        },
        onLayoutChanged: () => layoutSmartWidgets(true),
      })
    : null;
  const welcomeOkBtn = document.getElementById('welcome-ok');
  const welcomeCloseBtn = document.getElementById('welcome-close');

  const wMusic = document.getElementById('w-music');
  const musicBigArt = document.getElementById('music-big-art');
  const musicBigArtImg = document.getElementById('music-big-art-img');
  const musicAmbient = document.getElementById('music-ambient');
  const musicAmbientImg = document.getElementById('music-ambient-img');
  const musicCoverMini = document.getElementById('music-cover-mini');
  const musicCoverMiniImg = document.getElementById('music-cover-mini-img');
  const musicMiniTitle = document.getElementById('music-mini-title');
  const musicMiniTime = document.getElementById('music-mini-time');
  const musicMiniProgress = document.getElementById('music-mini-progress');
  const musicMiniProgressFill = document.getElementById('music-mini-progress-fill');
  const musicCoverLg = document.getElementById('music-cover-lg');
  const musicCoverLgImg = document.getElementById('music-cover-lg-img');
  const musicTitleEl = document.getElementById('music-title');
  const musicArtistEl = document.getElementById('music-artist');
  const musicLyricWrap = document.getElementById('music-lyric');
  const musicLyricText = document.getElementById('music-lyric-text');
  const musicLyricNext = document.getElementById('music-lyric-next');
  const musicTimelineEl = document.getElementById('music-timeline');
  const musicSeekZone = document.getElementById('music-seek-zone');
  const musicSeekTip = document.getElementById('music-seek-tip');
  const musicBarFill = document.getElementById('music-bar-fill');
  const musicTimeCur = document.getElementById('music-time-cur');
  const musicTimeDur = document.getElementById('music-time-dur');
  const musicBtnRepeat = document.getElementById('music-btn-repeat');
  const musicBtnPrev = document.getElementById('music-btn-prev');
  const musicBtnPlay = document.getElementById('music-btn-play');
  const musicBtnNext = document.getElementById('music-btn-next');
  const musicBtnBeat = document.getElementById('music-btn-beat');
  const musicBtnCollapse = document.getElementById('music-btn-collapse');
  const musicIconPause = document.getElementById('music-icon-pause');
  const musicIconPlay = document.getElementById('music-icon-play');

  const smartUI = {
    music: {
      enabled: true,
      lyricsEnabled: true,
      beatEnabled: false,
      active: false,
      status: 'Stopped',
      source: '',
      title: '',
      artist: '',
      album: '',
      cover: '',
      position: 0,
      duration: 0,
      hasTimeline: false,
      canSeek: false,
      lastTlTick: 0,
      seekGraceTimer: 0,
      repeatMode: 'None',
      canRepeat: false,
      canPrev: true,
      canNext: true,
      canToggle: true,
      trackKey: '',
      lyrics: [],
      lastLyricShown: '',
      lastNextLyricShown: '',
      expanded: false,
      artworkExpanded: false,
      hovered: false,
      hoverExpandTimer: 0,
      collapseLockTimer: 0,
      autoExpandTimer: 0,
      collapseGraceTimer: 0,
      pausedFadeTimer: 0,
      stoppedFadeTimer: 0,
      previewActive: false,
      previewTimer: 0,
      visible: false,
    },
    pomo: {
      active: false,
      paused: false,
      isBreak: false,
      totalSec: 1500,
      remainingSec: 1500,
      celebrateTimer: 0,
      visible: false,
    },
    sedentary: {
      enabled: true,
      visible: false,
      timer: 0,
      hovered: false,
      minutes: 50,
    },
    welcome: {
      visible: false,
    },
    posCache: {
      pomo: '',
      music: '',
      sed: '',
      welcome: '',
      plugins: '',
    },
    lastStackTopY: 0,
  };

  function formatMMSS(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function formatAppleTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function applyUiTheme(theme, customTheme) {
    if (!uiLayer) return;
    if (window.ChibiTheme) {
      window.ChibiTheme.apply(uiLayer, theme, customTheme);
    } else if (theme === 'ios-dark' || theme === 'warm-editorial' || theme === 'custom' || theme === 'ios-light') {
      uiLayer.dataset.theme = theme;
    } else {
      uiLayer.dataset.theme = 'ios-light';
    }
  }

  function isPointInRect(mx, my, rect, pad = 4) {
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    return (
      mx >= rect.left - pad &&
      mx <= rect.right + pad &&
      my >= rect.top - pad &&
      my <= rect.bottom + pad
    );
  }

  function isPetUiBusyHidden() {
    return (
      !qcFrozen &&
      (pet.isDragging ||
        pet.isPinchingCheek ||
        pet.pointerDown ||
        pet.isAirborne ||
        pet.isFallingFromDrag ||
        pet.busyUiCooldown > 0)
    );
  }

  function isPointOverVisibleWidget(mx, my) {
    if (!uiLayer || pet.clickThroughLock || pet.isHidden || isPetUiBusyHidden()) {
      smartUI.music.hovered = false;
      smartUI.music.hoverExpandTimer = 0;
      smartUI.sedentary.hovered = false;
      return false;
    }
    let overAny = false;

    const musicVisible = smartUI.music.visible;
    if (musicVisible) {
      const r = wMusic.getBoundingClientRect();
      const overM = isPointInRect(mx, my, r, 3);
      smartUI.music.hovered = overM;
      if (overM) {
        overAny = true;
        if (smartUI.music.expanded) {
          smartUI.music.collapseGraceTimer = 1.4;
        }
      } else {
        smartUI.music.hoverExpandTimer = 0;
      }
    } else {
      smartUI.music.hovered = false;
      smartUI.music.hoverExpandTimer = 0;
    }

    if (smartUI.sedentary.visible) {
      const r = wSedentary.getBoundingClientRect();
      const overS = isPointInRect(mx, my, r, 4);
      smartUI.sedentary.hovered = overS;
      if (overS) overAny = true;
    } else {
      smartUI.sedentary.hovered = false;
    }

    if (smartUI.pomo.visible) {
      const r = wPomodoro.getBoundingClientRect();
      if (isPointInRect(mx, my, r, 4)) overAny = true;
    }

    if (smartUI.welcome.visible) {
      const r = wWelcome.getBoundingClientRect();
      if (isPointInRect(mx, my, r, 4)) overAny = true;
    }

    if (pluginsHost && pluginsHost.isVisible() && wPlugins) {
      const r = wPlugins.getBoundingClientRect();
      if (isPointInRect(mx, my, r, 4)) overAny = true;
    }

    return overAny;
  }

  // ----- iOS Liquid-Glass Smart Music Bar Logic -----
  function findActiveAndNextLyric(lines, posSec) {
    if (!lines || lines.length === 0) return { current: '', next: '' };
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].t <= posSec + 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    if (idx < 0) return { current: '', next: '' };
    return {
      current: lines[idx].text || '',
      next: idx + 1 < lines.length ? lines[idx + 1].text || '' : '',
    };
  }

  function syncMusicDOM() {
    const m = smartUI.music;
    if (!m.expanded) m.artworkExpanded = false;
    wMusic.classList.toggle('is-visible', m.visible);
    wMusic.classList.toggle('is-expanded', m.expanded);
    wMusic.classList.toggle('is-compact', !m.expanded);
    wMusic.classList.toggle('is-artwork-expanded', m.expanded && m.artworkExpanded);
    wMusic.classList.toggle('is-paused', m.status !== 'Playing');

    const title = m.title || '未播放音樂';
    const subParts = [];
    if (m.artist) subParts.push(m.artist);
    if (m.album && m.album !== m.title) subParts.push(m.album);
    const subText = subParts.join(' · ') || m.source || '';

    musicTitleEl.textContent = title;
    musicArtistEl.textContent = subText;
    musicMiniTitle.textContent = m.artist ? `${title} · ${m.artist}` : title;
    musicCoverLg.title = m.source ? `${m.source}｜點擊展開大封面` : '點擊展開大封面';

    const hasCover = Boolean(m.cover && m.cover.startsWith('data:image/'));
    if (hasCover) {
      if (musicCoverLgImg.src !== m.cover) {
        musicCoverLgImg.src = m.cover;
        musicCoverMiniImg.src = m.cover;
        musicBigArtImg.src = m.cover;
        musicAmbientImg.src = m.cover;
      }
    }
    musicCoverLg.classList.toggle('has-img', hasCover);
    musicCoverMini.classList.toggle('has-img', hasCover);
    musicBigArt.classList.toggle('has-img', hasCover);
    musicAmbient.classList.toggle('has-img', hasCover);

    const isPlaying = m.status === 'Playing';
    musicIconPause.style.display = isPlaying ? 'block' : 'none';
    musicIconPlay.style.display = isPlaying ? 'none' : 'block';

    musicBtnPrev.classList.toggle('is-disabled', !m.canPrev);
    musicBtnNext.classList.toggle('is-disabled', !m.canNext);
    musicBtnPlay.classList.toggle('is-disabled', !m.canToggle);
    // Hide Repeat cleanly when the player (e.g. Edge/Chrome browser) does not expose SMTC Repeat!
    musicBtnRepeat.classList.toggle('is-unsupported', !m.canRepeat);
    musicBtnRepeat.classList.toggle('is-disabled', false);
    musicBtnRepeat.classList.toggle('is-active', m.repeatMode === 'Track' || m.repeatMode === 'List');
    musicBtnRepeat.classList.toggle('is-repeat-track', m.repeatMode === 'Track');
    musicBtnRepeat.title =
      m.repeatMode === 'Track'
        ? '循環模式：單曲循環'
        : m.repeatMode === 'List'
          ? '循環模式：列表循環'
          : '循環模式：關閉（點擊切換）';
    musicBtnBeat.classList.toggle('is-beat-on', Boolean(m.beatEnabled));
    musicSeekZone.classList.toggle('no-seek', !(m.hasTimeline && m.canSeek));

    syncMusicTimelineAndLyrics();
  }

  function syncMusicTimelineAndLyrics() {
    const m = smartUI.music;
    if (m.hasTimeline && m.duration > 1) {
      const ratio = clamp(m.position / m.duration, 0, 1);
      const pct = `${(ratio * 100).toFixed(2)}%`;
      musicTimelineEl.classList.remove('is-hidden');
      musicMiniProgress.classList.remove('is-hidden');
      musicBarFill.style.width = pct;
      musicMiniProgressFill.style.width = pct;
      const curStr = formatAppleTime(m.position);
      const remSec = Math.max(0, m.duration - m.position);
      musicTimeCur.textContent = curStr;
      musicTimeDur.textContent = `-${formatAppleTime(remSec)}`;
      musicMiniTime.textContent = curStr;
      musicMiniTime.style.display = 'inline';
    } else {
      musicTimelineEl.classList.add('is-hidden');
      musicMiniProgress.classList.add('is-hidden');
      musicMiniProgressFill.style.width = '0%';
      musicMiniTime.style.display = 'none';
    }

    const pair = m.lyricsEnabled ? findActiveAndNextLyric(m.lyrics, m.position) : { current: '', next: '' };
    if (pair.current) {
      if (pair.current !== m.lastLyricShown) {
        m.lastLyricShown = pair.current;
        musicLyricText.textContent = pair.current;
      }
      if (pair.next !== m.lastNextLyricShown) {
        m.lastNextLyricShown = pair.next;
        musicLyricNext.textContent = pair.next;
      }
      musicLyricWrap.classList.add('has-lyric');
    } else {
      m.lastLyricShown = '';
      m.lastNextLyricShown = '';
      musicLyricNext.textContent = '';
      musicLyricWrap.classList.remove('has-lyric');
    }
  }

  function applyIncomingMedia(data) {
    const m = smartUI.music;
    if (!m.enabled) {
      if (m.visible && !m.previewActive) {
        m.visible = false;
        syncMusicDOM();
      }
      return;
    }
    if (!data || typeof data !== 'object') return;

    // Any real active playback immediately supersedes preview mode
    if (data.active && m.previewActive) {
      m.previewActive = false;
      m.previewTimer = 0;
    } else if (!data.active && m.previewActive) {
      return;
    }

    const prevKey = m.trackKey;
    const prevActive = m.active;
    const prevStatus = m.status;
    const nextTrackKey = data.trackKey || `${data.source || '音樂'}|${data.title || ''}|${data.artist || ''}`;
    const isSameTrack = prevActive && nextTrackKey === prevKey;

    m.active = Boolean(data.active);
    m.status = data.status || 'Stopped';
    m.source = data.source || '音樂';
    m.title = data.title || '';
    m.artist = data.artist || '';
    m.album = data.album || '';
    if (typeof data.cover === 'string') m.cover = data.cover;

    const incomingPos = typeof data.position === 'number' ? data.position : 0;
    const incomingDur = typeof data.duration === 'number' ? data.duration : 0;
    const incomingTick = typeof data.tlTick === 'number' ? data.tlTick : 0;
    m.duration = incomingDur;
    m.hasTimeline = Boolean(data.hasTimeline && m.duration > 1);
    m.canSeek = Boolean(data.canSeek && m.hasTimeline);

    // Anti-jump monotonic timeline sync:
    // On same track while Playing, only snap position if player explicitly updated its timeline (real seek)
    // or drift exceeds 2.4s (and outside our own 1.8s seek grace window)!
    if (!isSameTrack) {
      m.position = incomingPos;
      m.lastTlTick = incomingTick;
    } else if (m.seekGraceTimer <= 0) {
      const tickChanged = incomingTick > 0 && incomingTick !== m.lastTlTick;
      const statusChanged = m.status !== prevStatus;
      const drift = Math.abs(incomingPos - m.position);
      if (tickChanged || statusChanged || m.status !== 'Playing' || drift > 2.4) {
        m.position = incomingPos;
        m.lastTlTick = incomingTick;
      }
    }

    m.repeatMode = data.repeatMode || 'None';
    m.canRepeat = Boolean(data.canRepeat);
    m.canPrev = data.canPrev !== false;
    m.canNext = data.canNext !== false;
    m.canToggle = data.canToggle !== false;
    m.trackKey = nextTrackKey;

    if (m.active && m.title) {
      m.stoppedFadeTimer = 0;
      if (m.status === 'Playing') {
        m.pausedFadeTimer = 0;
        m.visible = true;
      }
      if (!prevActive || m.trackKey !== prevKey) {
        m.lyrics = [];
        m.lastLyricShown = '';
        m.lastNextLyricShown = '';
        m.visible = true;
        // Do NOT force-expand over user's cursor while dragging/pinching/airborne!
        if (!isPetUiBusyHidden() && m.collapseLockTimer <= 0) {
          m.expanded = true;
          m.autoExpandTimer = 3.2;
        } else {
          m.expanded = false;
          m.autoExpandTimer = 0;
        }
      }
    }
    syncMusicDOM();
    smartUI.posCache.music = '';
    layoutSmartWidgets();
  }

  function triggerMusicPreview() {
    const m = smartUI.music;
    m.previewActive = true;
    m.previewTimer = 14.0;
    m.active = true;
    m.status = 'Playing';
    m.source = '網易雲音樂';
    m.title = '夜に駆ける (群青之夜)';
    m.artist = 'YOASOBI';
    m.album = 'THE BOOK';
    m.cover = '';
    m.position = 108;
    m.duration = 261;
    m.hasTimeline = true;
    m.canSeek = true;
    m.repeatMode = 'List';
    m.canRepeat = true;
    m.canPrev = true;
    m.canNext = true;
    m.canToggle = true;
    m.trackKey = '__preview__';
    m.lyrics = [
      { t: 0, text: '沈むように溶けてゆくように' },
      { t: 105, text: '騒がしい日々に笑えない君に' },
      { t: 113, text: '思い付く限り眩しい明日を' },
      { t: 119, text: '明けない夜に落ちてゆく前に' },
    ];
    m.lastLyricShown = '';
    m.lastNextLyricShown = '';
    m.visible = true;
    m.expanded = true;
    m.collapseLockTimer = 0;
    m.hoverExpandTimer = 0;
    m.autoExpandTimer = 5.5;
    m.pausedFadeTimer = 0;
    m.stoppedFadeTimer = 0;
    syncMusicDOM();
  }

  musicBtnPlay.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = smartUI.music;
    if (m.previewActive) {
      m.status = m.status === 'Playing' ? 'Paused' : 'Playing';
      m.previewTimer = Math.max(m.previewTimer, 8.0);
      syncMusicDOM();
      return;
    }
    if (petAPI) petAPI.sendMediaCmd('toggle');
  });

  musicBtnPrev.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = smartUI.music;
    if (m.previewActive) {
      m.position = Math.max(0, m.position - 15);
      syncMusicTimelineAndLyrics();
      return;
    }
    if (petAPI) petAPI.sendMediaCmd('prev');
  });

  musicBtnNext.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = smartUI.music;
    if (m.previewActive) {
      m.position = Math.min(m.duration - 5, m.position + 15);
      syncMusicTimelineAndLyrics();
      return;
    }
    if (petAPI) petAPI.sendMediaCmd('next');
  });

  musicBtnRepeat.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = smartUI.music;
    if (m.previewActive) {
      m.repeatMode = m.repeatMode === 'None' ? 'Track' : m.repeatMode === 'Track' ? 'List' : 'None';
      syncMusicDOM();
      return;
    }
    if (petAPI) petAPI.sendMediaCmd('repeat');
  });

  musicBtnBeat.addEventListener('click', (e) => {
    e.stopPropagation();
    smartUI.music.beatEnabled = !smartUI.music.beatEnabled;
    if (petAPI && petAPI.toggleMusicBeat) {
      petAPI.toggleMusicBeat(smartUI.music.beatEnabled);
    }
    syncMusicDOM();
  });

  // Smooth Apple-style press-and-drag scrubbing + click-to-seek on Music timeline
  let musicScrubActive = false;
  let musicScrubPointerId = null;

  function calcSeekFromClientX(clientX) {
    const m = smartUI.music;
    const rect = musicSeekZone.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return { ratio, sec: ratio * m.duration };
  }

  function updateSeekTip(ratio, sec) {
    musicSeekTip.textContent = formatAppleTime(sec);
    musicSeekTip.style.left = `${(ratio * 100).toFixed(1)}%`;
    musicSeekZone.classList.add('is-seeking');
  }

  musicSeekZone.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const m = smartUI.music;
    if (!m.hasTimeline || !m.canSeek || m.duration <= 1) return;
    musicScrubActive = true;
    musicScrubPointerId = e.pointerId;
    m.collapseGraceTimer = 2.4;
    try {
      musicSeekZone.setPointerCapture(e.pointerId);
    } catch (_) {}
    const { ratio, sec } = calcSeekFromClientX(e.clientX);
    m.position = sec;
    m.seekGraceTimer = 2.2;
    updateSeekTip(ratio, sec);
    syncMusicTimelineAndLyrics();
  });

  musicSeekZone.addEventListener('pointermove', (e) => {
    const m = smartUI.music;
    if (!m.hasTimeline || !m.canSeek || m.duration <= 1) return;
    const { ratio, sec } = calcSeekFromClientX(e.clientX);
    updateSeekTip(ratio, sec);
    if (musicScrubActive) {
      m.position = sec;
      m.seekGraceTimer = 2.2;
      m.collapseGraceTimer = 2.4;
      syncMusicTimelineAndLyrics();
    }
  });

  function commitMusicScrub(e) {
    if (!musicScrubActive) return;
    if (musicScrubPointerId !== null && e.pointerId !== musicScrubPointerId) return;
    musicScrubActive = false;
    try {
      if (musicScrubPointerId !== null) musicSeekZone.releasePointerCapture(musicScrubPointerId);
    } catch (_) {}
    musicScrubPointerId = null;
    musicSeekZone.classList.remove('is-seeking');
    const m = smartUI.music;
    if (!m.hasTimeline || !m.canSeek || m.duration <= 1) return;
    const { sec } = calcSeekFromClientX(e.clientX);
    m.position = sec;
    m.seekGraceTimer = 1.8;
    syncMusicTimelineAndLyrics();
    if (!m.previewActive && petAPI) {
      petAPI.sendMediaCmd(`seek:${sec.toFixed(2)}`);
    }
  }

  musicSeekZone.addEventListener('pointerup', commitMusicScrub);
  musicSeekZone.addEventListener('pointercancel', commitMusicScrub);

  musicSeekZone.addEventListener('pointerleave', () => {
    if (!musicScrubActive) {
      musicSeekZone.classList.remove('is-seeking');
    }
  });

  musicSeekZone.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  musicCoverLg.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  musicCoverLg.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = smartUI.music;
    if (!m.expanded) return;
    m.artworkExpanded = !m.artworkExpanded;
    m.collapseGraceTimer = 2.0;
    syncMusicDOM();
    smartUI.posCache.music = '';
    layoutSmartWidgets();
  });

  musicBigArt.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  musicBigArt.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = smartUI.music;
    m.artworkExpanded = false;
    m.collapseGraceTimer = 1.8;
    syncMusicDOM();
    smartUI.posCache.music = '';
    layoutSmartWidgets();
  });

  musicBtnCollapse.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  musicBtnCollapse.addEventListener('click', (e) => {
    e.stopPropagation();
    const m = smartUI.music;
    m.expanded = false;
    m.artworkExpanded = false;
    m.autoExpandTimer = 0;
    m.hoverExpandTimer = 0;
    m.collapseGraceTimer = 0;
    // Lock hover-expand for 2.5s so collapsing NEVER bounces back open on the next frame!
    m.collapseLockTimer = 2.5;
    syncMusicDOM();
    smartUI.posCache.music = '';
    layoutSmartWidgets();
  });

  wMusic.addEventListener('click', () => {
    const m = smartUI.music;
    if (!m.expanded && m.visible && !isPetUiBusyHidden()) {
      m.expanded = true;
      m.collapseLockTimer = 0;
      m.hoverExpandTimer = 0;
      m.collapseGraceTimer = 2.2;
      syncMusicDOM();
      smartUI.posCache.music = '';
      layoutSmartWidgets();
    }
  });

  // ----- Mini Pomodoro Focus Timer Logic -----
  function syncPomodoroDOM() {
    const p = smartUI.pomo;
    const isCelebrate = !p.active && p.celebrateTimer > 0;
    p.visible = p.active || isCelebrate;
    wPomodoro.classList.toggle('is-visible', p.visible);
    wPomodoro.classList.toggle('is-paused', p.active && p.paused);
    wPomodoro.classList.toggle('is-break', p.active && p.isBreak);
    wPomodoro.classList.toggle('is-celebrate', isCelebrate);

    if (p.active) {
      pomoTimeEl.textContent = formatMMSS(Math.ceil(p.remainingSec));
      const prog = p.totalSec > 0 ? clamp(1 - p.remainingSec / p.totalSec, 0, 1) : 0;
      pomoProgressFill.style.width = `${(prog * 100).toFixed(2)}%`;
      pomoIconPause.style.display = p.paused ? 'none' : 'block';
      pomoIconPlay.style.display = p.paused ? 'block' : 'none';
    }
  }

  function startPomodoro(seconds, isBreak = false) {
    const p = smartUI.pomo;
    p.totalSec = Math.max(5, Math.round(seconds));
    p.remainingSec = p.totalSec;
    p.active = true;
    p.paused = false;
    p.isBreak = Boolean(isBreak);
    p.celebrateTimer = 0;
    if (petAPI) petAPI.notifyPomodoroState({ active: true, paused: false });
    syncPomodoroDOM();
  }

  function togglePomodoroPause() {
    const p = smartUI.pomo;
    if (!p.active) return;
    p.paused = !p.paused;
    if (petAPI) petAPI.notifyPomodoroState({ active: true, paused: p.paused });
    syncPomodoroDOM();
  }

  function stopPomodoro() {
    const p = smartUI.pomo;
    p.active = false;
    p.paused = false;
    p.celebrateTimer = 0;
    if (petAPI) petAPI.notifyPomodoroState({ active: false, paused: false });
    syncPomodoroDOM();
  }

  wPomodoro.addEventListener('click', (e) => {
    if (e.target.closest('#pomo-stop')) return;
    if (smartUI.pomo.active) {
      togglePomodoroPause();
    } else if (smartUI.pomo.celebrateTimer > 0) {
      smartUI.pomo.celebrateTimer = 0;
      syncPomodoroDOM();
    }
  });

  pomoStopBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    stopPomodoro();
  });

  // ----- Smart Sedentary Nudge Logic -----
  function showSedentaryNudge(minutes = 50) {
    const s = smartUI.sedentary;
    s.minutes = Math.max(1, Math.round(minutes || 50));
    sedTitleEl.textContent = `已連續專注 ${s.minutes} 分鐘囉`;
    s.visible = true;
    s.timer = 6.5;
    wSedentary.classList.add('is-visible');
  }

  function hideSedentaryNudge() {
    smartUI.sedentary.visible = false;
    smartUI.sedentary.timer = 0;
    wSedentary.classList.remove('is-visible');
  }

  sedCloseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hideSedentaryNudge();
  });

  // ----- First-Run Welcome Guide Card Logic -----
  function showWelcomeCard() {
    if (!wWelcome) return;
    smartUI.welcome.visible = true;
    wWelcome.classList.add('is-visible');
    smartUI.posCache.welcome = '';
    layoutSmartWidgets();
  }

  function dismissWelcomeCard(celebrate = true) {
    if (!wWelcome) return;
    smartUI.welcome.visible = false;
    wWelcome.classList.remove('is-visible');
    if (petAPI && petAPI.dismissWelcome) petAPI.dismissWelcome();
    if (celebrate) triggerHappyClick();
  }

  if (welcomeOkBtn) {
    welcomeOkBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissWelcomeCard(true);
    });
  }
  if (welcomeCloseBtn) {
    welcomeCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissWelcomeCard(false);
    });
  }

  // ----- Per-Frame Smart Widget Timers + Smooth Timeline Interpolation -----
  function updateSmartWidgets(dt) {
    // 1. Music Bar auto-lifecycle & smooth progress interpolation
    const m = smartUI.music;
    if (m.previewActive) {
      m.previewTimer -= dt;
      if (m.previewTimer <= 0 && !m.hovered) {
        m.previewActive = false;
        m.active = false;
        m.status = 'Stopped';
        m.visible = false;
        syncMusicDOM();
      }
    }

    if (m.seekGraceTimer > 0) m.seekGraceTimer = Math.max(0, m.seekGraceTimer - dt);
    if (m.collapseLockTimer > 0) m.collapseLockTimer = Math.max(0, m.collapseLockTimer - dt);

    if (m.visible) {
      if (m.status === 'Playing' && m.hasTimeline && !musicScrubActive) {
        m.position = Math.min(m.duration, m.position + dt);
        syncMusicTimelineAndLyrics();
      }

      // Hover-intent expansion (320ms steady hover on compact pill -> prevents accidental head-pat popups!)
      if (!m.expanded && m.hovered && m.collapseLockTimer <= 0 && !isPetUiBusyHidden()) {
        m.hoverExpandTimer += dt;
        if (m.hoverExpandTimer >= 0.32) {
          m.hoverExpandTimer = 0;
          m.expanded = true;
          m.collapseGraceTimer = 1.6;
          syncMusicDOM();
          smartUI.posCache.music = '';
          layoutSmartWidgets();
        }
      } else {
        m.hoverExpandTimer = 0;
      }

      if (m.expanded) {
        if (m.autoExpandTimer > 0) {
          m.autoExpandTimer -= dt;
          if (m.autoExpandTimer <= 0 && !m.hovered) {
            m.expanded = false;
            syncMusicDOM();
            smartUI.posCache.music = '';
            layoutSmartWidgets();
          }
        } else if (!m.hovered && !musicScrubActive) {
          m.collapseGraceTimer -= dt;
          if (m.collapseGraceTimer <= 0) {
            m.expanded = false;
            syncMusicDOM();
            smartUI.posCache.music = '';
            layoutSmartWidgets();
          }
        }
      }

      if (!m.active || m.status === 'Stopped' || m.status === 'Closed') {
        m.stoppedFadeTimer += dt;
        if (m.stoppedFadeTimer >= 1.1 && !m.hovered) {
          m.visible = false;
          m.expanded = false;
          syncMusicDOM();
        }
      } else if (m.status === 'Paused') {
        if (!m.hovered) {
          m.pausedFadeTimer += dt;
          if (m.pausedFadeTimer >= 8.0) {
            m.visible = false;
            m.expanded = false;
            syncMusicDOM();
          }
        } else {
          m.pausedFadeTimer = 0;
        }
      }
    }

    // 2. Pomodoro Countdown & Finish Celebration
    const p = smartUI.pomo;
    if (p.active && !p.paused) {
      const prevSec = Math.ceil(p.remainingSec);
      p.remainingSec -= dt;
      if (p.remainingSec <= 0) {
        const wasBreak = p.isBreak;
        p.active = false;
        p.paused = false;
        p.isBreak = false;
        p.remainingSec = 0;
        p.celebrateTimer = 6.5;
        pomoCelebrateText.textContent = wasBreak ? '休息結束！繼續加油' : '專注完成！休息 5 分鐘';
        if (petAPI) petAPI.notifyPomodoroState({ active: false, paused: false });
        playMicroSfx('chime');
        triggerHappyClick();
        spawnParticles(pet.x, pet.y - pet.displaySize * 0.78, 16, 'stars');
        syncPomodoroDOM();
      } else if (Math.ceil(p.remainingSec) !== prevSec) {
        syncPomodoroDOM();
      } else if (p.totalSec > 0) {
        const prog = clamp(1 - p.remainingSec / p.totalSec, 0, 1);
        pomoProgressFill.style.width = `${(prog * 100).toFixed(2)}%`;
      }
    } else if (p.celebrateTimer > 0) {
      p.celebrateTimer -= dt;
      if (p.celebrateTimer <= 0) {
        p.celebrateTimer = 0;
        syncPomodoroDOM();
      }
    }

    // 3. Sedentary Nudge Auto-Fade
    const s = smartUI.sedentary;
    if (s.visible && !s.hovered) {
      s.timer -= dt;
      if (s.timer <= 0) {
        hideSedentaryNudge();
      }
    }
  }

  // ----- Non-Overlapping Spatial Anchoring Around Pet -----
  function setWidgetPos(el, cacheKey, x, y) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const val = `translate3d(${rx}px, ${ry}px, 0)`;
    if (smartUI.posCache[cacheKey] !== val) {
      smartUI.posCache[cacheKey] = val;
      el.style.transform = val;
    }
  }

  let lastBusyHidden = false;
  let lastWidgetLayoutKey = '';

  function layoutSmartWidgets(force = false) {
    if (!uiLayer) return;
    const busyNow = isPetUiBusyHidden();
    if (busyNow !== lastBusyHidden) {
      lastBusyHidden = busyNow;
      uiLayer.classList.toggle('pet-busy-hide', busyNow);
    }

    const visPomo = smartUI.pomo.visible;
    const visMusic = smartUI.music.visible;
    const visSed = smartUI.sedentary.visible;
    const visWelcome = Boolean(smartUI.welcome.visible && wWelcome);
    const visPlugins = Boolean(pluginsHost && pluginsHost.isVisible() && wPlugins);
    if (!visPomo && !visMusic && !visSed && !visWelcome && !visPlugins) return;

    const s = pet.displaySize / SPRITE_SIZE;
    const cx = pet.isDragging ? pet.pinchX + pet.poseSlideX : pet.x;
    let headTopY;
    if (pet.isDragging) {
      headTopY = (pet.pinchY + pet.poseSlideY) - 46 * s;
    } else if (pet.isFallingFromDrag) {
      headTopY = pet.y - 440 * s;
    } else if (activeChar.rigType === 0) {
      const topH = clamp(FEET_Y - activeChar.autoTopY, 160, 470);
      headTopY = pet.y - topH * s;
    } else if (pet.posture === 'sitting') {
      headTopY = pet.y - 456 * s;
    } else {
      headTopY = pet.y - 448 * s;
    }

    // Skip expensive offsetWidth/offsetHeight layout reads when position & widget states haven't changed!
    const musicMode = visMusic ? (smartUI.music.expanded ? (smartUI.music.artworkExpanded ? 3 : 2) : 1) : 0;
    const hasLyric = smartUI.music.lastLyricShown ? 1 : 0;
    const layoutKey = `${Math.round(cx)}|${Math.round(headTopY)}|${viewW}|${visPomo ? (smartUI.pomo.celebrateTimer > 0 ? 2 : 1) : 0}|${musicMode}|${hasLyric}|${visSed ? 1 : 0}|${visWelcome ? 1 : 0}|${visPlugins ? pluginsHost.count() : 0}`;
    if (!force && layoutKey === lastWidgetLayoutKey) return;
    lastWidgetLayoutKey = layoutKey;

    const padEdge = 12;
    let stackBottomY = Math.max(54, headTopY - 24);

    // 1. Pomodoro pill sits closest above her head
    if (visPomo) {
      const w = wPomodoro.offsetWidth || 124;
      const h = wPomodoro.offsetHeight || 32;
      const px = clamp(cx - w * 0.5, padEdge, Math.max(padEdge, viewW - w - padEdge));
      const py = Math.max(padEdge, stackBottomY - h);
      setWidgetPos(wPomodoro, 'pomo', px, py);
      stackBottomY = py - 8;
    }

    // 2. Smart Music Bar (compact pill OR expanded card stays anchored cleanly above head so hover NEVER jumps!)
    if (visMusic) {
      const w = wMusic.offsetWidth || (smartUI.music.expanded ? 312 : 230);
      const h = wMusic.offsetHeight || (smartUI.music.expanded ? 156 : 36);
      const mx = clamp(cx - w * 0.5, padEdge, Math.max(padEdge, viewW - w - padEdge));
      const my = Math.max(padEdge, stackBottomY - h);
      setWidgetPos(wMusic, 'music', mx, my);
      stackBottomY = my - 8;
    }

    // 3. Sedentary Nudge floats cleanly above any active head-top pill
    if (visSed) {
      const w = wSedentary.offsetWidth || 268;
      const h = wSedentary.offsetHeight || 58;
      const sx = clamp(cx - w * 0.5, padEdge, Math.max(padEdge, viewW - w - padEdge));
      const sy = Math.max(padEdge, stackBottomY - h);
      setWidgetPos(wSedentary, 'sed', sx, sy);
      stackBottomY = sy - 8;
    }

    // 4. First-Run Welcome Onboarding Guide sits cleanly above her head
    if (visWelcome) {
      const w = wWelcome.offsetWidth || 312;
      const h = wWelcome.offsetHeight || 226;
      const wx = clamp(cx - w * 0.5, padEdge, Math.max(padEdge, viewW - w - padEdge));
      const wy = Math.max(padEdge, stackBottomY - h);
      setWidgetPos(wWelcome, 'welcome', wx, wy);
      stackBottomY = wy - 8;
    }

    // 5. Modular Plugin Widget Capsules stack cleanly above existing widgets
    if (visPlugins) {
      const w = wPlugins.offsetWidth || 244;
      const h = wPlugins.offsetHeight || 64;
      const px = clamp(cx - w * 0.5, padEdge, Math.max(padEdge, viewW - w - padEdge));
      const py = Math.max(padEdge, stackBottomY - h);
      setWidgetPos(wPlugins, 'plugins', px, py);
      stackBottomY = py - 8;
    }

    smartUI.lastStackTopY = stackBottomY;
  }

  window.addEventListener('resize', () => {
    resizeCanvases(window.innerWidth, window.innerHeight);
  });

  if (petAPI) {
    petAPI.onState((state) => {
      if (state.mode) pet.mode = state.mode;
      if (state.posture && state.posture !== pet.posture) {
        setPosture(state.posture, true);
      }
      if (state.sizeKey) pet.sizeKey = state.sizeKey;
      if (typeof state.musicBarEnabled === 'boolean') {
        smartUI.music.enabled = state.musicBarEnabled;
        if (!smartUI.music.enabled && !smartUI.music.previewActive) {
          smartUI.music.visible = false;
          smartUI.music.expanded = false;
          syncMusicDOM();
        }
      }
      if (typeof state.lyricsEnabled === 'boolean') {
        smartUI.music.lyricsEnabled = state.lyricsEnabled;
        syncMusicTimelineAndLyrics();
      }
      if (typeof state.musicBeatEnabled === 'boolean') {
        smartUI.music.beatEnabled = state.musicBeatEnabled;
        syncMusicDOM();
      }
      if (state.uiTheme === 'ios-light' || state.uiTheme === 'ios-dark' || state.uiTheme === 'warm-editorial' || state.uiTheme === 'custom') {
        applyUiTheme(state.uiTheme, state.customTheme);
      }
      if (typeof state.sfxEnabled === 'boolean') {
        pet.sfxEnabled = state.sfxEnabled;
      }
      if (typeof state.sedentaryEnabled === 'boolean') {
        smartUI.sedentary.enabled = state.sedentaryEnabled;
      }
      if (typeof state.ecoIdleFps === 'boolean') {
        ecoIdleFps = state.ecoIdleFps;
      }
      if (typeof state.clickThroughLock === 'boolean') {
        const prevLock = pet.clickThroughLock;
        pet.clickThroughLock = state.clickThroughLock;
        if (pet.clickThroughLock) {
          pet.isDragging = false;
          pet.isPinchingCheek = false;
          pet.pointerDown = false;
          pet.isHovered = false;
          glCanvas.style.cursor = 'default';
        }
        if (prevLock !== pet.clickThroughLock) {
          pet.toastText = pet.clickThroughLock
            ? '已鎖定穿透｜按 Ctrl+Alt+L 或點右下角系統匣解鎖'
            : '已解除穿透鎖定，可以正常互動囉！';
          pet.toastDuration = pet.clickThroughLock ? 3.2 : 1.8;
          pet.toastTimer = pet.toastDuration;
        }
      }
      if (typeof state.isHidden === 'boolean') {
        pet.isHidden = state.isHidden;
      }
      if (typeof state.displaySize === 'number') {
        pet.displaySize = state.displaySize;
        const { minX, maxX } = getHorizontalBounds();
        pet.x = clamp(pet.x, minX, maxX);
        if (!pet.isDragging && !pet.isAirborne) {
          pet.y = getRestY();
        }
      }
    });

    petAPI.onWorkAreaChanged((area) => {
      resizeCanvases(area.width, area.height, area.taskbarTopY);
    });

    petAPI.onResetPosition(() => {
      resetPosition();
    });

    if (petAPI.onResetPointer) {
      petAPI.onResetPointer(() => {
        abortStuckPointer();
      });
    }

    petAPI.onGlobalCursor((pos) => {
      if (typeof pos.mainIgnoring === 'boolean') {
        pet.lastMainIgnoring = pos.mainIgnoring;
      }
      const movedDist = Math.hypot(pos.x - pet.globalCursorX, pos.y - pet.globalCursorY);
      const moved = movedDist > 0.5;
      pet.globalCursorX = pos.x;
      pet.globalCursorY = pos.y;
      if (moved) {
        pet.lastCursorMoveTime = elapsed;
      }
      // Auto-heal genuinely dropped pointerup / lost capture WITHOUT ever dropping mid-air during slow holds!
      // Only trigger during active drag when cursor moved intentionally (>=6px) with zero DOM pointermove for >700ms!
      const nowMs = performance.now();
      if (
        pet.pointerDown &&
        ((movedDist >= 6.0 && nowMs - pet.lastPointerEventTime > 700) ||
          (!pet.isDragging && !pet.isPinchingCheek && nowMs - pet.downTime > 1800))
      ) {
        abortStuckPointer();
      }
      if (!qcFrozen && !pet.isDragging && !pet.isPinchingCheek && !pet.pointerDown) {
        if (pos.blockedByChild) {
          pet.isHovered = false;
          setIgnoreMouse(true);
          glCanvas.style.cursor = 'default';
        } else {
          updateHoverFromCoords(pos.x, pos.y);
        }
      }
    });

    petAPI.onMediaUpdate((data) => {
      applyIncomingMedia(data);
    });

    petAPI.onLyricsUpdate((payload) => {
      if (!payload || !payload.trackKey) return;
      if (payload.trackKey === smartUI.music.trackKey) {
        smartUI.music.lyrics = Array.isArray(payload.lines) ? payload.lines : [];
        syncMusicTimelineAndLyrics();
      }
    });

    petAPI.onPomodoroCmd((cmd) => {
      if (!cmd || !cmd.action) return;
      if (cmd.action === 'start') {
        startPomodoro((cmd.minutes || 25) * 60, false);
      } else if (cmd.action === 'start-break') {
        startPomodoro((cmd.minutes || 5) * 60, true);
      } else if (cmd.action === 'start-demo') {
        startPomodoro(cmd.minutes || 10, false);
      } else if (cmd.action === 'toggle-pause') {
        togglePomodoroPause();
      } else if (cmd.action === 'stop') {
        stopPomodoro();
      }
    });

    petAPI.onSedentaryNudge((data) => {
      showSedentaryNudge(data && data.minutes ? data.minutes : 50);
    });

    if (petAPI.onCelebrate) {
      petAPI.onCelebrate(() => {
        playMicroSfx('chime');
        triggerHappyClick();
      });
    }

    if (petAPI.onCharacterChanged) {
      petAPI.onCharacterChanged((pack) => {
        loadCharacterPack(pack, true).catch((err) => {
          console.error('[ChibiPet] Failed to switch character pack:', err);
        });
      });
    }

    if (petAPI.onEcoPause) {
      petAPI.onEcoPause((paused) => {
        ecoPaused = Boolean(paused);
        if (!ecoPaused) {
          lastFrameTime = performance.now();
          lastFxKey = '';
          ensureLoopRunning();
        }
      });
    }

    petAPI.onPreviewWidget((kind) => {
      if (kind === 'music') {
        triggerMusicPreview();
      }
    });

    if (petAPI.onShowWelcome) {
      petAPI.onShowWelcome(() => {
        showWelcomeCard();
      });
    }

    if (petAPI.onToast) {
      petAPI.onToast((text) => {
        showToast(text, 2.5);
      });
    }

    if (petAPI.onAiEmotion) {
      petAPI.onAiEmotion((emotion) => {
        const em = String(emotion || '').toLowerCase();
        if (em === 'happy' || em === 'bounce') {
          triggerHappyClick();
        } else if (em === 'shy') {
          pet.patTimer = 1.85;
          pet.patBlush = 1.0;
          pet.headTiltVel += (Math.random() < 0.5 ? -1 : 1) * 1.8;
          spawnParticles(pet.x, pet.y - pet.displaySize * 0.80, 5, 'hearts');
        } else if (em === 'pout') {
          pet.poutTimer = 1.35;
          pet.headTiltVel += (Math.random() < 0.5 ? -1 : 1) * 3.8;
          pet.hairSwayVel += (Math.random() < 0.5 ? -1 : 1) * 34;
          spawnAngerVein(pet.x + pet.displaySize * 0.19, pet.y - pet.displaySize * 0.80);
          playMicroSfx('pop');
        } else if (em === 'sit') {
          setPosture('sitting', true);
        } else if (em === 'stand') {
          setPosture('standing', true);
        }
      });
    }

    if (petAPI.onPluginsUpdate) {
      petAPI.onPluginsUpdate((widgets) => {
        if (pluginsHost) pluginsHost.render(widgets);
      });
    }

    if (petAPI.onDialoguesUpdate) {
      petAPI.onDialoguesUpdate((dlg) => {
        if (dialogueCtrl) dialogueCtrl.setDialogues(dlg);
      });
    }
  }

  // Internal QC pose renderer for automated real Electron WebGL2 visual verification
  window.__petQC = {
    isReady: () => assetsReady,
    getState: () => ({
      x: pet.x,
      y: pet.y,
      viewW,
      viewH,
      globalCursorX: pet.globalCursorX,
      globalCursorY: pet.globalCursorY,
      lookX: pet.lookX,
      lookY: pet.lookY,
      headTiltDeg: (pet.headTilt * 180) / Math.PI,
      bodyLean: pet.bodyLean,
      posture: pet.posture,
    }),
    renderPose: (opts = {}) => {
      qcFrozen = true;
      pet.displaySize = opts.displaySize || 256;
      if (typeof opts.taskbarTopY === 'number') {
        taskbarTopY = opts.taskbarTopY;
      }
      pet.posture = opts.posture || 'standing';
      pet.x = viewW * 0.5;
      pet.y = opts.posture === 'sitting' ? getSittingY() : getGroundY();
      pet.isDragging = Boolean(opts.dangling);
      pet.isHighLift = Boolean(opts.highLift);
      pet.targetHighLift = Boolean(opts.highLift);
      pet.poseSlideX = opts.poseSlideX || 0;
      pet.poseSlideY = opts.poseSlideY || 0;
      pet.dangleSquash = opts.dangleSquash || 0;
      pet.clothPullX = opts.clothPullX || 0;
      pet.clothPullY = opts.clothPullY || 0;
      pet.dizzySpin = opts.dizzySpin || 0;
      pet.dizzyEnergy = opts.dizzyEnergy || 0;
      if (opts.time !== undefined) elapsed = opts.time;
      pet.isFallingFromDrag = Boolean(opts.falling);
      pet.isAirborne = Boolean(opts.falling);
      pet.fallTilt = ((opts.fallTiltDeg || 0) * Math.PI) / 180;
      pet.fallWind = opts.fallWind !== undefined ? opts.fallWind : 0.85;
      pet.vx = opts.vx || 0;
      pet.vy = opts.vy || 0;
      if (opts.x !== undefined) pet.x = opts.x;
      if (opts.y !== undefined) pet.y = opts.y;
      pet.lookX = opts.lookX || 0;
      pet.lookY = opts.lookY || 0;
      pet.headTilt = ((opts.headTiltDeg || 0) * Math.PI) / 180;
      pet.headBounceY = opts.headBounceY || 0;
      pet.bodySquash = opts.bodySquash || 0;
      pet.bodyLean = (opts.lookX || 0) * 0.032;
      pet.hairSway = opts.hairSway || 0;
      pet.hairFloat = opts.hairFloat || 0;
      pet.coatSway = opts.coatSway !== undefined ? opts.coatSway : (opts.hairSway || 0) * 0.5;
      pet.coatFloat = opts.coatFloat !== undefined ? opts.coatFloat : (opts.hairFloat || 0);
      pet.blinkAmount = opts.blink || 0;
      pet.happyBlend = opts.happy || 0;
      pet.legPhase = opts.legPhase || 0;
      pet.legAmp = opts.legAmp !== undefined ? opts.legAmp : 0.13;
      pet.cheekOriginX = opts.cheekOriginX || 193;
      pet.cheekOriginY = opts.cheekOriginY || 206;
      pet.cheekPullX = opts.cheekPullX || 0;
      pet.cheekPullY = opts.cheekPullY || 0;
      pet.cheekBlush = opts.cheekBlush || 0;
      pet.patBlush = opts.patBlush || 0;
      pet.dangleAngle = ((opts.dangleDeg || 0) * Math.PI) / 180;
      pet.whipBend = opts.whipBend || 0;
      pet.pinchX = opts.pinchX !== undefined ? opts.pinchX : viewW * 0.5;
      pet.pinchY = opts.pinchY !== undefined ? opts.pinchY : 120;
      particles.length = 0;
      if (opts.spawnAnger) {
        spawnAngerVein(pet.x + pet.displaySize * 0.19, pet.y - pet.displaySize * 0.78);
        for (let i = 0; i < 6; i++) updateParticles(0.02);
      } else if (opts.spawnStars) {
        spawnParticles(pet.x, pet.y - pet.displaySize * 0.72, 12, 'mixed');
        for (let i = 0; i < 12; i++) updateParticles(0.02);
      }
      render();
    },
    setSmartWidgets: (opts = {}) => {
      if (opts.theme === 'ios-light' || opts.theme === 'ios-dark' || opts.theme === 'warm-editorial' || opts.theme === 'custom') {
        applyUiTheme(opts.theme, opts.customTheme);
      }
      // Reset all widgets cleanly first
      smartUI.music.visible = false;
      smartUI.music.expanded = false;
      smartUI.music.artworkExpanded = false;
      smartUI.music.previewActive = false;
      smartUI.pomo.active = false;
      smartUI.pomo.paused = false;
      smartUI.pomo.celebrateTimer = 0;
      smartUI.pomo.visible = false;
      smartUI.sedentary.visible = false;
      smartUI.welcome.visible = false;
      wMusic.classList.remove('is-visible');
      wPomodoro.classList.remove('is-visible', 'is-celebrate', 'is-paused', 'is-break');
      wSedentary.classList.remove('is-visible');
      if (wWelcome) wWelcome.classList.remove('is-visible');

      if (opts.music) {
        const m = smartUI.music;
        m.active = true;
        m.visible = true;
        m.expanded = Boolean(opts.music.expanded);
        m.artworkExpanded = Boolean(opts.music.artworkExpanded);
        m.status = opts.music.status || 'Playing';
        m.source = opts.music.source || '網易雲音樂';
        m.title = opts.music.title || '夜に駆ける (群青之夜)';
        m.artist = opts.music.artist || 'YOASOBI';
        m.album = opts.music.album || 'THE BOOK';
        m.cover = opts.music.cover || '';
        m.position = opts.music.position !== undefined ? opts.music.position : 108;
        m.duration = opts.music.duration !== undefined ? opts.music.duration : 261;
        m.hasTimeline = opts.music.hasTimeline !== false;
        m.canSeek = opts.music.canSeek !== false;
        m.beatEnabled = Boolean(opts.music.beatEnabled);
        m.repeatMode = opts.music.repeatMode || 'List';
        m.canRepeat = true;
        m.canPrev = true;
        m.canNext = true;
        m.canToggle = true;
        m.lyricsEnabled = true;
        if (Array.isArray(opts.music.lyrics)) {
          m.lyrics = opts.music.lyrics;
        } else if (opts.music.lyric) {
          m.lyrics = opts.music.nextLyric
            ? [{ t: 0, text: opts.music.lyric }, { t: 999, text: opts.music.nextLyric }]
            : [{ t: 0, text: opts.music.lyric }];
        } else {
          m.lyrics = [];
        }
        m.lastLyricShown = '';
        m.lastNextLyricShown = '';
        syncMusicDOM();
        if (opts.music.spawnNote) {
          spawnMusicNote(pet.x, pet.y - pet.displaySize * 0.72);
          spawnMusicNote(pet.x, pet.y - pet.displaySize * 0.75);
          for (let i = 0; i < 6; i++) updateParticles(0.03);
          renderOverlayFX();
        }
      }
      if (opts.pomodoro) {
        const p = smartUI.pomo;
        if (opts.pomodoro.celebrate) {
          p.active = false;
          p.celebrateTimer = 6.0;
          pomoCelebrateText.textContent = opts.pomodoro.text || '專注完成！休息 5 分鐘';
        } else {
          p.active = true;
          p.paused = Boolean(opts.pomodoro.paused);
          p.totalSec = opts.pomodoro.totalSec || 1500;
          p.remainingSec = opts.pomodoro.remainingSec !== undefined ? opts.pomodoro.remainingSec : 1458;
        }
        syncPomodoroDOM();
      }
      if (opts.sedentary) {
        showSedentaryNudge(opts.sedentary.minutes || 50);
      }
      if (opts.welcome) {
        showWelcomeCard();
      }
      smartUI.posCache = { pomo: '', music: '', sed: '', welcome: '' };
      layoutSmartWidgets(true);
      if (opts.toast) {
        pet.toastText = String(opts.toast);
        pet.toastDuration = 4.0;
        pet.toastTimer = 3.2; // full opacity for QC inspection
        renderOverlayFX();
      }
    },
    loadCharacterPack: (pack, isHotSwap = false) => loadCharacterPack(pack, isHotSwap),
    getActiveChar: () => ({
      id: activeChar.id,
      name: activeChar.name,
      rigType: activeChar.rigType,
      autoTopY: activeChar.autoTopY,
      capabilities: { ...activeChar.capabilities },
    }),
  };

  async function init() {
    let savedXRatio = 0.78;
    let initialCharPack = null;
    let hasSeenWelcome = true;
    if (petAPI) {
      const cfg = await petAPI.getInit();
      initialCharPack = cfg.character || null;
      pet.mode = cfg.mode;
      pet.posture = cfg.posture || 'standing';
      pet.sizeKey = cfg.sizeKey;
      pet.displaySize = cfg.displaySize;
      pet.sfxEnabled = Boolean(cfg.sfxEnabled);
      pet.clickThroughLock = Boolean(cfg.clickThroughLock);
      pet.isHidden = Boolean(cfg.isHidden);
      hasSeenWelcome = Boolean(cfg.hasSeenWelcome);
      if (typeof cfg.musicBarEnabled === 'boolean') smartUI.music.enabled = cfg.musicBarEnabled;
      if (typeof cfg.lyricsEnabled === 'boolean') smartUI.music.lyricsEnabled = cfg.lyricsEnabled;
      if (typeof cfg.musicBeatEnabled === 'boolean') smartUI.music.beatEnabled = cfg.musicBeatEnabled;
      if (cfg.uiTheme === 'ios-light' || cfg.uiTheme === 'ios-dark' || cfg.uiTheme === 'warm-editorial' || cfg.uiTheme === 'custom') {
        applyUiTheme(cfg.uiTheme, cfg.customTheme);
      }
      if (typeof cfg.sedentaryEnabled === 'boolean') smartUI.sedentary.enabled = cfg.sedentaryEnabled;
      if (typeof cfg.ecoIdleFps === 'boolean') ecoIdleFps = cfg.ecoIdleFps;
      if (typeof cfg.xRatio === 'number' && Number.isFinite(cfg.xRatio)) {
        savedXRatio = cfg.xRatio;
      }
      resizeCanvases(cfg.width, cfg.height, cfg.taskbarTopY);
      if (pluginsHost && Array.isArray(cfg.plugins)) {
        pluginsHost.render(cfg.plugins);
      }
    } else {
      resizeCanvases(window.innerWidth, window.innerHeight, window.innerHeight);
    }

    const { minX, maxX } = getHorizontalBounds();
    pet.x = clamp(viewW * savedXRatio, minX, maxX);
    pet.y = getRestY();

    await loadCharacterPack(initialCharPack, false);
    pet.y = getRestY();
    ensureLoopRunning();
    if (dialogueCtrl) {
      dialogueCtrl.startHourlyWatcher(() => assetsReady && !pet.isHidden && !qcFrozen);
    }

    if (petAPI && !qcFrozen && assetsReady) {
      if (!hasSeenWelcome) {
        setTimeout(() => {
          if (!qcFrozen && assetsReady) showWelcomeCard();
        }, 420);
      } else {
        setTimeout(() => {
          if (assetsReady) showTimeGreeting();
        }, 700);
      }
    }
  }

  init().catch((err) => {
    window.__petInitError = String(err && err.stack ? err.stack : err);
    console.error('[ChibiPet] WebGL2 Live2D initialization failed:', err);
  });
})();
