(() => {
  'use strict';

  const petAPI = window.petAPI || null;
  const i18n = window.ChibiI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : String(key || ''));

  const StageMod = window.ChibiWebGLStage;
  const PhysicsMod = window.ChibiPhysicsEngine;
  const LayoutMod = window.ChibiWidgetLayout;
  const MusicMod = window.ChibiMusicBar;

  if (!StageMod || !PhysicsMod || !LayoutMod || !MusicMod) {
    console.error('[ChibiPet] Missing required renderer submodules.');
    return;
  }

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
  } = StageMod.SPRITE_CONSTANTS;

  const { clamp, randRange } = PhysicsMod;
  const { isPointInRect } = LayoutMod;

  const shadowCanvas = document.getElementById('pet-shadow');
  const glCanvas = document.getElementById('pet-gl');
  const fxCanvas = document.getElementById('pet-fx');
  const uiLayer = document.getElementById('pet-ui');
  const wPlugins = document.getElementById('w-plugins');

  let viewW = window.innerWidth || 1280;
  let viewH = window.innerHeight || 720;
  let taskbarTopY = viewH; // Exact top edge of Windows taskbar in CSS px
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function getViewport() {
    return { viewW, viewH, taskbarTopY, dpr };
  }

  const activeChar = {
    id: 'mask_girl',
    name: t('pet.defaultCharacter'),
    rigProfile: 'mask_girl_full',
    rigType: 1, // 1 = mask_girl_full, 3 = parametric_9pose, 2 = custom_calibrated, 0 = generic
    parametricRig: null,
    autoAlign: false,
    autoTopY: 42,
    autoBounds: { minX: 96, maxX: 416, minY: 42, maxY: 490 },
    sitAutoTopY: 42,
    sitAutoBounds: { minX: 96, maxX: 416, minY: 42, maxY: 486 },
    hasCustomHeadRegion: false,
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
      blink: true,
      happy: true,
      sitting: true,
      sittingBlink: true,
      sittingHappy: true,
      dangling: true,
      danglingHigh: true,
      falling: true,
      cheekPinch: true,
    },
    layeredReady: {
      high: false,
      highHead: false,
      low: false,
    },
    headRegion: { minX: 130, maxX: 375, minY: 30, maxY: 176 },
    sitHeadRegion: { minX: 130, maxX: 375, minY: 30, maxY: 176 },
    cheeks: {
      standing: { leftX: 193, rightX: 291, y: 206 },
      sitting: { leftX: 194, rightX: 290, y: 210 },
    },
  };

  // =========================================================================
  // Live2D Physics, Sitting Leg-Swing, Cheek Pinching & Smart Widget State
  // =========================================================================
  const pet = {
    mode: 'live2d', // 'live2d' | 'quiet'
    posture: 'standing', // 'standing' | 'sitting'
    pendingPosture: null,
    pendingPostureFromRemote: false,
    postureSwapTimer: 0,
    displaySize: 256,
    singleImageMotion: 'standard', // 'soft' | 'standard' | 'still'
    sfxEnabled: false,
    clickThroughLock: false,
    isHidden: false,
    toastText: '',
    toastTimer: 0,
    toastDuration: 2.8,
    toastEndAt: 0,
    toastLastWallAt: 0,
    toastPriority: 0,

    // World anchor on taskbar
    x: viewW * 0.78,
    y: viewH - 1,
    vx: 0,
    vy: 0,
    isAirborne: false,
    isFallingFromDrag: false,

    autoSitTimer: 18.0,

    // Sitting alternating leg-swing physics + autonomous playful kick bursts
    legPhase: 0,
    legSpeed: 2.55,
    legAmp: 0.115,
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

    // Q-Bounce Mochi Cheek-Pinch physics
    isPinchingCheek: false,
    cheekDownOnCheek: false,
    cheekOriginX: 193,
    cheekOriginY: 206,
    cheekSide: -1,
    cheekPullX: 0,
    cheekPullY: 0,
    cheekPullVx: 0,
    cheekPullVy: 0,
    cheekBlush: 0,
    cheekHoldTime: 0,
    cheekSparkleCooldown: 0,
    poutTimer: 0,
    recentPinches: [],

    // Click / double-click detection
    lastClickTime: 0,
    lastClickPetX: 0,
    lastClickPetY: 0,

    // Picked-up / dangling pinch-point pendulum & zero-ghost head-continuous swap state
    pointerDown: false,
    pointerId: null,
    isDragging: false,
    isHighLift: false,
    targetHighLift: false,
    swapPreTimer: 0,
    poseSlideX: 0,
    poseSlideY: 0,
    dangleSquash: 0,
    dangleSquashVel: 0,
    clothPullX: 0,
    clothPullY: 0,
    clothPullVx: 0,
    clothPullVy: 0,
    dizzySpin: 0,
    dizzyEnergy: 0,
    dizzyRecoverTimer: 0,
    fallTilt: 0,
    fallTiltVel: 0,
    fallWind: 0.4,
    downX: 0,
    downY: 0,
    downTime: 0,
    lastPointerEventTime: 0,
    lastPointerX: -9999,
    lastPointerY: -9999,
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
    lastIgnoreSyncSentAt: 0,
    busyUiCooldown: 0,
  };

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
      lyricOffset: 0,
      lastLyricShown: '',
      lastNextLyricShown: '',
      lastTimelineVisible: null,
      lastBarProgressQ: -1,
      lastMiniProgressQ: -1,
      lastCurTimeStr: '',
      lastRemTimeStr: '',
      lastMiniTimeVisible: null,
      lastHasLyricClass: false,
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
      endAt: 0,
      lastWallAt: 0,
      celebrateTimer: 0,
      celebrateEndAt: 0,
      celebrateLastWallAt: 0,
      celebrateKind: 'focus',
      celebrateCustomText: '',
      lastTimeStr: '',
      lastProgressQ: -1,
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
    desktopLyrics: {
      enabled: false,
      locked: false,
      size: 'medium',
      style: 'plain',
      twoLine: true,
      opacity: 1.0,
      colorMode: 'white',
      keepOnPetHide: false,
      xRatio: 0.5,
      yRatio: 0.06,
      visible: false,
      hovered: false,
      lastCurText: '',
      lastNextText: '',
    },
    posCache: {
      pomo: '',
      music: '',
      sed: '',
      welcome: '',
      plugins: '',
      desktopLyrics: '',
    },
    rectCache: {
      pomo: null,
      music: null,
      sed: null,
      welcome: null,
      plugins: null,
      pluginBtns: [],
      desktopLyrics: null,
      desktopLyricsStage: null,
    },
    lastStackTopY: 0,
    layoutMode: 'stack',
  };

  const MAX_PARTICLES = 120;
  const particles = [];
  let currentUiIsDark = false;
  let elapsed = 0;
  let lastFrameTime = performance.now();
  let lastRenderTime = 0;
  let ecoPaused = false;
  let ecoIdleFps = true;
  let onBattery = false;
  let lockShortcutLabel = 'Ctrl+Alt+Shift+L';
  let fxHasContent = false;
  let qcFrozen = false;
  let debugLogEnabled = false;
  let diagRecordingActive = false;
  let rafId = null;

  function isDiagCaptureActive() {
    return debugLogEnabled || diagRecordingActive;
  }

  // Forward-declared module instances
  let stage = null;
  let physics = null;
  let widgetLayout = null;
  let musicBar = null;

  // =========================================================================
  // Audio SFX, Toast Clock & Dialogue Controller
  // =========================================================================
  let ecoSfxResuspendTimer = null;

  function playMicroSfx(kind) {
    if (window.ChibiAudioFx) {
      const shouldPlay = pet.sfxEnabled && !qcFrozen;
      window.ChibiAudioFx.play(kind, shouldPlay);
      if (shouldPlay && ecoPaused) {
        if (ecoSfxResuspendTimer) clearTimeout(ecoSfxResuspendTimer);
        ecoSfxResuspendTimer = setTimeout(() => {
          ecoSfxResuspendTimer = null;
          if ((ecoPaused || !pet.sfxEnabled) && window.ChibiAudioFx && window.ChibiAudioFx.suspend) {
            window.ChibiAudioFx.suspend();
          }
        }, 700);
      }
    }
  }

  function showToast(text, duration = 2.6, opts = {}) {
    if (!text) return false;
    syncToastWallClock(0);
    const rawPriority = opts && typeof opts.priority === 'number' ? opts.priority : 3;
    const priority = clamp(Math.round(rawPriority), 1, 3);
    if (pet.toastTimer > 0) {
      if (opts && opts.doNotInterrupt) return false;
      if (priority < pet.toastPriority) return false;
    }
    const rawDur = Number(duration);
    const dur = Number.isFinite(rawDur) && rawDur > 0 ? clamp(rawDur, 0.2, 60) : 2.6;
    const nowWall = Date.now();
    pet.toastText = String(text);
    pet.toastDuration = dur;
    pet.toastTimer = dur;
    pet.toastEndAt = nowWall + dur * 1000;
    pet.toastLastWallAt = nowWall;
    pet.toastPriority = priority;
    return true;
  }

  function syncToastWallClock(dt = 0) {
    if (pet.toastTimer <= 0) return;
    if (pet.toastEndAt > 0 && Number.isFinite(pet.toastEndAt)) {
      const nowWall = Date.now();
      if (pet.toastLastWallAt > 0 && nowWall < pet.toastLastWallAt) {
        pet.toastEndAt -= pet.toastLastWallAt - nowWall;
      }
      pet.toastLastWallAt = nowWall;
      const rem = (pet.toastEndAt - nowWall) / 1000;
      const maxDur = Number.isFinite(pet.toastDuration) && pet.toastDuration > 0 ? pet.toastDuration : 2.6;
      pet.toastTimer = Number.isFinite(rem) ? clamp(rem, 0, maxDur) : 0;
    } else if (Number.isFinite(dt) && dt > 0) {
      pet.toastTimer = Math.max(0, pet.toastTimer - dt);
    }
    if (!Number.isFinite(pet.toastTimer) || pet.toastTimer <= 0) {
      pet.toastTimer = 0;
      pet.toastText = '';
      pet.toastEndAt = 0;
      pet.toastLastWallAt = 0;
      pet.toastPriority = 0;
    }
  }

  function canSpeakHourlyDialogue() {
    const st = stage ? stage.getStatus() : { assetsReady: false };
    return st.assetsReady && !pet.isHidden && !ecoPaused && !qcFrozen;
  }

  const dialogueCtrl = window.ChibiDialogues
    ? window.ChibiDialogues.createDialogueController({
        onSpeak: (text, dur, meta) => {
          if (qcFrozen || pet.isHidden) return false;
          const kind = meta && meta.kind ? meta.kind : '';
          const prioName = meta && meta.priority ? meta.priority : 'normal';
          const priority = prioName === 'high' ? 3 : prioName === 'low' ? 1 : 2;
          if (kind === 'click') {
            if (
              smartUI.welcome.visible ||
              smartUI.sedentary.visible ||
              smartUI.pomo.celebrateTimer > 0
            ) {
              return false;
            }
            return showToast(text, dur, { priority: 1, doNotInterrupt: true });
          }
          return showToast(text, dur, { priority });
        },
      })
    : null;

  function showTimeGreeting() {
    if (qcFrozen || pet.isHidden) return;
    if (dialogueCtrl) {
      dialogueCtrl.speakGreeting();
      return;
    }
    showToast(t('pet.toast.greetingFallback'), 3.6);
  }

  // =========================================================================
  // Diagnostics & Mouse Pass-Through Helpers
  // =========================================================================
  const diagEvents = [];
  let lastDiagLogAt = 0;
  let canvasHandledCurrentDown = false;
  let uiPointerDownActive = false;

  function recordDiag(ev) {
    if (!isDiagCaptureActive()) return;
    diagEvents.push(`${Math.round(performance.now())}:${ev}`);
    if (diagEvents.length > 40) diagEvents.shift();
  }

  function emitDebugLog(msg, force = false) {
    if ((!force && !isDiagCaptureActive()) || !petAPI || typeof petAPI.debugLog !== 'function') return;
    petAPI.debugLog(msg);
  }

  function setIgnoreMouse(ignore, force = false) {
    const next = Boolean(ignore);
    if (!force && next === pet.ignoreMouse && next === pet.lastMainIgnoring) return;
    if (isDiagCaptureActive()) recordDiag(`ign(${next},f=${force})`);
    pet.ignoreMouse = next;
    pet.lastMainIgnoring = next;
    pet.lastIgnoreSyncSentAt = performance.now();
    if (petAPI) petAPI.setIgnoreMouse(next);
  }

  // =========================================================================
  // Instantiate Modular Stage, Physics, Plugins, Widget Layout & Music Bar
  // =========================================================================
  stage = StageMod.createWebGLStage({
    glCanvas,
    shadowCanvas,
    fxCanvas,
    activeChar,
    pet,
    smartUI,
    getViewport,
    getElapsed: () => elapsed,
    getAnchors: () => physics,
    t,
    callbacks: {
      onDialoguesLoaded: (dlg) => {
        if (dialogueCtrl) dialogueCtrl.setDialogues(dlg);
      },
      onSittingUnavailableFallback: () => {
        pet.posture = 'standing';
        pet.pendingPosture = null;
        pet.pendingPostureFromRemote = false;
        pet.postureSwapTimer = 0;
        pet.y = physics.getGroundY();
        if (petAPI) {
          physics.setLastRemotePosture('standing');
          petAPI.notifyPosture('standing');
        }
      },
      onHotSwapComplete: () => {
        abortStuckPointer('char-hotswap');
        physics.resetTransientsForHotSwap();
        if (widgetLayout) {
          widgetLayout.invalidateLayout();
          widgetLayout.resetPosCache(true);
          widgetLayout.layoutSmartWidgets(true);
        }
        showToast(t('pet.toast.charSwitched', { name: activeChar.name }), 2.2);
        spawnParticles(pet.x, pet.y - pet.displaySize * 0.72, 12, 'mixed');
      },
    },
  });

  if (!stage.isSupported()) {
    console.error('[ChibiPet] WebGL2 is required but unavailable.');
    return;
  }
  if (!stage.initPipeline()) {
    console.error('[ChibiPet] Initial WebGL2 pipeline setup failed.');
    return;
  }

  const { fxCtx } = stage.getContexts();

  physics = PhysicsMod.createPhysicsEngine({
    pet,
    activeChar,
    smartUI,
    getViewport,
    getElapsed: () => elapsed,
    getAlphaMaps: () => stage.getAlphaMaps(),
    getStageStatus: () => stage.getStatus(),
    callbacks: {
      onNotifyPosture: (nextP) => {
        if (petAPI) petAPI.notifyPosture(nextP);
      },
      onNotifyPosition: (ratio) => {
        if (petAPI) petAPI.notifyPosition(ratio);
      },
      onSpawnParticles: (ox, oy, count, style) => spawnParticles(ox, oy, count, style),
      onSpawnMusicNote: (ox, oy) => spawnMusicNote(ox, oy),
      onSpawnLandingDust: (ox, oy, impact) => spawnLandingDust(ox, oy, impact),
      onTriggerCheekPopProtest: (bigSnap) => triggerCheekPopProtest(bigSnap),
      onSyncToastWallClock: (dt) => syncToastWallClock(dt),
      onUpdateParticles: (dt) => updateParticles(dt),
      onUpdateSmartWidgets: (dt) => widgetLayout.updateSmartWidgets(dt),
      onUpdateHover: (mx, my) => updateHoverFromCoords(mx, my),
      isPointerBusy: () => Boolean(musicBar && musicBar.isInteracting()),
      getEcoIdleFps: () => ecoIdleFps,
      getOnBattery: () => onBattery,
      getQcFrozen: () => qcFrozen,
      getEcoPaused: () => ecoPaused,
      getParticleCount: () => particles.length,
    },
  });

  const pluginsHost = window.ChibiPluginsHost
    ? window.ChibiPluginsHost.createPluginsHost(wPlugins, {
        onOpenUrl: (url) => {
          if (petAPI && petAPI.openPluginUrl) petAPI.openPluginUrl(url);
        },
        onRunAction: (req) => {
          if (petAPI && petAPI.runPluginAction) petAPI.runPluginAction(req);
        },
        onLayoutChanged: () => {
          if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
        },
      })
    : null;

  widgetLayout = LayoutMod.createWidgetLayout({
    uiLayer,
    pet,
    activeChar,
    smartUI,
    pluginsHost,
    physics,
    getViewport,
    getQcFrozen: () => qcFrozen,
    getEcoPaused: () => ecoPaused,
    getMusicBar: () => musicBar,
    t,
    callbacks: {
      onNotifyPomodoroState: (st) => {
        if (petAPI) petAPI.notifyPomodoroState(st);
      },
      onPlayMicroSfx: (kind) => playMicroSfx(kind),
      onTriggerHappyClick: () => triggerHappyClick(),
      onSpawnParticles: (ox, oy, count, style) => spawnParticles(ox, oy, count, style),
      onDismissWelcome: () => {
        if (petAPI && petAPI.dismissWelcome) petAPI.dismissWelcome();
      },
    },
  });

  musicBar = MusicMod.createMusicBar({
    uiLayer,
    pet,
    smartUI,
    widgetLayout,
    getViewport,
    getIsDarkUi: () => currentUiIsDark,
    t,
    callbacks: {
      onSendMediaCmd: (cmd) => {
        if (petAPI) petAPI.sendMediaCmd(cmd);
      },
      onToggleMusicBeat: (enabled) => {
        if (petAPI && petAPI.toggleMusicBeat) petAPI.toggleMusicBeat(enabled);
      },
      onUpdateDesktopLyrics: (patch) => {
        if (petAPI && typeof petAPI.updateDesktopLyrics === 'function') {
          petAPI.updateDesktopLyrics(patch);
        }
      },
      onSetDragging: (dragging) => {
        if (petAPI) petAPI.setDragging(dragging);
      },
      onSetIgnoreMouse: (ignore, force) => setIgnoreMouse(ignore, force),
      onUpdateHover: (mx, my) => updateHoverFromCoords(mx, my),
      onShowToast: (msg, dur) => showToast(msg, dur),
      onClearCanvasesForHidden: () => stage.clearCanvasesForHidden(),
      onEnsureLoopRunning: () => ensureLoopRunning(),
    },
  });

  // =========================================================================
  // Theme Palette Synchronization (Overlay Toast + Glass UI)
  // =========================================================================
  const toastThemePalette = {
    bgStop0: 'rgba(252, 253, 255, 0.92)',
    bgStop1: 'rgba(242, 246, 252, 0.88)',
    border: 'rgba(255, 255, 255, 0.90)',
    text: '#14171F',
    shadow: 'rgba(15, 23, 42, 0.16)',
  };

  function refreshToastThemePalette() {
    if (!uiLayer) return;
    const cs = window.getComputedStyle(uiLayer);
    const isDark = currentUiIsDark || uiLayer.dataset.theme === 'ios-dark';
    const rawGlassBg = (cs.getPropertyValue('--glass-bg') || '').trim();
    const rawBorder = (cs.getPropertyValue('--glass-border') || '').trim();
    const rawInk = (cs.getPropertyValue('--ink-main') || '').trim();
    const rawBgHex = (cs.getPropertyValue('--bg') || '').trim();

    const colorMatches = rawGlassBg.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}/g);
    if (colorMatches && colorMatches.length >= 2) {
      toastThemePalette.bgStop0 = colorMatches[0];
      toastThemePalette.bgStop1 = colorMatches[colorMatches.length - 1];
    } else if (colorMatches && colorMatches.length === 1) {
      toastThemePalette.bgStop0 = colorMatches[0];
      toastThemePalette.bgStop1 = colorMatches[0];
    } else if (rawBgHex) {
      toastThemePalette.bgStop0 = rawBgHex;
      toastThemePalette.bgStop1 = rawBgHex;
    } else {
      toastThemePalette.bgStop0 = isDark ? 'rgba(34, 38, 52, 0.90)' : 'rgba(252, 253, 255, 0.92)';
      toastThemePalette.bgStop1 = isDark ? 'rgba(20, 23, 33, 0.88)' : 'rgba(242, 246, 252, 0.88)';
    }

    toastThemePalette.border = rawBorder || (isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.94)');
    toastThemePalette.text = rawInk || (isDark ? '#F6F8FC' : '#14171F');
    toastThemePalette.shadow = isDark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(15, 23, 42, 0.16)';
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
    if (uiLayer.dataset.theme === 'ios-dark') {
      currentUiIsDark = true;
    } else if (
      uiLayer.dataset.theme === 'custom' &&
      window.ChibiTheme &&
      typeof window.ChibiTheme.isDarkCustomTheme === 'function'
    ) {
      currentUiIsDark = window.ChibiTheme.isDarkCustomTheme(customTheme);
    } else {
      currentUiIsDark = false;
    }
    refreshToastThemePalette();
    musicBar.setDarkUi(currentUiIsDark);
  }
  refreshToastThemePalette();

  // =========================================================================
  // Viewport Resize, Reset & Hover Routing
  // =========================================================================
  function resizeCanvases(w, h, nextTaskbarTopY, scaleFactor) {
    viewW = Math.max(200, Math.round(w));
    viewH = Math.max(200, Math.round(h));
    if (typeof nextTaskbarTopY === 'number' && nextTaskbarTopY > 0) {
      taskbarTopY = Math.round(nextTaskbarTopY);
    } else if (taskbarTopY > viewH || taskbarTopY <= 0) {
      taskbarTopY = viewH;
    }
    const effectiveScale =
      typeof scaleFactor === 'number' && Number.isFinite(scaleFactor) && scaleFactor > 0
        ? scaleFactor
        : window.devicePixelRatio || 1;
    dpr = Math.min(effectiveScale, 2);

    stage.resize(viewW, viewH, dpr);

    const { minX, maxX } = physics.getHorizontalBounds();
    pet.x = clamp(pet.x, minX, maxX);
    if (!pet.isAirborne && !pet.isDragging) {
      pet.y = physics.getRestY();
    } else {
      pet.y = Math.min(pet.y, physics.getGroundY());
    }
    widgetLayout.invalidateLayout();
    musicBar.invalidateDesktopLyricsLayout();
    if (smartUI.desktopLyrics.visible) {
      musicBar.layoutDesktopLyrics(true);
    }
  }

  function resetPosition() {
    const { minX, maxX } = physics.getHorizontalBounds();
    pet.x = clamp(viewW * 0.78, minX, maxX);
    pet.y = physics.getRestY();
    pet.pendingPosture = null;
    pet.pendingPostureFromRemote = false;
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
    pet.cheekDownOnCheek = false;
    if (pet.pointerId !== null) {
      try { glCanvas.releasePointerCapture(pet.pointerId); } catch (_) {}
    }
    pet.pointerDown = false;
    pet.pointerId = null;
    pet.lastPointerX = -9999;
    pet.lastPointerY = -9999;
    musicBar.abortPointerInteractions(false);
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

  function updateHoverFromCoords(mx, my) {
    if (pet.isHidden) {
      pet.isHovered = false;
      if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
      glCanvas.style.cursor = 'default';
      if (musicBar.isHiddenLyricsOnlyMode()) {
        if (musicBar.isDesktopLyricsDragActive()) {
          setIgnoreMouse(false);
          return;
        }
        const overDL = musicBar.hitTestDesktopLyrics(mx, my);
        setIgnoreMouse(!overDL);
        return;
      }
      musicBar.clearDesktopLyricsHover();
      setIgnoreMouse(true);
      return;
    }
    if (pet.clickThroughLock) {
      pet.isHovered = false;
      if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
      musicBar.clearDesktopLyricsHover();
      setIgnoreMouse(true);
      glCanvas.style.cursor = 'default';
      return;
    }
    const musicBusy = musicBar.isInteracting();
    if (pet.isDragging || pet.isPinchingCheek || pet.pointerDown || musicBusy) {
      pet.isHovered = !musicBusy;
      if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
      setIgnoreMouse(false);
      glCanvas.style.cursor = musicBusy ? 'default' : 'grabbing';
      return;
    }
    const hitOtherWidget = widgetLayout.isPointOverVisibleWidget(mx, my);
    const busyHidden = widgetLayout.isPetUiBusyHidden();
    const pluginsVisibleNow = Boolean(pluginsHost && pluginsHost.isVisible());
    let overPlugins = false;
    let overPluginBtn = false;
    if (!busyHidden && pluginsVisibleNow) {
      if (!smartUI.rectCache.plugins) {
        widgetLayout.layoutSmartWidgets(true);
      }
      overPlugins = isPointInRect(mx, my, smartUI.rectCache.plugins, 6);
      if (overPlugins && smartUI.rectCache.pluginBtns.length > 0) {
        for (let i = 0; i < smartUI.rectCache.pluginBtns.length; i++) {
          if (isPointInRect(mx, my, smartUI.rectCache.pluginBtns[i], 2)) {
            overPluginBtn = true;
            break;
          }
        }
      }
    }
    const hitWidget = hitOtherWidget || overPluginBtn;
    const hitPet = !hitWidget && physics.hitTest(mx, my);
    if (pluginsHost && pluginsHost.hasWidgets()) {
      if (busyHidden) {
        pluginsHost.hideImmediate();
      } else {
        pluginsHost.setHoverActive(overPlugins || hitPet);
      }
    }
    pet.isHovered = hitPet;
    setIgnoreMouse(!(hitPet || hitWidget));
    glCanvas.style.cursor = hitPet ? 'grab' : 'default';
  }

  // =========================================================================
  // Vector 2D Overlay FX (Stars, Hearts, Notes, 💢, Wind Streaks & Frosted Toast)
  // =========================================================================
  const STAR_HEART_COLORS = ['#FFE156', '#FF6B8B', '#FF9B71', '#72B7FF', '#FFF3B0', '#FF85A1'];
  const PAT_HEART_COLORS = ['#FF7597', '#FF9EBB', '#FFB7CE', '#FF6B8B'];

  function spawnParticles(originX, originY, count = 12, style = 'mixed') {
    if ((ecoPaused || pet.isHidden) && !qcFrozen) return;
    const room = MAX_PARTICLES - particles.length;
    if (room <= 0) return;
    const actualCount = Math.min(count, room);
    const scale = pet.displaySize / 256;
    for (let i = 0; i < actualCount; i++) {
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
    if (((ecoPaused || pet.isHidden) && !qcFrozen) || particles.length >= MAX_PARTICLES) return;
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
    if (((ecoPaused || pet.isHidden) && !qcFrozen) || particles.length >= MAX_PARTICLES) return;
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
    if ((ecoPaused || pet.isHidden) && !qcFrozen) return;
    const scale = pet.displaySize / 256;
    const count = Math.min(impact > 0.6 ? 6 : 4, Math.max(0, MAX_PARTICLES - particles.length));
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

  const toastWrapCache = {
    text: '',
    maxTextW: 0,
    lines: [],
    maxLineW: 0,
  };

  function getWrappedToastLayout(rawText, maxTextW) {
    if (toastWrapCache.text === rawText && toastWrapCache.maxTextW === maxTextW) {
      return toastWrapCache;
    }
    const lines = [];
    for (const para of rawText.split(/\r?\n/)) {
      const trimmed = para.trim();
      if (!trimmed) continue;
      if (fxCtx.measureText(trimmed).width <= maxTextW) {
        lines.push(trimmed);
        continue;
      }
      const tokens = trimmed.match(/\S+\s*/g) || [trimmed];
      let cur = '';
      for (const tok of tokens) {
        const next = cur + tok;
        if (cur && fxCtx.measureText(next.trimEnd()).width > maxTextW) {
          lines.push(cur.trimEnd());
          cur = '';
        }
        if (fxCtx.measureText(tok.trimEnd()).width <= maxTextW) {
          cur += tok;
        } else {
          for (const ch of tok) {
            if (cur && fxCtx.measureText((cur + ch).trimEnd()).width > maxTextW) {
              lines.push(cur.trimEnd());
              cur = ch === ' ' ? '' : ch;
            } else {
              cur += ch;
            }
          }
        }
      }
      if (cur.trim()) lines.push(cur.trim());
    }
    if (lines.length === 0) lines.push(rawText);
    const maxLineW = lines.reduce((acc, ln) => Math.max(acc, fxCtx.measureText(ln).width), 0);
    toastWrapCache.text = rawText;
    toastWrapCache.maxTextW = maxTextW;
    toastWrapCache.lines = lines;
    toastWrapCache.maxLineW = maxLineW;
    return toastWrapCache;
  }

  function renderOverlayFX() {
    const st = stage.getStatus();
    const isFallingWind = st.assetsReady && pet.isFallingFromDrag && pet.vy > 210;
    const hasOverlayContent = isFallingWind || particles.length > 0 || (pet.toastTimer > 0 && Boolean(pet.toastText));
    if (!hasOverlayContent) {
      if (fxHasContent) {
        fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        fxCtx.clearRect(0, 0, viewW, viewH);
        fxHasContent = false;
      }
      return;
    }
    fxHasContent = true;

    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxCtx.clearRect(0, 0, viewW, viewH);

    if (isFallingWind) {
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

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const pt = p.life / p.maxLife;
      const popIn = Math.min(1, pt / 0.14);
      const fadeOut = pt > 0.58 ? 1 - (pt - 0.58) / 0.42 : 1;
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
        fxCtx.arc(0, 0, p.size * (0.6 + 0.7 * pt), 0, Math.PI * 2);
        fxCtx.fill();
      }
      fxCtx.restore();
    }

    if (pet.toastTimer > 0 && pet.toastText) {
      const elapsedToast = pet.toastDuration - pet.toastTimer;
      const fadeIn = clamp(elapsedToast / 0.18, 0, 1);
      const fadeOut = clamp(pet.toastTimer / 0.45, 0, 1);
      const alpha = fadeIn * fadeOut;
      if (alpha > 0.01) {
        fxCtx.save();
        fxCtx.globalAlpha = alpha;
        fxCtx.font = '600 12.5px -apple-system, "Segoe UI", "Microsoft JhengHei UI", sans-serif';
        const padX = 15;
        const maxTextW = Math.min(340, Math.max(180, viewW - 56));
        const rawText = String(pet.toastText);
        const { lines, maxLineW } = getWrappedToastLayout(rawText, maxTextW);
        const lineH = 18;
        const boxW = Math.min(viewW - 24, Math.ceil(maxLineW) + padX * 2);
        const boxH = lines.length === 1 ? 31 : lines.length * lineH + 16;
        const cx = clamp(pet.x, boxW * 0.5 + 12, viewW - boxW * 0.5 - 12);
        const baseTop = pet.posture === 'sitting' ? taskbarTopY - pet.displaySize * 0.74 : pet.y - pet.displaySize * 0.96;
        const anchorTop = smartUI.lastStackTopY > 0 ? Math.min(baseTop, smartUI.lastStackTopY) : baseTop;
        const cy = clamp(anchorTop - boxH * 0.5 - 3 - (1 - fadeIn) * 8, boxH * 0.5 + 10, viewH - boxH * 0.5 - 40);
        const rx = cx - boxW * 0.5;
        const ry = cy - boxH * 0.5;
        const r = lines.length === 1 ? boxH * 0.5 : Math.min(14, boxH * 0.5);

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

        const grad = fxCtx.createLinearGradient(rx, ry, rx + boxW * 0.35, ry + boxH);
        grad.addColorStop(0, toastThemePalette.bgStop0);
        grad.addColorStop(1, toastThemePalette.bgStop1);

        fxCtx.shadowColor = toastThemePalette.shadow;
        fxCtx.shadowBlur = 14;
        fxCtx.shadowOffsetY = 4;
        fxCtx.fillStyle = grad;
        fxCtx.fill();
        fxCtx.shadowColor = 'transparent';
        fxCtx.strokeStyle = toastThemePalette.border;
        fxCtx.lineWidth = 1;
        fxCtx.stroke();

        fxCtx.fillStyle = toastThemePalette.text;
        fxCtx.textAlign = 'center';
        fxCtx.textBaseline = 'middle';
        if (lines.length === 1) {
          fxCtx.fillText(lines[0], cx, cy + 0.5);
        } else {
          const startY = cy - ((lines.length - 1) * lineH) * 0.5 + 0.5;
          for (let li = 0; li < lines.length; li++) {
            fxCtx.fillText(lines[li], cx, startY + li * lineH);
          }
        }
        fxCtx.restore();
      }
    }
  }

  // =========================================================================
  // Core Interaction Triggers & Render Loop
  // =========================================================================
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
      pet.bodySquash = 0.07;
      pet.bodySquashVel = 1.6;
      pet.headBounceVel = -45;
      pet.headTiltVel += (Math.random() < 0.5 ? -1 : 1) * 2.3;
      pet.hairSwayVel += (Math.random() < 0.5 ? -1 : 1) * 26;
      pet.hairFloatVel += 85;
      pet.coatFloatVel += 110;
    } else {
      const groundY = physics.getGroundY();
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
    const prevId = pet.pointerId;
    pet.isPinchingCheek = false;
    pet.cheekDownOnCheek = false;
    pet.pointerDown = false;
    pet.pointerId = null;
    if (prevId !== null) {
      try { glCanvas.releasePointerCapture(prevId); } catch (_) {}
    }
    if (petAPI) petAPI.setDragging(false);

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

  function render() {
    stage.renderShadow();
    stage.renderWebGL();
    renderOverlayFX();
    widgetLayout.layoutSmartWidgets();
  }

  function ensureLoopRunning() {
    if (rafId === null && (!ecoPaused || qcFrozen)) {
      lastFrameTime = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  }

  function loop(now) {
    rafId = null;
    if (ecoPaused && !qcFrozen) {
      return;
    }

    try {
      if (pet.isHidden && !qcFrozen) {
        if (!musicBar.isHiddenLyricsOnlyMode()) return;
        const minInterval = musicBar.isDesktopLyricsDragActive() ? 14 : 95;
        if (now - lastRenderTime < minInterval) {
          rafId = requestAnimationFrame(loop);
          return;
        }
        lastRenderTime = now;
        const dt = clamp((now - lastFrameTime) / 1000, 0.001, 0.2);
        lastFrameTime = now;
        musicBar.tickHiddenLyricsOnly(dt);
        rafId = requestAnimationFrame(loop);
        return;
      }

      const ecoInterval = onBattery ? 40 : 31;
      if (physics.isPetCalmForEco() && now - lastRenderTime < ecoInterval) {
        rafId = requestAnimationFrame(loop);
        return;
      }
      lastRenderTime = now;

      const dt = clamp((now - lastFrameTime) / 1000, 0.001, 0.05);
      lastFrameTime = now;
      if (!qcFrozen) {
        elapsed += dt;
        physics.updatePhysics(dt);
      }
      render();
    } catch (err) {
      console.error('[ChibiPet] Render loop error:', err);
    }
    if (!ecoPaused || qcFrozen) {
      rafId = requestAnimationFrame(loop);
    }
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
    pet.lastPointerX = e.clientX;
    pet.lastPointerY = e.clientY;

    if (pet.pointerDown && (e.buttons & 1) === 0) {
      handlePointerRelease(e);
      return;
    }
    if (musicBar.isScrubActive() && (e.buttons & 1) === 0) {
      musicBar.cancelMusicScrub(e);
      return;
    }
    if (musicBar.isDesktopLyricsDragActive() && (e.buttons & 1) === 0) {
      musicBar.endDesktopLyricsDrag(e, true);
      return;
    }

    if (pet.pointerDown && e.pointerId === pet.pointerId) {
      const dxDown = e.clientX - pet.downX;
      const dyDown = e.clientY - pet.downY;
      const distSq = dxDown * dxDown + dyDown * dyDown;

      if (pet.cheekDownOnCheek) {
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

            if (rawMag > 74) {
              triggerCheekPopProtest(true);
              updateHoverFromCoords(e.clientX, e.clientY);
              return;
            }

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

      if (!pet.isDragging && distSq >= 64) {
        musicBar.collapseForPetDrag();
        physics.beginLiftDrag(e.clientX, e.clientY, performance.now());
        if (petAPI) petAPI.setDragging(true);
        if (diagRecordingActive) {
          recordDiag(`dragStart(${Math.round(e.clientX)},${Math.round(e.clientY)})`);
          emitDebugLog(`drag-start xy=(${Math.round(e.clientX)},${Math.round(e.clientY)}) posture=${pet.posture}`);
        }
      }

      if (pet.isDragging) {
        physics.updateLiftDrag(e.clientX, e.clientY, performance.now());
        glCanvas.style.cursor = 'grabbing';
        return;
      }
    }

    if (!pet.isDragging && !pet.isPinchingCheek && !pet.pointerDown && !pet.isAirborne && physics.hitTest(e.clientX, e.clientY)) {
      if (physics.isOnHeadRegion(e.clientX, e.clientY)) {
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

  function abortStuckPointer(reason = 'unknown') {
    uiPointerDownActive = false;
    const musicBusy = musicBar.isInteracting();
    if (!pet.pointerDown && !pet.isDragging && !pet.isPinchingCheek && !musicBusy) return;
    if (isDiagCaptureActive()) {
      const abortMsg = `abort(${reason},d=${pet.isDragging},p=${pet.isPinchingCheek},dn=${pet.pointerDown},ms=${musicBar.isScrubActive()},dl=${musicBar.isDesktopLyricsDragActive()})`;
      recordDiag(abortMsg);
      if (diagRecordingActive) emitDebugLog(abortMsg);
    }
    const wasDragging = pet.isDragging;
    const prevId = pet.pointerId;
    pet.pointerDown = false;
    pet.isDragging = false;
    pet.isPinchingCheek = false;
    pet.cheekDownOnCheek = false;
    pet.cheekHoldTime = 0;
    pet.pointerId = null;
    pet.lastPointerX = -9999;
    pet.lastPointerY = -9999;
    pet.isHighLift = false;
    pet.targetHighLift = false;
    pet.swapPreTimer = 0;
    pet.poseSlideX = 0;
    pet.poseSlideY = 0;
    pet.dangleAngle = 0;
    pet.dangleAngleVel = 0;
    pet.whipBend = 0;
    pet.whipBendVel = 0;
    pet.dangleSquash = 0;
    pet.dangleSquashVel = 0;
    pet.clothPullX = 0;
    pet.clothPullY = 0;
    pet.clothPullVx = 0;
    pet.clothPullVy = 0;
    pet.dragVxSmooth = 0;
    pet.dragVySmooth = 0;
    pet.pinchOffsetX = 0;
    pet.pinchOffsetY = 0;
    pet.dizzyEnergy = 0;
    pet.vx = 0;
    pet.vy = 0;
    musicBar.abortPointerInteractions(true);
    if (wasDragging) {
      const { minX, maxX } = physics.getHorizontalBounds();
      pet.x = clamp(pet.x, minX, maxX);
      if (pet.y < physics.getGroundY() - 8) {
        pet.isAirborne = true;
        pet.isFallingFromDrag = false;
      } else {
        pet.isAirborne = false;
        pet.isFallingFromDrag = false;
        pet.y = physics.getRestY();
      }
      if (petAPI) petAPI.notifyPosition(pet.x / Math.max(1, viewW));
    }
    if (prevId !== null) {
      try { glCanvas.releasePointerCapture(prevId); } catch (_) {}
    }
    if (petAPI) petAPI.setDragging(false);
    updateHoverFromCoords(pet.globalCursorX, pet.globalCursorY);
  }

  glCanvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      if (pet.pointerDown || pet.isDragging || pet.isPinchingCheek || musicBar.isInteracting()) abortStuckPointer();
      return;
    }
    if (e.button !== 0) return;
    if (!physics.hitTest(e.clientX, e.clientY)) {
      if (pet.pointerDown || pet.isDragging || pet.isPinchingCheek || musicBar.isInteracting()) {
        abortStuckPointer('down-miss');
      }
      return;
    }
    if (pet.pointerDown || pet.isDragging || pet.isPinchingCheek || musicBar.isInteracting()) abortStuckPointer();

    e.preventDefault();
    canvasHandledCurrentDown = true;
    pet.pointerDown = true;
    pet.pointerId = e.pointerId;
    pet.isDragging = false;
    pet.isPinchingCheek = false;
    pet.downX = e.clientX;
    pet.downY = e.clientY;
    pet.downTime = performance.now();
    pet.lastPointerEventTime = pet.downTime;
    pet.lastPointerX = e.clientX;
    pet.lastPointerY = e.clientY;

    const cheek = physics.detectCheekZone(e.clientX, e.clientY);
    if (cheek) {
      pet.cheekDownOnCheek = true;
      pet.cheekSide = cheek.side;
      pet.cheekOriginX = cheek.ox;
      pet.cheekOriginY = cheek.oy;
    } else {
      pet.cheekDownOnCheek = false;
    }

    try { glCanvas.setPointerCapture(e.pointerId); } catch (_) {}
    pet.ignoreMouse = false;
    pet.lastMainIgnoring = false;
    pet.lastIgnoreSyncSentAt = performance.now();
    if (petAPI) petAPI.setDragging(true);
    setIgnoreMouse(false, true);
    glCanvas.style.cursor = 'grabbing';
    if (diagRecordingActive) {
      emitDebugLog(
        `ptr-down xy=(${Math.round(e.clientX)},${Math.round(e.clientY)}) chk=${pet.cheekDownOnCheek} posture=${pet.posture}`
      );
    }
  });

  function describeDiagTarget(tgt) {
    if (!tgt || typeof tgt !== 'object') return 'none';
    if (tgt.id) return String(tgt.id);
    const cls = typeof tgt.getAttribute === 'function' ? tgt.getAttribute('class') : '';
    if (cls) return String(cls).trim().split(/\s+/)[0] || String(tgt.tagName || 'el');
    return String(tgt.tagName || 'el');
  }

  function buildRendererDiagSnapshot() {
    const nowT = performance.now();
    const st = stage.getStatus();
    const hitGlobal = physics.hitTest(pet.globalCursorX, pet.globalCursorY);
    const { sx, sy } = physics.clientToSpriteCoords(pet.globalCursorX, pet.globalCursorY);
    const fmtRect = (r) => {
      if (!r || r.width <= 0 || r.height <= 0) return 'off';
      return `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}x${Math.round(r.height)}`;
    };
    return (
      `pet=(${Math.round(pet.x)},${Math.round(pet.y)}) view=${viewW}x${viewH} tb=${taskbarTopY} dpr=${dpr} size=${pet.displaySize} ` +
      `cur=(${Math.round(pet.globalCursorX)},${Math.round(pet.globalCursorY)}) sp=(${Math.round(sx)},${Math.round(sy)}) hitCur=${hitGlobal} ` +
      `ign=${pet.ignoreMouse} lastMainIgn=${pet.lastMainIgnoring} hov=${pet.isHovered} ` +
      `dn=${pet.pointerDown} pid=${pet.pointerId} drag=${pet.isDragging} pinch=${pet.isPinchingCheek} cheekDn=${pet.cheekDownOnCheek} ` +
      `air=${pet.isAirborne} fall=${pet.isFallingFromDrag} ms=${musicBar.isScrubActive()} ` +
      `posture=${pet.posture} pend=${pet.pendingPosture || 'none'} lock=${pet.clickThroughLock} hid=${pet.isHidden} ` +
      `eco=${ecoPaused} qc=${qcFrozen} rafAge=${Math.round(nowT - lastFrameTime)}ms ` +
      `assets=${st.assetsReady} gl=${st.glPipelineReady} lost=${st.glContextLost} char=${activeChar.id}(rig=${activeChar.rigType},cheek=${activeChar.capabilities.cheekPinch}) ` +
      `widgets={p:${fmtRect(smartUI.rectCache.plugins)},m:${fmtRect(smartUI.rectCache.music)},po:${fmtRect(smartUI.rectCache.pomo)},s:${fmtRect(smartUI.rectCache.sed)},w:${fmtRect(smartUI.rectCache.welcome)}} ` +
      `ev=[${diagEvents.slice(-15).join('|')}]`
    );
  }

  window.addEventListener(
    'pointerdown',
    (e) => {
      canvasHandledCurrentDown = false;
      if (e.button !== 0) return;
      if (!isDiagCaptureActive()) {
        uiPointerDownActive = false;
        return;
      }
      const tgt = e.target;
      const fromPetUi = Boolean(tgt && typeof tgt.closest === 'function' && tgt.closest('#pet-ui'));
      uiPointerDownActive = fromPetUi;
      if (fromPetUi || !petAPI || typeof petAPI.debugLog !== 'function') return;
      const x = e.clientX;
      const y = e.clientY;
      const hitAtDown = physics.hitTest(x, y);
      if (!hitAtDown) return;
      const ptrId = e.pointerId;
      const preDown = pet.pointerDown;
      const cheekAtDown = Boolean(physics.detectCheekZone(x, y));
      const tgtDesc = describeDiagTarget(tgt);
      recordDiag(`winDn(tgt=${tgtDesc},hit=${hitAtDown},chk=${cheekAtDown},id=${ptrId},pre=${preDown})`);
      queueMicrotask(() => {
        try {
          if (!isDiagCaptureActive()) return;
          if (!canvasHandledCurrentDown || preDown) {
            const nowT = performance.now();
            if (nowT - lastDiagLogAt < 800) return;
            lastDiagLogAt = nowT;
            emitDebugLog(
              `pdown-anom pre=${preDown} handled=${canvasHandledCurrentDown} post=${pet.pointerDown} tgt=${tgtDesc} ` +
                `xy=(${Math.round(x)},${Math.round(y)}) hit=${hitAtDown} chk=${cheekAtDown} ` +
                buildRendererDiagSnapshot()
            );
          }
        } catch (_) {}
      });
    },
    true
  );

  window.addEventListener(
    'pointerup',
    (e) => {
      const wasUiDown = uiPointerDownActive;
      if (e.button === 0) uiPointerDownActive = false;
      if (!isDiagCaptureActive() || e.button !== 0 || !petAPI || typeof petAPI.debugLog !== 'function') return;
      if (wasUiDown || pet.pointerDown || musicBar.isInteracting()) return;
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('#pet-ui')) return;
      const nowT = performance.now();
      if (nowT - lastDiagLogAt < 800) return;
      const hit = physics.hitTest(e.clientX, e.clientY);
      if (!hit) return;
      lastDiagLogAt = nowT;
      const tgtDesc = describeDiagTarget(e.target);
      recordDiag(`pupNoDn(xy=${Math.round(e.clientX)},${Math.round(e.clientY)},tgt=${tgtDesc})`);
      emitDebugLog(
        `pup-without-down tgt=${tgtDesc} ` +
          `xy=(${Math.round(e.clientX)},${Math.round(e.clientY)}) hit=${hit} ` +
          buildRendererDiagSnapshot()
      );
    },
    true
  );

  window.addEventListener(
    'pointercancel',
    () => {
      uiPointerDownActive = false;
    },
    true
  );

  function handlePointerRelease(e) {
    if (!pet.pointerDown || (pet.pointerId !== null && e.pointerId !== pet.pointerId)) return;
    if (isDiagCaptureActive()) {
      const relMsg = `rel(type=${e.type},d=${pet.isDragging},p=${pet.isPinchingCheek},ms=${Math.round(performance.now() - pet.downTime)},id=${e.pointerId})`;
      recordDiag(relMsg);
      if (diagRecordingActive) emitDebugLog(`ptr-${relMsg}`);
    }

    const wasDragging = pet.isDragging;
    const wasPinching = pet.isPinchingCheek;
    const heldMs = performance.now() - pet.downTime;

    pet.pointerDown = false;
    pet.isDragging = false;
    pet.isPinchingCheek = false;
    pet.cheekDownOnCheek = false;
    pet.pointerId = null;

    try { glCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
    if (petAPI) petAPI.setDragging(false);

    if (wasPinching) {
      triggerCheekPopProtest(false);
    } else if (wasDragging) {
      physics.releaseLiftDrag();
    } else if (heldMs < 420) {
      const now = performance.now();
      if (now - pet.lastClickTime < 450) {
        pet.lastClickTime = 0;
        const effectivePosture = pet.pendingPosture || pet.posture;
        physics.setPosture(effectivePosture === 'sitting' ? 'standing' : 'sitting', true);
      } else {
        pet.lastClickTime = now;
        pet.lastClickPetX = pet.x;
        pet.lastClickPetY = physics.getRestY();
        triggerHappyClick();
        if (dialogueCtrl) {
          dialogueCtrl.speakEvent('click', {
            minCooldownMs: 15000,
            probability: 0.35,
            duration: 2.5,
            priority: 'low',
          });
        }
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
    uiPointerDownActive = false;
    if (pet.pointerDown || pet.isDragging || pet.isPinchingCheek || musicBar.isInteracting()) {
      abortStuckPointer('blur');
    }
    pet.localMouseX = -9999;
    pet.localMouseY = -9999;
  });

  document.addEventListener('mouseleave', (e) => {
    if ((pet.pointerDown || musicBar.isInteracting()) && (e.buttons & 1) === 0) {
      abortStuckPointer();
    }
    pet.localMouseX = -9999;
    pet.localMouseY = -9999;
    pet.lastPatX = null;
  });

  glCanvas.addEventListener('contextmenu', (e) => {
    if (pet.pointerDown || pet.isDragging || pet.isPinchingCheek || musicBar.isInteracting()) abortStuckPointer();
    if (physics.hitTest(e.clientX, e.clientY)) {
      e.preventDefault();
      pet.localMouseX = -9999;
      pet.localMouseY = -9999;
      if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
      if (petAPI) petAPI.showContextMenu();
    }
  });

  window.addEventListener('resize', () => {
    if (isDiagCaptureActive()) {
      const msg = `winResize(${window.innerWidth}x${window.innerHeight},dpr=${window.devicePixelRatio})`;
      recordDiag(msg);
      if (diagRecordingActive) emitDebugLog(msg);
    }
    resizeCanvases(window.innerWidth, window.innerHeight);
  });

  // =========================================================================
  // WebGL2 Context Loss & Restoration
  // =========================================================================
  glCanvas.addEventListener('webglcontextlost', (e) => {
    if (isDiagCaptureActive()) {
      recordDiag('webgl-lost');
      emitDebugLog(`event:webglcontextlost ${buildRendererDiagSnapshot()}`);
    }
    e.preventDefault();
    stage.handleContextLost();
    abortStuckPointer();
    pet.isHovered = false;
    pet.localMouseX = -9999;
    pet.localMouseY = -9999;
    if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
    setIgnoreMouse(true, true);
    glCanvas.style.cursor = 'default';
    console.warn('[ChibiPet] WebGL2 context lost; pausing character render & hit-testing until restored.');
  });

  glCanvas.addEventListener('webglcontextrestored', () => {
    if (isDiagCaptureActive()) {
      recordDiag('webgl-restored');
      emitDebugLog(`event:webglcontextrestored ${buildRendererDiagSnapshot()}`);
    }
    if (!stage.handleContextRestored()) {
      console.error('[ChibiPet] Failed to rebuild WebGL2 pipeline after context restore.');
      return;
    }
    fxHasContent = true;
    const st = stage.getStatus();
    const packToRestore = st.currentPackInput || stage.buildDefaultLegacyPack();
    stage
      .loadCharacterPack(packToRestore, false, { preserveDialogues: true })
      .then(() => {
        const after = stage.getStatus();
        if (!after.glContextLost && after.assetsReady) {
          stage.invalidateShadowCache();
          if (pet.isHidden) {
            stage.clearCanvasesForHidden();
            if (musicBar.isHiddenLyricsOnlyMode()) ensureLoopRunning();
          } else {
            render();
            ensureLoopRunning();
          }
        }
      })
      .catch((err) => {
        console.error('[ChibiPet] Failed to reload character pack after WebGL2 restore:', err);
      });
  });

  // =========================================================================
  // IPC Event Subscriptions (Main Process <-> Renderer)
  // =========================================================================
  if (petAPI) {
    petAPI.onState((state) => {
      if (state.mode) pet.mode = state.mode;
      if (state.posture === 'standing' || state.posture === 'sitting') {
        const remotePostureChanged = state.posture !== physics.getLastRemotePosture();
        physics.setLastRemotePosture(state.posture);
        const effectivePosture = pet.pendingPosture || pet.posture;
        if (
          state.posture !== effectivePosture &&
          (remotePostureChanged || !pet.pendingPosture || pet.pendingPostureFromRemote)
        ) {
          physics.setPosture(state.posture, true, true);
        }
      }
      if (typeof state.musicBarEnabled === 'boolean') {
        smartUI.music.enabled = state.musicBarEnabled;
        if (!smartUI.music.enabled && !smartUI.music.previewActive) {
          smartUI.music.visible = false;
          smartUI.music.expanded = false;
          musicBar.syncMusicDOM();
        }
      }
      if (typeof state.lyricsEnabled === 'boolean') {
        smartUI.music.lyricsEnabled = state.lyricsEnabled;
        musicBar.syncMusicTimelineAndLyrics();
      }
      if (state.desktopLyrics && typeof state.desktopLyrics === 'object') {
        musicBar.applyDesktopLyricsConfig(state.desktopLyrics);
      }
      if (state.lyricOffsets && typeof state.lyricOffsets === 'object') {
        musicBar.setLyricOffsetsMap(state.lyricOffsets, true);
      }
      if (typeof state.musicBeatEnabled === 'boolean') {
        smartUI.music.beatEnabled = state.musicBeatEnabled;
        musicBar.syncMusicDOM();
      }
      if (state.singleImageMotion === 'soft' || state.singleImageMotion === 'standard' || state.singleImageMotion === 'still') {
        pet.singleImageMotion = state.singleImageMotion;
      }
      if (state.uiTheme === 'ios-light' || state.uiTheme === 'ios-dark' || state.uiTheme === 'warm-editorial' || state.uiTheme === 'custom') {
        applyUiTheme(state.uiTheme, state.customTheme);
      }
      if (typeof state.sfxEnabled === 'boolean') {
        pet.sfxEnabled = state.sfxEnabled;
        if (!pet.sfxEnabled && window.ChibiAudioFx && window.ChibiAudioFx.suspend) {
          window.ChibiAudioFx.suspend();
        }
      }
      if (typeof state.sedentaryEnabled === 'boolean') {
        smartUI.sedentary.enabled = state.sedentaryEnabled;
        if (!smartUI.sedentary.enabled && smartUI.sedentary.visible) {
          widgetLayout.hideSedentaryNudge();
        }
      }
      if (typeof state.ecoIdleFps === 'boolean') {
        ecoIdleFps = state.ecoIdleFps;
      }
      if (typeof state.onBattery === 'boolean') {
        onBattery = state.onBattery;
      }
      if (typeof state.lockShortcut === 'string' && state.lockShortcut) {
        lockShortcutLabel = state.lockShortcut;
      }
      if (typeof state.clickThroughLock === 'boolean') {
        const prevLock = pet.clickThroughLock;
        pet.clickThroughLock = state.clickThroughLock;
        if (pet.clickThroughLock) {
          abortStuckPointer();
          pet.isHovered = false;
          pet.localMouseX = -9999;
          pet.localMouseY = -9999;
          if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
          setIgnoreMouse(true);
          glCanvas.style.cursor = 'default';
        }
        if (prevLock !== pet.clickThroughLock) {
          showToast(
            pet.clickThroughLock
              ? t('pet.toast.clickThroughLocked', { shortcut: lockShortcutLabel })
              : t('pet.toast.clickThroughUnlocked'),
            pet.clickThroughLock ? 3.2 : 1.8
          );
        }
      }
      if (typeof state.isHidden === 'boolean') {
        pet.isHidden = state.isHidden;
        if (pet.isHidden) {
          abortStuckPointer();
          pet.isHovered = false;
          pet.localMouseX = -9999;
          pet.localMouseY = -9999;
          if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
          if (window.ChibiAudioFx && window.ChibiAudioFx.suspend) window.ChibiAudioFx.suspend();
          if (dialogueCtrl && dialogueCtrl.stopHourlyWatcher) dialogueCtrl.stopHourlyWatcher();
          setIgnoreMouse(true);
          if (musicBar.isHiddenLyricsOnlyMode()) {
            stage.clearCanvasesForHidden();
            ensureLoopRunning();
          }
        } else {
          stage.invalidateShadowCache();
          fxHasContent = true;
          if (!ecoPaused && dialogueCtrl) {
            dialogueCtrl.startHourlyWatcher(canSpeakHourlyDialogue);
          }
          ensureLoopRunning();
        }
        musicBar.syncDesktopLyricsDOM(true);
      }
      if (typeof state.displaySize === 'number') {
        pet.displaySize = state.displaySize;
        const { minX, maxX } = physics.getHorizontalBounds();
        pet.x = clamp(pet.x, minX, maxX);
        if (!pet.isDragging && !pet.isAirborne) {
          pet.y = physics.getRestY();
        }
        widgetLayout.layoutSmartWidgets(true);
      }
    });

    petAPI.onWorkAreaChanged((area) => {
      if (isDiagCaptureActive()) {
        const msg = `workarea(${area.width}x${area.height},tb=${area.taskbarTopY})`;
        recordDiag(msg);
        if (diagRecordingActive) emitDebugLog(msg);
      }
      resizeCanvases(area.width, area.height, area.taskbarTopY, area.scaleFactor);
    });

    petAPI.onResetPosition(() => {
      resetPosition();
    });

    if (petAPI.onResetPointer) {
      petAPI.onResetPointer(() => {
        abortStuckPointer('ipc-reset');
      });
    }

    if (petAPI.onDiagDumpRequest) {
      petAPI.onDiagDumpRequest((reason) => {
        // Always reply with an on-demand live renderer snapshot (0 disk I/O unless CHIBI_DEBUG=1)
        emitDebugLog(`diag-ren(${reason || 'manual'}) ${buildRendererDiagSnapshot()}`, true);
      });
    }

    if (petAPI.onDiagRecording) {
      petAPI.onDiagRecording((payload) => {
        const nextActive = Boolean(payload && payload.active);
        if (nextActive) {
          diagRecordingActive = true;
          recordDiag('rec-start');
        } else {
          recordDiag('rec-stop');
          diagRecordingActive = false;
        }
      });
    }

    petAPI.onGlobalCursor((pos) => {
      const nowMs = performance.now();
      if (typeof pos.mainIgnoring === 'boolean') {
        if (pos.mainIgnoring === pet.ignoreMouse || nowMs - pet.lastIgnoreSyncSentAt > 120) {
          pet.lastMainIgnoring = pos.mainIgnoring;
        }
      }
      const movedDist = Math.hypot(pos.x - pet.globalCursorX, pos.y - pet.globalCursorY);
      const moved = movedDist > 0.5;
      pet.globalCursorX = pos.x;
      pet.globalCursorY = pos.y;
      if (moved) {
        if (
          pet.mode !== 'quiet' ||
          pet.isHovered ||
          pet.isDragging ||
          pet.isPinchingCheek ||
          pet.pointerDown ||
          musicBar.isInteracting() ||
          widgetLayout.isPointOverVisibleWidget(pos.x, pos.y) ||
          physics.hitTest(pos.x, pos.y)
        ) {
          pet.lastCursorMoveTime = elapsed;
        }
      }
      const outOfBounds = pos.x < 0 || pos.x >= viewW || pos.y < 0 || pos.y >= viewH;
      const cumDist = pet.lastPointerX > -9000
        ? Math.hypot(pos.x - pet.lastPointerX, pos.y - pet.lastPointerY)
        : movedDist;
      const idlePointerMs = nowMs - pet.lastPointerEventTime;
      const staleMainIgnore =
        pet.lastMainIgnoring &&
        idlePointerMs > 250 &&
        nowMs - pet.lastIgnoreSyncSentAt > 250;
      const lostCaptureMove = cumDist >= 8.0 && idlePointerMs > 500;
      const musicBusy = musicBar.isInteracting();
      const preDragCursorLeft =
        !pet.isDragging &&
        !pet.isPinchingCheek &&
        !musicBusy &&
        idlePointerMs > 400 &&
        (outOfBounds || Boolean(pos.blockedByChild) || !physics.hitTest(pos.x, pos.y));
      if (
        (pet.pointerDown || musicBusy) &&
        (staleMainIgnore || lostCaptureMove || preDragCursorLeft)
      ) {
        abortStuckPointer(
          staleMainIgnore ? 'staleMainIgn' : lostCaptureMove ? 'lostCapMove' : 'preDragLeft'
        );
      }
      if (!qcFrozen && !pet.isDragging && !pet.isPinchingCheek && !pet.pointerDown && !musicBar.isInteracting()) {
        if (pos.blockedByChild || outOfBounds) {
          pet.isHovered = false;
          pet.localMouseX = -9999;
          pet.localMouseY = -9999;
          musicBar.clearDesktopLyricsHover();
          if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
          setIgnoreMouse(true);
          glCanvas.style.cursor = 'default';
        } else {
          updateHoverFromCoords(pos.x, pos.y);
          if (pet.ignoreMouse) {
            pet.localMouseX = -9999;
            pet.localMouseY = -9999;
          } else if (pet.localMouseX > -9000) {
            pet.localMouseX = pos.x;
            pet.localMouseY = pos.y;
          }
        }
      }
    });

    petAPI.onMediaUpdate((data) => {
      musicBar.applyIncomingMedia(data);
    });

    petAPI.onLyricsUpdate((payload) => {
      musicBar.applyLyricsUpdate(payload);
    });

    petAPI.onPomodoroCmd((cmd) => {
      if (!cmd || !cmd.action) return;
      if (cmd.action === 'start') {
        widgetLayout.startPomodoro((cmd.minutes || 25) * 60, false);
      } else if (cmd.action === 'start-break') {
        widgetLayout.startPomodoro((cmd.minutes || 5) * 60, true);
      } else if (cmd.action === 'start-demo') {
        widgetLayout.startPomodoro(cmd.minutes || 10, false);
      } else if (cmd.action === 'toggle-pause') {
        widgetLayout.togglePomodoroPause();
      } else if (cmd.action === 'stop') {
        widgetLayout.stopPomodoro();
      }
    });

    petAPI.onSedentaryNudge((data) => {
      widgetLayout.showSedentaryNudge(data && data.minutes ? data.minutes : 50);
    });

    if (petAPI.onCelebrate) {
      petAPI.onCelebrate(() => {
        playMicroSfx('chime');
        triggerHappyClick();
      });
    }

    if (petAPI.onCharacterChanged) {
      petAPI.onCharacterChanged((pack) => {
        stage.loadCharacterPack(pack, true).catch((err) => {
          console.error('[ChibiPet] Failed to switch character pack:', err);
        });
      });
    }

    if (petAPI.onEcoPause) {
      petAPI.onEcoPause((paused) => {
        ecoPaused = Boolean(paused);
        if (ecoPaused) {
          abortStuckPointer();
          pet.isHovered = false;
          pet.localMouseX = -9999;
          pet.localMouseY = -9999;
          if (pluginsHost && pluginsHost.hasWidgets()) pluginsHost.hideImmediate();
          if (window.ChibiAudioFx && window.ChibiAudioFx.suspend) window.ChibiAudioFx.suspend();
          if (dialogueCtrl && dialogueCtrl.stopHourlyWatcher) dialogueCtrl.stopHourlyWatcher();
        } else {
          if (pet.toastTimer > 0) {
            if (pet.toastEndAt > 0) {
              syncToastWallClock(0);
            } else {
              pet.toastTimer = 0;
              pet.toastText = '';
            }
          }
          widgetLayout.syncOnEcoResume();
          if (!pet.isHidden && dialogueCtrl) {
            dialogueCtrl.startHourlyWatcher(canSpeakHourlyDialogue);
          }
          lastFrameTime = performance.now();
          stage.invalidateShadowCache();
          fxHasContent = true;
          ensureLoopRunning();
        }
      });
    }

    petAPI.onPreviewWidget((kind) => {
      if (kind === 'music') {
        musicBar.triggerMusicPreview();
      }
    });

    if (petAPI.onShowWelcome) {
      petAPI.onShowWelcome(() => {
        widgetLayout.showWelcomeCard();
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
          physics.setPosture('sitting', true);
        } else if (em === 'stand') {
          physics.setPosture('standing', true);
        }
      });
    }

    if (petAPI.onPluginsUpdate) {
      petAPI.onPluginsUpdate((widgets) => {
        if (pluginsHost) {
          pluginsHost.render(widgets);
          if (!pluginsHost.hasWidgets() && !pet.isHovered && !pet.isDragging && !pet.isPinchingCheek && !pet.pointerDown) {
            const stillOverOther = widgetLayout.isPointOverVisibleWidget(pet.globalCursorX, pet.globalCursorY);
            if (!stillOverOther) setIgnoreMouse(true);
          }
        }
      });
    }

    if (petAPI.onDialoguesUpdate) {
      petAPI.onDialoguesUpdate((dlg) => {
        stage.updateCurrentPackDialogues(dlg);
        if (dialogueCtrl) dialogueCtrl.setDialogues(dlg);
      });
    }
  }

  // =========================================================================
  // Internal QC Pose Renderer (strictly mounted when init.qcEnabled === true)
  // =========================================================================
  function createPetQCApi() {
    return {
      isReady: () => {
        const st = stage.getStatus();
        return Boolean(st.assetsReady && st.glPipelineReady && !st.glContextLost);
      },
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
        singleImageMotion: pet.singleImageMotion,
        layoutMode: smartUI.layoutMode,
      }),
      renderPose: (opts = {}) => {
        qcFrozen = true;
        pet.displaySize = opts.displaySize || 256;
        if (typeof opts.taskbarTopY === 'number') {
          taskbarTopY = opts.taskbarTopY;
        }
        pet.posture = opts.posture || 'standing';
        pet.x = viewW * 0.5;
        pet.y = opts.posture === 'sitting' ? physics.getSittingY() : physics.getGroundY();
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
        musicBar.resetForQC();
        widgetLayout.resetForQC();
        if (pluginsHost) pluginsHost.hideImmediate();

        if (opts.music) {
          musicBar.setMusicForQC(opts.music);
          if (opts.music.spawnNote) {
            spawnMusicNote(pet.x, pet.y - pet.displaySize * 0.72);
            spawnMusicNote(pet.x, pet.y - pet.displaySize * 0.75);
            for (let i = 0; i < 6; i++) updateParticles(0.03);
            renderOverlayFX();
          }
        }
        if (opts.pomodoro) {
          widgetLayout.setPomodoroForQC(opts.pomodoro);
        }
        if (opts.sedentary) {
          widgetLayout.showSedentaryNudge(opts.sedentary.minutes || 50);
        }
        if (opts.welcome) {
          widgetLayout.showWelcomeCard();
        }
        if (Array.isArray(opts.plugins) && pluginsHost) {
          pluginsHost.render(opts.plugins);
        }
        widgetLayout.resetPosCache(false);
        widgetLayout.layoutSmartWidgets(true);
        if (opts.toast) {
          pet.toastText = String(opts.toast);
          pet.toastDuration = 4.0;
          pet.toastTimer = 3.2;
          pet.toastEndAt = 0;
          renderOverlayFX();
        }
      },
      loadCharacterPack: (pack, isHotSwap = false) => stage.loadCharacterPack(pack, isHotSwap),
      updateHover: (mx, my) => updateHoverFromCoords(mx, my),
      hidePluginsNow: () => {
        if (pluginsHost) pluginsHost.hideImmediate();
      },
      getPluginState: () => {
        const rect = wPlugins ? wPlugins.getBoundingClientRect() : null;
        const cs = wPlugins ? window.getComputedStyle(wPlugins) : null;
        return {
          hasWidgets: Boolean(pluginsHost && pluginsHost.hasWidgets()),
          isVisible: Boolean(pluginsHost && pluginsHost.isVisible()),
          count: pluginsHost ? pluginsHost.count() : 0,
          isPetHovered: pet.isHovered,
          ignoreMouse: pet.ignoreMouse,
          display: cs ? cs.display : '',
          opacity: cs ? cs.opacity : '',
          visibility: cs ? cs.visibility : '',
          pointerEvents: cs ? cs.pointerEvents : '',
          rect: rect
            ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
            : null,
        };
      },
      getActiveChar: () => ({
        id: activeChar.id,
        name: activeChar.name,
        rigType: activeChar.rigType,
        autoTopY: activeChar.autoTopY,
        sitAutoTopY: activeChar.sitAutoTopY,
        capabilities: { ...activeChar.capabilities },
      }),
    };
  }

  function refreshLocalizedDynamicUi() {
    const st = stage.getStatus();
    if (activeChar.id === 'mask_girl') {
      const localizedDefault = t('pet.defaultCharacter');
      if (localizedDefault && localizedDefault !== 'pet.defaultCharacter') {
        activeChar.name = localizedDefault;
      }
    } else if (activeChar.id === 'my_chibi') {
      const localizedChibi = t('studio.defaultCharName');
      if (localizedChibi && localizedChibi !== 'studio.defaultCharName') {
        activeChar.name = localizedChibi;
      }
    } else if (st.currentPackInput && typeof st.currentPackInput.nameKey === 'string' && st.currentPackInput.nameKey) {
      const localized = t(st.currentPackInput.nameKey);
      if (localized && localized !== st.currentPackInput.nameKey) {
        activeChar.name = localized;
      }
    }
    musicBar.refreshLocale();
    widgetLayout.refreshLocale();
    if (dialogueCtrl && typeof dialogueCtrl.refreshLocale === 'function') {
      dialogueCtrl.refreshLocale();
    }
    widgetLayout.resetPosCache(true);
    widgetLayout.layoutSmartWidgets(true);
    musicBar.layoutDesktopLyrics(true);
  }

  window.addEventListener('beforeunload', () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ecoSfxResuspendTimer) {
      clearTimeout(ecoSfxResuspendTimer);
      ecoSfxResuspendTimer = null;
    }
    if (dialogueCtrl && typeof dialogueCtrl.destroy === 'function') {
      dialogueCtrl.destroy();
    }
    if (widgetLayout && typeof widgetLayout.stopPomoWatchdog === 'function') {
      widgetLayout.stopPomoWatchdog();
    }
  });

  async function init() {
    let savedXRatio = 0.78;
    let initialCharPack = null;
    let hasSeenWelcome = true;
    if (i18n && petAPI) {
      await i18n.init(petAPI, refreshLocalizedDynamicUi);
    }
    if (petAPI) {
      const cfg = await petAPI.getInit();
      debugLogEnabled = Boolean(cfg && cfg.debugLogEnabled);
      diagRecordingActive = Boolean(cfg && cfg.diagRecording);
      if (cfg && cfg.qcEnabled === true) {
        window.__petQC = createPetQCApi();
      }
      initialCharPack = cfg.character || null;
      pet.mode = cfg.mode;
      pet.posture = cfg.posture || 'standing';
      physics.setLastRemotePosture(pet.posture);
      pet.displaySize = cfg.displaySize;
      pet.sfxEnabled = Boolean(cfg.sfxEnabled);
      pet.clickThroughLock = Boolean(cfg.clickThroughLock);
      pet.isHidden = Boolean(cfg.isHidden);
      hasSeenWelcome = Boolean(cfg.hasSeenWelcome);
      if (typeof cfg.musicBarEnabled === 'boolean') smartUI.music.enabled = cfg.musicBarEnabled;
      if (typeof cfg.lyricsEnabled === 'boolean') smartUI.music.lyricsEnabled = cfg.lyricsEnabled;
      if (cfg.desktopLyrics && typeof cfg.desktopLyrics === 'object') {
        musicBar.applyDesktopLyricsConfig(cfg.desktopLyrics);
      }
      if (cfg.lyricOffsets && typeof cfg.lyricOffsets === 'object') {
        musicBar.setLyricOffsetsMap(cfg.lyricOffsets, false);
      }
      if (typeof cfg.musicBeatEnabled === 'boolean') smartUI.music.beatEnabled = cfg.musicBeatEnabled;
      if (cfg.singleImageMotion === 'soft' || cfg.singleImageMotion === 'standard' || cfg.singleImageMotion === 'still') {
        pet.singleImageMotion = cfg.singleImageMotion;
      }
      if (cfg.uiTheme === 'ios-light' || cfg.uiTheme === 'ios-dark' || cfg.uiTheme === 'warm-editorial' || cfg.uiTheme === 'custom') {
        applyUiTheme(cfg.uiTheme, cfg.customTheme);
      }
      if (typeof cfg.sedentaryEnabled === 'boolean') smartUI.sedentary.enabled = cfg.sedentaryEnabled;
      if (typeof cfg.ecoIdleFps === 'boolean') ecoIdleFps = cfg.ecoIdleFps;
      if (typeof cfg.onBattery === 'boolean') onBattery = cfg.onBattery;
      if (typeof cfg.lockShortcut === 'string' && cfg.lockShortcut) lockShortcutLabel = cfg.lockShortcut;
      if (typeof cfg.xRatio === 'number' && Number.isFinite(cfg.xRatio)) {
        savedXRatio = cfg.xRatio;
      }
      resizeCanvases(cfg.width, cfg.height, cfg.taskbarTopY, cfg.scaleFactor);
      if (pluginsHost && Array.isArray(cfg.plugins)) {
        pluginsHost.render(cfg.plugins);
      }
    } else {
      resizeCanvases(window.innerWidth, window.innerHeight, window.innerHeight);
    }

    const { minX, maxX } = physics.getHorizontalBounds();
    pet.x = clamp(viewW * savedXRatio, minX, maxX);
    pet.y = physics.getRestY();

    await stage.loadCharacterPack(initialCharPack, false);
    pet.y = physics.getRestY();
    widgetLayout.layoutSmartWidgets(true);
    ensureLoopRunning();
    if (dialogueCtrl && !pet.isHidden && !ecoPaused) {
      dialogueCtrl.startHourlyWatcher(canSpeakHourlyDialogue);
    }

    if (petAPI && !qcFrozen) {
      if (!hasSeenWelcome) {
        setTimeout(() => {
          if (!qcFrozen) widgetLayout.showWelcomeCard();
        }, 420);
      } else {
        setTimeout(() => {
          showTimeGreeting();
        }, 700);
      }
    }
  }

  init().catch((err) => {
    window.__petInitError = String(err && err.stack ? err.stack : err);
    console.error('[ChibiPet] WebGL2 Live2D initialization failed:', err);
  });
})();
