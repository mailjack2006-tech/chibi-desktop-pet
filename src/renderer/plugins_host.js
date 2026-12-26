// Declarative, CSP-Safe Plugin Widget Capsule Host for #smart-ui-layer.
// Renders enabled plugins from plugins/ using safe DOM APIs (zero innerHTML XSS risk).
(function (root) {
  'use strict';

  const ALLOWED_PLUGIN_ACTIONS = Object.freeze(['start_pomodoro', 'open_chat', 'add_todo', 'celebrate']);
  const ALLOWED_PLUGIN_ACTION_SET = new Set(ALLOWED_PLUGIN_ACTIONS);

  function createPluginIconSvg(iconName) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

    const paths =
      iconName === 'calendar'
        ? [
            { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '18', rx: '2' } },
            { tag: 'line', attrs: { x1: '16', y1: '2', x2: '16', y2: '6' } },
            { tag: 'line', attrs: { x1: '8', y1: '2', x2: '8', y2: '6' } },
            { tag: 'line', attrs: { x1: '3', y1: '10', x2: '21', y2: '10' } },
          ]
        : iconName === 'link'
          ? [
              { tag: 'path', attrs: { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' } },
              { tag: 'path', attrs: { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' } },
            ]
          : [{ tag: 'path', attrs: { d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z' } }];

    for (const p of paths) {
      const el = document.createElementNS('http://www.w3.org/2000/svg', p.tag);
      for (const [k, v] of Object.entries(p.attrs)) el.setAttribute(k, v);
      svg.appendChild(el);
    }
    return svg;
  }

  function createPluginsHost(containerEl, { onOpenUrl, onRunAction, onLayoutChanged, hideDelayMs = 450 } = {}) {
    let activeWidgets = [];
    let revealed = false;
    let hideTimer = null;
    let lastSignature = '';

    function clearHideTimer() {
      if (hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    }

    function applyRevealState(nextRevealed) {
      const target = activeWidgets.length > 0 && Boolean(nextRevealed);
      if (revealed === target) return false;
      revealed = target;
      if (containerEl) {
        containerEl.classList.toggle('is-visible', revealed);
      }
      if (onLayoutChanged) onLayoutChanged();
      return true;
    }

    function isPointInZone(mx, my, pad = 4) {
      // Disabled completely when hidden or when no plugin is enabled
      if (!revealed || activeWidgets.length === 0 || !containerEl) return false;
      const rect = containerEl.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return false;
      return (
        mx >= rect.left - pad &&
        mx <= rect.right + pad &&
        my >= rect.top - pad &&
        my <= rect.bottom + pad
      );
    }

    function setHoverActive(active, { immediate = false } = {}) {
      // Plugins OFF: do not arm or run any hover trigger
      if (activeWidgets.length === 0) {
        clearHideTimer();
        if (revealed) applyRevealState(false);
        return false;
      }
      if (active) {
        clearHideTimer();
        applyRevealState(true);
        return true;
      }
      if (immediate || hideDelayMs <= 0) {
        clearHideTimer();
        applyRevealState(false);
        return false;
      }
      if (revealed && hideTimer === null) {
        hideTimer = setTimeout(() => {
          hideTimer = null;
          applyRevealState(false);
        }, hideDelayMs);
      }
      return revealed;
    }

    function hideImmediate() {
      clearHideTimer();
      applyRevealState(false);
    }

    function render(widgets) {
      activeWidgets = Array.isArray(widgets)
        ? widgets.filter((w) => w && typeof w === 'object' && !Array.isArray(w))
        : [];
      if (!containerEl) return;

      if (activeWidgets.length === 0) {
        clearHideTimer();
        revealed = false;
        const wasNonEmpty = lastSignature !== '';
        lastSignature = '';
        containerEl.textContent = '';
        containerEl.classList.remove('has-plugins', 'is-visible');
        if (wasNonEmpty && onLayoutChanged) onLayoutChanged();
        return;
      }

      // Skip redundant DOM rebuilds on periodic refreshes so active hovers/clicks never break
      let nextSignature = '';
      try {
        nextSignature = JSON.stringify(activeWidgets);
      } catch (_) {
        nextSignature = String(Date.now());
      }
      if (nextSignature === lastSignature) {
        containerEl.classList.add('has-plugins');
        containerEl.classList.toggle('is-visible', revealed);
        return;
      }
      lastSignature = nextSignature;
      containerEl.textContent = '';

      for (const w of activeWidgets) {
        if (!w || typeof w !== 'object') continue;
        const card = document.createElement('div');
        card.className = 'plugin-capsule';

        const top = document.createElement('div');
        top.className = 'plugin-cap-top';

        const left = document.createElement('div');
        left.className = 'plugin-cap-left';
        const iconSpan = document.createElement('span');
        iconSpan.className = 'plugin-cap-icon';
        iconSpan.appendChild(createPluginIconSvg(w.icon));
        const titleSpan = document.createElement('span');
        titleSpan.className = 'plugin-cap-title';
        titleSpan.textContent = w.title || w.name || '';
        left.appendChild(iconSpan);
        left.appendChild(titleSpan);
        top.appendChild(left);

        if (w.badge) {
          const badge = document.createElement('span');
          badge.className = 'plugin-cap-badge';
          badge.textContent = w.badge;
          top.appendChild(badge);
        }
        card.appendChild(top);

        if (w.subtitle) {
          const sub = document.createElement('div');
          sub.className = 'plugin-cap-sub';
          sub.textContent = w.subtitle;
          card.appendChild(sub);
        }

        if (Array.isArray(w.actions) && w.actions.length > 0) {
          const row = document.createElement('div');
          row.className = 'plugin-cap-actions';
          for (const act of w.actions) {
            if (!act || typeof act !== 'object') continue;
            const label = typeof act.label === 'string' ? act.label.trim() : '';
            if (!label) continue;

            const actionName = typeof act.action === 'string' ? act.action.trim().toLowerCase() : '';
            if (actionName && ALLOWED_PLUGIN_ACTION_SET.has(actionName)) {
              const payload =
                act.payload && typeof act.payload === 'object' && !Array.isArray(act.payload) ? act.payload : {};
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'plugin-cap-btn plugin-cap-btn--action';
              btn.textContent = label;
              btn.dataset.pluginAction = actionName;
              btn.title =
                actionName === 'add_todo' && typeof payload.text === 'string' && payload.text.trim()
                  ? payload.text.trim()
                  : label;
              btn.addEventListener('click', (e) => {
                e.stopPropagation();
                btn.blur();
                if (onRunAction) {
                  onRunAction({
                    pluginId: typeof w.id === 'string' ? w.id : '',
                    action: actionName,
                    payload,
                  });
                }
              });
              row.appendChild(btn);
              continue;
            }

            const url = typeof act.url === 'string' ? act.url.trim() : '';
            if (!url || !/^https?:\/\//i.test(url)) continue;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'plugin-cap-btn';
            btn.textContent = label;
            btn.title = url;
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              btn.blur();
              if (onOpenUrl) onOpenUrl(url);
            });
            row.appendChild(btn);
          }
          if (row.childElementCount > 0) {
            card.appendChild(row);
          }
        }

        containerEl.appendChild(card);
      }

      // Mount geometry for bubble hover-zone, while staying hidden until triggered
      containerEl.classList.add('has-plugins');
      containerEl.classList.toggle('is-visible', revealed);
      if (onLayoutChanged) onLayoutChanged();
    }

    return {
      render,
      hasWidgets: () => activeWidgets.length > 0,
      isVisible: () => activeWidgets.length > 0 && revealed,
      count: () => activeWidgets.length,
      isPointInZone,
      setHoverActive,
      hideImmediate,
    };
  }

  const api = { createPluginsHost, ALLOWED_PLUGIN_ACTIONS };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ChibiPluginsHost = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
