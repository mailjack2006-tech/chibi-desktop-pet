const fs = require('fs');
const path = require('path');
const { net, safeStorage, desktopCapturer } = require('electron');
const { MAX_PERSONA_LEN, PROVIDER_PRESETS, PERSONA_PRESETS } = require('./shared_presets');

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'start_pomodoro',
      description: '啟動桌寵頭頂的番茄鐘專注倒數或短休息倒數。',
      parameters: {
        type: 'object',
        properties: {
          minutes: { type: 'number', description: '倒數分鐘數（專注建議 25 或 45，休息建議 5）' },
          mode: { type: 'string', enum: ['focus', 'break'], description: 'focus=專注，break=短休息' },
        },
        required: ['minutes'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'control_music',
      description: '控制目前電腦正在播放的音樂（暫停／繼續、下一首、上一首）。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['toggle', 'next', 'prev'] },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_todo',
      description: '幫使用者新增一筆事項到桌寵的快速待辦清單。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '待辦事項內容（最多 100 字）' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'control_pet',
      description: '切換桌寵姿勢（坐下／站立）、調整大小（小／中／大）或切換外觀主題（明亮 ios-light／黑暗 ios-dark／系統推薦 warm-editorial／自訂色彩 custom）。',
      parameters: {
        type: 'object',
        properties: {
          posture: { type: 'string', enum: ['sitting', 'standing'] },
          size: { type: 'string', enum: ['small', 'medium', 'large'] },
          theme: { type: 'string', enum: ['ios-light', 'ios-dark', 'warm-editorial', 'custom'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'control_volume',
      description: '調整 Windows 電腦系統音量（調大、調小、靜音切換）。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['up', 'down', 'mute'] },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_system_status',
      description: '查詢目前電腦的 CPU 使用率、記憶體使用率、正在播放的音樂與待辦事項數量。',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_reminder',
      description: '設定一個本機倒數提醒（時間到桌寵會跳出來提醒使用者）。',
      parameters: {
        type: 'object',
        properties: {
          seconds: { type: 'number', description: '倒數秒數（最少 5 秒，最多 43200 秒）' },
          message: { type: 'string', description: '提醒內容（例如：喝水、開會、關火）' },
        },
        required: ['seconds', 'message'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_website_or_app',
      description: '請求開啟常用網站（如 B站、YouTube、Google、GitHub、百度）、網頁搜尋，或常用 Windows 程式（記事本、計算機、小畫家、檔案總管、系統設定、工作管理員）。會先彈出安全確認卡由使用者點擊確認後才執行。',
      parameters: {
        type: 'object',
        properties: {
          target: { type: 'string', description: '網站名稱、網址或程式名稱（如 B站、YouTube、記事本、計算機）' },
          searchQuery: { type: 'string', description: '若使用者想搜尋關鍵字，填寫搜尋字詞' },
        },
      },
    },
  },
];

const TOOL_TIER_MAP = {
  get_system_status: 'context',
  start_pomodoro: 'interactive',
  control_music: 'interactive',
  add_todo: 'interactive',
  control_pet: 'interactive',
  set_reminder: 'interactive',
  control_volume: 'system',
  open_website_or_app: 'system',
};

function normalizeChatUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) {
    u = 'https://' + u;
  }
  u = u.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(u)) return u;
  if (/\/(v\d+(?:beta\d*)?|openai|compatible-mode\/v\d+)$/i.test(u)) {
    return u + '/chat/completions';
  }
  return u + '/v1/chat/completions';
}

function normalizeModelsUrl(rawUrl) {
  const chatUrl = normalizeChatUrl(rawUrl);
  if (!chatUrl) return '';
  return chatUrl.replace(/\/chat\/completions$/i, '/models');
}

function diagnoseHttpError(status, bodyText) {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText);
    detail =
      (parsed && parsed.error && (parsed.error.message || parsed.error.code)) ||
      (parsed && parsed.message) ||
      '';
  } catch (_) {}

  if (status === 401) return 'API Key 填錯或已失效，請檢查是否多複製到空白或換行。';
  if (status === 402) return 'API 帳戶餘額不足，請確認該服務商的額度狀態。';
  if (status === 403) return '拒絕存取（403），可能是區域限制或權限不足，請確認代理／VPN 與金鑰權限。';
  if (status === 404) return '找不到模型或網址不正確（404），請確認「API 位址」與「模型名稱」拼字。';
  if (status === 429) return '請求太頻繁或免費額度已達上限（429），請稍等幾秒再試。';
  if (status >= 500) return `AI 服務端暫時異常（HTTP ${status}），請稍後再試。`;
  return `請求失敗（HTTP ${status}）${detail ? '：' + String(detail).slice(0, 120) : ''}`;
}

