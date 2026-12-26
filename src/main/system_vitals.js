'use strict';

const os = require('os');

const DEFAULT_INITIAL_DELAY_MS = 300;
const DEFAULT_INTERVAL_MS = 2400;

/**
 * @typedef {Object} SystemVitalsDeps
 * @property {typeof os} [osModule]
 * @property {() => boolean} [isTodoVisible]
 * @property {() => import('electron').BrowserWindow | null} [getTodoWindow]
 * @property {number} [initialDelayMs]
 * @property {number} [intervalMs]
 */

/**
 * On-demand lightweight CPU / RAM sampler (only polls while the Todo popup is visible).
 * @param {SystemVitalsDeps} [deps]
 */
function createSystemVitals(deps = {}) {
  const {
    osModule = os,
    isTodoVisible = () => false,
    getTodoWindow = () => null,
    initialDelayMs = DEFAULT_INITIAL_DELAY_MS,
    intervalMs = DEFAULT_INTERVAL_MS,
  } = deps;

  /** @type {{ idle: number, total: number } | null} */
  let prevCpuTotals = null;
  let vitalsTimer = null;
  let vitalsInitialTimer = null;

  function sampleCpuPercent() {
    const cpus = osModule.cpus();
    let idle = 0;
    let total = 0;
    for (const cpu of cpus) {
      const times = cpu.times;
      idle += times.idle;
      total += times.user + times.nice + times.sys + times.idle + times.irq;
    }
    let pct = 0;
    if (prevCpuTotals) {
      const dIdle = idle - prevCpuTotals.idle;
      const dTotal = total - prevCpuTotals.total;
      if (dTotal > 0) {
        pct = Math.max(0, Math.min(100, Math.round((1 - dIdle / dTotal) * 100)));
      }
    }
    prevCpuTotals = { idle, total };
    return pct;
  }

  function emitVitals() {
    const todoWin = getTodoWindow();
    if (!isTodoVisible() || !todoWin || todoWin.isDestroyed()) return null;
    const cpu = sampleCpuPercent();
    const totalMem = osModule.totalmem();
    const freeMem = osModule.freemem();
    const ram = totalMem > 0 ? Math.max(0, Math.min(100, Math.round((1 - freeMem / totalMem) * 100))) : 0;
    const payload = { cpu, ram };
    todoWin.webContents.send('pet:vitals-update', payload);
    return payload;
  }

  function setPolling(active) {
    if (vitalsInitialTimer) {
      clearTimeout(vitalsInitialTimer);
      vitalsInitialTimer = null;
    }
    if (active) {
      prevCpuTotals = null;
      sampleCpuPercent();
      vitalsInitialTimer = setTimeout(() => {
        vitalsInitialTimer = null;
        emitVitals();
      }, initialDelayMs);
      if (!vitalsTimer) {
        vitalsTimer = setInterval(emitVitals, intervalMs);
      }
    } else if (vitalsTimer) {
      clearInterval(vitalsTimer);
      vitalsTimer = null;
    }
  }

  function stop() {
    setPolling(false);
  }

  return {
    sampleCpuPercent,
    emitVitals,
    setPolling,
    stop,
  };
}

module.exports = {
  DEFAULT_INITIAL_DELAY_MS,
  DEFAULT_INTERVAL_MS,
  createSystemVitals,
};
