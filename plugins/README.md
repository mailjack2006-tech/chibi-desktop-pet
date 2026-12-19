# Plugins Directory / 外掛擴充資料夾

無需修改核心程式碼 `main.js` 或 `renderer.js`，只要將外掛資料夾放入此目錄，並在「**Chibi 控制中心 → 外掛擴充**」點一下開關即可啟用！

## 如何製作一個 20 行極簡外掛 / Create a Plugin in 2 Minutes

在 `plugins/` 內新建資料夾（例如 `plugins/my_widget/`），放入兩個檔案：

### 1. `manifest.json`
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
    { "key": "note", "label": "顯示文字", "type": "text", "default": "專注中，加油！" }
  ]
}
```

### 2. `index.js`
```js
module.exports = {
  render(config, context) {
    return {
      icon: 'spark',
      badge: context.timeStr || '',
      title: config.note || '專注中',
      subtitle: '',
      actions: [
        // 選填：僅允許 https:// 或 http:// 安全連結
        { label: 'GitHub', url: 'https://github.com' }
      ]
    };
  }
};
```

> 外掛膠囊會自動套用使用者目前的四套主題（明亮／黑暗／系統推薦／自訂 RGB 色彩），並於未啟用時佔用 0 MB 記憶體。
