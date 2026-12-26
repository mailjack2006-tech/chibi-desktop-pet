const fs = require('fs');
const path = require('path');
const { net, safeStorage, desktopCapturer } = require('electron');
const {
  MAX_PERSONA_LEN,
  PROVIDER_PRESETS,
  PERSONA_PRESETS,
  normalizePresetLocale,
  getPersonaPresets,
  matchBuiltInPersonaPreset,
} = require('./shared_presets');
const { isAllowlistedSiteHost } = require('./local_assistant');
const { isPrivateOrReservedHost, parseIpv6Hextets } = require('./src/shared/net_safety');
const { UNSAFE_KEYS, interpolate, sanitizeDiagText } = require('./src/main/utils');

const MAX_HTTP_REDIRECTS = 5;
const MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_STREAM_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const MAX_STREAM_TEXT_BYTES = 512 * 1024; // 512 KB

const BARE_DOMAIN_TLDS = new Set([
  'com', 'org', 'net', 'edu', 'gov', 'mil', 'int', 'info', 'biz', 'xyz', 'wiki',
  'site', 'online', 'tech', 'cloud', 'store', 'shop', 'blog', 'news', 'page', 'top', 'vip',
  'io', 'ai', 'co', 'me', 'tv', 'gg', 'fm', 'ly', 'app', 'dev',
  'uk', 'cn', 'hk', 'tw', 'jp', 'kr', 'de', 'fr', 'ca', 'au', 'sg', 'eu', 'us',
  'nl', 'se', 'ch', 'es', 'it', 'br', 'mx', 'ru', 'ua', 'nz', 'my', 'th', 'vn', 'id', 'ph', 'in',
]);

const FILENAME_STEM_BLOCKLIST = new Set([
  'readme', 'dockerfile', 'makefile', 'license', 'changelog', 'package', 'package-lock',
  'tsconfig', 'jsconfig', 'webpack', 'vite', 'eslint', 'prettier', 'babel', 'jest',
  'config', 'settings', 'index', 'main', 'app', 'server', 'client', 'test', 'spec', 'env',
]);

const AI_PROMPT_BY_LOCALE = {
  'zh-HK': {
    charPersonaHeading: '【角色包內建人設】',
    userPersonaHeading: '【使用者自訂人設與回覆偏好（若未與角色口吻衝突請一併遵守）】',
    rulesHeading: '【桌寵互動規則】',
    languageRule: '1. 請一律使用自然、流暢的「繁體中文書面語」回覆，不要使用口語（切勿使用粵語或方言口語字詞）；回答簡短親切有溫度。',
    emotionRule: '2. 你可以在每次回覆的最開頭附帶一個情緒動作標籤（只選最貼切的一個，或省略）：[happy]（開心彈跳飄星星）、[shy]（害羞臉紅飄愛心）、[pout]（傲嬌嘟嘴生氣）、[sit]（乖乖坐下）、[stand]（站起來）。標籤會自動轉成動作並隱藏，不要向使用者解釋標籤。',
    ctxHeading: '【目前桌面狀態（自然參考即可，不需要每句硬提）】',
    ctxTime: '- 現在電腦時間：{time}',
    ctxCharName: '- 你目前的角色名稱：{name}',
    ctxPosture: '- 你目前的姿勢：{posture}',
    postureSitting: '坐在工作列上晃腳',
    postureStanding: '站在工作列上',
    ctxMusic: '- 使用者正在聽：{music}',
    defaultImagePrompt: '請幫我看看這張螢幕畫面並說明重點。',
    historyImageTag: '[附螢幕截圖]',
    historyToolExecuted: '[已執行：{list}]',
  },
  'zh-CN': {
    charPersonaHeading: '【角色包内置人设】',
    userPersonaHeading: '【用户自定义人设与回复偏好（若未与角色口吻冲突请一并遵守）】',
    rulesHeading: '【桌宠互动规则】',
    languageRule: '1. 请一律使用自然、流畅的「简体中文」回复；回答简短亲切有温度。',
    emotionRule: '2. 你可以在每次回复的最开头附带一个情绪动作标签（只选最贴切的一个，或省略）：[happy]（开心弹跳飘星星）、[shy]（害羞脸红飘爱心）、[pout]（傲娇嘟嘴生气）、[sit]（乖乖坐下）、[stand]（站起来）。标签会自动转成动作并隐藏，不要向用户解释标签。',
    ctxHeading: '【当前桌面状态（自然参考即可，不需要每句硬提）】',
    ctxTime: '- 当前电脑时间：{time}',
    ctxCharName: '- 你当前的角色名称：{name}',
    ctxPosture: '- 你当前的姿势：{posture}',
    postureSitting: '坐在任务栏上晃脚',
    postureStanding: '站在任务栏上',
    ctxMusic: '- 用户正在听：{music}',
    defaultImagePrompt: '请帮我看看这张屏幕画面并说明重点。',
    historyImageTag: '[附屏幕截图]',
    historyToolExecuted: '[已执行：{list}]',
  },
  en: {
    charPersonaHeading: '[Built-in Character Persona]',
    userPersonaHeading: '[User Custom Persona & Reply Preferences (follow alongside the character voice when compatible)]',
    rulesHeading: '[Desktop Pet Interaction Rules]',
    languageRule: '1. Always reply in natural, clear English. Keep responses concise, warm, and friendly.',
    emotionRule: '2. You may optionally prepend one emotion tag at the very start of your reply (pick the best match or omit): [happy] (joyful hop with stars), [shy] (blush with hearts), [pout] (pouty/playfully annoyed), [sit] (sit down), [stand] (stand up). Tags trigger animations automatically and are hidden—never explain the tag to the user.',
    ctxHeading: '[Current Desktop Context (reference naturally only when relevant)]',
    ctxTime: '- Current local time: {time}',
    ctxCharName: '- Your current character name: {name}',
    ctxPosture: '- Your current posture: {posture}',
    postureSitting: 'sitting on the taskbar swinging feet',
    postureStanding: 'standing on the taskbar',
    ctxMusic: '- Currently playing music: {music}',
    defaultImagePrompt: 'Please look at this screen capture and summarize the key points.',
    historyImageTag: '[Screen capture attached]',
    historyToolExecuted: '[Executed: {list}]',
  },
};

const AI_FALLBACK_ERRORS = {
  'ai.errors.http401': 'API Key 填寫錯誤或已失效，請檢查是否多複製到空白或換行。',
  'ai.errors.http402': 'API 帳戶餘額不足，請確認該服務商的額度狀態。',
  'ai.errors.http403': '拒絕存取（403），可能是區域限制或權限不足，請確認代理／VPN 與金鑰權限。',
  'ai.errors.http404': '找不到模型或網址不正確（404），請確認「API 位址」與「模型名稱」拼字。',
  'ai.errors.http429': '請求過於頻繁或免費額度已達上限（429），請稍候幾秒再試。',
  'ai.errors.http5xx': 'AI 服務端暫時異常（HTTP {status}），請稍後再試。',
  'ai.errors.httpOther': '請求失敗（HTTP {status}）',
  'ai.errors.httpOtherWithDetail': '請求失敗（HTTP {status}）：{detail}',
  'ai.errors.netTimeout': '連線逾時，請檢查網路狀態或代理／VPN 設定。',
  'ai.errors.netConnRefused': '無法連上本機／指定位址（連線被拒絕），若使用 Ollama 請確認服務已啟動。',
  'ai.errors.netNotFound': '找不到伺服器網域，請檢查「API 位址」是否拼寫錯誤或網路是否已連線。',
  'ai.errors.netGeneric': '無法連上 AI 伺服器：{detail}',
  'ai.errors.reencryptDecryptFailed': '目前仍無法解密先前的加密金鑰（系統加密狀態異常或已更換使用者環境），請重新貼上金鑰或先清除金鑰。',
  'ai.errors.reencryptNoKey': '目前尚未填入 API Key',
  'ai.errors.reencryptUnavailable': '系統加密服務目前仍不可用，金鑰僅暫存於本次記憶體（不會以明文／Base64 寫入磁碟）',
  'ai.errors.reencryptFailed': '重新加密失敗',
  'ai.errors.invalidApiKeySave': 'API Key 包含無效的空白、換行或全形／非 ASCII 字元，請重新貼上正確金鑰。',
  'ai.errors.draftKeyCleared': '已標記清除金鑰，請輸入新的 API Key 後再試',
  'ai.errors.draftKeyInvalid': 'API Key 格式無效（包含空白、換行或全形／非 ASCII 字元），請檢查後再試。',
  'ai.errors.draftInsecureHttp': '安全保護：拒絕透過非本機明文 HTTP 傳送 API Key，請將 API 位址改為 HTTPS。',
  'ai.errors.draftDecryptFailed': '已儲存的金鑰目前無法解密，請點選「重新加密」或重新貼上 API Key。',
  'ai.errors.draftEndpointChanged': '已切換服務商或 API 位址，為保護舊金鑰安全請重新輸入新端點的 API Key。',
  'ai.errors.storedInsecureHttp': '安全保護：為防止金鑰明文外洩，已拒絕將已儲存的 API Key 送往非本機 HTTP 網址，請改用 HTTPS。',
  'ai.errors.storedKeyInvalid': '已儲存的 API Key 格式無效（含空白、換行或非 ASCII 字元），請重新貼上。',
  'ai.errors.missingBaseUrl': '請先填寫正確的「API 位址（Base URL）」',
  'ai.errors.missingModel': '請先填寫「模型名稱（Model）」',
  'ai.errors.missingApiKeyTest': '請先填寫「API Key」（僅本機 Ollama 免填）',
  'ai.errors.missingBaseUrlModels': '請先填寫正確的 API 位址',
  'ai.errors.missingApiKeyModels': '請先貼上 API Key 再讀取可用模型',
  'ai.errors.noModelsReturned': '此服務未回傳可用模型清單，請直接手動輸入模型名稱',
  'ai.errors.streamStall': '串流讀取逾時',
  'ai.errors.apiError': 'AI 服務回傳錯誤：{detail}',
  'ai.errors.invalidJson': 'AI 伺服器回傳的 JSON 格式異常，請檢查 API 位址或中轉站狀態。',
  'ai.errors.invalidStream': 'AI 伺服器未回傳有效串流內容，請檢查 API 位址或服務商相容性。',
  'ai.errors.sseError': 'AI 服務串流錯誤：{detail}',
  'ai.errors.notConfigured': '尚未設定 AI 連接，請先切換到上方「設定」填入 API 資訊。',
  'ai.errors.sendInsecureHttp': '安全保護：為防止 API Key 明文外洩，已拒絕透過非本機 HTTP 連線，請將 API 位址改為 HTTPS。',
  'ai.errors.sendInvalidKey': 'API Key 包含無效的空白、換行或全形／非 ASCII 字元，請前往設定重新貼上。',
  'ai.errors.sendDecryptFailed': '已儲存的 API Key 目前無法解密，請前往「設定」點選重新加密或重新貼上金鑰。',
  'ai.errors.sendMissingKey': '尚未填寫 API Key，請先前往「設定」輸入金鑰（或切換本機 Ollama）。',
  'ai.errors.toolArgsNotObject': '工具參數格式無效（必須為 JSON 物件），已取消執行',
  'ai.errors.toolArgsInvalidJson': '工具參數 JSON 格式損毀，已取消執行',
  'ai.errors.toolArgsSkippedLabel': '工具參數無效（已略過）',
  'ai.errors.toolInjectionBlocked': '安全保護：僅允許開啟白名單網站，或使用者於訊息中明確提及的 HTTPS 網址。',
  'ai.errors.toolInjectionBlockedLabel': '已攔截未授權外部網址',
  'ai.errors.confirmPendingFallback': '待確認操作',
  'ai.errors.timeout60s': '連線逾時（60 秒內未收到伺服器回應），請檢查網路狀態、代理／VPN 或服務商狀態。',
  'ai.errors.stall40s': '串流傳輸停滯逾時（超過 40 秒未收到新內容），請稍後重試。',
  'assistantTools.errPermissionDenied': '使用者已在權限設定關閉此類操作',
  'assistantTools.labelPermissionSkipped': '已依權限設定略過',
  'common.listSep': '、',
};

