// Standalone Zero-Login Synced Lyrics Service (LRCLIB)
const INSTRUMENTAL_RE = /\b(inst|instrumental|off\s*vocal|karaoke|bgm|minus\s*one)\b|伴奏|純音樂|纯音乐|無人聲|无人声/i;

function cleanTrackQuery(rawTitle, rawArtist) {
  let title = String(rawTitle || '').trim();
  let artist = String(rawArtist || '').trim();
  title = title
    .replace(/\s*\|\s*[^|]{2,48}$/g, '')
    .replace(/\s*[-–—|]\s*(YouTube|YouTube Music|Bilibili|哔哩哔哩.*|网易云音乐|QQ音乐|Spotify)$/i, '')
    .replace(
      /\s*[\(\[【（](Official\s*(Music\s*|Lyric\s*)?(Video|Audio|English\s*Lyrics?)|Lyrics?|MV|HD|4K|Live|完整版|純享版|歌词版|歌詞版|中文字幕|高音質|高音质)[\)\]】）]/gi,
      ''
    )
    .replace(/\s*(Official\s*(Music\s*|Lyric\s*)?(Video|Audio|English\s*Lyrics?))\b/gi, '')
    .replace(/\s*_\s*哔哩哔哩.*$/i, '')
    .trim();
  if (!artist && title.includes(' - ')) {
    const parts = title.split(' - ');
    if (parts.length === 2 && parts[0].length <= 40 && parts[1].length <= 60) {
      artist = parts[0].trim();
      title = parts[1].trim();
    }
  }
  artist = artist.replace(/\s*-\s*Topic$/i, '').replace(/[,、&x×].*$/i, '').trim();
  return { title, artist };
}

function parseLrc(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return [];
  const lines = [];
  const rowRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const rawLine of lrcText.split(/\r?\n/)) {
    const times = [];
    let m;
    rowRegex.lastIndex = 0;
    while ((m = rowRegex.exec(rawLine)) !== null) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      const frac = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) / 1000 : 0;
      times.push(mins * 60 + secs + frac);
    }
    const text = rawLine.replace(rowRegex, '').trim();
    if (!text) continue;
    for (const t of times) {
      lines.push({ t, text });
    }
  }
  lines.sort((a, b) => a.t - b.t);
  return lines;
}

function createLyricsFetcher(electronNet) {
  const lyricsCache = new Map();

  async function fetchSyncedLyrics(rawTitle, rawArtist, duration) {
    const { title, artist } = cleanTrackQuery(rawTitle, rawArtist);
    if (!title || title.length < 2) return [];
    const cacheKey = `${title.toLowerCase()}|${artist.toLowerCase()}`;
    if (lyricsCache.has(cacheKey)) return lyricsCache.get(cacheKey);

    const fetchJson = async (url) => {
      try {
        const res = await electronNet.fetch(url, {
          headers: { 'User-Agent': 'ChibiDesktopPet/2.4 (https://github.com)' },
        });
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      }
    };

    const pickBest = (list) => {
      if (!Array.isArray(list) || list.length === 0) return null;
      const synced = list.filter((it) => it && typeof it.syncedLyrics === 'string' && it.syncedLyrics.trim().length > 12);
      if (synced.length === 0) return null;
      const wantInst = INSTRUMENTAL_RE.test(rawTitle || '');
      const artistLow = (artist || '').toLowerCase();
      let best = synced[0];
      let bestScore = -1e9;
      for (const it of synced) {
        let score = 0;
        if (duration > 10 && typeof it.duration === 'number') {
          const diff = Math.abs(it.duration - duration);
          if (diff <= 3) score += 60;
          else if (diff <= 8) score += 35;
          else if (diff <= 20) score += 10;
          else score -= diff * 0.5;
        }
        const candName = `${it.trackName || ''} ${it.albumName || ''}`;
        if (!wantInst && INSTRUMENTAL_RE.test(candName)) score -= 80;
        if (artistLow && (it.artistName || '').toLowerCase().includes(artistLow)) score += 30;
        if (score > bestScore) {
          bestScore = score;
          best = it;
        }
      }
      return best;
    };

    let bestItem = null;
    if (artist) {
      const exactUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`;
      const exact = await fetchJson(exactUrl);
      if (exact && exact.syncedLyrics && exact.syncedLyrics.trim().length > 12) {
        bestItem = exact;
      }
    }
    if (!bestItem && artist) {
      const q1 = `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist)}`;
      bestItem = pickBest(await fetchJson(q1));
    }
    if (!bestItem) {
      const q2 = `https://lrclib.net/api/search?q=${encodeURIComponent(artist ? `${title} ${artist}` : title)}`;
      bestItem = pickBest(await fetchJson(q2));
    }
    if (!bestItem && artist) {
      const q3 = `https://lrclib.net/api/search?q=${encodeURIComponent(title)}`;
      bestItem = pickBest(await fetchJson(q3));
    }

    const parsed = bestItem ? parseLrc(bestItem.syncedLyrics) : [];
    if (lyricsCache.size > 40) lyricsCache.clear();
    lyricsCache.set(cacheKey, parsed);
    return parsed;
  }

  return { fetchSyncedLyrics, cleanTrackQuery, parseLrc };
}

module.exports = {
  cleanTrackQuery,
  parseLrc,
  createLyricsFetcher,
};
