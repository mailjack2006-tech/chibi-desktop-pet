(() => {
  'use strict';

  const api = window.chatAPI;
  const root = document.documentElement;

  const tabChat = document.getElementById('tab-chat');
  const tabSettings = document.getElementById('tab-settings');
  const paneChat = document.getElementById('pane-chat');
  const paneSettings = document.getElementById('pane-settings');

  const modelDot = document.getElementById('model-dot');
  const modelLabel = document.getElementById('model-label');
  const btnOpenHub = document.getElementById('btn-open-hub');
  const btnClose = document.getElementById('btn-close');

  const feed = document.getElementById('feed');
  const emptyState = document.getElementById('empty-state');
  const emptyAvatar = document.getElementById('empty-avatar');
  const emptyTitle = document.getElementById('empty-title');
  const emptySub = document.getElementById('empty-sub');

  const attachBar = document.getElementById('attach-bar');
  const attachThumb = document.getElementById('attach-thumb');
  const attachRemove = document.getElementById('attach-remove');

  const btnPlus = document.getElementById('btn-plus');
  const plusMenu = document.getElementById('plus-menu');
  const composer = document.getElementById('composer');
  const btnSend = document.getElementById('btn-send');
  const iconSend = document.getElementById('icon-send');
  const iconStop = document.getElementById('icon-stop');

  // Inline Settings controls
  const cfgProvider = document.getElementById('cfg-provider');
  const cfgBaseUrl = document.getElementById('cfg-baseurl');
  const cfgApiKey = document.getElementById('cfg-apikey');
  const cfgKeyMeta = document.getElementById('cfg-key-meta');
  const cfgKeyEye = document.getElementById('cfg-key-eye');
  const cfgKeyPaste = document.getElementById('cfg-key-paste');
  const cfgSecWarn = document.getElementById('cfg-sec-warn');
  const cfgReencrypt = document.getElementById('cfg-reencrypt');
  const cfgModel = document.getElementById('cfg-model');
  const cfgFetchModels = document.getElementById('cfg-fetch-models');
  const cfgTest = document.getElementById('cfg-test');
  const cfgModelChips = document.getElementById('cfg-model-chips');
  const cfgPersona = document.getElementById('cfg-persona');
  const cfgPersonaCount = document.getElementById('cfg-persona-count');
  const cfgCtx = document.getElementById('cfg-ctx');
  const cfgTools = document.getElementById('cfg-tools');
  const cfgSys = document.getElementById('cfg-sys');
  const cfgStatus = document.getElementById('cfg-status');
  const cfgSave = document.getElementById('cfg-save');

  const PROVIDERS = (window.ChibiPresets && window.ChibiPresets.PROVIDER_PRESETS) || {};

  let isStreaming = false;
  let pendingImage = '';
  let activeAssistantRow = null;
  let activeAssistantTextEl = null;
  let activeAssistantBuf = '';

  function setTab(tab) {
    const isSettings = tab === 'settings';
    tabChat.classList.toggle('is-active', !isSettings);
    tabSettings.classList.toggle('is-active', isSettings);
    paneChat.classList.toggle('is-active', !isSettings);
    paneSettings.classList.toggle('is-active', isSettings);
    closePlusMenu();
    if (!isSettings) setTimeout(() => composer.focus(), 30);
  }

  function closePlusMenu() {
    plusMenu.classList.remove('is-open');
  }

  function setStreaming(streaming) {
    isStreaming = Boolean(streaming);
    btnSend.classList.toggle('is-stop', isStreaming);
    iconSend.style.display = isStreaming ? 'none' : 'block';
    iconStop.style.display = isStreaming ? 'block' : 'none';
    btnSend.title = isStreaming ? '停止回覆' : '傳送（Enter）';
  }

  function setAttachment(dataUrl) {
    pendingImage = dataUrl && dataUrl.startsWith('data:image/') ? dataUrl : '';
    if (pendingImage) {
      attachThumb.src = pendingImage;
      attachBar.classList.add('is-visible');
    } else {
      attachThumb.removeAttribute('src');
      attachBar.classList.remove('is-visible');
    }
  }

  function autoSizeComposer() {
    composer.style.height = 'auto';
    composer.style.height = Math.min(112, Math.max(32, composer.scrollHeight)) + 'px';
  }

  function scrollToBottom() {
    feed.scrollTop = feed.scrollHeight;
  }

  function renderFormattedText(el, raw) {
    el.textContent = '';
    const text = String(raw || '');
    const lines = text.split('\n');
    lines.forEach((line, li) => {
      if (li > 0) el.appendChild(document.createElement('br'));
      const parts = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
      parts.forEach((seg) => {
        if (!seg) return;
        if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
          const c = document.createElement('code');
          c.textContent = seg.slice(1, -1);
          el.appendChild(c);
        } else if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
          const b = document.createElement('strong');
          b.textContent = seg.slice(2, -2);
          el.appendChild(b);
        } else {
          el.appendChild(document.createTextNode(seg));
        }
      });
    });
  }

  function hideEmptyState() {
    if (emptyState) emptyState.style.display = 'none';
  }

  function appendUserMessage(text, imgUrl) {
    hideEmptyState();
    const row = document.createElement('div');
    row.className = 'msg-row is-user';
    if (imgUrl) {
      const img = document.createElement('img');
      img.className = 'msg-img';
      img.src = imgUrl;
      img.alt = '附圖';
      row.appendChild(img);
    }
    if (text) {
      const pill = document.createElement('div');
      pill.className = 'user-pill';
      pill.textContent = text;
      row.appendChild(pill);
    }
    feed.appendChild(row);
    scrollToBottom();
  }

  function beginAssistantRow() {
    hideEmptyState();
    const row = document.createElement('div');
    row.className = 'msg-row is-assistant';
    const dots = document.createElement('div');
    dots.className = 'typing-dots';
    dots.innerHTML = '<span></span><span></span><span></span>';
    row.appendChild(dots);
    feed.appendChild(row);
    activeAssistantRow = row;
    activeAssistantTextEl = null;
    activeAssistantBuf = '';
    scrollToBottom();
    return row;
  }

  function ensureAssistantTextEl() {
    if (!activeAssistantRow) beginAssistantRow();
    const dots = activeAssistantRow.querySelector('.typing-dots');
    if (dots) dots.remove();
    if (!activeAssistantTextEl) {
      activeAssistantTextEl = document.createElement('div');
      activeAssistantTextEl.className = 'assistant-text';
      activeAssistantRow.appendChild(activeAssistantTextEl);
    }
    return activeAssistantTextEl;
  }

  function appendConfirmRow(confirm) {
    if (!activeAssistantRow) beginAssistantRow();
    const dots = activeAssistantRow.querySelector('.typing-dots');
    if (dots) dots.remove();

    const bar = document.createElement('div');
    bar.className = 'confirm-row';

    const info = document.createElement('div');
    info.className = 'confirm-info';
    const icon = document.createElement('span');
    icon.className = 'confirm-icon';
    icon.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>';
    const txt = document.createElement('span');
    txt.className = 'confirm-text';
    txt.textContent = confirm.detail ? `${confirm.title}` : (confirm.title || '確認執行');
    txt.title = confirm.detail || confirm.title || '';
    info.appendChild(icon);
    info.appendChild(txt);

    const btns = document.createElement('div');
    btns.className = 'confirm-btns';

    const btnOk = document.createElement('button');
    btnOk.type = 'button';
    btnOk.className = 'btn btn-primary';
    btnOk.textContent = '確認開啟';

    const btnNo = document.createElement('button');
    btnNo.type = 'button';
    btnNo.className = 'btn';
    btnNo.textContent = '取消';

    btnOk.addEventListener('click', async () => {
      btnOk.disabled = true;
      btnNo.disabled = true;
      const res = api ? await api.confirmAction(confirm.id) : { ok: true, label: '已開啟' };
      btns.remove();
      const done = document.createElement('span');
      done.className = 'confirm-done' + (res && res.ok ? ' is-ok' : '');
      done.textContent = res && res.ok ? (res.label || '已執行') : ((res && res.error) || '失敗');
      bar.appendChild(done);
    });

    btnNo.addEventListener('click', () => {
      if (api) api.cancelAction(confirm.id);
      btns.remove();
      const done = document.createElement('span');
      done.className = 'confirm-done';
      done.textContent = '已取消';
      bar.appendChild(done);
    });

    btns.appendChild(btnOk);
    btns.appendChild(btnNo);
    bar.appendChild(info);
    bar.appendChild(btns);
    activeAssistantRow.appendChild(bar);
    scrollToBottom();
  }

  function handleStreamEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'delta') {
      activeAssistantBuf += ev.text || '';
      const el = ensureAssistantTextEl();
      renderFormattedText(el, activeAssistantBuf);
      scrollToBottom();
    } else if (ev.type === 'tool') {
      if (!activeAssistantRow) beginAssistantRow();
      const dots = activeAssistantRow.querySelector('.typing-dots');
      if (dots) dots.remove();
      const tag = document.createElement('div');
      tag.className = 'tool-tag ' + (ev.ok === false ? 'is-fail' : 'is-ok');
      tag.textContent = `${ev.ok === false ? '×' : '✓'} ${ev.label || '已完成操作'}`;
      activeAssistantRow.appendChild(tag);
      scrollToBottom();
    } else if (ev.type === 'confirm' && ev.confirm) {
      appendConfirmRow(ev.confirm);
    } else if (ev.type === 'done') {
      const finalText = ev.text !== undefined ? ev.text : activeAssistantBuf;
      if (finalText) {
        const el = ensureAssistantTextEl();
        renderFormattedText(el, finalText);
      } else if (activeAssistantRow) {
        const dots = activeAssistantRow.querySelector('.typing-dots');
        if (dots) dots.remove();
      }
      setStreaming(false);
      activeAssistantRow = null;
      activeAssistantTextEl = null;
      activeAssistantBuf = '';
      scrollToBottom();
    } else if (ev.type === 'error') {
      const el = ensureAssistantTextEl();
      el.classList.add('is-err');
      el.textContent = ev.message || '呼叫失敗，請檢查設定或網路狀態。';
      setStreaming(false);
      activeAssistantRow = null;
      activeAssistantTextEl = null;
      activeAssistantBuf = '';
      scrollToBottom();
    }
  }

  function sendCurrent() {
    if (isStreaming) {
      if (api) api.abortStream();
      setStreaming(false);
      return;
    }
    const text = composer.value.trim();
    const img = pendingImage;
    if (!text && !img) return;
    composer.value = '';
    autoSizeComposer();
    setAttachment('');
    appendUserMessage(text, img);
    beginAssistantRow();
    setStreaming(true);
    if (api) api.sendMessage({ text, imageDataUrl: img });
  }

  function applyConfig(cfg) {
    if (!cfg) return;
    const ready = Boolean(cfg.hasApiKey || cfg.provider === 'ollama');
    modelDot.classList.toggle('is-ai', ready);
    modelLabel.textContent = ready ? (cfg.model || cfg.provider || 'AI 模式') : '本機助理';

    cfgProvider.value = cfg.provider || 'gemini';
    cfgBaseUrl.value = cfg.baseUrl || '';
    cfgModel.value = cfg.model || '';
    cfgApiKey.value = '';
    cfgApiKey.placeholder = cfg.hasApiKey ? `已加密儲存（${cfg.apiKeyMasked || '****'}）` : '貼上 API Key';

    if (cfg.keyStorageMode === 'session_only') {
      cfgKeyMeta.textContent = '僅暫存記憶體';
      cfgSecWarn.classList.add('is-visible');
    } else if (cfg.hasApiKey) {
      cfgKeyMeta.textContent = '系統級加密保護';
      cfgSecWarn.classList.remove('is-visible');
    } else {
      cfgKeyMeta.textContent = '選填（免金鑰亦可執行指令）';
      cfgSecWarn.classList.remove('is-visible');
    }

    cfgPersona.value = cfg.persona || '';
    cfgPersonaCount.textContent = `${cfgPersona.value.length} / 4000`;
    cfgCtx.checked = cfg.allowContext !== false;
    cfgTools.checked = cfg.allowTools !== false;
    cfgSys.checked = cfg.allowSystemTools !== false;
  }

  function applyContext(ctx) {
    if (!ctx) return;
    if (ctx.avatarUrl && emptyAvatar) {
      emptyAvatar.src = ctx.avatarUrl;
      emptyAvatar.style.display = 'block';
    }
    if (ctx.characterName && emptyTitle) {
      emptyTitle.textContent = `${ctx.characterName} 隨時待命`;
    }
  }

  function buildDraftConfig() {
    return {
      provider: cfgProvider.value,
      baseUrl: cfgBaseUrl.value.trim(),
      model: cfgModel.value.trim(),
      apiKey: cfgApiKey.value.trim() || undefined,
      persona: cfgPersona.value,
      allowContext: cfgCtx.checked,
      allowTools: cfgTools.checked,
      allowSystemTools: cfgSys.checked,
    };
  }

  // Events
  tabChat.addEventListener('click', () => setTab('chat'));
  tabSettings.addEventListener('click', () => setTab('settings'));
  btnClose.addEventListener('click', () => api && api.close());
  btnOpenHub.addEventListener('click', () => api && api.openControlCenter('appearance'));
  document.getElementById('btn-hub-footer').addEventListener('click', () => api && api.openControlCenter('ai'));

  btnPlus.addEventListener('click', (e) => {
    e.stopPropagation();
    plusMenu.classList.toggle('is-open');
  });
  document.addEventListener('click', (e) => {
    if (!plusMenu.contains(e.target) && e.target !== btnPlus) closePlusMenu();
  });

  document.getElementById('act-snip').addEventListener('click', () => {
    closePlusMenu();
    if (api) api.startSnip();
  });

  document.getElementById('act-screen').addEventListener('click', async () => {
    closePlusMenu();
    if (!api) return;
    const url = await api.captureScreen();
    if (url) setAttachment(url);
  });

  document.getElementById('act-clear').addEventListener('click', () => {
    closePlusMenu();
    if (api) api.clearHistory();
    feed.querySelectorAll('.msg-row').forEach((el) => el.remove());
    if (emptyState) emptyState.style.display = 'flex';
  });

  document.getElementById('act-hub').addEventListener('click', () => {
    closePlusMenu();
    if (api) api.openControlCenter('appearance');
  });

  attachRemove.addEventListener('click', () => setAttachment(''));

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      composer.value = chip.dataset.prompt || '';
      sendCurrent();
    });
  });

  composer.addEventListener('input', autoSizeComposer);
  composer.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendCurrent();
    } else if (e.key === 'Escape') {
      closePlusMenu();
      if (api) api.close();
    }
  });
  btnSend.addEventListener('click', sendCurrent);

  // Settings form events
  cfgProvider.addEventListener('change', () => {
    const p = PROVIDERS[cfgProvider.value];
    if (p && p.baseUrl) {
      cfgBaseUrl.value = p.baseUrl;
      if (p.model) cfgModel.value = p.model;
    }
    cfgModelChips.textContent = '';
  });

  cfgPersona.addEventListener('input', () => {
    cfgPersonaCount.textContent = `${cfgPersona.value.length} / 4000`;
  });

  cfgKeyEye.addEventListener('click', () => {
    const show = cfgApiKey.type === 'password';
    cfgApiKey.type = show ? 'text' : 'password';
    cfgKeyEye.textContent = show ? '隱藏' : '顯示';
  });

  cfgKeyPaste.addEventListener('click', async () => {
    if (!api) return;
    const text = await api.readClipboard();
    if (text) cfgApiKey.value = text;
  });

  cfgReencrypt.addEventListener('click', async () => {
    if (!api) return;
    const res = await api.reencryptKey();
    if (res && res.ok) {
      cfgSecWarn.classList.remove('is-visible');
      cfgKeyMeta.textContent = '系統級加密保護';
      cfgStatus.className = 'status-line is-ok';
      cfgStatus.textContent = '已完成重新加密。';
    }
  });

  cfgFetchModels.addEventListener('click', async () => {
    if (!api) return;
    cfgFetchModels.disabled = true;
    cfgStatus.className = 'status-line';
    cfgStatus.textContent = '讀取模型中...';
    try {
      const res = await api.listModels(buildDraftConfig());
      cfgModelChips.textContent = '';
      if (res && res.ok && Array.isArray(res.models) && res.models.length > 0) {
        res.models.slice(0, 10).forEach((m) => {
          const c = document.createElement('button');
          c.type = 'button';
          c.className = 'chip';
          c.textContent = m;
          c.addEventListener('click', () => { cfgModel.value = m; });
          cfgModelChips.appendChild(c);
        });
        cfgStatus.className = 'status-line is-ok';
        cfgStatus.textContent = `已載入 ${res.models.length} 個模型`;
      } else {
        cfgStatus.className = 'status-line is-err';
        cfgStatus.textContent = (res && res.error) || '讀取失敗';
      }
    } finally {
      cfgFetchModels.disabled = false;
    }
  });

  cfgTest.addEventListener('click', async () => {
    if (!api) return;
    cfgTest.disabled = true;
    cfgStatus.className = 'status-line';
    cfgStatus.textContent = '測試連線中...';
    try {
      const res = await api.testConnection(buildDraftConfig());
      if (res && res.ok) {
        cfgStatus.className = 'status-line is-ok';
        cfgStatus.textContent = `連線成功（${res.latencyMs || 0} ms）`;
      } else {
        cfgStatus.className = 'status-line is-err';
        cfgStatus.textContent = (res && res.error) || '連線失敗';
      }
    } finally {
      cfgTest.disabled = false;
    }
  });

  cfgSave.addEventListener('click', async () => {
    if (!api) return;
    cfgSave.disabled = true;
    try {
      const saved = await api.saveConfig(buildDraftConfig());
      if (saved) applyConfig(saved);
      cfgStatus.className = 'status-line is-ok';
      cfgStatus.textContent = '設定已儲存';
    } catch (err) {
      cfgStatus.className = 'status-line is-err';
      cfgStatus.textContent = err.message || '儲存失敗';
    } finally {
      cfgSave.disabled = false;
    }
  });

  // IPC Subscriptions
  if (api) {
    api.onStreamEvent(handleStreamEvent);
    api.onThemeSync((payload) => window.ChibiTheme.applyPayload(root, payload));
    api.onConfigSync(applyConfig);
    api.onContextSync(applyContext);
    api.onSetTab((t) => setTab(t));
    api.onFocusInput(() => setTimeout(() => composer.focus(), 40));
    api.onAttachSnip((payload) => {
      if (!payload) return;
      setTab('chat');
      if (payload.imageDataUrl) setAttachment(payload.imageDataUrl);
      if (payload.prompt) {
        composer.value = payload.prompt;
        autoSizeComposer();
        composer.focus();
      }
    });
    api.getInit().then((data) => {
      if (!data) return;
      window.ChibiTheme.applyPayload(root, data.uiTheme, data.customTheme);
      applyConfig(data.config);
      applyContext(data.context);
    }).catch(() => {});
  }

  // QC Hook for real Electron visual inspection
  window.__chatQC = {
    setTheme: (t, custom) => window.ChibiTheme.applyPayload(root, t, custom),
    setTab: (tab) => setTab(tab),
    demoConversation: () => {
      feed.querySelectorAll('.msg-row').forEach((el) => el.remove());
      appendUserMessage('幫我開 B站', '');
      beginAssistantRow();
      handleStreamEvent({ type: 'delta', text: '好的，即將為您開啟 Bilibili 網頁版。' });
      handleStreamEvent({
        type: 'confirm',
        confirm: { id: 'qc_demo', title: '開啟 Bilibili (bilibili.com)', detail: 'https://www.bilibili.com' },
      });
      setStreaming(false);
      activeAssistantRow = null;
      activeAssistantTextEl = null;
      activeAssistantBuf = '';
    },
  };
})();
