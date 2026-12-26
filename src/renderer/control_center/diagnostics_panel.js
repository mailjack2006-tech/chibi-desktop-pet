(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiCcDiagnostics = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, () => {
  'use strict';

  /**
   * Controller for the Control Center Memory Ring Buffer & 30s Diagnostic Recording panel (P-10 + P-16).
   * @param {Object} deps
   */
  function createDiagnosticsPanel(deps) {
    const {
      api,
      t,
      showToast,
      applyState,
      getLatestData,
      diagCard,
      diagPill,
      diagMeta,
      btnDiagRecord,
      btnDiagCopy,
      win = typeof window !== 'undefined' ? window : null,
    } = deps;

    let latestDiagState = null;
    let diagCountdownTimer = null;
    let diagActionBusy = false;

    function stopCountdown() {
      if (diagCountdownTimer) {
        clearInterval(diagCountdownTimer);
        diagCountdownTimer = null;
      }
    }

    function render(ds) {
      if (!ds || !diagCard) return;
      latestDiagState = ds;
      const latestData = getLatestData ? getLatestData() : null;
      if (latestData) latestData.diagState = ds;

      const isRec = Boolean(ds.recording);
      const remSec = isRec ? Math.max(1, Math.ceil(Math.max(0, (ds.endsAt || 0) - Date.now()) / 1000)) : 0;
      diagCard.classList.toggle('is-recording', isRec);

      if (diagPill) {
        diagPill.className = 'diag-pill';
        if (isRec) {
          diagPill.classList.add('is-recording');
          diagPill.textContent = t('control.diag.pillRecording', { sec: remSec });
        } else if (ds.lastCompleted) {
          diagPill.classList.add('is-done');
          diagPill.textContent = t('control.diag.pillCompleted', { count: ds.lastCompleted.capturedCount || 0 });
        } else {
          diagPill.textContent = t('control.diag.pillIdle');
        }
      }

      if (btnDiagRecord) {
        btnDiagRecord.disabled = diagActionBusy;
        btnDiagRecord.className = isRec ? 'btn btn-mini is-recording-btn' : 'btn btn-accent-outline btn-mini';
        btnDiagRecord.textContent = isRec
          ? t('control.diag.btnRecordStop', { sec: remSec })
          : t('control.diag.btnRecordStart');
      }

      if (btnDiagCopy) {
        btnDiagCopy.disabled = diagActionBusy;
      }

      if (diagMeta) {
        const powerLabel =
          ds.powerSource === 'battery' ? t('control.diag.powerBattery') : t('control.diag.powerAc');
        diagMeta.textContent = t('control.diag.metaSummary', {
          count: ds.bufferCount || 0,
          cap: ds.bufferCapacity || 200,
          hz: ds.cursorPollHz || 60,
          power: powerLabel,
        });
      }

      if (isRec) {
        if (!diagCountdownTimer) {
          diagCountdownTimer = setInterval(() => {
            if (!latestDiagState || !latestDiagState.recording) {
              stopCountdown();
              return;
            }
            render(latestDiagState);
          }, 500);
        }
      } else {
        stopCountdown();
      }
    }

    async function handleRecordClick() {
      if (!api || diagActionBusy) return;
      const isRec = Boolean(latestDiagState && latestDiagState.recording);
      diagActionBusy = true;
      if (btnDiagRecord) btnDiagRecord.disabled = true;
      try {
        const res = isRec
          ? api.stopDiagRecording && (await api.stopDiagRecording())
          : api.startDiagRecording && (await api.startDiagRecording());
        if (res && res.ok) {
          if (res.data) applyState(res.data, false);
          else if (res.diagState) render(res.diagState);
          if (isRec) {
            const count =
              (res.diagState && res.diagState.lastCompleted && res.diagState.lastCompleted.capturedCount) || 0;
            showToast(t('control.toast.diagStopped', { count }));
          } else {
            showToast(t('control.toast.diagStarted'), 3200);
          }
        } else {
          showToast((res && res.error) || t('control.toast.actionFailed'));
        }
      } catch (err) {
        showToast((err && err.message) || t('control.toast.actionFailed'));
      } finally {
        diagActionBusy = false;
        if (latestDiagState) render(latestDiagState);
        else if (btnDiagRecord) btnDiagRecord.disabled = false;
      }
    }

    async function handleCopyClick() {
      if (!api || !api.copyDiagSummary || diagActionBusy) return;
      diagActionBusy = true;
      if (btnDiagCopy) btnDiagCopy.disabled = true;
      try {
        const res = await api.copyDiagSummary();
        if (res && res.ok) {
          if (res.diagState) render(res.diagState);
          showToast(t('control.toast.diagCopied', { count: res.lineCount || 0 }), 3000);
        } else {
          showToast((res && res.error) || t('control.diag.copyFailed'));
        }
      } catch (err) {
        showToast((err && err.message) || t('control.diag.copyFailed'));
      } finally {
        diagActionBusy = false;
        if (latestDiagState) render(latestDiagState);
        else if (btnDiagCopy) btnDiagCopy.disabled = false;
      }
    }

    function bindEvents() {
      if (btnDiagRecord) btnDiagRecord.addEventListener('click', handleRecordClick);
      if (btnDiagCopy) btnDiagCopy.addEventListener('click', handleCopyClick);
      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('beforeunload', stopCountdown);
      }
    }

    return {
      bindEvents,
      render,
      handleRecordClick,
      handleCopyClick,
      getLatestState: () => latestDiagState,
      dispose: stopCountdown,
    };
  }

  return {
    createDiagnosticsPanel,
  };
});
