(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiCcPlugins = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, () => {
  'use strict';

  /**
   * Computes a stable signature for a plugin card to skip redundant DOM rebuilds.
   * @param {Record<string, any>} p
   * @param {string} [locale]
   * @returns {string}
   */
  function computePluginCardSig(p, locale = 'zh-HK') {
    try {
      return JSON.stringify([
        locale,
        p.id,
        p.name || '',
        p.version || '',
        p.description || '',
        Boolean(p.enabled),
        p.error || '',
        p.settingsSchema || [],
        p.config || {},
      ]);
    } catch (_) {
      return `${locale}:${p.id}:${Date.now()}`;
    }
  }

  /**
   * Controller for the Control Center Modular Plugins panel (card diffing, dirty-edit
   * protection, schema form rendering, and accessible date picker integration).
   * @param {Object} deps
   */
  function createPluginsPanel(deps) {
    const {
      api,
      i18n,
      t,
      showToast,
      applyState,
      pluginList,
      datePopoverEl,
      mainPane,
      datePickerApi = typeof window !== 'undefined' ? window.ChibiDatePicker : null,
      doc = typeof document !== 'undefined' ? document : null,
    } = deps;

    const dirtyPluginIds = new Set();
    const renderedPluginSigs = new Map();
    let pluginFieldSeq = 0;

    const datePicker =
      datePickerApi && typeof datePickerApi.createDatePickerController === 'function'
        ? datePickerApi.createDatePickerController(datePopoverEl, mainPane, { t })
        : {
            open: () => {},
            toggle: () => {},
            close: () => {},
            focusPopover: () => {},
            isOpen: () => false,
            isAttachedTo: () => false,
            syncFromInput: () => {},
            refreshLocale: () => {},
          };

    function createPluginDateField(resolvedVal, customPlaceholder) {
      if (datePickerApi && typeof datePickerApi.createDateField === 'function') {
        return datePickerApi.createDateField(datePicker, {
          value: resolvedVal,
          placeholder: customPlaceholder,
          t,
        });
      }
      const wrap = doc.createElement('div');
      wrap.className = 'plugin-date-wrap';
      const inp = doc.createElement('input');
      inp.type = 'text';
      inp.className = 'plugin-date-input';
      inp.value = String(resolvedVal);
      wrap.appendChild(inp);
      return { wrap, input: inp, triggerBtn: null };
    }

    function buildPluginCard(p) {
      if (!p || typeof p !== 'object' || !p.id || !doc) return null;
      const card = doc.createElement('div');
      card.className = 'plugin-card';
      card.dataset.pluginId = String(p.id);

      const head = doc.createElement('div');
      head.className = 'plugin-card-head';

      const meta = doc.createElement('div');
      meta.className = 'plugin-meta';
      const titleRow = doc.createElement('div');
      titleRow.className = 'plugin-title-row';
      const nameEl = doc.createElement('span');
      nameEl.className = 'plugin-name';
      nameEl.textContent = String(p.name || p.id);
      const verEl = doc.createElement('span');
      verEl.className = 'plugin-ver';
      verEl.textContent = `v${p.version || '1.0.0'}`;
      titleRow.appendChild(nameEl);
      titleRow.appendChild(verEl);

      const errText = typeof p.error === 'string' ? p.error.trim() : '';
      if (errText) {
        const errPill = doc.createElement('span');
        errPill.className = 'update-pill is-err';
        errPill.textContent = t('control.plugins.errorBadge');
        titleRow.appendChild(errPill);
      }

      const descEl = doc.createElement('div');
      descEl.className = 'plugin-desc';
      descEl.textContent = String(p.description || '');
      meta.appendChild(titleRow);
      meta.appendChild(descEl);

      const swLabel = doc.createElement('label');
      swLabel.className = 'switch';
      const swInput = doc.createElement('input');
      swInput.type = 'checkbox';
      swInput.checked = Boolean(p.enabled);
      const swTrack = doc.createElement('span');
      swTrack.className = 'switch-track';
      swLabel.appendChild(swInput);
      swLabel.appendChild(swTrack);

      let toggling = false;
      swInput.addEventListener('change', async () => {
        if (!api || !api.togglePlugin || toggling) return;
        toggling = true;
        const desired = swInput.checked;
        swInput.disabled = true;
        try {
          const res = await api.togglePlugin(p.id, desired);
          if (res && res.ok) {
            dirtyPluginIds.delete(p.id);
            if (res.data) applyState(res.data, false, false, { targetPluginId: p.id });
            const updated =
              res.data && Array.isArray(res.data.plugins)
                ? res.data.plugins.find((item) => item && item.id === p.id)
                : null;
            if (desired && updated && updated.error) {
              showToast(t('control.toast.pluginError', { name: p.name, error: updated.error }));
            } else {
              showToast(
                desired
                  ? t('control.toast.pluginEnabled', { name: p.name })
                  : t('control.toast.pluginDisabled', { name: p.name })
              );
            }
          } else {
            swInput.checked = !desired;
            showToast((res && res.error) || t('control.toast.pluginToggleFailed'));
          }
        } catch (err) {
          swInput.checked = !desired;
          showToast((err && err.message) || t('control.toast.pluginToggleFailed'));
        } finally {
          toggling = false;
          swInput.disabled = false;
        }
      });

      head.appendChild(meta);
      head.appendChild(swLabel);
      card.appendChild(head);

      if (errText) {
        const errBanner = doc.createElement('div');
        errBanner.className = 'warn-banner is-visible';
        const errSpan = doc.createElement('span');
        errSpan.textContent = t('control.plugins.errorBanner', { error: errText });
        errBanner.appendChild(errSpan);
        card.appendChild(errBanner);
      }

      const safeSchema = Array.isArray(p.settingsSchema)
        ? p.settingsSchema.filter((f) => f && typeof f === 'object' && typeof f.key === 'string' && f.key.trim())
        : [];

      if (p.enabled && safeSchema.length > 0) {
        const cfgBox = doc.createElement('div');
        cfgBox.className = 'plugin-cfg-box';
        const fieldRefs = {};

        safeSchema.forEach((field) => {
          const row = doc.createElement('div');
          row.className = 'plugin-cfg-row';
          const fieldId = `plugin-field-${++pluginFieldSeq}`;
          const lbl = doc.createElement('label');
          lbl.htmlFor = fieldId;
          lbl.textContent = String(field.label || field.key);
          const fType = typeof field.type === 'string' ? field.type.toLowerCase() : 'text';
          const cfgVal = p.config && typeof p.config === 'object' ? p.config[field.key] : undefined;
          const resolvedVal =
            cfgVal !== undefined && cfgVal !== null
              ? cfgVal
              : field.default !== undefined && field.default !== null
                ? field.default
                : '';

          let inp;
          let controlNode;
          if (fType === 'date') {
            const dateField = createPluginDateField(resolvedVal, field.placeholder);
            inp = dateField.input;
            controlNode = dateField.wrap;
          } else {
            inp = doc.createElement(fType === 'textarea' ? 'textarea' : 'input');
            if (fType !== 'textarea') {
              inp.type = ['number', 'url', 'text'].includes(fType) ? fType : 'text';
            }
            if (typeof field.placeholder === 'string' && field.placeholder) {
              inp.placeholder = field.placeholder;
            }
            inp.value = String(resolvedVal);
            controlNode = inp;
          }

          inp.id = fieldId;
          inp.addEventListener('input', () => dirtyPluginIds.add(p.id));
          inp.addEventListener('change', () => dirtyPluginIds.add(p.id));
          fieldRefs[field.key] = inp;
          row.appendChild(lbl);
          row.appendChild(controlNode);
          cfgBox.appendChild(row);
        });

        const foot = doc.createElement('div');
        foot.className = 'plugin-cfg-foot';
        const saveBtn = doc.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-primary btn-mini';
        saveBtn.textContent = t('control.plugins.btnApplyConfig');
        let savingCfg = false;
        saveBtn.addEventListener('click', async () => {
          if (!api || !api.savePluginConfig || savingCfg) return;
          savingCfg = true;
          saveBtn.disabled = true;
          const nextCfg = {};
          for (const [k, el] of Object.entries(fieldRefs)) nextCfg[k] = el.value;
          try {
            const res = await api.savePluginConfig(p.id, nextCfg);
            if (res && res.ok) {
              dirtyPluginIds.delete(p.id);
              if (res.data) applyState(res.data, false, false, { targetPluginId: p.id });
              const updated =
                res.data && Array.isArray(res.data.plugins)
                  ? res.data.plugins.find((item) => item && item.id === p.id)
                  : null;
              if (updated && updated.error) {
                showToast(t('control.toast.pluginConfigApplyError', { name: p.name, error: updated.error }));
              } else {
                showToast(t('control.toast.pluginConfigSaved', { name: p.name }));
              }
            } else {
              dirtyPluginIds.add(p.id);
              showToast((res && res.error) || t('control.toast.pluginConfigSaveFailed'));
            }
          } catch (err) {
            dirtyPluginIds.add(p.id);
            showToast((err && err.message) || t('control.toast.pluginConfigSaveFailed'));
          } finally {
            savingCfg = false;
            saveBtn.disabled = false;
          }
        });
        foot.appendChild(saveBtn);
        cfgBox.appendChild(foot);
        card.appendChild(cfgBox);
      }

      return card;
    }

    function render(plugins, force = false, targetPluginId = '') {
      if (!pluginList || !doc) return;
      const list = Array.isArray(plugins) ? plugins.filter((p) => p && typeof p === 'object' && p.id) : [];

      if (list.length === 0) {
        datePicker.close(false);
        renderedPluginSigs.clear();
        dirtyPluginIds.clear();
        pluginList.textContent = '';
        const empty = doc.createElement('div');
        empty.className = 'plugin-card';
        empty.dataset.pluginEmpty = '1';
        empty.textContent = t('control.plugins.empty');
        pluginList.appendChild(empty);
        return;
      }

      if (force) {
        datePicker.close(false);
      }

      const existingCards = new Map();
      for (const child of Array.from(pluginList.children)) {
        const pid = child && child.dataset ? child.dataset.pluginId : '';
        if (pid) existingCards.set(pid, child);
        else child.remove();
      }

      const nextIds = new Set(list.map((p) => String(p.id)));
      for (const [pid, cardEl] of existingCards.entries()) {
        if (!nextIds.has(pid)) {
          if (datePicker.isAttachedTo(cardEl)) datePicker.close(false);
          cardEl.remove();
          existingCards.delete(pid);
          renderedPluginSigs.delete(pid);
          dirtyPluginIds.delete(pid);
        }
      }

      const locale = i18n && typeof i18n.getLocale === 'function' ? i18n.getLocale() : 'zh-HK';
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const pid = String(p.id);
        const nextSig = computePluginCardSig(p, locale);
        const existingCard = existingCards.get(pid) || null;
        const isTarget = Boolean(targetPluginId && pid === targetPluginId);
        const isProtected =
          !force &&
          !isTarget &&
          Boolean(existingCard) &&
          (dirtyPluginIds.has(pid) ||
            datePicker.isAttachedTo(existingCard) ||
            Boolean(doc.activeElement && existingCard.contains(doc.activeElement)));

        if (existingCard) {
          if (isProtected) {
            continue;
          }
          if (!force && renderedPluginSigs.get(pid) === nextSig) {
            const desiredAt = pluginList.children[i] || null;
            if (desiredAt !== existingCard) {
              pluginList.insertBefore(existingCard, desiredAt);
            }
            continue;
          }
          if (datePicker.isAttachedTo(existingCard)) datePicker.close(false);
          const replacement = buildPluginCard(p);
          if (replacement) {
            existingCard.replaceWith(replacement);
            const desiredAt = pluginList.children[i] || null;
            if (desiredAt !== replacement) {
              pluginList.insertBefore(replacement, desiredAt);
            }
            existingCards.set(pid, replacement);
            renderedPluginSigs.set(pid, nextSig);
          }
        } else {
          const card = buildPluginCard(p);
          if (card) {
            const refNode = pluginList.children[i] || null;
            pluginList.insertBefore(card, refNode);
            existingCards.set(pid, card);
            renderedPluginSigs.set(pid, nextSig);
          }
        }
      }
    }

    return {
      render,
      clearDirtyIds: () => dirtyPluginIds.clear(),
      refreshDatePickerLocale: () => datePicker.refreshLocale(),
      closeDatePicker: (restoreFocus) => datePicker.close(restoreFocus),
    };
  }

  return {
    computePluginCardSig,
    createPluginsPanel,
  };
});
