(() => {
  'use strict';

  const api = window.snipAPI;
  const i18n = window.ChibiI18n;
  const canvas = document.getElementById('snip-canvas');
  const ctx = canvas.getContext('2d');
  const MAX_OUTPUT_EDGE = 2400;
  const SAFE_SCREEN_IMG_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i;

  let bgImg = null;
  let dragging = false;
  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let curX = 0;
  let curY = 0;

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function releaseActiveCapture() {
    if (activePointerId === null) return;
    const pid = activePointerId;
    activePointerId = null;
    try {
      if (canvas.hasPointerCapture && canvas.hasPointerCapture(pid)) {
        canvas.releasePointerCapture(pid);
      }
    } catch (_) {}
  }

  function resetDrag() {
    if (!dragging && activePointerId === null) return;
    dragging = false;
    releaseActiveCapture();
    draw();
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function draw() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, w, h);
    }
    ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.fillRect(0, 0, w, h);

    if (dragging) {
      const x1 = clamp(startX, 0, w);
      const y1 = clamp(startY, 0, h);
      const x2 = clamp(curX, 0, w);
      const y2 = clamp(curY, 0, h);
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.abs(x2 - x1);
      const rh = Math.abs(y2 - y1);
      if (rw > 2 && rh > 2 && bgImg) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        ctx.drawImage(bgImg, 0, 0, w, h);
        ctx.restore();

        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);

        const label = `${Math.round(rw)} × ${Math.round(rh)}`;
        ctx.font = '700 11px "Segoe UI", sans-serif';
        const tw = ctx.measureText(label).width;
        const px = clamp(rx, 8, Math.max(8, w - tw - 18));
        const rawPy = ry > 28 ? ry - 24 : ry + rh + 6;
        const py = clamp(rawPy, 8, Math.max(8, h - 26));
        ctx.fillStyle = 'rgba(18, 22, 34, 0.86)';
        ctx.beginPath();
        ctx.roundRect(px, py, tw + 14, 20, 10);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(label, px + 7, py + 13.5);
      }
    }
  }

  window.addEventListener('resize', resize);
  window.addEventListener('blur', resetDrag);

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      resetDrag();
      if (api) api.cancel();
      return;
    }
    if (e.button !== 0 || !bgImg || dragging) return;
    dragging = true;
    activePointerId = e.pointerId;
    startX = curX = clamp(e.clientX, 0, window.innerWidth);
    startY = curY = clamp(e.clientY, 0, window.innerHeight);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    draw();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    if ((e.buttons & 1) === 0) {
      resetDrag();
      return;
    }
    curX = clamp(e.clientX, 0, window.innerWidth);
    curY = clamp(e.clientY, 0, window.innerHeight);
    draw();
  });

  canvas.addEventListener('pointercancel', resetDrag);
  canvas.addEventListener('lostpointercapture', resetDrag);

  canvas.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    if (e.button !== 0) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    dragging = false;
    releaseActiveCapture();

    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const x1 = clamp(startX, 0, w);
    const y1 = clamp(startY, 0, h);
    const x2 = clamp(e.clientX, 0, w);
    const y2 = clamp(e.clientY, 0, h);
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    if (rw < 14 || rh < 14 || !bgImg) {
      if (api) api.cancel();
      return;
    }

    const scaleX = bgImg.naturalWidth / w;
    const scaleY = bgImg.naturalHeight / h;
    const sx1 = clamp(Math.round(rx * scaleX), 0, Math.max(0, bgImg.naturalWidth - 1));
    const sy1 = clamp(Math.round(ry * scaleY), 0, Math.max(0, bgImg.naturalHeight - 1));
    const sx2 = clamp(Math.round((rx + rw) * scaleX), sx1 + 1, bgImg.naturalWidth);
    const sy2 = clamp(Math.round((ry + rh) * scaleY), sy1 + 1, bgImg.naturalHeight);
    const sw = Math.max(1, sx2 - sx1);
    const sh = Math.max(1, sy2 - sy1);

    let outW = sw;
    let outH = sh;
    const maxSide = Math.max(sw, sh);
    if (maxSide > MAX_OUTPUT_EDGE) {
      const ratio = MAX_OUTPUT_EDGE / maxSide;
      outW = Math.max(1, Math.round(sw * ratio));
      outH = Math.max(1, Math.round(sh * ratio));
    }

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(bgImg, sx1, sy1, sw, sh, 0, 0, outW, outH);
    const pngDataUrl = out.toDataURL('image/png');
    if (api) {
      api.complete({
        imageDataUrl: pngDataUrl,
        rect: { x: Math.round(rx), y: Math.round(ry), w: Math.round(rw), h: Math.round(rh) },
      });
    }
  });

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    resetDrag();
    if (api) api.cancel();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      resetDrag();
      if (api) api.cancel();
    }
  });

  if (api) {
    let i18nHydrated = false;
    let bgLoaded = false;
    const maybeMarkReady = () => {
      if (i18nHydrated && bgLoaded && i18n && typeof i18n.markReady === 'function') {
        i18n.markReady();
      }
    };
    const i18nReady = i18n
      ? i18n.init(api, null, { prehydrate: true, deferReady: true })
      : Promise.resolve();
    i18nReady.finally(() => {
      i18nHydrated = true;
      maybeMarkReady();
    });
    api.onInit((data) => {
      if (!data || typeof data.screenDataUrl !== 'string' || !SAFE_SCREEN_IMG_RE.test(data.screenDataUrl.trim())) {
        bgLoaded = true;
        maybeMarkReady();
        api.cancel();
        return;
      }
      const img = new Image();
      img.onload = () => {
        if (!img.naturalWidth || !img.naturalHeight) {
          bgLoaded = true;
          maybeMarkReady();
          api.cancel();
          return;
        }
        bgImg = img;
        resize();
        bgLoaded = true;
        maybeMarkReady();
      };
      img.onerror = () => {
        bgLoaded = true;
        maybeMarkReady();
        api.cancel();
      };
      img.src = data.screenDataUrl.trim();
    });
  }
})();
