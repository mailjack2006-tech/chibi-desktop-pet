'use strict';

const { interpolate } = require('./src/main/utils');
const {
  isPrivateIpv4Octets,
  parseIpv6Hextets,
  isIpLiteral,
  isPrivateOrReservedHost,
} = require('./src/shared/net_safety');

// =========================================================================
// Lightweight Zero-API-Key Local Assistant Command Parser (~10 KB, 0 MB RAM)
// - Declarative priority-ordered intent grammar with trilingual (zh-HK/zh-CN/en) coverage
// - Locale-aware regional site & search entry mapping (Wikipedia, Translate, Search)
// - Strictly allowlisted websites & Windows apps (zero arbitrary shell execution!)
// - External launches ALWAYS return `type: 'confirm'` for 1-click user approval
// =========================================================================

const ALLOWLISTED_SITES = [
  { keys: ['b站', 'b 站', 'bilibili', 'bilibili (b站)', '嗶哩嗶哩', '哔哩哔哩'], id: 'bilibili', label: 'Bilibili (B站)', url: 'https://www.bilibili.com' },
  { keys: ['youtube music', 'yt music', 'ytm', 'youtube音樂', 'youtube音乐', 'yt音樂', 'yt音乐'], id: 'ytmusic', label: 'YouTube Music', url: 'https://music.youtube.com' },
  { keys: ['youtube', '油管', 'yt'], id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com' },
  { keys: ['google 翻譯', 'google 翻译', 'google翻譯', 'google翻译', '谷歌翻譯', '谷歌翻译', '翻譯', '翻译', 'translate'], id: 'translate', label: 'Google 翻譯', url: 'https://translate.google.com' },
  { keys: ['gmail', 'google mail', 'google 信箱', 'google 郵箱', 'google 邮箱', 'google信箱', 'google郵箱', 'google邮箱', '信箱', '郵箱', '邮箱'], id: 'gmail', label: 'Gmail', url: 'https://mail.google.com' },
  { keys: ['搜尋引擎', '搜索引擎', '網頁搜尋', '网页搜索', '搜尋入口', '搜索入口', 'search engine', 'web search'], id: 'search_portal', label: 'Google 瀏覽器', url: 'https://www.google.com', exactOnly: true },
  { keys: ['google', '谷歌', '瀏覽器', '浏览器', 'google 瀏覽器', 'google 浏览器', 'google瀏覽器', 'google浏览器', '谷歌瀏覽器', '谷歌浏览器'], id: 'google', label: 'Google 瀏覽器', url: 'https://www.google.com', exactOnly: true },
  { keys: ['github'], id: 'github', label: 'GitHub', url: 'https://github.com' },
  { keys: ['百度', 'baidu'], id: 'baidu', label: '百度', url: 'https://www.baidu.com' },
  { keys: ['網易雲', '网易云', '網易雲音樂', '网易云音乐'], id: 'netease', label: '網易雲音樂', url: 'https://music.163.com' },
  { keys: ['spotify'], id: 'spotify', label: 'Spotify', url: 'https://open.spotify.com' },
  { keys: ['維基', '维基', '維基百科', '维基百科', 'wikipedia', 'wiki'], id: 'wikipedia', label: '維基百科', url: 'https://zh.wikipedia.org' },
  { keys: ['notion'], id: 'notion', label: 'Notion', url: 'https://www.notion.so' },
];

// Locale-aware regional endpoints strictly scoped to allowlisted site IDs
const LOCALE_SITE_URLS = Object.freeze({
  wikipedia: Object.freeze({
    'zh-HK': 'https://zh.wikipedia.org/zh-hk/',
    'zh-CN': 'https://zh.wikipedia.org/zh-cn/',
    en: 'https://en.wikipedia.org',
  }),
  translate: Object.freeze({
    'zh-HK': 'https://translate.google.com/?hl=zh-TW&sl=auto&tl=zh-TW',
    'zh-CN': 'https://translate.google.com/?hl=zh-CN&sl=auto&tl=zh-CN',
    en: 'https://translate.google.com/?hl=en&sl=auto&tl=en',
  }),
  google: Object.freeze({
    'zh-HK': 'https://www.google.com/?hl=zh-HK',
    'zh-CN': 'https://www.google.com/?hl=zh-CN',
    en: 'https://www.google.com/?hl=en',
  }),
  search_portal: Object.freeze({
    'zh-HK': 'https://www.google.com/?hl=zh-HK',
    'zh-CN': 'https://www.baidu.com',
    en: 'https://www.google.com/?hl=en',
  }),
});

const LOCALE_SITE_I18N_OVERRIDES = Object.freeze({
  search_portal: Object.freeze({
    'zh-HK': 'assistant.sites.google',
    'zh-CN': 'assistant.sites.baidu',
    en: 'assistant.sites.google',
  }),
});

const LOCALE_SEARCH_ENGINES = Object.freeze({
  'zh-HK': Object.freeze({
    engine: 'google',
    hl: 'zh-HK',
    detailKey: 'assistant.target.searchDetailGoogle',
  }),
  'zh-CN': Object.freeze({
    engine: 'baidu',
    hl: 'zh-CN',
    detailKey: 'assistant.target.searchDetailBaidu',
  }),
  en: Object.freeze({
    engine: 'google',
    hl: 'en',
    detailKey: 'assistant.target.searchDetailGoogle',
  }),
});

const ALLOWLISTED_APPS = {
  notepad: { keys: ['記事本', '记事本', 'notepad'], label: '記事本 (Notepad)', exe: 'notepad.exe' },
  calc: { keys: ['計算機', '计算器', '計算器', 'calc'], label: '計算機 (Calculator)', exe: 'calc.exe' },
  paint: { keys: ['小畫家', '画图', '小画家', 'paint'], label: '小畫家 (Paint)', exe: 'mspaint.exe' },
  explorer: { keys: ['檔案總管', '檔案管理器', '文件管理器', '文件總管', '資源管理器', '资源管理器', 'explorer'], label: '檔案總管 (Explorer)', exe: 'explorer.exe' },
  settings: { keys: ['系統設定', '系统设置', 'windows設定', 'windows设置', 'windows 設定', 'windows 设置'], label: 'Windows 系統設定', uri: 'ms-settings:' },
  taskmgr: { keys: ['工作管理員', '任务管理器', 'taskmgr'], label: '工作管理員', exe: 'taskmgr.exe' },
};

const ALLOWLISTED_SITE_DOMAINS = (() => {
  const domains = new Set();
  const addHostFromUrl = (rawUrl) => {
    try {
      const h = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (h) domains.add(h);
    } catch (_) {}
  };
  for (const site of ALLOWLISTED_SITES) {
    addHostFromUrl(site.url);
    const locMap = site.id && LOCALE_SITE_URLS[site.id];
    if (locMap) {
      for (const u of Object.values(locMap)) {
        addHostFromUrl(u);
      }
    }
  }
  return Array.from(domains);
})();

// Display-only i18n keys mapped strictly to existing ALLOWLISTED_SITES IDs (never widens allowlist)
const SITE_I18N_KEYS = {
  bilibili: 'assistant.sites.bilibili',
  ytmusic: 'assistant.sites.ytmusic',
  youtube: 'assistant.sites.youtube',
  google: 'assistant.sites.google',
  github: 'assistant.sites.github',
  baidu: 'assistant.sites.baidu',
  netease: 'assistant.sites.netease',
  spotify: 'assistant.sites.spotify',
  wikipedia: 'assistant.sites.wikipedia',
  translate: 'assistant.sites.translate',
  gmail: 'assistant.sites.gmail',
  notion: 'assistant.sites.notion',
};

// Multilingual display-name aliases normalized strictly onto existing ALLOWLISTED_APPS / ALLOWLISTED_SITES keys
const ENGLISH_APP_ALIAS_MAP = {
  calculator: 'calc',
  'ms paint': 'paint',
  mspaint: 'paint',
  'microsoft paint': 'paint',
  'file explorer': 'explorer',
  'windows explorer': 'explorer',
  'windows settings': 'settings',
  'system settings': 'settings',
  'pc settings': 'settings',
  settings: 'settings',
  'task manager': 'taskmgr',
  taskmanager: 'taskmgr',
};

const ENGLISH_SITE_ALIAS_MAP = {
  browser: 'google',
  'web browser': 'google',
  'google browser': 'google',
  'google translate': 'translate',
  googletranslate: 'translate',
  translator: 'translate',
  search: 'search engine',
  'search portal': 'search engine',
  'netease music': '網易雲',
  'netease cloud music': '網易雲',
  netease: '網易雲',
  'google mail': 'gmail',
  email: 'gmail',
  mail: 'gmail',
};

const ASSISTANT_FALLBACK_DICT = {
  'zh-HK': {
    'assistant.sites.bilibili': 'Bilibili (B站)',
    'assistant.sites.ytmusic': 'YouTube Music',
    'assistant.sites.youtube': 'YouTube',
    'assistant.sites.google': 'Google 瀏覽器',
    'assistant.sites.github': 'GitHub',
    'assistant.sites.baidu': '百度',
    'assistant.sites.netease': '網易雲音樂',
    'assistant.sites.spotify': 'Spotify',
    'assistant.sites.wikipedia': '維基百科',
    'assistant.sites.translate': 'Google 翻譯',
    'assistant.sites.gmail': 'Gmail',
    'assistant.sites.notion': 'Notion',
    'assistant.apps.notepad': '記事本 (Notepad)',
    'assistant.apps.calc': '計算機 (Calculator)',
    'assistant.apps.paint': '小畫家 (Paint)',
    'assistant.apps.explorer': '檔案總管 (Explorer)',
    'assistant.apps.settings': 'Windows 系統設定',
    'assistant.apps.taskmgr': '工作管理員',
    'assistant.target.openWeb': '開啟網頁：{host}',
    'assistant.target.openHttpWeb': '開啟非加密網頁（HTTP）：{host}',
    'assistant.target.openExternalWeb': '開啟外部網頁（請核對網址）：{host}',
    'assistant.target.launchApp': '啟動程式：{label}',
    'assistant.target.openSite': '開啟網站：{label}',
    'assistant.target.searchTitle': '網頁搜尋：{query}',
    'assistant.target.searchDetailBaidu': 'https://www.baidu.com — 搜尋「{query}」',
    'assistant.target.searchDetailGoogle': 'https://www.google.com — 搜尋「{query}」',
    'assistant.reply.snipStarted': '已開啟螢幕框選工具！拖曳框出要翻譯或解讀的區域即可（按 Esc 取消）。',
    'assistant.reply.reminderDefaultMsg': '設定的時間到了！',
    'assistant.reply.reminderSet': '記好了！{duration}後我會彈出來提醒你「{message}」。',
    'assistant.reply.pomoStopped': '已經為你結束番茄鐘，稍微休息一下吧！',
    'assistant.reply.pomoStartBreak': '好的！{minutes} 分鐘短休息開始，起來伸展並喝口水吧。',
    'assistant.reply.pomoStartFocus': '沒問題！{minutes} 分鐘番茄鐘已經啟動，我會在旁邊陪你專心。',
    'assistant.reply.musicNext': '已為你切換到下一首歌曲 ♪',
    'assistant.reply.musicPrev': '已為你切換回上一首歌曲 ♪',
    'assistant.reply.musicToggle': '已為你切換音樂播放狀態 ♪',
    'assistant.reply.todoAdded': '已記下！「{text}」已加入待辦清單，按 {shortcut} 可隨時查看。',
    'assistant.reply.volUp': '已為你將系統音量調高一些。',
    'assistant.reply.volDown': '已為你將系統音量調低一些。',
    'assistant.reply.volMute': '已為你切換系統靜音狀態。',
    'assistant.reply.petSit': '好的，我坐上工作列陪你。',
    'assistant.reply.petStand': '站起來精神滿滿！',
    'assistant.reply.petThemeDark': '已切換為黑暗主題，夜間瀏覽螢幕更柔和。',
    'assistant.reply.petThemeLight': '已切換為明亮主題，清新俐落。',
    'assistant.reply.petThemeWarm': '已切換為系統推薦主題，溫潤柔和。',
    'assistant.reply.petThemeCustom': '已切換為自訂色彩主題！',
    'assistant.reply.petSizeLarge': '已調整為大尺寸！',
    'assistant.reply.petSizeSmall': '已調整為迷你小尺寸！',
    'assistant.reply.petSizeMedium': '已恢復為標準中尺寸！',
    'assistant.reply.searchConfirm': '已準備好使用瀏覽器搜尋「{query}」，請點選下方確認開啟！',
    'assistant.reply.openConfirm': '已準備好「{title}」，為確保安全請點選下方確認執行！',
    'assistant.reply.directUrlConfirm': '偵測到網址，確認要在預設瀏覽器中開啟嗎？',
    'time.durationHourMin': '{hours} 小時 {minutes} 分鐘',
    'time.durationHour': '{hours} 小時',
    'time.durationMinSec': '{minutes} 分 {seconds} 秒',
    'time.durationMin': '{minutes} 分鐘',
    'time.durationSec': '{seconds} 秒',
  },
  'zh-CN': {
    'assistant.sites.bilibili': 'Bilibili (B站)',
    'assistant.sites.ytmusic': 'YouTube Music',
    'assistant.sites.youtube': 'YouTube',
    'assistant.sites.google': 'Google 浏览器',
    'assistant.sites.github': 'GitHub',
    'assistant.sites.baidu': '百度',
    'assistant.sites.netease': '网易云音乐',
    'assistant.sites.spotify': 'Spotify',
    'assistant.sites.wikipedia': '维基百科',
    'assistant.sites.translate': 'Google 翻译',
    'assistant.sites.gmail': 'Gmail',
    'assistant.sites.notion': 'Notion',
    'assistant.apps.notepad': '记事本 (Notepad)',
    'assistant.apps.calc': '计算器 (Calculator)',
    'assistant.apps.paint': '画图 (Paint)',
    'assistant.apps.explorer': '资源管理器 (Explorer)',
    'assistant.apps.settings': 'Windows 系统设置',
    'assistant.apps.taskmgr': '任务管理器',
    'assistant.target.openWeb': '打开网页：{host}',
    'assistant.target.openHttpWeb': '打开非加密网页（HTTP）：{host}',
    'assistant.target.openExternalWeb': '打开外部网页（请核对网址）：{host}',
    'assistant.target.launchApp': '启动程序：{label}',
    'assistant.target.openSite': '打开网站：{label}',
    'assistant.target.searchTitle': '网页搜索：{query}',
    'assistant.target.searchDetailBaidu': 'https://www.baidu.com — 搜索“{query}”',
    'assistant.target.searchDetailGoogle': 'https://www.google.com — 搜索“{query}”',
    'assistant.reply.snipStarted': '已打开屏幕框选工具！拖拽框出要翻译或解读的区域即可（按 Esc 取消）。',
    'assistant.reply.reminderDefaultMsg': '设定的时间到了！',
    'assistant.reply.reminderSet': '记好了！{duration}后我会弹出来提醒你“{message}”。',
    'assistant.reply.pomoStopped': '已经为你结束番茄钟，稍微休息一下吧！',
    'assistant.reply.pomoStartBreak': '好的！{minutes} 分钟短休息开始，起来伸展并喝口水吧。',
    'assistant.reply.pomoStartFocus': '没问题！{minutes} 分钟番茄钟已经启动，我会在旁边陪你专心。',
    'assistant.reply.musicNext': '已为你切换到下一首歌曲 ♪',
    'assistant.reply.musicPrev': '已为你切换回上一首歌曲 ♪',
    'assistant.reply.musicToggle': '已为你切换音乐播放状态 ♪',
    'assistant.reply.todoAdded': '已记下！“{text}”已加入待办清单，按 {shortcut} 可随时查看。',
    'assistant.reply.volUp': '已为你将系统音量调高一些。',
    'assistant.reply.volDown': '已为你将系统音量调低一些。',
    'assistant.reply.volMute': '已为你切换系统静音状态。',
    'assistant.reply.petSit': '好的，我坐上任务栏陪你。',
    'assistant.reply.petStand': '站起来精神满满！',
    'assistant.reply.petThemeDark': '已切换为黑暗主题，夜间浏览屏幕更柔和。',
    'assistant.reply.petThemeLight': '已切换为明亮主题，清新利落。',
    'assistant.reply.petThemeWarm': '已切换为系统推荐主题，温润柔和。',
    'assistant.reply.petThemeCustom': '已切换为自定义色彩主题！',
    'assistant.reply.petSizeLarge': '已调整为大尺寸！',
    'assistant.reply.petSizeSmall': '已调整为迷你小尺寸！',
    'assistant.reply.petSizeMedium': '已恢复为标准中尺寸！',
    'assistant.reply.searchConfirm': '已准备好使用浏览器搜索“{query}”，请点击下方确认打开！',
    'assistant.reply.openConfirm': '已准备好“{title}”，为确保安全请点击下方确认执行！',
    'assistant.reply.directUrlConfirm': '检测到网址，确认要在默认浏览器中打开吗？',
    'time.durationHourMin': '{hours} 小时 {minutes} 分钟',
    'time.durationHour': '{hours} 小时',
    'time.durationMinSec': '{minutes} 分 {seconds} 秒',
    'time.durationMin': '{minutes} 分钟',
    'time.durationSec': '{seconds} 秒',
  },
  en: {
    'assistant.sites.bilibili': 'Bilibili',
    'assistant.sites.ytmusic': 'YouTube Music',
    'assistant.sites.youtube': 'YouTube',
    'assistant.sites.google': 'Google',
    'assistant.sites.github': 'GitHub',
    'assistant.sites.baidu': 'Baidu',
    'assistant.sites.netease': 'NetEase Cloud Music',
    'assistant.sites.spotify': 'Spotify',
    'assistant.sites.wikipedia': 'Wikipedia',
    'assistant.sites.translate': 'Google Translate',
    'assistant.sites.gmail': 'Gmail',
    'assistant.sites.notion': 'Notion',
    'assistant.apps.notepad': 'Notepad',
    'assistant.apps.calc': 'Calculator',
    'assistant.apps.paint': 'Paint',
    'assistant.apps.explorer': 'File Explorer',
    'assistant.apps.settings': 'Windows Settings',
    'assistant.apps.taskmgr': 'Task Manager',
    'assistant.target.openWeb': 'Open webpage: {host}',
    'assistant.target.openHttpWeb': 'Open unencrypted webpage (HTTP): {host}',
    'assistant.target.openExternalWeb': 'Open external webpage (verify URL): {host}',
    'assistant.target.launchApp': 'Launch app: {label}',
    'assistant.target.openSite': 'Open site: {label}',
    'assistant.target.searchTitle': 'Web search: {query}',
    'assistant.target.searchDetailBaidu': 'https://www.baidu.com — Search "{query}"',
    'assistant.target.searchDetailGoogle': 'https://www.google.com — Search "{query}"',
    'assistant.reply.snipStarted': 'Screen snip tool is open! Drag to select an area to translate or analyze (press Esc to cancel).',
    'assistant.reply.reminderDefaultMsg': "Time's up!",
    'assistant.reply.reminderSet': 'Got it! I\'ll pop up in {duration} to remind you: "{message}".',
    'assistant.reply.pomoStopped': 'Pomodoro timer stopped. Take a breather!',
    'assistant.reply.pomoStartBreak': 'Starting a {minutes}-minute short break! Stretch and grab some water.',
    'assistant.reply.pomoStartFocus': "Got it! Started a {minutes}-minute Pomodoro timer. I'll stay right here with you.",
    'assistant.reply.musicNext': 'Skipped to the next track ♪',
    'assistant.reply.musicPrev': 'Switched to the previous track ♪',
    'assistant.reply.musicToggle': 'Toggled music playback ♪',
    'assistant.reply.todoAdded': 'Added "{text}" to your todo list! Press {shortcut} anytime to view.',
    'assistant.reply.volUp': 'Turned the system volume up a bit.',
    'assistant.reply.volDown': 'Turned the system volume down a bit.',
    'assistant.reply.volMute': 'Toggled system mute.',
    'assistant.reply.petSit': 'Okay, sitting on the taskbar with you!',
    'assistant.reply.petStand': 'Standing up and ready!',
    'assistant.reply.petThemeDark': 'Switched to Dark theme—easier on the eyes at night.',
    'assistant.reply.petThemeLight': 'Switched to Light theme—clean and crisp.',
    'assistant.reply.petThemeWarm': 'Switched to Recommended warm theme.',
    'assistant.reply.petThemeCustom': 'Switched to Custom color theme!',
    'assistant.reply.petSizeLarge': 'Switched to Large size!',
    'assistant.reply.petSizeSmall': 'Switched to Small mini size!',
    'assistant.reply.petSizeMedium': 'Restored to Medium standard size!',
    'assistant.reply.searchConfirm': 'Ready to search "{query}" in your browser. Click Confirm below to open!',
    'assistant.reply.openConfirm': 'Ready for "{title}". Click Confirm below to proceed safely!',
    'assistant.reply.directUrlConfirm': 'URL detected. Confirm opening it in your default browser?',
    'time.durationHourMin': '{hours}h {minutes}m',
    'time.durationHour': '{hours}h',
    'time.durationMinSec': '{minutes}m {seconds}s',
    'time.durationMin': '{minutes}m',
    'time.durationSec': '{seconds}s',
  },
};

function normalizeAssistantLocale(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (/^zh-(?:cn|sg|hans)(?:-|$)/i.test(s)) return 'zh-CN';
  if (/^en(?:-|$)/i.test(s)) return 'en';
  return 'zh-HK';
}

function createAssistantTranslator(options = {}) {
  const tFn = options && typeof options.t === 'function' ? options.t : null;
  const locale = normalizeAssistantLocale(options && options.locale);
  const dict = ASSISTANT_FALLBACK_DICT[locale] || ASSISTANT_FALLBACK_DICT['zh-HK'];
  return function tr(key, vars) {
    if (tFn) {
      const val = tFn(key, vars);
      if (typeof val === 'string' && val && val !== key) return val;
    }
    const tpl = dict[key] || ASSISTANT_FALLBACK_DICT['zh-HK'][key] || key;
    return interpolate(tpl, vars);
  };
}

function isAllowlistedSiteHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/\.+$/, '');
  if (!h) return false;
  return ALLOWLISTED_SITE_DOMAINS.some((d) => h === d || h.endsWith('.' + d));
}

