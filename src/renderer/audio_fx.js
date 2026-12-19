// Optional zero-asset WebAudio procedural micro-SFX synthesizer (muted by default).
(function (root) {
  'use strict';

  let sfxCtx = null;

  function play(kind, enabled) {
    if (!enabled) return;
    try {
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      if (!sfxCtx) sfxCtx = new AC();
      if (sfxCtx.state === 'suspended') sfxCtx.resume();
      const now = sfxCtx.currentTime;
      const playTone = (freq0, freq1, startOff, dur, gainPeak, type = 'sine') => {
        const osc = sfxCtx.createOscillator();
        const g = sfxCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq0, now + startOff);
        if (freq1 !== freq0) {
          osc.frequency.exponentialRampToValueAtTime(freq1, now + startOff + dur);
        }
        g.gain.setValueAtTime(0.0001, now + startOff);
        g.gain.exponentialRampToValueAtTime(gainPeak, now + startOff + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, now + startOff + dur);
        osc.connect(g);
        g.connect(sfxCtx.destination);
        osc.start(now + startOff);
        osc.stop(now + startOff + dur + 0.02);
      };
      if (kind === 'pop') {
        playTone(340, 620, 0, 0.11, 0.065, 'sine');
      } else if (kind === 'chime') {
        playTone(784, 784, 0, 0.22, 0.055, 'triangle');
        playTone(1046.5, 1046.5, 0.11, 0.34, 0.055, 'sine');
      } else if (kind === 'tap') {
        playTone(540, 690, 0, 0.075, 0.04, 'sine');
      }
    } catch (_) {}
  }

  root.ChibiAudioFx = { play };
})(window);
