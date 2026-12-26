(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CODE_COPY_RESET_MS = 1600;
  const BARE_URL_TRAILING_PUNCT_RE = /[.,;:!?*。，；：！？、》」』】）"'’”]$/;

  const netSafety =
    typeof window !== 'undefined' && window.ChibiNetSafety
      ? window.ChibiNetSafety
      : typeof require === 'function'
        ? require('./src/shared/net_safety')
        : null;

  const aiSettingsShared =
    typeof window !== 'undefined' && window.ChibiAiSettings
      ? window.ChibiAiSettings
      : typeof require === 'function'
        ? require('./src/renderer/ai_settings_shared')
        : null;

  function isPrivateOrReservedChatHost(hostname) {
    return netSafety ? netSafety.isPrivateOrReservedHost(hostname) : true;
  }

  function parseSafeChatUrl(rawUrl) {
    if (!netSafety) return null;
    const parsed = netSafety.parseSafePublicHttpUrl(rawUrl);
    if (!parsed) return null;
    return {
      href: parsed.href,
      host: parsed.host,
      protocol: parsed.protocol,
      isHttp: parsed.protocol === 'http:',
    };
  }

  function countChar(str, ch) {
    let count = 0;
    for (let i = 0; i < str.length; i += 1) {
      if (str[i] === ch) count += 1;
    }
    return count;
  }

  function trimBareUrlTrailing(rawToken) {
    let candidate = String(rawToken || '');
    let trailing = '';
    while (candidate.length > 0) {
      const last = candidate[candidate.length - 1];
      if (BARE_URL_TRAILING_PUNCT_RE.test(last)) {
        trailing = last + trailing;
        candidate = candidate.slice(0, -1);
        continue;
      }
      if (last === ')' && countChar(candidate, ')') > countChar(candidate, '(')) {
        trailing = last + trailing;
        candidate = candidate.slice(0, -1);
        continue;
      }
      if (last === ']' && countChar(candidate, ']') > countChar(candidate, '[')) {
        trailing = last + trailing;
        candidate = candidate.slice(0, -1);
        continue;
      }
      if (last === '}' && countChar(candidate, '}') > countChar(candidate, '{')) {
        trailing = last + trailing;
        candidate = candidate.slice(0, -1);
        continue;
      }
      break;
    }
    return { url: candidate, trailing };
  }

  function extractFenceLang(infoStr) {
    const trimmed = String(infoStr || '').trim();
    if (!trimmed) return '';
    const firstToken = trimmed.split(/\s+/)[0] || '';
    const m = firstToken.match(/^[a-zA-Z0-9_+#.-]{1,24}/);
    return m ? m[0].toLowerCase() : '';
  }

  function parseMarkdownBlocks(raw) {
    const text = String(raw || '').replace(/\r\n?/g, '\n');
    const lines = text.split('\n');
    const blocks = [];

    let inCode = false;
    let fenceChar = '';
    let fenceLen = 0;
    let codeLang = '';
    let codeLines = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!inCode) {
        const openM = line.match(/^\s{0,3}(`{3,}|~{3,})([^\n]*)$/);
        if (openM) {
          const marker = openM[1];
          const info = openM[2] || '';
          // Per CommonMark, backtick fence info strings cannot contain backticks (so ```inline``` stays prose)
          if (!(marker[0] === '`' && info.includes('`'))) {
            inCode = true;
            fenceChar = marker[0];
            fenceLen = marker.length;
            codeLang = extractFenceLang(info);
            codeLines = [];
            continue;
          }
        }
        blocks.push({ type: 'line', text: line });
      } else {
        const closeM = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
        if (closeM && closeM[1][0] === fenceChar && closeM[1].length >= fenceLen) {
          blocks.push({
            type: 'code',
            lang: codeLang,
            code: codeLines.join('\n'),
            closed: true,
          });
          inCode = false;
          fenceChar = '';
          fenceLen = 0;
          codeLang = '';
          codeLines = [];
        } else {
          codeLines.push(line);
        }
      }
    }

    if (inCode) {
      blocks.push({
        type: 'code',
        lang: codeLang,
        code: codeLines.join('\n'),
        closed: false,
      });
    }

    return blocks;
  }

  function parseInlineSegments(line, { allowBold = true } = {}) {
    const src = String(line || '');
    const out = [];
    const len = src.length;
    let i = 0;
    let textBuf = '';

    const flushText = () => {
      if (textBuf) {
        if (out.length > 0 && out[out.length - 1].type === 'text') {
          out[out.length - 1].text += textBuf;
        } else {
          out.push({ type: 'text', text: textBuf });
        }
        textBuf = '';
      }
    };

    while (i < len) {
      const ch = src[i];

      // 1. Inline code (`...`) — literal contents, never linkified or bolded
      if (ch === '`') {
        const closeIdx = src.indexOf('`', i + 1);
        if (closeIdx > i + 1) {
          flushText();
          out.push({ type: 'code', text: src.slice(i + 1, closeIdx) });
          i = closeIdx + 1;
          continue;
        }
      }

      // 2. Markdown link [label](url) with balanced parentheses inside url
      if (ch === '[') {
        const closeBracket = src.indexOf(']', i + 1);
        if (closeBracket > i + 1 && src[closeBracket + 1] === '(') {
          let p = closeBracket + 2;
          let depth = 1;
          while (p < len && depth > 0) {
            if (src[p] === '(') depth += 1;
            else if (src[p] === ')') depth -= 1;
            else if (/\s/.test(src[p])) break;
            if (depth > 0) p += 1;
          }
          if (depth === 0 && p > closeBracket + 2) {
            const rawLabel = src.slice(i + 1, closeBracket);
            const rawTarget = src.slice(closeBracket + 2, p);
            const fullToken = src.slice(i, p + 1);
            const parsed = parseSafeChatUrl(rawTarget);
            if (parsed) {
              let safeLabel = rawLabel.trim() || parsed.href;
              // Anti-spoofing: if link label itself looks like another URL with a different host, surface real host
              if (/^https?:\/\//i.test(safeLabel)) {
                try {
                  const labelHost = new URL(safeLabel).hostname.toLowerCase();
                  if (labelHost && labelHost !== parsed.host.toLowerCase()) {
                    safeLabel = `${safeLabel} (${parsed.host})`;
                  }
                } catch (_) {
                  safeLabel = `${safeLabel} (${parsed.host})`;
                }
              }
              flushText();
              out.push({
                type: 'link',
                label: safeLabel,
                url: parsed.href,
                host: parsed.host,
                isHttp: parsed.isHttp,
              });
            } else {
              // Unsafe protocol (javascript:, file:, data:, private IP, etc.) stays strictly inert text
              textBuf += fullToken;
            }
            i = p + 1;
            continue;
          }
        }
      }

      // 3. Bare http:// or https:// URL (avoid matching inside an identifier like foohttp://)
      if ((ch === 'h' || ch === 'H') && /^https?:\/\//i.test(src.slice(i, i + 8))) {
        const prevCh = i > 0 ? src[i - 1] : '';
        if (!prevCh || !/[a-zA-Z0-9_]/.test(prevCh)) {
          let end = i;
          while (end < len && !/[\s<>"'`，。！？、；：（）「」『』【】《》〈〉〔〕“”‘’]/.test(src[end])) {
            end += 1;
          }
          const rawToken = src.slice(i, end);
          const { url: candidate, trailing } = trimBareUrlTrailing(rawToken);
          const parsed = parseSafeChatUrl(candidate);
          if (parsed) {
            flushText();
            out.push({
              type: 'link',
              label: candidate,
              url: parsed.href,
              host: parsed.host,
              isHttp: parsed.isHttp,
            });
            if (trailing) textBuf += trailing;
          } else {
            textBuf += rawToken;
          }
          i = end;
          continue;
        }
      }

      // 4. Bold (**...**) — supports one-level nested inline links and inline code
      if (allowBold && ch === '*' && src[i + 1] === '*') {
        const closeBold = src.indexOf('**', i + 2);
        if (closeBold > i + 2) {
          flushText();
          const inner = src.slice(i + 2, closeBold);
          const children = parseInlineSegments(inner, { allowBold: false });
          const hasRichChild = children.some((c) => c.type !== 'text');
          out.push(hasRichChild ? { type: 'bold', text: inner, children } : { type: 'bold', text: inner });
          i = closeBold + 2;
          continue;
        }
      }

      textBuf += ch;
      i += 1;
    }

    flushText();
    return out;
  }

  function createSvgIcon(doc, kind) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    const setAttrs = (el, attrs) => {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
      }
    };
    const addChild = (tag, attrs) => {
      const node = doc.createElementNS(SVG_NS, tag);
      setAttrs(node, attrs);
      svg.appendChild(node);
    };

    if (kind === 'shield') {
      setAttrs(svg, {
        width: 14,
        height: 14,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 2,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      });
      addChild('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' });
      addChild('polyline', { points: '9 12 11 14 15 10' });
    } else if (kind === 'copy') {
      setAttrs(svg, {
        width: 12,
        height: 12,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 2,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      });
      addChild('rect', { x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 });
      addChild('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' });
    } else if (kind === 'check') {
      setAttrs(svg, {
        width: 12,
        height: 12,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 2.3,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      });
      addChild('polyline', { points: '20 6 9 17 4 12' });
    } else if (kind === 'link') {
      setAttrs(svg, {
        width: 11,
        height: 11,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 2.1,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
      });
      addChild('path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' });
      addChild('polyline', { points: '15 3 21 3 21 9' });
      addChild('line', { x1: 10, y1: 14, x2: 21, y2: 3 });
    }
    return svg;
  }

  async function copyTextToClipboard(text) {
    const val = String(text || '');
    if (!val) return false;
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(val);
        return true;
      } catch (_) {}
    }
    if (typeof document !== 'undefined' && document.body && typeof document.execCommand === 'function') {
      const prevFocus = document.activeElement;
      const ta = document.createElement('textarea');
      ta.value = val;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      let ok = false;
      try {
        ta.focus();
        ta.select();
        ok = Boolean(document.execCommand('copy'));
      } catch (_) {
        ok = false;
      } finally {
        ta.remove();
        if (prevFocus && typeof prevFocus.focus === 'function') {
          try {
            prevFocus.focus({ preventScroll: true });
          } catch (_) {}
        }
      }
      return ok;
    }
    return false;
  }

  function createMessageRenderer(opts = {}) {
    const doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    const t = typeof opts.t === 'function' ? opts.t : (key) => String(key || '');
    const onOpenSafeUrl = typeof opts.onOpenSafeUrl === 'function' ? opts.onOpenSafeUrl : () => {};
    const copyText = typeof opts.copyText === 'function' ? opts.copyText : copyTextToClipboard;
    const setTimer = typeof opts.setTimeoutFn === 'function' ? opts.setTimeoutFn : setTimeout;
    const clearTimer = typeof opts.clearTimeoutFn === 'function' ? opts.clearTimeoutFn : clearTimeout;

    function clearBlockTimer(blockEl) {
      if (blockEl && blockEl._copyTimer) {
        clearTimer(blockEl._copyTimer);
        blockEl._copyTimer = 0;
      }
    }

    function clearNodeTimers(node) {
      if (!node) return;
      if (node._copyTimer) clearBlockTimer(node);
      if (typeof node.querySelectorAll === 'function') {
        node.querySelectorAll('.code-block').forEach((blk) => clearBlockTimer(blk));
      }
    }

    function applyCopyBtnState(btn, state) {
      btn._copyState = state;
      btn.classList.toggle('is-copied', state === 'copied');
      btn.classList.toggle('is-err', state === 'err');
      if (btn._iconWrap) {
        btn._iconWrap.replaceChildren(createSvgIcon(doc, state === 'copied' ? 'check' : 'copy'));
      }
      if (btn._labelEl) {
        if (state === 'copied') {
          btn._labelEl.textContent = t('chat.feed.codeCopied');
        } else if (state === 'err') {
          btn._labelEl.textContent = t('chat.feed.codeCopyFailed');
        } else {
          btn._labelEl.textContent = t('chat.feed.codeCopy');
        }
      }
      const titleStr = t('chat.feed.codeCopyTitle');
      btn.title = titleStr;
      btn.setAttribute('aria-label', titleStr);
    }

    function updateLangLabel(langEl, lang) {
      if (lang) {
        langEl.dataset.empty = 'false';
        langEl.textContent = lang;
      } else {
        langEl.dataset.empty = 'true';
        langEl.textContent = t('chat.feed.codePlainText');
      }
    }

    function createCodeBlockEl(block) {
      const wrap = doc.createElement('div');
      wrap.className = 'code-block' + (block.closed ? '' : ' is-streaming');
      wrap.dataset.closed = block.closed ? 'true' : 'false';
      wrap._codeText = block.code;
      wrap._copyTimer = 0;

      const head = doc.createElement('div');
      head.className = 'code-block-head';

      const langEl = doc.createElement('span');
      langEl.className = 'code-lang';
      updateLangLabel(langEl, block.lang);

      const copyBtn = doc.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'code-copy-btn';
      const iconWrap = doc.createElement('span');
      iconWrap.className = 'code-copy-icon';
      const labelEl = doc.createElement('span');
      labelEl.className = 'code-copy-label';
      copyBtn.appendChild(iconWrap);
      copyBtn.appendChild(labelEl);
      copyBtn._iconWrap = iconWrap;
      copyBtn._labelEl = labelEl;
      copyBtn.disabled = !block.code;
      applyCopyBtnState(copyBtn, 'idle');

      copyBtn.addEventListener('click', async () => {
        const latestCode = typeof wrap._codeText === 'string' ? wrap._codeText : '';
        if (!latestCode) return;
        let ok = false;
        try {
          ok = Boolean(await copyText(latestCode));
        } catch (_) {
          ok = false;
        }
        clearBlockTimer(wrap);
        applyCopyBtnState(copyBtn, ok ? 'copied' : 'err');
        wrap._copyTimer = setTimer(() => {
          wrap._copyTimer = 0;
          applyCopyBtnState(copyBtn, 'idle');
        }, CODE_COPY_RESET_MS);
      });

      head.appendChild(langEl);
      head.appendChild(copyBtn);

      const pre = doc.createElement('pre');
      pre.className = 'code-pre';
      const codeEl = doc.createElement('code');
      codeEl.textContent = block.code;
      pre.appendChild(codeEl);

      wrap.appendChild(head);
      wrap.appendChild(pre);

      wrap._langEl = langEl;
      wrap._copyBtn = copyBtn;
      wrap._codeEl = codeEl;
      return wrap;
    }

    function patchCodeBlockEl(wrap, prev, next) {
      if (prev.lang !== next.lang && wrap._langEl) {
        updateLangLabel(wrap._langEl, next.lang);
      }
      if (prev.code !== next.code) {
        wrap._codeText = next.code;
        if (wrap._codeEl) wrap._codeEl.textContent = next.code;
        if (wrap._copyBtn) wrap._copyBtn.disabled = !next.code;
      }
      if (prev.closed !== next.closed) {
        wrap.classList.toggle('is-streaming', !next.closed);
        wrap.dataset.closed = next.closed ? 'true' : 'false';
      }
    }

    function applyLinkButtonTitle(btn, url, isHttp) {
      const title = isHttp
        ? t('chat.feed.linkBtnHttpTitle', { url })
        : t('chat.feed.linkBtnTitle', { url });
      btn.title = title;
      btn.setAttribute('aria-label', title);
    }

    function appendInlineSegments(parent, segs) {
      for (let i = 0; i < segs.length; i += 1) {
        const seg = segs[i];
        if (seg.type === 'code') {
          const c = doc.createElement('code');
          c.textContent = seg.text;
          parent.appendChild(c);
        } else if (seg.type === 'bold') {
          const b = doc.createElement('strong');
          if (Array.isArray(seg.children) && seg.children.length > 0) {
            appendInlineSegments(b, seg.children);
          } else {
            b.textContent = seg.text;
          }
          parent.appendChild(b);
        } else if (seg.type === 'link') {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'msg-link-btn' + (seg.isHttp ? ' is-http' : '');
          btn.dataset.url = seg.url;
          btn.dataset.isHttp = seg.isHttp ? 'true' : 'false';
          applyLinkButtonTitle(btn, seg.url, seg.isHttp);

          const txt = doc.createElement('span');
          txt.className = 'msg-link-label';
          txt.textContent = seg.label;
          const icon = doc.createElement('span');
          icon.className = 'msg-link-icon';
          icon.appendChild(createSvgIcon(doc, 'link'));

          btn.appendChild(txt);
          btn.appendChild(icon);
          btn.addEventListener('click', (e) => {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            const verified = parseSafeChatUrl(btn.dataset.url);
            if (verified) onOpenSafeUrl(verified);
          });
          parent.appendChild(btn);
        } else if (seg.text) {
          parent.appendChild(doc.createTextNode(seg.text));
        }
      }
    }

    function populateLineEl(lineEl, line) {
      const frag = doc.createDocumentFragment();
      if (!line) {
        frag.appendChild(doc.createElement('br'));
      } else {
        appendInlineSegments(frag, parseInlineSegments(line));
      }
      lineEl.replaceChildren(frag);
    }

    function createBlockNode(block) {
      if (block.type === 'code') {
        return createCodeBlockEl(block);
      }
      const lineEl = doc.createElement('div');
      lineEl.className = 'assistant-line';
      populateLineEl(lineEl, block.text);
      return lineEl;
    }

    // Incremental block-level DOM patch: unchanged lines & active code blocks are never rebuilt during streaming
    function renderFormattedText(el, raw) {
      const blocks = parseMarkdownBlocks(raw);
      const prevBlocks = Array.isArray(el._renderedBlocks) ? el._renderedBlocks : [];

      if (el.children.length !== prevBlocks.length) {
        clearNodeTimers(el);
        el.replaceChildren();
        prevBlocks.length = 0;
      }

      for (let i = 0; i < blocks.length; i += 1) {
        const next = blocks[i];
        if (i < el.children.length) {
          const prev = prevBlocks[i];
          const existing = el.children[i];
          if (!prev || prev.type !== next.type) {
            clearNodeTimers(existing);
            const replacement = createBlockNode(next);
            el.replaceChild(replacement, existing);
            prevBlocks[i] = next;
          } else if (next.type === 'line') {
            if (prev.text !== next.text) {
              populateLineEl(existing, next.text);
              prevBlocks[i] = next;
            }
          } else {
            patchCodeBlockEl(existing, prev, next);
            prevBlocks[i] = next;
          }
        } else {
          el.appendChild(createBlockNode(next));
          prevBlocks.push(next);
        }
      }

      while (el.children.length > blocks.length) {
        const tail = el.lastElementChild;
        clearNodeTimers(tail);
        tail.remove();
        prevBlocks.pop();
      }

      el._renderedBlocks = prevBlocks;
    }

    function refreshLocalizedControls(container) {
      if (!container || typeof container.querySelectorAll !== 'function') return;
      container.querySelectorAll('.code-lang[data-empty="true"]').forEach((langEl) => {
        langEl.textContent = t('chat.feed.codePlainText');
      });
      container.querySelectorAll('.code-copy-btn').forEach((btn) => {
        applyCopyBtnState(btn, btn._copyState || 'idle');
      });
      container.querySelectorAll('.msg-link-btn').forEach((btn) => {
        const url = btn.dataset.url || '';
        const isHttp = btn.dataset.isHttp === 'true';
        if (url) applyLinkButtonTitle(btn, url, isHttp);
      });
    }

    return {
      renderFormattedText,
      refreshLocalizedControls,
      clearNodeTimers,
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      isPrivateOrReservedChatHost,
      parseSafeChatUrl,
      trimBareUrlTrailing,
      extractFenceLang,
      parseMarkdownBlocks,
      parseInlineSegments,
      createSvgIcon,
      createMessageRenderer,
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.getElementById('feed')) {
    return;
  }

  const api = window.chatAPI;
  const i18n = window.ChibiI18n;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : String(key || ''));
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
  const btnScrollBottom = document.getElementById('btn-scroll-bottom');
  const scrollBottomLabel = document.getElementById('scroll-bottom-label');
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
  const cfgKeyClear = document.getElementById('cfg-key-clear');
  const cfgSecWarn = document.getElementById('cfg-sec-warn');
  const cfgSecWarnText = document.getElementById('cfg-sec-warn-text');
  const cfgReencrypt = document.getElementById('cfg-reencrypt');
  const cfgModel = document.getElementById('cfg-model');
  const cfgFetchModels = document.getElementById('cfg-fetch-models');
  const cfgTest = document.getElementById('cfg-test');
  const cfgModelChips = document.getElementById('cfg-model-chips');
  const cfgCharPersonaNote = document.getElementById('cfg-char-persona-note');
  const cfgCharPersonaLabel = document.getElementById('cfg-char-persona-label');
  const cfgCharPersonaPreview = document.getElementById('cfg-char-persona-preview');
  const cfgUseCharPersona = document.getElementById('cfg-use-char-persona');
  const cfgPersona = document.getElementById('cfg-persona');
  const cfgPersonaCount = document.getElementById('cfg-persona-count');
  const cfgCtx = document.getElementById('cfg-ctx');
  const cfgTools = document.getElementById('cfg-tools');
  const cfgSys = document.getElementById('cfg-sys');
  const cfgStatus = document.getElementById('cfg-status');
  const cfgSave = document.getElementById('cfg-save');

  function getProviders() {
    return aiSettingsShared.getProviderPresetsSafe(window.ChibiPresets, i18n);
  }

  function getPersonas() {
    return aiSettingsShared.getPersonaPresetsSafe(window.ChibiPresets, i18n);
  }

  function syncPresetUiLabels() {
    aiSettingsShared.syncProviderSelectLabels(cfgProvider, window.ChibiPresets, i18n);
    aiSettingsShared.syncBuiltInPersonaInput(cfgPersona, cfgPersonaCount, {
      dirty: settingsDirty,
      presetsMod: window.ChibiPresets,
      i18n,
      maxLen: MAX_PERSONA_LEN,
    });
  }

  const MAX_PERSONA_LEN = (window.ChibiPresets && window.ChibiPresets.MAX_PERSONA_LEN) || 4000;

  const BOTTOM_STICKY_PX = 16;
  const JUMP_BTN_SHOW_PX = 64;
  const MAX_FEED_MESSAGES = 120;
  const MAX_FEED_IMAGES = 12;

  let isStreaming = false;
  let activeRequestId = 0;
  let pendingImage = '';
  let activeAssistantRow = null;
  let activeAssistantTextEl = null;
  let activeAssistantBuf = '';
  let splitAfterTool = false;

  // Settings & async request coordination state
  let settingsDirty = false;
  let lastSavedConfig = null;
  let currentContext = null;
  let modelsReqSeq = 0;
  let testReqSeq = 0;
  let capturingScreen = false;
  let cfgStatusI18n = null;
  let i18nInitialized = !i18n;
  let pendingInitConfig = null;
  let pendingInitContext = null;
  let liveConfigSyncSeq = 0;
  let liveContextSyncSeq = 0;

  // Smart sticky-bottom scroll state (never fights user scrolling up/down during streaming)
  let autoFollowBottom = true;
  let isUserDraggingScrollbar = false;
  let isProgrammaticScroll = false;
  let programmaticScrollPrevTop = 0;
  let programmaticScrollTarget = 0;
  let programmaticScrollTimer = 0;
  let suppressReengageUntil = 0;
  let lastObservedScrollTop = 0;
  let touchStartY = 0;

  // Coalesce high-frequency streaming deltas to animation frames
  let pendingRenderFrame = 0;
  let hasPendingDeltaRender = false;

  function parseHexLum(hex) {
    const m = String(hex || '').trim().match(/^#([0-9a-f]{6})$/i);
    if (!m) return 1;
    const n = parseInt(m[1], 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }

  function syncColorScheme() {
    const theme = root.dataset.theme || 'ios-light';
    if (theme === 'ios-dark') {
      root.style.colorScheme = 'dark';
    } else if (theme === 'custom') {
      const bg = root.style.getPropertyValue('--bg') || '';
      root.style.colorScheme = parseHexLum(bg) < 0.34 ? 'dark' : 'light';
    } else {
      root.style.colorScheme = 'light';
    }
  }

  function applyChatTheme(payloadOrTheme, customTheme) {
    if (window.ChibiTheme && typeof window.ChibiTheme.applyPayload === 'function') {
      window.ChibiTheme.applyPayload(root, payloadOrTheme, customTheme);
    }
    syncColorScheme();
  }

  function setCfgStatusKey(cls, key, vars) {
    cfgStatusI18n = key ? { key, vars } : null;
    if (!cfgStatus) return;
    cfgStatus.className = cls || 'status-line';
    cfgStatus.textContent = key ? t(key, vars) : '';
  }

  function setCfgStatusRaw(cls, text) {
    cfgStatusI18n = null;
    if (!cfgStatus) return;
    cfgStatus.className = cls || 'status-line';
    cfgStatus.textContent = String(text || '');
  }

  function hideApiKeyPlaintext() {
    if (cfgApiKey) cfgApiKey.type = 'password';
    if (cfgKeyEye) cfgKeyEye.textContent = t('chat.settings.keyShow');
  }

  function cleanIpcError(err, fallback) {
    return aiSettingsShared.cleanIpcError(err, fallback);
  }

  function getUrlOriginSafe(rawUrl) {
    return aiSettingsShared.getUrlOriginSafe(rawUrl);
  }

  function isValidAvatarSrc(url) {
    const s = String(url || '').trim();
    return Boolean(s && (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(s) || /^file:\/\//i.test(s)));
  }

  if (emptyAvatar) {
    emptyAvatar.addEventListener('error', () => {
      emptyAvatar.style.display = 'none';
    });
  }

  function setTab(tab) {
    const isSettings = tab === 'settings';
    tabChat.classList.toggle('is-active', !isSettings);
    tabSettings.classList.toggle('is-active', isSettings);
    paneChat.classList.toggle('is-active', !isSettings);
    paneSettings.classList.toggle('is-active', isSettings);
    closePlusMenu();
    if (!isSettings) {
      hideApiKeyPlaintext();
      if (autoFollowBottom) scrollToBottom(false);
      else updateScrollBottomBtn();
      setTimeout(() => composer.focus(), 30);
    }
  }

  function closePlusMenu() {
    plusMenu.classList.remove('is-open');
  }

  function setStreaming(streaming) {
    isStreaming = Boolean(streaming);
    btnSend.classList.toggle('is-stop', isStreaming);
    iconSend.style.display = isStreaming ? 'none' : 'block';
    iconStop.style.display = isStreaming ? 'block' : 'none';
    btnSend.title = isStreaming ? t('chat.composer.stopTitle') : t('chat.composer.sendTitle');
    updateScrollBottomBtn();
  }

  const SAFE_CHAT_IMG_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i;

  function setAttachment(dataUrl) {
    const raw = typeof dataUrl === 'string' ? dataUrl.trim() : '';
    pendingImage = raw && SAFE_CHAT_IMG_DATA_URL_RE.test(raw) ? raw : '';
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

  function getDistanceFromBottom() {
    return Math.max(0, feed.scrollHeight - feed.clientHeight - feed.scrollTop);
  }

  function updateScrollBottomBtn() {
    if (!btnScrollBottom) return;
    const dist = getDistanceFromBottom();
    const canScroll = feed.scrollHeight > feed.clientHeight + 8;
    const show = canScroll && !autoFollowBottom && dist > JUMP_BTN_SHOW_PX;
    btnScrollBottom.classList.toggle('is-visible', show);
    if (scrollBottomLabel) {
      scrollBottomLabel.textContent = isStreaming
        ? t('chat.feed.scrollBottomNew')
        : t('chat.feed.scrollBottom');
    }
  }

  function detachAutoFollow(suppressMs = 300) {
    autoFollowBottom = false;
    isProgrammaticScroll = false;
    if (programmaticScrollTimer) {
      clearTimeout(programmaticScrollTimer);
      programmaticScrollTimer = 0;
    }
    if (suppressMs > 0) {
      suppressReengageUntil = Math.max(suppressReengageUntil, Date.now() + suppressMs);
    }
    updateScrollBottomBtn();
  }

  function resetScrollState() {
    if (programmaticScrollTimer) {
      clearTimeout(programmaticScrollTimer);
      programmaticScrollTimer = 0;
    }
    isProgrammaticScroll = false;
    programmaticScrollPrevTop = 0;
    programmaticScrollTarget = 0;
    isUserDraggingScrollbar = false;
    suppressReengageUntil = 0;
    autoFollowBottom = true;
    feed.scrollTop = 0;
    lastObservedScrollTop = 0;
    updateScrollBottomBtn();
  }

  function scrollToBottom(force = false) {
    if (force) {
      autoFollowBottom = true;
      isUserDraggingScrollbar = false;
      suppressReengageUntil = 0;
    }
    if (!autoFollowBottom || isUserDraggingScrollbar) {
      updateScrollBottomBtn();
      return;
    }
    const targetTop = Math.max(0, feed.scrollHeight - feed.clientHeight);
    programmaticScrollPrevTop = feed.scrollTop;
    isProgrammaticScroll = true;
    programmaticScrollTarget = targetTop;
    feed.scrollTop = targetTop;
    lastObservedScrollTop = feed.scrollTop;
    if (programmaticScrollTimer) clearTimeout(programmaticScrollTimer);
    programmaticScrollTimer = setTimeout(() => {
      isProgrammaticScroll = false;
      programmaticScrollTimer = 0;
    }, 60);
    updateScrollBottomBtn();
  }

  function requestSafeLinkOpen(parsedUrl) {
    const safe =
      parsedUrl && typeof parsedUrl === 'object'
        ? parseSafeChatUrl(parsedUrl.href)
        : parseSafeChatUrl(parsedUrl);
    if (!safe) return;
    if (isStreaming) {
      stopStreaming();
    }
    const translated = t('chat.feed.openLinkCommand', { url: safe.href });
    const openCmd = translated && translated.includes(safe.href) ? translated : safe.href;
    appendUserMessage(openCmd, '');
    beginAssistantRow();
    const reqId = ++activeRequestId;
    setStreaming(true);
    if (api) api.sendMessage({ text: openCmd, imageDataUrl: '', requestId: reqId });
  }

  const messageRenderer = createMessageRenderer({
    doc: document,
    t,
    onOpenSafeUrl: requestSafeLinkOpen,
    copyText: copyTextToClipboard,
  });

  function renderFormattedText(el, raw) {
    messageRenderer.renderFormattedText(el, raw);
  }

  function cancelPendingDeltaRender() {
    if (pendingRenderFrame) {
      cancelAnimationFrame(pendingRenderFrame);
      pendingRenderFrame = 0;
    }
    hasPendingDeltaRender = false;
  }

  function flushPendingDeltaRender() {
    if (pendingRenderFrame) {
      cancelAnimationFrame(pendingRenderFrame);
      pendingRenderFrame = 0;
    }
    if (!hasPendingDeltaRender) return;
    hasPendingDeltaRender = false;
    if (!activeAssistantBuf) return;
    const el = ensureAssistantTextEl();
    renderFormattedText(el, activeAssistantBuf);
    scrollToBottom(false);
  }

  function scheduleDeltaRender() {
    hasPendingDeltaRender = true;
    if (pendingRenderFrame) return;
    pendingRenderFrame = requestAnimationFrame(() => {
      pendingRenderFrame = 0;
      flushPendingDeltaRender();
    });
  }

  function hideEmptyState() {
    if (emptyState) emptyState.style.display = 'none';
  }

  function trimMessageFeed() {
    const rows = feed.querySelectorAll('.msg-row');
    if (rows.length > MAX_FEED_MESSAGES) {
      let excess = rows.length - MAX_FEED_MESSAGES;
      for (let i = 0; i < rows.length && excess > 0; i += 1) {
        const row = rows[i];
        if (row === activeAssistantRow) continue;
        messageRenderer.clearNodeTimers(row);
        row.querySelectorAll('img.msg-img').forEach((img) => {
          img.removeAttribute('src');
        });
        row.remove();
        excess -= 1;
      }
    }
    const imgs = feed.querySelectorAll('img.msg-img');
    if (imgs.length > MAX_FEED_IMAGES) {
      const dropCount = imgs.length - MAX_FEED_IMAGES;
      for (let i = 0; i < dropCount; i += 1) {
        const img = imgs[i];
        const badge = document.createElement('span');
        badge.className = 'msg-img-archived';
        badge.dataset.i18n = 'chat.feed.archivedImage';
        badge.textContent = t('chat.feed.archivedImage');
        img.removeAttribute('src');
        img.replaceWith(badge);
      }
    }
  }

  function appendUserMessage(text, imgUrl) {
    hideEmptyState();
    const row = document.createElement('div');
    row.className = 'msg-row is-user';
    if (imgUrl && typeof imgUrl === 'string' && SAFE_CHAT_IMG_DATA_URL_RE.test(imgUrl.trim())) {
      const img = document.createElement('img');
      img.className = 'msg-img';
      img.alt = t('chat.feed.attachedImageAlt');
      img.addEventListener('load', () => {
        if (autoFollowBottom) scrollToBottom(false);
        else updateScrollBottomBtn();
      });
      img.src = imgUrl.trim();
      row.appendChild(img);
    }
    if (text) {
      const pill = document.createElement('div');
      pill.className = 'user-pill';
      pill.textContent = text;
      row.appendChild(pill);
    }
    feed.appendChild(row);
    trimMessageFeed();
    scrollToBottom(true);
  }

  function restoreHistory(historyList) {
    if (!Array.isArray(historyList) || historyList.length === 0) return;
    if (feed.querySelector('.msg-row')) return;
    let added = 0;
    for (const item of historyList.slice(-MAX_FEED_MESSAGES)) {
      if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
      if (item.role === 'user') {
        const row = document.createElement('div');
        row.className = 'msg-row is-user';
        const pill = document.createElement('div');
        pill.className = 'user-pill';
        pill.textContent = item.content;
        row.appendChild(pill);
        feed.appendChild(row);
        added += 1;
      } else if (item.role === 'assistant') {
        const row = document.createElement('div');
        row.className = 'msg-row is-assistant';
        const el = document.createElement('div');
        el.className = 'assistant-text';
        renderFormattedText(el, item.content);
        row.appendChild(el);
        feed.appendChild(row);
        added += 1;
      }
    }
    if (added > 0) {
      hideEmptyState();
      trimMessageFeed();
      scrollToBottom(true);
    }
  }

  function beginAssistantRow() {
    hideEmptyState();
    cancelPendingDeltaRender();
    const row = document.createElement('div');
    row.className = 'msg-row is-assistant';
    const dots = document.createElement('div');
    dots.className = 'typing-dots';
    for (let i = 0; i < 3; i += 1) {
      dots.appendChild(document.createElement('span'));
    }
    row.appendChild(dots);
    feed.appendChild(row);
    activeAssistantRow = row;
    activeAssistantTextEl = null;
    activeAssistantBuf = '';
    splitAfterTool = false;
    trimMessageFeed();
    scrollToBottom(true);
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
    icon.appendChild(createSvgIcon(document, 'shield'));
    const body = document.createElement('div');
    body.className = 'confirm-body';
    const titleEl = document.createElement('div');
    titleEl.className = 'confirm-title';
    if (confirm.title) {
      titleEl.textContent = confirm.title;
    } else {
      titleEl.dataset.i18n = 'chat.feed.confirmDefaultTitle';
      titleEl.textContent = t('chat.feed.confirmDefaultTitle');
    }
    body.appendChild(titleEl);

    const detailStr = typeof confirm.detail === 'string' ? confirm.detail.trim() : '';
    if (detailStr && detailStr !== (confirm.title || '').trim()) {
      const detailEl = document.createElement('div');
      detailEl.className = 'confirm-detail' + (/^http:\/\//i.test(detailStr) ? ' is-http' : '');
      detailEl.textContent = detailStr;
      detailEl.title = detailStr;
      body.appendChild(detailEl);
    }

    info.appendChild(icon);
    info.appendChild(body);

    const btns = document.createElement('div');
    btns.className = 'confirm-btns';

    const btnOk = document.createElement('button');
    btnOk.type = 'button';
    btnOk.className = 'btn btn-primary';
    btnOk.dataset.i18n = 'chat.feed.confirmOk';
    btnOk.textContent = t('chat.feed.confirmOk');

    const btnNo = document.createElement('button');
    btnNo.type = 'button';
    btnNo.className = 'btn';
    btnNo.dataset.i18n = 'chat.feed.confirmCancel';
    btnNo.textContent = t('chat.feed.confirmCancel');

    btnOk.addEventListener('click', async () => {
      btnOk.disabled = true;
      btnNo.disabled = true;
      let res = null;
      try {
        res = api ? await api.confirmAction(confirm.id) : { ok: true, label: t('chat.feed.confirmOpened') };
      } catch (err) {
        res = { ok: false, error: cleanIpcError(err, t('chat.feed.confirmFailed')) };
      }
      btns.remove();
      const done = document.createElement('span');
      const ok = Boolean(res && res.ok);
      done.className = 'confirm-done ' + (ok ? 'is-ok' : 'is-err');
      if (ok) {
        if (res.label) {
          done.textContent = res.label;
        } else {
          done.dataset.i18n = 'chat.feed.confirmExecuted';
          done.textContent = t('chat.feed.confirmExecuted');
        }
      } else if (res && res.error) {
        done.textContent = res.error;
      } else {
        done.dataset.i18n = 'chat.feed.confirmFailedShort';
        done.textContent = t('chat.feed.confirmFailedShort');
      }
      bar.appendChild(done);
    });

    btnNo.addEventListener('click', () => {
      if (api) api.cancelAction(confirm.id);
      btns.remove();
      const done = document.createElement('span');
      done.className = 'confirm-done';
      done.dataset.i18n = 'chat.feed.confirmCancelled';
      done.textContent = t('chat.feed.confirmCancelled');
      bar.appendChild(done);
    });

    btns.appendChild(btnOk);
    btns.appendChild(btnNo);
    bar.appendChild(info);
    bar.appendChild(btns);
    activeAssistantRow.appendChild(bar);
    scrollToBottom(false);
  }

  function handleStreamEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.requestId !== undefined && ev.requestId !== activeRequestId) return;
    if (ev.type === 'done' && ev.aborted && !isStreaming && !activeAssistantRow) return;
    if (ev.type === 'delta') {
      const incoming = typeof ev.text === 'string' ? ev.text : '';
      if (!incoming) return;
      if (splitAfterTool) {
        splitAfterTool = false;
        activeAssistantTextEl = null;
        activeAssistantBuf = '';
      }
      // ai_service emits full cumulative cleaned text on each `delta`; never += duplicate it!
      activeAssistantBuf = ev.incremental === true ? (activeAssistantBuf + incoming) : incoming;
      scheduleDeltaRender();
    } else if (ev.type === 'tool') {
      flushPendingDeltaRender();
      if (!activeAssistantRow) beginAssistantRow();
      const dots = activeAssistantRow.querySelector('.typing-dots');
      if (dots) dots.remove();
      const tag = document.createElement('div');
      tag.className = 'tool-tag ' + (ev.ok === false ? 'is-fail' : 'is-ok');
      tag.textContent = `${ev.ok === false ? '×' : '✓'} ${ev.label || t('chat.feed.toolDoneFallback')}`;
      activeAssistantRow.appendChild(tag);
      if (activeAssistantTextEl) splitAfterTool = true;
      scrollToBottom(false);
    } else if (ev.type === 'confirm' && ev.confirm) {
      flushPendingDeltaRender();
      if (activeAssistantTextEl) splitAfterTool = true;
      appendConfirmRow(ev.confirm);
    } else if (ev.type === 'done') {
      cancelPendingDeltaRender();
      if (splitAfterTool) {
        splitAfterTool = false;
        activeAssistantTextEl = null;
        activeAssistantBuf = '';
      }
      const finalText = ev.text !== undefined ? ev.text : activeAssistantBuf;
      if (finalText) {
        const el = ensureAssistantTextEl();
        renderFormattedText(el, finalText);
      } else if (activeAssistantRow) {
        const dots = activeAssistantRow.querySelector('.typing-dots');
        if (dots) dots.remove();
      }
      activeAssistantRow = null;
      activeAssistantTextEl = null;
      activeAssistantBuf = '';
      splitAfterTool = false;
      setStreaming(false);
      scrollToBottom(false);
    } else if (ev.type === 'error') {
      cancelPendingDeltaRender();
      // Preserve any already-rendered pre-tool or partial streamed text instead of overwriting it!
      if (splitAfterTool || (activeAssistantTextEl && activeAssistantTextEl.textContent.trim())) {
        splitAfterTool = false;
        activeAssistantTextEl = null;
        activeAssistantBuf = '';
      }
      const el = ensureAssistantTextEl();
      el.classList.add('is-err');
      messageRenderer.clearNodeTimers(el);
      el._renderedBlocks = null;
      el.textContent = ev.message || t('chat.feed.streamErrorFallback');
      activeAssistantRow = null;
      activeAssistantTextEl = null;
      activeAssistantBuf = '';
      splitAfterTool = false;
      setStreaming(false);
      scrollToBottom(false);
    }
  }

  function stopStreaming() {
    if (!isStreaming) return;
    activeRequestId += 1;
    cancelPendingDeltaRender();
    if (activeAssistantRow) {
      const dots = activeAssistantRow.querySelector('.typing-dots');
      if (dots) dots.remove();
      if (activeAssistantBuf) {
        const el = ensureAssistantTextEl();
        renderFormattedText(el, activeAssistantBuf);
      }
    }
    activeAssistantRow = null;
    activeAssistantTextEl = null;
    activeAssistantBuf = '';
    splitAfterTool = false;
    if (api) api.abortStream();
    setStreaming(false);
  }

  function sendCurrent() {
    const text = composer.value.trim();
    const img = pendingImage;
    if (!text && !img) return;
    if (isStreaming) {
      stopStreaming();
    }
    composer.value = '';
    autoSizeComposer();
    setAttachment('');
    appendUserMessage(text, img);
    beginAssistantRow();
    const reqId = ++activeRequestId;
    setStreaming(true);
    if (api) api.sendMessage({ text, imageDataUrl: img, requestId: reqId });
  }

  function applyHeaderStatus(cfg) {
    if (!cfg) return;
    const ready =
      typeof cfg.isConfigured === 'boolean'
        ? cfg.isConfigured
        : Boolean(cfg.hasApiKey || cfg.provider === 'ollama');
    const providers = getProviders();
    const providerLabel = (providers[cfg.provider] && providers[cfg.provider].label) || cfg.provider;
    modelDot.classList.toggle('is-ai', ready);
    modelLabel.textContent = ready
      ? (cfg.model || providerLabel || t('chat.header.aiModeFallback'))
      : t('chat.header.localAssistant');
  }

  function applyKeyUi(cfg) {
    if (!cfg) return;
    const masked = cfg.maskedApiKey || cfg.apiKeyMasked || '****';
    const storageState = cfg.keyStorageState || cfg.keyStorageMode || 'none';
    const hasStored = Boolean(cfg.hasApiKey || cfg.hasStoredEncryptedKey || storageState === 'decrypt_failed');

    if (storageState === 'decrypt_failed') {
      cfgApiKey.placeholder = t('chat.settings.keyPlaceholderDecryptFailed');
      cfgKeyMeta.textContent = t('chat.settings.keyMetaDecryptFailed');
      if (cfgSecWarnText) {
        cfgSecWarnText.textContent = t('chat.settings.secWarnDecryptFailed');
      }
      if (cfgReencrypt) cfgReencrypt.textContent = t('chat.settings.retryDecryptBtn');
      cfgSecWarn.classList.add('is-visible');
    } else if (storageState === 'session_only' || storageState === 'legacy_b64') {
      cfgApiKey.placeholder = cfg.hasApiKey
        ? t('chat.settings.keyPlaceholderSession', { masked })
        : t('chat.settings.keyPlaceholder');
      cfgKeyMeta.textContent =
        storageState === 'legacy_b64'
          ? t('chat.settings.keyMetaLegacyB64')
          : t('chat.settings.keyMetaSessionOnly');
      if (cfgSecWarnText) {
        cfgSecWarnText.textContent =
          storageState === 'legacy_b64'
            ? t('chat.settings.secWarnLegacy')
            : t('chat.settings.secWarnSession');
      }
      if (cfgReencrypt) cfgReencrypt.textContent = t('chat.settings.reencryptBtn');
      cfgSecWarn.classList.add('is-visible');
    } else if (cfg.hasApiKey) {
      cfgApiKey.placeholder = t('chat.settings.keyPlaceholderEncrypted', { masked });
      cfgKeyMeta.textContent = t('chat.settings.keyMetaEncrypted');
      cfgSecWarn.classList.remove('is-visible');
    } else {
      cfgApiKey.placeholder = t('chat.settings.keyPlaceholder');
      cfgKeyMeta.textContent = t('chat.settings.keyMetaOptional');
      cfgSecWarn.classList.remove('is-visible');
    }

    if (cfgKeyClear) {
      cfgKeyClear.title = hasStored
        ? t('chat.settings.keyClearTitleStored')
        : t('chat.settings.keyClearTitleInputOnly');
    }
  }

  function updateCharPersonaNotice() {
    if (!cfgCharPersonaNote) return;
    const charPersona = currentContext && typeof currentContext.charPersona === 'string'
      ? currentContext.charPersona.trim()
      : '';
    if (!charPersona) {
      cfgCharPersonaNote.classList.remove('is-visible');
      return;
    }
    const charName = (currentContext && currentContext.characterName) || t('chat.settings.charNameFallback');
    const useChar = !cfgUseCharPersona || cfgUseCharPersona.checked;
    if (cfgCharPersonaLabel) {
      cfgCharPersonaLabel.textContent = useChar
        ? t('chat.settings.charPersonaActive', { name: charName })
        : t('chat.settings.charPersonaOverridden', { name: charName });
    }
    if (cfgCharPersonaPreview) {
      const compact = charPersona.replace(/\s+/g, ' ');
      cfgCharPersonaPreview.textContent = compact.length > 86 ? compact.slice(0, 86) + '…' : compact;
    }
    cfgCharPersonaNote.classList.add('is-visible');
  }

  function applyConfig(cfg, options = {}) {
    if (!cfg) return;
    lastSavedConfig = cfg;
    applyHeaderStatus(cfg);

    const forceForm = Boolean(options && options.forceForm);
    if (!forceForm && settingsDirty) {
      return;
    }

    cfgProvider.value = cfg.provider || 'gemini';
    cfgBaseUrl.value = cfg.baseUrl || '';
    cfgModel.value = cfg.model || '';
    cfgApiKey.value = '';
    hideApiKeyPlaintext();
    applyKeyUi(cfg);

    const personas = getPersonas();
    const matchedBuiltIn =
      window.ChibiPresets && typeof window.ChibiPresets.matchBuiltInPersonaPreset === 'function'
        ? window.ChibiPresets.matchBuiltInPersonaPreset(cfg.persona || '')
        : null;
    cfgPersona.value =
      matchedBuiltIn && personas[matchedBuiltIn] && personas[matchedBuiltIn].text
        ? personas[matchedBuiltIn].text
        : (cfg.persona || '');
    cfgPersonaCount.textContent = `${cfgPersona.value.length} / ${MAX_PERSONA_LEN}`;
    if (cfgUseCharPersona) {
      cfgUseCharPersona.checked = cfg.useCharPersona !== false;
    }
    updateCharPersonaNotice();
    cfgCtx.checked = cfg.allowContext !== false;
    cfgTools.checked = cfg.allowTools !== false;
    cfgSys.checked = cfg.allowSystemTools !== false;
    settingsDirty = false;
    syncPresetUiLabels();
  }

  function applyContext(ctx) {
    if (!ctx) return;
    currentContext = ctx;
    if (emptyAvatar) {
      if (isValidAvatarSrc(ctx.avatarUrl)) {
        emptyAvatar.src = ctx.avatarUrl;
        emptyAvatar.style.display = 'block';
      } else {
        emptyAvatar.removeAttribute('src');
        emptyAvatar.style.display = 'none';
      }
    }
    if (emptyTitle) {
      emptyTitle.textContent = ctx.characterName
        ? t('chat.empty.titleReady', { name: ctx.characterName })
        : t('chat.empty.titleDefault');
    }
    updateCharPersonaNotice();
  }

  function detectPersonaPreset(text) {
    return aiSettingsShared.detectPersonaPreset(text, window.ChibiPresets, i18n);
  }

  function buildDraftConfig() {
    const personaText = cfgPersona.value;
    return aiSettingsShared.buildAiDraftConfig({
      provider: cfgProvider.value,
      baseUrl: cfgBaseUrl.value,
      model: cfgModel.value,
      apiKey: cfgApiKey.value,
      personaPreset: detectPersonaPreset(personaText),
      persona: personaText,
      useCharPersona: cfgUseCharPersona ? cfgUseCharPersona.checked : true,
      allowContext: cfgCtx.checked,
      allowTools: cfgTools.checked,
      allowSystemTools: cfgSys.checked,
    });
  }

  function markSettingsDirty() {
    settingsDirty = true;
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
    if (!api || capturingScreen) return;
    capturingScreen = true;
    try {
      const url = await api.captureScreen();
      if (url) setAttachment(url);
    } catch (_) {
    } finally {
      capturingScreen = false;
    }
  });

  // Smart scroll tracking: let user scroll up/down freely at any time during streaming
  feed.addEventListener('wheel', (e) => {
    if (isUserDraggingScrollbar) endScrollbarDrag();
    if (e.deltaY < 0 && feed.scrollHeight > feed.clientHeight + 1) {
      detachAutoFollow(300);
    } else if (e.deltaY > 0) {
      suppressReengageUntil = 0;
      if (!isUserDraggingScrollbar && getDistanceFromBottom() <= BOTTOM_STICKY_PX) {
        autoFollowBottom = true;
        updateScrollBottomBtn();
      }
    }
  }, { passive: true });

  feed.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const rect = feed.getBoundingClientRect();
    const contentRight = rect.left + feed.clientLeft + feed.clientWidth;
    if (e.clientX >= contentRight && feed.scrollHeight > feed.clientHeight + 1) {
      isUserDraggingScrollbar = true;
      detachAutoFollow(0);
    }
  });

  const endScrollbarDrag = () => {
    if (!isUserDraggingScrollbar) return;
    isUserDraggingScrollbar = false;
    if (getDistanceFromBottom() <= BOTTOM_STICKY_PX) {
      autoFollowBottom = true;
    }
    updateScrollBottomBtn();
  };
  window.addEventListener('pointerup', endScrollbarDrag);
  window.addEventListener('pointercancel', endScrollbarDrag);
  window.addEventListener('mouseup', endScrollbarDrag);
  window.addEventListener('blur', endScrollbarDrag);
  window.addEventListener('pointermove', (e) => {
    if (isUserDraggingScrollbar && (e.buttons & 1) === 0) {
      endScrollbarDrag();
    }
  }, { passive: true });

  feed.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length > 0) {
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });

  feed.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 0) {
      const curY = e.touches[0].clientY;
      if (curY > touchStartY + 2 && feed.scrollHeight > feed.clientHeight + 1) {
        detachAutoFollow(300);
      }
      touchStartY = curY;
    }
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (plusMenu && plusMenu.classList.contains('is-open')) {
        e.preventDefault();
        closePlusMenu();
        return;
      }
      if (paneChat.classList.contains('is-active')) {
        e.preventDefault();
        if (api) api.close();
      }
      return;
    }
    if (!paneChat.classList.contains('is-active')) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
    if ((e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Home') && feed.scrollHeight > feed.clientHeight + 1) {
      detachAutoFollow(300);
    }
  });

  feed.addEventListener('scroll', () => {
    const curTop = feed.scrollTop;
    const dist = getDistanceFromBottom();

    if (isProgrammaticScroll) {
      // Only treat as user scroll-up if scrollTop actually moved backward past pre-jump position
      if (curTop < programmaticScrollPrevTop - 2) {
        isProgrammaticScroll = false;
        autoFollowBottom = false;
      } else if (Math.abs(curTop - programmaticScrollTarget) <= 4 || dist <= BOTTOM_STICKY_PX) {
        isProgrammaticScroll = false;
      }
      lastObservedScrollTop = curTop;
      updateScrollBottomBtn();
      return;
    }

    const scrolledUp = curTop < lastObservedScrollTop - 1.5;
    const scrolledDown = curTop > lastObservedScrollTop + 0.5;
    lastObservedScrollTop = curTop;

    if (scrolledUp) {
      autoFollowBottom = false;
    } else if (!isUserDraggingScrollbar && scrolledDown && Date.now() >= suppressReengageUntil && dist <= BOTTOM_STICKY_PX) {
      autoFollowBottom = true;
    }

    updateScrollBottomBtn();
  }, { passive: true });

  if (btnScrollBottom) {
    btnScrollBottom.addEventListener('click', () => {
      scrollToBottom(true);
    });
  }

  document.getElementById('act-clear').addEventListener('click', () => {
    closePlusMenu();
    activeRequestId += 1;
    cancelPendingDeltaRender();
    if (api) api.clearHistory();
    feed.querySelectorAll('.msg-row').forEach((el) => {
      messageRenderer.clearNodeTimers(el);
      el.querySelectorAll('img.msg-img').forEach((img) => img.removeAttribute('src'));
      el.remove();
    });
    activeAssistantRow = null;
    activeAssistantTextEl = null;
    activeAssistantBuf = '';
    splitAfterTool = false;
    setStreaming(false);
    resetScrollState();
    if (emptyState) emptyState.style.display = 'flex';
    updateScrollBottomBtn();
  });

  document.getElementById('act-hub').addEventListener('click', () => {
    closePlusMenu();
    if (api) api.openControlCenter('appearance');
  });

  attachRemove.addEventListener('click', () => setAttachment(''));

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      composer.value = (chip.dataset.promptKey ? t(chip.dataset.promptKey) : chip.dataset.prompt) || '';
      sendCurrent();
    });
  });

  composer.addEventListener('input', autoSizeComposer);
  composer.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (composer.value.trim() || pendingImage) {
        sendCurrent();
      }
    }
  });
  btnSend.addEventListener('click', () => {
    if (isStreaming) {
      stopStreaming();
    } else {
      sendCurrent();
    }
  });

  // Settings form events
  function updateEndpointChangeHint() {
    if (!lastSavedConfig || !lastSavedConfig.hasApiKey || cfgApiKey.value.trim()) return;
    const savedOrigin = getUrlOriginSafe(lastSavedConfig.baseUrl);
    const curOrigin = getUrlOriginSafe(cfgBaseUrl.value);
    const changed = cfgProvider.value !== lastSavedConfig.provider || savedOrigin !== curOrigin;
    if (changed) {
      cfgApiKey.placeholder = t('chat.settings.keyPlaceholderEndpointChanged');
    } else {
      applyKeyUi(lastSavedConfig);
    }
  }

  function invalidatePendingSettingsChecks() {
    modelsReqSeq += 1;
    testReqSeq += 1;
    if (cfgFetchModels) cfgFetchModels.disabled = false;
    if (cfgTest) cfgTest.disabled = false;
  }

  cfgProvider.addEventListener('change', () => {
    markSettingsDirty();
    invalidatePendingSettingsChecks();
    const p = getProviders()[cfgProvider.value];
    if (p) {
      if (p.baseUrl !== undefined) cfgBaseUrl.value = p.baseUrl;
      if (p.model !== undefined) cfgModel.value = p.model;
    }
    cfgProvider.title = (p && p.hint) || '';
    cfgModelChips.textContent = '';
    updateEndpointChangeHint();
  });

  cfgBaseUrl.addEventListener('input', () => {
    markSettingsDirty();
    invalidatePendingSettingsChecks();
    updateEndpointChangeHint();
  });

  cfgApiKey.addEventListener('input', () => {
    markSettingsDirty();
    invalidatePendingSettingsChecks();
    updateEndpointChangeHint();
  });
  cfgModel.addEventListener('input', () => {
    markSettingsDirty();
    invalidatePendingSettingsChecks();
  });
  cfgCtx.addEventListener('change', markSettingsDirty);
  cfgTools.addEventListener('change', markSettingsDirty);
  cfgSys.addEventListener('change', markSettingsDirty);
  if (cfgUseCharPersona) {
    cfgUseCharPersona.addEventListener('change', () => {
      markSettingsDirty();
      updateCharPersonaNotice();
    });
  }

  cfgPersona.addEventListener('input', () => {
    markSettingsDirty();
    cfgPersonaCount.textContent = `${cfgPersona.value.length} / ${MAX_PERSONA_LEN}`;
  });

  cfgKeyEye.addEventListener('click', () => {
    const show = cfgApiKey.type === 'password';
    cfgApiKey.type = show ? 'text' : 'password';
    cfgKeyEye.textContent = show ? t('chat.settings.keyHide') : t('chat.settings.keyShow');
  });

  cfgKeyPaste.addEventListener('click', async () => {
    if (!api) return;
    try {
      const text = await api.readClipboard();
      if (text) {
        cfgApiKey.value = text;
        markSettingsDirty();
        invalidatePendingSettingsChecks();
        updateEndpointChangeHint();
      }
    } catch (_) {}
  });

  if (cfgKeyClear) {
    cfgKeyClear.addEventListener('click', async () => {
      invalidatePendingSettingsChecks();
      cfgApiKey.value = '';
      hideApiKeyPlaintext();
      const hasStored = Boolean(
        lastSavedConfig &&
          (lastSavedConfig.hasApiKey ||
            lastSavedConfig.hasStoredEncryptedKey ||
            lastSavedConfig.keyStorageState === 'decrypt_failed')
      );
      if (!api || !hasStored) {
        setCfgStatusKey('status-line', 'chat.settings.statusKeyInputCleared');
        return;
      }
      cfgKeyClear.disabled = true;
      setCfgStatusKey('status-line', 'chat.settings.statusKeyClearing');
      try {
        const saved = await api.saveConfig({ clearApiKey: true });
        if (saved) {
          lastSavedConfig = saved;
          applyHeaderStatus(saved);
          applyKeyUi(saved);
        }
        setCfgStatusKey('status-line is-ok', 'chat.settings.statusKeyCleared');
      } catch (err) {
        setCfgStatusRaw('status-line is-err', cleanIpcError(err, t('chat.settings.statusKeyClearFailed')));
      } finally {
        cfgKeyClear.disabled = false;
      }
    });
  }

  cfgReencrypt.addEventListener('click', async () => {
    if (!api) return;
    invalidatePendingSettingsChecks();
    cfgReencrypt.disabled = true;
    setCfgStatusKey('status-line', 'chat.settings.statusReencrypting');
    try {
      const res = await api.reencryptKey();
      if (res && res.config) {
        lastSavedConfig = res.config;
        applyHeaderStatus(res.config);
        applyKeyUi(res.config);
      }
      if (res && res.ok) {
        setCfgStatusKey('status-line is-ok', 'chat.settings.statusReencrypted');
      } else if (res && res.error) {
        setCfgStatusRaw('status-line is-err', res.error);
      } else {
        setCfgStatusKey('status-line is-err', 'chat.settings.statusReencryptFailedDetail');
      }
    } catch (err) {
      setCfgStatusRaw('status-line is-err', cleanIpcError(err, t('chat.settings.statusReencryptFailed')));
    } finally {
      cfgReencrypt.disabled = false;
    }
  });

  cfgFetchModels.addEventListener('click', async () => {
    if (!api) return;
    const seq = ++modelsReqSeq;
    cfgFetchModels.disabled = true;
    setCfgStatusKey('status-line', 'chat.settings.statusFetchingModels');
    try {
      const res = await api.listModels(buildDraftConfig());
      if (seq !== modelsReqSeq) return;
      cfgModelChips.textContent = '';
      if (res && res.ok && Array.isArray(res.models) && res.models.length > 0) {
        aiSettingsShared.renderModelChips(cfgModelChips, res.models, {
          maxCount: 10,
          onSelect: (m) => {
            cfgModel.value = m;
            markSettingsDirty();
            invalidatePendingSettingsChecks();
          },
        });
        setCfgStatusKey('status-line is-ok', 'chat.settings.statusModelsLoaded', { count: res.models.length });
      } else if (res && res.error) {
        setCfgStatusRaw('status-line is-err', res.error);
      } else {
        setCfgStatusKey('status-line is-err', 'chat.settings.statusFetchFailed');
      }
    } catch (err) {
      if (seq !== modelsReqSeq) return;
      setCfgStatusRaw('status-line is-err', cleanIpcError(err, t('chat.settings.statusFetchModelsFailed')));
    } finally {
      if (seq === modelsReqSeq) cfgFetchModels.disabled = false;
    }
  });

  cfgTest.addEventListener('click', async () => {
    if (!api) return;
    const seq = ++testReqSeq;
    cfgTest.disabled = true;
    setCfgStatusKey('status-line', 'chat.settings.statusTestingConn');
    try {
      const res = await api.testConnection(buildDraftConfig());
      if (seq !== testReqSeq) return;
      if (res && res.ok) {
        setCfgStatusKey('status-line is-ok', 'chat.settings.statusConnOk', { ms: res.latencyMs || 0 });
      } else if (res && res.error) {
        setCfgStatusRaw('status-line is-err', res.error);
      } else {
        setCfgStatusKey('status-line is-err', 'chat.settings.statusConnFailed');
      }
    } catch (err) {
      if (seq !== testReqSeq) return;
      setCfgStatusRaw('status-line is-err', cleanIpcError(err, t('chat.settings.statusTestConnFailed')));
    } finally {
      if (seq === testReqSeq) cfgTest.disabled = false;
    }
  });

  cfgSave.addEventListener('click', async () => {
    if (!api) return;
    invalidatePendingSettingsChecks();
    cfgSave.disabled = true;
    try {
      const saved = await api.saveConfig(buildDraftConfig());
      invalidatePendingSettingsChecks();
      if (saved) applyConfig(saved, { forceForm: true });
      hideApiKeyPlaintext();
      settingsDirty = false;
      setCfgStatusKey('status-line is-ok', 'chat.settings.statusSaved');
    } catch (err) {
      setCfgStatusRaw('status-line is-err', cleanIpcError(err, t('chat.settings.statusSaveFailed')));
    } finally {
      cfgSave.disabled = false;
    }
  });

  function flushPendingInitSync() {
    if (!i18nInitialized) {
      i18nInitialized = true;
    }
    if (pendingInitConfig) {
      const cfg = pendingInitConfig;
      pendingInitConfig = null;
      applyConfig(cfg, { forceForm: !settingsDirty });
    }
    if (pendingInitContext) {
      const ctx = pendingInitContext;
      pendingInitContext = null;
      applyContext(ctx);
    }
  }

  function refreshLocalizedDynamicUi() {
    flushPendingInitSync();
    syncPresetUiLabels();
    btnSend.title = isStreaming ? t('chat.composer.stopTitle') : t('chat.composer.sendTitle');
    updateScrollBottomBtn();
    if (attachThumb) attachThumb.alt = t('chat.attach.previewAlt');
    feed.querySelectorAll('img.msg-img').forEach((img) => {
      img.alt = t('chat.feed.attachedImageAlt');
    });
    messageRenderer.refreshLocalizedControls(feed);
    if (cfgKeyEye && cfgApiKey) {
      cfgKeyEye.textContent = cfgApiKey.type === 'text' ? t('chat.settings.keyHide') : t('chat.settings.keyShow');
    }
    if (lastSavedConfig) {
      applyHeaderStatus(lastSavedConfig);
      applyKeyUi(lastSavedConfig);
      updateEndpointChangeHint();
    } else if (modelLabel) {
      modelLabel.textContent = t('chat.header.localAssistant');
    }
    if (emptyTitle) {
      emptyTitle.textContent =
        currentContext && currentContext.characterName
          ? t('chat.empty.titleReady', { name: currentContext.characterName })
          : t('chat.empty.titleDefault');
    }
    updateCharPersonaNotice();
    if (cfgStatusI18n && cfgStatus) {
      cfgStatus.textContent = t(cfgStatusI18n.key, cfgStatusI18n.vars);
    }
  }

  // IPC Subscriptions
  if (api) {
    api.onStreamEvent(handleStreamEvent);
    api.onThemeSync((payload) => applyChatTheme(payload));
    api.onConfigSync((cfg) => {
      liveConfigSyncSeq += 1;
      if (!i18nInitialized) {
        pendingInitConfig = cfg;
        return;
      }
      applyConfig(cfg, { forceForm: false });
    });
    api.onContextSync((ctx) => {
      liveContextSyncSeq += 1;
      if (!i18nInitialized) {
        pendingInitContext = ctx;
        return;
      }
      applyContext(ctx);
    });
    api.onSetTab((tab) => setTab(tab));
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
    const i18nReady = i18n
      ? i18n.init(api, () => refreshLocalizedDynamicUi(), { prehydrate: true, deferReady: true })
      : Promise.resolve();
    i18nReady.finally(() => {
      flushPendingInitSync();
      const cfgSeqAtReq = liveConfigSyncSeq;
      const ctxSeqAtReq = liveContextSyncSeq;
      api
        .getInit()
        .then((data) => {
          if (!data) return;
          applyChatTheme(data.uiTheme, data.customTheme);
          if (liveConfigSyncSeq === cfgSeqAtReq) {
            applyConfig(data.config, { forceForm: !settingsDirty });
          }
          if (liveContextSyncSeq === ctxSeqAtReq) {
            applyContext(data.context);
          }
          if (Array.isArray(data.history) && data.history.length > 0) {
            restoreHistory(data.history);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (i18n && typeof i18n.markReady === 'function') i18n.markReady();
        });
    });
  }

  // QC Hook only exposed when explicitly running in QC mode
  const qcEnabled =
    Boolean(api && api.qcEnabled === true) ||
    (typeof window !== 'undefined' && /[?&]qc=1(?:&|$)/.test(window.location.search || ''));
  if (qcEnabled) {
    window.__chatQC = {
      setTheme: (t, custom) => applyChatTheme(t, custom),
      setTab: (tab) => setTab(tab),
      applyConfig: (cfg, opts) => applyConfig(cfg, opts || { forceForm: true }),
      applyContext: (ctx) => applyContext(ctx),
      restoreHistory: (hist) => restoreHistory(hist),
      demoConversation: () => {
        cancelPendingDeltaRender();
        feed.querySelectorAll('.msg-row').forEach((el) => el.remove());
        appendUserMessage('幫我開 B站', '');
        beginAssistantRow();
        handleStreamEvent({ type: 'delta', text: '好的，即將為您開啟 Bilibili 網頁版。', cumulative: true });
        handleStreamEvent({
          type: 'confirm',
          confirm: { id: 'qc_demo', title: '開啟網站：Bilibili (B站)', detail: 'https://www.bilibili.com' },
        });
        handleStreamEvent({
          type: 'confirm',
          confirm: {
            id: 'qc_demo_http',
            title: '開啟非加密網頁（HTTP）：example.com',
            detail: 'http://example.com/login?next=https://trusted.example',
          },
        });
        setStreaming(false);
        activeAssistantRow = null;
        activeAssistantTextEl = null;
        activeAssistantBuf = '';
        splitAfterTool = false;
      },
      beginStreamDemo: (userText) => {
        cancelPendingDeltaRender();
        feed.querySelectorAll('.msg-row').forEach((el) => el.remove());
        appendUserMessage(userText || '請詳細介紹 Electron 離屏渲染與捲動優化', '');
        beginAssistantRow();
        setStreaming(true);
      },
      pushStreamEvent: (ev) => handleStreamEvent(ev),
      flushStreamRender: () => flushPendingDeltaRender(),
      getScrollState: () => ({
        scrollTop: feed.scrollTop,
        scrollHeight: feed.scrollHeight,
        clientHeight: feed.clientHeight,
        distanceFromBottom: getDistanceFromBottom(),
        autoFollowBottom,
        isStreaming,
        isUserDraggingScrollbar,
        jumpBtnVisible: Boolean(btnScrollBottom && btnScrollBottom.classList.contains('is-visible')),
        assistantText: activeAssistantTextEl ? activeAssistantTextEl.innerText : '',
        lineCount: activeAssistantTextEl ? activeAssistantTextEl.children.length : 0,
        rowCount: feed.querySelectorAll('.msg-row').length,
        colorScheme: root.style.colorScheme || getComputedStyle(root).colorScheme,
      }),
    };
  }
})();
