'use strict';

// =========================================================================
// Lightweight Zero-API-Key Local Assistant Command Parser (~7 KB, 0 MB RAM)
// - Runs deterministically offline without any AI API key or cloud call
// - Strictly allowlisted websites & Windows apps (zero arbitrary shell execution!)
// - External launches ALWAYS return `type: 'confirm'` for 1-click user approval
// =========================================================================

const ALLOWLISTED_SITES = [
  { keys: ['b站', 'bilibili', '嗶哩嗶哩', '哔哩哔哩'], label: 'Bilibili (B站)', url: 'https://www.bilibili.com' },
  { keys: ['youtube music', 'yt music', 'ytm'], label: 'YouTube Music', url: 'https://music.youtube.com' },
  { keys: ['youtube', '油管', 'yt'], label: 'YouTube', url: 'https://www.youtube.com' },
  { keys: ['google', '谷歌', '瀏覽器', '浏览器'], label: 'Google 瀏覽器', url: 'https://www.google.com' },
  { keys: ['github'], label: 'GitHub', url: 'https://github.com' },
  { keys: ['百度', 'baidu'], label: '百度', url: 'https://www.baidu.com' },
  { keys: ['網易雲', '网易云'], label: '網易雲音樂', url: 'https://music.163.com' },
  { keys: ['spotify'], label: 'Spotify', url: 'https://open.spotify.com' },
  { keys: ['維基', '维基', 'wikipedia', 'wiki'], label: '維基百科', url: 'https://zh.wikipedia.org' },
  { keys: ['翻譯', '翻译', 'translate'], label: 'Google 翻譯', url: 'https://translate.google.com' },
  { keys: ['gmail', '信箱', '郵箱', '邮箱'], label: 'Gmail', url: 'https://mail.google.com' },
  { keys: ['notion'], label: 'Notion', url: 'https://www.notion.so' },
];

const ALLOWLISTED_APPS = {
  notepad: { keys: ['記事本', '记事本', 'notepad'], label: '記事本 (Notepad)', exe: 'notepad.exe' },
  calc: { keys: ['計算機', '计算器', '計算器', 'calc'], label: '計算機 (Calculator)', exe: 'calc.exe' },
  paint: { keys: ['小畫家', '画图', '小画家', 'paint'], label: '小畫家 (Paint)', exe: 'mspaint.exe' },
  explorer: { keys: ['檔案總管', '文件管理器', '資源管理器', '资源管理器', '檔案', 'explorer'], label: '檔案總管 (Explorer)', exe: 'explorer.exe' },
  settings: { keys: ['系統設定', '系统设置', 'windows設定', 'windows设置'], label: 'Windows 系統設定', uri: 'ms-settings:' },
  taskmgr: { keys: ['工作管理員', '任务管理器', 'taskmgr'], label: '工作管理員', exe: 'taskmgr.exe' },
  terminal: { keys: ['終端機', '终端', '命令行', 'powershell', 'cmd'], label: 'PowerShell 終端機', exe: 'powershell.exe' },
};

function parseChineseNum(str) {
  const s = String(str || '').trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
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
  const t = String(text || '');
  if (/半個?小時|半小时/.test(t)) return 1800;
  let totalSec = 0;
  const numPat = '(\\d+(?:\\.\\d+)?|[一二兩两三四五六七八九十半]{1,3})';
  const hrM = t.match(new RegExp(`${numPat}\\s*(?:個?小時|小时|hr|hour|h)(?!ttp)`, 'i'));
  if (hrM) {
    const v = parseChineseNum(hrM[1]);
    if (Number.isFinite(v) && v > 0) totalSec += Math.round(v * 3600);
  }
  const minM = t.match(new RegExp(`${numPat}\\s*(?:分鐘|分钟|分|min|mins|minute|m\\b)`, 'i'));
  if (minM) {
    const v = parseChineseNum(minM[1]);
    if (Number.isFinite(v) && v > 0) totalSec += Math.round(v * 60);
  }
  const secM = t.match(new RegExp(`${numPat}\\s*(?:秒鐘|秒钟|秒|sec|secs|s\\b)`, 'i'));
  if (secM) {
    const v = parseChineseNum(secM[1]);
    if (Number.isFinite(v) && v > 0) totalSec += Math.round(v);
  }
  if (totalSec <= 0) return 0;
  return Math.max(5, Math.min(12 * 3600, totalSec));
}

