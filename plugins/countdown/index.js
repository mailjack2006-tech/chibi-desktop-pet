// Built-in Showcase Plugin: Minimalist Countdown Capsule
function createTranslator(context) {
  const dict =
    context && context.i18n && typeof context.i18n === 'object' ? context.i18n : {};
  return function tr(key, fallback, vars) {
    const raw =
      Object.prototype.hasOwnProperty.call(dict, key) && typeof dict[key] === 'string' && dict[key]
        ? dict[key]
        : fallback;
    if (!vars || typeof vars !== 'object') return raw;
    return raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
        ? String(vars[name])
        : match
    );
  };
}

module.exports = {
  render(config, context) {
    const tr = createTranslator(context);
    const defaultTitle = tr('defaultTitle', '目標日倒數');
    const title = String((config && config.title) || defaultTitle).trim() || defaultTitle;
    const rawDate = String((config && config.targetDate) || '2027-01-01').trim();
    const m = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (!m) {
      return {
        icon: 'calendar',
        badge: tr('errFormatBadge', '日期格式錯誤'),
        title,
        subtitle: tr('errFormatSub', '請在控制中心設定 YYYY-MM-DD'),
      };
    }

    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const targetUtc = Date.UTC(year, month - 1, day);
    const check = new Date(targetUtc);

    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31 ||
      Number.isNaN(targetUtc) ||
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return {
        icon: 'calendar',
        badge: tr('errInvalidBadge', '日期無效'),
        title,
        subtitle: tr('errInvalidSub', '請檢查月份與日期（YYYY-MM-DD）'),
      };
    }

    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((targetUtc - todayUtc) / 86400000);
    let badge;
    if (diffDays > 0) badge = tr('daysLeft', '還有 {days} 天', { days: diffDays });
    else if (diffDays === 0) badge = tr('today', '就是今天！');
    else badge = tr('daysPassed', '已過 {days} 天', { days: Math.abs(diffDays) });

    return {
      icon: 'calendar',
      badge,
      title,
      subtitle: rawDate,
    };
  },
};
