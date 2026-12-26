// Zero-Reflow iOS Liquid-Glass Smart Music Bar, Scrub Seekbar & Floating Desktop Lyrics Controller
// Extracted from renderer.js (P-07) — zero-bundler CSP-safe IIFE mounted on window.ChibiMusicBar.
(function (root) {
  'use strict';

  const SAFE_COVER_DATA_URL_RE = /^data:image\/(?:png|jpe?g|webp|gif|bmp);base64,/i;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function formatAppleTime(sec) {
    const n = Number(sec);
    const s = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h * 360, s * 100, l * 100];
  }

  function formatLyricOffset(sec) {
    const val = Math.round((Number(sec) || 0) * 2) / 2;
    if (Math.abs(val) < 0.25) return '0s';
    const sign = val > 0 ? '+' : '−';
    const abs = Math.abs(val);
    const numStr = Number.isInteger(abs) ? String(abs) : abs.toFixed(1);
    return `${sign}${numStr}s`;
  }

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

  function isPointInRect(mx, my, rect, pad = 4) {
    if (root && root.ChibiWidgetLayout && typeof root.ChibiWidgetLayout.isPointInRect === 'function') {
      return root.ChibiWidgetLayout.isPointInRect(mx, my, rect, pad);
    }
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    return mx >= rect.left - pad && mx <= rect.right + pad && my >= rect.top - pad && my <= rect.bottom + pad;
  }

  function collectMusicDom(doc = document) {
    return {
      wMusic: doc.getElementById('w-music'),
      musicBigArt: doc.getElementById('music-big-art'),
      musicBigArtImg: doc.getElementById('music-big-art-img'),
      musicAmbient: doc.getElementById('music-ambient'),
      musicAmbientImg: doc.getElementById('music-ambient-img'),
      musicCoverMini: doc.getElementById('music-cover-mini'),
      musicCoverMiniImg: doc.getElementById('music-cover-mini-img'),
      musicMiniTitle: doc.getElementById('music-mini-title'),
      musicMiniTime: doc.getElementById('music-mini-time'),
      musicMiniProgress: doc.getElementById('music-mini-progress'),
      musicMiniProgressFill: doc.getElementById('music-mini-progress-fill'),
      musicCoverLg: doc.getElementById('music-cover-lg'),
      musicCoverLgImg: doc.getElementById('music-cover-lg-img'),
      musicTitleEl: doc.getElementById('music-title'),
      musicArtistEl: doc.getElementById('music-artist'),
      musicLyricWrap: doc.getElementById('music-lyric'),
      musicLyricText: doc.getElementById('music-lyric-text'),
      musicLyricNext: doc.getElementById('music-lyric-next'),
      musicLyricUnlockBtn: doc.getElementById('music-lyric-unlock'),
      wDesktopLyrics: doc.getElementById('w-desktop-lyrics'),
      dlStage: doc.getElementById('dl-stage'),
      dlCurEl: doc.getElementById('dl-cur'),
      dlNextEl: doc.getElementById('dl-next'),
      dlBtnPrev: doc.getElementById('dl-btn-prev'),
      dlBtnPlay: doc.getElementById('dl-btn-play'),
      dlIconPause: doc.getElementById('dl-icon-pause'),
      dlIconPlay: doc.getElementById('dl-icon-play'),
      dlBtnNext: doc.getElementById('dl-btn-next'),
      dlBtnOffMinus: doc.getElementById('dl-btn-off-minus'),
      dlBtnOffReset: doc.getElementById('dl-btn-off-reset'),
      dlBtnOffPlus: doc.getElementById('dl-btn-off-plus'),
      dlBtnReset: doc.getElementById('dl-btn-reset'),
      dlBtnSize: doc.getElementById('dl-btn-size'),
      dlSizeLabel: doc.getElementById('dl-size-label'),
      dlBtnColor: doc.getElementById('dl-btn-color'),
      dlBtnLines: doc.getElementById('dl-btn-lines'),
      dlBtnStyle: doc.getElementById('dl-btn-style'),
      dlBtnLock: doc.getElementById('dl-btn-lock'),
      dlBtnClose: doc.getElementById('dl-btn-close'),
      musicTimelineEl: doc.getElementById('music-timeline'),
      musicSeekZone: doc.getElementById('music-seek-zone'),
      musicSeekTip: doc.getElementById('music-seek-tip'),
      musicBarFill: doc.getElementById('music-bar-fill'),
      musicTimeCur: doc.getElementById('music-time-cur'),
      musicTimeDur: doc.getElementById('music-time-dur'),
      musicBtnRepeat: doc.getElementById('music-btn-repeat'),
      musicBtnPrev: doc.getElementById('music-btn-prev'),
      musicBtnPlay: doc.getElementById('music-btn-play'),
      musicBtnNext: doc.getElementById('music-btn-next'),
      musicBtnBeat: doc.getElementById('music-btn-beat'),
      musicBtnCollapse: doc.getElementById('music-btn-collapse'),
      musicIconPause: doc.getElementById('music-icon-pause'),
      musicIconPlay: doc.getElementById('music-icon-play'),
    };
  }

  function createMusicBar(opts) {
    const {
      uiLayer,
      pet,
      smartUI,
      widgetLayout,
      getViewport,
      getIsDarkUi,
      t,
      callbacks = {},
    } = opts || {};

    const dom = (opts && opts.dom) || collectMusicDom(document);
    const {
      wMusic,
      musicBigArt,
      musicBigArtImg,
      musicAmbient,
      musicAmbientImg,
      musicCoverMini,
      musicCoverMiniImg,
      musicMiniTitle,
      musicMiniTime,
      musicMiniProgress,
      musicMiniProgressFill,
      musicCoverLg,
      musicCoverLgImg,
      musicTitleEl,
      musicArtistEl,
      musicLyricWrap,
      musicLyricText,
      musicLyricNext,
      musicLyricUnlockBtn,
      wDesktopLyrics,
      dlStage,
      dlCurEl,
      dlNextEl,
      dlBtnPrev,
      dlBtnPlay,
      dlIconPause,
      dlIconPlay,
      dlBtnNext,
      dlBtnOffMinus,
      dlBtnOffReset,
      dlBtnOffPlus,
      dlBtnReset,
      dlBtnSize,
      dlSizeLabel,
      dlBtnColor,
      dlBtnLines,
      dlBtnStyle,
      dlBtnLock,
      dlBtnClose,
      musicTimelineEl,
      musicSeekZone,
      musicSeekTip,
      musicBarFill,
      musicTimeCur,
      musicTimeDur,
      musicBtnRepeat,
      musicBtnPrev,
      musicBtnPlay,
      musicBtnNext,
      musicBtnBeat,
      musicBtnCollapse,
      musicIconPause,
      musicIconPlay,
    } = dom;

    let musicScrubActive = false;
    let musicScrubPointerId = null;
    let musicScrubOrigPos = 0;
    let musicScrubOrigTime = 0;

    let desktopLyricsDragActive = false;
    let desktopLyricsDragPointerId = null;
    let desktopLyricsDragStartX = 0;
    let desktopLyricsDragStartY = 0;
    let desktopLyricsDragOrigLeft = 0;
    let desktopLyricsDragOrigTop = 0;
    let desktopLyricsDragMoved = false;

    let coverSamplerCanvas = null;
    let coverSamplerCtx = null;
    let lastSampledCover = '';
    let coverAccentPlain = '';
    let coverAccentGlassLight = '';
    let coverAccentGlassDark = '';

    let lyricOffsetsMap = {};
    let lastDesktopLyricsLayoutKey = '';

    function applyCoverAccentVars() {
      if (!wDesktopLyrics) return;
      const isDark = typeof getIsDarkUi === 'function' ? getIsDarkUi() : false;
      if (coverAccentPlain) {
        wDesktopLyrics.style.setProperty('--dl-cover-plain', coverAccentPlain);
        wDesktopLyrics.style.setProperty('--dl-cover-glass', isDark ? coverAccentGlassDark : coverAccentGlassLight);
      } else {
        wDesktopLyrics.style.removeProperty('--dl-cover-plain');
        wDesktopLyrics.style.removeProperty('--dl-cover-glass');
      }
    }

    function sampleCoverAccentColor(coverDataUrl) {
      if (!coverDataUrl || !SAFE_COVER_DATA_URL_RE.test(coverDataUrl)) {
        if (lastSampledCover !== '') {
          lastSampledCover = '';
          coverAccentPlain = '';
          coverAccentGlassLight = '';
          coverAccentGlassDark = '';
          applyCoverAccentVars();
        }
        return;
      }
      if (coverDataUrl === lastSampledCover) return;
      lastSampledCover = coverDataUrl;
      const img = new Image();
      img.onload = () => {
        if (coverDataUrl !== lastSampledCover) return;
        try {
          if (!coverSamplerCanvas) {
            coverSamplerCanvas = document.createElement('canvas');
            coverSamplerCanvas.width = 16;
            coverSamplerCanvas.height = 16;
            coverSamplerCtx = coverSamplerCanvas.getContext('2d', { willReadFrequently: true });
          }
          if (!coverSamplerCtx) return;
          coverSamplerCtx.clearRect(0, 0, 16, 16);
          coverSamplerCtx.drawImage(img, 0, 0, 16, 16);
          const data = coverSamplerCtx.getImageData(0, 0, 16, 16).data;
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let sumW = 0;
          let fallbackR = 0;
          let fallbackG = 0;
          let fallbackB = 0;
          let fallbackN = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 140) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            fallbackR += r;
            fallbackG += g;
            fallbackB += b;
            fallbackN++;
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            if (lum < 0.08 || lum > 0.94) continue;
            const w = 0.15 + sat * sat * 3.5;
            sumR += r * w;
            sumG += g * w;
            sumB += b * w;
            sumW += w;
          }
          let r = 255;
          let g = 255;
          let b = 255;
          if (sumW > 0.01) {
            r = sumR / sumW;
            g = sumG / sumW;
            b = sumB / sumW;
          } else if (fallbackN > 0) {
            r = fallbackR / fallbackN;
            g = fallbackG / fallbackN;
            b = fallbackB / fallbackN;
          }
          const [h, s] = rgbToHsl(r, g, b);
          const hR = Math.round(h);
          const satPlain = Math.round(clamp(Math.max(s, 48), 48, 92));
          const satGlass = Math.round(clamp(Math.max(s, 54), 54, 86));
          coverAccentPlain = `hsl(${hR}, ${satPlain}%, 82%)`;
          coverAccentGlassLight = `hsl(${hR}, ${satGlass}%, 36%)`;
          coverAccentGlassDark = `hsl(${hR}, ${satPlain}%, 78%)`;
          applyCoverAccentVars();
        } catch (_) {}
      };
      img.src = coverDataUrl;
    }

    function getTrackLyricOffset(trackKey) {
      if (!trackKey || !lyricOffsetsMap || typeof lyricOffsetsMap !== 'object') return 0;
      const raw = lyricOffsetsMap[trackKey];
      return typeof raw === 'number' && Number.isFinite(raw) ? clamp(Math.round(raw * 2) / 2, -15, 15) : 0;
    }

    function setLyricOffsetsMap(nextMap, syncActive = false) {
      lyricOffsetsMap = nextMap && typeof nextMap === 'object' ? { ...nextMap } : {};
      if (syncActive && smartUI.music.trackKey && smartUI.music.trackKey !== '__preview__') {
        const syncedOff = getTrackLyricOffset(smartUI.music.trackKey);
        if (syncedOff !== smartUI.music.lyricOffset) {
          smartUI.music.lyricOffset = syncedOff;
          syncMusicTimelineAndLyrics();
        }
      }
    }

    function setCurrentTrackLyricOffset(nextVal) {
      const m = smartUI.music;
      const clamped = clamp(Math.round((Number(nextVal) || 0) * 2) / 2, -15, 15);
      m.lyricOffset = clamped;
      if (m.trackKey && m.trackKey !== '__preview__') {
        if (Math.abs(clamped) < 0.25) {
          delete lyricOffsetsMap[m.trackKey];
        } else {
          lyricOffsetsMap[m.trackKey] = clamped;
        }
        if (typeof callbacks.onUpdateDesktopLyrics === 'function') {
          callbacks.onUpdateDesktopLyrics({
            lyricOffsetEntry: { trackKey: m.trackKey, offset: clamped },
          });
        }
      }
      syncMusicTimelineAndLyrics();
      syncDesktopLyricsDOM(false);
    }

    function isHiddenLyricsOnlyMode() {
      const dl = smartUI && smartUI.desktopLyrics;
      const m = smartUI && smartUI.music;
      return Boolean(pet.isHidden && dl && m && dl.enabled && dl.keepOnPetHide && m.enabled && m.lyricsEnabled);
    }

    function clearDesktopLyricsHover() {
      if (smartUI.desktopLyrics.hovered) {
        smartUI.desktopLyrics.hovered = false;
        if (wDesktopLyrics) wDesktopLyrics.classList.remove('is-hovered');
      }
    }

    function hitTestDesktopLyrics(mx, my) {
      const dl = smartUI && smartUI.desktopLyrics;
      if (!dl || !dl.visible || dl.locked) {
        clearDesktopLyricsHover();
        return false;
      }
      if (!smartUI.rectCache.desktopLyricsStage) {
        layoutDesktopLyrics(true);
      }
      const hitRect = dl.hovered ? smartUI.rectCache.desktopLyrics : smartUI.rectCache.desktopLyricsStage;
      const overDL = isPointInRect(mx, my, hitRect, 8);
      if (overDL !== dl.hovered) {
        dl.hovered = overDL;
        if (wDesktopLyrics) wDesktopLyrics.classList.toggle('is-hovered', overDL);
      }
      if (overDL && smartUI.music.previewActive) {
        smartUI.music.previewTimer = Math.max(smartUI.music.previewTimer, 6.0);
      }
      return overDL;
    }

    function syncMusicDOM() {
      const m = smartUI.music;
      if (!m.expanded) m.artworkExpanded = false;
      if (wMusic) {
        wMusic.classList.toggle('is-visible', m.visible);
        wMusic.classList.toggle('is-expanded', m.expanded);
        wMusic.classList.toggle('is-compact', !m.expanded);
        wMusic.classList.toggle('is-artwork-expanded', m.expanded && m.artworkExpanded);
        wMusic.classList.toggle('is-paused', m.status !== 'Playing');
      }

      const title = m.title || t('pet.music.notPlaying');
      const displaySource = m.source || (m.active ? t('pet.music.defaultSource') : '');
      const subParts = [];
      if (m.artist) subParts.push(m.artist);
      if (m.album && m.album !== m.title) subParts.push(m.album);
      const subText = subParts.join(' · ') || displaySource || '';

      if (musicTitleEl) musicTitleEl.textContent = title;
      if (musicArtistEl) musicArtistEl.textContent = subText;
      if (musicMiniTitle) musicMiniTitle.textContent = m.artist ? `${title} · ${m.artist}` : title;
      if (musicCoverLg) {
        musicCoverLg.title = displaySource
          ? t('pet.music.coverExpandWithSource', { source: displaySource })
          : t('pet.music.coverExpandTitle');
      }

      const hasCover = Boolean(typeof m.cover === 'string' && SAFE_COVER_DATA_URL_RE.test(m.cover));
      if (hasCover) {
        if (musicCoverLgImg && musicCoverLgImg.getAttribute('src') !== m.cover) {
          musicCoverLgImg.src = m.cover;
          if (musicCoverMiniImg) musicCoverMiniImg.src = m.cover;
          if (musicBigArtImg) musicBigArtImg.src = m.cover;
          if (musicAmbientImg) musicAmbientImg.src = m.cover;
        }
      } else if (musicCoverLgImg && musicCoverLgImg.hasAttribute('src')) {
        musicCoverLgImg.removeAttribute('src');
        if (musicCoverMiniImg) musicCoverMiniImg.removeAttribute('src');
        if (musicBigArtImg) musicBigArtImg.removeAttribute('src');
        if (musicAmbientImg) musicAmbientImg.removeAttribute('src');
      }
      if (musicCoverLg) musicCoverLg.classList.toggle('has-img', hasCover);
      if (musicCoverMini) musicCoverMini.classList.toggle('has-img', hasCover);
      if (musicBigArt) musicBigArt.classList.toggle('has-img', hasCover);
      if (musicAmbient) musicAmbient.classList.toggle('has-img', hasCover);
      sampleCoverAccentColor(hasCover ? m.cover : '');

      if (!m.visible) {
        smartUI.rectCache.music = null;
        if (widgetLayout) widgetLayout.invalidateLayout();
      }

      const isPlaying = m.status === 'Playing';
      if (musicIconPause) musicIconPause.style.display = isPlaying ? 'block' : 'none';
      if (musicIconPlay) musicIconPlay.style.display = isPlaying ? 'none' : 'block';

      if (musicBtnPrev) musicBtnPrev.classList.toggle('is-disabled', !m.canPrev);
      if (musicBtnNext) musicBtnNext.classList.toggle('is-disabled', !m.canNext);
      // Keep Play/Pause clickable whenever a track is loaded: sleeping browser tabs may
      // transiently report canToggle=false even though SMTC / media-key fallback can resume them.
      if (musicBtnPlay) musicBtnPlay.classList.toggle('is-disabled', !m.active && !m.previewActive);
      if (musicBtnRepeat) {
        musicBtnRepeat.classList.toggle('is-unsupported', !m.canRepeat);
        musicBtnRepeat.classList.toggle('is-disabled', false);
        musicBtnRepeat.classList.toggle('is-active', m.repeatMode === 'Track' || m.repeatMode === 'List');
        musicBtnRepeat.classList.toggle('is-repeat-track', m.repeatMode === 'Track');
        musicBtnRepeat.title =
          m.repeatMode === 'Track'
            ? t('pet.music.repeatTrack')
            : m.repeatMode === 'List'
              ? t('pet.music.repeatList')
              : t('pet.music.repeatOff');
      }
      if (musicBtnBeat) musicBtnBeat.classList.toggle('is-beat-on', Boolean(m.beatEnabled));
      if (musicSeekZone) musicSeekZone.classList.toggle('no-seek', !(m.hasTimeline && m.canSeek));

      syncMusicTimelineAndLyrics();
    }

    function syncMusicTimelineAndLyrics() {
      const m = smartUI.music;
      const showTimeline = Boolean(m.hasTimeline && m.duration > 1);
      let musicCardHeightDirty = false;
      if (showTimeline) {
        if (m.lastTimelineVisible !== true) {
          m.lastTimelineVisible = true;
          if (musicTimelineEl) musicTimelineEl.classList.remove('is-hidden');
          if (musicMiniProgress) musicMiniProgress.classList.remove('is-hidden');
          musicCardHeightDirty = true;
        }
        const ratio = clamp(m.position / m.duration, 0, 1);
        // Pure compositor-layer transform: scaleX() with quantized diff -> zero layout reflow at 60fps
        const q = Math.round(ratio * 2000);
        if (m.expanded) {
          if (q !== m.lastBarProgressQ) {
            m.lastBarProgressQ = q;
            if (musicBarFill) musicBarFill.style.transform = `scaleX(${(q / 2000).toFixed(4)})`;
          }
        } else if (q !== m.lastMiniProgressQ) {
          m.lastMiniProgressQ = q;
          if (musicMiniProgressFill) musicMiniProgressFill.style.transform = `scaleX(${(q / 2000).toFixed(4)})`;
        }
        const curStr = formatAppleTime(m.position);
        if (curStr !== m.lastCurTimeStr) {
          m.lastCurTimeStr = curStr;
          if (musicTimeCur) musicTimeCur.textContent = curStr;
          if (musicMiniTime) musicMiniTime.textContent = curStr;
        }
        if (m.expanded) {
          const remSec = Math.max(0, m.duration - m.position);
          const remStr = `-${formatAppleTime(remSec)}`;
          if (remStr !== m.lastRemTimeStr) {
            m.lastRemTimeStr = remStr;
            if (musicTimeDur) musicTimeDur.textContent = remStr;
          }
        }
        if (m.lastMiniTimeVisible !== true) {
          m.lastMiniTimeVisible = true;
          if (musicMiniTime) musicMiniTime.style.display = 'inline';
        }
      } else {
        if (m.lastTimelineVisible !== false) {
          m.lastTimelineVisible = false;
          if (musicTimelineEl) musicTimelineEl.classList.add('is-hidden');
          if (musicMiniProgress) musicMiniProgress.classList.add('is-hidden');
          musicCardHeightDirty = true;
        }
        if (m.lastBarProgressQ !== 0) {
          m.lastBarProgressQ = 0;
          if (musicBarFill) musicBarFill.style.transform = 'scaleX(0)';
        }
        if (m.lastMiniProgressQ !== 0) {
          m.lastMiniProgressQ = 0;
          if (musicMiniProgressFill) musicMiniProgressFill.style.transform = 'scaleX(0)';
        }
        if (m.lastMiniTimeVisible !== false) {
          m.lastMiniTimeVisible = false;
          if (musicMiniTime) musicMiniTime.style.display = 'none';
        }
      }

      const dl = smartUI.desktopLyrics;
      const shouldScanLyrics = Boolean(
        (m.expanded || dl.enabled) &&
        m.enabled &&
        m.lyricsEnabled &&
        m.visible &&
        m.lyrics.length > 0
      );
      const effectivePos = Math.max(0, m.position + (m.lyricOffset || 0));
      const pair = shouldScanLyrics ? findActiveAndNextLyric(m.lyrics, effectivePos) : { current: '', next: '' };
      const showInCard = Boolean(m.expanded && pair.current);
      if (showInCard) {
        if (pair.current !== m.lastLyricShown) {
          m.lastLyricShown = pair.current;
          if (musicLyricText) musicLyricText.textContent = pair.current;
        }
        if (pair.next !== m.lastNextLyricShown) {
          if (Boolean(pair.next) !== Boolean(m.lastNextLyricShown)) {
            musicCardHeightDirty = true;
          }
          m.lastNextLyricShown = pair.next;
          if (musicLyricNext) musicLyricNext.textContent = pair.next;
        }
        if (!m.lastHasLyricClass) {
          m.lastHasLyricClass = true;
          if (musicLyricWrap) musicLyricWrap.classList.add('has-lyric');
          musicCardHeightDirty = true;
        }
      } else {
        if (m.lastLyricShown !== '') {
          m.lastLyricShown = '';
          if (musicLyricText) musicLyricText.textContent = '';
        }
        if (m.lastNextLyricShown !== '') {
          m.lastNextLyricShown = '';
          if (musicLyricNext) musicLyricNext.textContent = '';
          musicCardHeightDirty = true;
        }
        if (m.lastHasLyricClass) {
          m.lastHasLyricClass = false;
          if (musicLyricWrap) musicLyricWrap.classList.remove('has-lyric');
          musicCardHeightDirty = true;
        }
      }
      if (musicCardHeightDirty && widgetLayout) {
        widgetLayout.invalidateLayout();
        widgetLayout.layoutSmartWidgets(true);
      }

      const dlCurText = dl.enabled ? pair.current : '';
      const dlNextText = dl.enabled ? pair.next : '';
      let dlTextChanged = false;
      if (dlCurText !== dl.lastCurText) {
        dl.lastCurText = dlCurText;
        if (dlCurEl) {
          dlCurEl.textContent = dlCurText;
          if (dlCurText) {
            dlCurEl.classList.remove('is-pop');
            void dlCurEl.offsetWidth;
            dlCurEl.classList.add('is-pop');
          }
        }
        dlTextChanged = true;
      }
      if (dlNextText !== dl.lastNextText) {
        dl.lastNextText = dlNextText;
        if (dlNextEl) {
          dlNextEl.textContent = dlNextText;
          if (dlNextText) {
            dlNextEl.classList.remove('is-pop');
            void dlNextEl.offsetWidth;
            dlNextEl.classList.add('is-pop');
          }
        }
        dlTextChanged = true;
      }
      syncDesktopLyricsDOM(dlTextChanged);
    }

    function applyDesktopLyricsConfig(cfg) {
      if (!cfg || typeof cfg !== 'object') return;
      const dl = smartUI.desktopLyrics;
      if (typeof cfg.enabled === 'boolean') dl.enabled = cfg.enabled;
      if (typeof cfg.locked === 'boolean') dl.locked = cfg.locked;
      if (cfg.size === 'medium' || cfg.size === 'large' || cfg.size === 'xlarge') dl.size = cfg.size;
      if (cfg.style === 'plain' || cfg.style === 'glass') dl.style = cfg.style;
      if (typeof cfg.twoLine === 'boolean') dl.twoLine = cfg.twoLine;
      if (typeof cfg.opacity === 'number' && Number.isFinite(cfg.opacity)) {
        dl.opacity = clamp(Number(cfg.opacity.toFixed(2)), 0.35, 1.0);
      }
      if (cfg.colorMode === 'white' || cfg.colorMode === 'gold' || cfg.colorMode === 'theme' || cfg.colorMode === 'cover') {
        dl.colorMode = cfg.colorMode;
      }
      if (typeof cfg.keepOnPetHide === 'boolean') dl.keepOnPetHide = cfg.keepOnPetHide;
      if (typeof cfg.xRatio === 'number' && Number.isFinite(cfg.xRatio)) {
        dl.xRatio = clamp(cfg.xRatio, 0.05, 0.95);
      }
      if (typeof cfg.yRatio === 'number' && Number.isFinite(cfg.yRatio)) {
        dl.yRatio = clamp(cfg.yRatio, 0.01, 0.92);
      }
      if (dl.locked && dl.hovered) {
        clearDesktopLyricsHover();
      }
      syncMusicTimelineAndLyrics();
      layoutDesktopLyrics(true);
      if (isHiddenLyricsOnlyMode()) {
        if (typeof callbacks.onClearCanvasesForHidden === 'function') callbacks.onClearCanvasesForHidden();
        if (typeof callbacks.onEnsureLoopRunning === 'function') callbacks.onEnsureLoopRunning();
      }
    }

    function persistDesktopLyrics(patch) {
      applyDesktopLyricsConfig(patch);
      if (typeof callbacks.onUpdateDesktopLyrics === 'function') {
        callbacks.onUpdateDesktopLyrics(patch);
      }
    }

    function syncDesktopLyricsDOM(forceRelayout = false) {
      const m = smartUI.music;
      const dl = smartUI.desktopLyrics;
      const hiddenOnly = isHiddenLyricsOnlyMode();
      const isDark = typeof getIsDarkUi === 'function' ? getIsDarkUi() : false;
      if (document.body) document.body.classList.toggle('pet-hidden-lyrics-only', hiddenOnly);
      if (uiLayer) uiLayer.classList.toggle('pet-hidden-lyrics-only', hiddenOnly);

      const shouldShow = Boolean(
        wDesktopLyrics &&
        dl.enabled &&
        m.enabled &&
        m.lyricsEnabled &&
        m.visible &&
        (!pet.isHidden || dl.keepOnPetHide) &&
        dl.lastCurText
      );
      const visChanged = shouldShow !== dl.visible;
      dl.visible = shouldShow;

      if (musicLyricWrap) {
        musicLyricWrap.classList.toggle('is-desktop-on', dl.enabled);
        musicLyricWrap.classList.toggle('is-desktop-locked', dl.enabled && dl.locked);
        musicLyricWrap.title = dl.enabled
          ? t('pet.music.lyricToggleOffTitle')
          : t('pet.music.lyricToggleTitle');
      }

      if (!wDesktopLyrics) return;
      wDesktopLyrics.classList.toggle('is-visible', dl.visible);
      wDesktopLyrics.classList.toggle('is-locked', dl.locked);
      wDesktopLyrics.classList.toggle('is-hovered', dl.hovered && !dl.locked);
      wDesktopLyrics.classList.toggle('is-dragging', desktopLyricsDragActive);
      wDesktopLyrics.classList.toggle('is-dark-ui', isDark);
      wDesktopLyrics.classList.toggle('dl-size-medium', dl.size === 'medium');
      wDesktopLyrics.classList.toggle('dl-size-large', dl.size === 'large');
      wDesktopLyrics.classList.toggle('dl-size-xlarge', dl.size === 'xlarge');
      wDesktopLyrics.classList.toggle('dl-style-plain', dl.style === 'plain');
      wDesktopLyrics.classList.toggle('dl-style-glass', dl.style === 'glass');
      wDesktopLyrics.classList.toggle('dl-color-white', dl.colorMode === 'white');
      wDesktopLyrics.classList.toggle('dl-color-gold', dl.colorMode === 'gold');
      wDesktopLyrics.classList.toggle('dl-color-theme', dl.colorMode === 'theme');
      wDesktopLyrics.classList.toggle('dl-color-cover', dl.colorMode === 'cover');
      wDesktopLyrics.classList.toggle('is-single-line', !dl.twoLine);
      wDesktopLyrics.classList.toggle('is-toolbar-top', dl.yRatio > 0.78);
      wDesktopLyrics.style.setProperty('--dl-opacity', String(clamp(dl.opacity || 1, 0.35, 1)));

      const isPlaying = m.status === 'Playing';
      if (dlIconPause) dlIconPause.style.display = isPlaying ? 'block' : 'none';
      if (dlIconPlay) dlIconPlay.style.display = isPlaying ? 'none' : 'block';
      if (dlBtnPrev) dlBtnPrev.classList.toggle('is-disabled', !m.canPrev);
      if (dlBtnPlay) dlBtnPlay.classList.toggle('is-disabled', !m.active && !m.previewActive);
      if (dlBtnNext) dlBtnNext.classList.toggle('is-disabled', !m.canNext);
      if (dlBtnOffReset) {
        const off = m.lyricOffset || 0;
        dlBtnOffReset.textContent = formatLyricOffset(off);
        dlBtnOffReset.classList.toggle('is-nonzero', Math.abs(off) >= 0.25);
      }

      if (dlSizeLabel) {
        dlSizeLabel.textContent = dl.size === 'xlarge' ? 'A++' : dl.size === 'large' ? 'A+' : 'A';
      }
      if (dlBtnLines) dlBtnLines.classList.toggle('is-active', dl.twoLine);
      if (dlBtnStyle) dlBtnStyle.classList.toggle('is-active', dl.style === 'glass');

      if (!dl.visible) {
        dl.hovered = false;
        wDesktopLyrics.classList.remove('is-hovered');
        smartUI.rectCache.desktopLyrics = null;
        smartUI.rectCache.desktopLyricsStage = null;
        lastDesktopLyricsLayoutKey = '';
        return;
      }

      if (visChanged || forceRelayout) {
        layoutDesktopLyrics(true);
      }
    }

    function layoutDesktopLyrics(force = false) {
      const dl = smartUI.desktopLyrics;
      if (!wDesktopLyrics || !dl.visible) return;
      const vp = getViewport();
      const key = `${vp.viewW}|${vp.viewH}|${dl.xRatio.toFixed(4)}|${dl.yRatio.toFixed(4)}|${dl.size}|${dl.style}|${dl.twoLine ? 1 : 0}|${dl.lastCurText.length}|${dl.lastNextText.length}`;
      if (!force && key === lastDesktopLyricsLayoutKey && smartUI.rectCache.desktopLyricsStage) return;
      lastDesktopLyricsLayoutKey = key;

      const w = wDesktopLyrics.offsetWidth || 320;
      const h = wDesktopLyrics.offsetHeight || 72;
      const padX = 16;
      const padY = 10;
      const x = clamp(dl.xRatio * vp.viewW - w * 0.5, padX, Math.max(padX, vp.viewW - w - padX));
      const y = clamp(dl.yRatio * vp.viewH, padY, Math.max(padY, vp.viewH - h - padY));
      if (widgetLayout) {
        widgetLayout.setWidgetPos(wDesktopLyrics, 'desktopLyrics', x, y);
      }

      const rx = Math.round(x);
      const ry = Math.round(y);
      smartUI.rectCache.desktopLyrics = {
        left: rx,
        top: ry,
        right: rx + w,
        bottom: ry + h,
        width: w,
        height: h,
      };
      if (dlStage) {
        const sw = dlStage.offsetWidth || w;
        const sh = dlStage.offsetHeight || h;
        const sx = rx + (dlStage.offsetLeft || 0);
        const sy = ry + (dlStage.offsetTop || 0);
        smartUI.rectCache.desktopLyricsStage = {
          left: sx,
          top: sy,
          right: sx + sw,
          bottom: sy + sh,
          width: sw,
          height: sh,
        };
      } else {
        smartUI.rectCache.desktopLyricsStage = smartUI.rectCache.desktopLyrics;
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

      if (data.active && m.previewActive) {
        m.previewActive = false;
        m.previewTimer = 0;
      } else if (!data.active && m.previewActive) {
        return;
      }

      const prevKey = m.trackKey;
      const prevActive = m.active;
      const prevStatus = m.status;
      const nextTrackKey = data.trackKey || `${data.source || 'music'}|${data.title || ''}|${data.artist || ''}`;
      const isSameTrack = prevActive && nextTrackKey === prevKey;

      m.active = Boolean(data.active);
      m.status = data.status || 'Stopped';
      m.source = data.source || '';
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
          m.lyricOffset = getTrackLyricOffset(m.trackKey);
          m.lastLyricShown = '';
          m.lastNextLyricShown = '';
          m.visible = true;
          const busyHidden = widgetLayout ? widgetLayout.isPetUiBusyHidden() : false;
          if (!busyHidden && m.collapseLockTimer <= 0) {
            m.expanded = true;
            m.autoExpandTimer = 3.2;
          } else {
            m.expanded = false;
            m.autoExpandTimer = 0;
          }
        }
      }
      syncMusicDOM();
      if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
    }

    function applyLyricsUpdate(payload) {
      if (!payload || !payload.trackKey) return;
      if (payload.trackKey === smartUI.music.trackKey) {
        smartUI.music.lyrics = Array.isArray(payload.lines) ? payload.lines : [];
        syncMusicTimelineAndLyrics();
      }
    }

    function triggerMusicPreview() {
      const m = smartUI.music;
      m.previewActive = true;
      m.previewTimer = 14.0;
      m.active = true;
      m.status = 'Playing';
      m.source = t('pet.music.previewSource');
      m.title = '夜に駆ける';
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
      m.lyricOffset = 0;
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
      if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
    }

    function calcSeekFromClientX(clientX) {
      const m = smartUI.music;
      const rect = musicSeekZone.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      return { ratio, sec: ratio * m.duration };
    }

    function updateSeekTip(ratio, sec) {
      if (musicSeekTip) {
        musicSeekTip.textContent = formatAppleTime(sec);
        musicSeekTip.style.left = `${(ratio * 100).toFixed(1)}%`;
      }
      if (musicSeekZone) musicSeekZone.classList.add('is-seeking');
    }

    function commitMusicScrub(e) {
      if (!musicScrubActive) return;
      if (musicScrubPointerId !== null && e && e.pointerId !== undefined && e.pointerId !== musicScrubPointerId) return;
      musicScrubActive = false;
      try {
        if (musicScrubPointerId !== null && musicSeekZone) musicSeekZone.releasePointerCapture(musicScrubPointerId);
      } catch (_) {}
      musicScrubPointerId = null;
      if (musicSeekZone) musicSeekZone.classList.remove('is-seeking');
      if (!pet.isDragging && !pet.pointerDown && typeof callbacks.onSetDragging === 'function') {
        callbacks.onSetDragging(false);
      }
      const m = smartUI.music;
      if (m.hasTimeline && m.canSeek && m.duration > 1 && e && typeof e.clientX === 'number') {
        const { sec } = calcSeekFromClientX(e.clientX);
        m.position = sec;
        m.seekGraceTimer = 1.8;
        syncMusicTimelineAndLyrics();
        if (!m.previewActive && typeof callbacks.onSendMediaCmd === 'function') {
          callbacks.onSendMediaCmd(`seek:${sec.toFixed(2)}`);
        }
      }
      if (typeof callbacks.onUpdateHover === 'function') {
        callbacks.onUpdateHover(
          e && typeof e.clientX === 'number' ? e.clientX : pet.globalCursorX,
          e && typeof e.clientY === 'number' ? e.clientY : pet.globalCursorY
        );
      }
    }

    function cancelMusicScrub(e) {
      if (!musicScrubActive) return;
      if (musicScrubPointerId !== null && e && e.pointerId !== undefined && e.pointerId !== musicScrubPointerId) return;
      musicScrubActive = false;
      try {
        if (musicScrubPointerId !== null && musicSeekZone) musicSeekZone.releasePointerCapture(musicScrubPointerId);
      } catch (_) {}
      musicScrubPointerId = null;
      if (musicSeekZone) musicSeekZone.classList.remove('is-seeking');
      if (!pet.isDragging && !pet.pointerDown && typeof callbacks.onSetDragging === 'function') {
        callbacks.onSetDragging(false);
      }
      // Cancelled scrub (Alt+Tab / notification / lost capture): restore position and NEVER send seek:0.00!
      const m = smartUI.music;
      if (m.hasTimeline && m.duration > 1 && Number.isFinite(musicScrubOrigPos)) {
        const dtSec =
          m.status === 'Playing' && musicScrubOrigTime > 0
            ? Math.max(0, (performance.now() - musicScrubOrigTime) / 1000)
            : 0;
        m.position = clamp(musicScrubOrigPos + dtSec, 0, m.duration);
      }
      m.seekGraceTimer = 0;
      syncMusicTimelineAndLyrics();
      if (typeof callbacks.onUpdateHover === 'function') {
        callbacks.onUpdateHover(pet.globalCursorX, pet.globalCursorY);
      }
    }

    function endDesktopLyricsDrag(e, cancelled = false) {
      if (!desktopLyricsDragActive) return;
      if (
        desktopLyricsDragPointerId !== null &&
        e &&
        e.pointerId !== undefined &&
        e.pointerId !== desktopLyricsDragPointerId
      ) {
        return;
      }
      desktopLyricsDragActive = false;
      if (desktopLyricsDragPointerId !== null && dlStage) {
        try {
          dlStage.releasePointerCapture(desktopLyricsDragPointerId);
        } catch (_) {}
      }
      desktopLyricsDragPointerId = null;
      if (wDesktopLyrics) wDesktopLyrics.classList.remove('is-dragging');
      if (!pet.isDragging && !pet.pointerDown && typeof callbacks.onSetDragging === 'function') {
        callbacks.onSetDragging(false);
      }
      if (!cancelled && desktopLyricsDragMoved) {
        const dl = smartUI.desktopLyrics;
        persistDesktopLyrics({ xRatio: dl.xRatio, yRatio: dl.yRatio });
      }
      desktopLyricsDragMoved = false;
      layoutDesktopLyrics(true);
      if (typeof callbacks.onUpdateHover === 'function') {
        callbacks.onUpdateHover(
          e && typeof e.clientX === 'number' ? e.clientX : pet.globalCursorX,
          e && typeof e.clientY === 'number' ? e.clientY : pet.globalCursorY
        );
      }
    }

    function abortPointerInteractions(restoreScrubPosition = true) {
      if (musicScrubActive) {
        musicScrubActive = false;
        if (musicScrubPointerId !== null && musicSeekZone) {
          try {
            musicSeekZone.releasePointerCapture(musicScrubPointerId);
          } catch (_) {}
        }
        musicScrubPointerId = null;
        if (musicSeekZone) musicSeekZone.classList.remove('is-seeking');
        if (restoreScrubPosition && smartUI && smartUI.music) {
          const m = smartUI.music;
          if (m.hasTimeline && m.duration > 1 && Number.isFinite(musicScrubOrigPos)) {
            const dtSec =
              m.status === 'Playing' && musicScrubOrigTime > 0
                ? Math.max(0, (performance.now() - musicScrubOrigTime) / 1000)
                : 0;
            m.position = clamp(musicScrubOrigPos + dtSec, 0, m.duration);
          }
          m.seekGraceTimer = 0;
          syncMusicTimelineAndLyrics();
        }
      }
      if (desktopLyricsDragActive) {
        desktopLyricsDragActive = false;
        if (desktopLyricsDragPointerId !== null && dlStage) {
          try {
            dlStage.releasePointerCapture(desktopLyricsDragPointerId);
          } catch (_) {}
        }
        desktopLyricsDragPointerId = null;
        if (wDesktopLyrics) wDesktopLyrics.classList.remove('is-dragging');
      }
    }

    function tickLifecycle(dt) {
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

        const busyHidden = widgetLayout ? widgetLayout.isPetUiBusyHidden() : false;
        if (!m.expanded && m.hovered && m.collapseLockTimer <= 0 && !busyHidden) {
          m.hoverExpandTimer += dt;
          if (m.hoverExpandTimer >= 0.32) {
            m.hoverExpandTimer = 0;
            m.expanded = true;
            m.collapseGraceTimer = 1.6;
            syncMusicDOM();
            smartUI.posCache.music = '';
            if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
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
              if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
            }
          } else if (!m.hovered && !musicScrubActive) {
            m.collapseGraceTimer -= dt;
            if (m.collapseGraceTimer <= 0) {
              m.expanded = false;
              syncMusicDOM();
              smartUI.posCache.music = '';
              if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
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
    }

    function tickHiddenLyricsOnly(dt) {
      const m = smartUI.music;
      if (!m.visible) return;
      if (m.status === 'Playing' && m.hasTimeline && !musicScrubActive) {
        m.position = Math.min(m.duration, m.position + dt);
        syncMusicTimelineAndLyrics();
      } else if (!m.active || m.status === 'Stopped' || m.status === 'Closed') {
        m.stoppedFadeTimer += dt;
        if (m.stoppedFadeTimer >= 1.1 && !smartUI.desktopLyrics.hovered) {
          m.visible = false;
          m.expanded = false;
          syncMusicDOM();
        }
      } else if (m.status === 'Paused') {
        if (!smartUI.desktopLyrics.hovered) {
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

    function collapseForPetDrag() {
      smartUI.music.expanded = false;
      smartUI.music.hoverExpandTimer = 0;
      smartUI.music.hovered = false;
      syncMusicDOM();
    }

    function refreshLocale() {
      if (smartUI.music.previewActive) {
        smartUI.music.source = t('pet.music.previewSource');
      }
      syncMusicDOM();
    }

    function setDarkUi(isDark) {
      applyCoverAccentVars();
      if (wDesktopLyrics) {
        wDesktopLyrics.classList.toggle('is-dark-ui', Boolean(isDark));
      }
    }

    function resetForQC() {
      smartUI.music.visible = false;
      smartUI.music.expanded = false;
      smartUI.music.artworkExpanded = false;
      smartUI.music.previewActive = false;
      if (wMusic) wMusic.classList.remove('is-visible');
    }

    function setMusicForQC(mOpts) {
      const m = smartUI.music;
      m.active = true;
      m.visible = true;
      m.expanded = Boolean(mOpts.expanded);
      m.artworkExpanded = Boolean(mOpts.artworkExpanded);
      m.status = mOpts.status || 'Playing';
      m.source = mOpts.source || t('pet.music.previewSource');
      m.title = mOpts.title || '夜に駆ける';
      m.artist = mOpts.artist || 'YOASOBI';
      m.album = mOpts.album || 'THE BOOK';
      m.cover = mOpts.cover || '';
      m.position = mOpts.position !== undefined ? mOpts.position : 108;
      m.duration = mOpts.duration !== undefined ? mOpts.duration : 261;
      m.hasTimeline = mOpts.hasTimeline !== false;
      m.canSeek = mOpts.canSeek !== false;
      m.beatEnabled = Boolean(mOpts.beatEnabled);
      m.repeatMode = mOpts.repeatMode || 'List';
      m.canRepeat = true;
      m.canPrev = true;
      m.canNext = true;
      m.canToggle = true;
      m.lyricsEnabled = true;
      if (Array.isArray(mOpts.lyrics)) {
        m.lyrics = mOpts.lyrics;
      } else if (mOpts.lyric) {
        m.lyrics = mOpts.nextLyric
          ? [{ t: 0, text: mOpts.lyric }, { t: 999, text: mOpts.nextLyric }]
          : [{ t: 0, text: mOpts.lyric }];
      } else {
        m.lyrics = [];
      }
      m.lastLyricShown = '';
      m.lastNextLyricShown = '';
      syncMusicDOM();
    }

    // ----- Bind Music Bar & Desktop Lyrics DOM Listeners -----
    const sendCmd = (cmd) => {
      if (typeof callbacks.onSendMediaCmd === 'function') callbacks.onSendMediaCmd(cmd);
    };
    const showToast = (msg, dur) => {
      if (typeof callbacks.onShowToast === 'function') callbacks.onShowToast(msg, dur);
    };

    const musicStopDown = (e) => e.stopPropagation();

    if (musicBtnPlay) {
      musicBtnPlay.addEventListener('pointerdown', musicStopDown);
      musicBtnPlay.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (m.previewActive) {
          m.status = m.status === 'Playing' ? 'Paused' : 'Playing';
          m.previewTimer = Math.max(m.previewTimer, 8.0);
          syncMusicDOM();
          return;
        }
        sendCmd(m.status === 'Playing' ? 'pause' : 'play');
      });
    }

    if (musicBtnPrev) {
      musicBtnPrev.addEventListener('pointerdown', musicStopDown);
      musicBtnPrev.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (m.previewActive) {
          m.position = Math.max(0, m.position - 15);
          syncMusicTimelineAndLyrics();
          return;
        }
        sendCmd('prev');
      });
    }

    if (musicBtnNext) {
      musicBtnNext.addEventListener('pointerdown', musicStopDown);
      musicBtnNext.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (m.previewActive) {
          m.position = Math.min(m.duration - 5, m.position + 15);
          syncMusicTimelineAndLyrics();
          return;
        }
        sendCmd('next');
      });
    }

    if (musicBtnRepeat) {
      musicBtnRepeat.addEventListener('pointerdown', musicStopDown);
      musicBtnRepeat.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (m.previewActive) {
          m.repeatMode = m.repeatMode === 'None' ? 'Track' : m.repeatMode === 'Track' ? 'List' : 'None';
          syncMusicDOM();
          return;
        }
        sendCmd('repeat');
      });
    }

    if (musicBtnBeat) {
      musicBtnBeat.addEventListener('pointerdown', musicStopDown);
      musicBtnBeat.addEventListener('click', (e) => {
        e.stopPropagation();
        smartUI.music.beatEnabled = !smartUI.music.beatEnabled;
        if (typeof callbacks.onToggleMusicBeat === 'function') {
          callbacks.onToggleMusicBeat(smartUI.music.beatEnabled);
        }
        syncMusicDOM();
      });
    }

    if (musicSeekZone) {
      musicSeekZone.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        const m = smartUI.music;
        if (!m.hasTimeline || !m.canSeek || m.duration <= 1) return;
        musicScrubActive = true;
        musicScrubPointerId = e.pointerId;
        musicScrubOrigPos = m.position;
        musicScrubOrigTime = performance.now();
        pet.lastPointerEventTime = musicScrubOrigTime;
        pet.lastPointerX = e.clientX;
        pet.lastPointerY = e.clientY;
        m.collapseGraceTimer = 2.4;
        pet.ignoreMouse = false;
        pet.lastMainIgnoring = false;
        pet.lastIgnoreSyncSentAt = performance.now();
        if (typeof callbacks.onSetDragging === 'function') callbacks.onSetDragging(true);
        if (typeof callbacks.onSetIgnoreMouse === 'function') callbacks.onSetIgnoreMouse(false, true);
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
        if (musicScrubActive && (e.buttons & 1) === 0) {
          cancelMusicScrub(e);
          return;
        }
        if (desktopLyricsDragActive && (e.buttons & 1) === 0) {
          endDesktopLyricsDrag(e, true);
          return;
        }
        const { ratio, sec } = calcSeekFromClientX(e.clientX);
        updateSeekTip(ratio, sec);
        if (musicScrubActive) {
          pet.lastPointerEventTime = performance.now();
          pet.lastPointerX = e.clientX;
          pet.lastPointerY = e.clientY;
          m.position = sec;
          m.seekGraceTimer = 2.2;
          m.collapseGraceTimer = 2.4;
          syncMusicTimelineAndLyrics();
        }
      });

      musicSeekZone.addEventListener('pointerup', commitMusicScrub);
      musicSeekZone.addEventListener('pointercancel', cancelMusicScrub);
      musicSeekZone.addEventListener('lostpointercapture', cancelMusicScrub);

      musicSeekZone.addEventListener('pointerleave', () => {
        if (!musicScrubActive) {
          musicSeekZone.classList.remove('is-seeking');
        }
      });

      musicSeekZone.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    }

    if (musicCoverLg) {
      musicCoverLg.addEventListener('pointerdown', (e) => e.stopPropagation());
      musicCoverLg.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (!m.expanded) return;
        m.artworkExpanded = !m.artworkExpanded;
        m.collapseGraceTimer = 2.0;
        syncMusicDOM();
        smartUI.posCache.music = '';
        if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
      });
    }

    if (musicBigArt) {
      musicBigArt.addEventListener('pointerdown', (e) => e.stopPropagation());
      musicBigArt.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        m.artworkExpanded = false;
        m.collapseGraceTimer = 1.8;
        syncMusicDOM();
        smartUI.posCache.music = '';
        if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
      });
    }

    if (musicBtnCollapse) {
      musicBtnCollapse.addEventListener('pointerdown', (e) => e.stopPropagation());
      musicBtnCollapse.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        m.expanded = false;
        m.artworkExpanded = false;
        m.autoExpandTimer = 0;
        m.hoverExpandTimer = 0;
        m.collapseGraceTimer = 0;
        m.collapseLockTimer = 2.5;
        syncMusicDOM();
        smartUI.posCache.music = '';
        if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
      });
    }

    if (musicLyricUnlockBtn) {
      musicLyricUnlockBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
      musicLyricUnlockBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        persistDesktopLyrics({ locked: false });
        showToast(t('pet.toast.desktopLyricsUnlocked'), 2.2);
      });
    }

    if (musicLyricWrap) {
      musicLyricWrap.addEventListener('pointerdown', (e) => e.stopPropagation());
      musicLyricWrap.addEventListener('click', (e) => {
        e.stopPropagation();
        const dl = smartUI.desktopLyrics;
        const nextEnabled = !dl.enabled;
        if (smartUI.music.previewActive && nextEnabled) {
          smartUI.music.previewTimer = Math.max(smartUI.music.previewTimer, 14.0);
        }
        persistDesktopLyrics({ enabled: nextEnabled });
        if (nextEnabled) {
          showToast(
            dl.locked ? t('pet.toast.desktopLyricsOnLocked') : t('pet.toast.desktopLyricsOn'),
            2.6
          );
        } else {
          showToast(t('pet.toast.desktopLyricsOff'), 1.8);
        }
      });
    }

    if (dlStage) {
      dlStage.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const dl = smartUI.desktopLyrics;
        if (!dl.visible || dl.locked) return;
        e.stopPropagation();
        e.preventDefault();
        layoutDesktopLyrics(true);
        const vp = getViewport();
        const rect = smartUI.rectCache.desktopLyrics;
        desktopLyricsDragActive = true;
        desktopLyricsDragPointerId = e.pointerId;
        desktopLyricsDragStartX = e.clientX;
        desktopLyricsDragStartY = e.clientY;
        desktopLyricsDragOrigLeft = rect ? rect.left : vp.viewW * dl.xRatio - ((wDesktopLyrics && wDesktopLyrics.offsetWidth) || 320) * 0.5;
        desktopLyricsDragOrigTop = rect ? rect.top : vp.viewH * dl.yRatio;
        desktopLyricsDragMoved = false;
        pet.lastPointerEventTime = performance.now();
        pet.lastPointerX = e.clientX;
        pet.lastPointerY = e.clientY;
        pet.ignoreMouse = false;
        pet.lastMainIgnoring = false;
        pet.lastIgnoreSyncSentAt = performance.now();
        if (typeof callbacks.onSetDragging === 'function') callbacks.onSetDragging(true);
        if (typeof callbacks.onSetIgnoreMouse === 'function') callbacks.onSetIgnoreMouse(false, true);
        if (wDesktopLyrics) wDesktopLyrics.classList.add('is-dragging');
        try {
          dlStage.setPointerCapture(e.pointerId);
        } catch (_) {}
      });

      dlStage.addEventListener('pointermove', (e) => {
        if (!desktopLyricsDragActive) return;
        if ((e.buttons & 1) === 0) {
          endDesktopLyricsDrag(e, false);
          return;
        }
        e.stopPropagation();
        pet.lastPointerEventTime = performance.now();
        pet.lastPointerX = e.clientX;
        pet.lastPointerY = e.clientY;
        const dx = e.clientX - desktopLyricsDragStartX;
        const dy = e.clientY - desktopLyricsDragStartY;
        if (!desktopLyricsDragMoved && Math.hypot(dx, dy) >= 3) {
          desktopLyricsDragMoved = true;
        }
        if (desktopLyricsDragMoved && wDesktopLyrics) {
          const vp = getViewport();
          const w = wDesktopLyrics.offsetWidth || 320;
          const h = wDesktopLyrics.offsetHeight || 72;
          const padX = 16;
          const padY = 10;
          const nextLeft = clamp(desktopLyricsDragOrigLeft + dx, padX, Math.max(padX, vp.viewW - w - padX));
          const nextTop = clamp(desktopLyricsDragOrigTop + dy, padY, Math.max(padY, vp.viewH - h - padY));
          const dl = smartUI.desktopLyrics;
          dl.xRatio = clamp((nextLeft + w * 0.5) / Math.max(1, vp.viewW), 0.05, 0.95);
          dl.yRatio = clamp(nextTop / Math.max(1, vp.viewH), 0.01, 0.92);
          wDesktopLyrics.classList.toggle('is-toolbar-top', dl.yRatio > 0.78);
          layoutDesktopLyrics(true);
          if (smartUI.music.previewActive) {
            smartUI.music.previewTimer = Math.max(smartUI.music.previewTimer, 8.0);
          }
        }
      });

      dlStage.addEventListener('pointerup', (e) => endDesktopLyricsDrag(e, false));
      dlStage.addEventListener('pointercancel', (e) => endDesktopLyricsDrag(e, true));
      dlStage.addEventListener('lostpointercapture', (e) => endDesktopLyricsDrag(e, false));

      dlStage.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (smartUI.desktopLyrics.locked) return;
        persistDesktopLyrics({ xRatio: 0.5, yRatio: 0.06 });
        showToast(t('pet.toast.desktopLyricsReset'), 1.8);
      });
    }

    const dlStopDown = (e) => e.stopPropagation();
    if (dlBtnPrev) {
      dlBtnPrev.addEventListener('pointerdown', dlStopDown);
      dlBtnPrev.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (m.previewActive) {
          m.position = Math.max(0, m.position - 15);
          m.previewTimer = Math.max(m.previewTimer, 10.0);
          syncMusicTimelineAndLyrics();
          return;
        }
        sendCmd('prev');
      });
    }
    if (dlBtnPlay) {
      dlBtnPlay.addEventListener('pointerdown', dlStopDown);
      dlBtnPlay.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (m.previewActive) {
          m.status = m.status === 'Playing' ? 'Paused' : 'Playing';
          m.previewTimer = Math.max(m.previewTimer, 10.0);
          syncMusicDOM();
          return;
        }
        sendCmd(m.status === 'Playing' ? 'pause' : 'play');
      });
    }
    if (dlBtnNext) {
      dlBtnNext.addEventListener('pointerdown', dlStopDown);
      dlBtnNext.addEventListener('click', (e) => {
        e.stopPropagation();
        const m = smartUI.music;
        if (m.previewActive) {
          m.position = Math.min(m.duration - 5, m.position + 15);
          m.previewTimer = Math.max(m.previewTimer, 10.0);
          syncMusicTimelineAndLyrics();
          return;
        }
        sendCmd('next');
      });
    }
    if (dlBtnOffMinus) {
      dlBtnOffMinus.addEventListener('pointerdown', dlStopDown);
      dlBtnOffMinus.addEventListener('click', (e) => {
        e.stopPropagation();
        setCurrentTrackLyricOffset((smartUI.music.lyricOffset || 0) - 0.5);
      });
    }
    if (dlBtnOffReset) {
      dlBtnOffReset.addEventListener('pointerdown', dlStopDown);
      dlBtnOffReset.addEventListener('click', (e) => {
        e.stopPropagation();
        setCurrentTrackLyricOffset(0);
      });
    }
    if (dlBtnOffPlus) {
      dlBtnOffPlus.addEventListener('pointerdown', dlStopDown);
      dlBtnOffPlus.addEventListener('click', (e) => {
        e.stopPropagation();
        setCurrentTrackLyricOffset((smartUI.music.lyricOffset || 0) + 0.5);
      });
    }
    if (dlBtnReset) {
      dlBtnReset.addEventListener('pointerdown', dlStopDown);
      dlBtnReset.addEventListener('click', (e) => {
        e.stopPropagation();
        persistDesktopLyrics({ xRatio: 0.5, yRatio: 0.06 });
        showToast(t('pet.toast.desktopLyricsReset'), 1.8);
      });
    }
    if (dlBtnSize) {
      dlBtnSize.addEventListener('pointerdown', dlStopDown);
      dlBtnSize.addEventListener('click', (e) => {
        e.stopPropagation();
        const cur = smartUI.desktopLyrics.size;
        const nextSize = cur === 'medium' ? 'large' : cur === 'large' ? 'xlarge' : 'medium';
        persistDesktopLyrics({ size: nextSize });
      });
    }
    if (dlBtnColor) {
      dlBtnColor.addEventListener('pointerdown', dlStopDown);
      dlBtnColor.addEventListener('click', (e) => {
        e.stopPropagation();
        const order = ['white', 'gold', 'theme', 'cover'];
        const idx = order.indexOf(smartUI.desktopLyrics.colorMode);
        const nextColor = order[(idx + 1) % order.length];
        persistDesktopLyrics({ colorMode: nextColor });
      });
    }
    if (dlBtnLines) {
      dlBtnLines.addEventListener('pointerdown', dlStopDown);
      dlBtnLines.addEventListener('click', (e) => {
        e.stopPropagation();
        persistDesktopLyrics({ twoLine: !smartUI.desktopLyrics.twoLine });
      });
    }
    if (dlBtnStyle) {
      dlBtnStyle.addEventListener('pointerdown', dlStopDown);
      dlBtnStyle.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextStyle = smartUI.desktopLyrics.style === 'plain' ? 'glass' : 'plain';
        persistDesktopLyrics({ style: nextStyle });
      });
    }
    if (dlBtnLock) {
      dlBtnLock.addEventListener('pointerdown', dlStopDown);
      dlBtnLock.addEventListener('click', (e) => {
        e.stopPropagation();
        persistDesktopLyrics({ locked: true });
        showToast(t('pet.toast.desktopLyricsLocked'), 3.0);
        if (typeof callbacks.onUpdateHover === 'function') {
          callbacks.onUpdateHover(pet.globalCursorX, pet.globalCursorY);
        }
      });
    }
    if (dlBtnClose) {
      dlBtnClose.addEventListener('pointerdown', dlStopDown);
      dlBtnClose.addEventListener('click', (e) => {
        e.stopPropagation();
        persistDesktopLyrics({ enabled: false });
        showToast(t('pet.toast.desktopLyricsOff'), 1.8);
        if (typeof callbacks.onUpdateHover === 'function') {
          callbacks.onUpdateHover(pet.globalCursorX, pet.globalCursorY);
        }
      });
    }

    if (wMusic) {
      wMusic.addEventListener('click', () => {
        const m = smartUI.music;
        const busyHidden = widgetLayout ? widgetLayout.isPetUiBusyHidden() : false;
        if (!m.expanded && m.visible && !busyHidden) {
          m.expanded = true;
          m.collapseLockTimer = 0;
          m.hoverExpandTimer = 0;
          m.collapseGraceTimer = 2.2;
          syncMusicDOM();
          smartUI.posCache.music = '';
          if (widgetLayout) widgetLayout.layoutSmartWidgets(true);
        }
      });
    }

    return {
      isScrubActive: () => musicScrubActive,
      isDesktopLyricsDragActive: () => desktopLyricsDragActive,
      isInteracting: () => musicScrubActive || desktopLyricsDragActive,
      applyCoverAccentVars,
      sampleCoverAccentColor,
      setLyricOffsetsMap,
      getTrackLyricOffset,
      setCurrentTrackLyricOffset,
      isHiddenLyricsOnlyMode,
      clearDesktopLyricsHover,
      hitTestDesktopLyrics,
      syncMusicDOM,
      syncMusicTimelineAndLyrics,
      applyDesktopLyricsConfig,
      persistDesktopLyrics,
      syncDesktopLyricsDOM,
      layoutDesktopLyrics,
      invalidateDesktopLyricsLayout: () => {
        lastDesktopLyricsLayoutKey = '';
      },
      applyIncomingMedia,
      applyLyricsUpdate,
      triggerMusicPreview,
      cancelMusicScrub,
      endDesktopLyricsDrag,
      abortPointerInteractions,
      tickLifecycle,
      tickHiddenLyricsOnly,
      collapseForPetDrag,
      refreshLocale,
      setDarkUi,
      resetForQC,
      setMusicForQC,
    };
  }

  const api = {
    SAFE_COVER_DATA_URL_RE,
    formatAppleTime,
    rgbToHsl,
    formatLyricOffset,
    findActiveAndNextLyric,
    collectMusicDom,
    createMusicBar,
  };

  root.ChibiMusicBar = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
