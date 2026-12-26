// Optional zero-asset WebAudio procedural micro-SFX synthesizer (muted by default).
(function (root) {
  'use strict';

  const IDLE_SUSPEND_DELAY_MS = 4000;
  let sfxCtx = null;
  let playSeq = 0;
  let wantSuspended = false;
  let idleSuspendTimer = null;
  const activeNodes = new Set();

  function clearIdleSuspendTimer() {
    if (idleSuspendTimer !== null) {
      clearTimeout(idleSuspendTimer);
      idleSuspendTimer = null;
    }
  }

  function scheduleIdleSuspend() {
    clearIdleSuspendTimer();
    if (wantSuspended || activeNodes.size > 0 || !sfxCtx || sfxCtx.state !== 'running') return;
    idleSuspendTimer = setTimeout(() => {
      idleSuspendTimer = null;
      if (activeNodes.size > 0 || !sfxCtx || sfxCtx.state !== 'running') return;
      try {
        const p = sfxCtx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }, IDLE_SUSPEND_DELAY_MS);
  }

  function stopAllActiveNodes() {
    for (const entry of Array.from(activeNodes)) {
      activeNodes.delete(entry);
      try {
        entry.osc.onended = null;
      } catch (_) {}
      try {
        entry.osc.stop();
      } catch (_) {}
      try {
        entry.osc.disconnect();
      } catch (_) {}
      try {
        entry.gain.disconnect();
      } catch (_) {}
    }
  }

  function getOrCreateContext() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    if (!sfxCtx || sfxCtx.state === 'closed') {
      stopAllActiveNodes();
      sfxCtx = new AC();
    }
    return sfxCtx;
  }

  function scheduleSound(ctx, kind) {
    if (!ctx || ctx.state !== 'running') return;
    clearIdleSuspendTimer();
    const now = ctx.currentTime;
    const playTone = (freq0, freq1, startOff, dur, gainPeak, type = 'sine') => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const entry = { osc, gain: g };
      activeNodes.add(entry);
      osc.type = type;
      osc.frequency.setValueAtTime(freq0, now + startOff);
      if (freq1 !== freq0) {
        osc.frequency.exponentialRampToValueAtTime(freq1, now + startOff + dur);
      }
      g.gain.setValueAtTime(0.0001, now + startOff);
      g.gain.exponentialRampToValueAtTime(gainPeak, now + startOff + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, now + startOff + dur);
      osc.onended = () => {
        activeNodes.delete(entry);
        try {
          osc.disconnect();
        } catch (_) {}
        try {
          g.disconnect();
        } catch (_) {}
        if (activeNodes.size === 0 && !wantSuspended) {
          scheduleIdleSuspend();
        }
      };
      osc.connect(g);
      g.connect(ctx.destination);
      try {
        osc.start(now + startOff);
        osc.stop(now + startOff + dur + 0.02);
      } catch (_) {
        activeNodes.delete(entry);
        try {
          osc.disconnect();
        } catch (__) {}
        try {
          g.disconnect();
        } catch (__) {}
      }
    };
    if (kind === 'pop') {
      playTone(340, 620, 0, 0.11, 0.065, 'sine');
    } else if (kind === 'chime') {
      playTone(784, 784, 0, 0.22, 0.055, 'triangle');
      playTone(1046.5, 1046.5, 0.11, 0.34, 0.055, 'sine');
    } else if (kind === 'tap') {
      playTone(540, 690, 0, 0.075, 0.04, 'sine');
    }
    if (activeNodes.size === 0 && !wantSuspended) {
      scheduleIdleSuspend();
    }
  }

  function play(kind, enabled) {
    if (!enabled) return;
    try {
      wantSuspended = false;
      clearIdleSuspendTimer();
      const ctx = getOrCreateContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        const mySeq = ++playSeq;
        const p = ctx.resume();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (wantSuspended || mySeq !== playSeq || ctx !== sfxCtx) {
              if (wantSuspended && ctx === sfxCtx && ctx.state === 'running') {
                stopAllActiveNodes();
                try {
                  const sp = ctx.suspend();
                  if (sp && typeof sp.catch === 'function') sp.catch(() => {});
                } catch (_) {}
              }
              return;
            }
            if (ctx.state === 'running') {
              try {
                scheduleSound(ctx, kind);
              } catch (_) {}
            }
          }).catch(() => {});
        }
        return;
      }
      if (ctx.state === 'running') {
        scheduleSound(ctx, kind);
      }
    } catch (_) {}
  }

  function suspend() {
    wantSuspended = true;
    playSeq++;
    clearIdleSuspendTimer();
    stopAllActiveNodes();
    if (!sfxCtx) return;
    try {
      if (sfxCtx.state === 'closed') {
        sfxCtx = null;
        return;
      }
      if (sfxCtx.state === 'running') {
        const p = sfxCtx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (_) {}
  }

  root.ChibiAudioFx = { play, suspend };
})(window);
