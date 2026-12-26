// Built-in Showcase Plugin: Minimalist Quick Bookmarks Capsule
const MAX_QUICK_LINKS = 5;
const MAX_URL_LEN = 2048;

function isValidIpv4(host) {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  for (const p of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(p)) return false;
    if (Number(p) > 255) return false;
  }
  return true;
}

function isValidIpv6(addr) {
  if (!addr || addr.length > 45 || addr.includes(':::')) return false;
  const doubleColonParts = addr.split('::');
  if (doubleColonParts.length > 2) return false;
  const hasCompressed = doubleColonParts.length === 2;
  const leftStr = doubleColonParts[0];
  const rightStr = hasCompressed ? doubleColonParts[1] : '';

  if (leftStr.startsWith(':') || leftStr.endsWith(':')) return false;
  if (rightStr.startsWith(':') || rightStr.endsWith(':')) return false;

  const leftGroups = leftStr ? leftStr.split(':') : [];
  const rightGroups = rightStr ? rightStr.split(':') : [];
  let ipv4Groups = 0;

  const consumeTrailingIpv4 = (groups) => {
    if (groups.length === 0) return true;
    const last = groups[groups.length - 1];
    if (!last.includes('.')) return true;
    if (!isValidIpv4(last)) return false;
    groups.pop();
    ipv4Groups = 2;
    return true;
  };

  if (rightGroups.length > 0) {
    if (!consumeTrailingIpv4(rightGroups)) return false;
  } else if (!hasCompressed && leftGroups.length > 0) {
    if (!consumeTrailingIpv4(leftGroups)) return false;
  }

  const hexGroupRe = /^[0-9a-fA-F]{1,4}$/;
  for (const g of leftGroups) {
    if (!hexGroupRe.test(g)) return false;
  }
  for (const g of rightGroups) {
    if (!hexGroupRe.test(g)) return false;
  }

  const totalGroups = leftGroups.length + rightGroups.length + ipv4Groups;
  return hasCompressed ? totalGroups < 8 : totalGroups === 8;
}

function isValidHttpUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const s = rawUrl.trim();
  if (!s || s.length > MAX_URL_LEN || /[\s\u0000-\u001f\u007f]/.test(s)) return false;
  const schemeMatch = s.match(/^https?:\/\/(.+)$/i);
  if (!schemeMatch) return false;

  const rest = schemeMatch[1];
  const slashIdx = rest.search(/[/?#]/);
  const authority = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
  if (!authority || authority.includes('@')) return false;

  let host = authority;
  let portStr = '';
  let hasPortColon = false;
  if (authority.startsWith('[')) {
    const endBracket = authority.indexOf(']');
    if (endBracket <= 1) return false;
    host = authority.slice(1, endBracket);
    if (!isValidIpv6(host)) return false;
    const afterBracket = authority.slice(endBracket + 1);
    if (afterBracket) {
      if (!afterBracket.startsWith(':')) return false;
      hasPortColon = true;
      portStr = afterBracket.slice(1);
    }
  } else {
    const colonIdx = authority.indexOf(':');
    if (colonIdx >= 0) {
      if (authority.indexOf(':', colonIdx + 1) >= 0) return false;
      host = authority.slice(0, colonIdx);
      hasPortColon = true;
      portStr = authority.slice(colonIdx + 1);
    }
    if (!host || host.length > 253) return false;
    if (/^\d+(?:\.\d+)+$/.test(host)) {
      if (!isValidIpv4(host)) return false;
    } else if (host.toLowerCase() !== 'localhost') {
      const labels = host.split('.');
      if (labels.length < 2) return false;
      if (labels.some((lb) => !lb || lb.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(lb))) {
        return false;
      }
      if (/^\d+$/.test(labels[labels.length - 1])) return false;
    }
  }

  if (hasPortColon) {
    if (!/^\d{1,5}$/.test(portStr)) return false;
    const portNum = Number(portStr);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
  }

  return true;
}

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
    const defaultTitle = tr('defaultTitle', '常用傳送門');
    const title = String((config && config.title) || defaultTitle).trim() || defaultTitle;
    const raw = String((config && config.linksText) || '');
    const actions = [];
    let invalidCount = 0;
    let overflowCount = 0;

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const sepIdx = trimmed.indexOf('|');
      if (sepIdx <= 0) {
        invalidCount++;
        continue;
      }
      const label = trimmed.slice(0, sepIdx).trim().slice(0, 18);
      const rawUrl = trimmed.slice(sepIdx + 1).trim();
      if (!label || !isValidHttpUrl(rawUrl)) {
        invalidCount++;
        continue;
      }
      if (actions.length >= MAX_QUICK_LINKS) {
        overflowCount++;
        continue;
      }
      actions.push({ label, url: rawUrl });
    }

    const notices = [];
    if (invalidCount > 0) {
      notices.push(tr('noticeInvalid', '已略過 {count} 筆無效網址（需含 https://）', { count: invalidCount }));
    }
    if (overflowCount > 0) {
      notices.push(
        tr('noticeOverflow', '另有 {count} 筆超過 {max} 筆上限', { count: overflowCount, max: MAX_QUICK_LINKS })
      );
    }

    const sep = tr('noticeSep', '・');
    let subtitle = '';
    if (actions.length === 0) {
      subtitle = notices.length ? notices.join(sep) : tr('emptySub', '請在控制中心填入「名稱 | 網址」');
    } else if (notices.length) {
      subtitle = notices.join(sep);
    }

    return {
      icon: 'link',
      badge: tr('badgeCount', '{count} 個捷徑', { count: actions.length }),
      title,
      subtitle,
      actions,
    };
  },
};