const AI_EXTRA_ERRORS_BY_LOCALE = {
  'zh-HK': {
    'ai.errors.saveDiskFailed': '儲存 AI 設定失敗（無法寫入磁碟）：{detail}',
    'ai.errors.redirectBlocked': '安全保護：已阻擋不安全的重新導向（禁止 HTTPS 降級、跨往私網或過多跳轉）。',
    'ai.errors.responseTooLarge': 'AI 伺服器回應內容過大（超過 2 MB 上限），已中止讀取。',
    'ai.errors.streamTooLong': 'AI 串流總時間超過 5 分鐘上限，已自動中止。',
    'ai.errors.streamTooLarge': 'AI 串流回覆內容超過 512 KB 上限，已自動中止。',
  },
  'zh-CN': {
    'ai.errors.saveDiskFailed': '保存 AI 设置失败（无法写入磁盘）：{detail}',
    'ai.errors.redirectBlocked': '安全保护：已拦截不安全的重定向（禁止 HTTPS 降级、跳转到内网或过多跳转）。',
    'ai.errors.responseTooLarge': 'AI 服务器返回内容过大（超过 2 MB 上限），已中止读取。',
    'ai.errors.streamTooLong': 'AI 流式响应总时长超过 5 分钟上限，已自动中止。',
    'ai.errors.streamTooLarge': 'AI 流式回复内容超过 512 KB 上限，已自动中止。',
  },
  en: {
    'ai.errors.saveDiskFailed': 'Failed to save AI settings to disk: {detail}',
    'ai.errors.redirectBlocked': 'Security protection: blocked unsafe HTTP redirect (HTTPS downgrade, private network target, or too many redirects).',
    'ai.errors.responseTooLarge': 'AI server response exceeded the 2 MB size limit and was aborted.',
    'ai.errors.streamTooLong': 'AI stream exceeded the 5-minute maximum duration and was aborted.',
    'ai.errors.streamTooLarge': 'AI stream output exceeded the 512 KB size limit and was aborted.',
  },
};

