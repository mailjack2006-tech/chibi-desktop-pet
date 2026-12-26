(() => {
  'use strict';

  const PRESETS = window.ChibiPresets || {};
  const DEFAULT_CUSTOM = PRESETS.DEFAULT_CUSTOM_THEME || {
    bg: '#F6F8F7',
    accent: '#0F766E',
    text: '',
  };

  const HEX_RE = PRESETS.HEX_COLOR_RE || /^#[0-9a-fA-F]{6}$/;

  function sanitizeHex(val, fallback) {
    const s = String(val || '').trim();
    return HEX_RE.test(s) ? s.toUpperCase() : fallback;
  }

  function sanitizeCustomTheme(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      bg: sanitizeHex(src.bg, DEFAULT_CUSTOM.bg),
      accent: sanitizeHex(src.accent, DEFAULT_CUSTOM.accent),
      text: src.text && HEX_RE.test(String(src.text).trim()) ? String(src.text).trim().toUpperCase() : '',
    };
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex(r, g, b) {
    const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
  }

  function hexToRgb100(hex) {
    const [r, g, b] = hexToRgb(sanitizeHex(hex, '#808080'));
    return [
      Math.round((r / 255) * 100),
      Math.round((g / 255) * 100),
      Math.round((b / 255) * 100),
    ];
  }

  function rgb100ToHex(r100, g100, b100) {
    const clamp100 = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
    return rgbToHex(
      (clamp100(r100) / 100) * 255,
      (clamp100(g100) / 100) * 255,
      (clamp100(b100) / 100) * 255
    );
  }

  function mix(hexA, hexB, t) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    return rgbToHex(
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    );
  }

  function relLum(hex) {
    const [r, g, b] = hexToRgb(hex).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrastRatio(hexA, hexB) {
    const l1 = relLum(hexA);
    const l2 = relLum(hexB);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function isDarkCustomTheme(raw) {
    const cfg = sanitizeCustomTheme(raw);
    return relLum(cfg.bg) < 0.34;
  }

  function ensureContrast(fgHex, bgHex, targetRatio, preferLight) {
    if (contrastRatio(fgHex, bgHex) >= targetRatio) return fgHex;
    const primary = preferLight ? '#FFFFFF' : '#000000';
    const alt = preferLight ? '#000000' : '#FFFFFF';
    const target = contrastRatio(primary, bgHex) >= contrastRatio(alt, bgHex) ? primary : alt;
    if (contrastRatio(target, bgHex) < targetRatio) {
      return target;
    }
    let lo = 0;
    let hi = 1;
    let best = target;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      const candidate = mix(fgHex, target, mid);
      if (contrastRatio(candidate, bgHex) >= targetRatio) {
        best = candidate;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return best;
  }

  function mixWithContrastFloor(fgHex, bgHex, desiredT, minRatio) {
    const direct = mix(fgHex, bgHex, desiredT);
    if (contrastRatio(direct, bgHex) >= minRatio) return direct;
    if (contrastRatio(fgHex, bgHex) <= minRatio) return fgHex;
    let lo = 0;
    let hi = desiredT;
    let best = fgHex;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      const candidate = mix(fgHex, bgHex, mid);
      if (contrastRatio(candidate, bgHex) >= minRatio) {
        best = candidate;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return best;
  }

  function rgba(hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  const MANAGED_VARS = [
    '--bg', '--bg-flat', '--sidebar-bg', '--bar-bg', '--topbar-bg', '--panel-bg',
    '--panel-border', '--panel-shadow', '--surface-soft', '--surface-hover',
    '--nav-active-bg', '--nav-active-ink', '--border', '--border-strong', '--divider',
    '--ink', '--ink-main', '--ink-2', '--ink-sub', '--ink-muted', '--ink-mute',
    '--accent', '--accent-hover', '--accent-soft', '--accent-ink',
    '--accent-on', '--btn-pri-bg', '--btn-pri-ink', '--btn-pri-shadow',
    '--badge-bg', '--badge-ink', '--user-bg', '--user-ink',
    '--code-bg', '--popover-bg', '--popover-shadow',
    '--seg-bg', '--seg-thumb', '--seg-shadow', '--switch-off',
    '--input-bg', '--input-focus-bg', '--input-border', '--focus-ring',
    '--ghost-bg', '--ghost-hover', '--ghost-border', '--ghost-ink',
    '--checker-a', '--checker-bg', '--canvas-shadow',
    '--kbd-bg', '--kbd-border', '--scroll', '--scroll-thumb',
    '--ok', '--ok-ink', '--ok-bg', '--ok-border',
    '--danger', '--danger-ink', '--danger-bg', '--danger-hover', '--danger-border',
    '--req-border', '--req-ink', '--warn', '--warn-bg', '--warn-border', '--warn-ink',
    '--win-shadow', '--check-radius',
    // Pet overlay (#pet-ui) glass variables
    '--glass-bg', '--glass-border', '--glass-shadow', '--icon-sub', '--icon-hover-bg',
    '--track-bg', '--track-fill', '--mini-track-bg', '--mini-track-fill',
    '--lyric-bg', '--lyric-border', '--lyric-main', '--lyric-next',
    '--tip-bg', '--tip-text', '--cover-border', '--cover-shadow',
    '--big-art-shadow', '--big-art-ring', '--accent-rose', '--accent-blue', '--accent-green',
    '--beat-active-bg', '--beat-active-color', '--pomo-celebrate-text', '--pomo-celebrate-border',
    '--ambient-opacity',
  ];

  function computeCustomVars(raw) {
    const cfg = sanitizeCustomTheme(raw);
    const bg = cfg.bg;
    const accent = cfg.accent;
    const isDark = relLum(bg) < 0.34;

    // Honor manual text RGB while enforcing WCAG-readable contrast floors on primary & secondary text
    let ink = isDark ? '#F3F4F6' : '#181A1F';
    if (contrastRatio(ink, bg) < 4.5) {
      ink = ensureContrast(ink, bg, 4.5, isDark);
    }
    if (cfg.text && contrastRatio(cfg.text, bg) >= 3.0) {
      ink = cfg.text;
    }

    const ink2 = mixWithContrastFloor(ink, bg, isDark ? 0.28 : 0.32, 4.5);
    const inkMuted = mixWithContrastFloor(ink, bg, isDark ? 0.48 : 0.50, 4.0);
    const sidebarBg = isDark ? mix(bg, '#000000', 0.20) : mix(bg, '#000000', 0.032);
    const barBg = isDark ? mix(bg, '#000000', 0.16) : mix(bg, '#000000', 0.02);
    const surfaceSoft = isDark ? mix(bg, '#FFFFFF', 0.065) : mix(bg, '#000000', 0.048);
    const surfaceHover = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.045)';
    const border = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(0, 0, 0, 0.095)';
    const borderStrong = isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(0, 0, 0, 0.17)';

    const accentHover = isDark ? mix(accent, '#FFFFFF', 0.16) : mix(accent, '#000000', 0.14);
    const accentSoft = rgba(accent, isDark ? 0.19 : 0.11);
    const accentOn =
      contrastRatio('#111827', accent) >= contrastRatio('#FFFFFF', accent) ? '#111827' : '#FFFFFF';

    // Ensure accent text on bg always reaches WCAG AA (>= 4.5:1)
    const accentInk = ensureContrast(accent, bg, 4.5, isDark);

    const userBg = isDark ? mix(bg, '#FFFFFF', 0.10) : accent;
    const userInk = isDark ? ink : accentOn;
    const inputBg = isDark ? mix(bg, '#000000', 0.14) : mix(bg, '#FFFFFF', 0.72);
    const segBg = isDark ? mix(bg, '#FFFFFF', 0.07) : mix(bg, '#000000', 0.055);
    const segThumb = isDark ? mix(bg, '#FFFFFF', 0.14) : '#FFFFFF';
    const switchOff = isDark ? mix(bg, '#FFFFFF', 0.19) : mix(bg, '#000000', 0.17);
    const ok = isDark ? '#4ADE80' : '#16A34A';
    const danger = isDark ? '#F87171' : '#DC2626';
    const scroll = isDark ? 'rgba(255, 255, 255, 0.17)' : 'rgba(0, 0, 0, 0.16)';

    return {
      '--bg': bg,
      '--bg-flat': bg,
      '--sidebar-bg': sidebarBg,
      '--bar-bg': barBg,
      '--topbar-bg': barBg,
      '--panel-bg': sidebarBg,
      '--panel-border': border,
      '--panel-shadow': 'none',
      '--surface-soft': surfaceSoft,
      '--surface-hover': surfaceHover,
      '--nav-active-bg': accentSoft,
      '--nav-active-ink': accentInk,
      '--border': border,
      '--border-strong': borderStrong,
      '--divider': border,
      '--ink': ink,
      '--ink-main': ink,
      '--ink-2': ink2,
      '--ink-sub': ink2,
      '--ink-muted': inkMuted,
      '--ink-mute': inkMuted,
      '--accent': accent,
      '--accent-hover': accentHover,
      '--accent-soft': accentSoft,
      '--accent-ink': accentInk,
      '--accent-on': accentOn,
      '--btn-pri-bg': accent,
      '--btn-pri-ink': accentOn,
      '--btn-pri-shadow': 'none',
      '--badge-bg': accent,
      '--badge-ink': accentOn,
      '--user-bg': userBg,
      '--user-ink': userInk,
      '--code-bg': surfaceSoft,
      '--popover-bg': isDark ? mix(bg, '#FFFFFF', 0.05) : bg,
      '--popover-shadow': isDark ? '0 12px 32px rgba(0,0,0,0.52)' : '0 10px 28px rgba(15,23,42,0.14)',
      '--seg-bg': segBg,
      '--seg-thumb': segThumb,
      '--seg-shadow': isDark ? '0 1px 2px rgba(0,0,0,0.35)' : '0 1px 2px rgba(15,23,42,0.08)',
      '--switch-off': switchOff,
      '--input-bg': inputBg,
      '--input-focus-bg': isDark ? mix(bg, '#FFFFFF', 0.04) : '#FFFFFF',
      '--input-border': borderStrong,
      '--focus-ring': accentSoft,
      '--ghost-bg': isDark ? surfaceSoft : bg,
      '--ghost-hover': surfaceHover,
      '--ghost-border': borderStrong,
      '--ghost-ink': ink,
      '--checker-a': isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)',
      '--checker-bg': inputBg,
      '--canvas-shadow': 'none',
      '--kbd-bg': surfaceSoft,
      '--kbd-border': borderStrong,
      '--scroll': scroll,
      '--scroll-thumb': scroll,
      '--ok': ok,
      '--ok-ink': ok,
      '--ok-bg': rgba(ok, isDark ? 0.15 : 0.10),
      '--ok-border': rgba(ok, 0.45),
      '--danger': danger,
      '--danger-ink': danger,
      '--danger-bg': rgba(danger, isDark ? 0.14 : 0.08),
      '--danger-hover': rgba(danger, isDark ? 0.24 : 0.15),
      '--danger-border': rgba(danger, 0.30),
      '--req-border': rgba(danger, 0.45),
      '--req-ink': danger,
      '--warn': isDark ? '#FCD34D' : '#B45309',
      '--warn-bg': isDark ? 'rgba(245,158,11,0.15)' : '#FEF3C7',
      '--warn-border': isDark ? 'rgba(245,158,11,0.45)' : '#F59E0B',
      '--warn-ink': isDark ? '#FCD34D' : '#92400E',
      '--win-shadow': isDark
        ? '0 12px 30px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.32)'
        : '0 10px 26px rgba(15, 23, 42, 0.15), 0 2px 6px rgba(15, 23, 42, 0.07)',
      '--check-radius': isDark ? '5px' : '50%',

      // Pet floating overlay glass tokens
      '--glass-bg': `linear-gradient(158deg, ${rgba(bg, isDark ? 0.90 : 0.92)} 0%, ${rgba(sidebarBg, isDark ? 0.86 : 0.88)} 100%)`,
      '--glass-border': borderStrong,
      '--glass-shadow': isDark
        ? '0 14px 36px rgba(0,0,0,0.46), 0 2px 8px rgba(0,0,0,0.26)'
        : '0 12px 30px rgba(15,23,42,0.14), 0 2px 6px rgba(15,23,42,0.07)',
      '--icon-sub': inkMuted,
      '--icon-hover-bg': surfaceHover,
      '--track-bg': isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)',
      '--track-fill': accent,
      '--mini-track-bg': isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.10)',
      '--mini-track-fill': accent,
      '--lyric-bg': surfaceSoft,
      '--lyric-border': border,
      '--lyric-main': ink,
      '--lyric-next': inkMuted,
      '--tip-bg': ink,
      '--tip-text': bg,
      '--cover-border': border,
      '--cover-shadow': isDark ? '0 5px 14px rgba(0,0,0,0.36)' : '0 5px 14px rgba(15,23,42,0.14)',
      '--big-art-shadow': isDark ? '0 18px 42px rgba(0,0,0,0.52)' : '0 16px 36px rgba(15,23,42,0.22)',
      '--big-art-ring': borderStrong,
      '--accent-rose': accent,
      '--accent-blue': accent,
      '--accent-green': ok,
      '--beat-active-bg': accentSoft,
      '--beat-active-color': accentInk,
      '--pomo-celebrate-text': ink,
      '--pomo-celebrate-border': rgba(accent, 0.55),
      '--ambient-opacity': isDark ? '0.20' : '0.15',
    };
  }

  function applyTheme(targetEl, payloadOrTheme, customTheme) {
    const el = targetEl || document.documentElement;
    if (!el) return;
    let theme = payloadOrTheme;
    let custom = customTheme;
    if (payloadOrTheme && typeof payloadOrTheme === 'object') {
      theme = payloadOrTheme.theme || payloadOrTheme.uiTheme;
      custom = payloadOrTheme.customTheme;
    }
    const valid = theme === 'ios-dark' || theme === 'warm-editorial' || theme === 'custom' || theme === 'ios-light'
      ? theme
      : 'ios-light';
    el.dataset.theme = valid;

    if (valid === 'custom') {
      const vars = computeCustomVars(custom);
      el.style.setProperty('color-scheme', isDarkCustomTheme(custom) ? 'dark' : 'light');
      for (const [k, v] of Object.entries(vars)) {
        el.style.setProperty(k, v);
      }
    } else {
      el.style.removeProperty('color-scheme');
      for (const k of MANAGED_VARS) {
        el.style.removeProperty(k);
      }
    }
  }

  window.ChibiTheme = {
    DEFAULT_CUSTOM,
    sanitizeCustomTheme,
    isDarkCustomTheme,
    computeCustomVars,
    hexToRgb100,
    rgb100ToHex,
    apply: applyTheme,
    applyPayload: applyTheme,
  };
})();
