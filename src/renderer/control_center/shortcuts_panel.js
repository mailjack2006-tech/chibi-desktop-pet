(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiCcShortcuts = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, () => {
  'use strict';

  const CODE_MAP = Object.freeze({
    Space: 'Space',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    Insert: 'Insert',
    Delete: 'Delete',
    Backspace: 'Backspace',
    Minus: '-',
    Equal: '=',
    Tab: 'Tab',
    Enter: 'Enter',
  });

  /**
   * Maps a DOM KeyboardEvent to an Electron-compatible accelerator primary key token.
   * @param {KeyboardEvent | { code?: string, key?: string }} e
   * @returns {string}
   */
  function getShortcutPrimaryKeyFromEvent(e) {
    const code = String((e && e.code) || '');
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    if (Object.prototype.hasOwnProperty.call(CODE_MAP, code)) return CODE_MAP[code];
    const key = String((e && e.key) || '');
    if (/^[a-zA-Z0-9]$/.test(key)) return key.toUpperCase();
    if (/^F([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
    return '';
  }

  /**
   * Formats an Electron accelerator string for human display on macOS vs Windows/Linux.
   * @param {string} accel
   * @param {string} [platformName]
   * @returns {string}
   */
  function formatAcceleratorForUi(accel, platformName) {
    const mod = platformName === 'darwin' ? 'Cmd' : 'Ctrl';
    return String(accel || '').replace('CommandOrControl', mod);
  }

  /**
   * Controller for the Control Center customizable 4-shortcut recorder (P-03).
   * @param {Object} deps
   */
  function createShortcutsPanel(deps) {
    const {
      api,
      t,
      showToast,
      applyState,
      getLatestData,
      kbdItems,
      shortcutConflictWarn,
      btnShortcutsReset,
      doc = typeof document !== 'undefined' ? document : null,
      win = typeof window !== 'undefined' ? window : null,
    } = deps;

    let recordingShortcutId = '';
    let shortcutInlineError = '';
    let shortcutSaving = false;
    let recordingPausePromise = null;

    function render(conflicts, platformName, activeShortcuts, customShortcuts) {
      const list = Array.isArray(conflicts) ? conflicts : [];
      const activeMap = activeShortcuts && typeof activeShortcuts === 'object' ? activeShortcuts : {};
      const customMap = customShortcuts && typeof customShortcuts === 'object' ? customShortcuts : {};
      const conflictIds = new Set(list.map((c) => c && c.id).filter(Boolean));
      const conflictAccels = new Set(list.map((c) => c && c.accelerator).filter(Boolean));
      const hasAnyCustom = Object.keys(customMap).length > 0;

      if (btnShortcutsReset) {
        btnShortcutsReset.disabled = !hasAnyCustom || shortcutSaving;
      }

      (kbdItems || []).forEach((item) => {
        const id = (item.dataset && item.dataset.shortcutId) || '';
        const accel = (id && activeMap[id]) || (item.dataset && item.dataset.shortcutAccel) || '';
        const isRec = Boolean(recordingShortcutId && id === recordingShortcutId);
        const isCustom = Boolean(id && customMap[id]);
        const kbdEl = item.querySelector('kbd');
        if (kbdEl && !isRec && accel) {
          kbdEl.textContent = formatAcceleratorForUi(accel, platformName);
        }
        item.classList.toggle('is-recording', isRec);
        item.classList.toggle('is-customized', isCustom);
        item.classList.toggle('is-conflict', !isRec && ((id && conflictIds.has(id)) || conflictAccels.has(accel)));
      });

      if (!shortcutConflictWarn) return;
      if (shortcutInlineError) {
        shortcutConflictWarn.textContent = shortcutInlineError;
        shortcutConflictWarn.classList.add('is-visible');
      } else if (list.length > 0) {
        const listStr = list
          .map((c) => {
            const acc = formatAcceleratorForUi(c && c.accelerator, platformName);
            const lbl = String((c && c.label) || '').trim();
            return lbl ? `${lbl}(${acc})` : acc;
          })
          .filter(Boolean)
          .join(t('common.listSep'));
        shortcutConflictWarn.textContent = t('shortcuts.conflictToast', { list: listStr });
        shortcutConflictWarn.classList.add('is-visible');
      } else {
        shortcutConflictWarn.textContent = '';
        shortcutConflictWarn.classList.remove('is-visible');
      }
    }

    function refresh() {
      const latestData = getLatestData();
      if (!latestData) return;
      render(
        latestData.shortcutConflicts,
        latestData.platform && latestData.platform.name,
        latestData.activeShortcuts,
        latestData.customShortcuts
      );
    }

    function cancelRecording(resumeGlobal = true) {
      if (!recordingShortcutId) return;
      recordingShortcutId = '';
      recordingPausePromise = null;
      refresh();
      if (resumeGlobal && api && api.updateShortcuts) {
        api.updateShortcuts({ action: 'resume' }).catch(() => {});
      }
    }

    function startRecording(id) {
      if (!id || shortcutSaving || !api || !api.updateShortcuts) return;
      if (recordingShortcutId === id) {
        cancelRecording(true);
        return;
      }
      recordingShortcutId = id;
      shortcutInlineError = '';
      refresh();
      const item = (kbdItems || []).find((el) => el.dataset && el.dataset.shortcutId === id);
      const kbdEl = item ? item.querySelector('kbd') : null;
      if (kbdEl) kbdEl.textContent = t('control.system.kbdPressKeys');
      recordingPausePromise = Promise.resolve(api.updateShortcuts({ action: 'pause' })).catch(() => {});
    }

    async function handleKeydown(e) {
      if (!recordingShortcutId) return;
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        shortcutInlineError = '';
        cancelRecording(true);
        return;
      }

      const latestData = getLatestData();
      const platformName = latestData && latestData.platform && latestData.platform.name;
      const isMac = platformName === 'darwin';
      const modLabel = isMac ? 'Cmd' : 'Ctrl';

      if ((!isMac && e.metaKey) || (isMac && e.ctrlKey)) {
        shortcutInlineError = t('control.system.kbdErrReserved');
        cancelRecording(true);
        showToast(shortcutInlineError, 2800);
        return;
      }

      const hasCmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;
      const hasAlt = e.altKey;
      const hasShift = e.shiftKey;

      const isPureModifier =
        e.key === 'Control' ||
        e.key === 'Shift' ||
        e.key === 'Alt' ||
        e.key === 'Meta' ||
        e.key === 'OS' ||
        e.key === 'AltGraph';

      if (isPureModifier) {
        const previewParts = [];
        if (hasCmdOrCtrl) previewParts.push(modLabel);
        if (hasAlt) previewParts.push('Alt');
        if (hasShift) previewParts.push('Shift');
        const item = (kbdItems || []).find((el) => el.dataset && el.dataset.shortcutId === recordingShortcutId);
        const kbdEl = item ? item.querySelector('kbd') : null;
        if (kbdEl) {
          kbdEl.textContent = previewParts.length > 0 ? `${previewParts.join('+')}+…` : t('control.system.kbdPressKeys');
        }
        return;
      }

      if (!hasCmdOrCtrl && !hasAlt) {
        shortcutInlineError = t('control.system.kbdErrNeedModifier');
        cancelRecording(true);
        showToast(shortcutInlineError, 2800);
        return;
      }

      const mainKey = getShortcutPrimaryKeyFromEvent(e);
      if (!mainKey) {
        shortcutInlineError = t('control.system.kbdErrInvalid');
        cancelRecording(true);
        showToast(shortcutInlineError, 2800);
        return;
      }

      const parts = [];
      if (hasCmdOrCtrl) parts.push('CommandOrControl');
      if (hasAlt) parts.push('Alt');
      if (hasShift) parts.push('Shift');
      parts.push(mainKey);
      const accel = parts.join('+');

      const targetId = recordingShortcutId;
      const pendingPause = recordingPausePromise;
      recordingShortcutId = '';
      recordingPausePromise = null;
      shortcutSaving = true;
      try {
        if (pendingPause) await pendingPause;
        const res = await api.updateShortcuts({ action: 'set', id: targetId, accelerator: accel });
        if (res && res.ok) {
          shortcutInlineError = '';
          if (res.data) applyState(res.data, false);
          const disp = formatAcceleratorForUi(res.accelerator || accel, platformName);
          if (res.osConflict) {
            showToast(t('control.toast.shortcutSavedConflict', { accel: disp }), 3400);
          } else {
            showToast(t('control.toast.shortcutSaved', { accel: disp }));
          }
        } else {
          shortcutInlineError = (res && res.error) || t('control.system.kbdErrInvalid');
          if (res && res.data) applyState(res.data, false);
          else refresh();
          showToast(shortcutInlineError, 3200);
        }
      } catch (err) {
        shortcutInlineError = (err && err.message) || t('control.toast.actionFailed');
        refresh();
        showToast(shortcutInlineError, 3000);
      } finally {
        shortcutSaving = false;
        refresh();
      }
    }

    function bindEvents() {
      if (doc && typeof doc.querySelectorAll === 'function') {
        doc.querySelectorAll('[data-shortcut-record]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            startRecording((btn.dataset && btn.dataset.shortcutRecord) || '');
          });
        });

        doc.querySelectorAll('[data-shortcut-reset]').forEach((btn) => {
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!api || !api.updateShortcuts || shortcutSaving) return;
            const id = (btn.dataset && btn.dataset.shortcutReset) || '';
            if (!id) return;
            recordingShortcutId = '';
            shortcutInlineError = '';
            shortcutSaving = true;
            try {
              const res = await api.updateShortcuts({ action: 'reset-one', id });
              if (res && res.ok) {
                if (res.data) applyState(res.data, false);
                showToast(t('control.toast.shortcutResetOne'));
              } else {
                showToast((res && res.error) || t('control.toast.actionFailed'));
              }
            } catch (err) {
              showToast((err && err.message) || t('control.toast.actionFailed'));
            } finally {
              shortcutSaving = false;
              refresh();
            }
          });
        });

        doc.addEventListener('pointerdown', (e) => {
          if (!recordingShortcutId) return;
          if (e.target && typeof e.target.closest === 'function' && e.target.closest('.kbd-record-btn')) return;
          cancelRecording(true);
        });
      }

      if (btnShortcutsReset) {
        btnShortcutsReset.addEventListener('click', async () => {
          if (!api || !api.updateShortcuts || shortcutSaving) return;
          recordingShortcutId = '';
          shortcutInlineError = '';
          shortcutSaving = true;
          btnShortcutsReset.disabled = true;
          try {
            const res = await api.updateShortcuts({ action: 'reset-all' });
            if (res && res.ok) {
              if (res.data) applyState(res.data, false);
              showToast(t('control.toast.shortcutsResetAll'));
            } else {
              showToast((res && res.error) || t('control.toast.actionFailed'));
            }
          } catch (err) {
            showToast((err && err.message) || t('control.toast.actionFailed'));
          } finally {
            shortcutSaving = false;
            refresh();
          }
        });
      }

      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('keydown', handleKeydown, true);
        win.addEventListener('blur', () => {
          if (recordingShortcutId) cancelRecording(true);
        });
      }
    }

    return {
      bindEvents,
      render,
      refresh,
      startRecording,
      cancelRecording,
      handleKeydown,
      clearInlineError: () => {
        shortcutInlineError = '';
      },
      isRecording: () => Boolean(recordingShortcutId),
      getRecordingId: () => recordingShortcutId,
    };
  }

  return {
    getShortcutPrimaryKeyFromEvent,
    formatAcceleratorForUi,
    createShortcutsPanel,
  };
});