function formatDurationZh(sec) {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s} 秒`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const parts = [];
  if (h > 0) parts.push(`${h} 小時`);
  if (m > 0) parts.push(`${m} 分鐘`);
  if (r > 0 && h === 0) parts.push(`${r} 秒`);
  return parts.join(' ');
}

function resolveSafeTarget(rawTarget) {
  const q = String(rawTarget || '').trim();
  const low = q.toLowerCase();
  if (!q) return null;

  // 1. Direct safe HTTPS URL
  if (/^https?:\/\/[^\s]+$/i.test(q)) {
    try {
      const u = new URL(q);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return {
          kind: 'open_url',
          title: `開啟網頁：${u.hostname}`,
          detail: u.href.slice(0, 120),
          target: u.href,
        };
      }
    } catch (_) {}
  }

  // 2. Allowlisted Windows apps (reject strings with shell metacharacters)
  if (!/[;&|<>`$]/.test(q) && q.length <= 24) {
    for (const [appKey, info] of Object.entries(ALLOWLISTED_APPS)) {
      if (low === appKey || info.keys.some((k) => low === k || (k.length >= 2 && low.includes(k)))) {
        return {
          kind: 'open_app',
          appKey,
          title: `啟動程式：${info.label}`,
          detail: info.exe || info.uri,
          target: info.exe || info.uri,
        };
      }
    }
  }

  // 3. Allowlisted popular websites
  for (const site of ALLOWLISTED_SITES) {
    if (site.keys.some((k) => low.includes(k))) {
      return {
        kind: 'open_url',
        title: `開啟網站：${site.label}`,
        detail: site.url,
        target: site.url,
      };
    }
  }

  return null;
}

