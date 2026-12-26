(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ChibiPaletteSearch = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, () => {
  'use strict';

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFKC')
      .toLowerCase()
      .trim();
  }

  /**
   * Checks whether `needle` is an ordered subsequence of `haystack` and returns a compactness bonus.
   * Returns -1 when not matched.
   * @param {string} needle
   * @param {string} haystack
   * @returns {number}
   */
  function subsequenceScore(needle, haystack) {
    if (!needle || !haystack || needle.length > haystack.length) return -1;
    let ni = 0;
    let firstIdx = -1;
    let lastIdx = -1;
    let consecutive = 0;
    let prevMatch = -2;
    for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
      if (haystack[hi] === needle[ni]) {
        if (firstIdx === -1) firstIdx = hi;
        if (hi === prevMatch + 1) consecutive += 1;
        prevMatch = hi;
        lastIdx = hi;
        ni += 1;
      }
    }
    if (ni < needle.length) return -1;
    const span = Math.max(needle.length, lastIdx - firstIdx + 1);
    const compactness = Math.round((needle.length / span) * 18);
    return 18 + compactness + Math.min(12, consecutive * 3);
  }

  function scoreToken(token, fields) {
    if (!token) return 0;
    let best = -1;

    if (fields.title === token) best = Math.max(best, 130);
    else if (fields.title.startsWith(token)) best = Math.max(best, 105);
    else if (fields.title.includes(token)) best = Math.max(best, 84);

    if (fields.id === token) best = Math.max(best, 95);
    else if (fields.id.includes(token)) best = Math.max(best, 60);

    for (let i = 0; i < fields.keywords.length; i++) {
      const kw = fields.keywords[i];
      if (!kw) continue;
      if (kw === token) best = Math.max(best, 96);
      else if (kw.startsWith(token)) best = Math.max(best, 80);
      else if (kw.includes(token)) best = Math.max(best, 66);
    }

    if (fields.subtitle && fields.subtitle.includes(token)) {
      best = Math.max(best, 56);
    }
    if (fields.categoryLabel && fields.categoryLabel.includes(token)) {
      best = Math.max(best, 48);
    }

    if (best < 0 && token.length >= 2) {
      const subTitle = subsequenceScore(token, fields.title);
      if (subTitle >= 0) best = Math.max(best, subTitle + 6);
      for (let i = 0; i < fields.keywords.length; i++) {
        const subKw = subsequenceScore(token, fields.keywords[i]);
        if (subKw >= 0) best = Math.max(best, subKw);
      }
    }

    return best;
  }

  /**
   * Computes a relevance score for a single palette command against a raw query.
   * Returns -1 if any query token fails to match.
   * @param {Record<string, any>} cmd
   * @param {string} rawQuery
   * @returns {number}
   */
  function scorePaletteCommand(cmd, rawQuery) {
    if (!cmd || typeof cmd !== 'object') return -1;
    const norm = normalizeText(rawQuery);
    if (!norm) {
      const recentRank = typeof cmd.recentRank === 'number' && cmd.recentRank >= 0 ? cmd.recentRank : -1;
      return recentRank >= 0 ? 1000 - recentRank * 10 : 0;
    }

    const tokens = norm.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return 0;

    const kwList = Array.isArray(cmd.keywords)
      ? cmd.keywords
      : typeof cmd.keywords === 'string'
        ? cmd.keywords.split(/\s+/)
        : [];
    const fields = {
      id: normalizeText(cmd.id),
      title: normalizeText(cmd.title),
      subtitle: normalizeText(cmd.subtitle),
      categoryLabel: normalizeText(cmd.categoryLabel),
      keywords: kwList.map(normalizeText).filter(Boolean),
    };

    let total = 0;
    for (let i = 0; i < tokens.length; i++) {
      const s = scoreToken(tokens[i], fields);
      if (s < 0) return -1;
      total += s;
    }

    if (typeof cmd.recentRank === 'number' && cmd.recentRank >= 0) {
      total += Math.max(2, 12 - cmd.recentRank * 2);
    }
    return total;
  }

  /**
   * Filters and sorts palette commands for display.
   * When query is empty, preserves natural category order with recent items duplicated/promoted into a top "recent" group.
   * When query is non-empty, returns flat score-sorted matches.
   * @param {Array<Record<string, any>>} commands
   * @param {string} rawQuery
   * @param {{ recentLabel?: string }} [opts]
   * @returns {Array<Record<string, any>>}
   */
  function filterPaletteCommands(commands, rawQuery, opts = {}) {
    const list = Array.isArray(commands) ? commands : [];
    const norm = normalizeText(rawQuery);

    if (!norm) {
      const recents = list
        .filter((c) => c && typeof c.recentRank === 'number' && c.recentRank >= 0)
        .sort((a, b) => a.recentRank - b.recentRank)
        .map((c) => ({
          ...c,
          displayCategory: 'recent',
          displayCategoryLabel: opts.recentLabel || c.categoryLabel || '',
        }));
      const recentIdSet = new Set(recents.map((c) => c.id));
      const rest = list
        .filter((c) => c && !recentIdSet.has(c.id))
        .map((c) => ({
          ...c,
          displayCategory: c.category || 'quick',
          displayCategoryLabel: c.categoryLabel || '',
        }));
      return recents.concat(rest);
    }

    const scored = [];
    for (let i = 0; i < list.length; i++) {
      const cmd = list[i];
      const score = scorePaletteCommand(cmd, norm);
      if (score >= 0) {
        scored.push({ cmd, score, idx: i });
      }
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    });
    return scored.map((entry) => ({
      ...entry.cmd,
      displayCategory: entry.cmd.category || 'quick',
      displayCategoryLabel: entry.cmd.categoryLabel || '',
    }));
  }

  return {
    normalizeText,
    subsequenceScore,
    scorePaletteCommand,
    filterPaletteCommands,
  };
});
