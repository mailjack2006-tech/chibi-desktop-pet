// Per-Character Dialogue Script Engine (dialogues.json):
// Handles hourly greetings, holiday easter eggs, and custom headpat / cheek-pinch / click reactions.
(function (root) {
  'use strict';

  function pickRandom(list) {
    if (!Array.isArray(list) || list.length === 0) return '';
    return list[Math.floor(Math.random() * list.length)] || '';
  }

  function createDialogueController({ onSpeak }) {
    let cfg = root.ChibiPresets ? root.ChibiPresets.sanitizeDialogues(null) : null;
    let lastSpeakAt = 0;
    let lastHourlyHour = -1;
    let hourlyTimer = null;

    function setDialogues(raw) {
      cfg = root.ChibiPresets ? root.ChibiPresets.sanitizeDialogues(raw) : raw;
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
      if (!cfg) return;
      const hol = getHolidayMessage();
      if (hol) {
        onSpeak(hol, 4.2);
        return;
      }
      const slot = getTimeSlot(new Date().getHours());
      const line = pickRandom(cfg.hourly && cfg.hourly[slot]);
      if (line) onSpeak(line, 3.6);
    }

    function speakEvent(kind, minCooldownMs = 4500) {
      if (!cfg) return;
      const now = Date.now();
      if (now - lastSpeakAt < minCooldownMs) return;
      let line = '';
      if (kind === 'headpat') {
        if (!cfg.enableHeadpat) return;
        line = pickRandom(cfg.headpat);
      } else if (kind === 'cheekPinch') {
        if (!cfg.enableCheekPinch) return;
        line = pickRandom(cfg.cheekPinch);
      } else if (kind === 'click') {
        line = pickRandom(cfg.click);
      }
      if (line) {
        lastSpeakAt = now;
        onSpeak(line, 2.8);
      }
    }

    function startHourlyWatcher(canSpeakFn) {
      if (hourlyTimer) clearInterval(hourlyTimer);
      hourlyTimer = setInterval(() => {
        if (!cfg || !cfg.enableHourly) return;
        if (typeof canSpeakFn === 'function' && !canSpeakFn()) return;
        const now = new Date();
        if (now.getMinutes() === 0 && now.getHours() !== lastHourlyHour) {
          lastHourlyHour = now.getHours();
          const slot = getTimeSlot(now.getHours());
          const line = pickRandom(cfg.hourly && cfg.hourly[slot]);
          if (line) onSpeak(`【整點提醒】${line}`, 4.2);
        }
      }, 20000);
    }

    return {
      setDialogues,
      speakGreeting,
      speakEvent,
      startHourlyWatcher,
    };
  }

  root.ChibiDialogues = { createDialogueController };
})(window);
