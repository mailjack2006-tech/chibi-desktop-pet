# Plugins Directory / 外掛擴充資料夾

無需修改核心程式碼 `main.js` 或 `renderer.js`，只要將外掛資料夾放入此目錄，並在「**Chibi 控制中心 → 外掛擴充**」點一下開關即可啟用！

## 如何製作一個 20 行極簡外掛 / Create a Plugin in 2 Minutes

在 `plugins/` 內新建資料夾（例如 `plugins/my_widget/`），放入兩個檔案：

### 1. `manifest.json`（支援多語系 `i18n`）
```json
{
  "id": "my_widget",
  "name": "我的小工具",
  "version": "1.0.0",
  "author": "YourName",
  "description": "在桌寵旁顯示自訂提示膠囊",
  "icon": "spark",
  "entry": "index.js",
  "settingsSchema": [
    {
      "key": "note",
      "label": "顯示文字",
      "type": "text",
      "placeholder": "輸入想顯示的短句",
      "default": "專注中，加油！"
    }
  ],
  "i18n": {
    "zh-CN": {
      "name": "我的小工具",
      "description": "在桌宠旁显示自定义提示胶囊",
      "fields": {
        "note": {
          "label": "显示文字",
          "placeholder": "输入想显示的短句",
          "default": "专注中，加油！"
        }
      }
    },
    "en": {
      "name": "My Widget",
      "description": "Show a custom status capsule beside your pet",
      "fields": {
        "note": {
          "label": "Display Text",
          "placeholder": "Enter a short note",
          "default": "Staying focused!"
        }
      }
    }
  }
}
```

- 支援的欄位型別 `type`：`text`、`textarea`、`date`、`number`、`url`（最多 8 個設定欄位）。
- 社群第三方外掛建議使用 `manifest.i18n`（支援 `zh-HK`、`zh-CN`、`en`）覆寫名稱、說明與設定欄位的 `label` / `placeholder` / `default`；內建外掛亦可使用宿主字典鍵 `nameKey`、`descriptionKey`、`labelKey`、`placeholderKey`、`defaultKey`。

### 2. `index.js`（純同步 `render(config, context)`）
```js
module.exports = {
  render(config, context) {
    const isEn = context.locale === 'en';
    const fallbackTitle = isEn ? 'Staying focused' : '專注中';
    return {
      icon: 'spark', // 'spark' | 'calendar' | 'link'
      badge: context.timeStr || '',
      title: (config && config.note) || fallbackTitle,
      subtitle: '',
      actions: [
        // 選填：最多 6 個按鈕，支援安全外部連結（HTTP/HTTPS）或宣告式白名單桌寵動作
        { label: 'GitHub', url: 'https://github.com' },
        { label: '專注 25m', action: 'start_pomodoro', payload: { mode: 'focus', minutes: 25 } },
        { label: '問問桌寵', action: 'open_chat', payload: { tab: 'chat' } },
        { label: '記待辦', action: 'add_todo', payload: { text: '檢查今日進度' } },
        { label: '慶祝一下', action: 'celebrate', payload: { message: '幹得好！' } }
      ]
    };
  }
};
```

#### 安全宣告式桌寵動作（`actions[]` 白名單）
除外部安全連結 `{ label, url }`（僅允許 `https://` / `http://`、不含帳密、上限 2048 字元）外，外掛還可宣告以下 4 種白名單桌寵聯動動作（由主程序二次消毒並校驗該動作確屬目前啟用外掛所宣告後才執行）：

| `action` | `payload` 欄位 | 說明與限制 |
| :--- | :--- | :--- |
| `start_pomodoro` | `{ mode?: 'focus' \| 'break', minutes?: number }` | 啟動番茄鐘；`focus` 限制 1–120 分鐘（預設 25），`break` 限制 1–30 分鐘（預設 5） |
| `open_chat` | `{ tab?: 'chat' \| 'settings' }` | 開啟並聚焦桌寵對話與本機助理視窗（預設 `'chat'`） |
| `add_todo` | `{ text: string }` | 將指定項目加入桌寵待辦清單（必填、自動去除控制字元、上限 120 字元）並同步待辦視窗 |
| `celebrate` | `{ message?: string }` | 觸發桌寵慶祝跳躍與粒子特效，可選附帶短提示吐司（上限 64 字元） |

#### `context` 傳入欄位
- `context.timeStr`：目前本地時間字串（`HH:mm`）。
- `context.platform`：執行平台（`win32` / `darwin` / 其他）。
- `context.locale`：目前介面語系（`'zh-HK'`、`'zh-CN'` 或 `'en'`）。
- `context.i18n`：該外掛對應語系的翻譯字典物件（內建外掛由宿主注入 `locales/*.json` 的 `plugins.<id>` 鍵值；第三方外掛為空物件 `{}`，可依 `context.locale` 自行回傳對應文案）。

## 沙盒安全與執行限制 / Sandbox & Runtime Limits

為保護主程序穩定性與系統安全，所有外掛均在 **按需 `worker_threads` 獨立執行緒 ＋ 同步 Node `vm` 沙盒** 雙層隔離環境中執行，並套用以下限制：

- **按需 `worker_threads` 進階隔離**：僅於有啟用 JS 外掛時才動態啟動獨立背景執行緒（不繼承宿主環境變數 `env: {}`，且配置 64 MB 舊生代記憶體上限）；即使外掛發生重度運算、微任務異常或無窮迴圈，也絕不阻塞 Electron 主程序或影響托盤／視窗操作。
- **純同步 VM 沙盒**：Worker 內部仍為每個外掛建立獨立 `vm` 上下文並以 `vm.compileFunction` 編譯，不提供 `require`、`fs`、`process`、網路 API、計時器、`eval` / `new Function`、WebAssembly，且遮蔽同步外掛不需要的 `Promise`。
- **逾時與熔斷保護（Circuit Breaker）**：初始化或每次 `render()` 單次逾時上限為 **400 ms**（含主程序硬性超時強殺 Worker 備援）。若初始化失敗、單次逾時，或連續 **2 次** `render()` 拋錯，該外掛將自動熔斷停用並於控制中心顯示錯誤（不影響其他正常外掛），修復程式後點擊「**重新掃描外掛**」即可恢復。
- **檔案與輸出大小上限**：`manifest.json` 與入口程式檔各自上限 **256 KB**；`render()` 序列化輸出上限 **64 KB**；單一連結上限 **2048 字元**且最多 **6 個**動作按鈕。
- **路徑與符號連結防護**：外掛資料夾、清單與入口程式均由主程序端拒絕符號連結（symlink）並以真實路徑驗證不越界後才送入 Worker，Worker 本身完全不接觸磁碟檔案系統。
- **零背景記憶體佔用**：外掛膠囊會自動套用使用者目前的四套主題（明亮／黑暗／系統推薦／自訂 RGB 色彩）；當所有 JS 外掛停用或靜態展示時，系統會立即終止 Worker 並釋放上下文、佔用 0 MB 背景記憶體。