function diagnoseNetworkError(err) {
  const msg = String((err && err.message) || err || '');
  if (/abort|timeout/i.test(msg)) {
    return '連線逾時，請檢查網路狀態或代理／VPN 設定。';
  }
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/i.test(msg)) {
    return '無法連上本機／指定位址（連線被拒絕），若使用 Ollama 請確認服務已啟動。';
  }
  if (/ENOTFOUND|ERR_NAME_NOT_RESOLVED/i.test(msg)) {
    return '找不到伺服器網域，請檢查「API 位址」是否拼錯或網路是否連線。';
  }
  return `無法連上 AI 伺服器：${msg.slice(0, 120)}`;
}

function extractLeadingEmotion(text) {
  const m = String(text || '').match(/^\s*\[(happy|shy|pout|sit|stand|bounce)\]\s*/i);
  if (!m) return { emotion: null, cleaned: text };
  return {
    emotion: m[1].toLowerCase(),
    cleaned: String(text).slice(m[0].length),
  };
}

class AiService {
  constructor(configDir) {
    this.configPath = path.join(configDir, 'ai_config.json');
    this.config = this.getDefaultConfig();
    this.apiKeyPlain = '';
    this.encryptionAvailable = false;
    this.keyStorageState = 'none'; // 'none' | 'dpapi' | 'session_only' | 'legacy_b64'
    this.history = []; // [{ role: 'user'|'assistant', content: string }]
    this.activeAbort = null;
    this.readyPromise = this.initAsync();
  }

