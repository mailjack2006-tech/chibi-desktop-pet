<div align="center">
  <img src="./assets/app_icon.png" alt="Chibi Desktop Pet Engine Icon" width="112" height="112" />
  <h1>Chibi Desktop Pet Engine</h1>
  <p>
    <strong>純引擎開源版 · 跨平台（Windows + macOS）模組化桌寵與智慧助理引擎</strong><br />
    <em>Open-Source WebGL2 Live2D-Style Desktop Pet Engine, <code>.chibipack</code> Installer, Plugin Architecture &amp; BYOK AI Assistant (Zero Third-Party Art Bundled)</em>
  </p>
  <p>
    <a href="#快速開始--quick-start">快速開始</a> •
    <a href="#核心功能--key-features">核心功能</a> •
    <a href="#一鍵安裝-chibipack-與台詞劇本--chibipack--dialogues">角色包與台詞</a> •
    <a href="#外掛擴充系統--plugins-architecture">外掛系統</a> •
    <a href="#專案模組架構--modular-architecture">模組架構</a> •
    <a href="#版權聲明與免責條款--copyright--disclaimer">版權聲明</a>
  </p>
</div>

---

## 關於本專案 / About

**Chibi Desktop Pet Engine** 是一套以 **Electron + WebGL2 + 自訂物理網格變形著色器** 打造、**「核心引擎、平台適配、角色素材與外掛完全分離」**的開源桌面桌寵與效率助理引擎。

本儲存庫僅開源**純引擎程式碼、示範外掛與原創幾何應用程式圖示**，**完全不包含任何第三方角色立繪**。啟動後可透過控制中心**直接拖放單檔 `.chibipack`** 或透過內建「**角色包調校工作台（Rig Studio）**」匯入 1～9 張自己創作或已取得合法授權的透明 PNG 立繪，即刻享有呼吸律動、眼球跟隨、拎起擺盪、工作列坐姿晃腳、捏臉互動與自訂角色台詞劇本。

---

## 核心功能 / Key Features

1. **WebGL2 動態物理引擎與視覺化工作台**
   - 支援 1～9 張透明去背 PNG、單圖無果凍精靈模式、參數化骨架與高舉分層渲染；工作台支援 2× 臉部縮放點選眼珠／臉頰／基準線、即時轉眼測試與一鍵打包 `.chibipack`。
   - 支援待機降幀（30fps / 60fps）、電源省電適配、全螢幕遊戲與影片自動隱藏停渲染、多螢幕停靠與滑鼠穿透鎖定。
   - 支援 **三語即時切換**（繁體中文／簡體中文／English）與 GitHub Releases **一鍵同步更新**（SHA-256 校驗＋事務式回滾，完整保留角色包與設定）。
2. **一鍵拖放 `.chibipack` 安裝與自訂 `dialogues.json` 劇本**
   - 純 Node 內建 `zlib` 零依賴 ZIP 打包與安全解壓（內建抗 Zip-Slip 驗證與 50 MB 上限）。
   - 每個角色可獨立在控制中心編輯整點提醒、摸頭反應、捏臉反抗、問候語與節日彩蛋台詞。
3. **雙層沙盒隔離的 `plugins/` 外掛系統**
   - 採用 `worker_threads`＋`vm` 隔離架構；只要放入 `plugins/<id>/manifest.json`＋`index.js` 即可在控制中心「**外掛擴充**」一鍵開關並自動產生設定表單；內附 **日曆倒數日膠囊** 與 **極簡快捷書籤** 兩個零負擔示範外掛（未啟用時佔用 0 MB 記憶體）。
4. **Windows + macOS 跨平台適配層（`platform/`）**
   - `platform/win32.js`：Windows SMTC 媒體橋接、原生離線 WinOCR、DPAPI 金鑰加密、單一智慧桌面捷徑（未開時雙擊喚醒桌寵、執行中再雙擊彈出控制中心）。
   - `platform/darwin.js`：macOS Apple Music / Spotify 媒體橋接、原生 Apple Vision Framework OCR、macOS Keychain 加密與全工作空間置頂。
