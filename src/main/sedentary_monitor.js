'use strict';

const SEDENTARY_THRESHOLD_SEC = 50 * 60;
const SEDENTARY_IDLE_ACTIVE_CAP = 60;
const SEDENTARY_BREAK_RESET_SEC = 180;
const DEFAULT_TICK_INTERVAL_MS = 5000;

/**
 * @typedef {Object} SedentaryMonitorDeps
 * @property {{ getSystemIdleTime: () => number }} powerMonitor
 * @property {() => boolean} isActiveCheckAllowed
 * @property {() => import('electron').BrowserWindow | null} getMainWindow
 * @property {number} [tickIntervalMs]
 * @property {number} [stepSec]
 * @property {number} [thresholdSec]
 * @property {number} [idleActiveCapSec]
 * @property {number} [breakResetSec]
 */

/**
 * Activity-aware sedentary monitor that nudges the pet after sustained active work
 * and resets after a real break.
 * @param {SedentaryMonitorDeps} deps
 */
function createSedentaryMonitor(deps) {
  const {
    powerMonitor,
    isActiveCheckAllowed,
    getMainWindow,
    tickIntervalMs = DEFAULT_TICK_INTERVAL_MS,
    stepSec = 5,
    thresholdSec = SEDENTARY_THRESHOLD_SEC,
    idleActiveCapSec = SEDENTARY_IDLE_ACTIVE_CAP,
    breakResetSec = SEDENTARY_BREAK_RESET_SEC,
  } = deps;

  let timer = null;
  let activeWorkSeconds = 0;

  function tick() {
    if (!isActiveCheckAllowed()) return false;
    const mainWin = getMainWindow();
    if (!mainWin || mainWin.isDestroyed()) return false;
    try {
      const idleSec = powerMonitor.getSystemIdleTime();
      if (idleSec < idleActiveCapSec) {
        activeWorkSeconds += stepSec;
        if (activeWorkSeconds >= thresholdSec) {
          const mins = Math.round(activeWorkSeconds / 60);
          activeWorkSeconds = 0;
          mainWin.webContents.send('pet:sedentary-nudge', { minutes: mins });
          return true;
        }
      } else if (idleSec >= breakResetSec) {
        activeWorkSeconds = 0;
      }
    } catch (_) {}
    return false;
  }

  function start() {
    if (timer) return;
    timer = setInterval(tick, tickIntervalMs);
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function reset() {
    activeWorkSeconds = 0;
  }

  return {
    start,
    stop,
    reset,
    tick,
    getActiveWorkSeconds: () => activeWorkSeconds,
  };
}

module.exports = {
  SEDENTARY_THRESHOLD_SEC,
  SEDENTARY_IDLE_ACTIVE_CAP,
  SEDENTARY_BREAK_RESET_SEC,
  createSedentaryMonitor,
};
