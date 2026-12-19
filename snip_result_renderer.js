(() => {
  'use strict';

  const api = window.snipResultAPI || null;
  const modeTitle = document.getElementById('mode-title');
  const thumbEl = document.getElementById('thumb');
  const srcTextEl = document.getElementById('src-text');
  const resultEl = document.getElementById('result-text');
  const btnCopy = document.getElementById('btn-copy');
  const copyLabel = document.getElementById('copy-label');
  const btnAskAi = document.getElementById('btn-ask-ai');
  const btnResnip = document.getElementById('btn-resnip');
  const btnClose = document.getElementById('btn-close');

  let currentData = { imageDataUrl: '', ocrText: '', translatedText: '' };

  function formatTitle(badge) {
    const s = String(badge || '');
    if (/en\s*→/i.test(s)) return '英文 → 繁體中文';
    if (/ja\s*→/i.test(s)) return '日文 → 繁體中文';
    if (/ko\s*→/i.test(s)) return '韓文 → 繁體中文';
    if (/離線辨識|OCR 已完成/.test(s)) return '螢幕文字辨識';
    if (s.includes('→')) return s.replace(/^免金鑰翻譯\s*\((.+)\)$/, '$1');
    return s || '框選翻譯 · 繁體中文';
  }

  function applyData(d) {
    if (!d) return;
    if (d.theme) window.ChibiTheme.applyPayload(document.documentElement, d.theme, d.customTheme);
    if (d.imageDataUrl) {
      currentData.imageDataUrl = d.imageDataUrl;
      thumbEl.src = d.imageDataUrl;
    }
    if (d.badge) modeTitle.textContent = formatTitle(d.badge);
    if (typeof d.ocrText === 'string') {
      currentData.ocrText = d.ocrText;
      if (d.ocrText) {
        srcTextEl.textContent = d.ocrText;
        thumbEl.classList.remove('is-visible');
      } else {
        srcTextEl.textContent = '未偵測到純文字（圖片或圖表）';
        if (currentData.imageDataUrl) thumbEl.classList.add('is-visible');
      }
    }
    if (d.loading) {
      resultEl.classList.add('is-loading');
      resultEl.textContent = d.statusText || '正在進行離線辨識與翻譯...';
    } else {
      resultEl.classList.remove('is-loading');
      currentData.translatedText = d.translatedText || d.ocrText || '';
      resultEl.textContent = d.resultText || currentData.translatedText || '可點擊右下角「AI 深度解讀」直接分析此畫面。';
    }
  }

  btnCopy.addEventListener('click', () => {
    const toCopy = currentData.translatedText || currentData.ocrText || '';
    if (!toCopy) return;
    if (api) api.copyText(toCopy);
    btnCopy.classList.add('is-copied');
    copyLabel.textContent = '已複製';
    setTimeout(() => {
      btnCopy.classList.remove('is-copied');
      copyLabel.textContent = '複製譯文';
    }, 1400);
  });

  btnAskAi.addEventListener('click', () => {
    if (!api) return;
    api.askAi({
      imageDataUrl: currentData.imageDataUrl,
      ocrText: currentData.ocrText,
    });
  });

  btnResnip.addEventListener('click', () => api && api.resnip());
  btnClose.addEventListener('click', () => api && api.close());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && api) api.close();
  });

  window.__snipResultQC = { setMock: (d) => applyData(d) };

  if (api) {
    api.onUpdate((d) => applyData(d));
    api.onThemeSync((payload) => window.ChibiTheme.applyPayload(document.documentElement, payload));
  }
})();
