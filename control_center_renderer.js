(() => {
  'use strict';

  const api = window.controlAPI;
  const i18n = window.ChibiI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : String(key || ''));
  const root = document.documentElement;

  const navItems = Array.from(document.querySelectorAll('.nav-item'));
  const pages = {
    appearance: document.getElementById('page-appearance'),
    ai: document.getElementById('page-ai'),
    widgets: document.getElementById('page-widgets'),
    characters: document.getElementById('page-characters'),
    plugins: document.getElementById('page-plugins'),
    system: document.getElementById('page-system'),
  };

  const themeCards = Array.from(document.querySelectorAll('.theme-card'));
  const pvCustomCard = document.getElementById('pv-custom-card');
  const customPanel = document.getElementById('custom-panel');
  const rgbTargetBtns = Array.from(document.querySelectorAll('.rgb-target-btn'));
  const dotBg = document.getElementById('dot-bg');
  const dotAccent = document.getElementById('dot-accent');
  const dotText = document.getElementById('dot-text');
  const rgbCurDot = document.getElementById('rgb-cur-dot');
  const rgbHexVal = document.getElementById('rgb-hex-val');
  const rgbTextAuto = document.getElementById('rgb-text-auto');
  const customResetBtn = document.getElementById('custom-reset');
  const rgbRRange = document.getElementById('rgb-r-range');
  const rgbGRange = document.getElementById('rgb-g-range');
  const rgbBRange = document.getElementById('rgb-b-range');
  const rgbRNum = document.getElementById('rgb-r-num');
  const rgbGNum = document.getElementById('rgb-g-num');
  const rgbBNum = document.getElementById('rgb-b-num');
  const segSize = document.getElementById('seg-size');
  const segPosture = document.getElementById('seg-posture');
  const btnPostureSit = document.getElementById('btn-posture-sit');
  const segMode = document.getElementById('seg-mode');
  const selLanguage = document.getElementById('sel-language');
  const selDisplay = document.getElementById('sel-display');
  const swSfx = document.getElementById('sw-sfx');

  const swMusic = document.getElementById('sw-music');
  const swLyrics = document.getElementById('sw-lyrics');
  const swDesktopLyrics = document.getElementById('sw-desktop-lyrics');
  const desktopLyricsOpts = document.getElementById('desktop-lyrics-opts');
  const swDlLock = document.getElementById('sw-dl-lock');
  const segDlSize = document.getElementById('seg-dl-size');
  const segDlStyle = document.getElementById('seg-dl-style');
  const segDlLines = document.getElementById('seg-dl-lines');
  const segDlColor = document.getElementById('seg-dl-color');
  const rngDlOpacity = document.getElementById('rng-dl-opacity');
  const valDlOpacity = document.getElementById('val-dl-opacity');
  const swDlKeepHide = document.getElementById('sw-dl-keep-hide');
  const btnDlResetPos = document.getElementById('btn-dl-reset-pos');
  const swBeat = document.getElementById('sw-beat');
  const swSedentary = document.getElementById('sw-sedentary');
  const swFsHide = document.getElementById('sw-fs-hide');
  const swEcoFps = document.getElementById('sw-eco-fps');
  const btnPomoToggle = document.getElementById('btn-pomo-toggle');

  const charGrid = document.getElementById('char-grid');
  const btnRestoreDefault = document.getElementById('btn-restore-default');
  const chibipackDropzone = document.getElementById('chibipack-dropzone');
  const btnInstallChibiPack = document.getElementById('btn-install-chibipack');
  const segSingleMotion = document.getElementById('seg-single-motion');
  const singleMotionDesc = document.getElementById('single-motion-desc');
  const dlgDrawer = document.getElementById('dlg-drawer');
  const dlgTitle = document.getElementById('dlg-title');
  const dlgClose = document.getElementById('dlg-close');
  const dlgSave = document.getElementById('dlg-save');
  const dlgEnHourly = document.getElementById('dlg-en-hourly');
  const dlgEnHeadpat = document.getElementById('dlg-en-headpat');
  const dlgEnCheek = document.getElementById('dlg-en-cheek');
  const dlgEnHolidays = document.getElementById('dlg-en-holidays');
  const dlgHeadpat = document.getElementById('dlg-headpat');
  const dlgCheek = document.getElementById('dlg-cheek');
  const dlgMorning = document.getElementById('dlg-morning');
  const dlgEvening = document.getElementById('dlg-evening');
  const pluginList = document.getElementById('plugin-list');
  const mainPane = document.querySelector('.main-pane');
  const datePopoverEl = document.getElementById('date-popover');

  const swAutolaunch = document.getElementById('sw-autolaunch');
  const swLock = document.getElementById('sw-lock');
  const swHidden = document.getElementById('sw-hidden');
  const swAutoUpdate = document.getElementById('sw-auto-update');
  const rowDesktopShortcut = document.getElementById('row-desktop-shortcut');
  const shortcutConflictWarn = document.getElementById('shortcut-conflict-warn');
  const btnShortcutsReset = document.getElementById('btn-shortcuts-reset');
  const kbdItems = Array.from(document.querySelectorAll('.kbd-item[data-shortcut-accel]'));
  const diagCard = document.getElementById('diag-card');
  const diagPill = document.getElementById('diag-pill');
  const diagMeta = document.getElementById('diag-meta');
  const btnDiagRecord = document.getElementById('btn-diag-record');
  const btnDiagCopy = document.getElementById('btn-diag-copy');
  const navSystemBtn = navItems.find((b) => b.dataset.tab === 'system');
  const updateCard = document.getElementById('update-card');
  const updTitle = document.getElementById('upd-title');
  const updPill = document.getElementById('upd-pill');
  const updSub = document.getElementById('upd-sub');
  const updNotes = document.getElementById('upd-notes');
  const updMeta = document.getElementById('upd-meta');
  const btnUpdCheck = document.getElementById('btn-upd-check');
  const btnUpdAction = document.getElementById('btn-upd-action');
  const btnUpdRelease = document.getElementById('btn-upd-release');

  const petStatusDot = document.getElementById('pet-status-dot');
  const petStatusText = document.getElementById('pet-status-text');
  const ccPaletteKbd = document.getElementById('cc-palette-kbd');
  const btnOpenPalette = document.getElementById('btn-open-palette');
  const toastBar = document.getElementById('toast-bar');

  // AI form controls
  const aiProvider = document.getElementById('ai-provider');
  const aiBaseUrl = document.getElementById('ai-baseurl');
  const aiApiKey = document.getElementById('ai-apikey');
  const aiKeyEye = document.getElementById('ai-key-eye');
  const aiKeyPaste = document.getElementById('ai-key-paste');
  const aiKeyStatus = document.getElementById('ai-key-status');
  const aiSecWarn = document.getElementById('ai-sec-warn');
  const aiReencrypt = document.getElementById('ai-reencrypt');
  const aiModel = document.getElementById('ai-model');
  const aiFetchModels = document.getElementById('ai-fetch-models');
  const aiTestConn = document.getElementById('ai-test-conn');
  const aiModelChips = document.getElementById('ai-model-chips');
  const aiPersona = document.getElementById('ai-persona');
  const aiPersonaCount = document.getElementById('ai-persona-count');
  const swAiCtx = document.getElementById('sw-ai-ctx');
  const swAiTools = document.getElementById('sw-ai-tools');
  const swAiSys = document.getElementById('sw-ai-sys');
  const aiSaveBtn = document.getElementById('ai-save-btn');
  const aiStatusMsg = document.getElementById('ai-status-msg');

  const aiSettingsShared = window.ChibiAiSettings;

  function getProviders() {
    return aiSettingsShared.getProviderPresetsSafe(window.ChibiPresets, i18n);
  }

  function getPersonas() {
    return aiSettingsShared.getPersonaPresetsSafe(window.ChibiPresets, i18n);
  }

  function syncPresetUiLabels() {
    aiSettingsShared.syncProviderSelectLabels(aiProvider, window.ChibiPresets, i18n);
    const personas = getPersonas();
    document.querySelectorAll('[data-persona]').forEach((chip) => {
      const key = chip.dataset.persona;
      if (key === 'clear') {
        chip.textContent = t('control.ai.personaReset');
        if (personas.lively && personas.lively.label) {
          chip.title = personas.lively.label;
        }
      } else if (personas[key]) {
        if (personas[key].label) chip.textContent = personas[key].label;
        if (personas[key].text) chip.title = personas[key].text;
      }
    });
    const matched = aiSettingsShared.syncBuiltInPersonaInput(aiPersona, aiPersonaCount, {
      dirty: aiDirty,
      presetsMod: window.ChibiPresets,
      i18n,
      maxLen: 4000,
    });
    if (matched) currentPersonaPreset = matched;
  }

  let editingDialogueCharId = '';
  let editingDialogueCache = null;
  let editingDialogueLocale = '';
  let dlgDirty = false;
  let dlgLoadSeq = 0;
  let dlgSaving = false;

  let latestData = null;
  let latestUpdateState = null;
  let aiDirty = false;
  let aiStatusState = null; // { key, vars, raw, cls }
  let currentPersonaPreset = 'custom';
  let modelsReqSeq = 0;
  let testConnReqSeq = 0;
  let langReqSeq = 0;
  let pendingLangReqCount = 0;
  let toastTimer = null;
  let customColorDraft = window.ChibiTheme ? { ...window.ChibiTheme.DEFAULT_CUSTOM } : { bg: '#F6F8F7', accent: '#0F766E', text: '' };
  let activeRgbTarget = 'bg'; // 'bg' | 'accent' | 'text'
  let customSyncTimer = null;
  let isDraggingRgbRange = false;
  let isFocusedRgbNum = false;
  const isEditingCustomRgb = () => isDraggingRgbRange || isFocusedRgbNum;
  let statePatchSeq = 0;
  let pendingPatchCount = 0;

  let lastDisplaysListSig = '';
  let lastCharsSig = '';

  let installingPack = false;
  let exportingPack = false;
  let deletingChar = false;
  let switchingChar = false;
  let pomoPending = false;
  let checkingUpdates = false;
  let actioningUpdate = false;

  function updateCustomPreviewSwatch(cfg) {
    if (!pvCustomCard || !window.ChibiTheme) return;
    const vars = window.ChibiTheme.computeCustomVars(cfg);
    pvCustomCard.style.setProperty('--pv-bg', vars['--bg']);
    pvCustomCard.style.setProperty('--pv-bar', vars['--bar-bg']);
    pvCustomCard.style.setProperty('--pv-side', vars['--sidebar-bg']);
    pvCustomCard.style.setProperty('--pv-accent', vars['--accent']);
    pvCustomCard.style.setProperty('--pv-ink', vars['--ink-muted']);
    pvCustomCard.style.setProperty('--pv-box', vars['--input-bg']);
  }

  function getActiveTargetHex(cfg) {
    if (activeRgbTarget === 'accent') return cfg.accent;
    if (activeRgbTarget === 'text') {
      if (cfg.text) return cfg.text;
      if (window.ChibiTheme) return window.ChibiTheme.computeCustomVars(cfg)['--ink'];
      return '#181A1F';
    }
    return cfg.bg;
  }

  function updateSliderGradients(r100, g100, b100) {
    const r = Math.round((r100 / 100) * 255);
    const g = Math.round((g100 / 100) * 255);
    const b = Math.round((b100 / 100) * 255);
    if (rgbRRange) rgbRRange.style.background = `linear-gradient(90deg, rgb(0,${g},${b}), rgb(255,${g},${b}))`;
    if (rgbGRange) rgbGRange.style.background = `linear-gradient(90deg, rgb(${r},0,${b}), rgb(${r},255,${b}))`;
    if (rgbBRange) rgbBRange.style.background = `linear-gradient(90deg, rgb(${r},${g},0), rgb(${r},${g},255))`;
  }

  function syncCustomPickers(cfg) {
    const clean = window.ChibiTheme ? window.ChibiTheme.sanitizeCustomTheme(cfg) : cfg;
    customColorDraft = { ...clean };
    const vars = window.ChibiTheme ? window.ChibiTheme.computeCustomVars(clean) : { '--ink': '#181A1F' };
    const resolvedText = clean.text || vars['--ink'];

    if (dotBg) dotBg.style.background = clean.bg;
    if (dotAccent) dotAccent.style.background = clean.accent;
    if (dotText) dotText.style.background = resolvedText;

    rgbTargetBtns.forEach((b) => {
      b.classList.toggle('is-active', b.dataset.rgbTarget === activeRgbTarget);
    });

    const curHex = getActiveTargetHex(clean);
    const [r100, g100, b100] = window.ChibiTheme ? window.ChibiTheme.hexToRgb100(curHex) : [96, 97, 97];
    if (rgbRRange) rgbRRange.value = String(r100);
    if (rgbGRange) rgbGRange.value = String(g100);
    if (rgbBRange) rgbBRange.value = String(b100);
    if (rgbRNum) rgbRNum.value = String(r100);
    if (rgbGNum) rgbGNum.value = String(g100);
    if (rgbBNum) rgbBNum.value = String(b100);
    if (rgbCurDot) rgbCurDot.style.background = curHex;
    if (rgbHexVal) rgbHexVal.textContent = curHex;
    if (rgbTextAuto) {
      rgbTextAuto.classList.toggle('is-shown', activeRgbTarget === 'text');
      rgbTextAuto.classList.toggle('is-active', !clean.text);
    }
    updateSliderGradients(r100, g100, b100);
    updateCustomPreviewSwatch(clean);
  }

  function applyRgb100Change(r100, g100, b100) {
    if (!window.ChibiTheme) return;
    const clamp100 = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
    const r = clamp100(r100);
    const g = clamp100(g100);
    const b = clamp100(b100);
    const hex = window.ChibiTheme.rgb100ToHex(r, g, b);
    customColorDraft = { ...customColorDraft, [activeRgbTarget]: hex };
    syncCustomPickers(customColorDraft);
    scheduleCustomSync();
  }

  function cancelPendingCustomSync() {
    if (customSyncTimer) {
      clearTimeout(customSyncTimer);
      customSyncTimer = null;
    }
  }

  function scheduleCustomSync() {
    updateCustomPreviewSwatch(customColorDraft);
    syncControlTheme('custom', customColorDraft);
    cancelPendingCustomSync();
    const snapshot = { ...customColorDraft };
    customSyncTimer = setTimeout(() => {
      customSyncTimer = null;
      patchState({ uiTheme: 'custom', customTheme: snapshot });
    }, 55);
  }

  function showToast(msg, durationMs = 2200) {
    if (!msg) return;
    toastBar.textContent = msg;
    toastBar.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBar.classList.remove('is-visible');
      toastTimer = null;
    }, durationMs);
  }

  function setTab(tab) {
    if (pluginsPanel) pluginsPanel.closeDatePicker(false);
    if (shortcutsPanel && shortcutsPanel.isRecording()) shortcutsPanel.cancelRecording(true);
    const key = pages[tab] ? tab : 'appearance';
    navItems.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === key));
    Object.entries(pages).forEach(([k, el]) => {
      if (el) el.classList.toggle('is-active', k === key);
    });
  }

  function syncControlTheme(theme, customCfg) {
    const cfg = customCfg || customColorDraft;
    window.ChibiTheme.applyPayload(root, theme, cfg);
    themeCards.forEach((card) => {
      card.classList.toggle('is-selected', card.dataset.themePick === root.dataset.theme);
    });
    if (customPanel) {
      customPanel.classList.toggle('is-visible', root.dataset.theme === 'custom');
    }
    updateCustomPreviewSwatch(cfg);
  }

  function syncSeg(groupEl, val) {
    if (!groupEl) return;
    groupEl.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.val === val);
    });
  }

  function buildCharacterBadges(ch) {
    const cap = ch && ch.capabilities && typeof ch.capabilities === 'object' ? ch.capabilities : {};
    const canSit = Boolean(ch && (ch.canSit || cap.sitting));
    const hasEye = Boolean(cap.eyeTracking);
    const hasCheek = Boolean(cap.cheekPinch);
    const hasMultiExpr = Boolean(cap.multiExpression || cap.blink || cap.happy);
    const hasExtraPoses = Boolean(cap.extraPoses);
    const hasLayered = Boolean(cap.layered);
    const poseCount = typeof ch.poseCount === 'number' && ch.poseCount > 0 ? ch.poseCount : 1;

    const badges = [];
    if (ch.id === 'mask_girl' || ch.rigProfile === 'mask_girl_full' || ch.rigProfile === 'precision_9pose') {
      badges.push({ text: t('control.characters.tagDefault'), kind: 'primary' });
    } else if (ch.rigProfile === 'parametric_9pose') {
      badges.push({ text: t('control.characters.tagParametric'), kind: 'primary' });
    } else if (ch.rigProfile === 'custom_calibrated') {
      if (hasEye) {
        badges.push({ text: t('control.characters.tagCalibrated'), kind: 'calibrated' });
      } else if (hasCheek) {
        badges.push({ text: t('control.characters.tagCheekPinch'), kind: 'calibrated' });
      } else {
        badges.push({ text: t('control.characters.tagCalibrated'), kind: 'calibrated' });
      }
    } else if (poseCount > 1 || hasExtraPoses || hasMultiExpr || canSit) {
      badges.push({ text: t('control.characters.tagMultiPose'), kind: 'cap' });
    } else {
      badges.push({ text: t('control.characters.tagStandard'), kind: 'clean' });
    }

    if (canSit) {
      badges.push({ text: t('control.characters.tagCanSit'), kind: 'cap' });
    }
    if (hasMultiExpr) {
      badges.push({ text: t('control.characters.tagMultiExpr'), kind: 'cap' });
    }
    if (hasCheek && ch.rigProfile === 'custom_calibrated' && hasEye) {
      badges.push({ text: t('control.characters.tagCheekPinch'), kind: 'cap' });
    }
    if (hasLayered) {
      badges.push({ text: t('control.characters.tagLayered'), kind: 'cap' });
    }
    return badges;
  }

  function renderCharacters(characters, activeId) {
    const list = Array.isArray(characters) ? characters : [];
    const nextSig = JSON.stringify({
      activeId: activeId || '',
      items: list.map((ch) => {
        const cap = (ch && ch.capabilities) || {};
        return [
          ch.id,
          ch.name,
          ch.rigProfile || 'generic',
          Boolean(ch.canSit || cap.sitting),
          typeof ch.poseCount === 'number' ? ch.poseCount : null,
          Boolean(cap.eyeTracking),
          Boolean(cap.cheekPinch),
          Boolean(cap.multiExpression),
          Boolean(cap.extraPoses),
          Boolean(cap.layered),
          ch.thumb ? ch.thumb.length : 0,
          ch.thumb ? ch.thumb.slice(-24) : '',
        ];
      }),
    });
    const hasDefaultPack = list.some((ch) => ch.id === 'mask_girl');
    if (btnRestoreDefault) {
      btnRestoreDefault.hidden = !hasDefaultPack;
      btnRestoreDefault.disabled = !hasDefaultPack || activeId === 'mask_girl' || switchingChar;
    }
    if (nextSig === lastCharsSig) return;
    lastCharsSig = nextSig;

    charGrid.textContent = '';
    list.forEach((ch) => {
      const card = document.createElement('div');
      card.className = 'char-card' + (ch.id === activeId ? ' is-active' : '');

      const img = document.createElement('img');
      img.className = 'char-thumb';
      img.alt = ch.name || ch.id;
      if (ch.thumb) img.src = ch.thumb;

      const meta = document.createElement('div');
      meta.className = 'char-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'char-name';
      nameEl.textContent = ch.name || ch.id;
      nameEl.title = ch.name || ch.id;
      const badgesWrap = document.createElement('div');
      badgesWrap.className = 'char-badges';
      const badges = buildCharacterBadges(ch);
      badges.forEach((b) => {
        const span = document.createElement('span');
        span.className = `char-badge is-${b.kind}`;
        span.textContent = b.text;
        badgesWrap.appendChild(span);
      });
      badgesWrap.title = badges.map((b) => b.text).join(' · ');
      meta.appendChild(nameEl);
      meta.appendChild(badgesWrap);

      card.appendChild(img);
      card.appendChild(meta);

      const actionsWrap = document.createElement('div');
      actionsWrap.className = 'char-card-actions';

      const btnDlg = document.createElement('button');
      btnDlg.className = 'btn btn-mini';
      btnDlg.type = 'button';
      btnDlg.textContent = t('control.characters.btnDialogues');
      btnDlg.setAttribute('title', t('control.characters.btnDialoguesTitle'));
      btnDlg.addEventListener('click', () => openDialogueDrawer(ch.id));
      actionsWrap.appendChild(btnDlg);

      const btnExp = document.createElement('button');
      btnExp.className = 'btn btn-mini';
      btnExp.type = 'button';
      btnExp.textContent = t('control.characters.btnExport');
      btnExp.setAttribute('title', t('control.characters.btnExportTitle'));
      btnExp.addEventListener('click', async () => {
        if (!api || !api.exportChibiPack || exportingPack) return;
        exportingPack = true;
        btnExp.disabled = true;
        try {
          const res = await api.exportChibiPack(ch.id);
          if (res && res.ok) {
            showToast(t('control.toast.exportSuccess', { kb: Math.round(res.sizeBytes / 1024) }));
          } else if (res && !res.canceled) {
            showToast((res && res.error) || t('control.toast.exportFailed'));
          }
        } catch (err) {
          showToast((err && err.message) || t('control.toast.exportFailed'));
        } finally {
          exportingPack = false;
          btnExp.disabled = false;
        }
      });
      actionsWrap.appendChild(btnExp);

      const isProtectedDefault = String(ch.id || '').toLowerCase() === 'mask_girl';
      if (!isProtectedDefault) {
        const btnDel = document.createElement('button');
        btnDel.className = 'btn btn-mini btn-mini-danger';
        btnDel.type = 'button';
        btnDel.textContent = t('control.characters.btnDelete');
        btnDel.setAttribute('title', t('control.characters.btnDeleteTitle'));
        btnDel.addEventListener('click', async () => {
          if (!api || !api.deleteCharacter || deletingChar || installingPack) return;
          deletingChar = true;
          btnDel.disabled = true;
          try {
            const res = await api.deleteCharacter(ch.id);
            if (res && res.ok) {
              if (editingDialogueCharId === ch.id && dlgDrawer) {
                dlgDrawer.classList.remove('is-open');
                editingDialogueCharId = '';
                editingDialogueCache = null;
                dlgDirty = false;
              }
              if (res.data) applyState(res.data, false);
              showToast(t('control.toast.charDeleted', { name: res.name || ch.name || ch.id }));
            } else if (res && !res.canceled) {
              showToast((res && res.error) || t('control.toast.charDeleteFailed'));
            }
          } catch (err) {
            showToast((err && err.message) || t('control.toast.charDeleteFailed'));
          } finally {
            deletingChar = false;
            btnDel.disabled = false;
          }
        });
        actionsWrap.appendChild(btnDel);
      }

      if (ch.id === activeId) {
        const badge = document.createElement('span');
        badge.className = 'badge-active';
        badge.textContent = t('control.characters.badgeActive');
        actionsWrap.appendChild(badge);
      } else {
        const btn = document.createElement('button');
        btn.className = 'btn btn-mini';
        btn.type = 'button';
        btn.textContent = t('control.characters.btnSwitch');
        btn.addEventListener('click', async () => {
          if (!api || switchingChar) return;
          switchingChar = true;
          btn.disabled = true;
          try {
            const res = await api.runAction({ action: 'switch-char', id: ch.id });
            if (res && res.ok) {
              if (res.data) applyState(res.data, false);
              showToast(t('control.toast.charSwitched', { name: ch.name }));
            } else {
              showToast((res && (res.error || res.message)) || t('control.toast.charSwitchFailed'));
            }
          } catch (err) {
            showToast((err && err.message) || t('control.toast.charSwitchFailed'));
          } finally {
            switchingChar = false;
            btn.disabled = false;
            if (btnRestoreDefault && latestData && latestData.state) {
              const hasDef = Array.isArray(latestData.characters) && latestData.characters.some((c) => c.id === 'mask_girl');
              btnRestoreDefault.hidden = !hasDef;
              btnRestoreDefault.disabled = !hasDef || latestData.state.characterId === 'mask_girl';
            }
          }
        });
        actionsWrap.appendChild(btn);
      }
      card.appendChild(actionsWrap);
      charGrid.appendChild(card);
    });
  }

  function getActiveDialogueLocale() {
    if (window.ChibiPresets && typeof window.ChibiPresets.normalizePresetLocale === 'function') {
      return window.ChibiPresets.normalizePresetLocale(i18n);
    }
    const raw = i18n && typeof i18n.getLocale === 'function' ? i18n.getLocale() : 'zh-HK';
    return raw === 'zh-CN' || raw === 'en' ? raw : 'zh-HK';
  }

  function fillDialogueForm(dialogues) {
    if (!dialogues) return;
    dlgEnHourly.checked = Boolean(dialogues.enableHourly);
    dlgEnHeadpat.checked = Boolean(dialogues.enableHeadpat);
    dlgEnCheek.checked = Boolean(dialogues.enableCheekPinch);
    dlgEnHolidays.checked = Boolean(dialogues.enableHolidays);
    dlgHeadpat.value = (dialogues.headpat || []).join('\n');
    dlgCheek.value = (dialogues.cheekPinch || []).join('\n');
    dlgMorning.value = ((dialogues.hourly && dialogues.hourly.morning) || []).join('\n');
    dlgEvening.value = ((dialogues.hourly && dialogues.hourly.lateNight) || []).join('\n');
  }

  async function openDialogueDrawer(charId) {
    if (!api || !api.getDialogues || !dlgDrawer) return;
    const mySeq = ++dlgLoadSeq;
    try {
      const res = await api.getDialogues(charId);
      if (mySeq !== dlgLoadSeq) return;
      if (!res || !res.ok || !res.dialogues) {
        showToast((res && res.error) || t('control.toast.dialoguesLoadFailed'));
        return;
      }
      editingDialogueCharId = charId;
      editingDialogueCache = res.dialogues;
      editingDialogueLocale = getActiveDialogueLocale();
      dlgDirty = false;
      dlgTitle.textContent = t('control.characters.dlgTitleFor', { name: res.name || charId });
      fillDialogueForm(res.dialogues);
      dlgDrawer.classList.add('is-open');
    } catch (err) {
      if (mySeq === dlgLoadSeq) {
        showToast((err && err.message) || t('control.toast.dialoguesLoadFailed'));
      }
    }
  }

  // =========================================================================
  // Extracted Panel Controllers (src/renderer/control_center/*)
  // =========================================================================
  const pluginsPanel = window.ChibiCcPlugins.createPluginsPanel({
    api,
    i18n,
    t,
    showToast,
    applyState: (...args) => applyState(...args),
    pluginList,
    datePopoverEl,
    mainPane,
    datePickerApi: window.ChibiDatePicker,
  });

  const shortcutsPanel = window.ChibiCcShortcuts.createShortcutsPanel({
    api,
    t,
    showToast,
    applyState: (...args) => applyState(...args),
    getLatestData: () => latestData,
    kbdItems,
    shortcutConflictWarn,
    btnShortcutsReset,
  });

  const diagnosticsPanel = window.ChibiCcDiagnostics.createDiagnosticsPanel({
    api,
    t,
    showToast,
    applyState: (...args) => applyState(...args),
    getLatestData: () => latestData,
    diagCard,
    diagPill,
    diagMeta,
    btnDiagRecord,
    btnDiagCopy,
  });

  function getLocalizedEncryptionLabel() {
    const platObj = latestData && latestData.platform;
    if (platObj && typeof platObj.keyEncryptionLabel === 'string' && platObj.keyEncryptionLabel.trim()) {
      return platObj.keyEncryptionLabel.trim();
    }
    const plat = platObj && platObj.name;
    if (plat === 'win32') return t('platform.keyEncryptionWin32');
    if (plat === 'darwin') return t('platform.keyEncryptionDarwin');
    return t('platform.keyEncryptionFallback');
  }

  function syncAiKeyHints(cfg) {
    if (!cfg) return;
    const masked = cfg.maskedApiKey || cfg.apiKeyMasked || '****';
    aiApiKey.setAttribute(
      'placeholder',
      cfg.hasApiKey
        ? t('control.ai.apiKeyPlaceholderSaved', { masked })
        : t('control.ai.apiKeyPlaceholderNew')
    );

    const mode = cfg.keyStorageState || cfg.keyStorageMode || 'none';
    if (mode === 'decrypt_failed') {
      aiKeyStatus.textContent = t('control.ai.keyStatusDecryptFailed');
      aiSecWarn.classList.add('is-visible');
    } else if (mode === 'session_only' || mode === 'legacy_b64') {
      aiKeyStatus.textContent =
        mode === 'legacy_b64'
          ? t('control.ai.keyStatusLegacyB64')
          : t('control.ai.keyStatusSessionOnly');
      aiSecWarn.classList.add('is-visible');
    } else if (cfg.hasApiKey) {
      aiKeyStatus.textContent = getLocalizedEncryptionLabel();
      aiSecWarn.classList.remove('is-visible');
    } else {
      aiKeyStatus.textContent = t('control.ai.keyStatusNone');
      aiSecWarn.classList.remove('is-visible');
    }
  }

  function applyAiConfig(cfg) {
    if (!cfg) return;
    aiProvider.value = cfg.provider || 'gemini';
    aiBaseUrl.value = cfg.baseUrl || '';
    aiModel.value = cfg.model || '';
    aiApiKey.value = '';
    aiApiKey.type = 'password';
    if (aiKeyEye) aiKeyEye.textContent = t('control.ai.keyShow');
    syncAiKeyHints(cfg);

    currentPersonaPreset = cfg.personaPreset || 'custom';
    const personas = getPersonas();
    const matchedBuiltIn =
      window.ChibiPresets && typeof window.ChibiPresets.matchBuiltInPersonaPreset === 'function'
        ? window.ChibiPresets.matchBuiltInPersonaPreset(cfg.persona || '')
        : null;
    if (matchedBuiltIn && personas[matchedBuiltIn] && personas[matchedBuiltIn].text) {
      currentPersonaPreset = matchedBuiltIn;
      aiPersona.value = personas[matchedBuiltIn].text;
    } else {
      aiPersona.value = cfg.persona || '';
    }
    aiPersonaCount.textContent = `${aiPersona.value.length} / 4000`;
    swAiCtx.checked = cfg.allowContext !== false;
    swAiTools.checked = cfg.allowTools !== false;
    swAiSys.checked = cfg.allowSystemTools !== false;
    aiDirty = false;
    syncPresetUiLabels();
  }

  function applyState(data, updateAi = true, forcePlugins = false, opts = {}) {
    if (!data || !data.state) return;
    latestData = data;
    const s = data.state;

    const preserveLocalTheme =
      isEditingCustomRgb() ||
      customSyncTimer !== null ||
      (pendingPatchCount > 0 && !opts.fromLatestPatch);

    if (!preserveLocalTheme) {
      if (s.customTheme) {
        syncCustomPickers(s.customTheme);
      }
      syncControlTheme(s.uiTheme, s.customTheme || customColorDraft);
    }

    syncSeg(segSize, s.sizeKey);
    syncSeg(segPosture, s.posture);
    if (btnPostureSit) btnPostureSit.disabled = !s.canSit;
    syncSeg(segMode, s.mode);
    if (selLanguage && pendingLangReqCount === 0) {
      const langVal = s.language || (i18n ? i18n.getSetting() : 'auto');
      selLanguage.value = langVal;
    }
    swSfx.checked = Boolean(s.sfxEnabled);

    // Displays dropdown (rebuild options only when display list changes)
    const displays = data.displays || [];
    const nextDisplaysSig = displays.map((d) => `${d.index}:${d.label}`).join('|');
    if (nextDisplaysSig !== lastDisplaysListSig) {
      lastDisplaysListSig = nextDisplaysSig;
      selDisplay.textContent = '';
      displays.forEach((d) => {
        const opt = document.createElement('option');
        opt.value = String(d.index);
        opt.textContent = d.label;
        opt.title = d.label;
        selDisplay.appendChild(opt);
      });
    }
    selDisplay.value = String(s.displayIndex);
    selDisplay.disabled = displays.length <= 1;
    const selectedDispOpt = selDisplay.options && selDisplay.selectedIndex >= 0 ? selDisplay.options[selDisplay.selectedIndex] : null;
    selDisplay.title = (selectedDispOpt && selectedDispOpt.textContent) || '';

    // Widgets
    swMusic.checked = Boolean(s.musicBarEnabled);
    swLyrics.checked = Boolean(s.lyricsEnabled);
    const dl = s.desktopLyrics && typeof s.desktopLyrics === 'object' ? s.desktopLyrics : {};
    if (swDesktopLyrics) swDesktopLyrics.checked = Boolean(dl.enabled);
    if (desktopLyricsOpts) desktopLyricsOpts.classList.toggle('is-open', Boolean(dl.enabled));
    if (swDlLock) swDlLock.checked = Boolean(dl.locked);
    if (segDlSize) syncSeg(segDlSize, dl.size || 'medium');
    if (segDlStyle) syncSeg(segDlStyle, dl.style || 'plain');
    if (segDlLines) syncSeg(segDlLines, dl.twoLine === false ? 'one' : 'two');
    if (segDlColor) syncSeg(segDlColor, dl.colorMode || 'white');
    if (rngDlOpacity) {
      const pct = Math.round(Math.max(35, Math.min(100, (typeof dl.opacity === 'number' ? dl.opacity : 1) * 100)));
      if (document.activeElement !== rngDlOpacity) rngDlOpacity.value = String(pct);
      if (valDlOpacity) valDlOpacity.textContent = `${pct}%`;
    }
    if (swDlKeepHide) swDlKeepHide.checked = Boolean(dl.keepOnPetHide);
    swBeat.checked = Boolean(s.musicBeatEnabled);
    swSedentary.checked = Boolean(s.sedentaryEnabled);
    swFsHide.checked = Boolean(s.fullscreenAutoHide);
    swEcoFps.checked = Boolean(s.ecoIdleFps);
    btnPomoToggle.textContent = s.pomodoroActive
      ? t('control.widgets.btnPomoStop')
      : t('control.widgets.btnPomoStart');

    // Characters & Plugins
    if (segSingleMotion) syncSeg(segSingleMotion, s.singleImageMotion || 'standard');
    if (singleMotionDesc) {
      singleMotionDesc.textContent =
        s.activeRigProfile === 'mask_girl_full' ||
        s.activeRigProfile === 'precision_9pose' ||
        s.activeRigProfile === 'parametric_9pose'
          ? t('control.characters.singleMotionDescMaskGirl')
          : t('control.characters.singleMotionDesc');
    }
    renderCharacters(data.characters || [], s.characterId);
    pluginsPanel.render(data.plugins || [], forcePlugins, opts.targetPluginId || '');

    // System
    swAutolaunch.checked = Boolean(s.autoLaunch);
    swLock.checked = Boolean(s.clickThroughLock);
    swHidden.checked = Boolean(s.isHidden);
    if (swAutoUpdate) swAutoUpdate.checked = s.autoCheckUpdates !== false;
    if (rowDesktopShortcut && data.platform && typeof data.platform.supportsDesktopShortcut === 'boolean') {
      rowDesktopShortcut.hidden = !data.platform.supportsDesktopShortcut;
    }
    if (ccPaletteKbd && data.platform) {
      const paletteKey = data.platform.name === 'darwin' ? 'Cmd+K' : 'Ctrl+K';
      ccPaletteKbd.textContent = paletteKey;
      if (btnOpenPalette) {
        btnOpenPalette.title = `${t('control.nav.paletteBtnTitle')} (${paletteKey})`;
      }
    }
    shortcutsPanel.render(
      data.shortcutConflicts,
      data.platform && data.platform.name,
      data.activeShortcuts,
      data.customShortcuts
    );
    if (data.diagState) diagnosticsPanel.render(data.diagState);
    else if (diagnosticsPanel.getLatestState()) diagnosticsPanel.render(diagnosticsPanel.getLatestState());
    if (data.updateState) renderUpdateState(data.updateState);
    else if (latestUpdateState) renderUpdateState(latestUpdateState);

    // Sidebar status badge
    petStatusDot.className = 'status-dot';
    if (s.isHidden) {
      petStatusDot.classList.add('is-muted');
      petStatusText.textContent = t('control.status.hidden');
    } else if (s.clickThroughLock) {
      petStatusDot.classList.add('is-warn');
      petStatusText.textContent = t('control.status.locked');
    } else {
      petStatusText.textContent = t('control.status.running');
    }

    if (data.aiConfig) {
      if (updateAi && !aiDirty) {
        applyAiConfig(data.aiConfig);
      } else {
        syncAiKeyHints(data.aiConfig);
      }
    }
  }

  async function patchState(patch) {
    if (!api) return;
    const mySeq = ++statePatchSeq;
    pendingPatchCount++;
    let failedErr = null;
    let next = null;
    try {
      next = await api.updateState(patch);
      if (!next) failedErr = new Error(t('control.toast.actionFailed'));
    } catch (err) {
      failedErr = err;
    } finally {
      pendingPatchCount = Math.max(0, pendingPatchCount - 1);
    }
    if (mySeq !== statePatchSeq) return;
    if (failedErr) {
      showToast((failedErr && failedErr.message) || t('control.toast.actionFailed'));
      if (latestData) {
        applyState(latestData, false, false, { fromLatestPatch: true });
      }
      return;
    }
    applyState(next, false, false, { fromLatestPatch: true });
  }

  // Window Chrome Controls
  document.getElementById('win-min').addEventListener('click', () => api && api.winAction('minimize'));
  document.getElementById('win-close').addEventListener('click', () => api && api.winAction('close'));

  // Sidebar Navigation
  navItems.forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.dataset.tab));
  });

  // Theme Cards
  themeCards.forEach((card) => {
    card.addEventListener('click', () => {
      cancelPendingCustomSync();
      isDraggingRgbRange = false;
      isFocusedRgbNum = false;
      const t = card.dataset.themePick;
      syncControlTheme(t, customColorDraft);
      if (t === 'custom') {
        patchState({ uiTheme: 'custom', customTheme: { ...customColorDraft } });
      } else {
        patchState({ uiTheme: t });
      }
    });
  });

  syncCustomPickers(customColorDraft);

  rgbTargetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeRgbTarget = btn.dataset.rgbTarget || 'bg';
      syncCustomPickers(customColorDraft);
    });
  });

  const onRangeStart = () => {
    isDraggingRgbRange = true;
  };
  const onRangeEnd = () => {
    if (!isDraggingRgbRange) return;
    isDraggingRgbRange = false;
  };
  const onRangeInput = () => {
    applyRgb100Change(rgbRRange.value, rgbGRange.value, rgbBRange.value);
  };
  const onRangeChange = () => {
    isDraggingRgbRange = false;
  };
  const onNumInput = () => {
    applyRgb100Change(rgbRNum.value, rgbGNum.value, rgbBNum.value);
  };
  const onNumFocus = () => {
    isFocusedRgbNum = true;
  };
  const onNumBlur = () => {
    isFocusedRgbNum = false;
  };
  [rgbRRange, rgbGRange, rgbBRange].forEach((el) => {
    if (!el) return;
    el.addEventListener('pointerdown', onRangeStart);
    el.addEventListener('mousedown', onRangeStart);
    el.addEventListener('touchstart', onRangeStart, { passive: true });
    el.addEventListener('input', onRangeInput);
    el.addEventListener('change', onRangeChange);
  });
  window.addEventListener('pointerup', onRangeEnd);
  window.addEventListener('pointercancel', onRangeEnd);
  window.addEventListener('mouseup', onRangeEnd);
  window.addEventListener('touchend', onRangeEnd);
  window.addEventListener('blur', onRangeEnd);
  [rgbRNum, rgbGNum, rgbBNum].forEach((el) => {
    if (!el) return;
    el.addEventListener('focus', onNumFocus);
    el.addEventListener('blur', onNumBlur);
    el.addEventListener('change', onNumInput);
  });

  if (rgbTextAuto) {
    rgbTextAuto.addEventListener('click', () => {
      customColorDraft = { ...customColorDraft, text: '' };
      syncCustomPickers(customColorDraft);
      scheduleCustomSync();
    });
  }
  if (customResetBtn) {
    customResetBtn.addEventListener('click', () => {
      cancelPendingCustomSync();
      isDraggingRgbRange = false;
      isFocusedRgbNum = false;
      const def = window.ChibiTheme ? { ...window.ChibiTheme.DEFAULT_CUSTOM } : { bg: '#F6F8F7', accent: '#0F766E', text: '' };
      syncCustomPickers(def);
      syncControlTheme('custom', def);
      patchState({ uiTheme: 'custom', customTheme: def });
      showToast(t('control.toast.customReset'));
    });
  }

  // Language Selector
  if (selLanguage) {
    selLanguage.addEventListener('change', async () => {
      if (!api || !api.setLanguage) return;
      const nextLang = selLanguage.value || 'auto';
      const mySeq = ++langReqSeq;
      pendingLangReqCount++;
      try {
        const nextState = await api.setLanguage(nextLang);
        if (mySeq !== langReqSeq) return;
        if (!nextState) {
          const rollbackVal =
            (latestData && latestData.state && latestData.state.language) ||
            (i18n ? i18n.getSetting() : 'auto');
          selLanguage.value = rollbackVal;
          showToast(t('control.toast.actionFailed'));
          return;
        }
        // Only apply fallback setState if i18n:changed broadcast has not already applied it
        if (
          i18n &&
          (i18n.getSetting() !== nextState.setting || i18n.getLocale() !== nextState.locale)
        ) {
          i18n.setState(nextState);
        }
        selLanguage.value = nextState.setting || nextLang;
        showToast(t('control.toast.languageChanged'));
      } catch (err) {
        if (mySeq !== langReqSeq) return;
        const rollbackVal =
          (latestData && latestData.state && latestData.state.language) ||
          (i18n ? i18n.getSetting() : 'auto');
        selLanguage.value = rollbackVal;
        showToast((err && err.message) || t('control.toast.actionFailed'));
      } finally {
        pendingLangReqCount = Math.max(0, pendingLangReqCount - 1);
      }
    });
  }

  // Segmented Controls
  segSize.querySelectorAll('.seg-btn').forEach((b) => {
    b.addEventListener('click', () => patchState({ sizeKey: b.dataset.val }));
  });
  segPosture.querySelectorAll('.seg-btn').forEach((b) => {
    b.addEventListener('click', () => {
      if (!b.disabled) patchState({ posture: b.dataset.val });
    });
  });
  segMode.querySelectorAll('.seg-btn').forEach((b) => {
    b.addEventListener('click', () => patchState({ mode: b.dataset.val }));
  });
  if (segSingleMotion) {
    segSingleMotion.querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => patchState({ singleImageMotion: b.dataset.val }));
    });
  }

  selDisplay.addEventListener('change', () => {
    const selectedDispOpt = selDisplay.options && selDisplay.selectedIndex >= 0 ? selDisplay.options[selDisplay.selectedIndex] : null;
    selDisplay.title = (selectedDispOpt && selectedDispOpt.textContent) || '';
    const idx = parseInt(selDisplay.value, 10);
    if (Number.isInteger(idx)) patchState({ displayIndex: idx });
  });

  // Switches
  swSfx.addEventListener('change', () => patchState({ sfxEnabled: swSfx.checked }));
  swMusic.addEventListener('change', () => patchState({ musicBarEnabled: swMusic.checked }));
  swLyrics.addEventListener('change', () => patchState({ lyricsEnabled: swLyrics.checked }));
  if (swDesktopLyrics) {
    swDesktopLyrics.addEventListener('change', () => {
      const enabled = swDesktopLyrics.checked;
      if (desktopLyricsOpts) desktopLyricsOpts.classList.toggle('is-open', enabled);
      const patch = { desktopLyrics: { enabled } };
      if (enabled && !swLyrics.checked) {
        swLyrics.checked = true;
        patch.lyricsEnabled = true;
      }
      patchState(patch);
    });
  }
  if (swDlLock) {
    swDlLock.addEventListener('change', () => patchState({ desktopLyrics: { locked: swDlLock.checked } }));
  }
  if (segDlSize) {
    segDlSize.querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => patchState({ desktopLyrics: { size: b.dataset.val } }));
    });
  }
  if (segDlStyle) {
    segDlStyle.querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => patchState({ desktopLyrics: { style: b.dataset.val } }));
    });
  }
  if (segDlLines) {
    segDlLines.querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => patchState({ desktopLyrics: { twoLine: b.dataset.val !== 'one' } }));
    });
  }
  if (segDlColor) {
    segDlColor.querySelectorAll('.seg-btn').forEach((b) => {
      b.addEventListener('click', () => patchState({ desktopLyrics: { colorMode: b.dataset.val } }));
    });
  }
  if (rngDlOpacity) {
    let dlOpacityTimer = null;
    const commitOpacity = () => {
      const pct = Math.max(35, Math.min(100, parseInt(rngDlOpacity.value, 10) || 100));
      if (valDlOpacity) valDlOpacity.textContent = `${pct}%`;
      patchState({ desktopLyrics: { opacity: Number((pct / 100).toFixed(2)) } });
    };
    rngDlOpacity.addEventListener('input', () => {
      const pct = Math.max(35, Math.min(100, parseInt(rngDlOpacity.value, 10) || 100));
      if (valDlOpacity) valDlOpacity.textContent = `${pct}%`;
      if (dlOpacityTimer) clearTimeout(dlOpacityTimer);
      dlOpacityTimer = setTimeout(() => {
        dlOpacityTimer = null;
        commitOpacity();
      }, 90);
    });
    rngDlOpacity.addEventListener('change', () => {
      if (dlOpacityTimer) {
        clearTimeout(dlOpacityTimer);
        dlOpacityTimer = null;
      }
      commitOpacity();
    });
  }
  if (swDlKeepHide) {
    swDlKeepHide.addEventListener('change', () => patchState({ desktopLyrics: { keepOnPetHide: swDlKeepHide.checked } }));
  }
  if (btnDlResetPos) {
    btnDlResetPos.addEventListener('click', () => {
      patchState({ desktopLyrics: { xRatio: 0.5, yRatio: 0.06 } });
      showToast(t('control.widgets.dlResetPosToast'));
    });
  }
  swBeat.addEventListener('change', () => patchState({ musicBeatEnabled: swBeat.checked }));
  swSedentary.addEventListener('change', () => patchState({ sedentaryEnabled: swSedentary.checked }));
  swFsHide.addEventListener('change', () => patchState({ fullscreenAutoHide: swFsHide.checked }));
  swEcoFps.addEventListener('change', () => patchState({ ecoIdleFps: swEcoFps.checked }));
  function renderUpdateState(u) {
    if (!u || !updateCard) return;
    latestUpdateState = u;
    if (latestData) latestData.updateState = u;
    const curVer = u.currentVersion || '2.0.0';
    updTitle.textContent = t('control.update.title', { version: curVer });
    const isAvail = u.status === 'available';
    const isReady = u.status === 'ready-restart';
    const hasBadge = isAvail || isReady;

    updateCard.classList.toggle('is-available', hasBadge);
    if (navSystemBtn) navSystemBtn.classList.toggle('has-badge', hasBadge);

    updPill.className = 'update-pill';
    btnUpdCheck.disabled = checkingUpdates || u.status === 'checking' || u.status === 'downloading';
    btnUpdAction.disabled = actioningUpdate || u.status === 'downloading';

    if (u.status === 'checking') {
      updPill.textContent = t('control.update.pillChecking');
      updSub.textContent = t('control.update.subChecking');
      btnUpdAction.style.display = 'none';
    } else if (u.status === 'downloading') {
      updPill.textContent = t('control.update.pillDownloading');
      updSub.textContent = t('control.update.subDownloading');
      btnUpdAction.style.display = 'none';
    } else if (isReady) {
      updPill.classList.add('is-new');
      updPill.textContent = t('control.update.pillReady', { version: u.latestVersion });
      updSub.textContent = t('control.update.subReady');
      btnUpdAction.textContent = t('control.update.btnRelaunch');
      btnUpdAction.dataset.mode = 'relaunch';
      btnUpdAction.style.display = 'inline-flex';
    } else if (isAvail) {
      updPill.classList.add('is-new');
      updPill.textContent = t('control.update.pillAvailable', { version: u.latestVersion });
      if (u.requiresFullDownload) {
        updSub.textContent = t('control.update.subFullDownload');
        btnUpdAction.textContent = t('control.update.btnOpenRelease');
        btnUpdAction.dataset.mode = 'open-release';
      } else {
        const sizeLabel = u.patchSizeBytes
          ? `${Math.max(1, Math.round(u.patchSizeBytes / 1024))} KB`
          : t('control.update.patchSizeFallback');
        updSub.textContent = t('control.update.subAvailable', { size: sizeLabel });
        btnUpdAction.textContent = t('control.update.btnInstall');
        btnUpdAction.dataset.mode = 'install';
      }
      btnUpdAction.style.display = 'inline-flex';
    } else if (u.status === 'up-to-date') {
      updPill.classList.add('is-ok');
      updPill.textContent = t('control.update.pillUpToDate');
      updSub.textContent = t('control.update.subUpToDate', { version: curVer });
      btnUpdAction.style.display = 'none';
    } else if (u.status === 'error') {
      updPill.classList.add('is-err');
      updPill.textContent = t('control.update.pillError');
      updSub.textContent = u.error || t('control.update.subErrorFallback');
      btnUpdAction.style.display = 'none';
    } else {
      updPill.textContent = t('control.update.pillIdle');
      updSub.textContent = t('control.update.subIdle');
      btnUpdAction.style.display = 'none';
    }

    const showNotes = Boolean((isAvail || isReady) && u.releaseNotes);
    updNotes.classList.toggle('is-visible', showNotes);
    updNotes.textContent = showNotes ? u.releaseNotes : '';

    if (u.lastCheckedAt) {
      const dt = new Date(u.lastCheckedAt);
      const hh = String(dt.getHours()).padStart(2, '0');
      const mm = String(dt.getMinutes()).padStart(2, '0');
      updMeta.textContent = t('control.update.metaLastChecked', { time: `${hh}:${mm}` });
    } else {
      updMeta.textContent = t('control.update.metaSource');
    }
  }

  swAutolaunch.addEventListener('change', () => patchState({ autoLaunch: swAutolaunch.checked }));
  swLock.addEventListener('change', () => patchState({ clickThroughLock: swLock.checked }));
  swHidden.addEventListener('change', () => patchState({ isHidden: swHidden.checked }));
  if (swAutoUpdate) {
    swAutoUpdate.addEventListener('change', () => patchState({ autoCheckUpdates: swAutoUpdate.checked }));
  }

  if (btnUpdCheck) {
    btnUpdCheck.addEventListener('click', async () => {
      if (!api || !api.checkForUpdates || checkingUpdates) return;
      checkingUpdates = true;
      btnUpdCheck.disabled = true;
      try {
        const st = await api.checkForUpdates();
        if (st) renderUpdateState(st);
        if (st && st.status === 'ready-restart') showToast(t('control.toast.updateReadyRestart', { version: st.latestVersion }));
        else if (st && st.status === 'up-to-date') showToast(t('control.toast.updateUpToDate', { version: st.currentVersion }));
        else if (st && st.status === 'available') showToast(t('control.toast.updateAvailable', { version: st.latestVersion }));
        else if (st && st.status === 'error') showToast(st.error || t('control.toast.updateCheckFailed'));
      } catch (err) {
        showToast((err && err.message) || t('control.toast.updateCheckFailed'));
      } finally {
        checkingUpdates = false;
        const status = latestUpdateState && latestUpdateState.status;
        btnUpdCheck.disabled = status === 'checking' || status === 'downloading';
      }
    });
  }

  if (btnUpdAction) {
    btnUpdAction.addEventListener('click', async () => {
      if (!api || actioningUpdate) return;
      const mode = btnUpdAction.dataset.mode;
      actioningUpdate = true;
      btnUpdAction.disabled = true;
      try {
        if (mode === 'relaunch' && api.relaunchApp) {
          await api.relaunchApp();
          return;
        }
        if (mode === 'open-release' && api.openReleasePage) {
          await api.openReleasePage();
          return;
        }
        if (mode === 'install' && api.installUpdate) {
          const res = await api.installUpdate();
          if (res && res.state) renderUpdateState(res.state);
          if (res && res.ok) showToast(t('control.toast.updateSynced', { version: res.version }));
          else if (res && res.error) showToast(res.error);
        }
      } catch (err) {
        showToast((err && err.message) || t('control.toast.updateActionFailed'));
      } finally {
        actioningUpdate = false;
        const status = latestUpdateState && latestUpdateState.status;
        btnUpdAction.disabled = status === 'downloading';
      }
    });
  }

  if (btnUpdRelease) {
    btnUpdRelease.addEventListener('click', () => {
      if (api && api.openReleasePage) api.openReleasePage();
    });
  }

  // === Bind Extracted Shortcuts & Diagnostics Panel Events ===
  shortcutsPanel.bindEvents();
  diagnosticsPanel.bindEvents();

  // Pomodoro quick toggle
  btnPomoToggle.addEventListener('click', async () => {
    if (!api || pomoPending) return;
    pomoPending = true;
    btnPomoToggle.disabled = true;
    const active = Boolean(latestData && latestData.state && latestData.state.pomodoroActive);
    try {
      const res = await api.runAction({ action: 'start-pomodoro', mode: active ? 'stop' : 'focus', minutes: 25 });
      if (res && res.ok) {
        const nextActive = !active;
        if (latestData && latestData.state) latestData.state.pomodoroActive = nextActive;
        btnPomoToggle.textContent = nextActive
          ? t('control.widgets.btnPomoStop')
          : t('control.widgets.btnPomoStart');
        if (res.message) showToast(res.message);
      } else if (res && (res.error || res.message)) {
        showToast(res.error || res.message);
      }
    } catch (err) {
      showToast((err && err.message) || t('control.toast.pomoToggleFailed'));
    } finally {
      pomoPending = false;
      btnPomoToggle.disabled = false;
    }
  });

  // Restore default character
  if (btnRestoreDefault) {
    btnRestoreDefault.addEventListener('click', async () => {
      if (!api || switchingChar) return;
      switchingChar = true;
      btnRestoreDefault.disabled = true;
      try {
        const res = await api.runAction({ action: 'switch-char', id: 'mask_girl' });
        if (res && res.ok) {
          if (res.data) applyState(res.data, false);
          showToast(t('control.toast.charRestored'));
        } else {
          showToast((res && (res.error || res.message)) || t('control.toast.charRestoreFailed'));
        }
      } catch (err) {
        showToast((err && err.message) || t('control.toast.charRestoreFailed'));
      } finally {
        switchingChar = false;
        const curId = latestData && latestData.state && latestData.state.characterId;
        const hasDef = Boolean(latestData && Array.isArray(latestData.characters) && latestData.characters.some((c) => c.id === 'mask_girl'));
        btnRestoreDefault.disabled = !hasDef || curId === 'mask_girl';
      }
    });
  }

  // .chibipack one-click drag & drop + file picker installer
  async function handleInstallChibiPack(filePath = '') {
    if (!api || !api.installChibiPack || installingPack) return;
    installingPack = true;
    if (btnInstallChibiPack) btnInstallChibiPack.disabled = true;
    try {
      const res = await api.installChibiPack(filePath);
      if (res && res.ok) {
        if (res.data) applyState(res.data, false);
        showToast(
          res.kind === 'single-png'
            ? t('control.toast.pngInstalled', { name: res.name || res.id })
            : res.personaApplied
              ? t('control.toast.packInstalledWithPersona', { name: res.name || res.id })
              : t('control.toast.packInstalled', { name: res.name || res.id })
        );
      } else if (res && !res.canceled) {
        showToast((res && res.error) || t('control.toast.packInstallFailed'));
      }
    } catch (err) {
      showToast((err && err.message) || t('control.toast.packInstallFailed'));
    } finally {
      installingPack = false;
      if (btnInstallChibiPack) btnInstallChibiPack.disabled = false;
    }
  }

  if (btnInstallChibiPack) {
    btnInstallChibiPack.addEventListener('click', () => handleInstallChibiPack(''));
  }

  if (chibipackDropzone) {
    chibipackDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      chibipackDropzone.classList.add('is-dragover');
    });
    chibipackDropzone.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget || !chibipackDropzone.contains(e.relatedTarget)) {
        chibipackDropzone.classList.remove('is-dragover');
      }
    });
    chibipackDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      chibipackDropzone.classList.remove('is-dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      const fp = api && api.getPathForFile ? api.getPathForFile(file) : '';
      if (!fp) {
        showToast(t('control.toast.packPathUnavailable'));
        return;
      }
      handleInstallChibiPack(fp);
    });
  }

  // Dialogues script drawer save / close
  [dlgEnHourly, dlgEnHeadpat, dlgEnCheek, dlgEnHolidays, dlgHeadpat, dlgCheek, dlgMorning, dlgEvening].forEach((el) => {
    if (!el) return;
    el.addEventListener('input', () => { dlgDirty = true; });
    el.addEventListener('change', () => { dlgDirty = true; });
  });

  if (dlgClose && dlgDrawer) {
    dlgClose.addEventListener('click', () => {
      dlgLoadSeq++;
      editingDialogueCharId = '';
      editingDialogueLocale = '';
      dlgDirty = false;
      dlgDrawer.classList.remove('is-open');
    });
  }
  if (dlgSave) {
    dlgSave.addEventListener('click', async () => {
      if (!editingDialogueCharId || !api || !api.saveDialogues || dlgSaving) return;
      dlgSaving = true;
      dlgSave.disabled = true;
      const targetCharId = editingDialogueCharId;
      const activeLocale = editingDialogueLocale || getActiveDialogueLocale();
      const splitLines = (v) =>
        String(v || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
      const base = editingDialogueCache && typeof editingDialogueCache === 'object' ? editingDialogueCache : {};
      const hasLocales = Boolean(base.locales && typeof base.locales === 'object' && !Array.isArray(base.locales));
      const fallbackDef =
        window.ChibiPresets && typeof window.ChibiPresets.getDefaultDialogues === 'function'
          ? window.ChibiPresets.getDefaultDialogues(activeLocale)
          : null;
      const pickOrDefault = (rawVal, defArr) => {
        const lines = splitLines(rawVal);
        if (lines.length > 0) return lines;
        return Array.isArray(defArr) ? defArr.slice() : lines;
      };

      const editedPatch = {
        enableHourly: dlgEnHourly.checked,
        enableHeadpat: dlgEnHeadpat.checked,
        enableCheekPinch: dlgEnCheek.checked,
        enableHolidays: dlgEnHolidays.checked,
        headpat: hasLocales ? pickOrDefault(dlgHeadpat.value, fallbackDef && fallbackDef.headpat) : splitLines(dlgHeadpat.value),
        cheekPinch: hasLocales ? pickOrDefault(dlgCheek.value, fallbackDef && fallbackDef.cheekPinch) : splitLines(dlgCheek.value),
      };
      const editedMorning = hasLocales
        ? pickOrDefault(dlgMorning.value, fallbackDef && fallbackDef.hourly && fallbackDef.hourly.morning)
        : splitLines(dlgMorning.value);
      const editedEvening = hasLocales
        ? pickOrDefault(dlgEvening.value, fallbackDef && fallbackDef.hourly && fallbackDef.hourly.lateNight)
        : splitLines(dlgEvening.value);

      let nextDlg;
      if (hasLocales) {
        const nextLocales = {};
        for (const [lang, branch] of Object.entries(base.locales)) {
          if (branch && typeof branch === 'object' && !Array.isArray(branch)) {
            nextLocales[lang] = {
              ...branch,
              hourly: branch.hourly && typeof branch.hourly === 'object' ? { ...branch.hourly } : undefined,
              holidays: branch.holidays && typeof branch.holidays === 'object' ? { ...branch.holidays } : undefined,
            };
          }
        }
        const curBranch =
          nextLocales[activeLocale] && typeof nextLocales[activeLocale] === 'object'
            ? nextLocales[activeLocale]
            : {};
        const updatedBranch = {
          ...(fallbackDef || {}),
          ...curBranch,
          ...editedPatch,
          hourly: {
            ...((fallbackDef && fallbackDef.hourly) || {}),
            ...(curBranch.hourly && typeof curBranch.hourly === 'object' ? curBranch.hourly : {}),
            morning: editedMorning,
            lateNight: editedEvening,
          },
          holidays: {
            ...((fallbackDef && fallbackDef.holidays) || {}),
            ...(curBranch.holidays && typeof curBranch.holidays === 'object' ? curBranch.holidays : {}),
          },
        };
        nextLocales[activeLocale] = updatedBranch;
        nextDlg = {
          ...base,
          ...updatedBranch,
          hourly: { ...updatedBranch.hourly },
          holidays: { ...updatedBranch.holidays },
          locales: nextLocales,
        };
      } else {
        nextDlg = {
          ...base,
          ...editedPatch,
          hourly: {
            ...(base.hourly && typeof base.hourly === 'object' ? base.hourly : {}),
            morning: editedMorning,
            lateNight: editedEvening,
          },
        };
      }

      try {
        const res = await api.saveDialogues(targetCharId, nextDlg);
        if (res && res.ok) {
          if (editingDialogueCharId === targetCharId && res.dialogues) {
            editingDialogueCache = res.dialogues;
            editingDialogueLocale = getActiveDialogueLocale();
            dlgDirty = false;
            fillDialogueForm(res.dialogues);
          }
          showToast(t('control.toast.dialoguesSaved'));
        } else {
          showToast((res && res.error) || t('control.toast.dialoguesSaveFailed'));
        }
      } catch (err) {
        showToast((err && err.message) || t('control.toast.dialoguesSaveFailed'));
      } finally {
        dlgSaving = false;
        dlgSave.disabled = false;
      }
    });
  }

  // Generic action buttons
  document.querySelectorAll('[data-act]').forEach((btn) => {
    let busy = false;
    btn.addEventListener('click', async () => {
      if (!api || busy) return;
      busy = true;
      btn.disabled = true;
      const act = btn.dataset.act;
      if (act === 'rescan-plugins') pluginsPanel.clearDirtyIds();
      try {
        const res = await api.runAction({ action: act });
        if (res && res.data) applyState(res.data, false, act === 'rescan-plugins');
        if (res && res.message) showToast(res.message);
        else if (res && res.ok === false && res.error) showToast(res.error);
      } catch (err) {
        showToast((err && err.message) || t('control.toast.actionFailed'));
      } finally {
        busy = false;
        btn.disabled = false;
      }
    });
  });

  // AI Form Logic
  function renderAiStatus() {
    if (!aiStatusMsg) return;
    if (!aiStatusState) {
      aiStatusMsg.className = 'status-msg';
      aiStatusMsg.textContent = '';
      return;
    }
    aiStatusMsg.className = aiStatusState.cls ? `status-msg ${aiStatusState.cls}` : 'status-msg';
    aiStatusMsg.textContent = aiStatusState.key
      ? t(aiStatusState.key, aiStatusState.vars)
      : String(aiStatusState.raw || '');
  }

  function setAiStatusKey(key, vars = null, cls = '') {
    aiStatusState = { key, vars, raw: '', cls };
    renderAiStatus();
  }

  function setAiStatusRaw(raw, cls = '') {
    aiStatusState = raw ? { key: '', vars: null, raw: String(raw), cls } : null;
    renderAiStatus();
  }

  function cancelInFlightAiProbes() {
    modelsReqSeq++;
    testConnReqSeq++;
    if (aiFetchModels) aiFetchModels.disabled = false;
    if (aiTestConn) aiTestConn.disabled = false;
  }

  const markAiDirty = () => { aiDirty = true; };
  aiProvider.addEventListener('change', () => {
    markAiDirty();
    cancelInFlightAiProbes();
    const p = getProviders()[aiProvider.value];
    if (p && p.baseUrl) {
      aiBaseUrl.value = p.baseUrl;
      if (p.model) aiModel.value = p.model;
    }
    aiProvider.title = (p && p.hint) || '';
    aiModelChips.textContent = '';
  });
  aiBaseUrl.addEventListener('input', () => {
    cancelInFlightAiProbes();
  });
  aiApiKey.addEventListener('input', () => {
    cancelInFlightAiProbes();
  });
  aiModel.addEventListener('input', () => {
    testConnReqSeq++;
    if (aiTestConn) aiTestConn.disabled = false;
  });
  [aiBaseUrl, aiApiKey, aiModel, aiPersona, swAiCtx, swAiTools, swAiSys].forEach((el) => {
    el.addEventListener('input', markAiDirty);
    el.addEventListener('change', markAiDirty);
  });

  aiPersona.addEventListener('input', () => {
    currentPersonaPreset = 'custom';
    aiPersonaCount.textContent = `${aiPersona.value.length} / 4000`;
  });

  document.querySelectorAll('[data-persona]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const key = chip.dataset.persona;
      const presets = getPersonas();
      const resolvedKey = key === 'clear' ? 'lively' : key;
      currentPersonaPreset = resolvedKey && presets[resolvedKey] ? resolvedKey : 'custom';
      aiPersona.value = (resolvedKey && presets[resolvedKey] && presets[resolvedKey].text) || '';
      aiPersonaCount.textContent = `${aiPersona.value.length} / 4000`;
      markAiDirty();
    });
  });

  aiKeyEye.addEventListener('click', () => {
    const show = aiApiKey.type === 'password';
    aiApiKey.type = show ? 'text' : 'password';
    aiKeyEye.textContent = show ? t('control.ai.keyHide') : t('control.ai.keyShow');
  });

  aiKeyPaste.addEventListener('click', async () => {
    if (!api) return;
    try {
      const text = await api.readClipboard();
      if (text) {
        aiApiKey.value = text;
        cancelInFlightAiProbes();
        markAiDirty();
        showToast(t('control.toast.keyPasted'));
      } else {
        showToast(t('control.toast.clipboardEmpty'));
      }
    } catch (_) {
      showToast(t('control.toast.clipboardReadFailed'));
    }
  });

  let reencrypting = false;
  aiReencrypt.addEventListener('click', async () => {
    if (!api || reencrypting) return;
    reencrypting = true;
    aiReencrypt.disabled = true;
    try {
      const res = await api.reencryptKey();
      if (res && res.ok) {
        showToast(t('control.toast.reencrypted'));
        aiSecWarn.classList.remove('is-visible');
        aiKeyStatus.textContent = getLocalizedEncryptionLabel();
      } else {
        showToast((res && res.error) || t('control.toast.reencryptFailed'));
      }
    } catch (err) {
      showToast((err && err.message) || t('control.toast.reencryptFailed'));
    } finally {
      reencrypting = false;
      aiReencrypt.disabled = false;
    }
  });

  function buildAiDraft() {
    return aiSettingsShared.buildAiDraftConfig({
      provider: aiProvider.value,
      baseUrl: aiBaseUrl.value,
      model: aiModel.value,
      apiKey: aiApiKey.value,
      personaPreset: currentPersonaPreset,
      persona: aiPersona.value,
      allowContext: swAiCtx.checked,
      allowTools: swAiTools.checked,
      allowSystemTools: swAiSys.checked,
    });
  }

  aiFetchModels.addEventListener('click', async () => {
    if (!api) return;
    const mySeq = ++modelsReqSeq;
    aiFetchModels.disabled = true;
    setAiStatusKey('control.ai.statusFetchingModels');
    try {
      const res = await api.listModels(buildAiDraft());
      if (mySeq !== modelsReqSeq) return;
      aiModelChips.textContent = '';
      if (res && res.ok && Array.isArray(res.models) && res.models.length > 0) {
        aiSettingsShared.renderModelChips(aiModelChips, res.models, {
          maxCount: 12,
          onSelect: (m) => {
            aiModel.value = m;
            testConnReqSeq++;
            if (aiTestConn) aiTestConn.disabled = false;
            markAiDirty();
          },
        });
        setAiStatusKey('control.ai.statusModelsLoaded', { count: res.models.length }, 'is-ok');
        showToast(t('control.ai.statusModelsLoaded', { count: res.models.length }));
      } else if (res && res.error) {
        setAiStatusRaw(res.error, 'is-err');
        showToast(res.error, 3600);
      } else {
        setAiStatusKey('control.ai.statusModelsFailed', null, 'is-err');
        showToast(t('control.ai.statusModelsFailed'), 3200);
      }
    } catch (err) {
      if (mySeq !== modelsReqSeq) return;
      const cleanErr = aiSettingsShared.cleanIpcError(err);
      if (cleanErr) {
        setAiStatusRaw(cleanErr, 'is-err');
        showToast(cleanErr, 3600);
      } else {
        setAiStatusKey('control.ai.statusModelsFailed', null, 'is-err');
        showToast(t('control.ai.statusModelsFailed'), 3200);
      }
    } finally {
      if (mySeq === modelsReqSeq) aiFetchModels.disabled = false;
    }
  });

  aiTestConn.addEventListener('click', async () => {
    if (!api) return;
    const mySeq = ++testConnReqSeq;
    aiTestConn.disabled = true;
    setAiStatusKey('control.ai.statusTestingConn');
    try {
      const res = await api.testConnection(buildAiDraft());
      if (mySeq !== testConnReqSeq) return;
      if (res && res.ok) {
        setAiStatusKey('control.ai.statusConnOk', { ms: res.latencyMs || 0 }, 'is-ok');
        showToast(t('control.ai.statusConnOk', { ms: res.latencyMs || 0 }));
      } else if (res && res.error) {
        setAiStatusRaw(res.error, 'is-err');
        showToast(res.error, 3600);
      } else {
        setAiStatusKey('control.ai.statusConnFailed', null, 'is-err');
        showToast(t('control.ai.statusConnFailed'), 3200);
      }
    } catch (err) {
      if (mySeq !== testConnReqSeq) return;
      const cleanErr = aiSettingsShared.cleanIpcError(err);
      if (cleanErr) {
        setAiStatusRaw(cleanErr, 'is-err');
        showToast(cleanErr, 3600);
      } else {
        setAiStatusKey('control.ai.statusConnFailed', null, 'is-err');
        showToast(t('control.ai.statusConnFailed'), 3200);
      }
    } finally {
      if (mySeq === testConnReqSeq) aiTestConn.disabled = false;
    }
  });

  aiSaveBtn.addEventListener('click', async () => {
    if (!api) return;
    cancelInFlightAiProbes();
    aiSaveBtn.disabled = true;
    try {
      const saved = await api.saveAiConfig(buildAiDraft());
      aiApiKey.type = 'password';
      if (aiKeyEye) aiKeyEye.textContent = t('control.ai.keyShow');
      if (saved) applyAiConfig(saved);
      setAiStatusKey('control.ai.statusSaved', null, 'is-ok');
      showToast(t('control.toast.aiSaved'));
    } catch (err) {
      const cleanErr = aiSettingsShared.cleanIpcError(err);
      if (cleanErr) setAiStatusRaw(cleanErr, 'is-err');
      else setAiStatusKey('control.ai.statusSaveFailed', null, 'is-err');
    } finally {
      aiSaveBtn.disabled = false;
    }
  });

  function refreshLocalizedDynamicUi() {
    if (selLanguage && i18n && pendingLangReqCount === 0) {
      selLanguage.value = i18n.getSetting();
    }
    syncPresetUiLabels();
    pluginsPanel.refreshDatePickerLocale();
    renderAiStatus();
    if (aiKeyEye && aiApiKey) {
      aiKeyEye.textContent = aiApiKey.type === 'text' ? t('control.ai.keyHide') : t('control.ai.keyShow');
    }
    if (editingDialogueCharId && dlgTitle && latestData && Array.isArray(latestData.characters)) {
      const ch = latestData.characters.find((c) => c.id === editingDialogueCharId);
      dlgTitle.textContent = t('control.characters.dlgTitleFor', { name: (ch && ch.name) || editingDialogueCharId });
      if (!dlgDirty && editingDialogueCache && editingDialogueCache.locales) {
        const nextLoc = getActiveDialogueLocale();
        const branch = editingDialogueCache.locales[nextLoc];
        if (branch && typeof branch === 'object') {
          editingDialogueLocale = nextLoc;
          fillDialogueForm(branch);
        }
      }
    }
    if (latestData) {
      lastCharsSig = '';
      shortcutsPanel.clearInlineError();
      applyState(latestData, !aiDirty, false);
    } else if (latestUpdateState) {
      renderUpdateState(latestUpdateState);
    }
    if (diagnosticsPanel.getLatestState()) {
      diagnosticsPanel.render(diagnosticsPanel.getLatestState());
    }
  }

  // IPC Subscriptions
  if (api) {
    api.onStateSync((data) => applyState(data, !aiDirty));
    api.onSetTab((tab) => setTab(tab));
    if (api.onUpdateState) api.onUpdateState((st) => renderUpdateState(st));
    const i18nReady = i18n
      ? i18n.init(api, () => refreshLocalizedDynamicUi(), { prehydrate: true, deferReady: true })
      : Promise.resolve();
    i18nReady.finally(() => {
      if (latestData) {
        refreshLocalizedDynamicUi();
        if (i18n && typeof i18n.markReady === 'function') i18n.markReady();
        return;
      }
      api
        .getAll()
        .then((data) => applyState(data, !aiDirty))
        .catch(() => {})
        .finally(() => {
          if (i18n && typeof i18n.markReady === 'function') i18n.markReady();
        });
    });
  }

  // QC Hook for real Electron visual inspection (only enabled under QC flag)
  if (api && api.qcEnabled) {
    window.__controlQC = {
      setTheme: (t, custom) => {
        if (custom) syncCustomPickers(custom);
        syncControlTheme(t, custom);
      },
      setTab: (tab) => setTab(tab),
      setDemoData: (data) => applyState(data, true),
    };
  }
})();
