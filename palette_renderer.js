(() => {
  'use strict';

  const api = window.paletteAPI || null;
  const i18n = window.ChibiI18n;
  const searchApi = window.ChibiPaletteSearch;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : String(key || ''));

  const inputEl = document.getElementById('palette-input');
  const clearBtn = document.getElementById('palette-clear');
  const closeBtn = document.getElementById('palette-close');
  const noticeEl = document.getElementById('palette-notice');
  const listWrapEl = document.getElementById('palette-list-wrap');
  const listEl = document.getElementById('palette-list');
  const emptyEl = document.getElementById('palette-empty');
  const shortcutBtn = document.getElementById('palette-shortcut-btn');
  const shortcutKbdEl = document.getElementById('palette-shortcut-kbd');

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_SPECS = Object.freeze({
    chat: [
      ['path', { d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z' }],
    ],
    snip: [
      ['circle', { cx: '6', cy: '6', r: '3' }],
      ['circle', { cx: '6', cy: '18', r: '3' }],
      ['line', { x1: '20', y1: '4', x2: '8.12', y2: '15.88' }],
      ['line', { x1: '14.47', y1: '14.48', x2: '20', y2: '20' }],
      ['line', { x1: '8.12', y1: '8.12', x2: '12', y2: '12' }],
    ],
    todo: [
      ['polyline', { points: '9 11 12 14 22 4' }],
      ['path', { d: 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' }],
    ],
    clip: [
      ['rect', { x: '9', y: '2', width: '6', height: '4', rx: '1' }],
      ['path', { d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' }],
    ],
    sliders: [
      ['line', { x1: '4', y1: '21', x2: '4', y2: '14' }],
      ['line', { x1: '4', y1: '10', x2: '4', y2: '3' }],
      ['line', { x1: '12', y1: '21', x2: '12', y2: '12' }],
      ['line', { x1: '12', y1: '8', x2: '12', y2: '3' }],
      ['line', { x1: '20', y1: '21', x2: '20', y2: '16' }],
      ['line', { x1: '20', y1: '12', x2: '20', y2: '3' }],
      ['line', { x1: '1', y1: '14', x2: '7', y2: '14' }],
      ['line', { x1: '9', y1: '8', x2: '15', y2: '8' }],
      ['line', { x1: '17', y1: '16', x2: '23', y2: '16' }],
    ],
    studio: [
      ['path', { d: 'M12 20h9' }],
      ['path', { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z' }],
    ],
    spark: [
      ['path', { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z' }],
    ],
    timer: [
      ['circle', { cx: '12', cy: '13', r: '8' }],
      ['line', { x1: '12', y1: '9', x2: '12', y2: '13' }],
      ['line', { x1: '12', y1: '13', x2: '15', y2: '15' }],
      ['line', { x1: '9', y1: '2', x2: '15', y2: '2' }],
    ],
    music: [
      ['path', { d: 'M9 18V5l12-2v13' }],
      ['circle', { cx: '6', cy: '18', r: '3' }],
      ['circle', { cx: '18', cy: '16', r: '3' }],
    ],
    lock: [
      ['rect', { x: '3', y: '11', width: '18', height: '11', rx: '2' }],
      ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
    ],
    pet: [
      ['path', { d: 'M4 10c0-3.5 3.6-6 8-6s8 2.5 8 6-2 9-8 9-8-5.5-8-9z' }],
      ['path', { d: 'M5 6.5L3.5 2.5 8 4.5' }],
      ['path', { d: 'M19 6.5l1.5-4-4.5 2' }],
    ],
    sound: [
      ['polygon', { points: '11 5 6 9 2 9 2 15 6 15 11 19 11 5' }],
      ['path', { d: 'M15.54 8.46a5 5 0 0 1 0 7.07' }],
    ],
    user: [
      ['circle', { cx: '12', cy: '8', r: '4' }],
      ['path', { d: 'M5 20a7 7 0 0 1 14 0' }],
    ],
    plugin: [
      ['rect', { x: '3', y: '3', width: '7', height: '7', rx: '1.5' }],
      ['rect', { x: '14', y: '3', width: '7', height: '7', rx: '1.5' }],
      ['rect', { x: '3', y: '14', width: '7', height: '7', rx: '1.5' }],
      ['rect', { x: '14', y: '14', width: '7', height: '7', rx: '1.5' }],
    ],
    palette: [
      ['circle', { cx: '12', cy: '12', r: '9' }],
      ['circle', { cx: '9', cy: '10', r: '1' }],
      ['circle', { cx: '15', cy: '10', r: '1' }],
      ['circle', { cx: '12', cy: '15', r: '1' }],
    ],
    globe: [
      ['circle', { cx: '12', cy: '12', r: '9' }],
      ['line', { x1: '3', y1: '12', x2: '21', y2: '12' }],
      ['path', { d: 'M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z' }],
    ],
  });

  let allCommands = [];
  let filteredCommands = [];
  let selectedIndex = 0;
  let executing = false;
  let noticeTimer = null;
  let receivedLiveOpen = false;
  let receivedLiveTheme = false;

  function buildIconSvg(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const shapes = ICON_SPECS[name] || ICON_SPECS.spark;
    for (let i = 0; i < shapes.length; i++) {
      const [tag, attrs] = shapes[i];
      const node = document.createElementNS(SVG_NS, tag);
      const keys = Object.keys(attrs);
      for (let k = 0; k < keys.length; k++) {
        node.setAttribute(keys[k], attrs[keys[k]]);
      }
      svg.appendChild(node);
    }
    return svg;
  }

  function hideNotice() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (noticeEl) {
      noticeEl.textContent = '';
      noticeEl.classList.remove('is-visible');
    }
  }

  function showNotice(msg) {
    if (!noticeEl || !msg) return;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeEl.textContent = String(msg);
    noticeEl.classList.add('is-visible');
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      hideNotice();
    }, 3400);
  }

  function syncClearBtn() {
    if (!clearBtn || !inputEl) return;
    clearBtn.classList.toggle('is-visible', Boolean(inputEl.value));
  }

  function updateSelectionDom(scrollIntoView = true) {
    if (!listEl) return;
    const rows = listEl.querySelectorAll('.cmd-item');
    rows.forEach((row, idx) => {
      const active = idx === selectedIndex;
      row.classList.toggle('is-selected', active);
      row.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active && scrollIntoView) {
        row.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function renderList() {
    if (!listEl || !emptyEl) return;
    const query = inputEl ? inputEl.value : '';
    syncClearBtn();

    filteredCommands = searchApi
      ? searchApi.filterPaletteCommands(allCommands, query, { recentLabel: t('palette.cat.recent') })
      : allCommands.slice();

    if (selectedIndex >= filteredCommands.length) {
      selectedIndex = Math.max(0, filteredCommands.length - 1);
    }

    listEl.textContent = '';
    if (filteredCommands.length === 0) {
      emptyEl.classList.add('is-visible');
      return;
    }
    emptyEl.classList.remove('is-visible');

    const showCategories = !String(query || '').trim();
    let lastCategory = '';
    const frag = document.createDocumentFragment();

    for (let i = 0; i < filteredCommands.length; i++) {
      const cmd = filteredCommands[i];
      if (showCategories && cmd.displayCategory !== lastCategory) {
        lastCategory = cmd.displayCategory;
        const header = document.createElement('div');
        header.className = 'cat-header';
        header.textContent = cmd.displayCategoryLabel || cmd.categoryLabel || '';
        frag.appendChild(header);
      }

      const row = document.createElement('button');
      row.type = 'button';
      row.className = i === selectedIndex ? 'cmd-item is-selected' : 'cmd-item';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', i === selectedIndex ? 'true' : 'false');
      row.dataset.cmdIndex = String(i);

      const iconWrap = document.createElement('span');
      iconWrap.className = 'cmd-icon';
      iconWrap.appendChild(buildIconSvg(cmd.icon));
      row.appendChild(iconWrap);

      const main = document.createElement('span');
      main.className = 'cmd-main';
      const titleEl = document.createElement('span');
      titleEl.className = 'cmd-title';
      titleEl.textContent = cmd.title || '';
      main.appendChild(titleEl);
      if (cmd.subtitle) {
        const subEl = document.createElement('span');
        subEl.className = 'cmd-sub';
        subEl.textContent = cmd.subtitle;
        main.appendChild(subEl);
      }
      row.appendChild(main);

      if (cmd.badge || cmd.shortcut) {
        const meta = document.createElement('span');
        meta.className = 'cmd-meta';
        if (cmd.badge) {
          const badge = document.createElement('span');
          badge.className = cmd.badgeTone === 'active' ? 'cmd-badge is-active' : 'cmd-badge';
          badge.textContent = cmd.badge;
          meta.appendChild(badge);
        }
        if (cmd.shortcut) {
          const kbd = document.createElement('kbd');
          kbd.className = 'cmd-kbd';
          kbd.textContent = cmd.shortcut;
          meta.appendChild(kbd);
        }
        row.appendChild(meta);
      }

      row.addEventListener('mouseenter', () => {
        if (selectedIndex !== i) {
          selectedIndex = i;
          updateSelectionDom(false);
        }
      });
      row.addEventListener('click', () => {
        runCommandAt(i);
      });

      frag.appendChild(row);
    }

    listEl.appendChild(frag);
  }

  async function runCommandById(id) {
    if (!api || !id || executing) return;
    executing = true;
    hideNotice();
    try {
      const res = await api.execute(id);
      if (res && !res.ok && res.error) {
        showNotice(res.error);
      }
    } catch (_) {
      showNotice(t('palette.toast.execFailed'));
    } finally {
      executing = false;
    }
  }

  function runCommandAt(idx) {
    const cmd = filteredCommands[idx];
    if (!cmd) return;
    runCommandById(cmd.id);
  }

  function applyOpenPayload(payload, resetInput = true) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.uiTheme && window.ChibiTheme) {
      window.ChibiTheme.applyPayload(document.documentElement, payload.uiTheme, payload.customTheme);
    }
    if (shortcutKbdEl && payload.shortcut) {
      shortcutKbdEl.textContent = payload.shortcut;
    }
    allCommands = Array.isArray(payload.commands) ? payload.commands : [];
    hideNotice();
    if (resetInput && inputEl) {
      inputEl.value = '';
    }
    selectedIndex = 0;
    renderList();
    if (listWrapEl) listWrapEl.scrollTop = 0;
    if (inputEl) {
      setTimeout(() => {
        inputEl.focus();
        inputEl.select();
      }, 20);
    }
  }

  if (inputEl) {
    inputEl.addEventListener('input', () => {
      hideNotice();
      selectedIndex = 0;
      renderList();
      if (listWrapEl) listWrapEl.scrollTop = 0;
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (!inputEl) return;
      inputEl.value = '';
      hideNotice();
      selectedIndex = 0;
      renderList();
      inputEl.focus();
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      if (api) api.close();
    });
  }

  if (shortcutBtn) {
    shortcutBtn.addEventListener('click', () => {
      runCommandById('nav:shortcuts');
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (inputEl && inputEl.value) {
        inputEl.value = '';
        hideNotice();
        selectedIndex = 0;
        renderList();
      } else if (api) {
        api.close();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredCommands.length > 0) {
        selectedIndex = (selectedIndex + 1) % filteredCommands.length;
        updateSelectionDom(true);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredCommands.length > 0) {
        selectedIndex = (selectedIndex - 1 + filteredCommands.length) % filteredCommands.length;
        updateSelectionDom(true);
      }
      return;
    }
    if (e.key === 'Home' && e.ctrlKey) {
      e.preventDefault();
      if (filteredCommands.length > 0) {
        selectedIndex = 0;
        updateSelectionDom(true);
      }
      return;
    }
    if (e.key === 'End' && e.ctrlKey) {
      e.preventDefault();
      if (filteredCommands.length > 0) {
        selectedIndex = filteredCommands.length - 1;
        updateSelectionDom(true);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      runCommandAt(selectedIndex);
    }
  });

  if (api) {
    if (api.onThemeSync) {
      api.onThemeSync((theme) => {
        receivedLiveTheme = true;
        if (window.ChibiTheme) {
          window.ChibiTheme.applyPayload(document.documentElement, theme);
        }
      });
    }
    if (api.onOpen) {
      api.onOpen((payload) => {
        receivedLiveOpen = true;
        applyOpenPayload(payload, true);
      });
    }

    const i18nReady = i18n
      ? i18n.init(
          api,
          () => {
            api
              .getInit()
              .then((fresh) => {
                if (fresh) applyOpenPayload(fresh, false);
              })
              .catch(() => renderList());
          },
          { prehydrate: true, deferReady: true }
        )
      : Promise.resolve();

    i18nReady.finally(() => {
      api
        .getInit()
        .then((res) => {
          if (!res) return;
          if (!receivedLiveOpen) {
            if (receivedLiveTheme) {
              const { uiTheme: _u, customTheme: _c, ...rest } = res;
              applyOpenPayload(rest, true);
            } else {
              applyOpenPayload(res, true);
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          if (i18n && typeof i18n.markReady === 'function') i18n.markReady();
        });
    });
  }
})();