const TOOL_DEFINITIONS_BY_LOCALE = {
  'zh-HK': [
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
        description: '調整電腦系統音量（調大、調小、靜音切換）。',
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
        name: 'stop_pomodoro',
        description: '結束並停止目前正在倒數中的桌寵番茄鐘。',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'list_reminders',
        description: '查詢目前所有排程中的本機倒數提醒清單與剩餘時間。',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'cancel_reminders',
        description: '取消並清空所有進行中的本機倒數提醒。',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'open_website_or_app',
        description: '請求開啟常用網站（如 B站、YouTube、YouTube Music、Google、Google 翻譯、Gmail、GitHub、百度、維基百科、Spotify、Notion）、網頁搜尋，或常用 Windows 程式（記事本、計算機、小畫家、檔案總管、系統設定、工作管理員）。會先彈出安全確認卡由使用者點擊確認後才執行。',
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string', description: '網站名稱、網址或程式名稱（如 B站、YouTube、Google 翻譯、Gmail、記事本、計算機）' },
            searchQuery: { type: 'string', description: '若使用者想搜尋關鍵字，填寫搜尋字詞' },
          },
        },
      },
    },
  ],
  'zh-CN': [
    {
      type: 'function',
      function: {
        name: 'start_pomodoro',
        description: '启动桌宠头顶的番茄钟专注倒计时或短休息倒计时。',
        parameters: {
          type: 'object',
          properties: {
            minutes: { type: 'number', description: '倒计时分钟数（专注建议 25 或 45，休息建议 5）' },
            mode: { type: 'string', enum: ['focus', 'break'], description: 'focus=专注，break=短休息' },
          },
          required: ['minutes'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'control_music',
        description: '控制当前电脑正在播放的音乐（暂停／继续、下一首、上一首）。',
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
        description: '帮用户新增一条事项到桌宠的快速待办清单。',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '待办事项内容（最多 100 字）' },
          },
          required: ['text'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'control_pet',
        description: '切换桌宠姿势（坐下／站立）、调整大小（小／中／大）或切换外观主题（明亮 ios-light／黑暗 ios-dark／系统推荐 warm-editorial／自定义色彩 custom）。',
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
        description: '调整电脑系统音量（调大、调小、静音切换）。',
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
        description: '查询当前电脑的 CPU 使用率、内存使用率、正在播放的音乐与待办事项数量。',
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
        description: '设置一个本地倒计时提醒（时间到桌宠会跳出来提醒用户）。',
        parameters: {
          type: 'object',
          properties: {
            seconds: { type: 'number', description: '倒计时秒数（最少 5 秒，最多 43200 秒）' },
            message: { type: 'string', description: '提醒内容（例如：喝水、开会、关火）' },
          },
          required: ['seconds', 'message'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'stop_pomodoro',
        description: '结束并停止当前正在倒计时中的桌宠番茄钟。',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'list_reminders',
        description: '查询当前所有排程中的本地倒计时提醒列表与剩余时间。',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'cancel_reminders',
        description: '取消并清空所有进行中的本地倒计时提醒。',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'open_website_or_app',
        description: '请求打开常用网站（如 B站、YouTube、YouTube Music、Google、Google 翻译、Gmail、GitHub、百度、维基百科、Spotify、Notion）、网页搜索，或常用 Windows 程序（记事本、计算器、画图、资源管理器、系统设置、任务管理器）。会先弹出安全确认卡由用户点击确认后才执行。',
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string', description: '网站名称、网址或程序名称（如 B站、YouTube、Google 翻译、Gmail、记事本、计算器）' },
            searchQuery: { type: 'string', description: '如果用户想搜索关键词，填写搜索词' },
          },
        },
      },
    },
  ],
  en: [
    {
      type: 'function',
      function: {
        name: 'start_pomodoro',
        description: 'Start a Pomodoro focus countdown or short break timer above the desktop pet.',
        parameters: {
          type: 'object',
          properties: {
            minutes: { type: 'number', description: 'Countdown duration in minutes (25 or 45 recommended for focus, 5 for break).' },
            mode: { type: 'string', enum: ['focus', 'break'], description: 'Timer mode: focus or break.' },
          },
          required: ['minutes'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'control_music',
        description: 'Control current media playback on the computer (toggle play/pause, next track, previous track).',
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
        description: 'Add a new item to the desktop pet quick todo list.',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'Todo item text (max 100 characters).' },
          },
          required: ['text'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'control_pet',
        description: 'Change pet posture (sitting/standing), resize pet (small/medium/large), or switch UI theme (ios-light, ios-dark, warm-editorial, custom).',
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
        description: 'Adjust the computer system volume (up, down, or toggle mute).',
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
        description: 'Query current CPU usage, RAM usage, currently playing music, and open todo count.',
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
        description: 'Schedule a local countdown reminder that pops up when the timer finishes.',
        parameters: {
          type: 'object',
          properties: {
            seconds: { type: 'number', description: 'Countdown seconds (minimum 5, maximum 43200).' },
            message: { type: 'string', description: 'Reminder message (e.g., drink water, meeting, turn off stove).' },
          },
          required: ['seconds', 'message'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'stop_pomodoro',
        description: 'Stop and cancel the currently running Pomodoro timer.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'list_reminders',
        description: 'List all currently scheduled local countdown reminders and their remaining time.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'cancel_reminders',
        description: 'Cancel and clear all active local countdown reminders.',
        parameters: {
          type: 'object',
          properties: {},
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'open_website_or_app',
        description: 'Request opening a popular allowlisted website (Bilibili, YouTube, YouTube Music, Google, Google Translate, Gmail, GitHub, Baidu, Wikipedia, Spotify, Notion), performing a web search, or launching a safe Windows app (Notepad, Calculator, Paint, File Explorer, Settings, Task Manager). Always shows a user confirmation card before running.',
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string', description: 'Website name, HTTPS URL, or app name (e.g., YouTube, Google Translate, Gmail, GitHub, Notepad, Calculator).' },
            searchQuery: { type: 'string', description: 'Search keywords if the user wants to run a web search.' },
          },
        },
      },
    },
  ],
};

function getToolDefinitions(locale) {
  const loc = normalizePresetLocale(locale);
  return TOOL_DEFINITIONS_BY_LOCALE[loc] || TOOL_DEFINITIONS_BY_LOCALE['zh-HK'];
}

function extractUserMentionedHosts(userText) {
  const hosts = new Set();
  const text = String(userText || '');
  if (!text) return hosts;

  const addHost = (rawHost) => {
    const h = String(rawHost || '').trim().toLowerCase().replace(/\.+$/, '');
    if (!h || isPrivateOrReservedHost(h)) return;
    hosts.add(h);
    if (h.startsWith('www.') && h.slice(4).includes('.')) {
      hosts.add(h.slice(4));
    }
  };

  // 1. Explicit http(s):// URLs (blanked out afterwards so query/path params never leak as bare domains)
  const explicitUrlRe = /https?:\/\/[^\s<>"'()[\]{}，。！？、；：（）「」『』【】]+/gi;
  const remaining = text.replace(explicitUrlRe, (match) => {
    const cleaned = match.replace(/[.,;:!?'"`]+$/, '');
    try {
      const u = new URL(cleaned);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        addHost(u.hostname);
      }
    } catch (_) {}
    return ' ';
  });

  // 2. Strictly boundary-anchored bare domain names (excluding file extensions & substrings)
  const bareDomainRe =
    /(?<![a-zA-Z0-9._\-/@\\])([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+)(?![a-zA-Z0-9._\-@])/g;
  let m;
  while ((m = bareDomainRe.exec(remaining)) !== null) {
    const candidate = m[1].toLowerCase();
    const labels = candidate.split('.');
    const tld = labels[labels.length - 1];
    if (!BARE_DOMAIN_TLDS.has(tld)) continue;
    if (
      labels.length === 2 &&
      FILENAME_STEM_BLOCKLIST.has(labels[0]) &&
      (tld === 'dev' || tld === 'app' || tld === 'me' || tld === 'ai' || tld === 'io' || tld === 'co')
    ) {
      continue;
    }
    addHost(candidate);
  }

  return hosts;
}

const TOOL_TIER_MAP = {
  get_system_status: 'context',
  list_reminders: 'context',
  start_pomodoro: 'interactive',
  stop_pomodoro: 'interactive',
  control_music: 'interactive',
  add_todo: 'interactive',
  control_pet: 'interactive',
  set_reminder: 'interactive',
  cancel_reminders: 'interactive',
  control_volume: 'system',
  open_website_or_app: 'system',
};

function parseSafeHttpUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u || /[\x00-\x1f\x7f\s]/.test(u)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) {
    if (!/^https?:\/\//i.test(u)) return null;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^localhost:\d/i.test(u) && !/^127\./.test(u) && !/^\[::1\]:\d/i.test(u)) {
    return null;
  } else {
    u = 'https://' + u;
  }
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!h) return false;
  if (h === 'localhost' || h === '::1') return true;
  const m = h.match(/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    return m.slice(1).every((x) => Number(x) >= 0 && Number(x) <= 255);
  }
  if (h.includes(':')) {
    const w = parseIpv6Hextets(h);
    if (!w) return false;
    const isMappedV4 =
      w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0xffff;
    if (isMappedV4 && (w[6] >> 8) === 127) return true;
  }
  return false;
}

function isLocalEndpoint(rawUrl) {
  const parsed = parseSafeHttpUrl(rawUrl);
  return Boolean(parsed && isLoopbackHost(parsed.hostname));
}

function isInsecureRemoteHttp(rawUrl) {
  const parsed = parseSafeHttpUrl(rawUrl);
  return Boolean(parsed && parsed.protocol === 'http:' && !isLoopbackHost(parsed.hostname));
}

function getUrlOrigin(rawUrl) {
  const parsed = parseSafeHttpUrl(rawUrl);
  return parsed ? parsed.origin.toLowerCase() : '';
}

function isValidApiKey(key) {
  return typeof key === 'string' && key.length > 0 && /^[\x21-\x7E]+$/.test(key);
}

function normalizeChatUrl(rawUrl) {
  const parsed = parseSafeHttpUrl(rawUrl);
  if (!parsed) return '';
  let pathname = (parsed.pathname || '').replace(/\/+$/, '');
  if (!/\/chat\/completions$/i.test(pathname)) {
    if (/\/(v\d+(?:beta\d*)?|openai|compatible-mode\/v\d+)$/i.test(pathname)) {
      pathname += '/chat/completions';
    } else {
      pathname += '/v1/chat/completions';
    }
  }
  parsed.pathname = pathname;
  parsed.hash = '';
  return parsed.toString();
}

function normalizeModelsUrl(rawUrl) {
  const chatUrl = normalizeChatUrl(rawUrl);
  if (!chatUrl) return '';
  try {
    const parsed = new URL(chatUrl);
    parsed.pathname = parsed.pathname.replace(/\/chat\/completions$/i, '/models');
    parsed.hash = '';
    return parsed.toString();
  } catch (_) {
    return '';
  }
}

function trimHistoryToUserStart(list, maxLen) {
  const arr = Array.isArray(list) ? list : [];
  const out = arr.length > maxLen ? arr.slice(-maxLen) : arr.slice();
  while (out.length > 0 && (!out[0] || out[0].role !== 'user')) {
    out.shift();
  }
  return out;
}

function writeFileAtomicSync(filePath, content, seq) {
  const tmpPath = `${filePath}.${process.pid}.${seq}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.renameSync(tmpPath, filePath);
    } catch (renameErr) {
      if (renameErr && (renameErr.code === 'EPERM' || renameErr.code === 'EBUSY' || renameErr.code === 'EXDEV')) {
        fs.writeFileSync(filePath, content, { encoding: 'utf8', mode: 0o600 });
      } else {
        throw renameErr;
      }
    }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {}
  }
}

function redactAiErrorDetail(raw, secretKey = '') {
  const extraSecrets = secretKey ? [secretKey] : [];
  return sanitizeDiagText(String(raw == null ? '' : raw), { extraSecrets });
}

function diagnoseHttpError(status, bodyText, tr, secretKey = '') {
  const translate =
    typeof tr === 'function'
      ? tr
      : (key, vars) => interpolate(AI_FALLBACK_ERRORS[key] || key, vars);
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText);
    detail =
      (parsed && parsed.error && (parsed.error.message || parsed.error.code)) ||
      (parsed && parsed.message) ||
      '';
  } catch (_) {}

  if (status === 401) return translate('ai.errors.http401');
  if (status === 402) return translate('ai.errors.http402');
  if (status === 403) return translate('ai.errors.http403');
  if (status === 404) return translate('ai.errors.http404');
  if (status === 429) return translate('ai.errors.http429');
  if (status >= 500) return translate('ai.errors.http5xx', { status });
  if (detail) {
    return translate('ai.errors.httpOtherWithDetail', {
      status,
      detail: redactAiErrorDetail(detail, secretKey).slice(0, 120),
    });
  }
  return translate('ai.errors.httpOther', { status });
}

function diagnoseNetworkError(err, tr, secretKey = '') {
  if (err && err.isAiError && err.message) {
    return redactAiErrorDetail(err.message, secretKey);
  }
  const translate =
    typeof tr === 'function'
      ? tr
      : (key, vars) => interpolate(AI_FALLBACK_ERRORS[key] || key, vars);
  const msg = String((err && err.message) || err || '');
  if (/abort|timeout/i.test(msg)) {
    return translate('ai.errors.netTimeout');
  }
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/i.test(msg)) {
    return translate('ai.errors.netConnRefused');
  }
  if (/ENOTFOUND|ERR_NAME_NOT_RESOLVED/i.test(msg)) {
    return translate('ai.errors.netNotFound');
  }
  return translate('ai.errors.netGeneric', { detail: redactAiErrorDetail(msg, secretKey).slice(0, 120) });
}

function extractLeadingEmotion(text) {
  const m = String(text || '').match(/^\s*\[(happy|shy|pout|sit|stand|bounce)\]\s*/i);
  if (!m) return { emotion: null, cleaned: text };
  return {
    emotion: m[1].toLowerCase(),
    cleaned: String(text).slice(m[0].length),
  };
}

// DeepSeek DSML raw tool-call tag parser & sanitizer (handles <｜DSML｜function_calls>, <||DSML||calls>, etc.)
const DSML_OPEN_PREFIX = '<\\s*[|\\uFF5C\\u2502\\u2223\\s]*[|\\uFF5C\\u2502\\u2223]\\s*DSML\\s*[|\\uFF5C\\u2502\\u2223][|\\uFF5C\\u2502\\u2223\\s]*';
const DSML_CLOSE_PREFIX = '<\\s*\\/\\s*[|\\uFF5C\\u2502\\u2223\\s]*[|\\uFF5C\\u2502\\u2223]\\s*DSML\\s*[|\\uFF5C\\u2502\\u2223][|\\uFF5C\\u2502\\u2223\\s]*';
const DSML_COMPLETE_CALLS_RE = new RegExp(
  `${DSML_OPEN_PREFIX}(?:function_)?calls\\s*>[\\s\\S]*?${DSML_CLOSE_PREFIX}(?:function_)?calls\\s*>`,
  'gi'
);
const DSML_COMPLETE_INVOKE_RE = new RegExp(
  `${DSML_OPEN_PREFIX}invoke\\b[\\s\\S]*?${DSML_CLOSE_PREFIX}invoke\\s*>`,
  'gi'
);
const DSML_UNCLOSED_TAIL_RE = new RegExp(
  `<\\s*\\/?\\s*[|\\uFF5C\\u2502\\u2223\\s]*[|\\uFF5C\\u2502\\u2223]\\s*DSML\\b[\\s\\S]*$`,
  'i'
);
const DSML_PARTIAL_STREAM_TAIL_RE = /<\s*\/?\s*(?:[|\uFF5C\u2502\u2223]\s*){1,3}(?:D(?:S(?:M(?:L)?)?)?)?$/i;

function parseDsmlToolCalls(rawText) {
  const raw = String(rawText || '');
  if (!raw || !/[|\uFF5C\u2502\u2223]\s*DSML\s*[|\uFF5C\u2502\u2223]/i.test(raw)) return [];
  // Ignore DSML snippets quoted inside fenced markdown code blocks
  const text = raw.replace(/(```|~~~)[\s\S]*?\1/g, ' ');
  if (!/[|\uFF5C\u2502\u2223]\s*DSML\s*[|\uFF5C\u2502\u2223]/i.test(text)) return [];

  const invokeRe = new RegExp(
    `${DSML_OPEN_PREFIX}invoke\\s+name\\s*=\\s*["']([^"']+)["'][^>]*>([\\s\\S]*?)${DSML_CLOSE_PREFIX}invoke\\s*>`,
    'gi'
  );
  const paramRe = new RegExp(
    `${DSML_OPEN_PREFIX}parameter\\s+name\\s*=\\s*["']([^"']+)["']([^>]*)>([\\s\\S]*?)${DSML_CLOSE_PREFIX}parameter\\s*>`,
    'gi'
  );

  const calls = [];
  let invMatch;
  while ((invMatch = invokeRe.exec(text)) !== null) {
    const fnName = String(invMatch[1] || '').trim();
    if (!fnName) continue;
    const invBody = invMatch[2] || '';
    const argsObj = Object.create(null);
    paramRe.lastIndex = 0;
    let pMatch;
    while ((pMatch = paramRe.exec(invBody)) !== null) {
      const pName = String(pMatch[1] || '').trim();
      if (!pName || UNSAFE_KEYS.has(pName)) continue;
      const pAttrs = pMatch[2] || '';
      const rawVal = String(pMatch[3] || '').trim();
      if (/\bstring\s*=\s*["']false["']/i.test(pAttrs)) {
        try {
          argsObj[pName] = JSON.parse(rawVal);
        } catch (_) {
          argsObj[pName] = rawVal;
        }
      } else {
        argsObj[pName] = rawVal;
      }
    }
    calls.push({
      id: `call_dsml_${calls.length}_${Date.now()}`,
      type: 'function',
      function: {
        name: fnName,
        arguments: JSON.stringify(argsObj),
      },
    });
  }
  return calls;
}

function stripDsmlMarkup(rawText, options = {}) {
  let s = String(rawText || '');
  if (!s) return '';
  s = s.replace(DSML_COMPLETE_CALLS_RE, '');
  s = s.replace(DSML_COMPLETE_INVOKE_RE, '');
  s = s.replace(DSML_UNCLOSED_TAIL_RE, '');
  if (options && options.streaming) {
    s = s.replace(DSML_PARTIAL_STREAM_TAIL_RE, '');
  }
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

class AiService {
  constructor(configDir, options = {}) {
    this.configPath = path.join(configDir, 'ai_config.json');
    this.i18n = options && options.i18n ? options.i18n : null;
    this._t = typeof (options && options.t) === 'function' ? options.t : null;
    this._getLocale = typeof (options && options.getLocale) === 'function' ? options.getLocale : null;
    this.config = this.getDefaultConfig();
    this.apiKeyPlain = '';
    this.rawApiKeyEnc = '';
    this.rawApiKeyMode = '';
    this.encryptionAvailable = false;
    this.keyStorageState = 'none'; // 'none' | 'dpapi' | 'session_only' | 'legacy_b64' | 'decrypt_failed'
    this.history = []; // [{ role: 'user'|'assistant', content: string }]
    this.activeAbort = null;
    this.activeRequestToken = 0;
    this.persistQueue = Promise.resolve();
    this.writeSeq = 0;
    this.readyPromise = this.initAsync();
  }

  getLocale(overrideLocale) {
    if (overrideLocale) return normalizePresetLocale(overrideLocale);
    if (this._getLocale) return normalizePresetLocale(this._getLocale());
    if (this.i18n && typeof this.i18n.getLocale === 'function') {
      return normalizePresetLocale(this.i18n.getLocale());
    }
    return 'zh-HK';
  }

  tr(key, vars, fallback) {
    const fn = this._t || (this.i18n && typeof this.i18n.t === 'function' ? (k, v) => this.i18n.t(k, v) : null);
    if (fn) {
      const val = fn(key, vars);
      if (typeof val === 'string' && val && val !== key) return val;
    }
    const loc = this.getLocale();
    const extraTable = AI_EXTRA_ERRORS_BY_LOCALE[loc] || AI_EXTRA_ERRORS_BY_LOCALE['zh-HK'];
    const localizedExtra = extraTable && extraTable[key];
    return interpolate(fallback || localizedExtra || AI_FALLBACK_ERRORS[key] || key, vars);
  }

  getPromptText(field, locale, vars) {
    const loc = normalizePresetLocale(locale || this.getLocale());
    const activeLoc = this.getLocale();
    if (loc === activeLoc) {
      const key = `ai.prompt.${field}`;
      const fn = this._t || (this.i18n && typeof this.i18n.t === 'function' ? (k, v) => this.i18n.t(k, v) : null);
      if (fn) {
        const val = fn(key, vars);
        if (typeof val === 'string' && val && val !== key) return val;
      }
    }
    const table = AI_PROMPT_BY_LOCALE[loc] || AI_PROMPT_BY_LOCALE['zh-HK'];
    return interpolate(table[field] || AI_PROMPT_BY_LOCALE['zh-HK'][field] || '', vars);
  }

  _enqueueConfigOp(fn) {
    const run = this.persistQueue.then(fn, fn);
    this.persistQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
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
      useCharPersona: true,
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

  getEnabledToolDefinitions(locale) {
    return getToolDefinitions(locale || this.getLocale()).filter(
      (def) => def && def.function && this.isToolAllowed(def.function.name)
    );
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
    if (!enc) return { plain: '', shouldReEncrypt: false, failed: false };
    try {
      const buf = Buffer.from(String(enc), 'base64');
      if (mode === 'dpapi') {
        if (!this.encryptionAvailable || !safeStorage) {
          return { plain: '', shouldReEncrypt: false, failed: true };
        }
        const dec =
          typeof safeStorage.decryptStringAsync === 'function'
            ? await safeStorage.decryptStringAsync(buf)
            : safeStorage.decryptString(buf);
        if (typeof dec === 'string' && dec.length > 0) {
          return { plain: dec, shouldReEncrypt: false, failed: false };
        }
        if (dec && typeof dec.result === 'string' && dec.result.length > 0) {
          return { plain: dec.result, shouldReEncrypt: Boolean(dec.shouldReEncrypt), failed: false };
        }
        return { plain: '', shouldReEncrypt: false, failed: true };
      }
      if (mode === 'b64') {
        const plain = buf.toString('utf8');
        return { plain, shouldReEncrypt: true, failed: !plain };
      }
    } catch (_) {
      return { plain: '', shouldReEncrypt: false, failed: true };
    }
    return { plain: '', shouldReEncrypt: false, failed: true };
  }

  async persistConfigToDisk() {
    let apiKeyEnc = '';
    let apiKeyMode = 'none';
    let nextRawEnc = this.rawApiKeyEnc;
    let nextRawMode = this.rawApiKeyMode;
    let nextStorageState = 'none';
    if (this.apiKeyPlain) {
      const sealed = await this.encryptKey(this.apiKeyPlain);
      nextRawEnc = '';
      nextRawMode = '';
      nextStorageState = sealed.mode;
      apiKeyEnc = sealed.enc;
      apiKeyMode = sealed.mode;
    } else if (this.rawApiKeyEnc) {
      // Preserve undecryptable DPAPI ciphertext so editing unrelated settings never wipes a valid key!
      nextStorageState = 'decrypt_failed';
      apiKeyEnc = this.rawApiKeyEnc;
      apiKeyMode = this.rawApiKeyMode || 'dpapi';
    } else {
      nextRawEnc = '';
      nextRawMode = '';
      nextStorageState = 'none';
      apiKeyEnc = '';
      apiKeyMode = 'none';
    }
    const payload = {
      ...this.config,
      apiKeyEnc,
      apiKeyMode,
    };
    writeFileAtomicSync(this.configPath, JSON.stringify(payload, null, 2), ++this.writeSeq);
    // Commit in-memory storage state ONLY after atomic disk write succeeded
    this.rawApiKeyEnc = nextRawEnc;
    this.rawApiKeyMode = nextRawMode;
    this.keyStorageState = nextStorageState;
    return { enc: apiKeyEnc, mode: apiKeyMode };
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
        useCharPersona: typeof raw.useCharPersona === 'boolean' ? raw.useCharPersona : true,
        allowContext: typeof raw.allowContext === 'boolean' ? raw.allowContext : true,
        allowTools: typeof raw.allowTools === 'boolean' ? raw.allowTools : true,
        allowSystemTools: typeof raw.allowSystemTools === 'boolean' ? raw.allowSystemTools : true,
      };
      const storedMode = raw.apiKeyMode || 'dpapi';
      const storedEnc = typeof raw.apiKeyEnc === 'string' ? raw.apiKeyEnc.trim() : '';
      const { plain, shouldReEncrypt, failed } = await this.decryptKey(storedEnc, storedMode);
      this.apiKeyPlain = plain;
      if (!this.apiKeyPlain) {
        if (storedEnc && failed) {
          this.rawApiKeyEnc = storedEnc;
          this.rawApiKeyMode = storedMode;
          this.keyStorageState = 'decrypt_failed';
          console.warn('[ChibiPet AI] Failed to decrypt stored API key; preserving ciphertext on disk.');
        } else {
          this.rawApiKeyEnc = '';
          this.rawApiKeyMode = '';
          this.keyStorageState = 'none';
        }
      } else if (storedMode === 'b64') {
        this.rawApiKeyEnc = '';
        this.rawApiKeyMode = '';
        this.keyStorageState = 'legacy_b64';
        if (this.encryptionAvailable) {
          // Auto-upgrade legacy Base64 key to true Windows DPAPI system encryption!
          try {
            await this._enqueueConfigOp(() => this.persistConfigToDisk());
          } catch (upgradeErr) {
            console.warn('[ChibiPet AI] Legacy key auto-upgrade failed:', upgradeErr.message);
          }
        }
      } else if (shouldReEncrypt && this.encryptionAvailable) {
        this.rawApiKeyEnc = '';
        this.rawApiKeyMode = '';
        this.keyStorageState = storedMode === 'dpapi' ? 'dpapi' : 'session_only';
        try {
          await this._enqueueConfigOp(() => this.persistConfigToDisk());
        } catch (reencErr) {
          console.warn('[ChibiPet AI] Key re-encryption failed on load:', reencErr.message);
        }
      } else {
        this.rawApiKeyEnc = '';
        this.rawApiKeyMode = '';
        this.keyStorageState = storedMode === 'dpapi' ? 'dpapi' : 'session_only';
      }
    } catch (err) {
      console.warn('[ChibiPet AI] Failed to load ai_config.json:', err.message);
    }
  }

  async reencryptKey() {
    await this.readyPromise;
    return this._enqueueConfigOp(async () => {
      await this.refreshEncryptionAvailability();
      // If previously failed to decrypt DPAPI ciphertext, attempt recovery first
      if (!this.apiKeyPlain && this.rawApiKeyEnc) {
        const dec = await this.decryptKey(this.rawApiKeyEnc, this.rawApiKeyMode || 'dpapi');
        if (dec.plain) {
          this.apiKeyPlain = dec.plain;
          this.rawApiKeyEnc = '';
          this.rawApiKeyMode = '';
        } else {
          return {
            ok: false,
            error: this.tr('ai.errors.reencryptDecryptFailed'),
            config: this.getPublicConfig(),
          };
        }
      }
      if (!this.apiKeyPlain) {
        return { ok: false, error: this.tr('ai.errors.reencryptNoKey'), config: this.getPublicConfig() };
      }
      if (!this.encryptionAvailable) {
        return {
          ok: false,
          error: this.tr('ai.errors.reencryptUnavailable'),
          config: this.getPublicConfig(),
        };
      }
      try {
        await this.persistConfigToDisk();
        return { ok: true, config: this.getPublicConfig() };
      } catch (err) {
        return { ok: false, error: err.message || this.tr('ai.errors.reencryptFailed'), config: this.getPublicConfig() };
      }
    });
  }

  async saveConfig(next) {
    await this.readyPromise;
    if (!next || typeof next !== 'object') return this.getPublicConfig();
    return this._enqueueConfigOp(async () => {
      const provider = PROVIDER_PRESETS[next.provider] ? next.provider : this.config.provider;
      const baseUrl = typeof next.baseUrl === 'string' ? next.baseUrl.trim().slice(0, 300) : this.config.baseUrl;
      const model = typeof next.model === 'string' ? next.model.trim().slice(0, 120) : this.config.model;
      const persona =
        typeof next.persona === 'string' ? next.persona.slice(0, MAX_PERSONA_LEN) : this.config.persona;
      const personaPreset =
        typeof next.personaPreset === 'string' &&
        (PERSONA_PRESETS[next.personaPreset] || next.personaPreset === 'custom')
          ? next.personaPreset
          : this.config.personaPreset;
      const useCharPersona =
        typeof next.useCharPersona === 'boolean' ? next.useCharPersona : this.config.useCharPersona;
      const allowContext = typeof next.allowContext === 'boolean' ? next.allowContext : this.config.allowContext;
      const allowTools = typeof next.allowTools === 'boolean' ? next.allowTools : this.config.allowTools;
      const allowSystemTools =
        typeof next.allowSystemTools === 'boolean' ? next.allowSystemTools : this.config.allowSystemTools;

      const prevConfig = { ...this.config };
      const prevApiKeyPlain = this.apiKeyPlain;
      const prevRawApiKeyEnc = this.rawApiKeyEnc;
      const prevRawApiKeyMode = this.rawApiKeyMode;
      const prevKeyStorageState = this.keyStorageState;

      const prevProvider = this.config.provider;
      const prevOrigin = getUrlOrigin(this.config.baseUrl);
      const nextOrigin = getUrlOrigin(baseUrl);
      const endpointChanged = provider !== prevProvider || nextOrigin !== prevOrigin;

      if (next.clearApiKey === true) {
        this.apiKeyPlain = '';
        this.rawApiKeyEnc = '';
        this.rawApiKeyMode = '';
        this.keyStorageState = 'none';
      } else if (typeof next.apiKey === 'string' && next.apiKey !== '__KEEP_EXISTING__' && next.apiKey.trim() !== '') {
        const trimmedKey = next.apiKey.trim();
        if (!isValidApiKey(trimmedKey)) {
          throw new Error(this.tr('ai.errors.invalidApiKeySave'));
        }
        if (!this.encryptionAvailable) {
          await this.refreshEncryptionAvailability();
        }
        this.apiKeyPlain = trimmedKey;
        this.rawApiKeyEnc = '';
        this.rawApiKeyMode = '';
      } else if (endpointChanged) {
        // SECURITY: Never carry over the previous provider/origin's API key to a different provider or Base URL!
        this.apiKeyPlain = '';
        this.rawApiKeyEnc = '';
        this.rawApiKeyMode = '';
        this.keyStorageState = 'none';
      }

      this.config = {
        provider,
        baseUrl,
        model,
        personaPreset,
        persona,
        useCharPersona,
        allowContext,
        allowTools,
        allowSystemTools,
      };

      try {
        await this.persistConfigToDisk();
      } catch (err) {
        this.config = prevConfig;
        this.apiKeyPlain = prevApiKeyPlain;
        this.rawApiKeyEnc = prevRawApiKeyEnc;
        this.rawApiKeyMode = prevRawApiKeyMode;
        this.keyStorageState = prevKeyStorageState;
        console.warn('[ChibiPet AI] Failed to save ai_config.json:', err.message);
        throw new Error(
          this.tr('ai.errors.saveDiskFailed', {
            detail: String((err && err.message) || err || '').slice(0, 120),
          })
        );
      }
      return this.getPublicConfig();
    });
  }

  getMaskedKey() {
    if (!this.apiKeyPlain) return '';
    if (this.apiKeyPlain.length <= 8) return '••••••••';
    return `${this.apiKeyPlain.slice(0, 4)}••••••••••••${this.apiKeyPlain.slice(-4)}`;
  }

  isConfigured() {
    const endpoint = normalizeChatUrl(this.config.baseUrl);
    const model = String(this.config.model || '').trim();
    if (!endpoint || !model) return false;
    const preset = PROVIDER_PRESETS[this.config.provider];
    const isLocal = isLocalEndpoint(endpoint);
    if (this.apiKeyPlain) {
      if (isInsecureRemoteHttp(endpoint)) return false;
      if (!isValidApiKey(this.apiKeyPlain)) return false;
      return true;
    }
    return Boolean((preset && !preset.needsKey) || isLocal);
  }

  getPublicConfig() {
    return {
      ...this.config,
      hasApiKey: Boolean(this.apiKeyPlain),
      hasStoredEncryptedKey: Boolean(this.apiKeyPlain || this.rawApiKeyEnc),
      isConfigured: this.isConfigured(),
      maskedApiKey: this.getMaskedKey(),
      keyStorageState: this.keyStorageState,
    };
  }

  clearHistory() {
    this.activeRequestToken += 1;
    this.abortActive();
    this.history = [];
  }

  abortActive() {
    this.activeRequestToken += 1;
    if (this.activeAbort) {
      if (!this.activeAbort._abortReason) {
        this.activeAbort._abortReason = 'user';
      }
      try {
        this.activeAbort.abort();
      } catch (_) {}
      this.activeAbort = null;
    }
  }

  resolveDraftApiKey(draftCfg, provider, baseUrl, endpoint) {
    const preset = PROVIDER_PRESETS[provider];
    const isLocal = isLocalEndpoint(endpoint);
    const needsKey = (!preset || preset.needsKey) && !isLocal;

    if (draftCfg && draftCfg.clearApiKey === true) {
      return { apiKey: '', error: needsKey ? this.tr('ai.errors.draftKeyCleared') : '' };
    }

    if (draftCfg && typeof draftCfg.apiKey === 'string' && draftCfg.apiKey !== '__KEEP_EXISTING__' && draftCfg.apiKey.trim() !== '') {
      const explicitKey = draftCfg.apiKey.trim();
      if (!isValidApiKey(explicitKey)) {
        return { apiKey: '', error: this.tr('ai.errors.draftKeyInvalid') };
      }
      if (isInsecureRemoteHttp(endpoint)) {
        return { apiKey: '', error: this.tr('ai.errors.draftInsecureHttp') };
      }
      return { apiKey: explicitKey, error: '' };
    }

    // No explicit key in draft: check if reusing stored key is safe
    if (!this.apiKeyPlain) {
      if (this.keyStorageState === 'decrypt_failed' && needsKey) {
        return { apiKey: '', error: this.tr('ai.errors.draftDecryptFailed') };
      }
      return { apiKey: '', error: '' };
    }

    const savedOrigin = getUrlOrigin(this.config.baseUrl);
    const targetOrigin = getUrlOrigin(baseUrl);
    const sameEndpoint = provider === this.config.provider && Boolean(savedOrigin) && savedOrigin === targetOrigin;

    if (!sameEndpoint) {
      // SECURITY: Never send previously stored API key to a different provider or Base URL!
      if (!needsKey) return { apiKey: '', error: '' };
      return {
        apiKey: '',
        error: this.tr('ai.errors.draftEndpointChanged'),
      };
    }

    if (isInsecureRemoteHttp(endpoint)) {
      return {
        apiKey: '',
        error: this.tr('ai.errors.storedInsecureHttp'),
      };
    }

    if (!isValidApiKey(this.apiKeyPlain)) {
      return { apiKey: '', error: this.tr('ai.errors.storedKeyInvalid') };
    }

    return { apiKey: this.apiKeyPlain, error: '' };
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

  _makeAiError(key, vars) {
    const err = new Error(this.tr(key, vars));
    err.isAiError = true;
    return err;
  }

  async fetchSafe(url, options, signal) {
    let currentUrlObj;
    try {
      currentUrlObj = new URL(url);
    } catch (_) {
      throw this._makeAiError('ai.errors.redirectBlocked');
    }
    const startWasPrivate =
      isLoopbackHost(currentUrlObj.hostname) || isPrivateOrReservedHost(currentUrlObj.hostname);
    let currentUrl = currentUrlObj.toString();
    let currentMethod = String((options && options.method) || 'GET').toUpperCase();
    let currentHeaders = options && options.headers ? { ...options.headers } : {};
    let currentBody = options ? options.body : undefined;

    for (let hop = 0; hop <= MAX_HTTP_REDIRECTS; hop += 1) {
      const fetchOpts = {
        ...options,
        method: currentMethod,
        headers: currentHeaders,
        redirect: 'manual',
        signal,
      };
      if (currentBody === undefined) {
        delete fetchOpts.body;
      } else {
        fetchOpts.body = currentBody;
      }

      const res = await net.fetch(currentUrl, fetchOpts);
      const isRedirect =
        res.status === 301 ||
        res.status === 302 ||
        res.status === 303 ||
        res.status === 307 ||
        res.status === 308;
      if (!isRedirect) return res;

      const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : '';
      if (res.body && typeof res.body.cancel === 'function') {
        try {
          Promise.resolve(res.body.cancel()).catch(() => {});
        } catch (_) {}
      }
      if (!loc || hop >= MAX_HTTP_REDIRECTS) {
        throw this._makeAiError('ai.errors.redirectBlocked');
      }

      let nextUrlObj;
      try {
        nextUrlObj = new URL(loc, currentUrl);
      } catch (_) {
        throw this._makeAiError('ai.errors.redirectBlocked');
      }
      if (
        (nextUrlObj.protocol !== 'http:' && nextUrlObj.protocol !== 'https:') ||
        !nextUrlObj.hostname ||
        nextUrlObj.username ||
        nextUrlObj.password
      ) {
        throw this._makeAiError('ai.errors.redirectBlocked');
      }
      // Block HTTPS -> HTTP downgrade
      if (currentUrlObj.protocol === 'https:' && nextUrlObj.protocol !== 'https:') {
        throw this._makeAiError('ai.errors.redirectBlocked');
      }
      // Block redirects to non-loopback plaintext HTTP
      if (nextUrlObj.protocol === 'http:' && !isLoopbackHost(nextUrlObj.hostname)) {
        throw this._makeAiError('ai.errors.redirectBlocked');
      }
      const sameOrigin = nextUrlObj.origin.toLowerCase() === currentUrlObj.origin.toLowerCase();
      // Block public endpoints redirecting into private/loopback, and block private/loopback pivoting to different private hosts (e.g. cloud metadata)
      if (isLoopbackHost(nextUrlObj.hostname) || isPrivateOrReservedHost(nextUrlObj.hostname)) {
        if (!startWasPrivate || !sameOrigin) {
          throw this._makeAiError('ai.errors.redirectBlocked');
        }
      }

      // Block cross-origin 307/308 redirects that would forward POST prompts/screenshots to another origin
      if (!sameOrigin && (res.status === 307 || res.status === 308) && currentBody !== undefined) {
        throw this._makeAiError('ai.errors.redirectBlocked');
      }

      // Strip Authorization header on cross-origin redirect to prevent API key leakage
      if (!sameOrigin) {
        const cleanedHeaders = {};
        for (const [k, v] of Object.entries(currentHeaders)) {
          if (k.toLowerCase() === 'authorization') continue;
          cleanedHeaders[k] = v;
        }
        currentHeaders = cleanedHeaders;
      }

      if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET';
        currentBody = undefined;
        const cleanedHeaders = {};
        for (const [k, v] of Object.entries(currentHeaders)) {
          if (k.toLowerCase() === 'content-type') continue;
          cleanedHeaders[k] = v;
        }
        currentHeaders = cleanedHeaders;
      }

      currentUrlObj = nextUrlObj;
      currentUrl = nextUrlObj.toString();
    }

    throw this._makeAiError('ai.errors.redirectBlocked');
  }

  async readResponseTextLimited(res, maxBytes = MAX_HTTP_RESPONSE_BYTES) {
    const clRaw = res && res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : '';
    const cl = clRaw ? Number(clRaw) : NaN;
    if (Number.isFinite(cl) && cl > maxBytes) {
      if (res.body && typeof res.body.cancel === 'function') {
        try {
          Promise.resolve(res.body.cancel()).catch(() => {});
        } catch (_) {}
      }
      throw this._makeAiError('ai.errors.responseTooLarge');
    }

    if (res && res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let totalBytes = 0;
      let text = '';
      let done = false;
      try {
        while (true) {
          const chunkRes = await reader.read();
          if (chunkRes.done) {
            done = true;
            break;
          }
          const value = chunkRes.value;
          totalBytes += value ? value.byteLength : 0;
          if (totalBytes > maxBytes) {
            throw this._makeAiError('ai.errors.responseTooLarge');
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
        return text;
      } finally {
        if (!done) {
          try {
            Promise.resolve(reader.cancel()).catch(() => {});
          } catch (_) {}
        }
      }
    }

    const fallbackText = res && typeof res.text === 'function' ? await res.text() : '';
    if (Buffer.byteLength(String(fallbackText || ''), 'utf8') > maxBytes) {
      throw this._makeAiError('ai.errors.responseTooLarge');
    }
    return fallbackText;
  }

  async fetchWithTimeout(url, options, timeoutMs = 45000, externalController = null, onTimeout = null) {
    const ctrl = externalController || new AbortController();
    const timer = setTimeout(() => {
      if (typeof onTimeout === 'function') onTimeout();
      else if (!ctrl._abortReason) ctrl._abortReason = 'timeout';
      try {
        ctrl.abort();
      } catch (_) {}
    }, timeoutMs);
    try {
      const res = await this.fetchSafe(url, options, ctrl.signal);
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchTextWithTimeout(url, options, timeoutMs = 18000, maxBytes = MAX_HTTP_RESPONSE_BYTES) {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl._abortReason = 'timeout';
      try {
        ctrl.abort();
      } catch (_) {}
    }, timeoutMs);
    try {
      const res = await this.fetchSafe(url, options, ctrl.signal);
      const text = await this.readResponseTextLimited(res, maxBytes);
      return { res, text };
    } catch (err) {
      if (timedOut) {
        const te = new Error('timeout');
        te.code = 'ETIMEDOUT';
        throw te;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async testConnection(draftCfg = null) {
    await this.readyPromise;
    const provider = (draftCfg && PROVIDER_PRESETS[draftCfg.provider] && draftCfg.provider) || this.config.provider;
    const baseUrl = String(draftCfg && draftCfg.baseUrl !== undefined ? draftCfg.baseUrl : this.config.baseUrl).trim();
    const model = String(draftCfg && draftCfg.model !== undefined ? draftCfg.model : this.config.model).trim();

    const endpoint = normalizeChatUrl(baseUrl);
    if (!endpoint) return { ok: false, error: this.tr('ai.errors.missingBaseUrl') };
    if (!model) return { ok: false, error: this.tr('ai.errors.missingModel') };

    const keyCheck = this.resolveDraftApiKey(draftCfg, provider, baseUrl, endpoint);
    if (keyCheck.error) return { ok: false, error: keyCheck.error };
    const apiKey = keyCheck.apiKey;

    const preset = PROVIDER_PRESETS[provider];
    if ((!preset || preset.needsKey) && !apiKey && !isLocalEndpoint(endpoint)) {
      return { ok: false, error: this.tr('ai.errors.missingApiKeyTest') };
    }

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const t0 = Date.now();
    try {
      const { res, text } = await this.fetchTextWithTimeout(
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
      if (!res.ok) {
        return { ok: false, error: diagnoseHttpError(res.status, text, (k, v) => this.tr(k, v), apiKey) };
      }
      const latencyMs = Date.now() - t0;
      return { ok: true, latencyMs };
    } catch (err) {
      return { ok: false, error: diagnoseNetworkError(err, (k, v) => this.tr(k, v), apiKey) };
    }
  }

  async fetchModels(draftCfg = null) {
    await this.readyPromise;
    const provider = (draftCfg && PROVIDER_PRESETS[draftCfg.provider] && draftCfg.provider) || this.config.provider;
    const baseUrl = String(draftCfg && draftCfg.baseUrl !== undefined ? draftCfg.baseUrl : this.config.baseUrl).trim();

    const endpoint = normalizeModelsUrl(baseUrl);
    if (!endpoint) return { ok: false, error: this.tr('ai.errors.missingBaseUrlModels') };

    const keyCheck = this.resolveDraftApiKey(draftCfg, provider, baseUrl, endpoint);
    if (keyCheck.error) return { ok: false, error: keyCheck.error };
    const apiKey = keyCheck.apiKey;

    const preset = PROVIDER_PRESETS[provider];
    if ((!preset || preset.needsKey) && !apiKey && !isLocalEndpoint(endpoint)) {
      return { ok: false, error: this.tr('ai.errors.missingApiKeyModels') };
    }

    const headers = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    try {
      const { res, text } = await this.fetchTextWithTimeout(endpoint, { method: 'GET', headers }, 15000);
      if (!res.ok) return { ok: false, error: diagnoseHttpError(res.status, text, (k, v) => this.tr(k, v), apiKey) };
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (_) {
        return { ok: false, error: this.tr('ai.errors.invalidJson') };
      }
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
        return { ok: false, error: this.tr('ai.errors.noModelsReturned') };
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
      return { ok: false, error: diagnoseNetworkError(err, (k, v) => this.tr(k, v), apiKey) };
    }
  }

  buildSystemPrompt(contextInfo) {
    const locale = this.getLocale(contextInfo && contextInfo.locale);
    const localizedPersonas = getPersonaPresets(locale);
    const rawUserPersona = String(this.config.persona || '').trim();
    const matchedPresetKey = matchBuiltInPersonaPreset(rawUserPersona);
    const userPersona = !rawUserPersona
      ? localizedPersonas.lively.text
      : matchedPresetKey && localizedPersonas[matchedPresetKey]
        ? localizedPersonas[matchedPresetKey].text
        : rawUserPersona;

    const parts = [];
    const charPersona = String((contextInfo && contextInfo.charPersona) || '').trim();
    if (charPersona && this.config.useCharPersona !== false) {
      parts.push(`${this.getPromptText('charPersonaHeading', locale)}\n${charPersona}`);
      if (userPersona && userPersona !== charPersona) {
        parts.push(`${this.getPromptText('userPersonaHeading', locale)}\n${userPersona}`);
      }
    } else {
      parts.push(userPersona);
    }
    parts.push(
      `${this.getPromptText('rulesHeading', locale)}\n` +
        `${this.getPromptText('languageRule', locale)}\n` +
        `${this.getPromptText('emotionRule', locale)}`
    );
    if (this.config.allowContext && contextInfo) {
      const ctxLines = [];
      if (contextInfo.timeStr) {
        ctxLines.push(this.getPromptText('ctxTime', locale, { time: contextInfo.timeStr }));
      }
      if (contextInfo.characterName) {
        ctxLines.push(this.getPromptText('ctxCharName', locale, { name: contextInfo.characterName }));
      }
      if (contextInfo.posture) {
        const postureLabel =
          contextInfo.posture === 'sitting'
            ? this.getPromptText('postureSitting', locale)
            : this.getPromptText('postureStanding', locale);
        ctxLines.push(this.getPromptText('ctxPosture', locale, { posture: postureLabel }));
      }
      if (contextInfo.musicText) {
        ctxLines.push(this.getPromptText('ctxMusic', locale, { music: contextInfo.musicText }));
      }
      if (ctxLines.length > 0) {
        parts.push(`${this.getPromptText('ctxHeading', locale)}\n` + ctxLines.join('\n'));
      }
    }
    return parts.join('\n\n');
  }

  async callCompletionStream({
    endpoint,
    headers,
    model,
    messages,
    tools,
    toolChoice,
    signal,
    controller,
    onDelta,
    headerTimeoutMs = 60000,
    chunkTimeoutMs = 40000,
    maxStreamDurationMs = MAX_STREAM_DURATION_MS,
    maxStreamTextBytes = MAX_STREAM_TEXT_BYTES,
  }) {
    const ctrl = controller || (signal && typeof signal.abort === 'function' ? signal : new AbortController());
    const markAbort = (reason) => {
      if (!ctrl._abortReason) ctrl._abortReason = reason;
    };

    const bodyObj = {
      model,
      messages,
      stream: true,
    };
    if (Array.isArray(tools) && tools.length > 0) {
      bodyObj.tools = tools;
      bodyObj.tool_choice = toolChoice || 'auto';
    }

    const res = await this.fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
      },
      headerTimeoutMs,
      ctrl,
      () => markAbort('timeout')
    );

    const streamDeadline = Date.now() + maxStreamDurationMs;

    const readBodyWithTimeout = async (fn) => {
      const remainingTotalMs = streamDeadline - Date.now();
      if (remainingTotalMs <= 0) {
        markAbort('max_duration');
        try {
          ctrl.abort();
        } catch (_) {}
        throw this._makeAiError('ai.errors.streamTooLong');
      }
      const effectiveTimeoutMs = Math.min(chunkTimeoutMs, remainingTotalMs);
      const isDurationBound = remainingTotalMs <= chunkTimeoutMs;

      let timer = null;
      try {
        return await new Promise((resolve, reject) => {
          if (ctrl.signal.aborted) {
            const e = new Error('aborted');
            e.name = 'AbortError';
            return reject(e);
          }
          let settled = false;
          const onAbort = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            const e = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          };
          ctrl.signal.addEventListener('abort', onAbort, { once: true });
          timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            ctrl.signal.removeEventListener('abort', onAbort);
            if (isDurationBound) {
              markAbort('max_duration');
              try {
                ctrl.abort();
              } catch (_) {}
              reject(this._makeAiError('ai.errors.streamTooLong'));
              return;
            }
            markAbort('stall');
            try {
              ctrl.abort();
            } catch (_) {}
            const e = new Error(this.tr('ai.errors.streamStall'));
            e.code = 'ESTALL';
            reject(e);
          }, effectiveTimeoutMs);
          Promise.resolve()
            .then(fn)
            .then(
              (val) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                ctrl.signal.removeEventListener('abort', onAbort);
                resolve(val);
              },
              (err) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                ctrl.signal.removeEventListener('abort', onAbort);
                reject(err);
              }
            );
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    if (!res.ok) {
      const errText = await readBodyWithTimeout(() => this.readResponseTextLimited(res, MAX_HTTP_RESPONSE_BYTES)).catch(() => '');
      const err = new Error(diagnoseHttpError(res.status, errText, (k, v) => this.tr(k, v), this.apiKeyPlain));
      err.httpStatus = res.status;
      throw err;
    }

    const parseJsonCompletion = (data) => {
      if (data && data.error) {
        const em =
          typeof data.error === 'string'
            ? data.error
            : data.error.message || data.error.code || JSON.stringify(data.error);
        const safeEm = redactAiErrorDetail(em, this.apiKeyPlain).slice(0, 180);
        const err = new Error(this.tr('ai.errors.apiError', { detail: safeEm }));
        err.isSseError = true;
        throw err;
      }
      const choice = data && data.choices && data.choices[0];
      const msg = choice && choice.message ? choice.message : {};
      const content = typeof msg.content === 'string' ? msg.content : '';
      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (content && onDelta) onDelta(content);
      return { content, toolCalls };
    };

    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    // Handle non-streaming JSON fallback cleanly if relay ignored stream: true
    if (ctype.includes('application/json')) {
      const rawJson = await readBodyWithTimeout(() => this.readResponseTextLimited(res, MAX_HTTP_RESPONSE_BYTES));
      let data;
      try {
        data = JSON.parse(rawJson);
      } catch (_) {
        const err = new Error(this.tr('ai.errors.invalidJson'));
        err.isSseError = true;
        throw err;
      }
      return parseJsonCompletion(data);
    }

    if (!res.body || typeof res.body.getReader !== 'function') {
      const fallbackText =
        typeof res.text === 'function'
          ? await readBodyWithTimeout(() => this.readResponseTextLimited(res, MAX_HTTP_RESPONSE_BYTES)).catch(() => '')
          : '';
      if (fallbackText) {
        try {
          return parseJsonCompletion(JSON.parse(fallbackText));
        } catch (_) {}
      }
      const err = new Error(this.tr('ai.errors.invalidStream'));
      err.isSseError = true;
      throw err;
    }

    // Standard SSE streaming reader with resettable chunk stall timeout & total duration/size caps
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buf = '';
    let content = '';
    let streamTextBytes = 0;
    const toolMap = new Map();
    let lastToolKey = '';

    const checkTextLimit = (deltaStr) => {
      if (!deltaStr) return;
      streamTextBytes += Buffer.byteLength(deltaStr, 'utf8');
      if (streamTextBytes > maxStreamTextBytes) {
        markAbort('max_size');
        try {
          ctrl.abort();
        } catch (_) {}
        throw this._makeAiError('ai.errors.streamTooLarge');
      }
    };

    const processSseLine = (rawLine) => {
      const line = String(rawLine || '').trim();
      if (!line || !line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;

      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch (_) {
        return;
      }

      if (parsed && parsed.error) {
        const em =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error.message || parsed.error.code || JSON.stringify(parsed.error);
        const safeEm = redactAiErrorDetail(em, this.apiKeyPlain).slice(0, 180);
        const err = new Error(this.tr('ai.errors.sseError', { detail: safeEm }));
        err.isSseError = true;
        throw err;
      }

      const choice = parsed && parsed.choices && parsed.choices[0];
      const delta = choice && choice.delta;
      if (!delta) return;
      if (typeof delta.content === 'string' && delta.content) {
        checkTextLimit(delta.content);
        content += delta.content;
        if (onDelta) onDelta(content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          if (!tc || typeof tc !== 'object') continue;
          let mapKey;
          if (typeof tc.index === 'number') {
            mapKey = `idx:${tc.index}`;
          } else if (tc.id) {
            mapKey = `id:${tc.id}`;
          } else if (tc.function && !tc.function.name && tc.function.arguments && lastToolKey) {
            mapKey = lastToolKey;
          } else {
            mapKey = `seq:${toolMap.size}`;
          }
          lastToolKey = mapKey;

          let entry = toolMap.get(mapKey);
          if (!entry) {
            if (toolMap.size >= 16) continue;
            entry = {
              id: tc.id || `call_${toolMap.size}_${Date.now()}`,
              type: 'function',
              function: { name: '', arguments: '' },
            };
            toolMap.set(mapKey, entry);
          }
          if (tc.id) entry.id = tc.id;
          if (tc.function) {
            if (typeof tc.function.name === 'string' && tc.function.name) {
              checkTextLimit(tc.function.name);
              entry.function.name += tc.function.name;
            }
            if (typeof tc.function.arguments === 'string' && tc.function.arguments) {
              checkTextLimit(tc.function.arguments);
              entry.function.arguments += tc.function.arguments;
            }
          }
        }
      }
    };

    try {
      while (true) {
        const { value, done } = await readBodyWithTimeout(() => reader.read());
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        if (Buffer.byteLength(buf, 'utf8') > maxStreamTextBytes) {
          markAbort('max_size');
          try {
            ctrl.abort();
          } catch (_) {}
          throw this._makeAiError('ai.errors.streamTooLarge');
        }
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const rawLine of lines) {
          processSseLine(rawLine);
        }
      }
      // Flush any trailing bytes & final SSE line without trailing newline
      buf += decoder.decode();
      if (buf.trim()) {
        for (const rawLine of buf.split(/\r?\n/)) {
          processSseLine(rawLine);
        }
      }
    } finally {
      try {
        Promise.resolve(reader.cancel()).catch(() => {});
      } catch (_) {}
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
      onEvent({ type: 'error', message: this.tr('ai.errors.notConfigured') });
      return;
    }
    if (this.apiKeyPlain && isInsecureRemoteHttp(endpoint)) {
      onEvent({
        type: 'error',
        message: this.tr('ai.errors.sendInsecureHttp'),
      });
      return;
    }
    if (this.apiKeyPlain && !isValidApiKey(this.apiKeyPlain)) {
      onEvent({
        type: 'error',
        message: this.tr('ai.errors.sendInvalidKey'),
      });
      return;
    }
    if ((!preset || preset.needsKey) && !this.apiKeyPlain && !isLocalEndpoint(endpoint)) {
      const msg =
        this.keyStorageState === 'decrypt_failed'
          ? this.tr('ai.errors.sendDecryptFailed')
          : this.tr('ai.errors.sendMissingKey');
      onEvent({ type: 'error', message: msg });
      return;
    }

    this.abortActive();
    const myToken = ++this.activeRequestToken;
    const controller = new AbortController();
    controller._abortReason = null;
    this.activeAbort = controller;
    const safeEmit = (ev) => {
      if (myToken !== this.activeRequestToken) return;
      onEvent(ev);
    };

    const activeLocale = this.getLocale(contextInfo && contextInfo.locale);
    const userText = String(text || '').trim();
    const userContent = imageDataUrl
      ? [
          { type: 'text', text: userText || this.getPromptText('defaultImagePrompt', activeLocale) },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : userText;

    const systemPrompt = this.buildSystemPrompt(contextInfo);
    const recentHistory = trimHistoryToUserStart(this.history, 12);
    const messages = [
      { role: 'system', content: systemPrompt },
      ...recentHistory,
      { role: 'user', content: userContent },
    ];

    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKeyPlain) headers.Authorization = `Bearer ${this.apiKeyPlain}`;

    let emotionSent = false;
    let finalCleanText = '';
    let round1CleanText = '';
    const toolSummaries = [];

    const emitCleanStream = (rawAccum) => {
      if (controller.signal.aborted || myToken !== this.activeRequestToken) return;
      // Wait briefly until closing ']' if response begins with '[' emotion tag
      const trimmedStart = String(rawAccum || '').trimStart();
      if (trimmedStart.startsWith('[') && !trimmedStart.includes(']') && trimmedStart.length < 14) {
        return;
      }
      // Wait briefly if response begins with '<' that could be a DeepSeek DSML tag prefix
      if (/^<\s*(?:\/?\s*[|\uFF5C\u2502\u2223\s]*)?(?:D(?:S(?:M(?:L)?)?)?)?$/i.test(trimmedStart) && trimmedStart.length < 16) {
        return;
      }
      const { emotion, cleaned: rawCleaned } = extractLeadingEmotion(rawAccum);
      const cleaned = stripDsmlMarkup(rawCleaned, { streaming: true });
      if (emotion && !emotionSent) {
        emotionSent = true;
        safeEmit({ type: 'emotion', emotion });
      }
      finalCleanText = cleaned;
      if (cleaned) {
        safeEmit({ type: 'delta', text: cleaned, cumulative: true });
      }
    };

    try {
      let result;
      const enabledTools = this.getEnabledToolDefinitions(activeLocale);
      let allowToolsNow = enabledTools.length > 0;
      try {
        result = await this.callCompletionStream({
          endpoint,
          headers,
          model,
          messages,
          tools: allowToolsNow ? enabledTools : [],
          controller,
          onDelta: emitCleanStream,
        });
      } catch (err) {
        // Auto-fallback when a relay / small local model rejects OpenAI `tools` with HTTP 400!
        if (
          allowToolsNow &&
          err &&
          err.httpStatus === 400 &&
          !controller.signal.aborted &&
          myToken === this.activeRequestToken
        ) {
          allowToolsNow = false;
          finalCleanText = '';
          emotionSent = false;
          result = await this.callCompletionStream({
            endpoint,
            headers,
            model,
            messages,
            tools: [],
            controller,
            onDelta: emitCleanStream,
          });
        } else {
          throw err;
        }
      }

      // Recover leaked DeepSeek DSML raw tool calls ONLY for DeepSeek provider/models (prevents cross-provider prompt injection)
      const isDeepSeekEndpoint =
        this.config.provider === 'deepseek' || /deepseek/i.test(model);
      if (result && typeof result.content === 'string' && result.content) {
        if (isDeepSeekEndpoint && (!result.toolCalls || result.toolCalls.length === 0) && allowToolsNow) {
          const recoveredCalls = parseDsmlToolCalls(result.content);
          if (recoveredCalls.length > 0) {
            result.toolCalls = recoveredCalls;
          }
        }
        if (isDeepSeekEndpoint) {
          result.content = stripDsmlMarkup(result.content);
        }
      }

      // Execute allowlisted & permission-gated tool calls if requested by model, then run follow-up completion
      if (
        result.toolCalls &&
        result.toolCalls.length > 0 &&
        typeof executeTool === 'function' &&
        !controller.signal.aborted &&
        myToken === this.activeRequestToken
      ) {
        const round1Parsed = extractLeadingEmotion(result.content || finalCleanText);
        round1CleanText = stripDsmlMarkup(round1Parsed.cleaned || '');

        const cappedToolCalls = result.toolCalls.slice(0, 4);
        const mentionedHosts = extractUserMentionedHosts(userText);
        const assistantToolMsg = {
          role: 'assistant',
          content: result.content || null,
          tool_calls: cappedToolCalls,
        };
        const toolResults = [];
        for (const tc of cappedToolCalls) {
          if (controller.signal.aborted || myToken !== this.activeRequestToken) break;

          const fnName = tc && tc.function ? String(tc.function.name || '').trim() : '';
          let parsedArgs = {};
          let argsError = '';
          const rawArgs = tc && tc.function && typeof tc.function.arguments === 'string'
            ? tc.function.arguments.trim()
            : '';
          if (rawArgs) {
            try {
              const parsed = JSON.parse(rawArgs);
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                parsedArgs = parsed;
              } else {
                argsError = this.tr('ai.errors.toolArgsNotObject');
              }
            } catch (_) {
              argsError = this.tr('ai.errors.toolArgsInvalidJson');
            }
          }

          let execRes;
          if (argsError) {
            execRes = { ok: false, error: argsError, label: this.tr('ai.errors.toolArgsSkippedLabel') };
          } else if (!this.isToolAllowed(fnName)) {
            execRes = {
              ok: false,
              error: this.tr('assistantTools.errPermissionDenied'),
              label: this.tr('assistantTools.labelPermissionSkipped'),
            };
          } else if (fnName === 'open_website_or_app' && typeof parsedArgs.target === 'string') {
            // Prompt-injection guard: block AI-initiated non-allowlisted direct URLs that the user did not mention
            const rawTarget = parsedArgs.target.trim();
            let blockedByInjectionGuard = false;
            if (/^https?:\/\//i.test(rawTarget)) {
              try {
                const u = new URL(rawTarget);
                const host = String(u.hostname || '').toLowerCase().replace(/\.+$/, '');
                const bareHost = host.startsWith('www.') ? host.slice(4) : host;
                const userMentioned = Boolean(host && (mentionedHosts.has(host) || mentionedHosts.has(bareHost)));
                if (!isAllowlistedSiteHost(host) && !userMentioned) {
                  blockedByInjectionGuard = true;
                }
              } catch (_) {
                blockedByInjectionGuard = true;
              }
            }
            execRes = blockedByInjectionGuard
              ? {
                  ok: false,
                  error: this.tr('ai.errors.toolInjectionBlocked'),
                  label: this.tr('ai.errors.toolInjectionBlockedLabel'),
                }
              : await executeTool(fnName, parsedArgs);
          } else {
            execRes = await executeTool(fnName, parsedArgs);
          }

          if (controller.signal.aborted || myToken !== this.activeRequestToken) break;

          if (execRes && execRes.confirmCard) {
            safeEmit({ type: 'confirm', confirm: execRes.confirmCard });
            toolSummaries.push(execRes.confirmCard.title || this.tr('ai.errors.confirmPendingFallback'));
          } else if (execRes && execRes.label) {
            safeEmit({ type: 'tool', label: execRes.label, ok: execRes.ok !== false });
            toolSummaries.push(execRes.label);
          }
          const sanitizedToolRes =
            execRes && typeof execRes === 'object' && execRes.confirmCard
              ? {
                  ...execRes,
                  confirmCard: {
                    kind: execRes.confirmCard.kind,
                    title: execRes.confirmCard.title,
                  },
                }
              : execRes || { ok: true };
          toolResults.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: JSON.stringify(sanitizedToolRes),
          });
        }

        if (myToken !== this.activeRequestToken) return;
        if (controller.signal.aborted) {
          const abortErr = new Error('aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        // Reset Round 2 text accumulator so Round 1 text is never duplicated onto Round 2's done event
        finalCleanText = '';
        const followUpMsgs = [...messages, assistantToolMsg, ...toolResults];
        let second;
        try {
          // Keep `tools` present with `tool_choice: 'none'` so DeepSeek/OpenAI preserve tool-context parsing without re-invoking tools or leaking raw DSML
          second = await this.callCompletionStream({
            endpoint,
            headers,
            model,
            messages: followUpMsgs,
            tools: allowToolsNow ? enabledTools : [],
            toolChoice: 'none',
            controller,
            onDelta: emitCleanStream,
          });
        } catch (round2Err) {
          if (
            allowToolsNow &&
            round2Err &&
            round2Err.httpStatus === 400 &&
            !controller.signal.aborted &&
            myToken === this.activeRequestToken
          ) {
            finalCleanText = '';
            second = await this.callCompletionStream({
              endpoint,
              headers,
              model,
              messages: followUpMsgs,
              tools: [],
              controller,
              onDelta: emitCleanStream,
            });
          } else {
            throw round2Err;
          }
        }
        result = second;
      }

      const { emotion, cleaned } = extractLeadingEmotion(result.content || finalCleanText);
      if (emotion && !emotionSent) {
        emotionSent = true;
        safeEmit({ type: 'emotion', emotion });
      }
      finalCleanText = stripDsmlMarkup(cleaned || '');

      if (myToken !== this.activeRequestToken) return;

      // Store strict user/assistant plain-text pairs only (never push orphan user turns or base64 screenshots!)
      const imgTag = this.getPromptText('historyImageTag', activeLocale);
      const userHistoryText = imageDataUrl
        ? (userText ? `${imgTag} ${userText}` : imgTag)
        : userText;
      const listSep = this.tr('common.listSep');
      const assistantHistoryText =
        finalCleanText ||
        round1CleanText ||
        (toolSummaries.length > 0
          ? this.getPromptText('historyToolExecuted', activeLocale, { list: toolSummaries.join(listSep) })
          : '');
      if (userHistoryText && assistantHistoryText) {
        this.history.push({ role: 'user', content: userHistoryText });
        this.history.push({ role: 'assistant', content: assistantHistoryText });
        this.history = trimHistoryToUserStart(this.history, 20);
      }

      safeEmit({ type: 'done', text: finalCleanText });
    } catch (err) {
      if (myToken !== this.activeRequestToken) return;
      const reason = controller._abortReason;
      if (reason === 'user') {
        safeEmit({ type: 'done', text: finalCleanText, aborted: true });
      } else if (reason === 'timeout') {
        safeEmit({
          type: 'error',
          message: this.tr('ai.errors.timeout60s'),
        });
      } else if (reason === 'stall' || (err && err.code === 'ESTALL')) {
        safeEmit({
          type: 'error',
          message: this.tr('ai.errors.stall40s'),
        });
      } else if (err && (err.isSseError || err.isAiError || err.httpStatus)) {
        safeEmit({ type: 'error', message: err.message });
      } else if (reason === 'max_duration') {
        safeEmit({ type: 'error', message: this.tr('ai.errors.streamTooLong') });
      } else if (reason === 'max_size') {
        safeEmit({ type: 'error', message: this.tr('ai.errors.streamTooLarge') });
      } else if (controller.signal.aborted) {
        safeEmit({ type: 'done', text: finalCleanText, aborted: true });
      } else {
        safeEmit({ type: 'error', message: diagnoseNetworkError(err, (k, v) => this.tr(k, v), this.apiKeyPlain) });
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
  getToolDefinitions,
  extractUserMentionedHosts,
  parseDsmlToolCalls,
  stripDsmlMarkup,
  normalizeChatUrl,
  normalizeModelsUrl,
  isLocalEndpoint,
  isInsecureRemoteHttp,
  isValidApiKey,
  extractLeadingEmotion,
  MAX_PERSONA_LEN,
};
