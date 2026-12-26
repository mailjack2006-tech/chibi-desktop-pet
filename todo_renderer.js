(() => {
  'use strict';

  const api = window.todoAPI || null;
  const i18n = window.ChibiI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : String(key || ''));
  const tabTodoBtn = document.getElementById('tab-todo');
  const tabClipBtn = document.getElementById('tab-clip');
  const paneTodo = document.getElementById('pane-todo');
  const paneClip = document.getElementById('pane-clip');
  const listEl = document.getElementById('todo-list');
  const limitHintEl = document.getElementById('todo-limit-hint');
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

  const MAX_TODOS = 30;
  let items = [];
  let clips = [];
  let clipboardPaused = false;
  let activeTab = 'todo';
  let composing = false;
  let limitHintTimer = null;
  let clipTimeTimer = null;
  let batteryInitialized = false;
  let qcBatteryOverride = false;
  let receivedLiveTodoSync = false;
  let receivedLiveClipSync = false;
  let receivedLiveThemeSync = false;
  let localTodoMutationVer = 0;
  let localClipMutationVer = 0;
  let localPauseMutationVer = 0;
  let hasRenderedTodos = false;
  let hasRenderedClips = false;
  const clipCopyTimers = new Map();

  function hideLimitHint() {
    if (limitHintTimer) {
      clearTimeout(limitHintTimer);
      limitHintTimer = null;
    }
    if (limitHintEl) {
      limitHintEl.classList.remove('is-visible');
      limitHintEl.textContent = '';
    }
  }

  function updateLimitHintText() {
    if (!limitHintEl) return;
    const hasDone = items.some((i) => i && i.done);
    limitHintEl.textContent = hasDone
      ? t('todo.limitHintHasDone', { max: MAX_TODOS })
      : t('todo.limitHintNoDone', { max: MAX_TODOS });
  }

  function showLimitHint() {
    if (!limitHintEl) return;
    updateLimitHintText();
    limitHintEl.classList.add('is-visible');
    if (limitHintTimer) clearTimeout(limitHintTimer);
    limitHintTimer = setTimeout(() => {
      limitHintTimer = null;
      if (limitHintEl) {
        limitHintEl.classList.remove('is-visible');
        limitHintEl.textContent = '';
      }
    }, 4000);
  }

  function syncPauseUI() {
    if (!clipPauseBtn) return;
    clipPauseBtn.classList.toggle('is-paused', clipboardPaused);
    clipPauseBtn.setAttribute('aria-pressed', clipboardPaused ? 'true' : 'false');
    clipPauseBtn.textContent = clipboardPaused ? t('todo.clip.paused') : t('todo.clip.pause');
    if (clipPrivacyNote) {
      clipPrivacyNote.textContent = clipboardPaused
        ? t('todo.clip.privacyPaused')
        : t('todo.clip.privacyActive');
    }
  }

  function formatRelTime(ts) {
    const diffSec = Math.max(0, Math.floor((Date.now() - (ts || Date.now())) / 1000));
    if (diffSec < 60) return t('todo.time.justNow');
    const m = Math.floor(diffSec / 60);
    if (m < 60) return t('todo.time.minutesAgo', { n: m });
    const h = Math.floor(m / 60);
    if (h < 24) return t('todo.time.hoursAgo', { n: h });
    return t('todo.time.daysAgo', { n: Math.floor(h / 24) });
  }

  function refreshClipTimeLabels() {
    if (!clipListEl) return;
    const nodes = clipListEl.querySelectorAll('.clip-time');
    for (const node of nodes) {
      const ts = Number(node.dataset.ts);
      if (Number.isFinite(ts) && ts > 0) {
        node.textContent = t('todo.clip.timeMeta', { time: formatRelTime(ts) });
      }
    }
  }

  function syncClipTimeTicker() {
    const shouldRun = activeTab === 'clip' && !document.hidden && clips.length > 0;
    if (shouldRun && !clipTimeTimer) {
      clipTimeTimer = setInterval(refreshClipTimeLabels, 30000);
    } else if (!shouldRun && clipTimeTimer) {
      clearInterval(clipTimeTimer);
      clipTimeTimer = null;
    }
  }

  function clearClipCopyTimers() {
    for (const timerId of clipCopyTimers.values()) {
      clearTimeout(timerId);
    }
    clipCopyTimers.clear();
  }

  function setTab(tab) {
    const prevTab = activeTab;
    activeTab = tab === 'clip' ? 'clip' : 'todo';
    tabTodoBtn.classList.toggle('is-active', activeTab === 'todo');
    tabClipBtn.classList.toggle('is-active', activeTab === 'clip');
    tabTodoBtn.setAttribute('aria-selected', activeTab === 'todo' ? 'true' : 'false');
    tabClipBtn.setAttribute('aria-selected', activeTab === 'clip' ? 'true' : 'false');
    paneTodo.classList.toggle('is-active', activeTab === 'todo');
    paneClip.classList.toggle('is-active', activeTab === 'clip');
    if (activeTab === 'todo') {
      syncClipTimeTicker();
      setTimeout(() => inputEl.focus(), 30);
    } else {
      if (prevTab !== 'clip' || !hasRenderedClips) {
        renderClips();
      } else {
        refreshClipTimeLabels();
      }
      syncClipTimeTicker();
    }
  }

  function renderTodos() {
    let focusRestore = null;
    const activeEl = document.activeElement;
    if (activeEl && listEl.contains(activeEl)) {
      let isKeyboardFocused = false;
      try {
        isKeyboardFocused = activeEl.matches(':focus-visible');
      } catch (_) {}
      if (isKeyboardFocused) {
        const role = activeEl.classList.contains('todo-del')
          ? 'del'
          : activeEl.classList.contains('todo-check')
            ? 'check'
            : '';
        if (role) {
          const allRows = Array.from(listEl.children);
          const rowEl = activeEl.closest('li');
          focusRestore = {
            role,
            todoId: activeEl.dataset.todoId || '',
            index: rowEl ? allRows.indexOf(rowEl) : -1,
          };
        }
      }
    }

    hasRenderedTodos = true;
    const done = items.filter((i) => i.done).length;
    countEl.textContent = `${done}/${items.length}`;
    if (items.length < MAX_TODOS) {
      hideLimitHint();
    } else if (limitHintEl && limitHintEl.classList.contains('is-visible')) {
      updateLimitHintText();
    }
    listEl.textContent = '';
    if (items.length === 0) {
      const li = document.createElement('li');
      li.className = 'list-empty';
      li.textContent = t('todo.emptyTodo');
      listEl.appendChild(li);
      if (focusRestore && activeTab === 'todo' && inputEl) {
        inputEl.focus();
      }
      return;
    }

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const buildSvg = (w, h, viewBox, strokeW, childTag, childAttrs) => {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      svg.setAttribute('viewBox', viewBox);
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', String(strokeW));
      svg.setAttribute('stroke-linecap', 'round');
      if (childTag === 'polyline') svg.setAttribute('stroke-linejoin', 'round');
      const node = document.createElementNS(SVG_NS, childTag);
      for (const [k, v] of Object.entries(childAttrs)) node.setAttribute(k, v);
      svg.appendChild(node);
      return svg;
    };

    const delLabel = t('studio.btnDelPack');
    const todoTabLabel = t('todo.tabs.todo');
    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'todo-item' + (item.done ? ' is-done' : '');

      const check = document.createElement('button');
      check.type = 'button';
      check.className = 'todo-check';
      check.dataset.todoId = String(item.id || '');
      check.setAttribute('role', 'checkbox');
      check.setAttribute('aria-checked', item.done ? 'true' : 'false');
      check.setAttribute('aria-label', item.text || todoTabLabel);
      check.appendChild(buildSvg(10, 10, '0 0 12 12', 2.2, 'polyline', { points: '2.2 6.4 4.8 9 9.8 3.2' }));

      const text = document.createElement('span');
      text.className = 'todo-text';
      text.textContent = item.text;
      text.title = item.text;

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'todo-del';
      del.dataset.todoId = String(item.id || '');
      del.title = delLabel;
      del.setAttribute('aria-label', item.text ? `${delLabel}: ${item.text}` : delLabel);
      del.appendChild(buildSvg(9, 9, '0 0 12 12', 1.8, 'path', { d: 'M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5' }));

      const toggle = () => {
        localTodoMutationVer += 1;
        const nextDone = !item.done;
        item.done = nextDone;
        if (nextDone && api) api.celebrate();
        renderTodos();
        if (api) api.saveTodos({ op: 'toggle', id: item.id, done: nextDone });
      };

      check.addEventListener('click', toggle);
      text.addEventListener('click', toggle);
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        localTodoMutationVer += 1;
        items = items.filter((x) => x.id !== item.id);
        renderTodos();
        if (api) api.saveTodos({ op: 'delete', id: item.id });
      });

      li.appendChild(check);
      li.appendChild(text);
      li.appendChild(del);
      listEl.appendChild(li);
    }

    if (focusRestore && activeTab === 'todo') {
      const selector = focusRestore.role === 'del' ? '.todo-del' : '.todo-check';
      const buttons = Array.from(listEl.querySelectorAll(selector));
      let targetBtn = buttons.find((b) => b.dataset.todoId === focusRestore.todoId) || null;
      if (!targetBtn && buttons.length > 0 && focusRestore.index >= 0) {
        targetBtn = buttons[Math.min(focusRestore.index, buttons.length - 1)] || null;
      }
      if (targetBtn) targetBtn.focus();
    }
  }

  function renderClips() {
    hasRenderedClips = true;
    clearClipCopyTimers();
    clipCountEl.textContent = String(clips.length);
    clipListEl.textContent = '';
    if (clips.length === 0) {
      const li = document.createElement('li');
      li.className = 'list-empty';
      li.textContent = t('todo.clip.empty');
      clipListEl.appendChild(li);
      syncClipTimeTicker();
      return;
    }
    const clipTabLabel = t('todo.tabs.clip');
    for (const entry of clips) {
      const li = document.createElement('li');
      li.className = 'clip-item';
      li.title = entry.text;
      li.tabIndex = 0;
      li.setAttribute('role', 'button');

      const cleanText = String(entry.text || '').replace(/\s+/g, ' ').trim();
      li.setAttribute('aria-label', cleanText || clipTabLabel);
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
      kind.textContent = isUrl ? t('todo.clip.kindUrl') : t('todo.clip.kindText');

      const timeSpan = document.createElement('span');
      timeSpan.className = 'clip-time';
      timeSpan.dataset.ts = String(entry.ts || Date.now());
      timeSpan.textContent = t('todo.clip.timeMeta', { time: formatRelTime(entry.ts) });

      metaLeft.appendChild(kind);
      metaLeft.appendChild(timeSpan);

      const tag = document.createElement('span');
      tag.className = 'clip-copied-tag';
      tag.textContent = t('todo.clip.copied');

      meta.appendChild(metaLeft);
      meta.appendChild(tag);

      li.appendChild(txt);
      li.appendChild(meta);

      const triggerCopy = () => {
        if (api) api.copyClip(entry.text);
        const prevTimer = clipCopyTimers.get(li);
        if (prevTimer) {
          clearTimeout(prevTimer);
          clipCopyTimers.delete(li);
        }
        li.classList.add('is-copied');
        const nextTimer = setTimeout(() => {
          clipCopyTimers.delete(li);
          li.classList.remove('is-copied');
        }, 1200);
        clipCopyTimers.set(li, nextTimer);
      };

      li.addEventListener('click', triggerCopy);
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerCopy();
        }
      });

      clipListEl.appendChild(li);
    }
    syncClipTimeTicker();
  }

  function renderBattery(bat) {
    if (qcBatteryOverride) return;
    if (!bat) {
      batItem.classList.add('is-hidden');
      return;
    }
    const isNoBatteryDesktop =
      !Number.isFinite(bat.level) ||
      (bat.charging && bat.level >= 1 && !Number.isFinite(bat.dischargingTime)) ||
      (bat.level <= 0 && (!bat.charging || !Number.isFinite(bat.chargingTime) || bat.chargingTime === 0));
    if (isNoBatteryDesktop) {
      batItem.classList.add('is-hidden');
      return;
    }
    const pct = Math.max(0, Math.min(100, Math.round(bat.level * 100)));
    batItem.classList.remove('is-hidden');
    batVal.textContent = `${pct}%`;
  }

  function initBattery() {
    if (batteryInitialized) return;
    batteryInitialized = true;
    if (!navigator.getBattery) {
      if (!qcBatteryOverride) batItem.classList.add('is-hidden');
      return;
    }
    navigator
      .getBattery()
      .then((bat) => {
        renderBattery(bat);
        const onChange = () => renderBattery(bat);
        bat.addEventListener('levelchange', onChange);
        bat.addEventListener('chargingchange', onChange);
        bat.addEventListener('dischargingtimechange', onChange);
      })
      .catch(() => {
        if (!qcBatteryOverride) batItem.classList.add('is-hidden');
      });
  }

  tabTodoBtn.addEventListener('click', () => setTab('todo'));
  tabClipBtn.addEventListener('click', () => setTab('clip'));
  if (clipPauseBtn) {
    clipPauseBtn.addEventListener('click', () => {
      localPauseMutationVer += 1;
      clipboardPaused = !clipboardPaused;
      syncPauseUI();
      if (api && api.setClipboardPaused) api.setClipboardPaused(clipboardPaused);
    });
  }
  clipClearBtn.addEventListener('click', () => {
    localClipMutationVer += 1;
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
      if (items.length >= MAX_TODOS) {
        showLimitHint();
        return;
      }
      localTodoMutationVer += 1;
      const newItem = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        text: val.slice(0, 120),
        done: false,
      };
      items.push(newItem);
      inputEl.value = '';
      renderTodos();
      if (api) api.saveTodos({ op: 'add', item: newItem });
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && api) api.close();
  });

  window.addEventListener('focus', () => {
    if (activeTab === 'clip') {
      refreshClipTimeLabels();
      syncClipTimeTicker();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && activeTab === 'clip') {
      refreshClipTimeLabels();
    }
    syncClipTimeTicker();
  });

  const qcEnabled = Boolean(api && api.qcEnabled === true);
  if (qcEnabled) {
    window.__todoQC = {
      setMock: (mock) => {
        if (!mock || typeof mock !== 'object') return;
        if (mock.theme) window.ChibiTheme.applyPayload(document.documentElement, mock.theme, mock.customTheme);
        if (mock.todos) {
          localTodoMutationVer += 1;
          items = mock.todos;
        }
        if (mock.clips) {
          localClipMutationVer += 1;
          clips = mock.clips;
        }
        if (typeof mock.clipboardPaused === 'boolean') {
          localPauseMutationVer += 1;
          clipboardPaused = mock.clipboardPaused;
          syncPauseUI();
        }
        renderTodos();
        renderClips();
        if (mock.tab) setTab(mock.tab);
        if (mock.showLimitHint) showLimitHint();
        if (mock.cpu !== undefined) cpuVal.textContent = `${mock.cpu}%`;
        if (mock.ram !== undefined) ramVal.textContent = `${mock.ram}%`;
        if (mock.bat !== undefined) {
          qcBatteryOverride = true;
          batItem.classList.remove('is-hidden');
          batVal.textContent = `${mock.bat}%`;
        }
      },
    };
  }

  function refreshLocalizedDynamicUi() {
    syncPauseUI();
    renderTodos();
    renderClips();
    if (limitHintEl && limitHintEl.classList.contains('is-visible')) {
      updateLimitHintText();
    }
  }

  if (api) {
    initBattery();
    const i18nReady = i18n
      ? i18n.init(api, () => refreshLocalizedDynamicUi(), { prehydrate: true, deferReady: true })
      : Promise.resolve();
    i18nReady.finally(() => {
      const initTodoVer = localTodoMutationVer;
      const initClipVer = localClipMutationVer;
      const initPauseVer = localPauseMutationVer;
      api
        .getInit()
        .then((res) => {
          let todoApplied = false;
          let clipApplied = false;
          if (!receivedLiveThemeSync && res && res.uiTheme) {
            window.ChibiTheme.applyPayload(document.documentElement, res.uiTheme, res.customTheme);
          }
          if (
            !receivedLiveTodoSync &&
            localTodoMutationVer === 0 &&
            localTodoMutationVer === initTodoVer &&
            res &&
            Array.isArray(res.todos)
          ) {
            items = res.todos;
            todoApplied = true;
          }
          if (
            !receivedLiveClipSync &&
            localClipMutationVer === 0 &&
            localClipMutationVer === initClipVer &&
            res &&
            Array.isArray(res.clips)
          ) {
            clips = res.clips;
            clipApplied = true;
          }
          if (
            localPauseMutationVer === 0 &&
            localPauseMutationVer === initPauseVer &&
            res &&
            typeof res.clipboardPaused === 'boolean'
          ) {
            clipboardPaused = res.clipboardPaused;
          }
          syncPauseUI();
          if (todoApplied || !hasRenderedTodos) renderTodos();
          if (clipApplied || !hasRenderedClips) renderClips();
        })
        .catch(() => {
          syncPauseUI();
          if (!hasRenderedTodos) renderTodos();
          if (!hasRenderedClips) renderClips();
        })
        .finally(() => {
          if (i18n && typeof i18n.markReady === 'function') i18n.markReady();
        });
    });
    if (api.onThemeSync) {
      api.onThemeSync((theme) => {
        receivedLiveThemeSync = true;
        window.ChibiTheme.applyPayload(document.documentElement, theme);
      });
    }
    api.onSync((list) => {
      receivedLiveTodoSync = true;
      items = Array.isArray(list) ? list : [];
      renderTodos();
    });
    api.onClipboardSync((list) => {
      receivedLiveClipSync = true;
      clips = Array.isArray(list) ? list : [];
      renderClips();
    });
    api.onSetTab((tab) => setTab(tab));
    api.onVitals((v) => {
      if (!v) return;
      if (typeof v.cpu === 'number') cpuVal.textContent = `${v.cpu}%`;
      if (typeof v.ram === 'number') ramVal.textContent = `${v.ram}%`;
    });
    api.onFocusInput(() => {
      if (activeTab === 'todo') {
        setTimeout(() => inputEl.focus(), 40);
      } else if (activeTab === 'clip') {
        refreshClipTimeLabels();
        syncClipTimeTicker();
      }
    });
  }
})();