const EN_NUM_WORDS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  'twenty-five': 25,
  'twenty five': 25,
  thirty: 30,
  'forty-five': 45,
  'forty five': 45,
  sixty: 60,
};

function parseChineseNum(str) {
  const s = String(str || '').trim();
  const low = s.toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if (Object.prototype.hasOwnProperty.call(EN_NUM_WORDS, low)) return EN_NUM_WORDS[low];
  if (s === '半') return 0.5;
  const map = { 零: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (s === '十') return 10;
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    const tens = a ? (map[a] || 1) : 1;
    const ones = b ? (map[b] || 0) : 0;
    return tens * 10 + ones;
  }
  return map[s] !== undefined ? map[s] : NaN;
}

function parseDurationSeconds(text) {
  let work = String(text || '');
  let totalSec = 0;
  let matchedHour = false;
  let matchedMin = false;

  const baseNumPat = '(\\d+(?:\\.\\d+)?|[一二兩两三四五六七八九十]{1,3})';
  const numPat = '(\\d+(?:\\.\\d+)?|[一二兩两三四五六七八九十半]{1,3})';
  const enStrictNumPat = '(?:\\d+(?:\\.\\d+)?|twenty[- ]five|forty[- ]five|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|sixty)';
  const enNumPat = `(?:${enStrictNumPat}|an|a)`;

  // 1. Compound half-hour expressions first: "1個半小時", "一個半小時", "1小時半", "2个半小时", "an hour and a half"
  const compoundHrA = work.match(new RegExp(`${baseNumPat}\\s*[個个]?半(?:個?小時|个?小时|鐘頭|钟头)`));
  if (compoundHrA) {
    const v = parseChineseNum(compoundHrA[1]);
    if (Number.isFinite(v) && v > 0) {
      totalSec += Math.round((v + 0.5) * 3600);
      matchedHour = true;
      work = work.replace(compoundHrA[0], ' ');
    }
  }
  if (!matchedHour) {
    const compoundHrB = work.match(new RegExp(`${baseNumPat}\\s*(?:個?小時|个?小时|鐘頭|钟头)半`));
    if (compoundHrB) {
      const v = parseChineseNum(compoundHrB[1]);
      if (Number.isFinite(v) && v > 0) {
        totalSec += Math.round((v + 0.5) * 3600);
        matchedHour = true;
        work = work.replace(compoundHrB[0], ' ');
      }
    }
  }
  if (!matchedHour) {
    const compoundHrEn = work.match(
      new RegExp(`(?<![a-zA-Z0-9_])(?:(${enNumPat})\\s+and\\s+a\\s+half\\s+hours?|(${enNumPat})\\s+hours?\\s+and\\s+a\\s+half)(?![a-zA-Z_])`, 'i')
    );
    if (compoundHrEn) {
      const v = parseChineseNum(compoundHrEn[1] || compoundHrEn[2]);
      if (Number.isFinite(v) && v > 0) {
        totalSec += Math.round((v + 0.5) * 3600);
        matchedHour = true;
        work = work.replace(compoundHrEn[0], ' ');
      }
    }
  }

  // 2. Standalone half-hour ("半小時", "半個小時", "半小时", "half an hour", "half hour")
  if (!matchedHour) {
    const halfHrM =
      work.match(/半(?:個?小時|个?小时|個?鐘頭|个?钟头)/) ||
      work.match(/(?<![a-zA-Z0-9_])half\s+(?:an?\s+)?hour(?![a-zA-Z_])/i);
    if (halfHrM) {
      totalSec += 1800;
      matchedHour = true;
      work = work.replace(halfHrM[0], ' ');
    }
  }

  // 3. Compound half-minute ("1分半", "1分半鐘", "兩分半", "half a minute", "a minute and a half")
  const compoundMinM = work.match(new RegExp(`${baseNumPat}\\s*(?:分鐘?|分钟?)半(?:鐘|钟)?`));
  if (compoundMinM) {
    const v = parseChineseNum(compoundMinM[1]);
    if (Number.isFinite(v) && v > 0) {
      totalSec += Math.round((v + 0.5) * 60);
      matchedMin = true;
      work = work.replace(compoundMinM[0], ' ');
    }
  }
  if (!matchedMin) {
    const compoundMinEn = work.match(
      new RegExp(`(?<![a-zA-Z0-9_])(?:(${enNumPat})\\s+and\\s+a\\s+half\\s+minutes?|(${enNumPat})\\s+minutes?\\s+and\\s+a\\s+half)(?![a-zA-Z_])`, 'i')
    );
    if (compoundMinEn) {
      const v = parseChineseNum(compoundMinEn[1] || compoundMinEn[2]);
      if (Number.isFinite(v) && v > 0) {
        totalSec += Math.round((v + 0.5) * 60);
        matchedMin = true;
        work = work.replace(compoundMinEn[0], ' ');
      }
    }
  }
  if (!matchedMin) {
    const halfMinEn = work.match(/(?<![a-zA-Z0-9_])half\s+(?:a\s+)?minute(?![a-zA-Z_])/i);
    if (halfMinEn) {
      totalSec += 30;
      matchedMin = true;
      work = work.replace(halfMinEn[0], ' ');
    }
  }

  // 4. Hours (Chinese units, multi-letter English units, or strict lowercase single-letter 'h' with boundaries)
  if (!matchedHour) {
    const hrZh = work.match(new RegExp(`${numPat}\\s*(?:個?小時|个?小时|鐘頭|钟头)`));
    const hrWord = !hrZh && work.match(new RegExp(`(?<![a-zA-Z0-9_])(${enNumPat})\\s*[- ]?(?:hours?|hrs?)(?![a-zA-Z_])`, 'i'));
    const hrShort = !hrZh && !hrWord && work.match(/(?<![a-zA-Z0-9_])(\d+(?:\.\d+)?)\s*h(?![a-zA-Z_])/);
    const hrM = hrZh || hrWord || hrShort;
    if (hrM) {
      const v = parseChineseNum(hrM[1]);
      if (Number.isFinite(v) && v > 0) {
        totalSec += Math.round(v * 3600);
        work = work.replace(hrM[0], ' ');
      }
    }
  }

  // 5. Minutes (avoid matching product codes like "3M" or adjective "a minute detail")
  if (!matchedMin) {
    const minZh = work.match(new RegExp(`${numPat}\\s*(?:分鐘|分钟|分)`));
    const minWordStrict = !minZh && work.match(new RegExp(`(?<![a-zA-Z0-9_])(${enStrictNumPat})\\s*[- ]?(?:minutes?|mins?)(?![a-zA-Z_-])`, 'i'));
    const minWordArticle =
      !minZh &&
      !minWordStrict &&
      (work.match(
        /(?<![a-zA-Z0-9_])(?:in|after|for)\s+(an?)\s+(?:minute|min)(?=$|[,.;!?](?:\s|$)|\s+(?:later|from\s+now|to|please|and|about|that|remind|notify|alert)(?![a-zA-Z_]))/i
      ) ||
        work.match(/(?<![a-zA-Z0-9_])(a)\s+minute\s+(?:later|from\s+now)(?![a-zA-Z_])/i));
    const minShort = !minZh && !minWordStrict && !minWordArticle && work.match(/(?<![a-zA-Z0-9_])(\d+(?:\.\d+)?)\s*m(?![a-zA-Z_])/);
    const minM = minZh || minWordStrict || minWordArticle || minShort;
    if (minM) {
      const v = parseChineseNum(minM[1]);
      if (Number.isFinite(v) && v > 0) {
        totalSec += Math.round(v * 60);
        work = work.replace(minM[0], ' ');
      }
    }
  }

  // 6. Seconds (avoid matching codes like "5S" or ordinal adjectives like "a second monitor")
  const secZh = work.match(new RegExp(`${numPat}\\s*(?:秒鐘|秒钟|秒)`));
  const secWordStrict = !secZh && work.match(new RegExp(`(?<![a-zA-Z0-9_])(${enStrictNumPat})\\s*[- ]?(?:seconds?|secs?)(?![a-zA-Z_-])`, 'i'));
  const secWordArticle =
    !secZh &&
    !secWordStrict &&
    work.match(
      /(?<![a-zA-Z0-9_])(?:in|after|for)\s+(an?)\s+(?:second|sec)(?=$|[,.;!?](?:\s|$)|\s+(?:later|from\s+now|to|please|and|about|that|remind|notify|alert)(?![a-zA-Z_]))/i
    );
  const secShort = !secZh && !secWordStrict && !secWordArticle && work.match(/(?<![a-zA-Z0-9_])(\d+(?:\.\d+)?)\s*s(?![a-zA-Z_])/);
  const secM = secZh || secWordStrict || secWordArticle || secShort;
  if (secM) {
    const v = parseChineseNum(secM[1]);
    if (Number.isFinite(v) && v > 0) {
      totalSec += Math.round(v);
    }
  }

  if (totalSec <= 0) return 0;
  return Math.max(5, Math.min(12 * 3600, totalSec));
}