  async refreshEncryptionAvailability() {
    try {
      if (safeStorage && typeof safeStorage.isAsyncEncryptionAvailable === 'function') {
        this.encryptionAvailable = Boolean(await safeStorage.isAsyncEncryptionAvailable());
      } else if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function') {
        this.encryptionAvailable = Boolean(safeStorage.isEncryptionAvailable());
      } else {
        this.encryptionAvailable = false;
      }
    } catch (_) {
      this.encryptionAvailable = false;
    }
    return this.encryptionAvailable;
  }

  async initAsync() {
    await this.refreshEncryptionAvailability();
    await this.loadConfig();
  }

  getDefaultConfig() {
    return {
      provider: 'gemini',
      baseUrl: PROVIDER_PRESETS.gemini.baseUrl,
      model: PROVIDER_PRESETS.gemini.model,
      personaPreset: 'lively',
      persona: PERSONA_PRESETS.lively.text,
      allowContext: true,
      allowTools: true,
      allowSystemTools: true,
    };
  }

  isToolAllowed(toolName) {
    const tier = TOOL_TIER_MAP[toolName];
    if (!tier) return false;
    if (tier === 'context') return Boolean(this.config.allowContext);
    if (tier === 'interactive') return Boolean(this.config.allowTools);
    if (tier === 'system') return Boolean(this.config.allowSystemTools);
    return false;
  }

  getEnabledToolDefinitions() {
    return TOOL_DEFINITIONS.filter((def) => def && def.function && this.isToolAllowed(def.function.name));
  }

  async encryptKey(plain) {
    if (!plain) return { enc: '', mode: 'none' };
    try {
      if (this.encryptionAvailable && safeStorage) {
        const buf =
          typeof safeStorage.encryptStringAsync === 'function'
            ? await safeStorage.encryptStringAsync(plain)
            : safeStorage.encryptString(plain);
        return { enc: buf.toString('base64'), mode: 'dpapi' };
      }
    } catch (_) {}
    // SECURITY: Never silently downgrade API keys to unencrypted Base64 on disk!
    // Keep the key in RAM for the current session only and surface an explicit warning in UI.
    return { enc: '', mode: 'session_only' };
  }

  async decryptKey(enc, mode) {
    if (!enc) return { plain: '', shouldReEncrypt: false };
    try {
      const buf = Buffer.from(String(enc), 'base64');
      if (mode === 'dpapi' && this.encryptionAvailable && safeStorage) {
        const dec =
          typeof safeStorage.decryptStringAsync === 'function'
            ? await safeStorage.decryptStringAsync(buf)
            : safeStorage.decryptString(buf);
        if (typeof dec === 'string') return { plain: dec, shouldReEncrypt: false };
        if (dec && typeof dec.result === 'string') {
          return { plain: dec.result, shouldReEncrypt: Boolean(dec.shouldReEncrypt) };
        }
        return { plain: '', shouldReEncrypt: false };
      }
      if (mode === 'b64') {
        return { plain: buf.toString('utf8'), shouldReEncrypt: true };
      }
    } catch (_) {
      return { plain: '', shouldReEncrypt: false };
    }
    return { plain: '', shouldReEncrypt: false };
  }

  async persistConfigToDisk() {
    const sealed = await this.encryptKey(this.apiKeyPlain);
    this.keyStorageState = !this.apiKeyPlain ? 'none' : sealed.mode;
    const payload = {
      ...this.config,
      apiKeyEnc: sealed.enc,
      apiKeyMode: sealed.mode,
    };
    fs.writeFileSync(this.configPath, JSON.stringify(payload, null, 2), 'utf8');
    return sealed;
  }

  async loadConfig() {
    try {
      if (!fs.existsSync(this.configPath)) return;
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      if (!raw || typeof raw !== 'object') return;
      const def = this.getDefaultConfig();
      const provider = PROVIDER_PRESETS[raw.provider] ? raw.provider : def.provider;
      this.config = {
        provider,
        baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : PROVIDER_PRESETS[provider].baseUrl,
        model: typeof raw.model === 'string' ? raw.model.trim() : PROVIDER_PRESETS[provider].model,
        personaPreset: PERSONA_PRESETS[raw.personaPreset] ? raw.personaPreset : 'custom',
        persona: typeof raw.persona === 'string' ? raw.persona.slice(0, MAX_PERSONA_LEN) : def.persona,
        allowContext: typeof raw.allowContext === 'boolean' ? raw.allowContext : true,
        allowTools: typeof raw.allowTools === 'boolean' ? raw.allowTools : true,
        allowSystemTools: typeof raw.allowSystemTools === 'boolean' ? raw.allowSystemTools : true,
      };
      const storedMode = raw.apiKeyMode || 'dpapi';
      const { plain, shouldReEncrypt } = await this.decryptKey(raw.apiKeyEnc, storedMode);
      this.apiKeyPlain = plain;
      if (!this.apiKeyPlain) {
        this.keyStorageState = 'none';
      } else if (storedMode === 'b64') {
        if (this.encryptionAvailable) {
          // Auto-upgrade legacy Base64 key to true Windows DPAPI system encryption!
          await this.persistConfigToDisk();
        } else {
          this.keyStorageState = 'legacy_b64';
        }
      } else if (shouldReEncrypt && this.encryptionAvailable) {
        await this.persistConfigToDisk();
      } else {
        this.keyStorageState = storedMode === 'dpapi' ? 'dpapi' : 'session_only';
      }
    } catch (err) {
      console.warn('[ChibiPet AI] Failed to load ai_config.json:', err.message);
    }
  }

  async reencryptKey() {
    await this.readyPromise;
    await this.refreshEncryptionAvailability();
    if (!this.apiKeyPlain) {
      return { ok: false, error: '目前尚未填入 API Key', config: this.getPublicConfig() };
    }
    if (!this.encryptionAvailable) {
      return {
        ok: false,
        error: 'Windows 系統加密服務目前仍不可用，金鑰僅暫存本次記憶體（不會以明文／Base64 寫入磁碟）',
        config: this.getPublicConfig(),
      };
    }
    try {
      await this.persistConfigToDisk();
      return { ok: true, config: this.getPublicConfig() };
    } catch (err) {
      return { ok: false, error: err.message || '重新加密失敗', config: this.getPublicConfig() };
    }
  }

  async saveConfig(next) {
    await this.readyPromise;
    if (!next || typeof next !== 'object') return this.getPublicConfig();
    const provider = PROVIDER_PRESETS[next.provider] ? next.provider : this.config.provider;
    const baseUrl = typeof next.baseUrl === 'string' ? next.baseUrl.trim().slice(0, 300) : this.config.baseUrl;
    const model = typeof next.model === 'string' ? next.model.trim().slice(0, 120) : this.config.model;
    const persona =
      typeof next.persona === 'string' ? next.persona.slice(0, MAX_PERSONA_LEN) : this.config.persona;
    const personaPreset =
      typeof next.personaPreset === 'string' && (PERSONA_PRESETS[next.personaPreset] || next.personaPreset === 'custom')
        ? next.personaPreset
        : this.config.personaPreset;
    const allowContext = typeof next.allowContext === 'boolean' ? next.allowContext : this.config.allowContext;
    const allowTools = typeof next.allowTools === 'boolean' ? next.allowTools : this.config.allowTools;
    const allowSystemTools =
      typeof next.allowSystemTools === 'boolean' ? next.allowSystemTools : this.config.allowSystemTools;

    if (typeof next.apiKey === 'string' && next.apiKey !== '__KEEP_EXISTING__') {
      this.apiKeyPlain = next.apiKey.trim();
    }

    this.config = {
      provider,
      baseUrl,
      model,
      personaPreset,
      persona,
      allowContext,
      allowTools,
      allowSystemTools,
    };

    try {
      await this.persistConfigToDisk();
    } catch (err) {
      console.warn('[ChibiPet AI] Failed to save ai_config.json:', err.message);
    }
    return this.getPublicConfig();
  }

  getMaskedKey() {
    if (!this.apiKeyPlain) return '';
    if (this.apiKeyPlain.length <= 8) return '••••••••';
    return `${this.apiKeyPlain.slice(0, 4)}••••••••••••${this.apiKeyPlain.slice(-4)}`;
  }

  isConfigured() {
    const endpoint = normalizeChatUrl(this.config.baseUrl);
    const model = String(this.config.model || '').trim();
    const preset = PROVIDER_PRESETS[this.config.provider];
    const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)/i.test(endpoint);
    return Boolean(endpoint && model && ((!preset || !preset.needsKey) || isLocal || this.apiKeyPlain));
  }

  getPublicConfig() {
    return {
      ...this.config,
      hasApiKey: Boolean(this.apiKeyPlain),
      maskedApiKey: this.getMaskedKey(),
      encryptionAvailable: this.encryptionAvailable,
      keyStorageState: this.keyStorageState,
      maxPersonaLen: MAX_PERSONA_LEN,
      providerPresets: PROVIDER_PRESETS,
      personaPresets: PERSONA_PRESETS,
    };
  }

  clearHistory() {
    this.abortActive();
    this.history = [];
  }

  abortActive() {
    if (this.activeAbort) {
      try {
        this.activeAbort.abort();
      } catch (_) {}
      this.activeAbort = null;
    }
  }

  async captureScreenDataUrl(targetDisplayId = null) {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1280, height: 720 },
      });
      if (!sources || sources.length === 0) return null;
      let picked = sources[0];
      if (targetDisplayId !== null && targetDisplayId !== undefined) {
        const match = sources.find((s) => String(s.display_id) === String(targetDisplayId));
        if (match) picked = match;
      }
      if (!picked.thumbnail || picked.thumbnail.isEmpty()) return null;
      const jpegBuf = picked.thumbnail.toJPEG(76);
      return `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
    } catch (_) {
      return null;
    }
  }

  async fetchWithTimeout(url, options, timeoutMs = 45000, externalController = null) {
    const ctrl = externalController || new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await net.fetch(url, { ...options, signal: ctrl.signal });
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  async testConnection(draftCfg = null) {
    await this.readyPromise;
    const provider = (draftCfg && draftCfg.provider) || this.config.provider;
    const baseUrl = (draftCfg && draftCfg.baseUrl !== undefined ? draftCfg.baseUrl : this.config.baseUrl).trim();
    const model = (draftCfg && draftCfg.model !== undefined ? draftCfg.model : this.config.model).trim();
    let apiKey = this.apiKeyPlain;
    if (draftCfg && typeof draftCfg.apiKey === 'string' && draftCfg.apiKey !== '__KEEP_EXISTING__') {
      apiKey = draftCfg.apiKey.trim();
    }

    const endpoint = normalizeChatUrl(baseUrl);
    if (!endpoint) return { ok: false, error: '請先填寫「API 位址（Base URL）」' };
    if (!model) return { ok: false, error: '請先填寫「模型名稱（Model）」' };
    const preset = PROVIDER_PRESETS[provider];
    if ((!preset || preset.needsKey) && !apiKey && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(endpoint)) {
      return { ok: false, error: '請先填寫「API Key」（本機 Ollama 才免填）' };
    }

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const t0 = Date.now();
    try {
      const res = await this.fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: 'Hi' }],
            max_tokens: 8,
            stream: false,
          }),
        },
        18000
      );
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, error: diagnoseHttpError(res.status, text) };
      }
      const latencyMs = Date.now() - t0;
      return { ok: true, latencyMs };
    } catch (err) {
      return { ok: false, error: diagnoseNetworkError(err) };
    }
  }

  async fetchModels(draftCfg = null) {
    await this.readyPromise;
    const provider = (draftCfg && draftCfg.provider) || this.config.provider;
    const baseUrl = (draftCfg && draftCfg.baseUrl !== undefined ? draftCfg.baseUrl : this.config.baseUrl).trim();
    let apiKey = this.apiKeyPlain;
    if (draftCfg && typeof draftCfg.apiKey === 'string' && draftCfg.apiKey !== '__KEEP_EXISTING__') {
      apiKey = draftCfg.apiKey.trim();
    }

    const endpoint = normalizeModelsUrl(baseUrl);
    if (!endpoint) return { ok: false, error: '請先填寫 API 位址' };
    const preset = PROVIDER_PRESETS[provider];
    if ((!preset || preset.needsKey) && !apiKey && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(endpoint)) {
      return { ok: false, error: '請先貼上 API Key 再讀取可用模型' };
    }

    const headers = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    try {
      const res = await this.fetchWithTimeout(endpoint, { method: 'GET', headers }, 15000);
      const text = await res.text();
      if (!res.ok) return { ok: false, error: diagnoseHttpError(res.status, text) };
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed && parsed.data)
        ? parsed.data
        : Array.isArray(parsed && parsed.models)
          ? parsed.models
          : [];
      const ids = [];
      for (const item of rawList) {
        let id = typeof item === 'string' ? item : String((item && (item.id || item.name)) || '').trim();
        if (!id) continue;
        id = id.replace(/^models\//i, '');
        if (/embedding|imagen|veo|lyria|whisper|tts|audio-only|aqa|moderation/i.test(id)) continue;
        if (!ids.includes(id)) ids.push(id);
      }
      if (ids.length === 0) {
        return { ok: false, error: '此服務未回傳可用模型清單，請直接手動輸入模型名稱' };
      }
      // Put flash / chat / latest / newest versions near the top for easy picking
      ids.sort((a, b) => {
        const score = (s) =>
          (/latest/i.test(s) ? 0 : 1) * 10 +
          (/flash|chat|4o|v3|r1|pro/i.test(s) ? 0 : 1) * 5;
        const d = score(a) - score(b);
        return d !== 0 ? d : b.localeCompare(a);
      });
      return { ok: true, models: ids.slice(0, 60) };
    } catch (err) {
      return { ok: false, error: diagnoseNetworkError(err) };
    }
  }

  buildSystemPrompt(contextInfo) {
    const parts = [];
    const customPersona =
      (contextInfo && contextInfo.charPersona) || this.config.persona || PERSONA_PRESETS.lively.text;
    parts.push(customPersona.trim());
    parts.push(
      '【桌寵互動規則】\n' +
        '1. 你可以使用繁體中文（或跟隨使用者的語言）自然回應，回答簡短親切有溫度。\n' +
        '2. 你可以在每次回覆的最開頭附帶一個情緒動作標籤（只選最貼切的一個，或省略）：[happy]（開心彈跳飄星星）、[shy]（害羞臉紅飄愛心）、[pout]（傲嬌嘟嘴生氣）、[sit]（乖乖坐下）、[stand]（站起來）。標籤會自動轉成動作並隱藏，不要向使用者解釋標籤。'
    );
    if (this.config.allowContext && contextInfo) {
      const ctxLines = [];
      if (contextInfo.timeStr) ctxLines.push(`- 現在電腦時間：${contextInfo.timeStr}`);
      if (contextInfo.characterName) ctxLines.push(`- 你目前的角色名稱：${contextInfo.characterName}`);
      if (contextInfo.posture) ctxLines.push(`- 你目前的姿勢：${contextInfo.posture === 'sitting' ? '坐在工作列上晃腳' : '站在工作列上'}`);
      if (contextInfo.musicText) ctxLines.push(`- 使用者正在聽：${contextInfo.musicText}`);
      if (ctxLines.length > 0) {
        parts.push('【目前桌面狀態（自然參考即可，不需要每句硬提）】\n' + ctxLines.join('\n'));
      }
    }
    return parts.join('\n\n');
  }

  async callCompletionStream({ endpoint, headers, model, messages, tools, signal, onDelta }) {
    const bodyObj = {
      model,
      messages,
      stream: true,
    };
    if (Array.isArray(tools) && tools.length > 0) {
      bodyObj.tools = tools;
      bodyObj.tool_choice = 'auto';
    }

    const res = await this.fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
      },
      60000,
      signal
    );

    if (!res.ok) {
      const errText = await res.text();
      const err = new Error(diagnoseHttpError(res.status, errText));
      err.httpStatus = res.status;
      throw err;
    }

    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    // Handle non-streaming JSON fallback cleanly if relay ignored stream: true
    if (ctype.includes('application/json')) {
      const data = await res.json();
      const choice = data && data.choices && data.choices[0];
      const msg = choice && choice.message ? choice.message : {};
      const content = typeof msg.content === 'string' ? msg.content : '';
      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (content && onDelta) onDelta(content);
      return { content, toolCalls };
    }

    // Standard SSE streaming reader
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buf = '';
    let content = '';
    const toolMap = new Map();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          const choice = parsed && parsed.choices && parsed.choices[0];
          const delta = choice && choice.delta;
          if (!delta) continue;
          if (typeof delta.content === 'string' && delta.content) {
            content += delta.content;
            if (onDelta) onDelta(content);
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : 0;
              let entry = toolMap.get(idx);
              if (!entry) {
                entry = {
                  id: tc.id || `call_${idx}_${Date.now()}`,
                  type: 'function',
                  function: { name: '', arguments: '' },
                };
                toolMap.set(idx, entry);
              }
              if (tc.id) entry.id = tc.id;
              if (tc.function) {
                if (tc.function.name) entry.function.name += tc.function.name;
                if (tc.function.arguments) entry.function.arguments += tc.function.arguments;
              }
            }
          }
        } catch (_) {}
      }
    }

    return {
      content,
      toolCalls: Array.from(toolMap.values()).filter((t) => t.function && t.function.name),
    };
  }

  async sendMessage({ text, imageDataUrl, contextInfo, executeTool, onEvent }) {
    await this.readyPromise;
    const endpoint = normalizeChatUrl(this.config.baseUrl);
    const model = String(this.config.model || '').trim();
    const preset = PROVIDER_PRESETS[this.config.provider];

    if (!endpoint || !model) {
      onEvent({ type: 'error', message: '尚未設定 AI 連接，請先切換到上方「連接與人設」填入 API 資訊。' });
      return;
    }
    if ((!preset || preset.needsKey) && !this.apiKeyPlain && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(endpoint)) {
      onEvent({ type: 'error', message: '尚未填寫 API Key，請先到「連接與人設」輸入你的金鑰（或切換本機 Ollama）。' });
      return;
    }

    this.abortActive();
    const controller = new AbortController();
    this.activeAbort = controller;

    const userText = String(text || '').trim();
    const userContent = imageDataUrl
      ? [
          { type: 'text', text: userText || '請幫我看看這張螢幕畫面並說明重點。' },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : userText;

    const systemPrompt = this.buildSystemPrompt(contextInfo);
    const recentHistory = this.history.slice(-12);
    const messages = [
      { role: 'system', content: systemPrompt },
      ...recentHistory,
      { role: 'user', content: userContent },
    ];

    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKeyPlain) headers.Authorization = `Bearer ${this.apiKeyPlain}`;

    let emotionSent = false;
    let finalCleanText = '';
    const emitCleanStream = (rawAccum) => {
      // Wait briefly until closing ']' if response begins with '[' emotion tag
      if (rawAccum.startsWith('[') && !rawAccum.includes(']') && rawAccum.length < 14) {
        return;
      }
      const { emotion, cleaned } = extractLeadingEmotion(rawAccum);
      if (emotion && !emotionSent) {
        emotionSent = true;
        onEvent({ type: 'emotion', emotion });
      }
      finalCleanText = cleaned;
      onEvent({ type: 'delta', text: cleaned });
    };

    try {
      let result;
      const enabledTools = this.getEnabledToolDefinitions();
      let allowToolsNow = enabledTools.length > 0;
      try {
        result = await this.callCompletionStream({
          endpoint,
          headers,
          model,
          messages,
          tools: allowToolsNow ? enabledTools : [],
          signal: controller,
          onDelta: emitCleanStream,
        });
      } catch (err) {
        // Auto-fallback when a relay / small local model rejects OpenAI `tools` with HTTP 400!
        if (allowToolsNow && err && err.httpStatus === 400 && !controller.signal.aborted) {
          allowToolsNow = false;
          result = await this.callCompletionStream({
            endpoint,
            headers,
            model,
            messages,
            tools: [],
            signal: controller,
            onDelta: emitCleanStream,
          });
        } else {
          throw err;
        }
      }

      // Execute allowlisted & permission-gated tool calls if requested by model, then run follow-up completion
      if (result.toolCalls && result.toolCalls.length > 0 && typeof executeTool === 'function') {
        const assistantToolMsg = {
          role: 'assistant',
          content: result.content || null,
          tool_calls: result.toolCalls,
        };
        const toolResults = [];
        for (const tc of result.toolCalls.slice(0, 4)) {
          let parsedArgs = {};
          try {
            parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
          } catch (_) {}
          const execRes = this.isToolAllowed(tc.function.name)
            ? await executeTool(tc.function.name, parsedArgs)
            : { ok: false, error: '使用者已在權限設定關閉此類操作', label: '已依權限設定略過' };
          if (execRes && execRes.confirmCard) {
            onEvent({ type: 'confirm', confirm: execRes.confirmCard });
          } else if (execRes && execRes.label) {
            onEvent({ type: 'tool', label: execRes.label, ok: execRes.ok !== false });
          }
          toolResults.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(execRes || { ok: true }),
          });
        }

        const followUpMsgs = [...messages, assistantToolMsg, ...toolResults];
        const second = await this.callCompletionStream({
          endpoint,
          headers,
          model,
          messages: followUpMsgs,
          tools: [],
          signal: controller,
          onDelta: emitCleanStream,
        });
        result = second;
      }

      const { emotion, cleaned } = extractLeadingEmotion(result.content || finalCleanText);
      if (emotion && !emotionSent) {
        emotionSent = true;
        onEvent({ type: 'emotion', emotion });
      }
      finalCleanText = cleaned.trim();

      // Store plain text summary in history (never retain giant base64 screenshots in memory!)
      this.history.push({ role: 'user', content: imageDataUrl ? `[附螢幕截圖] ${userText}` : userText });
      if (finalCleanText) {
        this.history.push({ role: 'assistant', content: finalCleanText });
      }
      if (this.history.length > 20) {
        this.history = this.history.slice(-20);
      }

      onEvent({ type: 'done', text: finalCleanText });
    } catch (err) {
      if (controller.signal.aborted) {
        onEvent({ type: 'done', text: finalCleanText, aborted: true });
      } else {
        const msg = err && err.httpStatus ? err.message : diagnoseNetworkError(err);
        onEvent({ type: 'error', message: msg });
      }
    } finally {
      if (this.activeAbort === controller) {
        this.activeAbort = null;
      }
    }
  }
}

module.exports = {
  AiService,
  PROVIDER_PRESETS,
  PERSONA_PRESETS,
  normalizeChatUrl,
  extractLeadingEmotion,
  MAX_PERSONA_LEN,
};
