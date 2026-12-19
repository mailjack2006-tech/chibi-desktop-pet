(() => {
  'use strict';

  const api = window.todoAPI || null;
  const tabTodoBtn = document.getElementById('tab-todo');
  const tabClipBtn = document.getElementById('tab-clip');
  const paneTodo = document.getElementById('pane-todo');
  const paneClip = document.getElementById('pane-clip');
  const listEl = document.getElementById('todo-list');
  const countEl = document.getElementById('todo-count');
  const clipListEl = document.getElementById('clip-list');
  const clipCountEl = document.getElementById('clip-count');
  const clipPauseBtn = document.getElementById('clip-pause');
  const clipPrivacyNote = document.getElementById('clip-privacy-note');
  const clipClearBtn = document.getElementById('clip-clear');
  const inputEl = document.getElementById('todo-input');
  const closeBtn = document.getElementById('todo-close');
  const cpuVal = document.getElementById('vital-cpu-val');
  const ramVal = document.getElementById('vital-ram-val');
  const batItem = document.getElementById('vital-bat-item');
  const batVal = document.getElementById('vital-bat-val');

  let items = [];
  let clips = [];
  let clipboardPaused = false;
  let activeTab = 'todo';
  let composing = false;

  function syncPauseUI() {
    if (!clipPauseBtn) return;
    clipPauseBtn.classList.toggle('is-paused', clipboardPaused);
    clipPauseBtn.textContent = clipboardPaused ? '已暫停' : '暫停';
    if (clipPrivacyNote) {
      clipPrivacyNote.textContent = clipboardPaused
        ? '已暫停監控，複製內容不會記錄'
        : '自動略過金鑰密碼 · 僅存記憶體';
    }
  }

  function setTab(tab) {
    activeTab = tab === 'clip' ? 'clip' : 'todo';
    tabTodoBtn.classList.toggle('is-active', activeTab === 'todo');
    tabClipBtn.classList.toggle('is-active', activeTab === 'clip');
    paneTodo.classList.toggle('is-active', activeTab === 'todo');
    paneClip.classList.toggle('is-active', activeTab === 'clip');
    if (activeTab === 'todo') {
      setTimeout(() => inputEl.focus(), 30);
    }
  }

  function formatRelTime(ts) {
    const diffSec = Math.max(0, Math.floor((Date.now() - (ts || Date.now())) / 1000));
    if (diffSec < 60) return '剛剛';
    const m = Math.floor(diffSec / 60);
    if (m < 60) return `${m} 分鐘前`;
    return `${Math.floor(m / 60)} 小時前`;
  }

  function renderTodos() {
    const done = items.filter((i) => i.done).length;
    countEl.textContent = `${done}/${items.length}`;
    listEl.textContent = '';
    if (items.length === 0) {
      const li = document.createElement('li');
      li.className = 'list-empty';
      li.textContent = '目前沒有待辦，在下方輸入按 Enter 新增。';
      listEl.appendChild(li);
      return;
    }
    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'todo-item' + (item.done ? ' is-done' : '');

      const check = document.createElement('button');
      check.type = 'button';
      check.className = 'todo-check';
      check.innerHTML =
        '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="2.2 6.4 4.8 9 9.8 3.2"/></svg>';

      const text = document.createElement('span');
      text.className = 'todo-text';
      text.textContent = item.text;
      text.title = item.text;

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'todo-del';
      del.innerHTML =
        '<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"/></svg>';

      const toggle = () => {
        item.done = !item.done;
        if (item.done && api) api.celebrate();
        renderTodos();
        if (api) api.saveTodos(items);
      };

      check.addEventListener('click', toggle);
      text.addEventListener('click', toggle);
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        items = items.filter((x) => x.id !== item.id);
        renderTodos();
        if (api) api.saveTodos(items);
      });

      li.appendChild(check);
      li.appendChild(text);
      li.appendChild(del);
      listEl.appendChild(li);
    }
  }

  function renderClips() {
    clipCountEl.textContent = String(clips.length);
    clipListEl.textContent = '';
    if (clips.length === 0) {
      const li = document.createElement('li');
      li.className = 'list-empty';
      li.textContent = '複製文字或連結後會顯示於此（最多 8 筆），點擊即可重貼。';
      clipListEl.appendChild(li);
      return;
    }
    for (const entry of clips) {
      const li = document.createElement('li');
      li.className = 'clip-item';
      li.title = entry.text;

      const cleanText = String(entry.text || '').replace(/\s+/g, ' ').trim();
      const isUrl = /^https?:\/\/\S+/i.test(cleanText);

      const txt = document.createElement('div');
      txt.className = 'clip-text';
      txt.textContent = cleanText;

      const meta = document.createElement('div');
      meta.className = 'clip-meta';

      const metaLeft = document.createElement('span');
      metaLeft.className = 'clip-meta-left';

      const kind = document.createElement('span');
      kind.className = 'clip-kind' + (isUrl ? ' is-url' : '');
      kind.textContent = isUrl ? '連結' : '文字';

      const timeSpan = document.createElement('span');
      timeSpan.textContent = `${formatRelTime(entry.ts)} · 點擊複製`;

      metaLeft.appendChild(kind);
      metaLeft.appendChild(timeSpan);

      const tag = document.createElement('span');
      tag.className = 'clip-copied-tag';
      tag.textContent = '已複製';

      meta.appendChild(metaLeft);
      meta.appendChild(tag);

      li.appendChild(txt);
      li.appendChild(meta);

      li.addEventListener('click', () => {
        if (api) api.copyClip(entry.text);
        li.classList.add('is-copied');
        setTimeout(() => li.classList.remove('is-copied'), 1200);
      });

      clipListEl.appendChild(li);
    }
  }

  function updateBattery() {
    if (!navigator.getBattery) return;
    navigator
      .getBattery()
      .then((bat) => {
        const isDesktop = bat.charging && bat.level === 1 && !Number.isFinite(bat.dischargingTime);
        if (isDesktop) {
          batItem.classList.add('is-hidden');
          return;
        }
        const pct = Math.max(0, Math.min(100, Math.round(bat.level * 100)));
        batItem.classList.remove('is-hidden');
        batVal.textContent = `${pct}%`;
      })
      .catch(() => batItem.classList.add('is-hidden'));
  }

  tabTodoBtn.addEventListener('click', () => setTab('todo'));
  tabClipBtn.addEventListener('click', () => setTab('clip'));
  if (clipPauseBtn) {
    clipPauseBtn.addEventListener('click', () => {
      clipboardPaused = !clipboardPaused;
      syncPauseUI();
      if (api && api.setClipboardPaused) api.setClipboardPaused(clipboardPaused);
    });
  }
  clipClearBtn.addEventListener('click', () => {
    clips = [];
    renderClips();
    if (api) api.clearClips();
  });
  closeBtn.addEventListener('click', () => api && api.close());

  inputEl.addEventListener('compositionstart', () => { composing = true; });
  inputEl.addEventListener('compositionend', () => { composing = false; });
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (api) api.close();
      return;
    }
    if (e.key === 'Enter' && !composing && !e.isComposing) {
      const val = inputEl.value.trim();
      if (!val) return;
      if (items.length >= 30) items.shift();
      items.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        text: val.slice(0, 120),
        done: false,
      });
      inputEl.value = '';
      renderTodos();
      if (api) api.saveTodos(items);
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && api) api.close();
  });

  // Expose QC helper
  window.__todoQC = {
    setMock: (mock) => {
      if (mock.theme) window.ChibiTheme.applyPayload(document.documentElement, mock.theme, mock.customTheme);
      if (mock.todos) items = mock.todos;
      if (mock.clips) clips = mock.clips;
      if (typeof mock.clipboardPaused === 'boolean') {
        clipboardPaused = mock.clipboardPaused;
        syncPauseUI();
      }
      renderTodos();
      renderClips();
      if (mock.tab) setTab(mock.tab);
      if (mock.cpu !== undefined) cpuVal.textContent = `${mock.cpu}%`;
      if (mock.ram !== undefined) ramVal.textContent = `${mock.ram}%`;
      if (mock.bat !== undefined) {
        batItem.classList.remove('is-hidden');
        batVal.textContent = `${mock.bat}%`;
      }
    },
  };

  if (api) {
    api.getInit().then((res) => {
      if (res && res.uiTheme) window.ChibiTheme.applyPayload(document.documentElement, res.uiTheme, res.customTheme);
      if (res && Array.isArray(res.todos)) items = res.todos;
      if (res && Array.isArray(res.clips)) clips = res.clips;
      if (res && typeof res.clipboardPaused === 'boolean') {
        clipboardPaused = res.clipboardPaused;
        syncPauseUI();
      }
      renderTodos();
      renderClips();
      updateBattery();
    });
    if (api.onThemeSync) {
      api.onThemeSync((theme) => window.ChibiTheme.applyPayload(document.documentElement, theme));
    }
    api.onSync((list) => {
      items = Array.isArray(list) ? list : [];
      renderTodos();
      updateBattery();
    });
    api.onClipboardSync((list) => {
      clips = Array.isArray(list) ? list : [];
      renderClips();
    });
    api.onSetTab((tab) => setTab(tab));
    api.onVitals((v) => {
      if (!v) return;
      if (typeof v.cpu === 'number') cpuVal.textContent = `${v.cpu}%`;
      if (typeof v.ram === 'number') ramVal.textContent = `${v.ram}%`;
      updateBattery();
    });
    api.onFocusInput(() => {
      updateBattery();
      if (activeTab === 'todo') {
        setTimeout(() => inputEl.focus(), 40);
      }
    });
  }
})();
