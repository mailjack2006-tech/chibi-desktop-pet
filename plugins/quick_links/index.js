// Built-in Showcase Plugin: Minimalist Quick Bookmarks Capsule
module.exports = {
  render(config) {
    const title = String((config && config.title) || '常用傳送門').trim() || '常用傳送門';
    const raw = String((config && config.linksText) || '');
    const actions = [];

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split('|').map((s) => s.trim());
      if (parts.length >= 2 && /^https?:\/\//i.test(parts[1])) {
        actions.push({ label: parts[0].slice(0, 18), url: parts[1] });
      }
      if (actions.length >= 5) break;
    }

    return {
      icon: 'link',
      badge: `${actions.length} 個捷徑`,
      title,
      subtitle: actions.length ? '' : '請在控制中心填入「名稱 | 網址」',
      actions,
    };
  },
};
