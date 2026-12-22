(() => {
  'use strict';

  const api = window.controlAPI;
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
  const selDisplay = document.getElementById('sel-display');
  const swSfx = document.getElementById('sw-sfx');

  const swMusic = document.getElementById('sw-music');
  const swLyrics = document.getElementById('sw-lyrics');
  const swBeat = document.getElementById('sw-beat');
  const swSedentary = document.getElementById('sw-sedentary');
  const swFsHide = document.getElementById('sw-fs-hide');
  const swEcoFps = document.getElementById('sw-eco-fps');
  const btnPomoToggle = document.getElementById('btn-pomo-toggle');

  const charGrid = document.getElementById('char-grid');
  const chibipackDropzone = document.getElementById('chibipack-dropzone');
  const btnInstallChibiPack = document.getElementById('btn-install-chibipack');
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

  const swAutolaunch = document.getElementById('sw-autolaunch');
  const swLock = document.getElementById('sw-lock');
  const swHidden = document.getElementById('sw-hidden');
  const swAutoUpdate = document.getElementById('sw-auto-update');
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

  const PROVIDERS = (window.ChibiPresets && window.ChibiPresets.PROVIDER_PRESETS) || {};

  let editingDialogueCharId = '';
  let editingDialogueCache = null;

  let latestData = null;
  let aiDirty = false;
  let toastTimer = null;
  let customColorDraft = window.ChibiTheme ? { ...window.ChibiTheme.DEFAULT_CUSTOM } : { bg: '#F6F8F7', accent: '#0F766E', text: '' };
  let activeRgbTarget = 'bg'; // 'bg' | 'accent' | 'text'
  let customSyncTimer = null;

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

  function scheduleCustomSync() {
    updateCustomPreviewSwatch(customColorDraft);
    syncControlTheme('custom', customColorDraft);
    if (customSyncTimer) clearTimeout(customSyncTimer);
    customSyncTimer = setTimeout(() => {
      customSyncTimer = null;
      patchState({ uiTheme: 'custom', customTheme: customColorDraft });
    }, 55);
  }

  function showToast(msg) {
    if (!msg) return;
    toastBar.textContent = msg;
    toastBar.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBar.classList.remove('is-visible');
      toastTimer = null;
    }, 2200);
  }

  function setTab(tab) {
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

  function renderCharacters(characters, activeId) {
    charGrid.textContent = '';
    if (!characters || characters.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'char-empty';
      const iconBox = document.createElement('div');
      iconBox.className = 'char-empty-icon';
      iconBox.innerHTML =
        '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';
      const body = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'char-empty-title';
      title.textContent = '尚未匯入角色包（純開源引擎模式）';
      const desc = document.createElement('div');
      desc.className = 'char-empty-desc';
      desc.textContent =
        '為確保零版權爭議，本專案不內附第三方角色立繪。拖放 .chibipack 或點下方「開啟工作台」匯入 1～9 張透明 PNG 即可立即啟用桌寵；控制中心、外掛、AI 對話與框選翻譯皆已可直接使用。';
      body.appendChild(title);
      body.appendChild(desc);
      empty.appendChild(iconBox);
      empty.appendChild(body);
      charGrid.appendChild(empty);
      return;
    }
    characters.forEach((ch) => {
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
      const tagEl = document.createElement('div');
      tagEl.className = 'char-tag';
      tagEl.textContent = ch.rigProfile === 'precision_9pose' ? '完整 9 姿精調角色包' : ch.canSit ? '支援站姿＋坐姿' : '標準動態角色包';
      meta.appendChild(nameEl);
      meta.appendChild(tagEl);

      card.appendChild(img);
      card.appendChild(meta);

      const actionsWrap = document.createElement('div');
      actionsWrap.className = 'char-card-actions';

      const btnDlg = document.createElement('button');
      btnDlg.className = 'btn btn-mini';
      btnDlg.type = 'button';
      btnDlg.textContent = '台詞';
      btnDlg.title = '編輯此角色的互動台詞劇本 (dialogues.json)';
      btnDlg.addEventListener('click', () => openDialogueDrawer(ch.id));
      actionsWrap.appendChild(btnDlg);

      const btnExp = document.createElement('button');
      btnExp.className = 'btn btn-mini';
      btnExp.type = 'button';
      btnExp.textContent = '打包';
      btnExp.title = '匯出成單檔 .chibipack 方便分享';
      btnExp.addEventListener('click', async () => {
        if (!api || !api.exportChibiPack) return;
        const res = await api.exportChibiPack(ch.id);
        if (res && res.ok) {
          showToast(`已匯出 .chibipack（${Math.round(res.sizeBytes / 1024)} KB）`);
        } else if (res && !res.canceled) {
          showToast((res && res.error) || '匯出失敗');
        }
      });
      actionsWrap.appendChild(btnExp);

      if (ch.id === activeId) {
        const badge = document.createElement('span');
        badge.className = 'badge-active';
        badge.textContent = '使用中';
        actionsWrap.appendChild(badge);
      } else {
        const btn = document.createElement('button');
        btn.className = 'btn btn-mini';
        btn.type = 'button';
        btn.textContent = '切換';
        btn.addEventListener('click', async () => {
          const res = await api.runAction({ action: 'switch-char', id: ch.id });
          if (res && res.data) applyState(res.data, false);
          showToast(`已切換角色：${ch.name}`);
        });
        actionsWrap.appendChild(btn);
      }
      card.appendChild(actionsWrap);
      charGrid.appendChild(card);
    });

  }

  async function openDialogueDrawer(charId) {
    if (!api || !api.getDialogues || !dlgDrawer) return;
    const res = await api.getDialogues(charId);
    if (!res || !res.ok || !res.dialogues) {
      showToast((res && res.error) || '無法讀取角色台詞');
      return;
    }
    editingDialogueCharId = charId;
    editingDialogueCache = res.dialogues;
    dlgTitle.textContent = `台詞劇本：${res.name || charId}`;
    dlgEnHourly.checked = Boolean(res.dialogues.enableHourly);
    dlgEnHeadpat.checked = Boolean(res.dialogues.enableHeadpat);
    dlgEnCheek.checked = Boolean(res.dialogues.enableCheekPinch);
    dlgEnHolidays.checked = Boolean(res.dialogues.enableHolidays);
    dlgHeadpat.value = (res.dialogues.headpat || []).join('\n');
    dlgCheek.value = (res.dialogues.cheekPinch || []).join('\n');
    dlgMorning.value = ((res.dialogues.hourly && res.dialogues.hourly.morning) || []).join('\n');
    dlgEvening.value = ((res.dialogues.hourly && res.dialogues.hourly.lateNight) || []).join('\n');
    dlgDrawer.classList.add('is-open');
  }

  function renderPlugins(plugins) {
    if (!pluginList) return;
    pluginList.textContent = '';
    if (!plugins || plugins.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'plugin-card';
      empty.textContent = '目前 plugins/ 資料夾尚無外掛模組。點擊上方「開啟 plugins 資料夾」即可依 README 放入自訂外掛。';
      pluginList.appendChild(empty);
      return;
    }

    plugins.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'plugin-card';

      const head = document.createElement('div');
      head.className = 'plugin-card-head';

      const meta = document.createElement('div');
      meta.className = 'plugin-meta';
      const titleRow = document.createElement('div');
      titleRow.className = 'plugin-title-row';
      const nameEl = document.createElement('span');
      nameEl.className = 'plugin-name';
      nameEl.textContent = p.name;
      const verEl = document.createElement('span');
      verEl.className = 'plugin-ver';
      verEl.textContent = `v${p.version || '1.0.0'}`;
      titleRow.appendChild(nameEl);
      titleRow.appendChild(verEl);

      const descEl = document.createElement('div');
      descEl.className = 'plugin-desc';
      descEl.textContent = p.description || '';
      meta.appendChild(titleRow);
      meta.appendChild(descEl);

      const swLabel = document.createElement('label');
      swLabel.className = 'switch';
      const swInput = document.createElement('input');
      swInput.type = 'checkbox';
      swInput.checked = Boolean(p.enabled);
      const swTrack = document.createElement('span');
      swTrack.className = 'switch-track';
      swLabel.appendChild(swInput);
      swLabel.appendChild(swTrack);

      swInput.addEventListener('change', async () => {
        const res = await api.togglePlugin(p.id, swInput.checked);
        if (res && res.data) applyState(res.data, false);
        showToast(swInput.checked ? `已啟用外掛：${p.name}` : `已關閉外掛：${p.name}`);
      });

      head.appendChild(meta);
      head.appendChild(swLabel);
      card.appendChild(head);

      if (p.enabled && Array.isArray(p.settingsSchema) && p.settingsSchema.length > 0) {
        const cfgBox = document.createElement('div');
        cfgBox.className = 'plugin-cfg-box';
        const fieldRefs = {};

        p.settingsSchema.forEach((field) => {
          const row = document.createElement('div');
          row.className = 'plugin-cfg-row';
          const lbl = document.createElement('label');
          lbl.textContent = field.label || field.key;
          const inp = document.createElement(field.type === 'textarea' ? 'textarea' : 'input');
          if (field.type !== 'textarea') inp.type = field.type === 'date' ? 'date' : 'text';
          if (field.placeholder) inp.placeholder = field.placeholder;
          inp.value = (p.config && p.config[field.key] !== undefined ? p.config[field.key] : field.default) || '';
          fieldRefs[field.key] = inp;
          row.appendChild(lbl);
          row.appendChild(inp);
          cfgBox.appendChild(row);
        });

        const foot = document.createElement('div');
        foot.className = 'plugin-cfg-foot';
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-primary btn-mini';
        saveBtn.textContent = '套用設定';
        saveBtn.addEventListener('click', async () => {
          const nextCfg = {};
          for (const [k, el] of Object.entries(fieldRefs)) nextCfg[k] = el.value;
          const res = await api.savePluginConfig(p.id, nextCfg);
          if (res && res.data) applyState(res.data, false);
          showToast(`已更新「${p.name}」設定`);
        });
        foot.appendChild(saveBtn);
        cfgBox.appendChild(foot);
        card.appendChild(cfgBox);
      }

      pluginList.appendChild(card);
    });
  }

  function applyAiConfig(cfg) {
    if (!cfg) return;
    aiProvider.value = cfg.provider || 'gemini';
    aiBaseUrl.value = cfg.baseUrl || '';
    aiModel.value = cfg.model || '';
    aiApiKey.value = '';
    aiApiKey.placeholder = cfg.hasApiKey
      ? `已安全儲存（${cfg.apiKeyMasked || '****'}），留空即保持不變`
      : '貼上你的 API Key（不會隨分享包外洩）';

    const mode = cfg.keyStorageMode || 'none';
    if (mode === 'session_only') {
      aiKeyStatus.textContent = '僅本次暫存（未加密寫入磁碟）';
      aiSecWarn.classList.add('is-visible');
    } else if (cfg.hasApiKey) {
      aiKeyStatus.textContent =
        (latestData && latestData.platform && latestData.platform.keyEncryptionLabel) ||
        '已透過系統級加密保護';
      aiSecWarn.classList.remove('is-visible');
    } else {
      aiKeyStatus.textContent = '尚未填入金鑰（免金鑰模式運作中）';
      aiSecWarn.classList.remove('is-visible');
    }

    aiPersona.value = cfg.persona || '';
    aiPersonaCount.textContent = `${aiPersona.value.length} / 4000`;
    swAiCtx.checked = cfg.allowContext !== false;
    swAiTools.checked = cfg.allowTools !== false;
    swAiSys.checked = cfg.allowSystemTools !== false;
    aiDirty = false;
  }

  function applyState(data, updateAi = true) {
    if (!data || !data.state) return;
    latestData = data;
    const s = data.state;

    if (s.customTheme) {
      syncCustomPickers(s.customTheme);
    }
    syncControlTheme(s.uiTheme, s.customTheme || customColorDraft);
    syncSeg(segSize, s.sizeKey);
    syncSeg(segPosture, s.posture);
    if (btnPostureSit) btnPostureSit.disabled = !s.canSit;
    syncSeg(segMode, s.mode);
    swSfx.checked = Boolean(s.sfxEnabled);

    // Displays dropdown
    selDisplay.textContent = '';
    const displays = data.displays || [];
    displays.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = String(d.index);
      opt.textContent = d.label;
      if (d.index === s.displayIndex) opt.selected = true;
      selDisplay.appendChild(opt);
    });
    selDisplay.disabled = displays.length <= 1;

    // Widgets
    swMusic.checked = Boolean(s.musicBarEnabled);
    swLyrics.checked = Boolean(s.lyricsEnabled);
    swBeat.checked = Boolean(s.musicBeatEnabled);
    swSedentary.checked = Boolean(s.sedentaryEnabled);
    swFsHide.checked = Boolean(s.fullscreenAutoHide);
    swEcoFps.checked = Boolean(s.ecoIdleFps);
    btnPomoToggle.textContent = s.pomodoroActive ? '結束番茄鐘計時' : '開始 25 分鐘番茄鐘';

    // Characters & Plugins
    renderCharacters(data.characters || [], s.characterId);
    renderPlugins(data.plugins || []);

    // System
    swAutolaunch.checked = Boolean(s.autoLaunch);
    swLock.checked = Boolean(s.clickThroughLock);
    swHidden.checked = Boolean(s.isHidden);
    if (swAutoUpdate) swAutoUpdate.checked = s.autoCheckUpdates !== false;
    if (data.updateState) renderUpdateState(data.updateState);

    // Sidebar status badge
    petStatusDot.className = 'status-dot';
    if (!data.characters || data.characters.length === 0) {
      petStatusDot.classList.add('is-muted');
      petStatusText.textContent = '尚未匯入角色包';
    } else if (s.isHidden) {
      petStatusDot.classList.add('is-muted');
      petStatusText.textContent = '桌寵已暫時隱藏';
    } else if (s.clickThroughLock) {
      petStatusDot.classList.add('is-warn');
      petStatusText.textContent = '已鎖定滑鼠穿透';
    } else {
      petStatusText.textContent = '桌寵執行中';
    }

    if (updateAi && data.aiConfig && !aiDirty) {
      applyAiConfig(data.aiConfig);
    }
  }

  async function patchState(patch) {
    if (!api) return;
    const next = await api.updateState(patch);
    applyState(next, false);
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
      const t = card.dataset.themePick;
      syncControlTheme(t, customColorDraft);
      if (t === 'custom') {
        patchState({ uiTheme: 'custom', customTheme: customColorDraft });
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

  const onRangeInput = () => {
    applyRgb100Change(rgbRRange.value, rgbGRange.value, rgbBRange.value);
  };
  const onNumInput = () => {
    applyRgb100Change(rgbRNum.value, rgbGNum.value, rgbBNum.value);
  };
  [rgbRRange, rgbGRange, rgbBRange].forEach((el) => el && el.addEventListener('input', onRangeInput));
  [rgbRNum, rgbGNum, rgbBNum].forEach((el) => el && el.addEventListener('change', onNumInput));

  if (rgbTextAuto) {
    rgbTextAuto.addEventListener('click', () => {
      customColorDraft = { ...customColorDraft, text: '' };
      syncCustomPickers(customColorDraft);
      scheduleCustomSync();
    });
  }
  if (customResetBtn) {
    customResetBtn.addEventListener('click', () => {
      const def = window.ChibiTheme ? { ...window.ChibiTheme.DEFAULT_CUSTOM } : { bg: '#F6F8F7', accent: '#0F766E', text: '' };
      syncCustomPickers(def);
      syncControlTheme('custom', def);
      patchState({ uiTheme: 'custom', customTheme: def });
      showToast('已重設自訂色彩');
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

  selDisplay.addEventListener('change', () => {
    const idx = parseInt(selDisplay.value, 10);
    if (Number.isInteger(idx)) patchState({ displayIndex: idx });
  });

  // Switches
  swSfx.addEventListener('change', () => patchState({ sfxEnabled: swSfx.checked }));
  swMusic.addEventListener('change', () => patchState({ musicBarEnabled: swMusic.checked }));
  swLyrics.addEventListener('change', () => patchState({ lyricsEnabled: swLyrics.checked }));
  swBeat.addEventListener('change', () => patchState({ musicBeatEnabled: swBeat.checked }));
  swSedentary.addEventListener('change', () => patchState({ sedentaryEnabled: swSedentary.checked }));
  swFsHide.addEventListener('change', () => patchState({ fullscreenAutoHide: swFsHide.checked }));
  swEcoFps.addEventListener('change', () => patchState({ ecoIdleFps: swEcoFps.checked }));
  function renderUpdateState(u) {
    if (!u || !updateCard) return;
    const curVer = u.currentVersion || '2.0.0';
    updTitle.textContent = `軟體同步更新（v${curVer}）`;
    const isAvail = u.status === 'available';
    const isReady = u.status === 'ready-restart';
    const hasBadge = isAvail || isReady;

    updateCard.classList.toggle('is-available', hasBadge);
    if (navSystemBtn) navSystemBtn.classList.toggle('has-badge', hasBadge);

    updPill.className = 'update-pill';
    btnUpdCheck.disabled = u.status === 'checking' || u.status === 'downloading';
    btnUpdAction.disabled = u.status === 'downloading';

    if (u.status === 'checking') {
      updPill.textContent = '檢查中…';
      updSub.textContent = '正在連線 GitHub Releases 確認最新版本…';
      btnUpdAction.style.display = 'none';
    } else if (u.status === 'downloading') {
      updPill.textContent = '同步中…';
      updSub.textContent = '正在下載輕量程式碼補丁並校驗完整性，請稍候…';
      btnUpdAction.style.display = 'none';
    } else if (isReady) {
      updPill.classList.add('is-new');
      updPill.textContent = `v${u.latestVersion} 已就緒`;
      updSub.textContent = '更新檔案已套用並完成完整性校驗（角色與設定均已保留），重啟後立即生效。';
      btnUpdAction.textContent = '立即重啟套用';
      btnUpdAction.dataset.mode = 'relaunch';
      btnUpdAction.style.display = 'inline-flex';
    } else if (isAvail) {
      updPill.classList.add('is-new');
      updPill.textContent = `發現新版 v${u.latestVersion}`;
      if (u.requiresFullDownload) {
        updSub.textContent = '此版本包含底層執行環境升級，請前往發佈頁面下載完整新版壓縮包。';
        btnUpdAction.textContent = '前往下載新版';
        btnUpdAction.dataset.mode = 'open-release';
      } else {
        const kb = u.patchSizeBytes ? `${Math.max(1, Math.round(u.patchSizeBytes / 1024))} KB` : '輕量補丁';
        updSub.textContent = `可直接一鍵同步（${kb}），完全保留您的角色包、API Key 與設定。`;
        btnUpdAction.textContent = '一鍵更新';
        btnUpdAction.dataset.mode = 'install';
      }
      btnUpdAction.style.display = 'inline-flex';
    } else if (u.status === 'up-to-date') {
      updPill.classList.add('is-ok');
      updPill.textContent = '已是最新';
      updSub.textContent = `目前執行的是最新版本 v${curVer}。`;
      btnUpdAction.style.display = 'none';
    } else if (u.status === 'error') {
      updPill.classList.add('is-err');
      updPill.textContent = '檢查失敗';
      updSub.textContent = u.error || '無法連線至 GitHub，請稍後再試。';
      btnUpdAction.style.display = 'none';
    } else {
      updPill.textContent = '尚未檢查';
      updSub.textContent = '連接 GitHub Releases 自動同步新版程式，完整保留您的角色包、API Key 與設定。';
      btnUpdAction.style.display = 'none';
    }

    const showNotes = Boolean((isAvail || isReady) && u.releaseNotes);
    updNotes.classList.toggle('is-visible', showNotes);
    updNotes.textContent = showNotes ? u.releaseNotes : '';

    if (u.lastCheckedAt) {
      const t = new Date(u.lastCheckedAt);
      const hh = String(t.getHours()).padStart(2, '0');
      const mm = String(t.getMinutes()).padStart(2, '0');
      updMeta.textContent = `上次檢查：${hh}:${mm}`;
    } else {
      updMeta.textContent = '來源：GitHub Releases';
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
      if (!api || !api.checkForUpdates) return;
      const st = await api.checkForUpdates();
      if (st) renderUpdateState(st);
      if (st && st.status === 'up-to-date') showToast(`目前已是最新版本 v${st.currentVersion}`);
      else if (st && st.status === 'available') showToast(`發現新版 v${st.latestVersion}`);
      else if (st && st.status === 'error') showToast(st.error || '檢查更新失敗');
    });
  }

  if (btnUpdAction) {
    btnUpdAction.addEventListener('click', async () => {
      if (!api) return;
      const mode = btnUpdAction.dataset.mode;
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
        if (res && res.ok) showToast(`已同步 v${res.version}，點擊「立即重啟套用」即可生效`);
        else if (res && res.error) showToast(res.error);
      }
    });
  }

  if (btnUpdRelease) {
    btnUpdRelease.addEventListener('click', () => {
      if (api && api.openReleasePage) api.openReleasePage();
    });
  }

  // Pomodoro quick toggle
  btnPomoToggle.addEventListener('click', async () => {
    const active = Boolean(latestData && latestData.state && latestData.state.pomodoroActive);
    const res = await api.runAction({ action: 'start-pomodoro', mode: active ? 'stop' : 'focus', minutes: 25 });
    if (res && res.message) showToast(res.message);
  });

  // .chibipack one-click drag & drop + file picker installer
  async function handleInstallChibiPack(filePath = '') {
    if (!api || !api.installChibiPack) return;
    const res = await api.installChibiPack(filePath);
    if (res && res.ok) {
      if (res.data) applyState(res.data, false);
      showToast(`已安裝並切換角色：${res.name || res.id}`);
    } else if (res && !res.canceled) {
      showToast((res && res.error) || '安裝 .chibipack 失敗');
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
    chibipackDropzone.addEventListener('dragleave', () => {
      chibipackDropzone.classList.remove('is-dragover');
    });
    chibipackDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      chibipackDropzone.classList.remove('is-dragover');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      const fp = api && api.getPathForFile ? api.getPathForFile(file) : '';
      if (!fp) {
        showToast('無法取得檔案路徑，請改點「選擇檔案安裝」');
        return;
      }
      handleInstallChibiPack(fp);
    });
  }

  // Dialogues script drawer save / close
  if (dlgClose && dlgDrawer) {
    dlgClose.addEventListener('click', () => dlgDrawer.classList.remove('is-open'));
  }
  if (dlgSave) {
    dlgSave.addEventListener('click', async () => {
      if (!editingDialogueCharId || !api || !api.saveDialogues) return;
      const splitLines = (v) =>
        String(v || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
      const base = editingDialogueCache || {};
      const nextDlg = {
        ...base,
        enableHourly: dlgEnHourly.checked,
        enableHeadpat: dlgEnHeadpat.checked,
        enableCheekPinch: dlgEnCheek.checked,
        enableHolidays: dlgEnHolidays.checked,
        headpat: splitLines(dlgHeadpat.value),
        cheekPinch: splitLines(dlgCheek.value),
        hourly: {
          ...(base.hourly || {}),
          morning: splitLines(dlgMorning.value),
          lateNight: splitLines(dlgEvening.value),
        },
      };
      const res = await api.saveDialogues(editingDialogueCharId, nextDlg);
      if (res && res.ok) {
        editingDialogueCache = res.dialogues;
        showToast('已儲存角色台詞劇本並即時生效');
      } else {
        showToast((res && res.error) || '儲存劇本失敗');
      }
    });
  }

  // Generic action buttons
  document.querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      const res = await api.runAction({ action: act });
      if (res && res.data) applyState(res.data, false);
      if (res && res.message) showToast(res.message);
    });
  });

  // AI Form Logic
  const markAiDirty = () => { aiDirty = true; };
  aiProvider.addEventListener('change', () => {
    markAiDirty();
    const p = PROVIDERS[aiProvider.value];
    if (p && p.baseUrl) {
      aiBaseUrl.value = p.baseUrl;
      if (p.model) aiModel.value = p.model;
    }
    aiModelChips.textContent = '';
  });
  [aiBaseUrl, aiApiKey, aiModel, aiPersona, swAiCtx, swAiTools, swAiSys].forEach((el) => {
    el.addEventListener('input', markAiDirty);
    el.addEventListener('change', markAiDirty);
  });

  aiPersona.addEventListener('input', () => {
    aiPersonaCount.textContent = `${aiPersona.value.length} / 4000`;
  });

  document.querySelectorAll('[data-persona]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const key = chip.dataset.persona;
      const presets = (window.ChibiPresets && window.ChibiPresets.PERSONA_PRESETS) || {};
      aiPersona.value = (key && presets[key] && presets[key].text) || '';
      aiPersonaCount.textContent = `${aiPersona.value.length} / 4000`;
      markAiDirty();
    });
  });

  aiKeyEye.addEventListener('click', () => {
    const show = aiApiKey.type === 'password';
    aiApiKey.type = show ? 'text' : 'password';
    aiKeyEye.textContent = show ? '隱藏' : '顯示';
  });

  aiKeyPaste.addEventListener('click', async () => {
    if (!api) return;
    const text = await api.readClipboard();
    if (text) {
      aiApiKey.value = text;
      markAiDirty();
      showToast('已貼上金鑰');
    } else {
      showToast('剪貼簿目前沒有文字');
    }
  });

  aiReencrypt.addEventListener('click', async () => {
    if (!api) return;
    const res = await api.reencryptKey();
    if (res && res.ok) {
      showToast('金鑰已重新完成系統級加密');
      aiSecWarn.classList.remove('is-visible');
      aiKeyStatus.textContent = '已透過 Windows 系統級加密保護';
    } else {
      showToast((res && res.error) || '重新加密失敗');
    }
  });

  function buildAiDraft() {
    return {
      provider: aiProvider.value,
      baseUrl: aiBaseUrl.value.trim(),
      model: aiModel.value.trim(),
      apiKey: aiApiKey.value.trim() || undefined,
      persona: aiPersona.value,
      allowContext: swAiCtx.checked,
      allowTools: swAiTools.checked,
      allowSystemTools: swAiSys.checked,
    };
  }

  aiFetchModels.addEventListener('click', async () => {
    if (!api) return;
    aiFetchModels.disabled = true;
    aiStatusMsg.className = 'status-msg';
    aiStatusMsg.textContent = '正在讀取可用模型列表...';
    try {
      const res = await api.listModels(buildAiDraft());
      aiModelChips.textContent = '';
      if (res && res.ok && Array.isArray(res.models) && res.models.length > 0) {
        res.models.slice(0, 12).forEach((m) => {
          const c = document.createElement('button');
          c.type = 'button';
          c.className = 'chip';
          c.textContent = m;
          c.addEventListener('click', () => {
            aiModel.value = m;
            markAiDirty();
          });
          aiModelChips.appendChild(c);
        });
        aiStatusMsg.className = 'status-msg is-ok';
        aiStatusMsg.textContent = `已載入 ${res.models.length} 個可用模型，點選標籤即可套用。`;
      } else {
        aiStatusMsg.className = 'status-msg is-err';
        aiStatusMsg.textContent = (res && res.error) || '未能取得模型清單，請檢查金鑰與網址。';
      }
    } finally {
      aiFetchModels.disabled = false;
    }
  });

  aiTestConn.addEventListener('click', async () => {
    if (!api) return;
    aiTestConn.disabled = true;
    aiStatusMsg.className = 'status-msg';
    aiStatusMsg.textContent = '正在測試連線...';
    try {
      const res = await api.testConnection(buildAiDraft());
      if (res && res.ok) {
        aiStatusMsg.className = 'status-msg is-ok';
        aiStatusMsg.textContent = `連線成功（${res.latencyMs || 0} ms）`;
      } else {
        aiStatusMsg.className = 'status-msg is-err';
        aiStatusMsg.textContent = (res && res.error) || '連線失敗，請檢查 API 設定。';
      }
    } finally {
      aiTestConn.disabled = false;
    }
  });

  aiSaveBtn.addEventListener('click', async () => {
    if (!api) return;
    aiSaveBtn.disabled = true;
    try {
      const saved = await api.saveAiConfig(buildAiDraft());
      if (saved) applyAiConfig(saved);
      aiStatusMsg.className = 'status-msg is-ok';
      aiStatusMsg.textContent = 'AI 設定已安全儲存。';
      showToast('已儲存 AI 設定');
    } catch (err) {
      aiStatusMsg.className = 'status-msg is-err';
      aiStatusMsg.textContent = err.message || '儲存失敗';
    } finally {
      aiSaveBtn.disabled = false;
    }
  });

  // IPC Subscriptions
  if (api) {
    api.onStateSync((data) => applyState(data, !aiDirty));
    api.onSetTab((tab) => setTab(tab));
    if (api.onUpdateState) api.onUpdateState((st) => renderUpdateState(st));
    api.getAll().then((data) => applyState(data, true)).catch(() => {});
  }

  // QC Hook for real Electron visual inspection
  window.__controlQC = {
    setTheme: (t, custom) => {
      if (custom) syncCustomPickers(custom);
      syncControlTheme(t, custom);
    },
    setTab: (tab) => setTab(tab),
    setDemoData: (data) => applyState(data, true),
  };
})();
