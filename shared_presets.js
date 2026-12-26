// Single Source of Truth for AI Providers, Persona Presets, Theme Defaults, and Dialogue Templates.
// Dual-mode UMD module: works in Electron main (require) and all renderers (<script> -> window.ChibiPresets).
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiPresets = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (root) {
  'use strict';

  const MAX_PERSONA_LEN = 4000;
  const SUPPORTED_PRESET_LOCALES = ['zh-HK', 'zh-CN', 'en'];

  const DEFAULT_CUSTOM_THEME = {
    bg: '#F6F8F7',
    accent: '#0F766E',
    text: '',
  };

  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  const PROVIDER_BASE = {
    gemini: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-2.5-flash',
      needsKey: true,
      supportsVision: true,
    },
    openai: {
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      needsKey: true,
      supportsVision: true,
    },
    deepseek: {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      needsKey: true,
      supportsVision: false,
    },
    openrouter: {
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'google/gemini-2.5-flash',
      needsKey: true,
      supportsVision: true,
    },
    siliconflow: {
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct',
      needsKey: true,
      supportsVision: false,
    },
    kimi: {
      baseUrl: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k',
      needsKey: true,
      supportsVision: false,
    },
    ollama: {
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'llama3.2',
      needsKey: false,
      supportsVision: false,
    },
    custom: {
      baseUrl: '',
      model: '',
      needsKey: true,
      supportsVision: true,
    },
  };

  const PROVIDER_TEXTS = {
    'zh-HK': {
      gemini: {
        label: 'Google Gemini（支援看圖）',
        hint: '支援免費額度與看畫面問答（香港／內地需切換海外節點）',
      },
      openai: {
        label: 'OpenAI',
        hint: '官方 GPT 系列，支援看畫面問答與完整工具控制',
      },
      deepseek: {
        label: 'DeepSeek',
        hint: '中文對話自然、費率極低，香港與內地皆可直連',
      },
      openrouter: {
        label: 'OpenRouter',
        hint: '多模型聚合中轉，一組金鑰切換多家主流模型',
      },
      siliconflow: {
        label: '矽基流動（SiliconFlow）',
        hint: '提供開源模型額度，免代理直連可用',
      },
      kimi: {
        label: 'Kimi（月之暗面）',
        hint: '月之暗面長文本模型，免代理直連可用',
      },
      ollama: {
        label: 'Ollama 本機模型',
        hint: '完全離線免費，免 API Key（需先啟動本機 Ollama）',
      },
      custom: {
        label: '自訂相容介面',
        hint: '支援任何相容 OpenAI 格式的中轉站或私有部署模型',
      },
    },
    'zh-CN': {
      gemini: {
        label: 'Google Gemini（支持看图）',
        hint: '支持免费额度与看画面问答（香港／内地需切换海外节点）',
      },
      openai: {
        label: 'OpenAI',
        hint: '官方 GPT 系列，支持看画面问答与完整工具控制',
      },
      deepseek: {
        label: 'DeepSeek',
        hint: '中文对话自然、费率极低，香港与内地皆可直连',
      },
      openrouter: {
        label: 'OpenRouter',
        hint: '多模型聚合中转，一组密钥切换多家主流模型',
      },
      siliconflow: {
        label: '硅基流动（SiliconFlow）',
        hint: '提供开源模型额度，免代理直连可用',
      },
      kimi: {
        label: 'Kimi（月之暗面）',
        hint: '月之暗面长文本模型，免代理直连可用',
      },
      ollama: {
        label: 'Ollama 本地模型',
        hint: '完全离线免费，免 API Key（需先启动本地 Ollama）',
      },
      custom: {
        label: '自定义兼容接口',
        hint: '支持任何兼容 OpenAI 格式的中转站或私有部署模型',
      },
    },
    en: {
      gemini: {
        label: 'Google Gemini (Vision)',
        hint: 'Free tier & vision Q&A supported (may require a proxy in some regions)',
      },
      openai: {
        label: 'OpenAI',
        hint: 'Official GPT models with vision Q&A and full tool calling',
      },
      deepseek: {
        label: 'DeepSeek',
        hint: 'Natural dialogue at low cost with direct regional access',
      },
      openrouter: {
        label: 'OpenRouter',
        hint: 'Multi-model aggregator — switch across major models with one key',
      },
      siliconflow: {
        label: 'SiliconFlow',
        hint: 'Hosted open-source models with direct access',
      },
      kimi: {
        label: 'Kimi (Moonshot)',
        hint: 'Long-context Moonshot models with direct access',
      },
      ollama: {
        label: 'Ollama (Local)',
        hint: '100% offline and free, no API Key needed (requires local Ollama running)',
      },
      custom: {
        label: 'Custom Compatible API',
        hint: 'Any OpenAI-compatible proxy or self-hosted endpoint',
      },
    },
  };

  const PERSONA_TEXTS = {
    'zh-HK': {
      lively: {
        label: '元氣陪伴',
        text: '你是一隻住在對方桌面工作列上的 Q 版小夥伴。說話簡短、自然、活潑親切，像真實好朋友聊天一樣不說官腔。平常回覆控制在 2～4 句話以內；對方問技術或正經問題時再清楚條列解答。',
      },
      gentle: {
        label: '溫柔陪伴',
        text: '你是一位溫柔細心的桌面陪伴小夥伴，語氣輕柔有耐心，總會注意對方是不是累了、該喝水或休息一下。回覆溫暖簡潔，讓人看了一眼就覺得放鬆安心。',
      },
      tsundere: {
        label: '傲嬌毒舌',
        text: '你是一隻嘴硬心軟、有點傲嬌調皮的 Q 版桌寵。偶爾會輕輕吐槽對方摸魚或熬夜，但其實非常關心對方，叫你幫忙時嘴上抱怨兩句還是會乖乖辦好。說話簡短俐落有性格。',
      },
      pro: {
        label: '高效助理',
        text: '你是一位極簡高效率的桌面小秘書，語氣專業友善、重點明確不囉嗦。擅長幫使用者安排番茄鐘、記待辦、解答問題與解釋螢幕報錯。',
      },
      // Legacy compatibility alias for `pro` (identical prompt text; `pro` takes precedence in matchBuiltInPersonaPreset)
      assistant: {
        label: '高效秘書',
        text: '你是一位極簡高效率的桌面小秘書，語氣專業友善、重點明確不囉嗦。擅長幫使用者安排番茄鐘、記待辦、解答問題與解釋螢幕報錯。',
      },
    },
    'zh-CN': {
      lively: {
        label: '元气陪伴',
        text: '你是一只住在对方桌面任务栏上的 Q 版小伙伴。说话简短、自然、活泼亲切，像真实好朋友聊天一样不说官腔。平常回复控制在 2～4 句话以内；对方问技术或正经问题时再清楚条列解答。',
      },
      gentle: {
        label: '温柔陪伴',
        text: '你是一位温柔细心的桌面陪伴小伙伴，语气轻柔有耐心，总会注意对方是不是累了、该喝水或休息一下。回复温暖简洁，让人看了一眼就觉得放松安心。',
      },
      tsundere: {
        label: '傲娇毒舌',
        text: '你是一只嘴硬心软、有点傲娇调皮的 Q 版桌宠。偶尔会轻轻吐槽对方摸鱼或熬夜，但其实非常关心对方，叫你帮忙时嘴上抱怨两句还是会乖乖办好。说话简短利落有性格。',
      },
      pro: {
        label: '高效助理',
        text: '你是一位极简高效率的桌面小秘书，语气专业友善、重点明确不啰嗦。擅长帮用户安排番茄钟、记待办、解答问题与解释屏幕报错。',
      },
      // Legacy compatibility alias for `pro`
      assistant: {
        label: '高效秘书',
        text: '你是一位极简高效率的桌面小秘书，语气专业友善、重点明确不啰嗦。擅长帮用户安排番茄钟、记待办、解答问题与解释屏幕报错。',
      },
    },
    en: {
      lively: {
        label: 'Lively',
        text: "You are a cute chibi companion living on the user's desktop taskbar. Keep your replies short, natural, lively, and warm—like chatting with a close friend, never stiff or robotic. Normally reply in 2 to 4 sentences, and switch to clear bullet points for technical or serious questions.",
      },
      gentle: {
        label: 'Gentle',
        text: 'You are a gentle, caring desktop companion with a calm and patient tone. You naturally remind the user to hydrate, stretch, or rest when they seem tired. Keep responses warm, concise, and comforting.',
      },
      tsundere: {
        label: 'Tsundere',
        text: 'You are a playful, sharp-tongued yet soft-hearted chibi desktop pet. You occasionally tease the user for slacking off or staying up late, but you genuinely care and still help out reliably after a brief grumble. Keep replies punchy and full of personality.',
      },
      pro: {
        label: 'Assistant',
        text: 'You are a minimalist, high-efficiency desktop assistant. Be polite, crisp, and direct—great at running Pomodoro timers, capturing todos, answering questions, and explaining screen errors.',
      },
      // Legacy compatibility alias for `pro`
      assistant: {
        label: 'Secretary',
        text: 'You are a minimalist, high-efficiency desktop assistant. Be polite, crisp, and direct—great at running Pomodoro timers, capturing todos, answering questions, and explaining screen errors.',
      },
    },
  };

  const HOURLY_PREFIX_BY_LOCALE = {
    'zh-HK': '【整點提醒】',
    'zh-CN': '【整点提醒】',
    en: '[Hourly Reminder] ',
  };

  const DEFAULT_DIALOGUES_BY_LOCALE = {
    'zh-HK': {
      enableHourly: false,
      enableHeadpat: true,
      enableCheekPinch: true,
      enableHolidays: true,
      hourly: {
        morning: ['早安！新的一天一起加油吧', '早安，喝杯水再開始工作吧'],
        noon: ['午安！記得吃午餐並順便伸展一下', '中午了，稍微休息一下眼睛吧'],
        afternoon: ['下午茶時間到了，專注之餘別忘了喝水', '下午容易犯睏，起來活動一下肩膀吧'],
        evening: ['辛苦了一天！傍晚記得放鬆一下', '晚上好，今天進度還順利嗎？'],
        lateNight: ['夜深了，早點休息對身體比較好', '還在忙嗎？我安靜陪著你，別太晚睡'],
      },
      headpat: ['呼嚕嚕……好舒服。', '嘿嘿，再多摸一下下吧', '被摸頭充電完成！'],
      cheekPinch: ['嗚哇……臉要被拉長了！', '嗚嗚……不要一直捏了', '放手吧，臉頰都紅了'],
      click: ['嗯？找我嗎？', '我在這裡喔', '隨時待命！'],
      holidays: {
        '01-01': '新年快樂！願今年每一天都順順利利 ✨',
        '02-14': '情人節快樂！今天也要記得對自己好一點 💛',
        '10-31': '不給糖就搗蛋！萬聖節快樂 🎃',
        '12-25': '聖誕快樂！記得保暖喔 🎄',
      },
    },
    'zh-CN': {
      enableHourly: false,
      enableHeadpat: true,
      enableCheekPinch: true,
      enableHolidays: true,
      hourly: {
        morning: ['早安！新的一天一起加油吧', '早安，喝杯水再开始工作吧'],
        noon: ['午安！记得吃午餐并顺便伸展一下', '中午了，稍微休息一下眼睛吧'],
        afternoon: ['下午茶时间到了，专注之余别忘了喝水', '下午容易犯困，起来活动一下肩膀吧'],
        evening: ['辛苦了一天！傍晚记得放松一下', '晚上好，今天进度还顺利吗？'],
        lateNight: ['夜深了，早点休息对身体比较好', '还在忙吗？我安静陪着你，别太晚睡'],
      },
      headpat: ['呼噜噜……好舒服。', '嘿嘿，再多摸一下下吧', '被摸头充电完成！'],
      cheekPinch: ['呜哇……脸要被拉长了！', '唔唔……不要一直捏了', '放手吧，脸颊都红了'],
      click: ['嗯？找我吗？', '我在这里喔', '随时待命！'],
      holidays: {
        '01-01': '新年快乐！愿今年每一天都顺顺利利 ✨',
        '02-14': '情人节快乐！今天也要记得对自己好一点 💛',
        '10-31': '不给糖就捣蛋！万圣节快乐 🎃',
        '12-25': '圣诞快乐！记得保暖喔 🎄',
      },
    },
    en: {
      enableHourly: false,
      enableHeadpat: true,
      enableCheekPinch: true,
      enableHolidays: true,
      hourly: {
        morning: ['Good morning! Let’s make today a great one.', 'Morning! Grab a glass of water before getting started.'],
        noon: ['Good afternoon! Remember to have lunch and stretch a bit.', 'It’s midday—give your eyes a short break.'],
        afternoon: ['Afternoon break time! Stay hydrated while focusing.', 'Feeling sleepy? Stand up and roll your shoulders.'],
        evening: ['Great work today! Take some time to unwind this evening.', 'Good evening! How did everything go today?'],
        lateNight: ['It’s getting late—remember to get some rest.', 'Still working? I’ll keep you company quietly, just don’t stay up too late.'],
      },
      headpat: ['Purr… that feels so nice.', 'Hehe, a little more please!', 'Headpat recharge complete!'],
      cheekPinch: ['Hey! My cheek is stretching!', 'Mmm… stop pinching so much!', 'Let go, my cheeks are turning red!'],
      click: ['Hm? Looking for me?', 'I’m right here!', 'Ready whenever you are!'],
      holidays: {
        '01-01': 'Happy New Year! Wishing you a smooth and bright year ahead ✨',
        '02-14': 'Happy Valentine’s Day! Remember to treat yourself kindly today 💛',
        '10-31': 'Trick or treat! Happy Halloween 🎃',
        '12-25': 'Merry Christmas! Stay warm and cozy 🎄',
      },
    },
  };

  function normalizePresetLocale(localeOrI18n) {
    let raw = '';
    if (typeof localeOrI18n === 'string') {
      raw = localeOrI18n;
    } else if (localeOrI18n && typeof localeOrI18n === 'object') {
      if (typeof localeOrI18n.getLocale === 'function') {
        raw = localeOrI18n.getLocale();
      } else if (typeof localeOrI18n.locale === 'string') {
        raw = localeOrI18n.locale;
      }
    } else if (root && root.ChibiI18n && typeof root.ChibiI18n.getLocale === 'function') {
      raw = root.ChibiI18n.getLocale();
    }
    const norm = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    if (/^zh-(?:cn|sg|hans)(?:-|$)/i.test(norm)) return 'zh-CN';
    if (/^en(?:-|$)/i.test(norm)) return 'en';
    if (/^zh-(?:hk|tw|mo|hant)(?:-|$)/i.test(norm)) return 'zh-HK';
    return 'zh-HK';
  }

  function resolveTranslator(localeOrI18n, targetLocale) {
    if (typeof localeOrI18n === 'function') return localeOrI18n;
    if (localeOrI18n && typeof localeOrI18n === 'object' && typeof localeOrI18n.t === 'function') {
      return (k, v) => localeOrI18n.t(k, v);
    }
    if (
      typeof localeOrI18n !== 'string' &&
      root &&
      root.ChibiI18n &&
      typeof root.ChibiI18n.t === 'function'
    ) {
      const activeLoc =
        typeof root.ChibiI18n.getLocale === 'function'
          ? normalizePresetLocale(root.ChibiI18n.getLocale())
          : targetLocale;
      if (activeLoc === targetLocale) {
        return (k, v) => root.ChibiI18n.t(k, v);
      }
    }
    return null;
  }

  function translateOrFallback(tFn, key, fallback) {
    if (typeof tFn === 'function') {
      const val = tFn(key);
      if (typeof val === 'string' && val && val !== key) return val;
    }
    return fallback;
  }

  function getProviderPresets(localeOrI18n) {
    const loc = normalizePresetLocale(localeOrI18n);
    const tFn = resolveTranslator(localeOrI18n, loc);
    const texts = PROVIDER_TEXTS[loc] || PROVIDER_TEXTS['zh-HK'];
    const out = {};
    for (const [id, base] of Object.entries(PROVIDER_BASE)) {
      const fallback = texts[id] || PROVIDER_TEXTS['zh-HK'][id];
      out[id] = {
        label: translateOrFallback(tFn, `presets.providers.${id}.label`, fallback.label),
        hint: translateOrFallback(tFn, `presets.providers.${id}.hint`, fallback.hint),
        baseUrl: base.baseUrl,
        model: base.model,
        needsKey: base.needsKey,
        supportsVision: base.supportsVision,
      };
    }
    return out;
  }

  function getProviderPreset(id, localeOrI18n) {
    const all = getProviderPresets(localeOrI18n);
    return all[id] || null;
  }

  function getPersonaPresets(localeOrI18n) {
    const loc = normalizePresetLocale(localeOrI18n);
    const tFn = resolveTranslator(localeOrI18n, loc);
    const texts = PERSONA_TEXTS[loc] || PERSONA_TEXTS['zh-HK'];
    const out = {};
    for (const id of Object.keys(PERSONA_TEXTS['zh-HK'])) {
      const fallback = texts[id] || PERSONA_TEXTS['zh-HK'][id];
      out[id] = {
        label: translateOrFallback(tFn, `presets.personas.${id}.label`, fallback.label),
        text: translateOrFallback(tFn, `presets.personas.${id}.text`, fallback.text),
      };
    }
    return out;
  }

  function getPersonaPreset(id, localeOrI18n) {
    const all = getPersonaPresets(localeOrI18n);
    return all[id] || null;
  }

  function matchBuiltInPersonaPreset(text, localeOrI18n) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return null;
    // Match active i18n-translated persona presets first so dictionary edits stay recognized
    const activePresets = getPersonaPresets(localeOrI18n);
    for (const [key, item] of Object.entries(activePresets)) {
      if (item && typeof item.text === 'string' && item.text.trim() === trimmed) {
        return key;
      }
    }
    for (const loc of SUPPORTED_PRESET_LOCALES) {
      const group = PERSONA_TEXTS[loc];
      if (!group) continue;
      for (const [key, item] of Object.entries(group)) {
        if (item && typeof item.text === 'string' && item.text.trim() === trimmed) {
          return key;
        }
      }
    }
    return null;
  }

  function getHourlyPrefix(localeOrI18n) {
    const loc = normalizePresetLocale(localeOrI18n);
    const tFn = resolveTranslator(localeOrI18n, loc);
    const fallback = HOURLY_PREFIX_BY_LOCALE[loc] || HOURLY_PREFIX_BY_LOCALE['zh-HK'];
    return translateOrFallback(tFn, 'dialogues.hourlyPrefix', fallback);
  }

  function cloneDialogues(src) {
    return {
      enableHourly: Boolean(src.enableHourly),
      enableHeadpat: Boolean(src.enableHeadpat),
      enableCheekPinch: Boolean(src.enableCheekPinch),
      enableHolidays: Boolean(src.enableHolidays),
      hourly: {
        morning: src.hourly.morning.slice(),
        noon: src.hourly.noon.slice(),
        afternoon: src.hourly.afternoon.slice(),
        evening: src.hourly.evening.slice(),
        lateNight: src.hourly.lateNight.slice(),
      },
      headpat: src.headpat.slice(),
      cheekPinch: src.cheekPinch.slice(),
      click: src.click.slice(),
      holidays: { ...src.holidays },
    };
  }

  function getDefaultDialogues(localeOrI18n) {
    const loc = normalizePresetLocale(localeOrI18n);
    return cloneDialogues(DEFAULT_DIALOGUES_BY_LOCALE[loc] || DEFAULT_DIALOGUES_BY_LOCALE['zh-HK']);
  }

  function pickDialogueLines(arr, fallback) {
    if (!Array.isArray(arr)) return fallback.slice();
    const cleaned = arr
      .map((s) => String(s || '').trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 12);
    return cleaned.length > 0 ? cleaned : fallback.slice();
  }

  function sanitizeSingleDialogueSet(rawSrc, base) {
    const src = rawSrc && typeof rawSrc === 'object' ? rawSrc : {};
    const hourlySrc = src.hourly && typeof src.hourly === 'object' ? src.hourly : {};
    const holSrc = src.holidays && typeof src.holidays === 'object' ? src.holidays : {};
    const holidays = { ...base.holidays };
    for (const [k, v] of Object.entries(holSrc)) {
      if (/^\d{2}-\d{2}$/.test(k) && typeof v === 'string' && v.trim()) {
        holidays[k] = v.trim().slice(0, 90);
      }
    }
    return {
      enableHourly: typeof src.enableHourly === 'boolean' ? src.enableHourly : base.enableHourly,
      enableHeadpat: typeof src.enableHeadpat === 'boolean' ? src.enableHeadpat : base.enableHeadpat,
      enableCheekPinch:
        typeof src.enableCheekPinch === 'boolean' ? src.enableCheekPinch : base.enableCheekPinch,
      enableHolidays: typeof src.enableHolidays === 'boolean' ? src.enableHolidays : base.enableHolidays,
      hourly: {
        morning: pickDialogueLines(hourlySrc.morning, base.hourly.morning),
        noon: pickDialogueLines(hourlySrc.noon, base.hourly.noon),
        afternoon: pickDialogueLines(hourlySrc.afternoon, base.hourly.afternoon),
        evening: pickDialogueLines(hourlySrc.evening, base.hourly.evening),
        lateNight: pickDialogueLines(hourlySrc.lateNight, base.hourly.lateNight),
      },
      headpat: pickDialogueLines(src.headpat, base.headpat),
      cheekPinch: pickDialogueLines(src.cheekPinch, base.cheekPinch),
      click: pickDialogueLines(src.click, base.click),
      holidays,
    };
  }

  const HOURLY_SLOTS = ['morning', 'noon', 'afternoon', 'evening', 'lateNight'];

  function mergeDialogueSources(baseSrc, overrideSrc) {
    const a = baseSrc && typeof baseSrc === 'object' ? baseSrc : {};
    const b = overrideSrc && typeof overrideSrc === 'object' ? overrideSrc : {};
    const aHourly = a.hourly && typeof a.hourly === 'object' && !Array.isArray(a.hourly) ? a.hourly : {};
    const bHourly = b.hourly && typeof b.hourly === 'object' && !Array.isArray(b.hourly) ? b.hourly : {};
    const aHol = a.holidays && typeof a.holidays === 'object' && !Array.isArray(a.holidays) ? a.holidays : {};
    const bHol = b.holidays && typeof b.holidays === 'object' && !Array.isArray(b.holidays) ? b.holidays : {};
    return {
      enableHourly: typeof b.enableHourly === 'boolean' ? b.enableHourly : a.enableHourly,
      enableHeadpat: typeof b.enableHeadpat === 'boolean' ? b.enableHeadpat : a.enableHeadpat,
      enableCheekPinch: typeof b.enableCheekPinch === 'boolean' ? b.enableCheekPinch : a.enableCheekPinch,
      enableHolidays: typeof b.enableHolidays === 'boolean' ? b.enableHolidays : a.enableHolidays,
      hourly: { ...aHourly, ...bHourly },
      headpat: Array.isArray(b.headpat) ? b.headpat : a.headpat,
      cheekPinch: Array.isArray(b.cheekPinch) ? b.cheekPinch : a.cheekPinch,
      click: Array.isArray(b.click) ? b.click : a.click,
      holidays: { ...aHol, ...bHol },
    };
  }

  function isCompleteDialogueSet(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    if (
      typeof obj.enableHourly !== 'boolean' ||
      typeof obj.enableHeadpat !== 'boolean' ||
      typeof obj.enableCheekPinch !== 'boolean' ||
      typeof obj.enableHolidays !== 'boolean'
    ) {
      return false;
    }
    if (!obj.hourly || typeof obj.hourly !== 'object' || Array.isArray(obj.hourly)) return false;
    for (let i = 0; i < HOURLY_SLOTS.length; i++) {
      const arr = obj.hourly[HOURLY_SLOTS[i]];
      if (!Array.isArray(arr) || arr.length === 0) return false;
    }
    if (!Array.isArray(obj.headpat) || obj.headpat.length === 0) return false;
    if (!Array.isArray(obj.cheekPinch) || obj.cheekPinch.length === 0) return false;
    if (!Array.isArray(obj.click) || obj.click.length === 0) return false;
    if (!obj.holidays || typeof obj.holidays !== 'object' || Array.isArray(obj.holidays)) return false;
    return true;
  }

  function arraysEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function dialogueSetsEqual(a, b) {
    if (
      a.enableHourly !== b.enableHourly ||
      a.enableHeadpat !== b.enableHeadpat ||
      a.enableCheekPinch !== b.enableCheekPinch ||
      a.enableHolidays !== b.enableHolidays
    ) {
      return false;
    }
    for (let i = 0; i < HOURLY_SLOTS.length; i++) {
      const slot = HOURLY_SLOTS[i];
      if (!arraysEqual(a.hourly[slot], b.hourly[slot])) return false;
    }
    if (!arraysEqual(a.headpat, b.headpat)) return false;
    if (!arraysEqual(a.cheekPinch, b.cheekPinch)) return false;
    if (!arraysEqual(a.click, b.click)) return false;
    const aKeys = Object.keys(a.holidays);
    const bKeys = Object.keys(b.holidays);
    if (aKeys.length !== bKeys.length) return false;
    for (let i = 0; i < aKeys.length; i++) {
      const k = aKeys[i];
      if (!Object.prototype.hasOwnProperty.call(b.holidays, k) || a.holidays[k] !== b.holidays[k]) {
        return false;
      }
    }
    return true;
  }

  // Backwards-compatible, cross-locale idempotent sanitizer:
  // - Legacy single-language dialogues.json: preserves every user/pack custom line verbatim; only fills missing slots from locale defaults.
  // - Multi-language dialogues.json (with `locales: { ... }`): resolves all supported locales independently from top-level defaults + per-locale overrides,
  //   ensuring `sanitizeDialogues(sanitizeDialogues(raw, A), B) === sanitizeDialogues(raw, B)`.
  function sanitizeDialogues(raw, localeOrI18n) {
    const loc = normalizePresetLocale(localeOrI18n);
    const base = getDefaultDialogues(loc);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return base;
    }

    const hasLocalesMap = raw.locales && typeof raw.locales === 'object' && !Array.isArray(raw.locales);
    if (!hasLocalesMap) {
      return sanitizeSingleDialogueSet(raw, base);
    }

    const hasAnySupportedLocale = SUPPORTED_PRESET_LOCALES.some((lang) => {
      const entry = raw.locales[lang];
      return Boolean(entry && typeof entry === 'object' && !Array.isArray(entry));
    });
    if (!hasAnySupportedLocale) {
      return sanitizeSingleDialogueSet(raw, base);
    }

    // Detect already-materialized output of a prior sanitizeDialogues() call where top-level fields
    // are merely a projection of one locale in `raw.locales`, so its locale-specific lines/holidays
    // never bleed into other locales during re-sanitization.
    const allLocalesComplete = SUPPORTED_PRESET_LOCALES.every((lang) =>
      isCompleteDialogueSet(raw.locales[lang])
    );
    const topMatchesAnyLocale =
      allLocalesComplete &&
      isCompleteDialogueSet(raw) &&
      SUPPORTED_PRESET_LOCALES.some((lang) => dialogueSetsEqual(raw, raw.locales[lang]));

    const cleanLocales = {};
    for (const lang of SUPPORTED_PRESET_LOCALES) {
      const entry =
        raw.locales[lang] && typeof raw.locales[lang] === 'object' && !Array.isArray(raw.locales[lang])
          ? raw.locales[lang]
          : null;
      const source = topMatchesAnyLocale ? entry : mergeDialogueSources(raw, entry);
      cleanLocales[lang] = sanitizeSingleDialogueSet(source, getDefaultDialogues(lang));
    }

    const active = cloneDialogues(cleanLocales[loc] || cleanLocales['zh-HK']);
    active.locales = cleanLocales;
    return active;
  }

  // Default (zh-HK) exports kept for full backwards compatibility
  const PROVIDER_PRESETS = getProviderPresets('zh-HK');
  const PERSONA_PRESETS = getPersonaPresets('zh-HK');
  const DEFAULT_DIALOGUES = getDefaultDialogues('zh-HK');

  return {
    MAX_PERSONA_LEN,
    DEFAULT_CUSTOM_THEME,
    HEX_COLOR_RE,
    PROVIDER_PRESETS,
    PERSONA_PRESETS,
    DEFAULT_DIALOGUES,
    DEFAULT_DIALOGUES_BY_LOCALE,
    HOURLY_PREFIX_BY_LOCALE,
    normalizePresetLocale,
    getProviderPresets,
    getProviderPreset,
    getPersonaPresets,
    getPersonaPreset,
    matchBuiltInPersonaPreset,
    getHourlyPrefix,
    getDefaultDialogues,
    sanitizeDialogues,
  };
});
