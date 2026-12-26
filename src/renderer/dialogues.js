// Per-Character Dialogue Script Engine (dialogues.json):
// Handles hourly greetings, holiday easter eggs, and custom headpat / cheek-pinch / click reactions.
// Supports live multi-language switching for default dialogues & fixed prefixes while preserving
// legacy single-language external character pack dialogues verbatim.
(function (root) {
  'use strict';

  const DEFAULT_CLICK_COOLDOWN_MS = 15000;
  const DEFAULT_CLICK_PROBABILITY = 0.35;

  function pickRandom(list, { exclude = '', randomFn = Math.random } = {}) {
    if (!Array.isArray(list) || list.length === 0) return '';
    const pool =
      exclude && list.length > 1
        ? list.filter((item) => item && item !== exclude)
        : list;
    const src = pool.length > 0 ? pool : list;
    const r = typeof randomFn === 'function' ? randomFn() : Math.random();
    const clamped = Number.isFinite(r) ? Math.max(0, Math.min(0.999999, r)) : 0;
    return src[Math.floor(clamped * src.length)] || '';
  }

  function formatHourlyKey(date) {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}-${hh}`;
  }

  function createDialogueController({ onSpeak, getLocale, getHourlyPrefix, nowFn, randomFn } = {}) {
    let rawSource = null;
    let explicitLocale = '';
    let cfg = null;
    let lastSpeakAt = 0;
    let lastClickSpeakAt = 0;
    let lastClickLine = '';
    let lastHourlyKey = '';
    let hourlyTimer = null;
    let savedCanSpeakFn = null;
    let watcherRequested = false;

    const getNow = () => (typeof nowFn === 'function' ? nowFn() : Date.now());
    const getRand = () => (typeof randomFn === 'function' ? randomFn() : Math.random());

    function resolveLocale() {
      if (explicitLocale) return explicitLocale;
      if (typeof getLocale === 'function') {
        const loc = getLocale();
        if (loc) return loc;
      }
      if (root.ChibiI18n && typeof root.ChibiI18n.getLocale === 'function') {
        return root.ChibiI18n.getLocale();
      }
      return 'zh-HK';
    }

    function resolveHourlyPrefix() {
      if (typeof getHourlyPrefix === 'function') {
        const custom = getHourlyPrefix(resolveLocale());
        if (typeof custom === 'string' && custom) return custom;
      }
      if (!explicitLocale && root.ChibiI18n && typeof root.ChibiI18n.t === 'function') {
        const translated = root.ChibiI18n.t('dialogues.hourlyPrefix');
        if (translated && translated !== 'dialogues.hourlyPrefix') {
          return translated;
        }
      }
      if (root.ChibiPresets && typeof root.ChibiPresets.getHourlyPrefix === 'function') {
        return root.ChibiPresets.getHourlyPrefix(resolveLocale());
      }
      return '【整點提醒】';
    }

    function rebuildConfig() {
      if (root.ChibiPresets && typeof root.ChibiPresets.sanitizeDialogues === 'function') {
        cfg = root.ChibiPresets.sanitizeDialogues(rawSource, resolveLocale());
      } else {
        cfg = rawSource;
      }
      syncHourlyTimer();
    }

    function clearHourlyTimer() {
      if (hourlyTimer) {
        clearInterval(hourlyTimer);
        hourlyTimer = null;
      }
    }

    function syncHourlyTimer() {
      if (!watcherRequested || !cfg || cfg.enableHourly !== true) {
        clearHourlyTimer();
        return;
      }
      if (hourlyTimer) return;
      hourlyTimer = setInterval(() => {
        if (!cfg || cfg.enableHourly !== true) {
          clearHourlyTimer();
          return;
        }
        if (typeof savedCanSpeakFn === 'function' && !savedCanSpeakFn()) return;
        const now = new Date();
        if (now.getMinutes() === 0) {
          const hourKey = formatHourlyKey(now);
          if (hourKey !== lastHourlyKey) {
            lastHourlyKey = hourKey;
            const slot = getTimeSlot(now.getHours());
            const line = pickRandom(cfg.hourly && cfg.hourly[slot], { randomFn: getRand });
            if (line && typeof onSpeak === 'function') {
              onSpeak(`${resolveHourlyPrefix()}${line}`, 4.2, { kind: 'hourly', priority: 'high' });
            }
          }
        }
      }, 20000);
    }

    function setDialogues(raw) {
      rawSource = raw && typeof raw === 'object' ? raw : null;
      rebuildConfig();
    }

    function setLocale(nextLocale) {
      explicitLocale = typeof nextLocale === 'string' ? nextLocale.trim() : '';
      rebuildConfig();
    }

    function refreshLocale() {
      rebuildConfig();
    }

    function getTimeSlot(hr) {
      if (hr >= 5 && hr < 11) return 'morning';
      if (hr >= 11 && hr < 14) return 'noon';
      if (hr >= 14 && hr < 18) return 'afternoon';
      if (hr >= 18 && hr < 23) return 'evening';
      return 'lateNight';
    }

    function getHolidayMessage() {
      if (!cfg || !cfg.enableHolidays || !cfg.holidays) return '';
      const now = new Date();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      return cfg.holidays[`${mm}-${dd}`] || '';
    }

    function speakGreeting() {
      if (!cfg || typeof onSpeak !== 'function') return;
      const hol = getHolidayMessage();
      if (hol) {
        onSpeak(hol, 4.2, { kind: 'holiday', priority: 'high' });
        return;
      }
      const slot = getTimeSlot(new Date().getHours());
      const line = pickRandom(cfg.hourly && cfg.hourly[slot], { randomFn: getRand });
      if (line) onSpeak(line, 3.6, { kind: 'greeting', priority: 'normal' });
    }

    function speakEvent(kind, minCooldownOrOpts) {
      if (!cfg || typeof onSpeak !== 'function') return false;
      const opts =
        minCooldownOrOpts && typeof minCooldownOrOpts === 'object'
          ? minCooldownOrOpts
          : typeof minCooldownOrOpts === 'number'
            ? { minCooldownMs: minCooldownOrOpts }
            : {};
      const now = getNow();
      const randFn = typeof opts.randomFn === 'function' ? opts.randomFn : getRand;

      if (kind === 'click') {
        const cooldownMs =
          typeof opts.minCooldownMs === 'number' && Number.isFinite(opts.minCooldownMs)
            ? Math.max(0, opts.minCooldownMs)
            : DEFAULT_CLICK_COOLDOWN_MS;
        const probability =
          typeof opts.probability === 'number' && Number.isFinite(opts.probability)
            ? Math.max(0, Math.min(1, opts.probability))
            : DEFAULT_CLICK_PROBABILITY;
        const duration =
          typeof opts.duration === 'number' && Number.isFinite(opts.duration) && opts.duration > 0
            ? opts.duration
            : 2.5;
        const globalGapMs = Math.min(cooldownMs, 4500);
        if (lastClickSpeakAt > 0 && now - lastClickSpeakAt < cooldownMs) return false;
        if (lastSpeakAt > 0 && now - lastSpeakAt < globalGapMs) return false;
        if (!Array.isArray(cfg.click) || cfg.click.length === 0) return false;
        if (probability < 1 && randFn() >= probability) return false;
        const line = pickRandom(cfg.click, { exclude: lastClickLine, randomFn: randFn });
        if (!line) return false;
        const spoken = onSpeak(line, duration, {
          kind: 'click',
          priority: opts.priority || 'low',
        });
        if (spoken === false) return false;
        lastSpeakAt = now;
        lastClickSpeakAt = now;
        lastClickLine = line;
        return true;
      }

      const minCooldownMs =
        typeof opts.minCooldownMs === 'number' && Number.isFinite(opts.minCooldownMs)
          ? Math.max(0, opts.minCooldownMs)
          : 4500;
      if (lastSpeakAt > 0 && now - lastSpeakAt < minCooldownMs) return false;
      let line = '';
      if (kind === 'headpat') {
        if (!cfg.enableHeadpat) return false;
        line = pickRandom(cfg.headpat, { randomFn: randFn });
      } else if (kind === 'cheekPinch') {
        if (!cfg.enableCheekPinch) return false;
        line = pickRandom(cfg.cheekPinch, { randomFn: randFn });
      }
      if (!line) return false;
      const duration =
        typeof opts.duration === 'number' && Number.isFinite(opts.duration) && opts.duration > 0
          ? opts.duration
          : 2.8;
      const spoken = onSpeak(line, duration, {
        kind,
        priority: opts.priority || 'normal',
      });
      if (spoken === false) return false;
      lastSpeakAt = now;
      return true;
    }

    function startHourlyWatcher(canSpeakFn) {
      if (typeof canSpeakFn === 'function') {
        savedCanSpeakFn = canSpeakFn;
      }
      watcherRequested = true;
      syncHourlyTimer();
    }

    function stopHourlyWatcher() {
      watcherRequested = false;
      clearHourlyTimer();
    }

    // Initialize defaults immediately for current locale & auto-refresh when UI language changes
    rebuildConfig();
    let unsubscribeI18n = null;
    if (root.ChibiI18n && typeof root.ChibiI18n.onChange === 'function') {
      unsubscribeI18n = root.ChibiI18n.onChange(() => {
        if (!explicitLocale) rebuildConfig();
      });
    }

    function destroy() {
      stopHourlyWatcher();
      if (typeof unsubscribeI18n === 'function') {
        unsubscribeI18n();
        unsubscribeI18n = null;
      }
    }

    return {
      setDialogues,
      setLocale,
      refreshLocale,
      getHourlyPrefix: resolveHourlyPrefix,
      getCurrentConfig: () => cfg,
      speakGreeting,
      speakEvent,
      startHourlyWatcher,
      stopHourlyWatcher,
      destroy,
    };
  }

  const api = {
    DEFAULT_CLICK_COOLDOWN_MS,
    DEFAULT_CLICK_PROBABILITY,
    createDialogueController,
  };
  root.ChibiDialogues = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
