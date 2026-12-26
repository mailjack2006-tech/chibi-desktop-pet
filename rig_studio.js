(() => {
  'use strict';

  const api = window.studioAPI || null;
  const i18n = window.ChibiI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : String(key || ''));
  const SPRITE = 512;
  const FEET_X = 256;
  const FEET_Y = 490;

  const canvasBox = document.getElementById('canvas-box');
  const canvas = document.getElementById('studio-canvas');
  const ctx = canvas.getContext('2d');
  const stageEmpty = document.getElementById('stage-empty');
  const previewPoseSel = document.getElementById('preview-pose');
  const chkAutoAlign = document.getElementById('chk-auto-align');
  const charNameEl = document.getElementById('char-name');
  const charIdEl = document.getElementById('char-id');
  const slotGrid = document.getElementById('slot-grid');
  const filePicker = document.getElementById('file-picker');
  const eyeRadInput = document.getElementById('eye-rad');
  const eyeRadVal = document.getElementById('eye-rad-val');
  const chkActivate = document.getElementById('chk-activate');
  const btnClearPins = document.getElementById('btn-clear-pins');
  const btnExport = document.getElementById('btn-export');
  const btnEyeTest = document.getElementById('btn-eye-test');
  const btnPhysBreathe = document.getElementById('btn-phys-breathe');
  const btnPhysDangle = document.getElementById('btn-phys-dangle');
  const existingPackSel = document.getElementById('existing-pack-sel');
  const btnLoadPack = document.getElementById('btn-load-pack');
  const btnResetEdit = document.getElementById('btn-reset-edit');
  const btnDelPack = document.getElementById('btn-del-pack');
  const btnExportChibiPack = document.getElementById('btn-export-chibipack');
  const statusMsg = document.getElementById('status-msg');
  const layeredNotice = document.getElementById('layered-notice');
  const layeredDetail = document.getElementById('layered-detail');
  const chkKeepLayered = document.getElementById('chk-keep-layered');
  const layeredNote = document.getElementById('layered-note');
  const btnSmartSuggest = document.getElementById('btn-smart-suggest');
  const chkShowHeadRegion = document.getElementById('chk-show-head-region');
  const smartCompareCard = document.getElementById('smart-compare-card');
  const smartCompareSource = document.getElementById('smart-compare-source');
  const btnCompareBefore = document.getElementById('btn-compare-before');
  const btnCompareAfter = document.getElementById('btn-compare-after');
  const diffPinchBefore = document.getElementById('diff-pinch-before');
  const diffPinchAfter = document.getElementById('diff-pinch-after');
  const diffSitBefore = document.getElementById('diff-sit-before');
  const diffSitAfter = document.getElementById('diff-sit-after');
  const diffHeadBefore = document.getElementById('diff-head-before');
  const diffHeadAfter = document.getElementById('diff-head-after');
  const btnSmartRevert = document.getElementById('btn-smart-revert');
  const btnSmartKeep = document.getElementById('btn-smart-keep');

  const SLOTS = [
    { key: 'idle', label: 'idle.png', required: true },
    { key: 'blink', label: 'blink.png' },
    { key: 'happy', label: 'happy.png' },
    { key: 'sitting', label: 'sitting.png' },
    { key: 'sittingBlink', label: 'sit_blink.png' },
    { key: 'sittingHappy', label: 'sit_happy.png' },
    { key: 'dangling', label: 'dangling.png' },
    { key: 'danglingHigh', label: 'high_lift.png' },
    { key: 'falling', label: 'falling.png' },
  ];

  const MAX_SLOT_FILE_BYTES = 15 * 1024 * 1024;
  const MAX_ALPHA_MEASURE_DIM = 1024;
  const PIN_HIT_RADIUS_CANVAS = 14;
  const LINE_HIT_RADIUS_CANVAS = 10;
  const POINT_PIN_KEYS = ['eyeL', 'eyeR', 'cheekL', 'cheekR', 'pinch'];
  const DEFAULT_HEAD_REGION = Object.freeze({ minX: 96, maxX: 416, minY: 20, maxY: 210 });

  const rawImages = {}; // key -> HTMLImageElement
  const alignedCanvases = {}; // key -> 512x512 HTMLCanvasElement
  const slotLoadSeq = {}; // key -> per-slot decode sequence
  function createEmptyLayeredAssets() {
    return {
      hasAny: false,
      dangling: false,
      danglingHigh: false,
      danglingFiles: [],
      danglingHighFiles: [],
    };
  }
  function createEmptyLoadedMeta() {
    return {
      sourcePackId: '',
      rigProfile: '',
      headRegion: null,
      hasCustomHeadRegion: false,
      persona: '',
      sittingCheeks: null,
      extraAnchors: null,
      layeredAssets: createEmptyLayeredAssets(),
      replacedDanglingSlots: new Set(),
    };
  }
  let loadedMeta = createEmptyLoadedMeta();
  let sharedIdleBox = null;
  let idleContourCache = null;
  let activeSlotForPicker = 'idle';
  let activePin = 'eyeL';
  let draggingPin = null;
  let dragGrabOffsetX = 0;
  let dragGrabOffsetY = 0;
  let hoveredPin = null;
  let eyeTestMode = false;
  let testLookX = 0;
  let testLookY = 0;
  let physicsPreviewMode = 'off'; // 'off' | 'breathe' | 'dangle'
  let physRafId = 0;
  let physLastTs = 0;
  let physElapsed = 0;
  let physSquash = 0;
  let physSquashVel = 0;
  let physAngle = 0;
  let physAngleVel = 0;
  let physDangleScale = 0;
  let physDangleScaleVel = 0;
  let physLastPointerX = null;
  let smartCompare = null;
  let deleteConfirmArmed = false;
  let deleteConfirmTimer = null;
  let loadSeq = 0;
  let listSeq = 0;
  let isLoadingPack = false;
  let isDeletingPack = false;
  let isExporting = false;
  let isExportingChibiPack = false;
  let initialUiRendered = false;
  let viewZoom = 1.0;
  let viewPanX = 0;
  let viewPanY = 0;
  let isPanning = false;
  let panStartClientX = 0;
  let panStartClientY = 0;
  let panOriginX = 0;
  let panOriginY = 0;
  let lastPackList = [];
  let charNameTouched = false;
  let pinchPinTouched = false;
  let lastStatusState = null; // { key, vars, isErr } | { raw, isErr }

  function releaseCanvas(cvs) {
    if (!cvs) return;
    try {
      cvs.width = 0;
      cvs.height = 0;
    } catch (_) {}
  }

  function clearAlignedCanvases() {
    for (const k of Object.keys(alignedCanvases)) {
      releaseCanvas(alignedCanvases[k]);
      delete alignedCanvases[k];
    }
  }

  function isPackOpBusy() {
    return isLoadingPack || isDeletingPack || isExporting || isExportingChibiPack;
  }

  function syncExportButton() {
    const hasIdle = Boolean(alignedCanvases.idle);
    if (btnExport) {
      btnExport.disabled = !hasIdle || isPackOpBusy();
    }
    if (btnSmartSuggest) {
      btnSmartSuggest.disabled = !hasIdle || isPackOpBusy();
    }
    if (btnPhysBreathe) {
      btnPhysBreathe.disabled = !hasIdle;
    }
    if (btnPhysDangle) {
      btnPhysDangle.disabled = !hasIdle;
    }
  }

  function setActivePin(pinKey) {
    if (!pinKey) return;
    activePin = pinKey;
    document.querySelectorAll('.pin-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.pin === pinKey);
    });
  }

  function isSitSeatGuideVisible() {
    const poseKey = previewPoseSel ? previewPoseSel.value : 'idle';
    return (
      poseKey === 'sitting' ||
      poseKey === 'sittingBlink' ||
      poseKey === 'sittingHappy' ||
      activePin === 'sitSeat' ||
      Boolean(smartCompare)
    );
  }

  function getCanvasCoordsFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      cx: ((e.clientX - rect.left) / Math.max(1, rect.width)) * SPRITE,
      cy: ((e.clientY - rect.top) / Math.max(1, rect.height)) * SPRITE,
    };
  }

  function hitPinAtCanvas(cx, cy, onlyPinch = false) {
    if (onlyPinch) {
      if (!pins.pinch) return null;
      const pt = spriteToCanvas(pins.pinch.x, pins.pinch.y);
      return Math.hypot(cx - pt.x, cy - pt.y) <= PIN_HIT_RADIUS_CANVAS + 3 ? 'pinch' : null;
    }

    let bestKey = null;
    let bestScore = Infinity;
    for (const key of POINT_PIN_KEYS) {
      const p = pins[key];
      if (!p) continue;
      const pt = spriteToCanvas(p.x, p.y);
      const dist = Math.hypot(cx - pt.x, cy - pt.y);
      if (dist <= PIN_HIT_RADIUS_CANVAS) {
        // Give currently selected pin a small tie-break edge when two pins sit close together
        const score = key === activePin ? dist - 2 : dist;
        if (score < bestScore) {
          bestScore = score;
          bestKey = key;
        }
      }
    }
    if (bestKey) return bestKey;

    if (isSitSeatGuideVisible()) {
      const sitPt = spriteToCanvas(256, pins.sitSeatY);
      if (
        sitPt.y >= 4 &&
        sitPt.y <= SPRITE - 4 &&
        Math.abs(cy - sitPt.y) <= LINE_HIT_RADIUS_CANVAS &&
        cx >= 12 &&
        cx <= SPRITE - 12
      ) {
        return 'sitSeat';
      }
    }
    return null;
  }

  function syncCanvasCursorClasses() {
    const isLineDrag = draggingPin === 'sitSeat';
    const isPointDrag = Boolean(draggingPin && draggingPin !== 'sitSeat');
    const isLineHover = !isPanning && !draggingPin && hoveredPin === 'sitSeat';
    const isPointHover = !isPanning && !draggingPin && Boolean(hoveredPin && hoveredPin !== 'sitSeat');
    canvasBox.classList.toggle('is-dragging-line', isLineDrag);
    canvasBox.classList.toggle('is-dragging-pin', isPointDrag);
    canvasBox.classList.toggle('is-hover-line', isLineHover);
    canvasBox.classList.toggle('is-hover-pin', isPointHover);
  }

  function syncLayeredNotice() {
    if (!layeredNotice || !layeredDetail || !chkKeepLayered || !layeredNote) return;
    const la = loadedMeta.layeredAssets;
    if (!la || !la.hasAny) {
      layeredNotice.classList.add('is-hidden');
      layeredNotice.removeAttribute('title');
      return;
    }
    layeredNotice.classList.remove('is-hidden');
    const lowCount = Array.isArray(la.danglingFiles) ? la.danglingFiles.length : 0;
    const highCount = Array.isArray(la.danglingHighFiles) ? la.danglingHighFiles.length : 0;
    if (lowCount > 0 && highCount > 0) {
      layeredDetail.textContent = t('studio.layeredDetailBoth', { low: lowCount, high: highCount });
    } else if (lowCount > 0) {
      layeredDetail.textContent = t('studio.layeredDetailLow', { low: lowCount });
    } else {
      layeredDetail.textContent = t('studio.layeredDetailHigh', { high: highCount });
    }
    const allFiles = [...(la.danglingFiles || []), ...(la.danglingHighFiles || [])];
    layeredNotice.title = allFiles.join(', ');

    if (!chkKeepLayered.checked) {
      layeredNote.textContent = t('studio.layeredOverwriteHint');
      layeredNote.classList.remove('is-hidden');
    } else if (loadedMeta.replacedDanglingSlots && loadedMeta.replacedDanglingSlots.size > 0) {
      layeredNote.textContent = t('studio.layeredReplacedWarn');
      layeredNote.classList.remove('is-hidden');
    } else {
      layeredNote.textContent = '';
      layeredNote.classList.add('is-hidden');
    }
  }

  function clampPan() {
    if (viewZoom <= 1.001) {
      viewPanX = 0;
      viewPanY = 0;
      return;
    }
    const maxPan = ((viewZoom - 1) * SPRITE) * 0.55;
    viewPanX = Math.max(-maxPan, Math.min(maxPan, viewPanX));
    viewPanY = Math.max(-maxPan, Math.min(maxPan, viewPanY));
  }

  function spriteToCanvas(sx, sy) {
    return {
      x: (sx - 256) * viewZoom + 256 + viewPanX,
      y: (sy - 256) * viewZoom + 256 + viewPanY,
    };
  }

  function canvasToSprite(cx, cy) {
    return {
      x: (cx - 256 - viewPanX) / viewZoom + 256,
      y: (cy - 256 - viewPanY) / viewZoom + 256,
    };
  }

  function syncZoomButtons() {
    const hasImg = Boolean(alignedCanvases.idle);
    document.querySelectorAll('.zoom-btn').forEach((btn) => {
      const z = Number(btn.dataset.zoom || 1);
      btn.disabled = !hasImg;
      btn.classList.toggle('is-active', Math.abs(viewZoom - z) < 0.12);
    });
  }

  function setCanvasZoom(nextZoom, focusFace = false) {
    const z = Math.max(1.0, Math.min(2.5, Number(nextZoom) || 1.0));
    viewZoom = z;
    if (z <= 1.01) {
      viewPanX = 0;
      viewPanY = 0;
    } else if (focusFace) {
      // Auto-center gently on chibi face area (y ~ 195) when clicking 1.5x / 2x preset!
      const fx = pins.eyeL && pins.eyeR ? (pins.eyeL.x + pins.eyeR.x) * 0.5 : 256;
      const fy = pins.eyeL && pins.eyeR ? (pins.eyeL.y + pins.eyeR.y) * 0.5 : 192;
      viewPanX = (256 - fx) * viewZoom;
      viewPanY = (256 - fy) * viewZoom;
    }
    clampPan();
    syncZoomButtons();
    renderStage();
  }

  const DEFAULT_PINCH = { x: 256, y: 76 };

  const pins = {
    eyeL: null,
    eyeR: null,
    cheekL: null,
    cheekR: null,
    pinch: { ...DEFAULT_PINCH },
    sitSeatY: 364,
    eyeRadius: 18,
  };

  function setStatus(msg, isErr = false) {
    lastStatusState = msg ? { raw: String(msg), isErr: Boolean(isErr) } : null;
    statusMsg.textContent = msg;
    statusMsg.classList.toggle('is-err', Boolean(isErr));
  }

  function setStatusKey(key, vars = null, isErr = false) {
    lastStatusState = { key, vars, isErr: Boolean(isErr) };
    statusMsg.textContent = t(key, vars);
    statusMsg.classList.toggle('is-err', Boolean(isErr));
  }

  function measureAlphaBox(img) {
    const iw = img.naturalWidth || img.width || SPRITE;
    const ih = img.naturalHeight || img.height || SPRITE;
    const scale = Math.min(1, MAX_ALPHA_MEASURE_DIM / Math.max(1, iw, ih));
    const mw = Math.max(1, Math.round(iw * scale));
    const mh = Math.max(1, Math.round(ih * scale));
    const off = document.createElement('canvas');
    off.width = mw;
    off.height = mh;
    let data = null;
    try {
      const octx = off.getContext('2d', { willReadFrequently: true });
      octx.drawImage(img, 0, 0, mw, mh);
      data = octx.getImageData(0, 0, mw, mh).data;
    } finally {
      releaseCanvas(off);
    }
    if (!data) {
      return { iw, ih, minX: 0, minY: 0, maxX: iw - 1, maxY: ih - 1, isEmpty: true };
    }

    let minX = mw;
    let minY = mh;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        if (data[(y * mw + x) * 4 + 3] > 16) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) {
      return { iw, ih, minX: 0, minY: 0, maxX: iw - 1, maxY: ih - 1, isEmpty: true };
    }
    if (scale >= 1) {
      return { iw, ih, minX, minY, maxX, maxY, isEmpty: false };
    }
    return {
      iw,
      ih,
      minX: Math.max(0, Math.floor(minX / scale)),
      minY: Math.max(0, Math.floor(minY / scale)),
      maxX: Math.min(iw - 1, Math.ceil((maxX + 1) / scale) - 1),
      maxY: Math.min(ih - 1, Math.ceil((maxY + 1) / scale) - 1),
      isEmpty: false,
    };
  }

  function computeAutoPinch(canvasEl) {
    if (!canvasEl) return { ...DEFAULT_PINCH };
    const ab = measureAlphaBox(canvasEl);
    if (ab.isEmpty) return { ...DEFAULT_PINCH };
    const maxAutoPinchY = Math.max(32, Math.min(460, ab.maxY - 24));
    const rawY = ab.minY + Math.round((ab.maxY - ab.minY) * 0.08);
    return {
      x: Math.round((ab.minX + ab.maxX) * 0.5),
      y: Math.max(32, Math.min(maxAutoPinchY, rawY)),
    };
  }

  function analyzeSpriteContour(canvasEl) {
    if (!canvasEl) return null;
    const w = canvasEl.width || SPRITE;
    const h = canvasEl.height || SPRITE;
    let data = null;
    try {
      const cctx = canvasEl.getContext('2d', { willReadFrequently: true });
      data = cctx.getImageData(0, 0, w, h).data;
    } catch (_) {
      return null;
    }
    if (!data) return null;

    const rowMinX = new Int16Array(h).fill(-1);
    const rowMaxX = new Int16Array(h).fill(-1);
    const rowCount = new Int16Array(h);
    const rowSumX = new Float64Array(h);

    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    let totalCount = 0;
    let totalSumX = 0;

    for (let y = 0; y < h; y++) {
      let rMin = w;
      let rMax = -1;
      let rCnt = 0;
      let rSum = 0;
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        if (data[(rowOff + x) * 4 + 3] > 16) {
          if (x < rMin) rMin = x;
          if (x > rMax) rMax = x;
          rCnt++;
          rSum += x;
        }
      }
      if (rCnt > 0) {
        rowMinX[y] = rMin;
        rowMaxX[y] = rMax;
        rowCount[y] = rCnt;
        rowSumX[y] = rSum;
        if (rMin < minX) minX = rMin;
        if (rMax > maxX) maxX = rMax;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        totalCount += rCnt;
        totalSumX += rSum;
      }
    }

    if (totalCount === 0 || maxX < minX || maxY < minY) {
      return {
        isEmpty: true,
        minX: 0,
        maxX: w - 1,
        minY: 0,
        maxY: h - 1,
        width: w,
        height: h,
        centerX: 256,
        headCenterX: 256,
        suggestedPinch: { ...DEFAULT_PINCH },
        suggestedHeadRegion: { ...DEFAULT_HEAD_REGION },
        suggestedSitSeatY: 364,
      };
    }

    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    const bodyCenterX = totalSumX / totalCount;

    // Head-band silhouette mass (top 34% of opaque height) keeps side skirts/props from skewing pinch X
    const headBandEndY = Math.min(maxY, minY + Math.round(height * 0.34));
    let headMaxWidth = 0;
    let headSumX = 0;
    let headCnt = 0;
    for (let y = minY; y <= headBandEndY; y++) {
      if (rowCount[y] > 0) {
        const span = rowMaxX[y] - rowMinX[y] + 1;
        if (span > headMaxWidth) headMaxWidth = span;
        headSumX += rowSumX[y];
        headCnt += rowCount[y];
      }
    }
    const headCenterX = headCnt > 0 ? headSumX / headCnt : bodyCenterX;

    // Skip thin stray ahoge / hair strands at very top when locating crown top
    const crownMinCount = Math.max(10, Math.round(headMaxWidth * 0.22));
    const crownScanLimit = Math.min(maxY, minY + Math.round(height * 0.18));
    let crownTopY = minY;
    for (let y = minY; y <= crownScanLimit; y++) {
      if (rowCount[y] >= crownMinCount) {
        crownTopY = y;
        break;
      }
    }

    const maxAutoPinchY = Math.max(32, Math.min(460, maxY - 24));
    const rawPinchY = crownTopY + Math.round((maxY - crownTopY) * 0.08);
    const balancedPinchX = headCenterX * 0.7 + bodyCenterX * 0.3;
    const suggestedPinch = {
      x: Math.max(24, Math.min(SPRITE - 24, Math.round(balancedPinchX))),
      y: Math.max(32, Math.min(maxAutoPinchY, rawPinchY)),
    };

    // Fit head-pat box tightly to upper 39% head band + optional neck narrowing detection
    const headRegionScanEnd = Math.min(maxY, minY + Math.round(height * 0.39));
    const headRowThreshold = Math.max(6, Math.round(headMaxWidth * 0.12));
    let hMinX = maxX;
    let hMaxX = minX;
    for (let y = minY; y <= headRegionScanEnd; y++) {
      if (rowCount[y] >= headRowThreshold) {
        if (rowMinX[y] < hMinX) hMinX = rowMinX[y];
        if (rowMaxX[y] > hMaxX) hMaxX = rowMaxX[y];
      }
    }
    if (hMaxX - hMinX < 50) {
      hMinX = minX;
      hMaxX = maxX;
    }

    const neckStart = Math.min(maxY, minY + Math.round(height * 0.28));
    const neckEnd = Math.min(maxY, minY + Math.round(height * 0.48));
    let neckY = -1;
    let neckMinSpan = Infinity;
    for (let y = neckStart; y <= neckEnd; y++) {
      if (rowCount[y] > 0) {
        const span = rowMaxX[y] - rowMinX[y] + 1;
        if (span < neckMinSpan) {
          neckMinSpan = span;
          neckY = y;
        }
      }
    }
    const defaultHeadBottomY = minY + Math.round(height * 0.39);
    const headBottomY =
      neckY > minY + 48 && neckMinSpan < headMaxWidth * 0.80
        ? Math.round(defaultHeadBottomY * 0.45 + neckY * 0.55)
        : defaultHeadBottomY;

    const hrMinX = Math.max(0, Math.min(SPRITE - 60, hMinX - 8));
    const hrMaxX = Math.min(SPRITE, Math.max(hrMinX + 60, hMaxX + 8));
    const hrMinY = Math.max(0, Math.min(SPRITE - 50, minY - 6));
    const hrMaxY = Math.min(SPRITE, Math.max(hrMinY + 50, headBottomY));
    const suggestedHeadRegion = { minX: hrMinX, maxX: hrMaxX, minY: hrMinY, maxY: hrMaxY };

    // Estimate taskbar sit line from hip/skirt-to-dangling-legs width drop
    const hipStart = Math.min(maxY, minY + Math.round(height * 0.48));
    const hipEnd = Math.min(maxY, minY + Math.round(height * 0.82));
    const legEnd = Math.max(hipStart, maxY - Math.round(height * 0.08));
    const smoothSpan = (y) => {
      let sum = 0;
      let cnt = 0;
      for (let k = Math.max(minY, y - 2); k <= Math.min(maxY, y + 2); k++) {
        if (rowCount[k] > 0) {
          sum += rowMaxX[k] - rowMinX[k] + 1;
          cnt++;
        }
      }
      return cnt > 0 ? sum / cnt : 0;
    };
    let hipPeakY = hipStart;
    let hipPeakW = 0;
    for (let y = hipStart; y <= hipEnd; y++) {
      const sw = smoothSpan(y);
      if (sw > hipPeakW) {
        hipPeakW = sw;
        hipPeakY = y;
      }
    }
    let sitSeatFromDrop = -1;
    if (hipPeakW > 30) {
      let bestDrop = 0;
      for (let y = hipPeakY + 2; y <= legEnd; y++) {
        const sw = smoothSpan(y);
        const prevW = smoothSpan(Math.max(hipPeakY, y - 6));
        const drop = prevW - sw;
        if (sw < hipPeakW * 0.82 && drop > bestDrop) {
          bestDrop = drop;
          sitSeatFromDrop = y;
        }
      }
    }
    const minSitY = Math.max(200, minY + Math.round(height * 0.56));
    const maxSitY = Math.min(460, maxY - Math.round(height * 0.12));
    const loSit = Math.min(minSitY, maxSitY);
    const hiSit = Math.max(minSitY, maxSitY);
    const fallbackSitY = Math.round(minY + height * 0.74);
    const suggestedSitSeatY = Math.max(loSit, Math.min(hiSit, sitSeatFromDrop > 0 ? sitSeatFromDrop : fallbackSitY));

    return {
      isEmpty: false,
      minX,
      maxX,
      minY,
      maxY,
      width,
      height,
      centerX: bodyCenterX,
      headCenterX,
      suggestedPinch,
      suggestedHeadRegion,
      suggestedSitSeatY,
    };
  }

  function formatHeadRegionShort(hr) {
    if (!hr) return '-';
    return `${Math.round(hr.minX)}–${Math.round(hr.maxX)}, ${Math.round(hr.minY)}–${Math.round(hr.maxY)}`;
  }

  function clearSmartCompare() {
    smartCompare = null;
    if (smartCompareCard) smartCompareCard.classList.add('is-hidden');
  }

  function syncSmartCompareUi() {
    if (!smartCompareCard) return;
    if (!smartCompare) {
      smartCompareCard.classList.add('is-hidden');
      return;
    }
    smartCompareCard.classList.remove('is-hidden');
    const isAfter = smartCompare.view === 'after';
    if (smartCompareSource) {
      smartCompareSource.textContent =
        smartCompare.sitSource === 'sitting'
          ? t('studio.smartCompareSourceSitting')
          : t('studio.smartCompareSourceIdle');
    }
    if (btnCompareBefore) btnCompareBefore.classList.toggle('is-active', !isAfter);
    if (btnCompareAfter) btnCompareAfter.classList.toggle('is-active', isAfter);

    const b = smartCompare.before;
    const a = smartCompare.after;
    if (diffPinchBefore) {
      diffPinchBefore.textContent = `${Math.round(b.pinch.x)}, ${Math.round(b.pinch.y)}`;
      diffPinchBefore.classList.toggle('is-highlighted', !isAfter);
    }
    if (diffPinchAfter) {
      diffPinchAfter.textContent = `${Math.round(a.pinch.x)}, ${Math.round(a.pinch.y)}`;
      diffPinchAfter.classList.toggle('is-highlighted', isAfter);
    }
    if (diffSitBefore) {
      diffSitBefore.textContent = `y = ${Math.round(b.sitSeatY)}`;
      diffSitBefore.classList.toggle('is-highlighted', !isAfter);
    }
    if (diffSitAfter) {
      diffSitAfter.textContent = `y = ${Math.round(a.sitSeatY)}`;
      diffSitAfter.classList.toggle('is-highlighted', isAfter);
    }
    if (diffHeadBefore) {
      diffHeadBefore.textContent = formatHeadRegionShort(b.headRegion);
      diffHeadBefore.classList.toggle('is-highlighted', !isAfter);
    }
    if (diffHeadAfter) {
      diffHeadAfter.textContent = formatHeadRegionShort(a.headRegion);
      diffHeadAfter.classList.toggle('is-highlighted', isAfter);
    }
  }

  function applySmartCompareSnapshot(viewMode) {
    if (!smartCompare) return;
    smartCompare.view = viewMode === 'before' ? 'before' : 'after';
    const snap = smartCompare.view === 'before' ? smartCompare.before : smartCompare.after;
    pins.pinch = { x: snap.pinch.x, y: snap.pinch.y };
    pins.sitSeatY = snap.sitSeatY;
    if (smartCompare.view === 'before') {
      loadedMeta.headRegion = snap.hadCustomHeadRegion ? { ...snap.headRegion } : null;
      loadedMeta.hasCustomHeadRegion = Boolean(snap.hadCustomHeadRegion);
      pinchPinTouched = Boolean(snap.pinchPinTouched);
    } else {
      loadedMeta.headRegion = { ...snap.headRegion };
      loadedMeta.hasCustomHeadRegion = true;
      pinchPinTouched = true;
    }
    syncSmartCompareUi();
    updateCoordLabels();
    renderStage();
  }

  function runSmartAutoSuggest() {
    if (!alignedCanvases.idle) {
      setStatusKey('studio.status.smartSuggestNeedIdle', null, true);
      return;
    }
    if (eyeTestMode) setEyeTestMode(false);
    if (physicsPreviewMode !== 'off') setPhysicsPreviewMode('off');

    const idleContour = idleContourCache || analyzeSpriteContour(alignedCanvases.idle);
    idleContourCache = idleContour;
    if (!idleContour) return;

    const sitContour = alignedCanvases.sitting ? analyzeSpriteContour(alignedCanvases.sitting) : null;
    const useSitContour = Boolean(sitContour && !sitContour.isEmpty);
    const suggestedSitY = useSitContour
      ? sitContour.suggestedSitSeatY
      : idleContour.isEmpty
        ? 364
        : Math.max(240, Math.min(440, Math.round(idleContour.minY + idleContour.height * 0.72)));

    const beforeSnap = smartCompare
      ? smartCompare.before
      : {
          pinch: pins.pinch ? { x: pins.pinch.x, y: pins.pinch.y } : { ...DEFAULT_PINCH },
          sitSeatY: Math.round(pins.sitSeatY),
          headRegion: loadedMeta.headRegion ? { ...loadedMeta.headRegion } : { ...DEFAULT_HEAD_REGION },
          hadCustomHeadRegion: Boolean(loadedMeta.headRegion),
          pinchPinTouched,
        };

    const afterSnap = {
      pinch: { ...idleContour.suggestedPinch },
      sitSeatY: suggestedSitY,
      headRegion: { ...idleContour.suggestedHeadRegion },
    };

    smartCompare = {
      view: 'after',
      sitSource: useSitContour ? 'sitting' : 'idle',
      before: beforeSnap,
      after: afterSnap,
    };

    if (chkShowHeadRegion) chkShowHeadRegion.checked = true;
    applySmartCompareSnapshot('after');
    setStatusKey('studio.status.smartSuggestApplied', {
      px: afterSnap.pinch.x,
      py: afterSnap.pinch.y,
      sitY: afterSnap.sitSeatY,
    });
  }

  function applyPinCoords(pinKey, sx, sy) {
    if (!pinKey) return;
    if (pinKey === 'sitSeat') {
      pins.sitSeatY = Math.max(10, Math.min(502, Math.round(sy)));
    } else {
      pins[pinKey] = {
        x: Math.max(0, Math.min(SPRITE, Math.round(sx))),
        y: Math.max(0, Math.min(SPRITE, Math.round(sy))),
      };
      if (pinKey === 'pinch') pinchPinTouched = true;
    }

    if (smartCompare && (pinKey === 'pinch' || pinKey === 'sitSeat')) {
      if (smartCompare.view === 'after') {
        if (pinKey === 'pinch') smartCompare.after.pinch = { ...pins.pinch };
        if (pinKey === 'sitSeat') smartCompare.after.sitSeatY = pins.sitSeatY;
        syncSmartCompareUi();
      } else {
        clearSmartCompare();
      }
    }

    updateCoordLabels();
    renderStage();
  }

  function buildAlignedCanvas(img, refBox = null) {
    const out = document.createElement('canvas');
    out.width = SPRITE;
    out.height = SPRITE;
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';

    if (!chkAutoAlign.checked) {
      octx.drawImage(img, 0, 0, SPRITE, SPRITE);
      return { canvas: out, box: null };
    }

    const iw = img.naturalWidth || img.width || SPRITE;
    const ih = img.naturalHeight || img.height || SPRITE;
    const box = refBox && refBox.iw === iw && refBox.ih === ih ? refBox : measureAlphaBox(img);
    const bw = Math.max(1, box.maxX - box.minX + 1);
    const bh = Math.max(1, box.maxY - box.minY + 1);
    const sc = Math.min(420 / bh, 440 / bw);
    const drawW = iw * sc;
    const drawH = ih * sc;
    const dx = Math.round(FEET_X - ((box.minX + box.maxX) * 0.5) * sc);
    const dy = Math.round(FEET_Y - (box.maxY + 1) * sc);
    octx.drawImage(img, dx, dy, drawW, drawH);
    return { canvas: out, box };
  }

  function rebuildAllAligned() {
    clearAlignedCanvases();
    sharedIdleBox = null;
    idleContourCache = null;
    if (rawImages.idle) {
      const res = buildAlignedCanvas(rawImages.idle, null);
      alignedCanvases.idle = res.canvas;
      sharedIdleBox = res.box;
      idleContourCache = analyzeSpriteContour(res.canvas);
      if (!pinchPinTouched) {
        pins.pinch =
          idleContourCache && !idleContourCache.isEmpty
            ? { ...idleContourCache.suggestedPinch }
            : computeAutoPinch(res.canvas);
        updateCoordLabels();
      }
    } else {
      viewZoom = 1.0;
      viewPanX = 0;
      viewPanY = 0;
      stopPan();
      stopPinDrag();
      clearSmartCompare();
      if (physicsPreviewMode !== 'off') setPhysicsPreviewMode('off');
      if (!pinchPinTouched) {
        pins.pinch = { ...DEFAULT_PINCH };
        updateCoordLabels();
      }
    }
    let sharedSittingBox = null;
    if (rawImages.sitting) {
      const resSit = buildAlignedCanvas(rawImages.sitting, null);
      alignedCanvases.sitting = resSit.canvas;
      sharedSittingBox = resSit.box;
    }
    for (const slot of SLOTS) {
      if (slot.key === 'idle' || slot.key === 'sitting' || !rawImages[slot.key]) continue;
      const useShared =
        slot.key === 'blink' || slot.key === 'happy'
          ? sharedIdleBox
          : slot.key === 'sittingBlink' || slot.key === 'sittingHappy'
            ? sharedSittingBox
            : null;
      alignedCanvases[slot.key] = buildAlignedCanvas(rawImages[slot.key], useShared).canvas;
    }
    syncExportButton();
    syncZoomButtons();
    stageEmpty.classList.toggle('is-hidden', Boolean(alignedCanvases.idle));
    if (eyeTestMode && (!alignedCanvases.idle || !pins.eyeL || !pins.eyeR)) {
      setEyeTestMode(false);
      return;
    }
    renderStage();
  }

  function buildTrayIconDataUrl() {
    const src = alignedCanvases.idle;
    if (!src) return null;
    const out = document.createElement('canvas');
    out.width = 64;
    out.height = 64;
    try {
      const octx = out.getContext('2d');
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      // Crop upper head portion cleanly for crisp taskbar tray icon
      octx.drawImage(src, 96, 36, 320, 320, 0, 0, 64, 64);
      return out.toDataURL('image/png');
    } finally {
      releaseCanvas(out);
    }
  }

  function updateCoordLabels() {
    const fmt = (p) => (p ? `${Math.round(p.x)}, ${Math.round(p.y)}` : t('studio.coordUnset'));
    document.getElementById('coord-eyeL').textContent = fmt(pins.eyeL);
    document.getElementById('coord-eyeR').textContent = fmt(pins.eyeR);
    document.getElementById('coord-cheekL').textContent = fmt(pins.cheekL);
    document.getElementById('coord-cheekR').textContent = fmt(pins.cheekR);
    document.getElementById('coord-pinch').textContent = fmt(pins.pinch);
    document.getElementById('coord-sitSeat').textContent = `y = ${Math.round(pins.sitSeatY)}`;
    eyeRadVal.textContent = String(pins.eyeRadius);
  }

  function drawPillLabel(cx, cy, text, bg = 'rgba(20, 24, 34, 0.84)', ink = '#FFFFFF') {
    ctx.save();
    ctx.font = '700 12px "Microsoft JhengHei UI", "Segoe UI", sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 14;
    const ph = 20;
    const rx = Math.max(8, Math.min(SPRITE - pw - 8, cx - pw * 0.5));
    const ry = Math.max(8, Math.min(SPRITE - ph - 8, cy - ph * 0.5));
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(rx, ry, pw, ph, 10);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + pw * 0.5, ry + ph * 0.5 + 0.5);
    ctx.restore();
  }

  function drawPin(sx, sy, color, label, ringRadius = 0, placement = 'right', state = null) {
    const pt = spriteToCanvas(sx, sy);
    const x = pt.x;
    const y = pt.y;
    const isActive = Boolean(state && state.isActive);
    const isHovered = Boolean(state && state.isHovered);
    const isDragging = Boolean(state && state.isDragging);
    const scaledRing = ringRadius * viewZoom;
    if (scaledRing > 0) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = isActive || isHovered || isDragging ? 0.78 : 0.56;
      ctx.lineWidth = isActive || isDragging ? 2.4 : 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(x, y, scaledRing, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Active / hover outer selection ring so the pin selected for drag or keyboard nudge is unmistakable
    if (isActive || isHovered || isDragging) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = isDragging ? 0.95 : isHovered ? 0.85 : 0.65;
      ctx.lineWidth = isDragging ? 2.5 : 2;
      ctx.beginPath();
      ctx.arc(x, y, isDragging ? 13 : isHovered ? 12 : 10.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Smart non-overlapping capsule label offset so eyes & cheeks never collide
    const gap = Math.max(16, scaledRing + 10);
    let lx = x + gap + 22;
    let ly = y;
    if (placement === 'top-left') {
      lx = x - gap - 18;
      ly = y - gap - 4;
    } else if (placement === 'top-right') {
      lx = x + gap + 18;
      ly = y - gap - 4;
    } else if (placement === 'bottom-left') {
      lx = x - gap - 22;
      ly = y + gap + 8;
    } else if (placement === 'bottom-right') {
      lx = x + gap + 22;
      ly = y + gap + 8;
    } else if (placement === 'top') {
      lx = x;
      ly = y - 24;
    }

    // Subtle leader line connecting pin center to capsule badge
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    // Crisp pin dot with white halo
    const dotR = isDragging ? 7.5 : isHovered ? 7 : 6;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const pillText = isDragging ? `${label} ${Math.round(sx)},${Math.round(sy)}` : label;
    drawPillLabel(lx, ly, pillText, isDragging ? color : 'rgba(20, 24, 34, 0.84)', '#FFFFFF');
  }

  function drawStageBanner(text, bgColor) {
    ctx.save();
    ctx.font = 'bold 11.5px "Microsoft JhengHei UI", "Segoe UI", sans-serif';
    const bw = Math.min(SPRITE - 20, Math.max(240, ctx.measureText(text).width + 26));
    const bx = (SPRITE - bw) * 0.5;
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(bx, SPRITE - 34, bw, 24, 12);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, SPRITE * 0.5, SPRITE - 21.5);
    ctx.restore();
  }

  function drawHeadRegionBox(hr, isGhost = false) {
    if (!hr) return;
    const tl = spriteToCanvas(hr.minX, hr.minY);
    const br = spriteToCanvas(hr.maxX, hr.maxY);
    const rw = br.x - tl.x;
    const rh = br.y - tl.y;
    if (rw <= 4 || rh <= 4) return;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(tl.x, tl.y, rw, rh, 10);
    if (isGhost) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.11)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.88)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
    }
    ctx.restore();
    if (!isGhost) {
      drawPillLabel(tl.x + 34, Math.max(16, tl.y - 11), t('studio.canvas.headRegionGuide'), 'rgba(2, 132, 199, 0.90)', '#FFFFFF');
    }
  }

  function renderStage() {
    ctx.clearRect(0, 0, SPRITE, SPRITE);
    const poseKey = previewPoseSel.value;
    const poseCanvas = alignedCanvases[poseKey] || alignedCanvases.idle;

    // P-15: Live Canvas 2D single-image physics preview (rigid breathing / pinch-pivot swing)
    if (physicsPreviewMode !== 'off' && poseCanvas) {
      const isSitPose = poseKey === 'sitting' || poseKey === 'sittingBlink' || poseKey === 'sittingHappy';
      ctx.save();
      ctx.translate(256 + viewPanX, 256 + viewPanY);
      ctx.scale(viewZoom, viewZoom);
      ctx.translate(-256, -256);

      if (physicsPreviewMode === 'breathe') {
        const pivotX = FEET_X;
        const pivotY = isSitPose ? pins.sitSeatY : FEET_Y;
        const breathWave = Math.sin(physElapsed * 2.05);
        const scaleY = Math.max(0.84, Math.min(1.16, 1.0 + breathWave * 0.012 + physSquash));
        const scaleX = 1.0 / Math.sqrt(scaleY);
        ctx.translate(pivotX, pivotY);
        ctx.scale(scaleX, scaleY);
        ctx.translate(-pivotX, -pivotY);
        ctx.drawImage(poseCanvas, 0, 0);
      } else {
        const px = pins.pinch ? pins.pinch.x : DEFAULT_PINCH.x;
        const py = pins.pinch ? pins.pinch.y : DEFAULT_PINCH.y;
        const dScaleY = Math.max(0.88, Math.min(1.12, 1.0 + physDangleScale));
        const dScaleX = 1.0 / Math.sqrt(dScaleY);
        ctx.translate(px, py);
        ctx.rotate(physAngle);
        ctx.scale(dScaleX, dScaleY);
        ctx.translate(-px, -py);
        ctx.drawImage(poseCanvas, 0, 0);
      }
      ctx.restore();

      if (physicsPreviewMode === 'breathe') {
        const guideY = isSitPose ? pins.sitSeatY : FEET_Y;
        const gPt = spriteToCanvas(256, guideY);
        if (gPt.y >= 6 && gPt.y <= SPRITE - 40) {
          ctx.save();
          ctx.strokeStyle = isSitPose ? 'rgba(230, 168, 46, 0.85)' : 'rgba(242, 87, 125, 0.82)';
          ctx.lineWidth = 1.8;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(16, gPt.y);
          ctx.lineTo(SPRITE - 16, gPt.y);
          ctx.stroke();
          ctx.restore();
        }
        drawStageBanner(t('studio.canvas.physBreatheBanner'), 'rgba(22, 163, 74, 0.90)');
      } else {
        const px = pins.pinch ? pins.pinch.x : DEFAULT_PINCH.x;
        const py = pins.pinch ? pins.pinch.y : DEFAULT_PINCH.y;
        const pCanvas = spriteToCanvas(px, py);

        // Vertical gravity plumb line from pinch pivot to reveal off-center balance immediately
        ctx.save();
        ctx.strokeStyle = 'rgba(24, 169, 87, 0.62)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(pCanvas.x, Math.max(8, pCanvas.y));
        ctx.lineTo(pCanvas.x, SPRITE - 42);
        ctx.stroke();
        ctx.restore();

        drawPin(px, py, '#18A957', t('studio.canvas.pinPinch'), 0, 'right', {
          isActive: true,
          isHovered: hoveredPin === 'pinch',
          isDragging: draggingPin === 'pinch',
        });

        const refCenterX =
          idleContourCache && !idleContourCache.isEmpty
            ? idleContourCache.suggestedPinch.x
            : 256;
        const dxCenter = Math.round(px - refCenterX);
        const bannerText =
          Math.abs(dxCenter) <= 6
            ? t('studio.canvas.physDangleBannerCentered', { x: Math.round(px), y: Math.round(py) })
            : t('studio.canvas.physDangleBannerOffset', {
                x: Math.round(px),
                y: Math.round(py),
                dx: dxCenter > 0 ? `+${dxCenter}` : String(dxCenter),
              });
        drawStageBanner(
          bannerText,
          Math.abs(dxCenter) <= 6 ? 'rgba(22, 163, 74, 0.90)' : 'rgba(217, 119, 6, 0.92)'
        );
      }
      return;
    }

    if (poseCanvas) {
      ctx.save();
      ctx.translate(256 + viewPanX, 256 + viewPanY);
      ctx.scale(viewZoom, viewZoom);
      ctx.translate(-256, -256);
      ctx.drawImage(poseCanvas, 0, 0);

      // Live interactive eye-tracking test preview (shifts circular eye patches toward cursor!)
      if (eyeTestMode && pins.eyeL && pins.eyeR) {
        const r = pins.eyeRadius || 18;
        const dx = testLookX * r * 0.24;
        const dy = testLookY * r * 0.18;
        for (const eye of [pins.eyeL, pins.eyeR]) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(eye.x, eye.y, r * 0.88, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(poseCanvas, dx, dy);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    if (eyeTestMode && poseCanvas && pins.eyeL && pins.eyeR) {
      drawStageBanner(t('studio.canvas.eyeTestBanner'), 'rgba(10, 132, 255, 0.90)');
      return;
    }

    // Optional Head-Pat Region overlay (+ ghost previous outline when comparing smart suggestions)
    if (Boolean(chkShowHeadRegion && chkShowHeadRegion.checked) || Boolean(smartCompare)) {
      if (smartCompare && smartCompare.view === 'after') {
        drawHeadRegionBox(smartCompare.before.headRegion, true);
      }
      drawHeadRegionBox(loadedMeta.headRegion || DEFAULT_HEAD_REGION, false);
    }

    // Feet baseline guide y=490 (mapped cleanly through current zoom/pan!)
    const feetPt = spriteToCanvas(256, FEET_Y);
    if (feetPt.y >= 6 && feetPt.y <= SPRITE - 4) {
      ctx.save();
      ctx.strokeStyle = 'rgba(242, 87, 125, 0.82)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(16, feetPt.y);
      ctx.lineTo(SPRITE - 16, feetPt.y);
      ctx.stroke();
      ctx.restore();
      drawPillLabel(SPRITE - 76, feetPt.y - 15, t('studio.canvas.feetGuide', { y: FEET_Y }), 'rgba(218, 48, 92, 0.88)', '#FFFFFF');
    }

    // Sitting seat line when viewing sitting poses, editing sitSeat, or comparing smart suggestions
    if (isSitSeatGuideVisible()) {
      if (smartCompare && smartCompare.view === 'after' && Math.abs(smartCompare.before.sitSeatY - pins.sitSeatY) >= 2) {
        const prevSitPt = spriteToCanvas(256, smartCompare.before.sitSeatY);
        if (prevSitPt.y >= 6 && prevSitPt.y <= SPRITE - 4) {
          ctx.save();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(16, prevSitPt.y);
          ctx.lineTo(SPRITE - 16, prevSitPt.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      const sitPt = spriteToCanvas(256, pins.sitSeatY);
      if (sitPt.y >= 6 && sitPt.y <= SPRITE - 4) {
        const sitEmph = activePin === 'sitSeat' || hoveredPin === 'sitSeat' || draggingPin === 'sitSeat';
        ctx.save();
        ctx.strokeStyle = sitEmph ? '#F59E0B' : 'rgba(230, 168, 46, 0.90)';
        ctx.lineWidth = sitEmph ? 2.6 : 2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(16, sitPt.y);
        ctx.lineTo(SPRITE - 16, sitPt.y);
        ctx.stroke();
        // Draggable grip dot on the sit line
        ctx.setLineDash([]);
        ctx.fillStyle = '#E6A82E';
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(28, sitPt.y, sitEmph ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        drawPillLabel(
          104,
          sitPt.y - 15,
          t('studio.canvas.sitSeatGuide', { y: Math.round(pins.sitSeatY) }),
          sitEmph ? 'rgba(217, 119, 6, 0.95)' : 'rgba(186, 124, 14, 0.90)',
          '#FFFFFF'
        );
      }
    }

    // Ghost previous pinch point + connector line when viewing Smart Suggest "After"
    if (
      smartCompare &&
      smartCompare.view === 'after' &&
      pins.pinch &&
      Math.hypot(smartCompare.before.pinch.x - pins.pinch.x, smartCompare.before.pinch.y - pins.pinch.y) >= 2
    ) {
      const prevPt = spriteToCanvas(smartCompare.before.pinch.x, smartCompare.before.pinch.y);
      const curPt = spriteToCanvas(pins.pinch.x, pins.pinch.y);
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.82)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(prevPt.x, prevPt.y);
      ctx.lineTo(curPt.x, curPt.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(100, 116, 139, 0.86)';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(prevPt.x, prevPt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      drawPillLabel(prevPt.x - 24, prevPt.y, t('studio.canvas.beforeTag'), 'rgba(71, 85, 105, 0.85)', '#FFFFFF');
    }

    const pinState = (key) => ({
      isActive: activePin === key,
      isHovered: hoveredPin === key,
      isDragging: draggingPin === key,
    });
    if (pins.eyeL) drawPin(pins.eyeL.x, pins.eyeL.y, '#0A84FF', t('studio.canvas.pinEyeL'), pins.eyeRadius, 'top-left', pinState('eyeL'));
    if (pins.eyeR) drawPin(pins.eyeR.x, pins.eyeR.y, '#0A84FF', t('studio.canvas.pinEyeR'), pins.eyeRadius, 'top-right', pinState('eyeR'));
    if (pins.cheekL) drawPin(pins.cheekL.x, pins.cheekL.y, '#F2577D', t('studio.canvas.pinCheekL'), 0, 'bottom-left', pinState('cheekL'));
    if (pins.cheekR) drawPin(pins.cheekR.x, pins.cheekR.y, '#F2577D', t('studio.canvas.pinCheekR'), 0, 'bottom-right', pinState('cheekR'));
    if (pins.pinch) drawPin(pins.pinch.x, pins.pinch.y, '#18A957', t('studio.canvas.pinPinch'), 0, 'right', pinState('pinch'));
  }

  function renderSlots() {
    slotGrid.textContent = '';
    for (const slot of SLOTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot-btn' + (slot.required ? ' is-required' : '') + (rawImages[slot.key] ? ' is-loaded' : '');

      const lbl = document.createElement('span');
      const slotLabel = slot.required ? t('studio.slotIdleRequired') : slot.label;
      lbl.textContent = (rawImages[slot.key] ? '✓ ' : '+ ') + slotLabel;

      const clr = document.createElement('span');
      clr.className = 'slot-clear';
      clr.textContent = '×';
      clr.setAttribute('title', t('studio.slotRemoveTitle'));
      clr.addEventListener('click', (e) => {
        e.stopPropagation();
        slotLoadSeq[slot.key] = (slotLoadSeq[slot.key] || 0) + 1;
        delete rawImages[slot.key];
        if (slot.key === 'dangling' || slot.key === 'danglingHigh') {
          loadedMeta.replacedDanglingSlots.add(slot.key);
          syncLayeredNotice();
        }
        if (slot.key === 'idle' && eyeTestMode) setEyeTestMode(false);
        if (slot.key === 'idle' || slot.key === 'sitting') clearSmartCompare();
        renderSlots();
        rebuildAllAligned();
      });

      btn.addEventListener('click', () => {
        activeSlotForPicker = slot.key;
        filePicker.value = '';
        filePicker.click();
      });

      btn.appendChild(lbl);
      btn.appendChild(clr);
      slotGrid.appendChild(btn);
    }
  }

  function isImageFile(file) {
    if (!file) return false;
    if (typeof file.type === 'string' && file.type.startsWith('image/')) return true;
    const name = typeof file.name === 'string' ? file.name : '';
    return /\.(png|webp|jpe?g|gif|bmp|avif)$/i.test(name);
  }

  function matchSlotFromFilename(fileName) {
    const stem = String(fileName || '')
      .replace(/\.[^.]+$/, '')
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .toLowerCase();
    if (/(?:^|[^a-z])(?:sitting|sit)[^a-z]*blink(?:$|[^a-z])/.test(stem)) return 'sittingBlink';
    if (/(?:^|[^a-z])(?:sitting|sit)[^a-z]*happy(?:$|[^a-z])/.test(stem)) return 'sittingHappy';
    if (/(?:^|[^a-z])(?:dangling[^a-z]*high|high[^a-z]*lift|high[^a-z]*dangle)(?:$|[^a-z])/.test(stem)) return 'danglingHigh';
    if (/(?:^|[^a-z])(?:sitting|sit)(?:$|[^a-z])/.test(stem)) return 'sitting';
    if (/(?:^|[^a-z])(?:dangling|dangle)(?:$|[^a-z])/.test(stem)) return 'dangling';
    if (/(?:^|[^a-z])(?:falling|fall)(?:$|[^a-z])/.test(stem)) return 'falling';
    if (/(?:^|[^a-z])blink(?:$|[^a-z])/.test(stem)) return 'blink';
    if (/(?:^|[^a-z])happy(?:$|[^a-z])/.test(stem)) return 'happy';
    if (/(?:^|[^a-z])idle(?:$|[^a-z])/.test(stem)) return 'idle';
    if (/(?:^|[^a-z])high(?:$|[^a-z])/.test(stem)) return 'danglingHigh';
    return null;
  }

  function decodeImageFile(file) {
    return new Promise((resolve) => {
      if (!file) {
        resolve({ ok: false, errorKey: 'studio.status.fileReadFailed', errorVars: { name: '' } });
        return;
      }
      if (typeof file.size === 'number' && file.size > MAX_SLOT_FILE_BYTES) {
        resolve({ ok: false, errorKey: 'studio.status.fileTooLarge', errorVars: { name: file.name || '' } });
        return;
      }
      let objUrl = '';
      try {
        objUrl = URL.createObjectURL(file);
      } catch (_) {
        resolve({ ok: false, errorKey: 'studio.status.fileReadFailed', errorVars: { name: file.name || '' } });
        return;
      }
      const img = new Image();
      const revoke = () => {
        if (objUrl) {
          try { URL.revokeObjectURL(objUrl); } catch (_) {}
          objUrl = '';
        }
      };
      img.onload = () => {
        revoke();
        resolve({ ok: true, img });
      };
      img.onerror = () => {
        revoke();
        resolve({ ok: false, errorKey: 'studio.status.imageParseFailed', errorVars: { name: file.name || '' } });
      };
      img.src = objUrl;
    });
  }

  async function loadFilesIntoSlots(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const myLoadSeq = loadSeq;
    const tasks = entries.map(({ file, slotKey }) => {
      slotLoadSeq[slotKey] = (slotLoadSeq[slotKey] || 0) + 1;
      const mySlotSeq = slotLoadSeq[slotKey];
      return decodeImageFile(file).then((res) => ({ slotKey, mySlotSeq, res }));
    });

    const settled = await Promise.all(tasks);
    if (myLoadSeq !== loadSeq) return;

    let loadedCount = 0;
    let lastLoadedSlot = '';
    let lastLoadedImg = null;
    let loadedIdle = false;
    let loadedSitting = false;
    let firstError = null;

    for (const item of settled) {
      if (slotLoadSeq[item.slotKey] !== item.mySlotSeq) continue;
      if (item.res && item.res.ok && item.res.img) {
        rawImages[item.slotKey] = item.res.img;
        if (item.slotKey === 'dangling' || item.slotKey === 'danglingHigh') {
          loadedMeta.replacedDanglingSlots.add(item.slotKey);
        }
        if (item.slotKey === 'idle') loadedIdle = true;
        if (item.slotKey === 'sitting') loadedSitting = true;
        loadedCount++;
        lastLoadedSlot = item.slotKey;
        lastLoadedImg = item.res.img;
      } else if (!firstError && item.res) {
        firstError = item.res;
      }
    }

    if (loadedCount > 0) {
      if (loadedIdle) previewPoseSel.value = 'idle';
      else if (loadedSitting && entries.length === 1) previewPoseSel.value = 'sitting';
      if (loadedIdle || loadedSitting) clearSmartCompare();
      syncLayeredNotice();
      renderSlots();
      rebuildAllAligned();
      if (firstError) {
        setStatusKey(firstError.errorKey, firstError.errorVars, true);
      } else if (lastLoadedImg) {
        setStatusKey('studio.status.slotLoaded', {
          slot: lastLoadedSlot,
          width: lastLoadedImg.naturalWidth,
          height: lastLoadedImg.naturalHeight,
        });
      }
    } else if (firstError) {
      setStatusKey(firstError.errorKey, firstError.errorVars, true);
    }
  }

  function loadFileIntoSlot(file, slotKey) {
    if (!file) return;
    loadFilesIntoSlots([{ file, slotKey }]);
  }

  filePicker.addEventListener('change', () => {
    if (filePicker.files && filePicker.files[0]) {
      loadFileIntoSlot(filePicker.files[0], activeSlotForPicker);
    }
  });

  // Drag & drop PNGs directly onto preview stage (word-boundary filename auto-matching + batched rebuild)
  canvasBox.addEventListener('dragover', (e) => {
    e.preventDefault();
    canvasBox.classList.add('is-dragover');
  });
  canvasBox.addEventListener('dragleave', () => canvasBox.classList.remove('is-dragover'));
  canvasBox.addEventListener('drop', (e) => {
    e.preventDefault();
    canvasBox.classList.remove('is-dragover');
    const allFiles = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if (allFiles.length === 0) return;
    const imageFiles = allFiles.filter(isImageFile);
    if (imageFiles.length === 0) {
      setStatusKey('studio.status.imageParseFailed', { name: allFiles[0].name || 'file' }, true);
      return;
    }

    const matchedEntries = [];
    const unmatchedFiles = [];
    let hasIdleInBatch = Boolean(rawImages.idle);

    for (const file of imageFiles) {
      const matchedSlot = matchSlotFromFilename(file.name);
      if (matchedSlot) {
        if (matchedSlot === 'idle') hasIdleInBatch = true;
        matchedEntries.push({ file, slotKey: matchedSlot });
      } else {
        unmatchedFiles.push(file);
      }
    }

    for (const file of unmatchedFiles) {
      const target = !hasIdleInBatch ? 'idle' : activeSlotForPicker;
      if (target === 'idle') hasIdleInBatch = true;
      matchedEntries.push({ file, slotKey: target });
    }

    loadFilesIntoSlots(matchedEntries);
  });

  // Zoom buttons + wheel zoom + right/middle drag pan
  document.querySelectorAll('.zoom-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!alignedCanvases.idle) return;
      const z = Number(btn.dataset.zoom || 1);
      setCanvasZoom(z, z > 1.05);
    });
  });

  canvas.addEventListener('contextmenu', (e) => {
    if (viewZoom > 1.01) e.preventDefault();
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!alignedCanvases.idle) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const cx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * SPRITE;
      const cy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * SPRITE;
      const before = canvasToSprite(cx, cy);
      const step = e.deltaY < 0 ? 0.25 : -0.25;
      viewZoom = Math.max(1.0, Math.min(2.5, Math.round((viewZoom + step) * 20) / 20));
      if (viewZoom <= 1.01) {
        viewPanX = 0;
        viewPanY = 0;
      } else {
        viewPanX = cx - 256 - (before.x - 256) * viewZoom;
        viewPanY = cy - 256 - (before.y - 256) * viewZoom;
      }
      clampPan();
      syncZoomButtons();
      renderStage();
    },
    { passive: false }
  );

  // Click canvas to hit-drag an existing calibration pin, click-to-place + drag active pin, or right/middle-drag to pan when zoomed!
  canvas.addEventListener('pointerdown', (e) => {
    if (!alignedCanvases.idle) return;
    if (viewZoom > 1.01 && (e.button === 1 || e.button === 2)) {
      e.preventDefault();
      stopPinDrag();
      isPanning = true;
      hoveredPin = null;
      panStartClientX = e.clientX;
      panStartClientY = e.clientY;
      panOriginX = viewPanX;
      panOriginY = viewPanY;
      canvasBox.classList.add('is-panning');
      syncCanvasCursorClasses();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (e.button !== 0 || eyeTestMode) return;

    const { cx, cy } = getCanvasCoordsFromEvent(e);

    // P-15 Physics Preview interactive handlers
    if (physicsPreviewMode === 'breathe') {
      physSquash = -0.045;
      physSquashVel = -1.9;
      canvas.focus({ preventScroll: true });
      return;
    }
    if (physicsPreviewMode === 'dangle') {
      const hitPinch = hitPinAtCanvas(cx, cy, true);
      if (hitPinch === 'pinch') {
        setActivePin('pinch');
        draggingPin = 'pinch';
        hoveredPin = 'pinch';
        const sp = canvasToSprite(cx, cy);
        dragGrabOffsetX = (pins.pinch ? pins.pinch.x : DEFAULT_PINCH.x) - sp.x;
        dragGrabOffsetY = (pins.pinch ? pins.pinch.y : DEFAULT_PINCH.y) - sp.y;
        canvas.focus({ preventScroll: true });
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        syncCanvasCursorClasses();
        renderStage();
      } else {
        const pPt = spriteToCanvas(
          pins.pinch ? pins.pinch.x : DEFAULT_PINCH.x,
          pins.pinch ? pins.pinch.y : DEFAULT_PINCH.y
        );
        physAngleVel += cx < pPt.x ? 1.85 : -1.85;
        physDangleScale = -0.04;
        physDangleScaleVel = 1.4;
        canvas.focus({ preventScroll: true });
      }
      return;
    }

    const hitKey = hitPinAtCanvas(cx, cy, false);
    const sp = canvasToSprite(cx, cy);
    if (hitKey) {
      setActivePin(hitKey);
      draggingPin = hitKey;
      hoveredPin = hitKey;
      if (hitKey === 'sitSeat') {
        dragGrabOffsetX = 0;
        dragGrabOffsetY = pins.sitSeatY - sp.y;
      } else {
        dragGrabOffsetX = pins[hitKey].x - sp.x;
        dragGrabOffsetY = pins[hitKey].y - sp.y;
      }
      canvas.focus({ preventScroll: true });
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      syncCanvasCursorClasses();
      renderStage();
      return;
    }

    // Place active pin at click point and immediately allow continuous drag fine-tuning
    draggingPin = activePin;
    hoveredPin = activePin;
    dragGrabOffsetX = 0;
    dragGrabOffsetY = 0;
    applyPinCoords(activePin, sp.x, sp.y);
    canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    syncCanvasCursorClasses();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (isPanning) {
      const rect = canvas.getBoundingClientRect();
      const scale = SPRITE / Math.max(1, rect.width);
      viewPanX = panOriginX + (e.clientX - panStartClientX) * scale;
      viewPanY = panOriginY + (e.clientY - panStartClientY) * scale;
      clampPan();
      renderStage();
      return;
    }
    if (draggingPin) {
      const { cx, cy } = getCanvasCoordsFromEvent(e);
      const sp = canvasToSprite(cx, cy);
      applyPinCoords(draggingPin, sp.x + dragGrabOffsetX, sp.y + dragGrabOffsetY);
      return;
    }
    if (eyeTestMode) {
      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      testLookX = Math.max(-1, Math.min(1, nx * 1.15));
      testLookY = Math.max(-1, Math.min(1, ny * 1.15));
      renderStage();
      return;
    }
    if (physicsPreviewMode === 'dangle') {
      const { cx, cy } = getCanvasCoordsFromEvent(e);
      const nextHover = hitPinAtCanvas(cx, cy, true);
      if (nextHover !== hoveredPin) {
        hoveredPin = nextHover;
        syncCanvasCursorClasses();
      }
      if (physLastPointerX !== null) {
        const dx = cx - physLastPointerX;
        if (Math.abs(dx) > 0.5 && Math.abs(dx) < 80) {
          physAngleVel = Math.max(-3.6, Math.min(3.6, physAngleVel - dx * 0.018));
        }
      }
      physLastPointerX = cx;
      return;
    }
    if (physicsPreviewMode === 'off') {
      if (!alignedCanvases.idle) return;
      const { cx, cy } = getCanvasCoordsFromEvent(e);
      const nextHover = hitPinAtCanvas(cx, cy, false);
      if (nextHover !== hoveredPin) {
        hoveredPin = nextHover;
        syncCanvasCursorClasses();
        renderStage();
      }
    }
  });

  function stopPan(e) {
    if (!isPanning) return;
    isPanning = false;
    canvasBox.classList.remove('is-panning');
    syncCanvasCursorClasses();
    if (e && e.pointerId !== undefined) {
      try {
        if (typeof canvas.hasPointerCapture !== 'function' || canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
    }
  }

  function stopPinDrag(e) {
    if (!draggingPin) return;
    draggingPin = null;
    dragGrabOffsetX = 0;
    dragGrabOffsetY = 0;
    syncCanvasCursorClasses();
    if (e && e.pointerId !== undefined) {
      try {
        if (typeof canvas.hasPointerCapture !== 'function' || canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
    }
    renderStage();
  }

  function handlePointerEnd(e) {
    stopPan(e);
    stopPinDrag(e);
  }

  canvas.addEventListener('pointerup', handlePointerEnd);
  canvas.addEventListener('pointercancel', handlePointerEnd);
  canvas.addEventListener('lostpointercapture', handlePointerEnd);
  window.addEventListener('blur', () => {
    stopPan();
    stopPinDrag();
    physLastPointerX = null;
  });
  window.addEventListener('beforeunload', () => {
    stopPhysicsLoop();
    resetDeleteConfirm();
    clearAlignedCanvases();
  });

  canvas.addEventListener('pointerleave', () => {
    physLastPointerX = null;
    if (hoveredPin && !draggingPin) {
      hoveredPin = null;
      syncCanvasCursorClasses();
      renderStage();
    }
    if (!eyeTestMode) return;
    testLookX = 0;
    testLookY = 0;
    renderStage();
  });

  function isEditableKeyTarget(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION' || tag === 'OPTGROUP') {
      return true;
    }
    if (typeof el.closest === 'function' && el.closest('select, input, textarea, [contenteditable]')) {
      return true;
    }
    return Boolean(el.isContentEditable);
  }

  // P-05: 1px Arrow key micro-nudge (Shift+Arrow = 5px) for selected calibration pin
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (
      e.key !== 'ArrowUp' &&
      e.key !== 'ArrowDown' &&
      e.key !== 'ArrowLeft' &&
      e.key !== 'ArrowRight'
    ) {
      return;
    }
    if (isEditableKeyTarget(e.target)) return;
    if (eyeTestMode || physicsPreviewMode === 'breathe' || !alignedCanvases.idle) return;

    const targetPin = physicsPreviewMode === 'dangle' ? 'pinch' : activePin;
    if (physicsPreviewMode === 'dangle' && activePin !== 'pinch') {
      setActivePin('pinch');
    }
    const step = e.shiftKey ? 5 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

    if (targetPin === 'sitSeat') {
      e.preventDefault();
      if (dy !== 0) {
        applyPinCoords('sitSeat', 256, pins.sitSeatY + dy);
      }
      return;
    }

    if (!pins[targetPin]) {
      e.preventDefault();
      setStatusKey('studio.status.nudgeUnsetPin', null, true);
      return;
    }
    e.preventDefault();
    applyPinCoords(targetPin, pins[targetPin].x + dx, pins[targetPin].y + dy);
  });

  function stopPhysicsLoop() {
    if (physRafId) {
      cancelAnimationFrame(physRafId);
      physRafId = 0;
    }
    physLastTs = 0;
  }

  function stepPhysicsPreview(ts) {
    if (physicsPreviewMode === 'off' || !alignedCanvases.idle) {
      stopPhysicsLoop();
      return;
    }
    const dt = physLastTs ? Math.max(0.001, Math.min(0.05, (ts - physLastTs) / 1000)) : 0.016;
    physLastTs = ts;
    if (!document.hidden) {
      physElapsed += dt;
      if (physicsPreviewMode === 'breathe') {
        physSquashVel += (-210 * physSquash - 15.5 * physSquashVel) * dt;
        physSquash += physSquashVel * dt;
        if (Math.abs(physSquash) < 0.0002 && Math.abs(physSquashVel) < 0.001) {
          physSquash = 0;
          physSquashVel = 0;
        }
      } else if (physicsPreviewMode === 'dangle') {
        // Gentle harmonic pendulum + interactive damped spring around current pinch pivot
        const targetAngle = Math.sin(physElapsed * 2.55) * 0.22;
        physAngleVel += (34 * (targetAngle - physAngle) - 3.6 * physAngleVel) * dt;
        physAngle = Math.max(-0.56, Math.min(0.56, physAngle + physAngleVel * dt));

        physDangleScaleVel += (-220 * physDangleScale - 13.5 * physDangleScaleVel) * dt;
        physDangleScale += physDangleScaleVel * dt;
      }
      renderStage();
    }
    physRafId = requestAnimationFrame(stepPhysicsPreview);
  }

  function setPhysicsPreviewMode(mode) {
    const next = mode === 'breathe' || mode === 'dangle' ? mode : 'off';
    const resolved = next === physicsPreviewMode ? 'off' : next;
    if (resolved !== 'off' && !alignedCanvases.idle) {
      setStatusKey('studio.status.physPreviewNeedIdle', null, true);
      return;
    }
    if (resolved !== 'off' && eyeTestMode) {
      setEyeTestMode(false);
    }
    stopPinDrag();
    hoveredPin = null;
    physLastPointerX = null;
    physicsPreviewMode = resolved;
    if (btnPhysBreathe) btnPhysBreathe.classList.toggle('is-active', physicsPreviewMode === 'breathe');
    if (btnPhysDangle) btnPhysDangle.classList.toggle('is-active', physicsPreviewMode === 'dangle');
    canvasBox.classList.toggle('is-phys-preview', physicsPreviewMode !== 'off');
    syncCanvasCursorClasses();

    if (physicsPreviewMode === 'off') {
      stopPhysicsLoop();
      renderStage();
    } else {
      physElapsed = 0;
      physSquash = 0;
      physSquashVel = 0;
      physAngle = physicsPreviewMode === 'dangle' ? 0.14 : 0;
      physAngleVel = physicsPreviewMode === 'dangle' ? 0.75 : 0;
      physDangleScale = physicsPreviewMode === 'dangle' ? -0.045 : 0;
      physDangleScaleVel = physicsPreviewMode === 'dangle' ? 1.4 : 0;
      if (physicsPreviewMode === 'dangle') {
        setActivePin('pinch');
      }
      stopPhysicsLoop();
      renderStage();
      physRafId = requestAnimationFrame(stepPhysicsPreview);
    }
  }

  function setEyeTestMode(on) {
    const next = Boolean(on);
    if (next && physicsPreviewMode !== 'off') {
      setPhysicsPreviewMode('off');
    }
    stopPinDrag();
    hoveredPin = null;
    eyeTestMode = next;
    btnEyeTest.classList.toggle('is-active-test', eyeTestMode);
    btnEyeTest.textContent = eyeTestMode ? t('studio.btnEyeTestStop') : t('studio.btnEyeTest');
    canvasBox.classList.toggle('is-eye-test', eyeTestMode);
    syncCanvasCursorClasses();
    if (!eyeTestMode) {
      testLookX = 0;
      testLookY = 0;
    }
    renderStage();
  }

  btnEyeTest.addEventListener('click', () => {
    if (!eyeTestMode && (!alignedCanvases.idle || !pins.eyeL || !pins.eyeR)) {
      setStatusKey('studio.status.eyeTestNeedPins', null, true);
      return;
    }
    setEyeTestMode(!eyeTestMode);
  });

  if (btnPhysBreathe) {
    btnPhysBreathe.addEventListener('click', () => setPhysicsPreviewMode('breathe'));
  }
  if (btnPhysDangle) {
    btnPhysDangle.addEventListener('click', () => setPhysicsPreviewMode('dangle'));
  }
  if (chkKeepLayered) {
    chkKeepLayered.addEventListener('change', () => syncLayeredNotice());
  }
  if (btnSmartSuggest) {
    btnSmartSuggest.addEventListener('click', () => runSmartAutoSuggest());
  }
  if (chkShowHeadRegion) {
    chkShowHeadRegion.addEventListener('change', () => renderStage());
  }
  if (btnCompareBefore) {
    btnCompareBefore.addEventListener('click', () => applySmartCompareSnapshot('before'));
  }
  if (btnCompareAfter) {
    btnCompareAfter.addEventListener('click', () => applySmartCompareSnapshot('after'));
  }
  if (btnSmartRevert) {
    btnSmartRevert.addEventListener('click', () => {
      if (!smartCompare) return;
      applySmartCompareSnapshot('before');
      clearSmartCompare();
      renderStage();
      setStatusKey('studio.status.smartSuggestReverted');
    });
  }
  if (btnSmartKeep) {
    btnSmartKeep.addEventListener('click', () => {
      if (!smartCompare) return;
      if (smartCompare.view !== 'after') {
        applySmartCompareSnapshot('after');
      }
      clearSmartCompare();
      renderStage();
    });
  }

  function syncExistingPackTitle() {
    if (!existingPackSel) return;
    const opt =
      existingPackSel.options && existingPackSel.selectedIndex >= 0
        ? existingPackSel.options[existingPackSel.selectedIndex]
        : null;
    existingPackSel.title = (opt && opt.textContent) || t('studio.existingPackTitle');
  }

  function renderPackOptions(list, selectId, preserveDeleteConfirm = false) {
    const prevVal = selectId !== undefined ? selectId : existingPackSel.value;
    existingPackSel.textContent = '';
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = t('studio.newBlankPack');
    defOpt.title = defOpt.textContent;
    existingPackSel.appendChild(defOpt);
    for (const p of list || []) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent =
        p.id === 'mask_girl' ? t('studio.packReadOnly', { name: p.name }) : `${p.name} (${p.id})`;
      opt.title = opt.textContent;
      existingPackSel.appendChild(opt);
    }
    if (prevVal) existingPackSel.value = prevVal;
    syncExistingPackTitle();
    syncPackActionButtons(preserveDeleteConfirm);
  }

  async function refreshPackList(selectId) {
    if (!api || !api.listPacks) return;
    const myListSeq = ++listSeq;
    try {
      const list = await api.listPacks();
      if (myListSeq !== listSeq) return;
      lastPackList = Array.isArray(list) ? list : [];
      renderPackOptions(lastPackList, selectId);
    } catch (_) {}
  }

  function resetDeleteConfirm() {
    deleteConfirmArmed = false;
    if (deleteConfirmTimer) {
      clearTimeout(deleteConfirmTimer);
      deleteConfirmTimer = null;
    }
    btnDelPack.textContent = t('studio.btnDelPack');
  }

  function syncPackActionButtons(preserveDeleteConfirm = false) {
    if (!preserveDeleteConfirm) {
      resetDeleteConfirm();
    } else {
      btnDelPack.textContent = deleteConfirmArmed ? t('studio.btnDelConfirm') : t('studio.btnDelPack');
    }
    const id = existingPackSel.value;
    const busy = isPackOpBusy();
    btnLoadPack.disabled = !id || busy;
    btnDelPack.disabled = !id || id === 'mask_girl' || busy;
    if (btnResetEdit) {
      btnResetEdit.disabled = isExporting || isDeletingPack || isExportingChibiPack;
    }
    syncExportButton();
    if (btnExportChibiPack) {
      btnExportChibiPack.disabled = (!id && !btnExportChibiPack.dataset.packId) || busy;
    }
  }

  existingPackSel.addEventListener('change', () => {
    if (btnExportChibiPack) {
      if (!existingPackSel.value) {
        delete btnExportChibiPack.dataset.packId;
      } else {
        btnExportChibiPack.dataset.packId = existingPackSel.value;
      }
    }
    syncExistingPackTitle();
    syncPackActionButtons(false);
  });

  btnLoadPack.addEventListener('click', async () => {
    const id = existingPackSel.value;
    if (!id || !api || !api.getPack || isPackOpBusy()) return;
    const mySeq = ++loadSeq;
    isLoadingPack = true;
    syncPackActionButtons();
    setStatusKey('studio.status.loadingPack');
    try {
      const res = await api.getPack(id);
      if (mySeq !== loadSeq) return;
      if (!res || !res.ok || !res.pack) {
        if (res && res.error) setStatus(res.error, true);
        else setStatusKey('studio.status.loadFailed', null, true);
        return;
      }
      const pk = res.pack;
      const loadImg = (src) =>
        new Promise((resolve) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => resolve(null);
          im.src = src;
        });

      // Decode all pose images into a local map first so cancelled/superseded loads never mix assets
      const loadedImages = {};
      const pngs = pk.pngs || {};
      for (const slot of SLOTS) {
        if (pngs[slot.key]) {
          const im = await loadImg(pngs[slot.key]);
          if (mySeq !== loadSeq) return;
          if (im) loadedImages[slot.key] = im;
        }
      }
      if (mySeq !== loadSeq) return;

      setEyeTestMode(false);
      if (physicsPreviewMode !== 'off') setPhysicsPreviewMode('off');
      clearSmartCompare();
      const extraAnchors = {};
      const anchorSource = pk.rawAnchors && typeof pk.rawAnchors === 'object' ? pk.rawAnchors : null;
      if (anchorSource) {
        for (const [ak, av] of Object.entries(anchorSource)) {
          if (
            typeof av === 'number' &&
            Number.isFinite(av) &&
            ak !== 'feetX' &&
            ak !== 'feetY' &&
            ak !== 'sitSeatY' &&
            ak !== 'pinchX' &&
            ak !== 'pinchY'
          ) {
            extraAnchors[ak] = av;
          }
        }
      }
      const customFeet =
        anchorSource &&
        typeof anchorSource.feetX === 'number' &&
        Number.isFinite(anchorSource.feetX) &&
        typeof anchorSource.feetY === 'number' &&
        Number.isFinite(anchorSource.feetY)
          ? { x: anchorSource.feetX, y: anchorSource.feetY }
          : null;
      const pkLayered =
        pk.layeredAssets && typeof pk.layeredAssets === 'object'
          ? {
              hasAny: Boolean(pk.layeredAssets.hasAny),
              dangling: Boolean(pk.layeredAssets.dangling),
              danglingHigh: Boolean(pk.layeredAssets.danglingHigh),
              danglingFiles: Array.isArray(pk.layeredAssets.danglingFiles) ? [...pk.layeredAssets.danglingFiles] : [],
              danglingHighFiles: Array.isArray(pk.layeredAssets.danglingHighFiles)
                ? [...pk.layeredAssets.danglingHighFiles]
                : [],
            }
          : createEmptyLayeredAssets();
      loadedMeta = {
        sourcePackId: pk.id || '',
        rigProfile: pk.rigProfile || '',
        headRegion: pk.hasCustomHeadRegion && pk.headRegion ? { ...pk.headRegion } : null,
        hasCustomHeadRegion: Boolean(pk.hasCustomHeadRegion),
        persona: pk.persona || '',
        sittingCheeks: (pk.cheeks && pk.cheeks.sitting) || null,
        extraAnchors: Object.keys(extraAnchors).length > 0 ? extraAnchors : null,
        customFeet,
        layeredAssets: pkLayered,
        replacedDanglingSlots: new Set(),
      };
      if (chkKeepLayered) chkKeepLayered.checked = true;
      for (const k of Object.keys(rawImages)) delete rawImages[k];
      for (const k of Object.keys(slotLoadSeq)) delete slotLoadSeq[k];
      for (const [k, im] of Object.entries(loadedImages)) rawImages[k] = im;

      charNameEl.value = pk.id === 'mask_girl' ? t('studio.packRemixName', { name: pk.name }) : pk.name;
      charNameTouched = true;
      charIdEl.value = pk.id === 'mask_girl' ? 'my_custom_girl' : pk.id;
      chkAutoAlign.checked = false;

      pins.eyeL = pk.eyes ? { x: pk.eyes.leftX, y: pk.eyes.leftY } : null;
      pins.eyeR = pk.eyes ? { x: pk.eyes.rightX, y: pk.eyes.rightY } : null;
      pins.eyeRadius = pk.eyes && pk.eyes.radius ? pk.eyes.radius : 18;
      eyeRadInput.value = String(pins.eyeRadius);
      if (pk.cheeks && pk.cheeks.standing) {
        pins.cheekL = { x: pk.cheeks.standing.leftX, y: pk.cheeks.standing.y };
        pins.cheekR = { x: pk.cheeks.standing.rightX, y: pk.cheeks.standing.y };
      } else {
        pins.cheekL = null;
        pins.cheekR = null;
      }
      const hasValidAnchorPinchX =
        pk.anchors && typeof pk.anchors.pinchX === 'number' && Number.isFinite(pk.anchors.pinchX);
      const hasValidAnchorPinchY =
        pk.anchors && typeof pk.anchors.pinchY === 'number' && Number.isFinite(pk.anchors.pinchY);
      pins.pinch = {
        x: hasValidAnchorPinchX ? pk.anchors.pinchX : DEFAULT_PINCH.x,
        y: hasValidAnchorPinchY ? pk.anchors.pinchY : DEFAULT_PINCH.y,
      };
      pinchPinTouched = Boolean(pk.hasCustomPinch);
      pins.sitSeatY = pk.anchors && pk.anchors.sitSeatY ? pk.anchors.sitSeatY : 364;

      if (btnExportChibiPack) {
        btnExportChibiPack.dataset.packId = pk.id;
      }
      previewPoseSel.value = 'idle';
      syncLayeredNotice();
      renderSlots();
      rebuildAllAligned();
      updateCoordLabels();
      setStatusKey('studio.status.packLoaded', { name: pk.name });
    } catch (err) {
      if (mySeq === loadSeq) {
        if (err && err.message) setStatus(err.message, true);
        else setStatusKey('studio.status.loadPackError', null, true);
      }
    } finally {
      if (mySeq === loadSeq) {
        isLoadingPack = false;
        syncPackActionButtons();
      }
    }
  });

  if (btnResetEdit) {
    btnResetEdit.addEventListener('click', () => {
      if (isExporting || isDeletingPack || isExportingChibiPack) return;
      loadSeq++;
      isLoadingPack = false;
      setEyeTestMode(false);
      if (physicsPreviewMode !== 'off') setPhysicsPreviewMode('off');
      clearSmartCompare();
      loadedMeta = createEmptyLoadedMeta();
      if (chkKeepLayered) chkKeepLayered.checked = true;
      if (chkShowHeadRegion) chkShowHeadRegion.checked = false;
      syncLayeredNotice();
      for (const k of Object.keys(rawImages)) delete rawImages[k];
      for (const k of Object.keys(slotLoadSeq)) delete slotLoadSeq[k];
      existingPackSel.value = '';
      if (btnExportChibiPack) {
        delete btnExportChibiPack.dataset.packId;
      }
      syncPackActionButtons();
      charNameEl.value = t('studio.defaultCharName');
      charNameTouched = false;
      charIdEl.value = 'my_chibi';
      chkAutoAlign.checked = true;
      pins.eyeL = null;
      pins.eyeR = null;
      pins.cheekL = null;
      pins.cheekR = null;
      pins.pinch = { x: 256, y: 76 };
      pinchPinTouched = false;
      pins.sitSeatY = 364;
      pins.eyeRadius = 18;
      eyeRadInput.value = '18';
      previewPoseSel.value = 'idle';
      renderSlots();
      rebuildAllAligned();
      updateCoordLabels();
      setStatusKey('studio.status.resetDone');
    });
  }

  btnDelPack.addEventListener('click', async () => {
    const id = existingPackSel.value;
    if (!id || id === 'mask_girl' || !api || !api.deletePack || isPackOpBusy()) return;
    if (!deleteConfirmArmed) {
      deleteConfirmArmed = true;
      btnDelPack.textContent = t('studio.btnDelConfirm');
      deleteConfirmTimer = setTimeout(resetDeleteConfirm, 3000);
      return;
    }
    resetDeleteConfirm();
    isDeletingPack = true;
    syncPackActionButtons();
    try {
      const res = await api.deletePack(id);
      if (res && res.ok) {
        loadSeq++;
        if (btnExportChibiPack && (!btnExportChibiPack.dataset.packId || btnExportChibiPack.dataset.packId === id)) {
          delete btnExportChibiPack.dataset.packId;
        }
        setStatusKey('studio.status.packDeleted', { id });
        await refreshPackList('');
      } else if (res && res.error) {
        setStatus(res.error, true);
      } else {
        setStatusKey('studio.status.deleteFailed', null, true);
      }
    } catch (err) {
      if (err && err.message) setStatus(err.message, true);
      else setStatusKey('studio.status.deleteFailed', null, true);
    } finally {
      isDeletingPack = false;
      syncPackActionButtons();
    }
  });

  document.querySelectorAll('.pin-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (eyeTestMode) setEyeTestMode(false);
      if (physicsPreviewMode !== 'off' && btn.dataset.pin !== 'pinch') {
        setPhysicsPreviewMode('off');
      }
      setActivePin(btn.dataset.pin);
      renderStage();
    });
  });

  eyeRadInput.addEventListener('input', () => {
    pins.eyeRadius = Number(eyeRadInput.value) || 18;
    updateCoordLabels();
    renderStage();
  });

  btnClearPins.addEventListener('click', () => {
    if (eyeTestMode) setEyeTestMode(false);
    clearSmartCompare();
    pins.eyeL = null;
    pins.eyeR = null;
    pins.cheekL = null;
    pins.cheekR = null;
    pinchPinTouched = false;
    pins.pinch =
      idleContourCache && !idleContourCache.isEmpty
        ? { ...idleContourCache.suggestedPinch }
        : alignedCanvases.idle
          ? computeAutoPinch(alignedCanvases.idle)
          : { ...DEFAULT_PINCH };
    updateCoordLabels();
    renderStage();
  });

  previewPoseSel.addEventListener('change', () => renderStage());
  chkAutoAlign.addEventListener('change', () => {
    clearSmartCompare();
    rebuildAllAligned();
  });

  btnExport.addEventListener('click', async () => {
    if (!api || !alignedCanvases.idle || isPackOpBusy()) return;
    isExporting = true;
    syncPackActionButtons();
    setStatusKey('studio.status.exporting');

    const pngs = {};
    for (const slot of SLOTS) {
      if (alignedCanvases[slot.key]) {
        pngs[slot.key] = alignedCanvases[slot.key].toDataURL('image/png');
      }
    }
    const trayUrl = buildTrayIconDataUrl();
    if (trayUrl) pngs.trayIcon = trayUrl;

    const eyes =
      pins.eyeL && pins.eyeR
        ? {
            leftX: pins.eyeL.x,
            leftY: pins.eyeL.y,
            rightX: pins.eyeR.x,
            rightY: pins.eyeR.y,
            radius: pins.eyeRadius,
          }
        : null;

    const cheeks =
      pins.cheekL && pins.cheekR
        ? {
            standing: {
              leftX: pins.cheekL.x,
              rightX: pins.cheekR.x,
              y: Math.round((pins.cheekL.y + pins.cheekR.y) * 0.5),
            },
            ...(loadedMeta.sittingCheeks ? { sitting: loadedMeta.sittingCheeks } : {}),
          }
        : null;

    const mergedAnchors = {
      ...(loadedMeta.extraAnchors || {}),
      feetX: !chkAutoAlign.checked && loadedMeta.customFeet ? loadedMeta.customFeet.x : FEET_X,
      feetY: !chkAutoAlign.checked && loadedMeta.customFeet ? loadedMeta.customFeet.y : FEET_Y,
      sitSeatY: pins.sitSeatY,
      pinchX: pins.pinch ? pins.pinch.x : 256,
      pinchY: pins.pinch ? pins.pinch.y : 76,
    };

    const hasLayered = Boolean(loadedMeta.layeredAssets && loadedMeta.layeredAssets.hasAny);
    const keepLayered = hasLayered && Boolean(chkKeepLayered && chkKeepLayered.checked);

    try {
      const res = await api.exportPack({
        id: charIdEl.value.trim(),
        name: charNameEl.value.trim(),
        pngs,
        eyes,
        cheeks,
        headRegion: loadedMeta.headRegion,
        persona: loadedMeta.persona,
        sourcePackId: loadedMeta.sourcePackId || '',
        preserveLayeredAssets: hasLayered ? keepLayered : undefined,
        clearMissingOptional: true,
        clearLayeredDangling: hasLayered ? !keepLayered : loadedMeta.replacedDanglingSlots.has('dangling'),
        clearLayeredDanglingHigh: hasLayered ? !keepLayered : loadedMeta.replacedDanglingSlots.has('danglingHigh'),
        anchors: mergedAnchors,
        activateNow: chkActivate.checked,
      });

      if (res && res.ok) {
        if (res.layeredAction === 'preserved' && res.layeredPreservedCount > 0) {
          setStatusKey('studio.status.exportSuccessLayeredKept', {
            id: res.id,
            count: res.layeredPreservedCount,
          });
        } else if (res.layeredAction === 'overwritten') {
          setStatusKey('studio.status.exportSuccessSingleOverwrite', { id: res.id });
          loadedMeta.layeredAssets = createEmptyLayeredAssets();
          syncLayeredNotice();
        } else {
          setStatusKey('studio.status.exportSuccess', { id: res.id });
        }
        loadedMeta.sourcePackId = res.id;
        loadedMeta.replacedDanglingSlots.clear();
        syncLayeredNotice();
        if (btnExportChibiPack) {
          btnExportChibiPack.dataset.packId = res.id;
        }
        await refreshPackList(res.id);
      } else if (res && res.error) {
        setStatus(res.error, true);
      } else {
        setStatusKey('studio.status.exportFailed', null, true);
      }
    } catch (err) {
      if (err && err.message) setStatus(err.message, true);
      else setStatusKey('studio.status.exportException', null, true);
    } finally {
      isExporting = false;
      syncPackActionButtons();
    }
  });

  if (btnExportChibiPack) {
    btnExportChibiPack.addEventListener('click', async () => {
      if (isPackOpBusy()) return;
      const targetId = existingPackSel.value || btnExportChibiPack.dataset.packId || '';
      if (!targetId || !api || !api.exportChibiPack) {
        setStatusKey('studio.status.chibipackNeedPack', null, true);
        return;
      }
      isExportingChibiPack = true;
      syncPackActionButtons();
      try {
        const res = await api.exportChibiPack(targetId);
        if (res && res.ok) {
          setStatusKey('studio.status.chibipackSuccess', { kb: Math.round(res.sizeBytes / 1024) });
        } else if (res && !res.canceled) {
          if (res.error) setStatus(res.error, true);
          else setStatusKey('studio.status.chibipackFailed', null, true);
        }
      } catch (err) {
        if (err && err.message) setStatus(err.message, true);
        else setStatusKey('studio.status.chibipackFailed', null, true);
      } finally {
        isExportingChibiPack = false;
        syncPackActionButtons();
      }
    });
  }

  function applyStudioTheme(themePayload, customCfg) {
    if (!window.ChibiTheme) return;
    const rootEl = document.documentElement;
    window.ChibiTheme.applyPayload(rootEl, themePayload, customCfg);
    if (rootEl.dataset.theme === 'custom' && typeof window.ChibiTheme.isDarkCustomTheme === 'function') {
      const cfg =
        customCfg ||
        (themePayload && typeof themePayload === 'object' ? themePayload.customTheme : null);
      rootEl.style.colorScheme = window.ChibiTheme.isDarkCustomTheme(cfg) ? 'dark' : 'light';
    } else {
      rootEl.style.removeProperty('color-scheme');
    }
  }

  // Expose QC helper only when QC flag is active
  if (api && api.qcEnabled) {
    window.__studioQC = {
      setTheme: (theme, custom) => applyStudioTheme(theme, custom),
      setZoom: (z) => setCanvasZoom(z, z > 1.05),
      setPhysicsPreview: (mode) => setPhysicsPreviewMode(mode),
      runSmartSuggest: () => runSmartAutoSuggest(),
      setEyeTest: (on, lx = 0.75, ly = -0.25) => {
        testLookX = lx;
        testLookY = ly;
        setEyeTestMode(on);
      },
      loadDemoImage: (src) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            rawImages.idle = img;
            pins.eyeL = { x: 204, y: 183 };
            pins.eyeR = { x: 277, y: 179 };
            pins.cheekL = { x: 193, y: 206 };
            pins.cheekR = { x: 291, y: 206 };
            renderSlots();
            rebuildAllAligned();
            updateCoordLabels();
            resolve(true);
          };
          img.src = src;
        }),
    };
  }

  if (charNameEl) {
    charNameEl.addEventListener('input', () => {
      charNameTouched = true;
    });
  }

  function refreshLocalizedDynamicUi() {
    initialUiRendered = true;
    if (!charNameTouched && charNameEl) {
      charNameEl.value = t('studio.defaultCharName');
    }
    btnEyeTest.textContent = eyeTestMode ? t('studio.btnEyeTestStop') : t('studio.btnEyeTest');
    renderPackOptions(lastPackList, undefined, true);
    syncLayeredNotice();
    syncSmartCompareUi();
    renderSlots();
    updateCoordLabels();
    syncZoomButtons();
    renderStage();
    if (lastStatusState && lastStatusState.key) {
      statusMsg.textContent = t(lastStatusState.key, lastStatusState.vars);
      statusMsg.classList.toggle('is-err', Boolean(lastStatusState.isErr));
    }
  }

  function renderInitialUi() {
    initialUiRendered = true;
    if (!charNameTouched && charNameEl && !charNameEl.value) {
      charNameEl.value = t('studio.defaultCharName');
    }
    syncLayeredNotice();
    syncSmartCompareUi();
    renderSlots();
    updateCoordLabels();
    syncZoomButtons();
    renderStage();
  }

  const winMinBtn = document.getElementById('studio-win-min');
  const winCloseBtn = document.getElementById('studio-win-close');
  if (winMinBtn) winMinBtn.addEventListener('click', () => api && api.winAction && api.winAction('minimize'));
  if (winCloseBtn) winCloseBtn.addEventListener('click', () => api && api.winAction && api.winAction('close'));

  if (api) {
    const themeReady = api.getTheme
      ? api
          .getTheme()
          .then((tTheme) => {
            if (tTheme) applyStudioTheme(tTheme);
          })
          .catch(() => {})
      : Promise.resolve();
    if (api.onThemeSync) {
      api.onThemeSync((tTheme) => {
        if (tTheme) applyStudioTheme(tTheme);
      });
    }
    const i18nReady = i18n
      ? i18n.init(api, () => refreshLocalizedDynamicUi(), { prehydrate: true, deferReady: true })
      : Promise.resolve();
    Promise.all([i18nReady, themeReady]).finally(() => {
      if (!initialUiRendered) renderInitialUi();
      if (i18n && typeof i18n.markReady === 'function') i18n.markReady();
      refreshPackList();
    });
  } else {
    renderInitialUi();
  }
})();
