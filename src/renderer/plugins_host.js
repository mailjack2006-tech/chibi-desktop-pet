// Declarative, CSP-Safe Plugin Widget Capsule Host for #smart-ui-layer.
// Renders enabled plugins from plugins/ using safe DOM APIs (zero innerHTML XSS risk).
(function (root) {
  'use strict';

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

  function createPluginsHost(containerEl, { onOpenUrl, onLayoutChanged }) {
    let activeWidgets = [];

    function render(widgets) {
      activeWidgets = Array.isArray(widgets) ? widgets.filter(Boolean) : [];
      if (!containerEl) return;
      containerEl.textContent = '';

      if (activeWidgets.length === 0) {
        containerEl.classList.remove('is-visible');
        if (onLayoutChanged) onLayoutChanged();
        return;
      }

      for (const w of activeWidgets) {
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
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'plugin-cap-btn';
            btn.textContent = act.label;
            btn.title = act.url;
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              if (onOpenUrl) onOpenUrl(act.url);
            });
            row.appendChild(btn);
          }
          card.appendChild(row);
        }

        containerEl.appendChild(card);
      }

      containerEl.classList.add('is-visible');
      if (onLayoutChanged) onLayoutChanged();
    }

    return {
      render,
      isVisible: () => activeWidgets.length > 0,
      count: () => activeWidgets.length,
    };
  }

  root.ChibiPluginsHost = { createPluginsHost };
})(window);
