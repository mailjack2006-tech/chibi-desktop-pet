// Built-in Showcase Plugin: Minimalist Countdown Capsule
module.exports = {
  render(config) {
    const title = String((config && config.title) || '目標日倒數').trim() || '目標日倒數';
    const rawDate = String((config && config.targetDate) || '2027-01-01').trim();
    const target = new Date(`${rawDate}T00:00:00`);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (Number.isNaN(target.getTime())) {
      return {
        icon: 'calendar',
        badge: '日期格式錯誤',
        title,
        subtitle: '請在控制中心設定 YYYY-MM-DD',
      };
    }

    const diffDays = Math.ceil((target.getTime() - today.getTime()) / 86400000);
    let badge;
    if (diffDays > 0) badge = `還有 ${diffDays} 天`;
    else if (diffDays === 0) badge = '就是今天！';
    else badge = `已過 ${Math.abs(diffDays)} 天`;

    return {
      icon: 'calendar',
      badge,
      title,
      subtitle: rawDate,
    };
  },
};