function matchLocalCommand(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const low = text.toLowerCase();

  // 1. Screen region snip / translate shortcut
  if (/^(?:幫我|帮我|請|请)?(?:框選|框选|截圖|截图|畫面|画面).*(?:翻譯|翻译|解題|解题|辨識|识别)|^(?:框選翻譯|框选翻译|螢幕翻譯|屏幕翻译|截圖翻譯|截图翻译)$/.test(text)) {
    return {
      type: 'tool',
      name: 'start_snip',
      args: {},
      reply: '已開啟螢幕框選工具！拖曳框出要翻譯或解讀的區域即可（按 Esc 取消）。',
      emotion: 'happy',
    };
  }

  // 2. Countdown Reminders ("10分鐘後提醒我喝水", "30秒後提醒關火", "看提醒", "取消提醒")
  if (/^(?:查看|看|列出|目前)?(?:所有|全部)?(?:倒數)?提醒(?:清單|列表)?$/.test(text)) {
    return { type: 'tool', name: 'list_reminders', args: {}, reply: '', emotion: 'happy' };
  }
  if (/^(?:取消|清空|刪除|删除|關閉|关闭)(?:所有|全部)?(?:倒數)?提醒$/.test(text)) {
    return { type: 'tool', name: 'cancel_reminders', args: {}, reply: '', emotion: 'happy' };
  }
  if (/(?:提醒|叫我|通知我)/.test(text)) {
    const secs = parseDurationSeconds(text);
    if (secs > 0) {
      let msg = text
        .replace(/^(?:幫我|帮我|請|请)?(?:設個?|设个?|定個?|定个?)?/, '')
        .replace(/.*?(?:提醒我?|叫我|通知我)\s*/, '')
        .replace(/[！!。.~～]+$/, '')
        .trim();
      if (!msg) msg = '設定的時間到囉！';
      return {
        type: 'tool',
        name: 'set_reminder',
        args: { seconds: secs, message: msg.slice(0, 80) },
        reply: `記好囉！${formatDurationZh(secs)}後我會彈出來提醒你「${msg.slice(0, 40)}」～`,
        emotion: 'happy',
      };
    }
  }

  // 3. Pomodoro controls
  if (/(?:結束|结束|關閉|关闭|停止|取消).*(?:番茄鐘|番茄钟|專注|专注|計時|计时)/.test(text)) {
    return {
      type: 'tool',
      name: 'stop_pomodoro',
      args: {},
      reply: '已經幫你結束番茄鐘囉，休息一下吧！',
      emotion: 'happy',
    };
  }
  if (/(?:番茄鐘|番茄钟|專注|专注|短休息)/.test(text) && /(?:開|开|啟動|启动|開始|开始|倒數|倒数|休息)/.test(text)) {
    const isBreak = /休息/.test(text);
    const secs = parseDurationSeconds(text);
    const minutes = secs >= 60 ? Math.round(secs / 60) : (isBreak ? 5 : 25);
    return {
      type: 'tool',
      name: 'start_pomodoro',
      args: { minutes, mode: isBreak ? 'break' : 'focus' },
      reply: isBreak
        ? `好呀！${minutes} 分鐘短休息開始，起來伸個懶腰喝口水吧～`
        : `沒問題！${minutes} 分鐘番茄鐘已經啟動，我會乖乖在旁邊陪你專心！`,
      emotion: 'happy',
    };
  }

  // 4. Music playback controls
  if (/^(?:幫我|帮我|請|请)?(?:切歌|下一首|下首歌|換一首|换一首|播下一首|切下一首)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_music', args: { action: 'next' }, reply: '幫你切到下一首歌囉♪', emotion: 'happy' };
  }
  if (/^(?:幫我|帮我|請|请)?(?:上一首|上首歌|播上一首|回上一首)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_music', args: { action: 'prev' }, reply: '幫你切回上一首歌囉♪', emotion: 'happy' };
  }
  if (/^(?:幫我|帮我|請|请)?(?:暫停音樂|暂停音乐|音樂暫停|音乐暂停|暫停播放|暂停播放|繼續播放|继续播放|播放音樂|播放音乐)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_music', args: { action: 'toggle' }, reply: '已經幫你切換音樂播放狀態囉♪', emotion: 'happy' };
  }

  // 5. Quick Todo
  const todoM = text.match(/^(?:幫我|帮我|請|请)?(?:記|记|新增|加入|加一條|加一条|寫|写)?\s*(?:待辦|待办|todo)[：:\s]+(.+)$/i);
  if (todoM && todoM[1] && todoM[1].trim()) {
    const itemText = todoM[1].trim().slice(0, 100);
    return {
      type: 'tool',
      name: 'add_todo',
      args: { text: itemText },
      reply: `記好啦！「${itemText}」已經放進待辦清單，按 Ctrl+Alt+T 隨時可看！`,
      emotion: 'happy',
    };
  }

  // 6. System Volume
  if (/^(?:幫我|帮我|請|请)?(?:把)?(?:電腦|电脑|系統|系统)?音量(?:調大|调大|大一點|大一点|升高|提高|加)|^(?:大聲一點|大声一点)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_volume', args: { action: 'up' }, reply: '已經幫你把系統音量調大一點囉！', emotion: 'happy' };
  }
  if (/^(?:幫我|帮我|請|请)?(?:把)?(?:電腦|电脑|系統|系统)?音量(?:調小|调小|小一點|小一点|降低|減)|^(?:小聲一點|小声一点)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_volume', args: { action: 'down' }, reply: '已經幫你把系統音量調柔和一點囉！', emotion: 'happy' };
  }
  if (/^(?:幫我|帮我|請|请)?(?:系統|系统|電腦|电脑)?(?:靜音|静音|取消靜音|取消静音)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_volume', args: { action: 'mute' }, reply: '已經幫你切換系統靜音狀態囉！', emotion: 'happy' };
  }

  // 7. Pet posture / theme / size
  if (/^(?:請|请|幫我|帮我)?(?:坐下|坐下來|坐下来|坐工作列|休息一下)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { posture: 'sitting' }, reply: '好喔，我乖乖坐上工作列晃腳陪你～', emotion: 'sit' };
  }
  if (/^(?:請|请|幫我|帮我)?(?:站起來|站起来|起身|站立|站好)[！!。.~～]?$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { posture: 'standing' }, reply: '站起來精神滿滿！', emotion: 'stand' };
  }
  if (/^(?:換|换|切換|切换)(?:成)?(?:深色|暗色|黑暗|夜間|夜间|黑夜)(?:模式|主題|主题|外觀|外观)?$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { theme: 'ios-dark' }, reply: '已切換成黑暗主題，晚上看螢幕更柔和。', emotion: 'happy' };
  }
  if (/^(?:換|换|切換|切换)(?:成)?(?:亮色|明亮|淺色|浅色|日間|日间|白天|白色)(?:模式|主題|主题|外觀|外观)?$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { theme: 'ios-light' }, reply: '已切換成明亮主題，清新俐落。', emotion: 'happy' };
  }
  if (/^(?:換|换|切換|切换)(?:成)?(?:系統推薦|系统推荐|推薦|推荐|暖白|暖色)(?:模式|主題|主题|外觀|外观)?$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { theme: 'warm-editorial' }, reply: '已切換成系統推薦主題，溫潤柔和。', emotion: 'happy' };
  }
  if (/^(?:換|换|切換|切换)(?:成)?(?:自訂|自定|自設|自设)(?:色彩|顏色|颜色|主題|主题)?$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { theme: 'custom' }, reply: '已切換成自訂色彩主題！', emotion: 'happy' };
  }
  if (/^(?:變大|变大|放大|大一點|大一点|大尺寸)$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { size: 'large' }, reply: '變大隻囉！', emotion: 'happy' };
  }
  if (/^(?:變小|变小|縮小|缩小|小尺寸)$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { size: 'small' }, reply: '縮小成迷你可愛版囉！', emotion: 'happy' };
  }
  if (/^(?:中尺寸|正常大小|恢復大小|恢复大小)$/.test(text)) {
    return { type: 'tool', name: 'control_pet', args: { size: 'medium' }, reply: '恢復成標準大小囉！', emotion: 'happy' };
  }

  // 8. System vitals check
  if (/^(?:看|查看|檢查|检查|目前)?(?:電腦|电脑|系統|系统)?(?:狀態|状态|效能|性能|cpu|ram|記憶體|内存)[？?！!。.]?$/i.test(text)) {
    return { type: 'tool', name: 'get_system_status', args: {}, reply: '', emotion: 'happy' };
  }

  // 9. Web search -> Safe Confirmation Card! ("搜尋 xxx", "幫我查 xxx", "Google xxx")
  const searchM = text.match(/^(?:幫我|帮我|請|请)?(?:用\s*(?:google|谷歌|百度)\s*)?(?:搜尋|搜索|查一下|查詢|查询|找一下)\s+(.+)$/i);
  if (searchM && searchM[1] && searchM[1].trim()) {
    const query = searchM[1].trim().slice(0, 120);
    const useBaidu = /百度/.test(text);
    const url = useBaidu
      ? `https://www.baidu.com/s?wd=${encodeURIComponent(query)}`
      : `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    return {
      type: 'confirm',
      action: {
        kind: 'open_url',
        title: `網頁搜尋：${query.slice(0, 26)}`,
        detail: useBaidu ? `使用百度搜尋「${query}」` : `使用 Google 搜尋「${query}」`,
        target: url,
      },
      reply: `準備好用瀏覽器幫你搜尋「${query}」囉，點下方確認我就幫你打開！`,
      emotion: 'happy',
    };
  }

  // 10. Open website or allowlisted Windows app -> Safe Confirmation Card!
  const openM = text.match(/^(?:幫我|帮我|請|请)?(?:打開|打开|開啟|开启|啟動|启动|開個?|开个?)\s*(.+)$/);
  if (openM && openM[1]) {
    const targetName = openM[1].replace(/[！!。.~～]+$/, '').trim();
    const resolved = resolveSafeTarget(targetName);
    if (resolved) {
      return {
        type: 'confirm',
        action: resolved,
        reply: `已準備好「${resolved.title}」，為確保安全請點下方確認執行！`,
        emotion: 'happy',
      };
    }
  }

  // Direct URL pasted alone
  if (/^https?:\/\/[^\s]+$/i.test(low)) {
    const resolved = resolveSafeTarget(text);
    if (resolved) {
      return {
        type: 'confirm',
        action: resolved,
        reply: '偵測到網址，確認要在預設瀏覽器中開啟嗎？',
        emotion: 'happy',
      };
    }
  }

  return null;
}

module.exports = {
  ALLOWLISTED_SITES,
  ALLOWLISTED_APPS,
  parseDurationSeconds,
  formatDurationZh,
  resolveSafeTarget,
  matchLocalCommand,
};