5. **全域命令面板、免 API Key 本機工具 ＋ BYOK 多模型 AI 助理**
   - 內建**全域命令面板**（`Ctrl+Alt+K`）、自訂全域快捷鍵、四套真圓角主題（明亮／黑暗／系統推薦／RGB 自訂色彩）、智慧音樂狀態欄＋LRCLIB 免費桌面同步歌詞、久坐提醒、系統狀態監控、框選螢幕 OCR 翻譯、速記待辦與剪貼簿歷史、免金鑰本機自然語言指令。
   - 自由接入 Gemini、OpenAI、DeepSeek、OpenRouter、矽基流動、Kimi、Ollama 或任意 OpenAI 相容端點，支援 AI 工具呼叫與嚴格 SSRF 網路安全校驗；金鑰由作業系統原生加密保護，絕不以明文或 Base64 寫入磁碟。

---

## 快速開始 / Quick Start

### 方式一：Windows 免安裝直接下載（推薦・免裝 Node.js）
1. 前往本頁右側 **[Releases（最新版本下載）](https://github.com/mailjack2006-tech/chibi-desktop-pet/releases/latest)**，下載 `ChibiDesktopPet_v*_Windows_Portable.zip`。
2. 右鍵「解壓縮全部」到任意資料夾後，直接雙擊 **`Chibi桌寵.exe`** 即可啟動（**無需安裝 Node.js、無黑視窗**）。
3. 首次啟動會自動開啟「**Chibi 控制中心 → 角色與互動**」，直接拖入 `.chibipack` 或點「開啟工作台」匯入透明 PNG 即可啟用桌寵。
4. 日後有新版發佈時，只需右鍵桌寵（或於控制中心「系統與捷徑」）點擊「檢查更新」，即可自動下載數百 KB 的程式補丁並一鍵重啟同步。

### 方式二：開發者從原始碼啟動（Windows + macOS）
- **環境需求**：Windows 10/11 或 macOS 13+，已安裝 [Node.js](https://nodejs.org/) 18+

```bash
git clone https://github.com/mailjack2006-tech/chibi-desktop-pet.git
cd chibi-desktop-pet
npm install
npm start
```

> 首次啟動因 `characters/` 為空，程式會自動開啟「**Chibi 控制中心 → 角色與互動**」引導匯入角色包。若欲直接開啟控制中心首頁可執行 `npm run start:settings`。

---

## 一鍵安裝 `.chibipack` 與台詞劇本 / `.chibipack` & Dialogues

- **安裝角色**：直接將朋友或創作者分享的 `.chibipack`（或 `.zip`）拖進控制中心「**角色與互動**」虛線框，即自動安裝並熱切換。
- **分享角色**：在角色卡片點擊「**打包**」或在工作台點擊「**打包 .chibipack**」，即可生成單檔角色包。
- **自訂台詞**：點角色卡片上的「**台詞**」即可勾選整點提醒／摸頭／捏臉／節日彩蛋，並儲存為該角色專屬的 `dialogues.json`。
- 手動資料夾格式請見 [`characters/README.md`](./characters/README.md)。

---

## 外掛擴充系統 / `plugins/` Architecture

開發者完全不需要修改 `main.js` 或 `renderer.js`，只需 20 行程式碼放入 `plugins/<id>/` 即可建立跨主題自動適配的桌寵外掛膠囊。詳細開發範例請參閱 [`plugins/README.md`](./plugins/README.md)。

---

## 專案模組架構 / Modular Architecture

```text
.
├── main.js                       # Electron 主程序入口與服務組裝（視窗生命週期、Tray、快捷鍵）
├── renderer.js / index.html      # 桌寵渲染協調層、滑鼠互動與桌面懸浮小工具
├── shared_presets.js             # 單一來源：AI 供應商清單、預設人設、主題與台詞預設
├── ai_service.js / local_assistant.js / characters_loader.js / theme_utils.js
├── locales/                      # 三語字典（zh-HK.json / zh-CN.json / en.json）
├── platform/
│   ├── index.js                  # 跨平台自動分派入口
│   ├── win32.js                  # Windows SMTC、WinOCR、DPAPI 與單一智慧捷徑適配
│   └── darwin.js                 # macOS AppleScript 媒體控制、Vision OCR 與 Keychain 適配
├── src/
│   ├── main/
│   │   ├── ipc/                  # 依領域拆分的主程序 IPC 處理器（pet / studio / chat_snip / control / palette）
│   │   ├── window_manager.js     # 視窗管理、多螢幕停靠、省電與穿透控制
│   │   ├── settings_store.js     # 設定持久化、主題與快捷鍵管理
│   │   ├── command_palette.js    # 全域命令面板索引與動作執行器
│   │   ├── chibipack.js          # 零依賴純 JS ZIP .chibipack 打包／安裝與 dialogues.json 讀寫
│   │   ├── plugins_loader.js     # 外掛掃描、設定與 worker_threads + vm 沙盒（plugin_worker.js）
│   │   ├── ai_tools_host.js      # AI 助理安全工具宿主
│   │   ├── snip_service.js       # 螢幕框選截圖與系統原生 OCR 服務
│   │   ├── media_bridge.js       # 跨平台媒體播放狀態橋接與免費 LRCLIB 歌詞（lyrics.js）
│   │   ├── updater.js            # GitHub Releases 輕量補丁檢查、SHA-256 校驗與自動還原更新器
│   │   └── i18n.js / clipboard_history.js / sedentary_monitor.js / system_vitals.js / diagnostics_recorder.js / utils.js
│   ├── shared/                   # 前後端共用模組（net_safety.js / palette_search.js / rig_schema.js）
│   └── renderer/
│       ├── control_center/       # 控制中心子面板（plugins_panel / shortcuts_panel / diagnostics_panel）
│       ├── styles/               # 獨立視窗樣式表（嚴格 CSP、零 inline style）
│       ├── webgl_stage.js        # WebGL2 貼圖管理、多層渲染與空角色優雅退化
│       ├── shaders.js            # WebGL2 ES 3.00 動態變形著色器
│       ├── physics_engine.js     # 呼吸、眼動、拎起擺盪、坐姿晃腳與捏臉物理引擎
│       ├── music_bar.js / widget_layout.js / dialogues.js / plugins_host.js
│       └── audio_fx.js / i18n_client.js / date_picker.js / ai_settings_shared.js
├── plugins/                      # 外掛擴充資料夾（內附 countdown 與 quick_links 示範）
├── control_center.* / rig_studio.* / chat.* / todo.* / snip.* / snip_result.* / palette.*
├── scripts/                      # Windows SMTC 與 WinOCR 橋接腳本
├── launcher/ChibiLauncher.cs     # 選配：Windows 免黑窗可攜式啟動器原始碼
├── assets/                       # 原創「幾何雙圓拱」圖示（零第三方版權素材）
└── characters/                   # 使用者自行匯入的角色包資料夾（已加入 .gitignore）
```

---

## 快捷鍵一覽 / Keyboard Shortcuts

> 前 5 項預設快捷鍵皆可於「控制中心 → 系統與捷徑」自訂修改。

| 預設快捷鍵 | 功能說明 |
| :--- | :--- |
| `Ctrl + Alt + K` | 開關全域命令面板（Command Palette） |
| `Ctrl + Alt + Shift + C` | 開關對話與本機助理視窗 |
| `Ctrl + Alt + Shift + S` | 框選螢幕 OCR 辨識／翻譯／AI 解題 |
| `Ctrl + Alt + Shift + T` | 開關速記待辦與剪貼簿歷史 |
| `Ctrl + Alt + Shift + L` | 鎖定／解除滑鼠穿透（防誤觸） |
| `Ctrl + Alt + Shift + H` | 暫時隱藏／顯示桌寵 |
| `Ctrl + Alt + Shift + Y` | 開關桌面同步歌詞 |

---

## 版權聲明與免責條款 / Copyright & Disclaimer

1. **程式碼、示範外掛與原創圖示**：皆以 [MIT License](./LICENSE) 開源釋出。
2. **不含第三方角色素材**：本專案為純桌寵引擎，不附帶、不託管亦不分發任何受版權保護之角色立繪。
3. **使用者自備素材責任**：使用者透過 `.chibipack`、工作台或 `characters/` 匯入之任何圖片與台詞，其著作權均歸原創作者或權利人所有，請確保已取得合法授權。
