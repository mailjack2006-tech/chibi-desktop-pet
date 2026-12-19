(() => {
  'use strict';

  const api = window.snipAPI;
  const canvas = document.getElementById('snip-canvas');
  const ctx = canvas.getContext('2d');
  let bgImg = null;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let curX = 0;
  let curY = 0;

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
      const rx = Math.min(startX, curX);
      const ry = Math.min(startY, curY);
      const rw = Math.abs(curX - startX);
      const rh = Math.abs(curY - startY);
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
        const px = Math.min(w - tw - 18, Math.max(8, rx));
        const py = ry > 28 ? ry - 24 : ry + rh + 6;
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

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      if (api) api.cancel();
      return;
    }
    if (e.button !== 0 || !bgImg) return;
    dragging = true;
    startX = curX = e.clientX;
    startY = curY = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    draw();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    curX = e.clientX;
    curY = e.clientY;
    draw();
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    const rx = Math.min(startX, e.clientX);
    const ry = Math.min(startY, e.clientY);
    const rw = Math.abs(e.clientX - startX);
    const rh = Math.abs(e.clientY - startY);
    if (rw < 14 || rh < 14 || !bgImg) {
      if (api) api.cancel();
      return;
    }
    const scaleX = bgImg.naturalWidth / Math.max(1, window.innerWidth);
    const scaleY = bgImg.naturalHeight / Math.max(1, window.innerHeight);
    const sx = Math.max(0, Math.round(rx * scaleX));
    const sy = Math.max(0, Math.round(ry * scaleY));
    const sw = Math.max(1, Math.min(bgImg.naturalWidth - sx, Math.round(rw * scaleX)));
    const sh = Math.max(1, Math.min(bgImg.naturalHeight - sy, Math.round(rh * scaleY)));

    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const octx = out.getContext('2d');
    octx.drawImage(bgImg, sx, sy, sw, sh, 0, 0, sw, sh);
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
    if (api) api.cancel();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && api) api.cancel();
  });

  if (api) {
    api.onInit((data) => {
      if (!data || !data.screenDataUrl) return;
      const img = new Image();
      img.onload = () => {
        bgImg = img;
        resize();
      };
      img.src = data.screenDataUrl;
    });
  }
})();