function formatDuration(sec, options = {}) {
  const tr = createAssistantTranslator(options);
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return tr('time.durationSec', { seconds: s });
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) {
    return m > 0
      ? tr('time.durationHourMin', { hours: h, minutes: m })
      : tr('time.durationHour', { hours: h });
  }
  return r > 0
    ? tr('time.durationMinSec', { minutes: m, seconds: r })
    : tr('time.durationMin', { minutes: m });
}

function matchesKeyword(lowText, key) {
  if (!key) return false;
  if (lowText === key) return true;
  // Pure ASCII keywords require word-boundary matching so "python" never matches "yt" and "my_calc_notes" never matches "calc"
  if (/^[a-z0-9\s._-]+$/i.test(key)) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9_])${escaped}(?:$|[^a-z0-9_])`, 'i').test(lowText);
  }
  return key.length >= 2 && lowText.includes(key);
}

function resolveSafeTarget(rawTarget, options = {}) {
  const q = String(rawTarget || '').trim();
  const low = q.toLowerCase();
  if (!q) return null;
  const source = options && options.source === 'user' ? 'user' : 'ai';
  const tr = createAssistantTranslator(options);

  // 1. Direct HTTP(S) URL with strict anti-SSRF / anti-spoofing / tiered AI-vs-user rules
  if (/^https?:\/\/[^\s]+$/i.test(q) && !/[\x00-\x1f\x7f]/.test(q)) {
    try {
      const u = new URL(q);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && u.hostname) {
        if (u.username || u.password) return null;
        if (isPrivateOrReservedHost(u.hostname)) return null;
        if (source === 'ai') {
          // AI-originated direct URLs must use HTTPS and real domain names (no plaintext HTTP or raw IPs)
          if (u.protocol !== 'https:') return null;
          if (isIpLiteral(u.hostname)) return null;
        }
        const allowlisted = isAllowlistedSiteHost(u.hostname);
        const displayHost =
          u.hostname.length > 56
            ? (() => {
                const labels = u.hostname.split('.').filter(Boolean);
                const tail = labels.length >= 2 ? labels.slice(-2).join('.') : u.hostname.slice(-28);
                const keepHead = Math.max(8, 56 - tail.length - 4);
                return `${u.hostname.slice(0, keepHead)}…${tail}`;
              })()
            : u.hostname;
        const safeDetail =
          u.href.length <= 140
            ? u.href
            : (() => {
                const originStr = `${u.protocol}//${displayHost}${u.port ? `:${u.port}` : ''}`;
                const tailStr = `${u.pathname || ''}${u.search || ''}${u.hash || ''}`;
                const rem = Math.max(0, 140 - originStr.length - 1);
                return rem > 4 && tailStr ? `${originStr}${tailStr.slice(0, rem)}…` : originStr;
              })();
        let title = tr('assistant.target.openWeb', { host: displayHost });
        if (u.protocol === 'http:') {
          title = tr('assistant.target.openHttpWeb', { host: displayHost });
        } else if (source === 'ai' && !allowlisted) {
          title = tr('assistant.target.openExternalWeb', { host: displayHost });
        }
        return {
          kind: 'open_url',
          title,
          detail: safeDetail,
          target: u.href,
          isAllowlisted: allowlisted,
        };
      }
    } catch (_) {}
    return null;
  }

  // Strip optional leading/trailing polite words, English articles ("a/an/the/my"), and generic app/site suffixes
  const normLow = low
    .replace(/^(?:please\s+|pls\s+)/, '')
    .replace(/\s+(?:please|pls|plz)$/, '')
    .replace(/^(?:the|my|an?)\s+/, '')
    .replace(/\s+(?:app|application|program|website|site|homepage|page)$/, '')
    .replace(/\s*(?:網頁版|网页版|網頁|网页|網站|网站|首頁|首页|程式|程序|吧|呀|一下)$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!normLow) return null;

  const mappedAppKey = ENGLISH_APP_ALIAS_MAP[normLow] || '';
  const mappedSiteKey = ENGLISH_SITE_ALIAS_MAP[normLow] || '';
  const locale = normalizeAssistantLocale(options && options.locale);

  // 2. Allowlisted Windows apps (strict normalized exact match; reject strings with shell metacharacters)
  if (!/[;&|<>`$]/.test(q) && q.length <= 64 && normLow.length <= 24) {
    for (const [appKey, info] of Object.entries(ALLOWLISTED_APPS)) {
      if (normLow === appKey || mappedAppKey === appKey || info.keys.includes(normLow)) {
        const displayLabel = tr(`assistant.apps.${appKey}`) || info.label;
        return {
          kind: 'open_app',
          appKey,
          title: tr('assistant.target.launchApp', { label: displayLabel }),
          detail: info.exe || info.uri,
          target: info.exe || info.uri,
        };
      }
    }
  }

  // 3. Allowlisted popular websites (strict normalized exact match with locale-aware URLs)
  const siteLookup = mappedSiteKey || normLow;
  for (const site of ALLOWLISTED_SITES) {
    if (site.keys.includes(siteLookup)) {
      const targetUrl = resolveSiteUrl(site, locale);
      const overrideMap = site.id && LOCALE_SITE_I18N_OVERRIDES[site.id];
      const i18nKey = (overrideMap && overrideMap[locale]) || SITE_I18N_KEYS[site.id];
      const displayLabel = (i18nKey && tr(i18nKey)) || site.label;
      return {
        kind: 'open_url',
        siteId: site.id,
        title: tr('assistant.target.openSite', { label: displayLabel }),
        detail: targetUrl,
        target: targetUrl,
        isAllowlisted: true,
      };
    }
  }

  return null;
}

function resolveSiteUrl(siteOrId, locale) {
  const normLocale = normalizeAssistantLocale(locale);
  const site =
    typeof siteOrId === 'string'
      ? ALLOWLISTED_SITES.find((s) => s.id === siteOrId)
      : siteOrId;
  if (!site) return '';
  const locMap = site.id && LOCALE_SITE_URLS[site.id];
  if (locMap && locMap[normLocale]) return locMap[normLocale];
  return site.url || '';
}

function buildLocalizedSearchAction(query, options = {}) {
  const cleanQuery = String(query || '').trim();
  const locale = normalizeAssistantLocale(options && options.locale);
  const tr = options.tr || createAssistantTranslator(options);
  const preset = LOCALE_SEARCH_ENGINES[locale] || LOCALE_SEARCH_ENGINES['zh-HK'];
  const explicit =
    options.explicitEngine === 'baidu' || options.explicitEngine === 'google'
      ? options.explicitEngine
      : '';
  const engine = explicit || preset.engine;
  const isBaidu = engine === 'baidu';
  const url = isBaidu
    ? `https://www.baidu.com/s?wd=${encodeURIComponent(cleanQuery)}`
    : `https://www.google.com/search?q=${encodeURIComponent(cleanQuery)}&hl=${encodeURIComponent(preset.hl)}`;
  const detailKey = isBaidu
    ? 'assistant.target.searchDetailBaidu'
    : 'assistant.target.searchDetailGoogle';
  return {
    kind: 'open_url',
    engine,
    title: tr('assistant.target.searchTitle', { query: cleanQuery.slice(0, 26) }),
    detail: tr(detailKey, { query: cleanQuery }),
    target: url,
    isAllowlisted: true,
  };
}

function extractEnglishReminderMessage(text) {
  let msg = String(text || '').trim();
  // Remove leading polite/command verbs
  msg = msg.replace(
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:set\s+(?:a\s+)?(?:countdown\s+)?(?:reminder|timer)|remind\s+me|notify\s+me|alert\s+me)\s*/i,
    ''
  );
  // Strip duration clauses (e.g., "in 10 minutes", "after half an hour", "for 5 min", "10m")
  const enStrictNum =
    '(?:\\d+(?:\\.\\d+)?|twenty[- ]five|forty[- ]five|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|sixty)';
  const durClause =
    `(?:in|after|for)\\s+(?:half\\s+(?:an?\\s+)?(?:hour|minute)|(?:${enStrictNum}(?:\\s+and\\s+a\\s+half)?\\s*[- ]?(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?:\\s+and\\s+a\\s+half)?|an?\\s+(?:hour|minute)(?:\\s+and\\s+a\\s+half)?|an?\\s+(?:second|sec)(?=$|[,.;!?](?:\\s|$)|\\s+(?:later|from\\s+now|to|please|and|about|that)(?![a-zA-Z_])))(?:\\s+(?:and\\s+)?\\d+\\s*[- ]?(?:minutes?|mins?|m|seconds?|secs?|s))?)(?![a-zA-Z_-])`;
  msg = msg.replace(new RegExp(durClause, 'gi'), ' ');
  msg = msg.replace(
    /(?<![a-zA-Z0-9_])(?:\d+(?:\.\d+)?\s*[- ]?(?:hours?|hrs?|minutes?|mins?|seconds?|secs?)|\d+(?:\.\d+)?\s*[hms])(?![a-zA-Z_-])\s*(?:later|from\s+now)?/gi,
    ' '
  );
  msg = msg
    .trim()
    .replace(/^(?:to|about|that|:|-)+\s*/i, '')
    .replace(/\s+(?:later|from\s+now|please)\s*$/i, '')
    .replace(/[！!。.~～]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return msg;
}

function extractChineseReminderMessage(text) {
  return String(text || '')
    .replace(/^(?:幫我|帮我|請|请)?(?:設個?|设个?|定個?|定个?)?/, '')
    .replace(/.*?(?:提醒我?|叫我|通知我)\s*/, '')
    .replace(/[！!。.~～]+$/, '')
    .trim();
}

function detectExplicitSearchEngine(rawEngine) {
  const s = String(rawEngine || '').trim();
  if (!s) return '';
  if (/百度|baidu/i.test(s)) return 'baidu';
  if (/google|谷歌/i.test(s)) return 'google';
  return '';
}

const EN_POMODORO_NEGATION_GUARDS = Object.freeze([
  /\b(?:stop|end|cancel|quit|close|finish|what|how|why|when|where|who|can't|cannot|couldn't|don't|doesn't|didn't|won't|not|never)\b/i,
  /[?？]$/,
]);

// Priority-ordered declarative intent grammar (lower priority evaluates first)
const INTENT_GRAMMAR = Object.freeze([
  // 5. Direct public HTTP(S) URL pasted alone -> Safe Confirmation Card (must precede unanchored rules)
  Object.freeze({
    id: 'direct_url',
    priority: 5,
    category: 'open',
    patterns: [{ lang: 'common', match: /^https?:\/\/[^\s]+$/i }],
    build: ({ text, options, tr }) => {
      const resolved = resolveSafeTarget(text, { ...options, source: 'user' });
      if (!resolved) return null;
      return {
        type: 'confirm',
        action: resolved,
        reply: tr('assistant.reply.directUrlConfirm'),
        emotion: 'happy',
      };
    },
  }),

  // 6. Explicit open-URL command (e.g. safe link button click in chat) -> Safe Confirmation Card
  Object.freeze({
    id: 'open_url_command',
    priority: 6,
    category: 'open',
    patterns: [
      { lang: 'zh', match: /^(?:幫我|帮我|請|请)?(?:打開|打开|開啟|开启|啟動|启动|開個?|开个?)\s*(https?:\/\/[^\s]+)$/i },
      { lang: 'en', match: /^(?:please\s+)?(?:open|launch|start|run|go\s+to)\s+(https?:\/\/[^\s]+)$/i },
    ],
    build: ({ options, tr }, matched) => {
      const targetUrl = String((matched.match && matched.match[1]) || '')
        .replace(/[！。？～]+$/, '')
        .trim();
      const resolved = resolveSafeTarget(targetUrl, { ...options, source: 'user' });
      if (!resolved) return null;
      return {
        type: 'confirm',
        action: resolved,
        reply: tr('assistant.reply.openConfirm', { title: resolved.title }),
        emotion: 'happy',
      };
    },
  }),

  // 10. Screen region snip / translate shortcut
  Object.freeze({
    id: 'screen_snip',
    priority: 10,
    category: 'snip',
    patterns: [
      {
        lang: 'zh',
        guards: [
          /(?:怎麼|怎么|如何|什麼|什么|為什麼|为什么|哪個|哪个|哪些|嗎|吗|[？?])/,
          /(?:截圖|截图)(?:裡|里|中)/,
        ],
        match:
          /^(?:幫我|帮我|請|请)?(?:(?:開啟|开启|打開|打开|啟動|启动|來個|来个|用)?(?:框選|框选|截圖|截图|螢幕|屏幕|畫面|画面).{0,4}(?:翻譯|翻译|解題|解题|辨識|识别|ocr)|(?:框選翻譯|框选翻译|螢幕翻譯|屏幕翻译|截圖翻譯|截图翻译))(?:一下|文字)?[！!。.~～]*$/i,
      },
      {
        lang: 'en',
        match:
          /^(?:please\s+)?(?:(?:start|open|run|launch)\s+)?(?:screen\s+snip(?:\s+translate)?|snip(?:\s+(?:and|to))?\s+translate|snip\s+screen|screen\s+translate|screenshot\s+translate|capture\s+translate|translate\s+(?:the\s+)?screen|screen\s+ocr|snip|ocr)[!?.~]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'start_snip',
      args: {},
      reply: tr('assistant.reply.snipStarted'),
      emotion: 'happy',
    }),
  }),

  // 15. Explicit Quick Todo (evaluated before unanchored reminder/pomodoro rules so "待辦：5分鐘後提醒我…" stays a todo)
  Object.freeze({
    id: 'todo_add',
    priority: 15,
    category: 'todo',
    patterns: [
      {
        lang: 'zh',
        match: /^(?:幫我|帮我|請|请)?(?:記|记|新增|加入|加一條|加一条|寫|写)?\s*(?:待辦|待办|todo)[：:\s]+(.+)$/i,
      },
      {
        lang: 'en',
        match: /^(?:please\s+)?(?:add|new|create|save)\s+(?:a\s+)?(?:to-?do|task)(?:\s+item)?[：:\s]+(.+)$/i,
      },
      {
        lang: 'en',
        match: /^(?:please\s+)?(?:add|put)\s+(.+?)\s+to\s+(?:my\s+|the\s+)?(?:to-?do|task)(?:\s+list)?[!.]*$/i,
      },
      { lang: 'en', match: /^(?:to-?do|task)[：:]\s*(.+)$/i },
    ],
    build: ({ tr, options }, matched) => {
      const rawItem = matched.match && matched.match[1] ? matched.match[1].trim() : '';
      const itemText = rawItem.replace(/^["'「『]|["'」』]$/g, '').slice(0, 100);
      if (!itemText) return null;
      const shortcut =
        options && typeof options.todoShortcut === 'string' && options.todoShortcut.trim()
          ? options.todoShortcut.trim()
          : process.platform === 'darwin'
            ? 'Cmd+Alt+Shift+T'
            : 'Ctrl+Alt+Shift+T';
      return {
        type: 'tool',
        name: 'add_todo',
        args: { text: itemText },
        reply: tr('assistant.reply.todoAdded', { text: itemText, shortcut }),
        emotion: 'happy',
      };
    },
  }),

  // 20-22. Countdown Reminders (list & cancel precede set)
  Object.freeze({
    id: 'reminder_list',
    priority: 20,
    category: 'reminder',
    patterns: [
      {
        lang: 'zh',
        match: /^(?:幫我|帮我|請|请)?(?:查看|看|列出|目前|查詢|查询)?(?:所有|全部)?(?:倒數|倒数)?提醒(?:清單|列表)?[？?！!。.~～]?$/,
      },
      {
        lang: 'en',
        match:
          /^(?:please\s+)?(?:list|show|view|check|get|see|what(?:'s|s|\s+are)?)\s+(?:all\s+|my\s+|current\s+|active\s+)?reminders?(?:\s+please)?[?!.]*$|^(?:my\s+|active\s+|current\s+)?reminders(?:\s+please)?[?!.]*$/i,
      },
    ],
    build: () => ({ type: 'tool', name: 'list_reminders', args: {}, reply: '', emotion: 'happy' }),
  }),

  Object.freeze({
    id: 'reminder_cancel',
    priority: 21,
    category: 'reminder',
    patterns: [
      {
        lang: 'zh',
        match: /^(?:幫我|帮我|請|请)?(?:取消|清空|刪除|删除|關閉|关闭)(?:所有|全部)?(?:倒數|倒数)?提醒[？?！!。.~～]?$/,
      },
      {
        lang: 'en',
        match: /^(?:please\s+)?(?:cancel|clear|delete|remove|stop)\s+(?:all\s+|my\s+|active\s+)?reminders?(?:\s+please)?[!. ]*$/i,
      },
    ],
    build: () => ({ type: 'tool', name: 'cancel_reminders', args: {}, reply: '', emotion: 'happy' }),
  }),

  Object.freeze({
    id: 'reminder_set',
    priority: 22,
    category: 'reminder',
    guards: [
      /https?:\/\//i,
      /^(?:幫我|帮我|請|请)?(?:(?:用\s*)?(?:google|谷歌|百度)\s*)?(?:搜尋|搜索|查一下|查詢|查询|找一下)\s+/i,
      /^(?:please\s+)?(?:search(?:\s+(?:the\s+)?web|\s+on\s+(?:google|baidu)|\s+(?:google|baidu)\s+for)?(?:\s+for)?|(?:google|baidu)\s+search|look\s+up|find\s+online)\s+/i,
      /\b(?:ago|popped\s+up|went\s+off|rang|fired|reminded\s+me)\b/i,
      /(?:剛才|刚才|剛剛|刚刚|已經|已经|(?:\d+|半|一|二|兩|两|三|四|五|六|七|八|九|十)\s*(?:秒鐘?|秒钟?|分鐘?|分钟?|小時|小时|個小時|个小时)\s*前)/,
    ],
    patterns: [
      { lang: 'zh', match: /(?:提醒|叫我|通知我)/ },
      { lang: 'en', match: /\b(?:remind\s+me|reminder|notify\s+me|alert\s+me)\b/i },
    ],
    build: ({ text, options, tr }, matched) => {
      const secs = parseDurationSeconds(text);
      if (secs <= 0) return null;
      const msg =
        matched.lang === 'zh'
          ? extractChineseReminderMessage(text)
          : extractEnglishReminderMessage(text);
      const finalMsg = msg || tr('assistant.reply.reminderDefaultMsg');
      return {
        type: 'tool',
        name: 'set_reminder',
        args: { seconds: secs, message: finalMsg.slice(0, 80) },
        reply: tr('assistant.reply.reminderSet', {
          duration: formatDuration(secs, options),
          message: finalMsg.slice(0, 40),
        }),
        emotion: 'happy',
      };
    },
  }),

  // 30-31. Pomodoro controls (stop precedes start)
  Object.freeze({
    id: 'pomodoro_stop',
    priority: 30,
    category: 'pomodoro',
    guards: [
      /https?:\/\//i,
      /^(?:幫我|帮我|請|请)?(?:(?:用\s*)?(?:google|谷歌|百度)\s*)?(?:搜尋|搜索|查一下|查詢|查询|找一下)\s+/i,
      /^(?:please\s+)?(?:search(?:\s+(?:the\s+)?web|\s+on\s+(?:google|baidu)|\s+(?:google|baidu)\s+for)?(?:\s+for)?|(?:google|baidu)\s+search|look\s+up|find\s+online)\s+/i,
    ],
    patterns: [
      {
        lang: 'zh',
        match:
          /^(?:幫我|帮我|請|请)?(?:把)?(?:結束|结束|關閉|关闭|停止|取消)(?:一下|目前|當前|当前|這輪|这轮|這個|这个|現在的|现在的)?(?:番茄鐘|番茄钟|專注(?:模式|計時)?|专注(?:模式|计时)?|計時|计时)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        match:
          /^(?:please\s+)?(?:stop|end|cancel|quit|close|finish)\s+(?:the\s+|my\s+)?(?:pomodoro(?:\s+timer)?|focus(?:\s+timer)?|break(?:\s+timer)?|timer)(?:\s+please)?[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'stop_pomodoro',
      args: {},
      reply: tr('assistant.reply.pomoStopped'),
      emotion: 'happy',
    }),
  }),

  Object.freeze({
    id: 'pomodoro_start',
    priority: 31,
    category: 'pomodoro',
    guards: [
      /https?:\/\//i,
      /^(?:幫我|帮我|請|请)?(?:(?:用\s*)?(?:google|谷歌|百度)\s*)?(?:搜尋|搜索|查一下|查詢|查询|找一下)\s+/i,
      /^(?:please\s+)?(?:search(?:\s+(?:the\s+)?web|\s+on\s+(?:google|baidu)|\s+(?:google|baidu)\s+for)?(?:\s+for)?|(?:google|baidu)\s+search|look\s+up|find\s+online)\s+/i,
    ],
    patterns: [
      {
        lang: 'zh',
        guards: [/(?:怎麼|怎么|如何|什麼|什么|為什麼|为什么|[？?])/],
        match:
          /^(?=.*(?:番茄鐘|番茄钟|專注|专注|短休息))(?=.*(?:開啟|开启|啟動|启动|開始|开始|開個|开个|開一|开一|來個|来个|來一|来一|倒數|倒数|休息|(?:開|开)(?:\s*\d|\s*(?:番茄|專注|专注|短休息)))).+$/,
      },
      {
        lang: 'en',
        guards: EN_POMODORO_NEGATION_GUARDS,
        match:
          /^(?:please\s+|can\s+you\s+|could\s+you\s+|let's\s+|lets\s+)?(?:start|begin|run|launch|open|set|do|take)\s+(?:a\s+|an\s+|the\s+|my\s+)?(?:(?:\d+(?:\.\d+)?|half\s+(?:an?\s+)?hour|twenty[- ]five|forty[- ]five|five|ten|fifteen|twenty|thirty|sixty)\s*[- ]?(?:hours?|hrs?|h|minutes?|mins?|m)\s+)?(?:pomodoro(?:\s+timer|\s+session)?|focus\s+(?:timer|session|mode)|short\s+break(?:\s+timer)?|break\s+timer)(?:\s+(?:for\s+)?.+)?[!.]*$/i,
      },
      {
        lang: 'en',
        guards: EN_POMODORO_NEGATION_GUARDS,
        match:
          /^(?:please\s+)?(?:(?:\d+(?:\.\d+)?)\s*[- ]?(?:hours?|hrs?|h|minutes?|mins?|m)\s+)?(?:pomodoro(?:\s+timer|\s+session)?|focus\s+(?:timer|session|mode)|break\s+timer)(?:\s+(?:for\s+)?(?:\d+(?:\.\d+)?\s*[- ]?(?:hours?|hrs?|h|minutes?|mins?|m)|half\s+(?:an?\s+)?hour))?(?:\s+please)?[!.]*$/i,
      },
      {
        lang: 'en',
        guards: EN_POMODORO_NEGATION_GUARDS,
        match:
          /^(?:please\s+)?(?:start|take|begin)\s+(?:a\s+)?(?:(?:\d+\s*[- ]?(?:min(?:ute)?s?|m)\s+)?(?:short\s+)?break)(?:\s+for\s+.+)?(?:\s+please)?[!.]*$/i,
      },
    ],
    build: ({ text, tr }) => {
      const isBreak = /休息|\bbreak\b/i.test(text);
      const secs = parseDurationSeconds(text);
      const minutes = secs >= 60 ? Math.round(secs / 60) : (isBreak ? 5 : 25);
      return {
        type: 'tool',
        name: 'start_pomodoro',
        args: { minutes, mode: isBreak ? 'break' : 'focus' },
        reply: isBreak
          ? tr('assistant.reply.pomoStartBreak', { minutes })
          : tr('assistant.reply.pomoStartFocus', { minutes }),
        emotion: 'happy',
      };
    },
  }),

  // 40-42. Music playback controls
  Object.freeze({
    id: 'music_next',
    priority: 40,
    category: 'music',
    patterns: [
      { lang: 'zh', match: /^(?:幫我|帮我|請|请)?(?:切歌|下一首|下首歌|換一首|换一首|播下一首|切下一首)[！!。.~～]?$/ },
      {
        lang: 'en',
        match: /^(?:please\s+)?(?:next\s+(?:song|track|music)|skip(?:\s+(?:this\s+)?(?:song|track))?|play\s+next)[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_music',
      args: { action: 'next' },
      reply: tr('assistant.reply.musicNext'),
      emotion: 'happy',
    }),
  }),

  Object.freeze({
    id: 'music_prev',
    priority: 41,
    category: 'music',
    patterns: [
      { lang: 'zh', match: /^(?:幫我|帮我|請|请)?(?:上一首|上首歌|播上一首|回上一首)[！!。.~～]?$/ },
      {
        lang: 'en',
        match: /^(?:please\s+)?(?:(?:prev|previous|last)\s+(?:song|track|music)|play\s+(?:prev|previous))[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_music',
      args: { action: 'prev' },
      reply: tr('assistant.reply.musicPrev'),
      emotion: 'happy',
    }),
  }),

  Object.freeze({
    id: 'music_toggle',
    priority: 42,
    category: 'music',
    patterns: [
      {
        lang: 'zh',
        match:
          /^(?:幫我|帮我|請|请)?(?:暫停音樂|暂停音乐|音樂暫停|音乐暂停|暫停播放|暂停播放|繼續播放|继续播放|恢復播放|恢复播放|播放音樂|播放音乐)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        match:
          /^(?:please\s+)?(?:(?:pause|resume|play|toggle)\s+(?:the\s+)?(?:music|song|track|playback)|play\s*\/?\s*pause)[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_music',
      args: { action: 'toggle' },
      reply: tr('assistant.reply.musicToggle'),
      emotion: 'happy',
    }),
  }),

  // 60-62. System Volume
  Object.freeze({
    id: 'volume_up',
    priority: 60,
    category: 'volume',
    patterns: [
      {
        lang: 'zh',
        match:
          /^(?:幫我|帮我|請|请)?(?:把)?(?:電腦|电脑|系統|系统)?音量(?:調大|调大|大一點|大一点|升高|提高|加)|^(?:大聲一點|大声一点)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        match:
          /^(?:please\s+)?(?:volume\s+up|turn\s+(?:the\s+)?volume\s+up|turn\s+up\s+(?:the\s+)?volume|(?:increase|raise)\s+(?:the\s+)?volume|louder)[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_volume',
      args: { action: 'up' },
      reply: tr('assistant.reply.volUp'),
      emotion: 'happy',
    }),
  }),

  Object.freeze({
    id: 'volume_down',
    priority: 61,
    category: 'volume',
    patterns: [
      {
        lang: 'zh',
        match:
          /^(?:幫我|帮我|請|请)?(?:把)?(?:電腦|电脑|系統|系统)?音量(?:調小|调小|小一點|小一点|降低|減|减)|^(?:小聲一點|小声一点)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        match:
          /^(?:please\s+)?(?:volume\s+down|turn\s+(?:the\s+)?volume\s+down|turn\s+down\s+(?:the\s+)?volume|(?:decrease|lower)\s+(?:the\s+)?volume|quieter|softer)[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_volume',
      args: { action: 'down' },
      reply: tr('assistant.reply.volDown'),
      emotion: 'happy',
    }),
  }),

  Object.freeze({
    id: 'volume_mute',
    priority: 62,
    category: 'volume',
    patterns: [
      {
        lang: 'zh',
        match: /^(?:幫我|帮我|請|请)?(?:系統|系统|電腦|电脑)?(?:靜音|静音|取消靜音|取消静音)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        match: /^(?:please\s+)?(?:(?:toggle\s+)?mute|unmute)(?:\s+(?:the\s+)?(?:system|volume|sound|audio))?[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_volume',
      args: { action: 'mute' },
      reply: tr('assistant.reply.volMute'),
      emotion: 'happy',
    }),
  }),

  // 70-73. Pet posture / theme / size
  Object.freeze({
    id: 'pet_sit',
    priority: 70,
    category: 'pet',
    patterns: [
      { lang: 'zh', match: /^(?:請|请|幫我|帮我)?(?:坐下|坐下來|坐下来|坐工作列|坐任务栏|休息一下)[！!。.~～]?$/ },
      {
        lang: 'en',
        match: /^(?:please\s+)?(?:sit(?:\s+down|\s+on\s+(?:the\s+)?taskbar)?|take\s+a\s+seat)[!.]*$/i,
      },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_pet',
      args: { posture: 'sitting' },
      reply: tr('assistant.reply.petSit'),
      emotion: 'sit',
    }),
  }),

  Object.freeze({
    id: 'pet_stand',
    priority: 71,
    category: 'pet',
    patterns: [
      { lang: 'zh', match: /^(?:請|请|幫我|帮我)?(?:站起來|站起来|起身|站立|站好)[！!。.~～]?$/ },
      { lang: 'en', match: /^(?:please\s+)?(?:stand(?:\s+up)?|get\s+up)[!.]*$/i },
    ],
    build: ({ tr }) => ({
      type: 'tool',
      name: 'control_pet',
      args: { posture: 'standing' },
      reply: tr('assistant.reply.petStand'),
      emotion: 'stand',
    }),
  }),

  Object.freeze({
    id: 'pet_theme',
    priority: 72,
    category: 'pet',
    patterns: [
      {
        lang: 'zh',
        value: 'ios-dark',
        replyKey: 'assistant.reply.petThemeDark',
        match: /^(?:幫我|帮我|請|请)?(?:換|换|切換|切换)(?:成|為|为)?(?:深色|暗色|黑暗|夜間|夜间|黑夜)(?:模式|主題|主题|外觀|外观)?[！!。.~～]?$/,
      },
      {
        lang: 'en',
        value: 'ios-dark',
        replyKey: 'assistant.reply.petThemeDark',
        match: /^(?:please\s+)?(?:(?:switch|change)\s+to\s+|use\s+|set\s+|enable\s+)?(?:dark|night)\s*(?:mode|theme)(?:\s+please)?[!.]*$/i,
      },
      {
        lang: 'zh',
        value: 'ios-light',
        replyKey: 'assistant.reply.petThemeLight',
        match: /^(?:幫我|帮我|請|请)?(?:換|换|切換|切换)(?:成|為|为)?(?:亮色|明亮|淺色|浅色|日間|日间|白天|白色)(?:模式|主題|主题|外觀|外观)?[！!。.~～]?$/,
      },
      {
        lang: 'en',
        value: 'ios-light',
        replyKey: 'assistant.reply.petThemeLight',
        match: /^(?:please\s+)?(?:(?:switch|change)\s+to\s+|use\s+|set\s+|enable\s+)?(?:light|bright|day)\s*(?:mode|theme)(?:\s+please)?[!.]*$/i,
      },
      {
        lang: 'zh',
        value: 'warm-editorial',
        replyKey: 'assistant.reply.petThemeWarm',
        match: /^(?:幫我|帮我|請|请)?(?:換|换|切換|切换)(?:成|為|为)?(?:系統推薦|系统推荐|推薦|推荐|暖白|暖色)(?:模式|主題|主题|外觀|外观)?[！!。.~～]?$/,
      },
      {
        lang: 'en',
        value: 'warm-editorial',
        replyKey: 'assistant.reply.petThemeWarm',
        match: /^(?:please\s+)?(?:(?:switch|change)\s+to\s+|use\s+|set\s+|enable\s+)?(?:warm|recommended|editorial)\s*(?:mode|theme)(?:\s+please)?[!.]*$/i,
      },
      {
        lang: 'zh',
        value: 'custom',
        replyKey: 'assistant.reply.petThemeCustom',
        match: /^(?:幫我|帮我|請|请)?(?:換|换|切換|切换)(?:成|為|为)?(?:自訂|自定|自設|自设|自定义)(?:色彩|顏色|颜色|主題|主题)?[！!。.~～]?$/,
      },
      {
        lang: 'en',
        value: 'custom',
        replyKey: 'assistant.reply.petThemeCustom',
        match: /^(?:please\s+)?(?:(?:switch|change)\s+to\s+|use\s+|set\s+|enable\s+)?custom\s*(?:color\s*)?(?:mode|theme)(?:\s+please)?[!.]*$/i,
      },
    ],
    build: ({ tr }, matched) => ({
      type: 'tool',
      name: 'control_pet',
      args: { theme: matched.pattern.value },
      reply: tr(matched.pattern.replyKey),
      emotion: 'happy',
    }),
  }),

  Object.freeze({
    id: 'pet_size',
    priority: 73,
    category: 'pet',
    patterns: [
      {
        lang: 'zh',
        value: 'large',
        replyKey: 'assistant.reply.petSizeLarge',
        match: /^(?:幫我|帮我|請|请)?(?:變大|变大|放大|大一點|大一点|大尺寸)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        value: 'large',
        replyKey: 'assistant.reply.petSizeLarge',
        match: /^(?:please\s+)?(?:(?:pet\s+)?size\s+large|large\s+size|(?:make\s+)?bigger|grow)(?:\s+please)?[!.]*$/i,
      },
      {
        lang: 'zh',
        value: 'small',
        replyKey: 'assistant.reply.petSizeSmall',
        match: /^(?:幫我|帮我|請|请)?(?:變小|变小|縮小|缩小|小一點|小一点|小尺寸)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        value: 'small',
        replyKey: 'assistant.reply.petSizeSmall',
        match: /^(?:please\s+)?(?:(?:pet\s+)?size\s+small|small\s+size|(?:make\s+)?smaller|shrink|mini)(?:\s+please)?[!.]*$/i,
      },
      {
        lang: 'zh',
        value: 'medium',
        replyKey: 'assistant.reply.petSizeMedium',
        match: /^(?:幫我|帮我|請|请)?(?:中尺寸|正常大小|標準大小|标准大小|恢復大小|恢复大小|中等大小)[！!。.~～]?$/,
      },
      {
        lang: 'en',
        value: 'medium',
        replyKey: 'assistant.reply.petSizeMedium',
        match: /^(?:please\s+)?(?:(?:pet\s+)?size\s+medium|(?:medium|normal|default)\s+size|reset\s+size)(?:\s+please)?[!.]*$/i,
      },
    ],
    build: ({ tr }, matched) => ({
      type: 'tool',
      name: 'control_pet',
      args: { size: matched.pattern.value },
      reply: tr(matched.pattern.replyKey),
      emotion: 'happy',
    }),
  }),

  // 80. System vitals check
  Object.freeze({
    id: 'system_status',
    priority: 80,
    category: 'system',
    patterns: [
      {
        lang: 'zh',
        match:
          /^(?:(?:幫我|帮我|請|请)?(?:看|查看|檢查|检查))?(?:目前|當前|当前)?(?:電腦|电脑|系統|系统)?(?:狀態|状态|效能|性能|cpu|ram|記憶體|内存)[？?！!。.]?$/i,
      },
      {
        lang: 'en',
        match:
          /^(?:please\s+)?(?:(?:check|show|view|get)\s+)?(?:my\s+|current\s+)?(?:(?:system|computer|pc)\s+(?:status|stats|info|health|performance)|(?:cpu|ram|memory)\s+(?:usage|status|stats)|check\s+(?:cpu|ram|memory))[?!.]*$/i,
      },
    ],
    build: () => ({ type: 'tool', name: 'get_system_status', args: {}, reply: '', emotion: 'happy' }),
  }),

  // 90. Web search -> Safe Confirmation Card with locale-aware default engine
  Object.freeze({
    id: 'web_search',
    priority: 90,
    category: 'search',
    patterns: [
      {
        lang: 'zh',
        kind: 'verb_zh',
        guards: [/^(?:搜尋引擎|搜索引擎)[？?！!。.]?$/],
        match: /^(?:幫我|帮我|請|请)?(?:(?:用\s*)?(google|谷歌|百度)\s*)?(?:搜尋|搜索|查一下|查詢|查询|找一下)\s*(.+)$/i,
      },
      {
        lang: 'en',
        kind: 'en',
        match:
          /^(?:please\s+)?(?:search(?:\s+(?:the\s+)?web|\s+on\s+(google|baidu)|\s+(google|baidu)\s+for)?(?:\s+for)?|(google|baidu)\s+search|look\s+up|find\s+online)\s+(.+)$/i,
      },
      {
        lang: 'zh',
        kind: 'engine_zh',
        guards: [
          /(?:怎麼|怎么|如何|什麼|什么|為什麼|为什么|嗎|吗|[？?])/,
          /\b(?:is|are|was|were|has|have|had|can|could|will|would|does|did|doesn't|didn't)\b/i,
          /^(?:google|谷歌|百度)\s+(?:是|的|很|太|真|好|會|会|有|在|不|沒|没|被|把|翻譯|翻译)/i,
        ],
        match: /^(?:幫我|帮我|請|请)?(google|谷歌|百度)(?:\s+|一下\s*)(.+)$/i,
      },
    ],
    build: ({ locale, tr }, matched) => {
      const m = matched.match;
      let queryRaw = '';
      let explicitRaw = '';
      if (matched.pattern.kind === 'en') {
        explicitRaw = m[1] || m[2] || m[3] || '';
        queryRaw = m[4] || '';
      } else {
        explicitRaw = m[1] || '';
        queryRaw = m[2] || '';
      }
      const query = queryRaw.trim().replace(/[?!.。？！]+$/, '').slice(0, 120);
      if (!query) return null;
      const action = buildLocalizedSearchAction(query, {
        locale,
        explicitEngine: detectExplicitSearchEngine(explicitRaw),
        tr,
      });
      return {
        type: 'confirm',
        action,
        reply: tr('assistant.reply.searchConfirm', { query }),
        emotion: 'happy',
      };
    },
  }),

  // 95. Open website or allowlisted Windows app -> Safe Confirmation Card
  Object.freeze({
    id: 'open_target',
    priority: 95,
    category: 'open',
    guards: [/(?:怎麼|怎么|如何|什麼|什么|為什麼|为什么|嗎|吗|[？?])/],
    patterns: [
      { lang: 'zh', match: /^(?:幫我|帮我|請|请)?(?:打開|打开|開啟|开启|啟動|启动|開個?|开个?)\s*(.+)$/ },
      { lang: 'en', match: /^(?:please\s+)?(?:open|launch|start|run|go\s+to)\s+(.+)$/i },
    ],
    build: ({ options, tr }, matched) => {
      const rawCandidate = String((matched.match && matched.match[1]) || '').trim();
      if (!rawCandidate) return null;
      const targetName = /^https?:\/\//i.test(rawCandidate)
        ? rawCandidate.replace(/[！。？～]+$/, '').trim()
        : rawCandidate.replace(/[！!。.~～?？]+$/, '').trim();
      const resolved = resolveSafeTarget(targetName, { ...options, source: 'user' });
      if (!resolved) return null;
      return {
        type: 'confirm',
        action: resolved,
        reply: tr('assistant.reply.openConfirm', { title: resolved.title }),
        emotion: 'happy',
      };
    },
  }),
]);

function evaluateIntentRule(rule, ctx) {
  if (!rule || !Array.isArray(rule.patterns)) return null;
  if (Array.isArray(rule.guards) && rule.guards.some((re) => re.test(ctx.text))) {
    return null;
  }
  for (let i = 0; i < rule.patterns.length; i += 1) {
    const pat = rule.patterns[i];
    if (!pat || !pat.match) continue;
    if (Array.isArray(pat.guards) && pat.guards.some((re) => re.test(ctx.text))) {
      continue;
    }
    const m = ctx.text.match(pat.match);
    if (!m) continue;
    const result = rule.build(ctx, { match: m, lang: pat.lang || 'common', pattern: pat, index: i });
    if (result) {
      return { ...result, intent: rule.id };
    }
  }
  return null;
}

function matchLocalCommand(rawText, options = {}) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const ctx = {
    text,
    low: text.toLowerCase(),
    locale: normalizeAssistantLocale(options && options.locale),
    options,
    tr: createAssistantTranslator(options),
  };

  for (const rule of INTENT_GRAMMAR) {
    const matched = evaluateIntentRule(rule, ctx);
    if (matched) return matched;
  }

  return null;
}

module.exports = {
  ALLOWLISTED_SITES,
  ALLOWLISTED_APPS,
  LOCALE_SITE_URLS,
  LOCALE_SEARCH_ENGINES,
  INTENT_GRAMMAR,
  normalizeAssistantLocale,
  resolveSiteUrl,
  buildLocalizedSearchAction,
  isAllowlistedSiteHost,
  isPrivateOrReservedHost,
  isIpLiteral,
  parseDurationSeconds,
  formatDuration,
  resolveSafeTarget,
  matchLocalCommand,
};
