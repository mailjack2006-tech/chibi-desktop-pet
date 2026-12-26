// Zero-Reflow Spatial Widget Layout, Cached Hit-Testing, Pomodoro Timer, Sedentary Nudge & Welcome Card
// Extracted from renderer.js (P-07) — zero-bundler CSP-safe IIFE mounted on window.ChibiWidgetLayout.
(function (root) {
  'use strict';

  const SPRITE_SIZE =
    root && root.ChibiWebGLStage && root.ChibiWebGLStage.SPRITE_CONSTANTS
      ? root.ChibiWebGLStage.SPRITE_CONSTANTS.SPRITE_SIZE
      : 512;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function formatMMSS(sec) {
    const n = Number(sec);
    const s = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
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

  function computeWidgetPlacements({
    items = [],
    vp,
    cx,
    headTopY,
    petBoxLeft,
    petBoxRight,
    petBottomY,
    displaySize = 256,
    padEdge = 12,
    topSafeY = 12,
    gapY = 8,
    sideGap = 14,
    colGapX = 10,
  } = {}) {
    const placements = new Map();
    if (!Array.isArray(items) || items.length === 0 || !vp) {
      return { mode: 'stack', placements, lastStackTopY: 0 };
    }

    const viewW = Math.max(200, Number(vp.viewW) || 1280);
    const viewH = Math.max(200, Number(vp.viewH) || 720);
    const taskbarTopY = Math.max(120, Math.min(viewH, Number(vp.taskbarTopY) || viewH));
    const dpr = Math.max(1, Number(vp.dpr) || 1);
    const safeTop = Math.max(padEdge, Number(topSafeY) || padEdge);

    const overheadAnchorY = headTopY - 24;
    const availAboveHead = overheadAnchorY - safeTop;
    const totalStackH = items.reduce((acc, it) => acc + it.h, 0) + gapY * Math.max(0, items.length - 1);
    const stackOverflowsTop = totalStackH > availAboveHead;
    const isCompactViewport =
      viewH <= 760 || (dpr >= 1.5 && viewH <= 840) || (viewW <= 1024 && viewH <= 800);

    const leftAvailW = Math.max(0, Math.floor(petBoxLeft - sideGap - padEdge));
    const rightAvailW = Math.max(0, Math.floor(viewW - padEdge - (petBoxRight + sideGap)));
    const canUseSide = items.some((it) => it.w <= leftAvailW || it.w <= rightAvailW);

    const useDualSide =
      canUseSide &&
      (stackOverflowsTop ||
        (isCompactViewport &&
          (items.length >= 2 || totalStackH > Math.max(96, availAboveHead - 36))));

    if (!useDualSide) {
      let stackBottomY = Math.max(safeTop + 42, overheadAnchorY);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const x = clamp(cx - it.w * 0.5, padEdge, Math.max(padEdge, viewW - it.w - padEdge));
        const y = Math.max(safeTop, stackBottomY - it.h);
        placements.set(it.key, { x: Math.round(x), y: Math.round(y), w: it.w, h: it.h, side: 'top' });
        stackBottomY = y - gapY;
      }
      return { mode: 'stack', placements, lastStackTopY: stackBottomY };
    }

    // Dual-side head-avoidance layout: flank left & right of the pet's safe exclusion zone
    const maxFloorY = Math.max(safeTop + 60, taskbarTopY - 12);
    const petSpanY = Math.max(80, Math.min(taskbarTopY, petBottomY) - headTopY);
    const sideBaseBottomY = clamp(
      Math.round(headTopY + Math.min(displaySize * 0.68, Math.max(88, petSpanY * 0.72))),
      safeTop + 60,
      maxFloorY
    );
    const maxColH = Math.max(80, maxFloorY - safeTop);

    // Deterministic side assignment order: anchor music first, balance smaller/other cards across opposite side
    const SIDE_ORDER = { music: 0, pomo: 1, sed: 2, welcome: 3, plugins: 4 };
    const ordered = items.slice().sort((a, b) => {
      const oa = Object.prototype.hasOwnProperty.call(SIDE_ORDER, a.key) ? SIDE_ORDER[a.key] : 9;
      const ob = Object.prototype.hasOwnProperty.call(SIDE_ORDER, b.key) ? SIDE_ORDER[b.key] : 9;
      return oa - ob;
    });

    const leftCols = [{ edgeX: petBoxLeft - sideGap, availW: leftAvailW, usedH: 0, maxW: 0, items: [] }];
    const rightCols = [{ edgeX: petBoxRight + sideGap, availW: rightAvailW, usedH: 0, maxW: 0, items: [] }];
    const topFallback = [];

    const tryFindColOnSide = (cols, side, it) => {
      for (let i = 0; i < cols.length; i++) {
        const col = cols[i];
        const addH = col.items.length > 0 ? gapY + it.h : it.h;
        const widthCap = i < cols.length - 1 && col.maxW > 0 ? Math.min(col.availW, col.maxW) : col.availW;
        if (it.w <= widthCap && col.usedH + addH <= maxColH) {
          return { side, cols, col, colIdx: i, isNewCol: false, overflow: false };
        }
      }
      // Propose an outer column further away from the pet if horizontal space permits (do not mutate until chosen)
      const last = cols[cols.length - 1];
      if (last && last.items.length > 0 && last.maxW > 0) {
        const nextEdgeX =
          side === 'left'
            ? last.edgeX - last.maxW - colGapX
            : last.edgeX + last.maxW + colGapX;
        const nextAvailW =
          side === 'left'
            ? Math.max(0, Math.floor(nextEdgeX - padEdge))
            : Math.max(0, Math.floor(viewW - padEdge - nextEdgeX));
        if (it.w <= nextAvailW) {
          const newCol = { edgeX: nextEdgeX, availW: nextAvailW, usedH: 0, maxW: 0, items: [] };
          return { side, cols, col: newCol, colIdx: cols.length, isNewCol: true, overflow: false };
        }
      }
      // Last resort on this side: still fits horizontally in inner column (will clamp top)
      const lastCol = cols[cols.length - 1];
      if (lastCol && it.w <= lastCol.availW) {
        return { side, cols, col: lastCol, colIdx: cols.length - 1, isNewCol: false, overflow: true };
      }
      return null;
    };

    const sideTotalH = (cols) => cols.reduce((acc, c) => acc + c.usedH, 0);

    for (let i = 0; i < ordered.length; i++) {
      const it = ordered[i];
      const leftCand = tryFindColOnSide(leftCols, 'left', it);
      const rightCand = tryFindColOnSide(rightCols, 'right', it);

      let chosen = null;
      if (leftCand && rightCand) {
        if (leftCand.overflow !== rightCand.overflow) {
          chosen = leftCand.overflow ? rightCand : leftCand;
        } else if (leftCand.colIdx !== rightCand.colIdx) {
          chosen = leftCand.colIdx < rightCand.colIdx ? leftCand : rightCand;
        } else {
          const lh = leftCand.col.usedH;
          const rh = rightCand.col.usedH;
          if (lh !== rh) {
            chosen = lh < rh ? leftCand : rightCand;
          } else {
            // Tie-break: prefer the wider side first, then balance naturally
            const lTot = sideTotalH(leftCols);
            const rTot = sideTotalH(rightCols);
            if (lTot !== rTot) chosen = lTot < rTot ? leftCand : rightCand;
            else chosen = leftAvailW >= rightAvailW ? leftCand : rightCand;
          }
        }
      } else {
        chosen = leftCand || rightCand;
      }

      if (chosen) {
        if (chosen.isNewCol) {
          chosen.cols.push(chosen.col);
        }
        const col = chosen.col;
        col.usedH += col.items.length > 0 ? gapY + it.h : it.h;
        if (it.w > col.maxW) col.maxW = it.w;
        col.items.push(it);
      } else {
        topFallback.push(it);
      }
    }

    const placeSideCols = (cols, side) => {
      for (let ci = 0; ci < cols.length; ci++) {
        const col = cols[ci];
        if (col.items.length === 0) continue;
        const colH = col.usedH;
        // Anchor near upper body; slide down toward taskbar if taller so top stays >= safeTop
        let bottomY = sideBaseBottomY;
        if (bottomY - colH < safeTop) {
          bottomY = Math.min(maxFloorY, safeTop + colH);
        }
        let cursorBottom = bottomY;
        for (let idx = 0; idx < col.items.length; idx++) {
          const it = col.items[idx];
          const rawX = side === 'left' ? col.edgeX - it.w : col.edgeX;
          const x = clamp(rawX, padEdge, Math.max(padEdge, viewW - padEdge - it.w));
          const y = Math.max(safeTop, cursorBottom - it.h);
          placements.set(it.key, {
            x: Math.round(x),
            y: Math.round(y),
            w: it.w,
            h: it.h,
            side,
          });
          cursorBottom = y - gapY;
        }
      }
    };

    placeSideCols(leftCols, 'left');
    placeSideCols(rightCols, 'right');

    let topStackTopY = 0;
    if (topFallback.length > 0) {
      let topBottomY = Math.max(safeTop + 42, overheadAnchorY);
      const leftUsedH = leftCols.reduce((sum, col) => sum + (col.usedH || 0), 0);
      const rightUsedH = rightCols.reduce((sum, col) => sum + (col.usedH || 0), 0);
      const preferLeft = leftUsedH !== rightUsedH ? leftUsedH < rightUsedH : leftAvailW >= rightAvailW;
      for (let i = 0; i < topFallback.length; i++) {
        const it = topFallback[i];
        const fitsOverhead = topBottomY - it.h >= safeTop;
        const x = fitsOverhead
          ? clamp(cx - it.w * 0.5, padEdge, Math.max(padEdge, viewW - padEdge - it.w))
          : preferLeft
            ? padEdge
            : Math.max(padEdge, viewW - padEdge - it.w);
        const y = Math.max(safeTop, topBottomY - it.h);
        placements.set(it.key, {
          x: Math.round(x),
          y: Math.round(y),
          w: it.w,
          h: it.h,
          side: 'top',
        });
        topBottomY = y - gapY;
      }
      topStackTopY = topBottomY;
    }

    return {
      mode: 'side',
      placements,
      lastStackTopY: topStackTopY,
    };
  }

  function collectWidgetDom(doc = document) {
    return {
      wPomodoro: doc.getElementById('w-pomodoro'),
      pomoTimeEl: doc.getElementById('pomo-time'),
      pomoStopBtn: doc.getElementById('pomo-stop'),
      pomoIconPause: doc.getElementById('pomo-icon-pause'),
      pomoIconPlay: doc.getElementById('pomo-icon-play'),
      pomoProgressFill: doc.getElementById('pomo-progress-fill'),
      pomoCelebrateText: doc.getElementById('pomo-celebrate-text'),
      wSedentary: doc.getElementById('w-sedentary'),
      sedTitleEl: doc.getElementById('sed-title'),
      sedCloseBtn: doc.getElementById('sed-close'),
      wWelcome: doc.getElementById('w-welcome'),
      welcomeOkBtn: doc.getElementById('welcome-ok'),
      welcomeCloseBtn: doc.getElementById('welcome-close'),
      wPlugins: doc.getElementById('w-plugins'),
      wMusic: doc.getElementById('w-music'),
      wDesktopLyrics: doc.getElementById('w-desktop-lyrics'),
    };
  }

  function createWidgetLayout(opts) {
    const {
      uiLayer,
      pet,
      activeChar,
      smartUI,
      pluginsHost,
      physics,
      getViewport,
      getQcFrozen,
      getEcoPaused,
      getMusicBar,
      t,
      callbacks = {},
    } = opts || {};

    const dom = (opts && opts.dom) || collectWidgetDom(document);
    const {
      wPomodoro,
      pomoTimeEl,
      pomoStopBtn,
      pomoIconPause,
      pomoIconPlay,
      pomoProgressFill,
      pomoCelebrateText,
      wSedentary,
      sedTitleEl,
      sedCloseBtn,
      wWelcome,
      welcomeOkBtn,
      welcomeCloseBtn,
      wPlugins,
      wMusic,
      wDesktopLyrics,
    } = dom;

    let lastBusyHidden = false;
    let lastWidgetLayoutKey = '';
    let pomoWatchdogTimer = null;

    function invalidateLayout() {
      lastWidgetLayoutKey = '';
    }

    function resetPosCache(includeDesktopLyrics = true) {
      smartUI.posCache = includeDesktopLyrics
        ? { pomo: '', music: '', sed: '', welcome: '', plugins: '', desktopLyrics: '' }
        : { pomo: '', music: '', sed: '', welcome: '', plugins: '', desktopLyrics: smartUI.posCache.desktopLyrics || '' };
    }

    function isPetUiBusyHidden() {
      const qcFrozen = typeof getQcFrozen === 'function' ? getQcFrozen() : false;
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

    function setWidgetPos(el, cacheKey, x, y) {
      if (!el) return;
      const rx = Math.round(x);
      const ry = Math.round(y);
      const val = `translate3d(${rx}px, ${ry}px, 0)`;
      if (smartUI.posCache[cacheKey] !== val) {
        smartUI.posCache[cacheKey] = val;
        el.style.transform = val;
      }
    }

    function layoutSmartWidgets(force = false) {
      if (!uiLayer) return;
      const vp = getViewport();
      const busyNow = isPetUiBusyHidden();
      if (busyNow !== lastBusyHidden) {
        lastBusyHidden = busyNow;
        uiLayer.classList.toggle('pet-busy-hide', busyNow);
        if (!busyNow) {
          // Ensure widgets reposition cleanly once at final coordinates right before fading back in
          lastWidgetLayoutKey = '';
        }
      }
      if (busyNow && !force) {
        return;
      }

      const visPomo = smartUI.pomo.visible;
      const visMusic = smartUI.music.visible;
      const visSed = smartUI.sedentary.visible;
      const visWelcome = Boolean(smartUI.welcome.visible && wWelcome);
      const hasPlugins = Boolean(pluginsHost && pluginsHost.hasWidgets() && wPlugins);
      const visPlugins = Boolean(hasPlugins && pluginsHost.isVisible());
      if (!hasPlugins) {
        smartUI.posCache.plugins = '';
        smartUI.rectCache.plugins = null;
        smartUI.rectCache.pluginBtns = [];
      }
      if (!visPomo && !visMusic && !visSed && !visWelcome && !hasPlugins) {
        smartUI.lastStackTopY = 0;
        smartUI.layoutMode = 'stack';
        if (uiLayer) {
          uiLayer.classList.remove('is-side-layout');
          uiLayer.dataset.layoutMode = 'stack';
        }
        smartUI.rectCache.pomo = null;
        smartUI.rectCache.music = null;
        smartUI.rectCache.sed = null;
        smartUI.rectCache.welcome = null;
        smartUI.rectCache.plugins = null;
        smartUI.rectCache.pluginBtns = [];
        lastWidgetLayoutKey = '';
        return;
      }

      const s = pet.displaySize / SPRITE_SIZE;
      const cx = pet.isDragging ? pet.pinchX + pet.poseSlideX : pet.x;
      let headTopY;
      if (pet.isDragging) {
        headTopY = pet.pinchY + pet.poseSlideY - 46 * s;
      } else if (pet.isFallingFromDrag) {
        if (activeChar.rigType !== 1) {
          const feet = physics.getFeetAnchor();
          const topH = clamp(feet.y - activeChar.autoTopY, 80, 470);
          headTopY = pet.y - topH * s;
        } else {
          headTopY = pet.y - 440 * s;
        }
      } else if (activeChar.rigType !== 1) {
        if (pet.posture === 'sitting') {
          const sitA = physics.getSitAnchor();
          const sitTopY = activeChar.sitAutoBounds ? activeChar.sitAutoBounds.minY : activeChar.sitAutoTopY;
          const topH = clamp(sitA.y - sitTopY, 80, 470);
          headTopY = pet.y - topH * s;
        } else {
          const feet = physics.getFeetAnchor();
          const topH = clamp(feet.y - activeChar.autoTopY, 80, 470);
          headTopY = pet.y - topH * s;
        }
      } else if (pet.posture === 'sitting') {
        headTopY = pet.y - 456 * s;
      } else {
        headTopY = pet.y - 448 * s;
      }

      const musicMode = visMusic ? (smartUI.music.expanded ? (smartUI.music.artworkExpanded ? 3 : 2) : 1) : 0;
      const hasLyric = smartUI.music.lastLyricShown ? 1 : 0;
      const hasNextLyric = smartUI.music.lastNextLyricShown ? 1 : 0;
      const hasTimeline = smartUI.music.lastTimelineVisible ? 1 : 0;
      const dlRect =
        smartUI.desktopLyrics && smartUI.desktopLyrics.visible && smartUI.rectCache.desktopLyrics
          ? smartUI.rectCache.desktopLyrics
          : null;
      const dlTopSafe =
        dlRect && dlRect.top < vp.viewH * 0.25 && dlRect.bottom > 12
          ? Math.min(Math.round(vp.viewH * 0.24), Math.round(dlRect.bottom + 8))
          : 12;
      const layoutKey = `${Math.round(cx)}|${Math.round(headTopY)}|${vp.viewW}x${vp.viewH}|${Math.round(vp.taskbarTopY)}|${Math.round((vp.dpr || 1) * 100)}|${Math.round(pet.displaySize)}|${dlTopSafe}|${visPomo ? (smartUI.pomo.celebrateTimer > 0 ? 2 : 1) : 0}|${musicMode}|${hasTimeline}|${hasLyric}|${hasNextLyric}|${visSed ? 1 : 0}|${visWelcome ? 1 : 0}|${hasPlugins ? pluginsHost.count() : 0}|${visPlugins ? 1 : 0}`;
      if (!force && layoutKey === lastWidgetLayoutKey) return;
      lastWidgetLayoutKey = layoutKey;

      const padEdge = 12;
      let bodyHalfLeft = pet.displaySize * 0.30;
      let bodyHalfRight = pet.displaySize * 0.30;
      if (activeChar.rigType !== 1) {
        const b = pet.posture === 'sitting' && activeChar.sitAutoBounds ? activeChar.sitAutoBounds : activeChar.autoBounds;
        if (b) {
          const anchor = pet.posture === 'sitting' ? physics.getSitAnchor() : physics.getFeetAnchor();
          bodyHalfLeft = clamp((anchor.x - b.minX) * s, pet.displaySize * 0.20, pet.displaySize * 0.44);
          bodyHalfRight = clamp((b.maxX - anchor.x) * s, pet.displaySize * 0.20, pet.displaySize * 0.44);
        }
      }
      const petBoxLeft = cx - bodyHalfLeft;
      const petBoxRight = cx + bodyHalfRight;
      const petBottomY = Math.min(vp.taskbarTopY, pet.y);

      const items = [];
      if (visPomo && wPomodoro) {
        items.push({ key: 'pomo', el: wPomodoro, w: wPomodoro.offsetWidth || 124, h: wPomodoro.offsetHeight || 32 });
      }
      if (visMusic && wMusic) {
        items.push({
          key: 'music',
          el: wMusic,
          w: wMusic.offsetWidth || (smartUI.music.expanded ? 312 : 230),
          h: wMusic.offsetHeight || (smartUI.music.expanded ? 156 : 36),
        });
      }
      if (visSed && wSedentary) {
        items.push({ key: 'sed', el: wSedentary, w: wSedentary.offsetWidth || 268, h: wSedentary.offsetHeight || 58 });
      }
      if (visWelcome && wWelcome) {
        items.push({ key: 'welcome', el: wWelcome, w: wWelcome.offsetWidth || 312, h: wWelcome.offsetHeight || 226 });
      }
      if (visPlugins && wPlugins) {
        items.push({ key: 'plugins', el: wPlugins, w: wPlugins.offsetWidth || 244, h: wPlugins.offsetHeight || 64 });
      }

      const plan = computeWidgetPlacements({
        items,
        vp,
        cx,
        headTopY,
        petBoxLeft,
        petBoxRight,
        petBottomY,
        displaySize: pet.displaySize,
        padEdge,
        topSafeY: dlTopSafe,
      });

      smartUI.layoutMode = plan.mode;
      if (uiLayer) {
        uiLayer.classList.toggle('is-side-layout', plan.mode === 'side');
        uiLayer.dataset.layoutMode = plan.mode;
      }

      const applyPlacedRect = (key, el, cacheKey) => {
        const pos = plan.placements.get(key);
        if (!pos || !el) {
          smartUI.rectCache[cacheKey] = null;
          if (el) {
            el.classList.remove('is-side-left', 'is-side-right');
          }
          return null;
        }
        setWidgetPos(el, cacheKey, pos.x, pos.y);
        el.classList.toggle('is-side-left', pos.side === 'left');
        el.classList.toggle('is-side-right', pos.side === 'right');
        const rect = {
          left: pos.x,
          top: pos.y,
          right: pos.x + pos.w,
          bottom: pos.y + pos.h,
          width: pos.w,
          height: pos.h,
        };
        smartUI.rectCache[cacheKey] = rect;
        return rect;
      };

      applyPlacedRect('pomo', wPomodoro, 'pomo');
      applyPlacedRect('music', wMusic, 'music');
      applyPlacedRect('sed', wSedentary, 'sed');
      applyPlacedRect('welcome', wWelcome, 'welcome');

      // 5. Modular Plugin Widget Capsules (position hidden container cleanly too so hover reveal never jumps)
      if (hasPlugins && wPlugins) {
        if (visPlugins) {
          const pRect = applyPlacedRect('plugins', wPlugins, 'plugins');
          const rx = pRect ? pRect.left : 0;
          const ry = pRect ? pRect.top : 0;
          const btns = wPlugins.querySelectorAll('.plugin-cap-btn');
          const btnRects = [];
          for (let i = 0; i < btns.length; i++) {
            const btn = btns[i];
            const bw = btn.offsetWidth;
            const bh = btn.offsetHeight;
            if (bw <= 0 || bh <= 0) continue;
            let bx = 0;
            let by = 0;
            let cur = btn;
            while (cur && cur !== wPlugins) {
              bx += cur.offsetLeft;
              by += cur.offsetTop;
              const par = cur.offsetParent;
              if (par && par !== wPlugins) {
                bx += par.clientLeft || 0;
                by += par.clientTop || 0;
              }
              cur = par;
            }
            if (cur === wPlugins) {
              btnRects.push({
                left: rx + bx,
                top: ry + by,
                right: rx + bx + bw,
                bottom: ry + by + bh,
                width: bw,
                height: bh,
              });
            } else {
              const r = btn.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) {
                btnRects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
              }
            }
          }
          smartUI.rectCache.pluginBtns = btnRects;
        } else {
          const pw = wPlugins.offsetWidth || 244;
          const ph = wPlugins.offsetHeight || 64;
          const hiddenX = clamp(cx - pw * 0.5, padEdge, Math.max(padEdge, vp.viewW - pw - padEdge));
          const hiddenY = Math.max(dlTopSafe, (plan.lastStackTopY > 0 ? plan.lastStackTopY : Math.max(54, headTopY - 24)) - ph);
          setWidgetPos(wPlugins, 'plugins', hiddenX, hiddenY);
          wPlugins.classList.remove('is-side-left', 'is-side-right');
          smartUI.rectCache.plugins = null;
          smartUI.rectCache.pluginBtns = [];
        }
      } else {
        smartUI.rectCache.plugins = null;
        smartUI.rectCache.pluginBtns = [];
      }

      smartUI.lastStackTopY = plan.lastStackTopY;
    }

    function isPointOverVisibleWidget(mx, my) {
      const musicBar = typeof getMusicBar === 'function' ? getMusicBar() : null;
      if (!uiLayer || pet.clickThroughLock || pet.isHidden) {
        smartUI.music.hovered = false;
        smartUI.music.hoverExpandTimer = 0;
        smartUI.sedentary.hovered = false;
        if (smartUI.desktopLyrics.hovered) {
          smartUI.desktopLyrics.hovered = false;
          if (wDesktopLyrics) wDesktopLyrics.classList.remove('is-hovered');
        }
        return false;
      }

      if (isPetUiBusyHidden()) {
        // Pet-attached .pet-widget cards are hidden during drag/fall/cooldown,
        // but standalone #w-desktop-lyrics stays visible & interactive.
        smartUI.music.hovered = false;
        smartUI.music.hoverExpandTimer = 0;
        smartUI.sedentary.hovered = false;
        if (
          musicBar &&
          smartUI.desktopLyrics.visible &&
          !smartUI.desktopLyrics.locked &&
          !smartUI.rectCache.desktopLyricsStage
        ) {
          musicBar.layoutDesktopLyrics(true);
        }
        return Boolean(musicBar && musicBar.hitTestDesktopLyrics(mx, my));
      }

      if (
        (smartUI.music.visible && !smartUI.rectCache.music) ||
        (smartUI.sedentary.visible && !smartUI.rectCache.sed) ||
        (smartUI.pomo.visible && !smartUI.rectCache.pomo) ||
        (smartUI.welcome.visible && !smartUI.rectCache.welcome)
      ) {
        layoutSmartWidgets(true);
      }
      if (
        musicBar &&
        smartUI.desktopLyrics.visible &&
        !smartUI.desktopLyrics.locked &&
        !smartUI.rectCache.desktopLyricsStage
      ) {
        musicBar.layoutDesktopLyrics(true);
      }
      let overAny = false;

      if (smartUI.music.visible) {
        const overM = isPointInRect(mx, my, smartUI.rectCache.music, 3);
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
        const overS = isPointInRect(mx, my, smartUI.rectCache.sed, 4);
        smartUI.sedentary.hovered = overS;
        if (overS) overAny = true;
      } else {
        smartUI.sedentary.hovered = false;
      }

      if (smartUI.pomo.visible && isPointInRect(mx, my, smartUI.rectCache.pomo, 4)) {
        overAny = true;
      }

      if (smartUI.welcome.visible && isPointInRect(mx, my, smartUI.rectCache.welcome, 4)) {
        overAny = true;
      }

      if (musicBar && musicBar.hitTestDesktopLyrics(mx, my)) {
        overAny = true;
      }

      return overAny;
    }

    // ----- Mini Pomodoro Focus Timer Logic -----
    function stopPomoWatchdog() {
      if (pomoWatchdogTimer) {
        clearInterval(pomoWatchdogTimer);
        pomoWatchdogTimer = null;
      }
    }

    function ensurePomoWatchdog() {
      const p = smartUI.pomo;
      if (p.active && !p.paused) {
        if (!pomoWatchdogTimer) {
          pomoWatchdogTimer = setInterval(() => {
            tickPomodoroWallClock();
          }, 1000);
        }
      } else {
        stopPomoWatchdog();
      }
    }

    function syncPomodoroDOM() {
      const p = smartUI.pomo;
      const isCelebrate = !p.active && p.celebrateTimer > 0;
      p.visible = p.active || isCelebrate;
      if (wPomodoro) {
        wPomodoro.classList.toggle('is-visible', p.visible);
        wPomodoro.classList.toggle('is-paused', p.active && p.paused);
        wPomodoro.classList.toggle('is-break', p.active && p.isBreak);
        wPomodoro.classList.toggle('is-celebrate', isCelebrate);
      }

      if (!p.visible) {
        smartUI.rectCache.pomo = null;
        lastWidgetLayoutKey = '';
      }

      if (p.active) {
        const nextTimeStr = formatMMSS(Math.ceil(Number.isFinite(p.remainingSec) ? p.remainingSec : 0));
        if (nextTimeStr !== p.lastTimeStr) {
          p.lastTimeStr = nextTimeStr;
          if (pomoTimeEl) pomoTimeEl.textContent = nextTimeStr;
        }
        const prog = p.totalSec > 0 && Number.isFinite(p.remainingSec) ? clamp(1 - p.remainingSec / p.totalSec, 0, 1) : 0;
        const q = Math.round(prog * 1000);
        if (q !== p.lastProgressQ) {
          p.lastProgressQ = q;
          if (pomoProgressFill) pomoProgressFill.style.transform = `scaleX(${(q / 1000).toFixed(4)})`;
        }
        if (pomoIconPause) pomoIconPause.style.display = p.paused ? 'none' : 'block';
        if (pomoIconPlay) pomoIconPlay.style.display = p.paused ? 'block' : 'none';
      }
    }

    function completePomodoro() {
      const p = smartUI.pomo;
      if (!p.active) return;
      const wasBreak = p.isBreak;
      p.active = false;
      p.paused = false;
      p.isBreak = false;
      p.remainingSec = 0;
      p.endAt = 0;
      p.lastWallAt = 0;
      stopPomoWatchdog();
      const nowWall = Date.now();
      p.celebrateTimer = 6.5;
      p.celebrateEndAt = nowWall + 6500;
      p.celebrateLastWallAt = nowWall;
      p.celebrateKind = wasBreak ? 'break' : 'focus';
      p.celebrateCustomText = '';
      if (pomoCelebrateText) {
        pomoCelebrateText.textContent = wasBreak
          ? t('pet.pomodoro.celebrateBreak')
          : t('pet.pomodoro.celebrateFocus');
      }
      if (typeof callbacks.onNotifyPomodoroState === 'function') {
        callbacks.onNotifyPomodoroState({ active: false, paused: false });
      }
      if (typeof callbacks.onPlayMicroSfx === 'function') {
        callbacks.onPlayMicroSfx('chime');
      }
      const ecoPaused = typeof getEcoPaused === 'function' ? getEcoPaused() : false;
      if (!ecoPaused && !pet.isHidden) {
        if (typeof callbacks.onTriggerHappyClick === 'function') callbacks.onTriggerHappyClick();
        if (typeof callbacks.onSpawnParticles === 'function') {
          callbacks.onSpawnParticles(pet.x, pet.y - pet.displaySize * 0.78, 16, 'stars');
        }
      }
      syncPomodoroDOM();
      smartUI.posCache.pomo = '';
      layoutSmartWidgets(true);
    }

    function tickPomodoroWallClock() {
      const p = smartUI.pomo;
      if (!p.active || p.paused) {
        stopPomoWatchdog();
        return;
      }
      const nowWall = Date.now();
      if (!Number.isFinite(p.totalSec) || p.totalSec <= 0) p.totalSec = 1500;
      if (!Number.isFinite(p.remainingSec)) p.remainingSec = 0;
      if (!p.endAt || !Number.isFinite(p.endAt)) {
        p.endAt = nowWall + p.remainingSec * 1000;
      } else if (p.lastWallAt > 0 && nowWall < p.lastWallAt) {
        p.endAt -= p.lastWallAt - nowWall;
      }
      p.lastWallAt = nowWall;
      const prevSec = Math.ceil(p.remainingSec);
      const nextRem = (p.endAt - nowWall) / 1000;
      p.remainingSec = Number.isFinite(nextRem) ? clamp(nextRem, 0, p.totalSec) : 0;
      if (p.remainingSec <= 0) {
        completePomodoro();
      } else if (Math.ceil(p.remainingSec) !== prevSec) {
        syncPomodoroDOM();
      } else if (p.totalSec > 0) {
        const prog = clamp(1 - p.remainingSec / p.totalSec, 0, 1);
        const q = Math.round(prog * 1000);
        if (q !== p.lastProgressQ) {
          p.lastProgressQ = q;
          if (pomoProgressFill) pomoProgressFill.style.transform = `scaleX(${(q / 1000).toFixed(4)})`;
        }
      }
    }

    function startPomodoro(seconds, isBreak = false) {
      const p = smartUI.pomo;
      const rawSec = Number(seconds);
      const safeSec = Number.isFinite(rawSec) ? rawSec : 1500;
      const nowWall = Date.now();
      p.totalSec = Math.max(5, Math.round(safeSec));
      p.remainingSec = p.totalSec;
      p.active = true;
      p.paused = false;
      p.isBreak = Boolean(isBreak);
      p.endAt = nowWall + p.remainingSec * 1000;
      p.lastWallAt = nowWall;
      p.celebrateTimer = 0;
      p.celebrateEndAt = 0;
      p.celebrateLastWallAt = 0;
      p.lastTimeStr = '';
      p.lastProgressQ = -1;
      if (typeof callbacks.onNotifyPomodoroState === 'function') {
        callbacks.onNotifyPomodoroState({ active: true, paused: false });
      }
      syncPomodoroDOM();
      smartUI.posCache.pomo = '';
      layoutSmartWidgets(true);
      ensurePomoWatchdog();
    }

    function togglePomodoroPause() {
      const p = smartUI.pomo;
      if (!p.active) return;
      const nowWall = Date.now();
      if (!p.paused) {
        if (p.endAt > 0 && Number.isFinite(p.endAt)) {
          if (p.lastWallAt > 0 && nowWall < p.lastWallAt) {
            p.endAt -= p.lastWallAt - nowWall;
          }
          const rem = (p.endAt - nowWall) / 1000;
          p.remainingSec = Number.isFinite(rem) ? clamp(rem, 0, p.totalSec) : 0;
        }
        p.endAt = 0;
        p.lastWallAt = 0;
        if (p.remainingSec <= 0) {
          completePomodoro();
          return;
        }
        p.paused = true;
      } else {
        p.paused = false;
        p.endAt = nowWall + p.remainingSec * 1000;
        p.lastWallAt = nowWall;
      }
      if (typeof callbacks.onNotifyPomodoroState === 'function') {
        callbacks.onNotifyPomodoroState({ active: true, paused: p.paused });
      }
      syncPomodoroDOM();
      ensurePomoWatchdog();
    }

    function stopPomodoro() {
      const p = smartUI.pomo;
      p.active = false;
      p.paused = false;
      p.isBreak = false;
      p.endAt = 0;
      p.lastWallAt = 0;
      p.celebrateTimer = 0;
      p.celebrateEndAt = 0;
      p.celebrateLastWallAt = 0;
      stopPomoWatchdog();
      if (typeof callbacks.onNotifyPomodoroState === 'function') {
        callbacks.onNotifyPomodoroState({ active: false, paused: false });
      }
      syncPomodoroDOM();
    }

    // ----- Smart Sedentary Nudge & First-Run Welcome Card -----
    function showSedentaryNudge(minutes = 50) {
      const s = smartUI.sedentary;
      const rawMin = Number(minutes);
      s.minutes = Math.max(1, Math.round(Number.isFinite(rawMin) && rawMin > 0 ? rawMin : 50));
      if (sedTitleEl) sedTitleEl.textContent = t('pet.sedentary.title', { minutes: s.minutes });
      s.visible = true;
      s.timer = 6.5;
      if (wSedentary) wSedentary.classList.add('is-visible');
      smartUI.posCache.sed = '';
      layoutSmartWidgets(true);
    }

    function hideSedentaryNudge() {
      smartUI.sedentary.visible = false;
      smartUI.sedentary.timer = 0;
      smartUI.rectCache.sed = null;
      lastWidgetLayoutKey = '';
      if (wSedentary) wSedentary.classList.remove('is-visible');
    }

    function showWelcomeCard() {
      if (!wWelcome) return;
      smartUI.welcome.visible = true;
      wWelcome.classList.add('is-visible');
      smartUI.posCache.welcome = '';
      layoutSmartWidgets(true);
    }

    function dismissWelcomeCard(celebrate = true) {
      if (!wWelcome) return;
      smartUI.welcome.visible = false;
      smartUI.rectCache.welcome = null;
      lastWidgetLayoutKey = '';
      wWelcome.classList.remove('is-visible');
      if (typeof callbacks.onDismissWelcome === 'function') callbacks.onDismissWelcome();
      if (celebrate && typeof callbacks.onTriggerHappyClick === 'function') callbacks.onTriggerHappyClick();
    }

    function syncOnEcoResume() {
      const nowWall = Date.now();
      const p = smartUI.pomo;
      if (p.active && !p.paused) {
        tickPomodoroWallClock();
      } else if (p.celebrateTimer > 0 && p.celebrateEndAt > 0 && Number.isFinite(p.celebrateEndAt)) {
        if (p.celebrateLastWallAt > 0 && nowWall < p.celebrateLastWallAt) {
          p.celebrateEndAt -= p.celebrateLastWallAt - nowWall;
        }
        p.celebrateLastWallAt = nowWall;
        const remCel = (p.celebrateEndAt - nowWall) / 1000;
        p.celebrateTimer = Number.isFinite(remCel) ? clamp(remCel, 0, 6.5) : 0;
        if (p.celebrateTimer <= 0) {
          p.celebrateEndAt = 0;
          p.celebrateLastWallAt = 0;
          syncPomodoroDOM();
        }
      }
    }

    function updateSmartWidgets(dt) {
      const musicBar = typeof getMusicBar === 'function' ? getMusicBar() : null;
      if (musicBar && typeof musicBar.tickLifecycle === 'function') {
        musicBar.tickLifecycle(dt);
      }

      const p = smartUI.pomo;
      if (p.active && !p.paused) {
        tickPomodoroWallClock();
      } else if (p.celebrateTimer > 0) {
        if (p.celebrateEndAt > 0 && Number.isFinite(p.celebrateEndAt)) {
          const nowWall = Date.now();
          if (p.celebrateLastWallAt > 0 && nowWall < p.celebrateLastWallAt) {
            p.celebrateEndAt -= p.celebrateLastWallAt - nowWall;
          }
          p.celebrateLastWallAt = nowWall;
          const rem = (p.celebrateEndAt - nowWall) / 1000;
          p.celebrateTimer = Number.isFinite(rem) ? clamp(rem, 0, 6.5) : 0;
        } else {
          p.celebrateTimer = Math.max(0, p.celebrateTimer - dt);
        }
        if (!Number.isFinite(p.celebrateTimer) || p.celebrateTimer <= 0) {
          p.celebrateTimer = 0;
          p.celebrateEndAt = 0;
          p.celebrateLastWallAt = 0;
          syncPomodoroDOM();
        }
      }

      const s = smartUI.sedentary;
      if (s.visible && !s.hovered) {
        s.timer -= dt;
        if (s.timer <= 0) {
          hideSedentaryNudge();
        }
      }
    }

    function refreshLocale() {
      const p = smartUI.pomo;
      if (!p.active && p.celebrateTimer > 0 && pomoCelebrateText) {
        if (p.celebrateKind === 'custom' && p.celebrateCustomText) {
          pomoCelebrateText.textContent = p.celebrateCustomText;
        } else {
          pomoCelebrateText.textContent =
            p.celebrateKind === 'break'
              ? t('pet.pomodoro.celebrateBreak')
              : t('pet.pomodoro.celebrateFocus');
        }
      }
      if (sedTitleEl) {
        sedTitleEl.textContent = t('pet.sedentary.title', { minutes: smartUI.sedentary.minutes });
      }
    }

    function resetForQC() {
      smartUI.pomo.active = false;
      smartUI.pomo.paused = false;
      smartUI.pomo.endAt = 0;
      smartUI.pomo.celebrateTimer = 0;
      smartUI.pomo.celebrateEndAt = 0;
      smartUI.pomo.visible = false;
      stopPomoWatchdog();
      smartUI.sedentary.visible = false;
      smartUI.welcome.visible = false;
      if (wPomodoro) wPomodoro.classList.remove('is-visible', 'is-celebrate', 'is-paused', 'is-break');
      if (wSedentary) wSedentary.classList.remove('is-visible');
      if (wWelcome) wWelcome.classList.remove('is-visible');
    }

    function setPomodoroForQC(pOpts) {
      const p = smartUI.pomo;
      if (pOpts.celebrate) {
        p.active = false;
        p.celebrateTimer = 6.0;
        if (pOpts.text) {
          p.celebrateKind = 'custom';
          p.celebrateCustomText = pOpts.text;
          if (pomoCelebrateText) pomoCelebrateText.textContent = pOpts.text;
        } else {
          p.celebrateKind = 'focus';
          p.celebrateCustomText = '';
          if (pomoCelebrateText) pomoCelebrateText.textContent = t('pet.pomodoro.celebrateFocus');
        }
      } else {
        p.active = true;
        p.paused = Boolean(pOpts.paused);
        p.totalSec = pOpts.totalSec || 1500;
        p.remainingSec = pOpts.remainingSec !== undefined ? pOpts.remainingSec : 1458;
      }
      syncPomodoroDOM();
    }

    // Bind interactive DOM events
    if (wPomodoro) {
      wPomodoro.addEventListener('click', (e) => {
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('#pomo-stop')) return;
        if (smartUI.pomo.active) {
          togglePomodoroPause();
        } else if (smartUI.pomo.celebrateTimer > 0) {
          smartUI.pomo.celebrateTimer = 0;
          smartUI.pomo.celebrateEndAt = 0;
          smartUI.pomo.celebrateLastWallAt = 0;
          syncPomodoroDOM();
        }
      });
    }
    if (pomoStopBtn) {
      pomoStopBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        stopPomodoro();
      });
    }
    if (sedCloseBtn) {
      sedCloseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        hideSedentaryNudge();
      });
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

    return {
      isPetUiBusyHidden,
      setWidgetPos,
      invalidateLayout,
      resetPosCache,
      layoutSmartWidgets,
      isPointOverVisibleWidget,
      stopPomoWatchdog,
      ensurePomoWatchdog,
      syncPomodoroDOM,
      completePomodoro,
      tickPomodoroWallClock,
      startPomodoro,
      togglePomodoroPause,
      stopPomodoro,
      showSedentaryNudge,
      hideSedentaryNudge,
      showWelcomeCard,
      dismissWelcomeCard,
      syncOnEcoResume,
      updateSmartWidgets,
      refreshLocale,
      resetForQC,
      setPomodoroForQC,
    };
  }

  const api = {
    formatMMSS,
    isPointInRect,
    computeWidgetPlacements,
    collectWidgetDom,
    createWidgetLayout,
  };

  root.ChibiWidgetLayout = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
