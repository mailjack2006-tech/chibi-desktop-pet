# Characters Directory / 角色包資料夾

為確保 100% 零第三方版權爭議，本開源專案**不包含任何角色圖片素材**。  
To keep this repository 100% copyright-clean, **no third-party character artwork is bundled**.

---

## 匯入角色的兩種方式 / Two Ways to Add a Character

### 方式一：使用內建「角色包調校工作台」（推薦）
1. 啟動程式後，會自動開啟「**Chibi 控制中心 → 角色與互動**」。
2. 點擊「**開啟工作台**」，直接拖入你的透明去背 PNG 立繪（最少只需要 1 張 `idle.png`）。
3. 可視化點選左眼、右眼、臉頰、拎起點與坐姿基準線，測試即時轉眼效果。
4. 點擊「**匯出並立即切換**」，角色會自動儲存至本資料夾並即時出現在工作列上！

### 方式二：手動放入資料夾 / Manual Folder Placement
在此目錄下建立任意英文資料夾（例如 `characters/my_character/`），放入透明背景 PNG 圖片後點擊控制中心的「**重新掃描**」：

```text
characters/
└── my_character/
    ├── idle.png            # 必填：站姿待機圖（透明背景 PNG）
    ├── blink.png           # 選填：站姿眨眼
    ├── happy.png           # 選填：站姿開心互動
    ├── sitting.png         # 選填：坐在工作列上
    ├── sitting_blink.png   # 選填：坐姿眨眼
    ├── sitting_happy.png   # 選填：坐姿開心
    ├── dangling.png        # 選填：被拎起搖晃
    ├── dangling_high.png   # 選填：拎高垂墜
    ├── falling.png         # 選填：鬆手空中下落
    ├── tray_icon.png       # 選填：系統匣專屬小圖示
    └── character.json      # 選填：角色名稱、眼球／臉頰校準座標與專屬人設
```

> **提示**：`.gitignore` 已預設忽略 `characters/*`（僅保留本說明檔），避免你在貢獻程式碼時不小心把個人角色圖片上傳到 GitHub。  
> **Note**: `.gitignore` ignores `characters/*` by default so private or licensed artwork is never accidentally committed.
