(() => {
  'use strict';

  const api = window.studioAPI || null;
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
  const existingPackSel = document.getElementById('existing-pack-sel');
  const btnLoadPack = document.getElementById('btn-load-pack');
  const btnResetEdit = document.getElementById('btn-reset-edit');
  const btnDelPack = document.getElementById('btn-del-pack');
  const statusMsg = document.getElementById('status-msg');

  const SLOTS = [
    { key: 'idle', label: 'idle.png (必)', required: true },
    { key: 'blink', label: 'blink.png' },
    { key: 'happy', label: 'happy.png' },
    { key: 'sitting', label: 'sitting.png' },
    { key: 'sittingBlink', label: 'sit_blink.png' },
    { key: 'sittingHappy', label: 'sit_happy.png' },
    { key: 'dangling', label: 'dangling.png' },
    { key: 'danglingHigh', label: 'high_lift.png' },
    { key: 'falling', label: 'falling.png' },
  ];

  const rawImages = {}; // key -> HTMLImageElement
  const alignedCanvases = {}; // key -> 512x512 HTMLCanvasElement
  let sharedIdleBox = null;
  let activeSlotForPicker = 'idle';
  let activePin = 'eyeL';
  let eyeTestMode = false;
  let testLookX = 0;
  let testLookY = 0;
  let deleteConfirmArmed = false;
  let deleteConfirmTimer = null;
  let viewZoom = 1.0;
  let viewPanX = 0;
  let viewPanY = 0;
  let isPanning = false;
  let panStartClientX = 0;
  let panStartClientY = 0;
  let panOriginX = 0;
  let panOriginY = 0;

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
    document.querySelectorAll('.zoom-btn').forEach((btn) => {
      const z = Number(btn.dataset.zoom || 1);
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

  const pins = {
    eyeL: null,
    eyeR: null,
    cheekL: null,
    cheekR: null,
    pinch: { x: 256, y: 76 },
    sitSeatY: 364,
    eyeRadius: 18,
  };

  function setStatus(msg, isErr = false) {
    statusMsg.textContent = msg;
    statusMsg.classList.toggle('is-err', Boolean(isErr));
  }

  function measureAlphaBox(img) {
    const iw = img.naturalWidth || img.width || SPRITE;
    const ih = img.naturalHeight || img.height || SPRITE;
    const off = document.createElement('canvas');
    off.width = iw;
    off.height = ih;
    const octx = off.getContext('2d', { willReadFrequently: true });
    octx.drawImage(img, 0, 0, iw, ih);
    const data = octx.getImageData(0, 0, iw, ih).data;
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
    for (const k of Object.keys(alignedCanvases)) delete alignedCanvases[k];
    sharedIdleBox = null;
    if (rawImages.idle) {
      const res = buildAlignedCanvas(rawImages.idle, null);
      alignedCanvases.idle = res.canvas;
      sharedIdleBox = res.box;
    }
    for (const slot of SLOTS) {
      if (slot.key === 'idle' || !rawImages[slot.key]) continue;
      const useShared = slot.key === 'blink' || slot.key === 'happy' ? sharedIdleBox : null;
      alignedCanvases[slot.key] = buildAlignedCanvas(rawImages[slot.key], useShared).canvas;
    }
    btnExport.disabled = !alignedCanvases.idle;
    stageEmpty.classList.toggle('is-hidden', Boolean(alignedCanvases.idle));
    renderStage();
  }

  function buildTrayIconDataUrl() {
    const src = alignedCanvases.idle;
    if (!src) return null;
    const out = document.createElement('canvas');
    out.width = 64;
    out.height = 64;
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    // Crop upper head portion cleanly for crisp taskbar tray icon
    octx.drawImage(src, 96, 36, 320, 320, 0, 0, 64, 64);
    return out.toDataURL('image/png');
  }

  function updateCoordLabels() {
    const fmt = (p) => (p ? `${Math.round(p.x)}, ${Math.round(p.y)}` : '未設定');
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

  function drawPin(sx, sy, color, label, ringRadius = 0, placement = 'right') {
    const pt = spriteToCanvas(sx, sy);
    const x = pt.x;
    const y = pt.y;
    const scaledRing = ringRadius * viewZoom;
    if (scaledRing > 0) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.58;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(x, y, scaledRing, 0, Math.PI * 2);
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
    ctx.fillStyle = color;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    drawPillLabel(lx, ly, label);
  }

  function renderStage() {
    ctx.clearRect(0, 0, SPRITE, SPRITE);
    const poseKey = previewPoseSel.value;
    const poseCanvas = alignedCanvases[poseKey] || alignedCanvases.idle;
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
      ctx.save();
      ctx.fillStyle = 'rgba(10, 132, 255, 0.90)';
      ctx.beginPath();
      ctx.roundRect(104, SPRITE - 36, SPRITE - 208, 26, 13);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 12px "Microsoft JhengHei UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('即時轉眼測試中 — 移動滑鼠觀察眼珠幅度', SPRITE * 0.5, SPRITE - 19);
      ctx.restore();
      return;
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
      drawPillLabel(SPRITE - 76, feetPt.y - 15, '腳底基準 y=490', 'rgba(218, 48, 92, 0.88)', '#FFFFFF');
    }

    // Sitting seat line when viewing sitting pose OR editing sitSeat
    if (poseKey === 'sitting' || activePin === 'sitSeat') {
      const sitPt = spriteToCanvas(256, pins.sitSeatY);
      if (sitPt.y >= 6 && sitPt.y <= SPRITE - 4) {
        ctx.save();
        ctx.strokeStyle = 'rgba(230, 168, 46, 0.90)';
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(16, sitPt.y);
        ctx.lineTo(SPRITE - 16, sitPt.y);
        ctx.stroke();
        ctx.restore();
        drawPillLabel(92, sitPt.y - 15, `工作列坐姿線 y=${Math.round(pins.sitSeatY)}`, 'rgba(186, 124, 14, 0.90)', '#FFFFFF');
      }
    }

    if (pins.eyeL) drawPin(pins.eyeL.x, pins.eyeL.y, '#0A84FF', '左眼', pins.eyeRadius, 'top-left');
    if (pins.eyeR) drawPin(pins.eyeR.x, pins.eyeR.y, '#0A84FF', '右眼', pins.eyeRadius, 'top-right');
    if (pins.cheekL) drawPin(pins.cheekL.x, pins.cheekL.y, '#F2577D', '左臉', 0, 'bottom-left');
    if (pins.cheekR) drawPin(pins.cheekR.x, pins.cheekR.y, '#F2577D', '右臉', 0, 'bottom-right');
    if (pins.pinch) drawPin(pins.pinch.x, pins.pinch.y, '#18A957', '拎起點', 0, 'right');
  }

  function renderSlots() {
    slotGrid.innerHTML = '';
    for (const slot of SLOTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot-btn' + (slot.required ? ' is-required' : '') + (rawImages[slot.key] ? ' is-loaded' : '');

      const lbl = document.createElement('span');
      lbl.textContent = (rawImages[slot.key] ? '✓ ' : '+ ') + slot.label;

      const clr = document.createElement('span');
      clr.className = 'slot-clear';
      clr.textContent = '×';
      clr.title = '移除';
      clr.addEventListener('click', (e) => {
        e.stopPropagation();
        delete rawImages[slot.key];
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

  function loadFileIntoSlot(file, slotKey) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        rawImages[slotKey] = img;
        if (slotKey === 'sitting') previewPoseSel.value = 'sitting';
        else if (slotKey === 'idle') previewPoseSel.value = 'idle';
        renderSlots();
        rebuildAllAligned();
        setStatus(`已載入 ${slotKey}（${img.naturalWidth}×${img.naturalHeight}）`);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  filePicker.addEventListener('change', () => {
    if (filePicker.files && filePicker.files[0]) {
      loadFileIntoSlot(filePicker.files[0], activeSlotForPicker);
    }
  });

  // Drag & drop PNGs directly onto preview stage (smart filename auto-matching!)
  canvasBox.addEventListener('dragover', (e) => {
    e.preventDefault();
    canvasBox.classList.add('is-dragover');
  });
  canvasBox.addEventListener('dragleave', () => canvasBox.classList.remove('is-dragover'));
  canvasBox.addEventListener('drop', (e) => {
    e.preventDefault();
    canvasBox.classList.remove('is-dragover');
    const files = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    for (const file of files) {
      const low = file.name.toLowerCase();
      let target = !rawImages.idle ? 'idle' : activeSlotForPicker;
      if (low.includes('sitting_blink') || low.includes('sit_blink')) target = 'sittingBlink';
      else if (low.includes('sitting_happy') || low.includes('sit_happy')) target = 'sittingHappy';
      else if (low.includes('sitting') || low.includes('sit')) target = 'sitting';
      else if (low.includes('dangling_high') || low.includes('high')) target = 'danglingHigh';
      else if (low.includes('dangling')) target = 'dangling';
      else if (low.includes('falling') || low.includes('fall')) target = 'falling';
      else if (low.includes('blink')) target = 'blink';
      else if (low.includes('happy')) target = 'happy';
      else if (low.includes('idle')) target = 'idle';
      loadFileIntoSlot(file, target);
    }
  });

  // Zoom buttons + wheel zoom + right/middle drag pan
  document.querySelectorAll('.zoom-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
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

  // Click canvas to place selected calibration pin (or right/middle-drag to pan when zoomed!)
  canvas.addEventListener('pointerdown', (e) => {
    if (viewZoom > 1.01 && (e.button === 1 || e.button === 2)) {
      e.preventDefault();
      isPanning = true;
      panStartClientX = e.clientX;
      panStartClientY = e.clientY;
      panOriginX = viewPanX;
      panOriginY = viewPanY;
      canvasBox.classList.add('is-panning');
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (e.button !== 0 || eyeTestMode) return;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * SPRITE;
    const cy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * SPRITE;
    const sp = canvasToSprite(cx, cy);
    const sx = Math.max(0, Math.min(SPRITE, sp.x));
    const sy = Math.max(0, Math.min(SPRITE, sp.y));
    if (activePin === 'sitSeat') {
      pins.sitSeatY = Math.round(sy);
    } else {
      pins[activePin] = { x: Math.round(sx), y: Math.round(sy) };
    }
    updateCoordLabels();
    renderStage();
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
    if (!eyeTestMode) return;
    const rect = canvas.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    testLookX = Math.max(-1, Math.min(1, nx * 1.15));
    testLookY = Math.max(-1, Math.min(1, ny * 1.15));
    renderStage();
  });

  function stopPan(e) {
    if (!isPanning) return;
    isPanning = false;
    canvasBox.classList.remove('is-panning');
    if (e && e.pointerId !== undefined) {
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    }
  }
  canvas.addEventListener('pointerup', stopPan);
  canvas.addEventListener('pointercancel', stopPan);

  canvas.addEventListener('pointerleave', () => {
    if (!eyeTestMode) return;
    testLookX = 0;
    testLookY = 0;
    renderStage();
  });

  function setEyeTestMode(on) {
    eyeTestMode = Boolean(on);
    btnEyeTest.classList.toggle('is-active-test', eyeTestMode);
    btnEyeTest.textContent = eyeTestMode ? '結束測試' : '測試轉眼';
    canvasBox.classList.toggle('is-eye-test', eyeTestMode);
    if (!eyeTestMode) {
      testLookX = 0;
      testLookY = 0;
    }
    renderStage();
  }

  btnEyeTest.addEventListener('click', () => {
    if (!eyeTestMode && (!alignedCanvases.idle || !pins.eyeL || !pins.eyeR)) {
      setStatus('請先放入待機圖並點選左眼、右眼中心再測試轉眼', true);
      return;
    }
    setEyeTestMode(!eyeTestMode);
  });

  async function refreshPackList(selectId = '') {
    if (!api || !api.listPacks) return;
    const list = await api.listPacks();
    existingPackSel.innerHTML = '<option value="">— 新建空白角色包 —</option>';
    for (const p of list || []) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.name} (${p.id})`;
      existingPackSel.appendChild(opt);
    }
    if (selectId) existingPackSel.value = selectId;
    syncPackActionButtons();
  }

  function resetDeleteConfirm() {
    deleteConfirmArmed = false;
    if (deleteConfirmTimer) {
      clearTimeout(deleteConfirmTimer);
      deleteConfirmTimer = null;
    }
    btnDelPack.textContent = '刪除';
  }

  function syncPackActionButtons() {
    resetDeleteConfirm();
    const id = existingPackSel.value;
    btnLoadPack.disabled = !id;
    btnDelPack.disabled = !id;
    const expBtn = document.getElementById('btn-export-chibipack');
    if (expBtn) expBtn.disabled = !id && !expBtn.dataset.packId;
  }

  existingPackSel.addEventListener('change', syncPackActionButtons);

  btnLoadPack.addEventListener('click', async () => {
    const id = existingPackSel.value;
    if (!id || !api || !api.getPack) return;
    setStatus('載入角色包中...');
    const res = await api.getPack(id);
    if (!res || !res.ok || !res.pack) {
      setStatus((res && res.error) || '讀取失敗', true);
      return;
    }
    const pk = res.pack;
    setEyeTestMode(false);
    for (const k of Object.keys(rawImages)) delete rawImages[k];
    charNameEl.value = pk.name;
    charIdEl.value = pk.id;
    chkAutoAlign.checked = false;

    const loadImg = (src) =>
      new Promise((resolve) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = src;
      });
    const pngs = pk.pngs || {};
    for (const slot of SLOTS) {
      if (pngs[slot.key]) {
        const im = await loadImg(pngs[slot.key]);
        if (im) rawImages[slot.key] = im;
      }
    }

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
    pins.pinch = pk.anchors ? { x: pk.anchors.pinchX || 256, y: pk.anchors.pinchY || 76 } : { x: 256, y: 76 };
    pins.sitSeatY = pk.anchors && pk.anchors.sitSeatY ? pk.anchors.sitSeatY : 364;

    previewPoseSel.value = 'idle';
    renderSlots();
    rebuildAllAligned();
    updateCoordLabels();
    setStatus(`已載入「${pk.name}」進行編輯`);
  });

  if (btnResetEdit) {
    btnResetEdit.addEventListener('click', () => {
      setEyeTestMode(false);
      for (const k of Object.keys(rawImages)) delete rawImages[k];
      existingPackSel.value = '';
      syncPackActionButtons();
      charNameEl.value = '我的新桌寵';
      charIdEl.value = 'my_chibi';
      chkAutoAlign.checked = true;
      pins.eyeL = null;
      pins.eyeR = null;
      pins.cheekL = null;
      pins.cheekR = null;
      pins.pinch = { x: 256, y: 76 };
      pins.sitSeatY = 364;
      pins.eyeRadius = 18;
      eyeRadInput.value = '18';
      previewPoseSel.value = 'idle';
      renderSlots();
      rebuildAllAligned();
      updateCoordLabels();
      setStatus('已重置為空白編輯狀態');
    });
  }

  btnDelPack.addEventListener('click', async () => {
    const id = existingPackSel.value;
    if (!id || !api || !api.deletePack) return;
    if (!deleteConfirmArmed) {
      deleteConfirmArmed = true;
      btnDelPack.textContent = '再按確認';
      deleteConfirmTimer = setTimeout(resetDeleteConfirm, 3000);
      return;
    }
    resetDeleteConfirm();
    const res = await api.deletePack(id);
    if (res && res.ok) {
      setStatus(`已刪除角色包：${id}`);
      await refreshPackList('');
    } else {
      setStatus((res && res.error) || '刪除失敗', true);
    }
  });

  document.querySelectorAll('.pin-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pin-btn').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      activePin = btn.dataset.pin;
      renderStage();
    });
  });

  eyeRadInput.addEventListener('input', () => {
    pins.eyeRadius = Number(eyeRadInput.value) || 18;
    updateCoordLabels();
    renderStage();
  });

  btnClearPins.addEventListener('click', () => {
    pins.eyeL = null;
    pins.eyeR = null;
    pins.cheekL = null;
    pins.cheekR = null;
    updateCoordLabels();
    renderStage();
  });

  previewPoseSel.addEventListener('change', () => renderStage());
  chkAutoAlign.addEventListener('change', () => rebuildAllAligned());

  btnExport.addEventListener('click', async () => {
    if (!api || !alignedCanvases.idle) return;
    btnExport.disabled = true;
    setStatus('匯出中...');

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
          }
        : null;

    const res = await api.exportPack({
      id: charIdEl.value.trim(),
      name: charNameEl.value.trim(),
      pngs,
      eyes,
      cheeks,
      anchors: {
        feetX: FEET_X,
        feetY: FEET_Y,
        sitSeatY: pins.sitSeatY,
        pinchX: pins.pinch ? pins.pinch.x : 256,
        pinchY: pins.pinch ? pins.pinch.y : 76,
      },
      activateNow: chkActivate.checked,
    });

    btnExport.disabled = false;
    if (res && res.ok) {
      setStatus(`匯出成功！已建立 characters/${res.id}`);
      refreshPackList(res.id);
      if (btnExportChibiPack) {
        btnExportChibiPack.disabled = false;
        btnExportChibiPack.dataset.packId = res.id;
      }
    } else {
      setStatus((res && res.error) || '匯出失敗', true);
    }
  });

  const btnExportChibiPack = document.getElementById('btn-export-chibipack');
  if (btnExportChibiPack) {
    btnExportChibiPack.addEventListener('click', async () => {
      const targetId = existingPackSel.value || btnExportChibiPack.dataset.packId || '';
      if (!targetId || !api || !api.exportChibiPack) {
        setStatus('請先匯出或載入一個角色包再打包 .chibipack', true);
        return;
      }
      const res = await api.exportChibiPack(targetId);
      if (res && res.ok) {
        setStatus(`已打包 .chibipack（${Math.round(res.sizeBytes / 1024)} KB）`);
      } else if (res && !res.canceled) {
        setStatus((res && res.error) || '打包失敗', true);
      }
    });
  }

  // Expose QC helper
  window.__studioQC = {
    setTheme: (theme, custom) => window.ChibiTheme.applyPayload(document.documentElement, theme, custom),
    setZoom: (z) => setCanvasZoom(z, z > 1.05),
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

  renderSlots();
  updateCoordLabels();
  renderStage();
  const winMinBtn = document.getElementById('studio-win-min');
  const winCloseBtn = document.getElementById('studio-win-close');
  if (winMinBtn) winMinBtn.addEventListener('click', () => api && api.winAction && api.winAction('minimize'));
  if (winCloseBtn) winCloseBtn.addEventListener('click', () => api && api.winAction && api.winAction('close'));

  if (api) {
    if (api.getTheme) api.getTheme().then((t) => window.ChibiTheme.applyPayload(document.documentElement, t));
    if (api.onThemeSync) api.onThemeSync((t) => window.ChibiTheme.applyPayload(document.documentElement, t));
    refreshPackList();
  }
})();
