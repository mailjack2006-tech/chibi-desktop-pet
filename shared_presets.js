// Single Source of Truth for AI Providers, Persona Presets, Theme Defaults, and Dialogue Templates.
// Dual-mode UMD module: works in Electron main (require) and all renderers (<script> -> window.ChibiPresets).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiPresets = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  const MAX_PERSONA_LEN = 4000;

  const DEFAULT_CUSTOM_THEME = {
    bg: '#F6F8F7',
    accent: '#0F766E',
    text: '',
  };

  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  const PROVIDER_PRESETS = {
    gemini: {
      label: 'Gemini',
      hint: '支援免費額度與看畫面問答（香港／內地需切海外節點）',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-2.5-flash',
      needsKey: true,
      supportsVision: true,
    },
    openai: {
      label: 'OpenAI',
      hint: '官方 GPT 系列，支援看畫面問答與完整工具控制',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      needsKey: true,
      supportsVision: true,
    },
    deepseek: {
      label: 'DeepSeek',
      hint: '中文對話自然、費率極低，香港與內地皆可直連',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      needsKey: true,
      supportsVision: false,
    },
    openrouter: {
      label: 'OpenRouter',
      hint: '多模型聚合中轉，一組金鑰切換多家主流模型',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'google/gemini-2.5-flash',
      needsKey: true,
      supportsVision: true,
    },
    siliconflow: {
      label: '矽基流動',
      hint: '提供開源模型額度，免翻牆直連可用',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct',
      needsKey: true,
      supportsVision: false,
    },
    kimi: {
      label: 'Kimi',
      hint: '月之暗面長文本模型，免翻牆直連可用',
      baseUrl: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k',
      needsKey: true,
      supportsVision: false,
    },
    ollama: {
      label: 'Ollama 本機',
      hint: '完全離線免費，免 API Key（需先啟動本機 Ollama）',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'llama3.2',
      needsKey: false,
      supportsVision: false,
    },
    custom: {
      label: '自訂介面',
      hint: '支援任何相容 OpenAI 格式的中轉站或私有部署模型',
      baseUrl: '',
      model: '',
      needsKey: true,
      supportsVision: true,
    },
  };

  const PERSONA_PRESETS = {
    lively: {
      label: '元氣陪伴',
      text: '你是一隻住在對方桌面工作列上的 Q 版小夥伴。說話簡短、自然、活潑親切，像真實好朋友聊天一樣不說官腔。平常回覆控制在 2～4 句話以內；對方問技術或正經問題時再清楚條列解答。',
    },
    gentle: {
      label: '溫柔治癒',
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
    assistant: {
      label: '高效秘書',
      text: '你是一位極簡高效率的桌面小秘書，語氣專業友善、重點明確不囉嗦。擅長幫使用者安排番茄鐘、記待辦、解答問題與解釋螢幕報錯。',
    },
  };

  const DEFAULT_DIALOGUES = {
    enableHourly: false,
    enableHeadpat: true,
    enableCheekPinch: true,
    enableHolidays: true,
    hourly: {
      morning: ['早安！新的一天一起加油吧', '早安～喝杯水再開始工作喔'],
      noon: ['午安！記得吃午餐順便伸伸懶腰', '中午啦，稍微休息一下眼睛吧'],
      afternoon: ['下午茶時間到了～專注之餘別忘了喝水', '下午容易犯睏，起來活動一下肩膀吧'],
      evening: ['辛苦了一天！傍晚記得放鬆一下', '晚上好～今天進度還順利嗎？'],
      lateNight: ['夜深了，早點休息對身體比較好喔', '還在忙嗎？我安靜陪著你，別太晚睡喔'],
    },
    headpat: ['呼嚕嚕…好舒服喔～', '嘿嘿，再多摸一下下嘛', '被摸頭充電完成！'],
    cheekPinch: ['嗚哇…臉要被拉長了啦！', '唔唔～不要一直捏啦', '放手啦，臉頰紅紅的了'],
    click: ['嗯？找我嗎？', '我在這裡喔～', '隨時待命！'],
    holidays: {
      '01-01': '新年快樂！願今年每一天都順順利利 ✨',
      '02-14': '情人節快樂～今天也要記得對自己好一點 💛',
      '10-31': '不給糖就搗蛋！萬聖節快樂 🎃',
      '12-25': '聖誕快樂！記得保暖喔 🎄',
    },
  };

  function sanitizeDialogues(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const pickLines = (arr, fallback) => {
      if (!Array.isArray(arr)) return fallback.slice();
      const cleaned = arr
        .map((s) => String(s || '').trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 12);
      return cleaned.length > 0 ? cleaned : fallback.slice();
    };
    const hourlySrc = src.hourly && typeof src.hourly === 'object' ? src.hourly : {};
    const holSrc = src.holidays && typeof src.holidays === 'object' ? src.holidays : {};
    const holidays = { ...DEFAULT_DIALOGUES.holidays };
    for (const [k, v] of Object.entries(holSrc)) {
      if (/^\d{2}-\d{2}$/.test(k) && typeof v === 'string' && v.trim()) {
        holidays[k] = v.trim().slice(0, 90);
      }
    }
    return {
      enableHourly: typeof src.enableHourly === 'boolean' ? src.enableHourly : DEFAULT_DIALOGUES.enableHourly,
      enableHeadpat: typeof src.enableHeadpat === 'boolean' ? src.enableHeadpat : DEFAULT_DIALOGUES.enableHeadpat,
      enableCheekPinch:
        typeof src.enableCheekPinch === 'boolean' ? src.enableCheekPinch : DEFAULT_DIALOGUES.enableCheekPinch,
      enableHolidays: typeof src.enableHolidays === 'boolean' ? src.enableHolidays : DEFAULT_DIALOGUES.enableHolidays,
      hourly: {
        morning: pickLines(hourlySrc.morning, DEFAULT_DIALOGUES.hourly.morning),
        noon: pickLines(hourlySrc.noon, DEFAULT_DIALOGUES.hourly.noon),
        afternoon: pickLines(hourlySrc.afternoon, DEFAULT_DIALOGUES.hourly.afternoon),
        evening: pickLines(hourlySrc.evening, DEFAULT_DIALOGUES.hourly.evening),
        lateNight: pickLines(hourlySrc.lateNight, DEFAULT_DIALOGUES.hourly.lateNight),
      },
      headpat: pickLines(src.headpat, DEFAULT_DIALOGUES.headpat),
      cheekPinch: pickLines(src.cheekPinch, DEFAULT_DIALOGUES.cheekPinch),
      click: pickLines(src.click, DEFAULT_DIALOGUES.click),
      holidays,
    };
  }

  return {
    MAX_PERSONA_LEN,
    DEFAULT_CUSTOM_THEME,
    HEX_COLOR_RE,
    PROVIDER_PRESETS,
    PERSONA_PRESETS,
    DEFAULT_DIALOGUES,
    sanitizeDialogues,
  };
});
