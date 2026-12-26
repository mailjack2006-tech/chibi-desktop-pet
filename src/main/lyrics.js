// Standalone Zero-Login Synced Lyrics Service (LRCLIB)
const INSTRUMENTAL_RE = /\b(inst|instrumental|off\s*vocal|karaoke|bgm|minus\s*one)\b|伴奏|純音樂|纯音乐|無人聲|无人声/i;
const CHANNEL_ARTIST_RE = /(?:vevo|official|records?|music|entertainment|channel|studio|tv|media)$/i;
const CHANNEL_CJK_RE = /唱片|音樂|音乐|娛樂|娱乐|官方|頻道|频道/;
const DUET_RE = /(?:\bfeat\.?|\bft\.?|\bwith\b|\bduet\b|&|\/|／|,|、|;|；|合唱|\u548c|\s{2,})/i;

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
  const isChannelArtist = Boolean(artist && (CHANNEL_ARTIST_RE.test(artist) || CHANNEL_CJK_RE.test(artist)));
  if ((!artist || isChannelArtist) && title.includes(' - ')) {
    const parts = title.split(' - ');
    if (parts.length === 2 && parts[0].length <= 40 && parts[1].length <= 60) {
      artist = parts[0].trim();
      title = parts[1].trim();
    }
  }
  artist = artist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/(?:[,、&/／]|\s+[x×]\s+|\s+\u548c\s+|(?<=[A-Za-z])\u548c(?=[A-Za-z])|\s+(?:feat\.?|ft\.?)\s+).*$/i, '')
    .trim();
  return { title, artist };
}

function buildArtistTokens(artistStr) {
  const full = String(artistStr || '').trim().toLowerCase();
  if (!full) return [];
  const tokens = new Set([full]);
  const cjk = full.replace(/[^\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, ' ').trim();
  if (cjk.length >= 2) tokens.add(cjk);
  const latin = full.replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (latin.length >= 2) tokens.add(latin);
  return Array.from(tokens);
}

function countNativeCjk(str) {
  const m = String(str || '').match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g);
  return m ? m.length : 0;
}

function measureLrcCompleteness(syncedLyrics, expectedDuration, itemDuration) {
  const lines = parseLrc(syncedLyrics);
  const lineCount = lines.length;
  const lastT = lineCount > 0 ? lines[lineCount - 1].t : 0;
  const refDuration =
    typeof expectedDuration === 'number' && expectedDuration > 10
      ? expectedDuration
      : typeof itemDuration === 'number' && itemDuration > 10
        ? itemDuration
        : 0;
  const coverage = refDuration > 10 ? lastT / refDuration : 1;
  // A full-length track (>= 90s) whose last synced timestamp stops before 60% of duration
  // (or has <= 4 lines for a >= 120s track) is very likely a truncated/partial LRC upload.
  const isTruncated =
    lineCount === 0 ||
    (refDuration >= 90 && coverage < 0.6) ||
    (refDuration >= 120 && lineCount <= 4);
  return { lines, lineCount, lastT, refDuration, coverage, isTruncated };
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

function createLyricsFetcher(electronNet, opts = {}) {
  const MAX_CACHE_ENTRIES = 40;
  const FETCH_TIMEOUT_MS = 5000;
  const MIN_BEST_SCORE = -20;
  const appVersion = String((opts && opts.appVersion) || '').trim() || '2.0.0';
  const userAgent = `ChibiDesktopPet/${appVersion} (https://github.com/mailjack2006-tech/chibi-desktop-pet)`;
  const lyricsCache = new Map();
  const inFlightMap = new Map();

  function setCache(key, value) {
    if (lyricsCache.has(key)) {
      lyricsCache.delete(key);
    } else {
      while (lyricsCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = lyricsCache.keys().next().value;
        if (oldestKey === undefined) break;
        lyricsCache.delete(oldestKey);
      }
    }
    lyricsCache.set(key, value);
  }

  async function fetchSyncedLyrics(rawTitle, rawArtist, duration, options = {}) {
    const extSignal = options && options.signal ? options.signal : null;
    if (extSignal && extSignal.aborted) return [];

    const { title, artist } = cleanTrackQuery(rawTitle, rawArtist);
    if (!title || title.length < 2) return [];
    const cacheKey = `${title.toLowerCase()}|${artist.toLowerCase()}`;
    if (lyricsCache.has(cacheKey)) {
      const cached = lyricsCache.get(cacheKey);
      lyricsCache.delete(cacheKey);
      lyricsCache.set(cacheKey, cached);
      return cached;
    }

    let entry = inFlightMap.get(cacheKey);
    if (!entry) {
      const internalCtrl = new AbortController();
      const internalSignal = internalCtrl.signal;
      entry = { ctrl: internalCtrl, refCount: 0, promise: null };

      entry.promise = (async () => {
        let hadTransientError = false;

        const fetchJson = async (url) => {
          if (internalSignal.aborted) return null;
          const reqCtrl = new AbortController();
          const onInternalAbort = () => reqCtrl.abort();
          internalSignal.addEventListener('abort', onInternalAbort, { once: true });
          const timer = setTimeout(() => reqCtrl.abort(), FETCH_TIMEOUT_MS);
          try {
            const res = await electronNet.fetch(url, {
              headers: { 'User-Agent': userAgent },
              signal: reqCtrl.signal,
            });
            if (!res.ok) {
              if (res.status >= 500 || res.status === 429) {
                hadTransientError = true;
              }
              return null;
            }
            return await res.json();
          } catch (_) {
            if (!internalSignal.aborted) {
              hadTransientError = true;
            }
            return null;
          } finally {
            clearTimeout(timer);
            try {
              internalSignal.removeEventListener('abort', onInternalAbort);
            } catch (_) {}
          }
        };

        const queryHasCjk = countNativeCjk(`${rawTitle || ''} ${rawArtist || ''}`) > 0;
        const wantDuet = DUET_RE.test(`${rawTitle || ''} ${rawArtist || ''}`);
        const artistTokens = buildArtistTokens(artist);
        // For bilingual YouTube artist tags like "盧巧音 Candy Lo", query LRCLIB with the concise CJK part
        const cjkArtistOnly = artist.replace(/[^\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, ' ').trim();
        const searchArtist =
          cjkArtistOnly.length >= 2 && /[A-Za-z]{2,}/.test(artist) ? cjkArtistOnly : artist;

        const pickBest = (list) => {
          if (!Array.isArray(list) || list.length === 0) return null;
          const synced = list.filter((it) => it && typeof it.syncedLyrics === 'string' && it.syncedLyrics.trim().length > 12);
          if (synced.length === 0) return null;
          const wantInst = INSTRUMENTAL_RE.test(rawTitle || '');
          const anyNative = synced.some((it) => countNativeCjk(it.syncedLyrics) >= 12);
          let best = null;
          let bestScore = -Infinity;
          let bestMeta = null;
          for (const it of synced) {
            const meta = measureLrcCompleteness(it.syncedLyrics, duration, it.duration);
            if (meta.lineCount === 0) continue;
            let score = 0;
            if (duration > 10 && typeof it.duration === 'number') {
              const diff = Math.abs(it.duration - duration);
              if (diff <= 3) score += 60;
              else if (diff <= 8) score += 35;
              else if (diff <= 20) score += 10;
              else score -= diff * 0.5;
            }
            const candTrack = String(it.trackName || '');
            const candArtist = String(it.artistName || '');
            const candName = `${candTrack} ${it.albumName || ''}`;
            if (!wantInst && INSTRUMENTAL_RE.test(candName)) score -= 80;
            const candArtistLow = candArtist.toLowerCase();
            if (artistTokens.length > 0 && artistTokens.some((tok) => candArtistLow.includes(tok))) {
              score += 30;
            }
            if (!wantDuet && (DUET_RE.test(candArtist) || DUET_RE.test(candTrack))) {
              score -= 15;
            }
            if (queryHasCjk || anyNative) {
              const nativeCnt = countNativeCjk(it.syncedLyrics);
              if (nativeCnt >= 12) score += 25;
              else if (nativeCnt < 3) score -= 35;
            }
            if (meta.refDuration >= 90) {
              if (meta.coverage >= 0.72) score += 30;
              else if (meta.coverage >= 0.6) score += 15;
              else if (meta.coverage >= 0.45) score -= 25;
              else score -= 55;
            }
            if (meta.refDuration >= 120) {
              if (meta.lineCount >= 16) score += 10;
              else if (meta.lineCount <= 4) score -= 20;
            }
            if (score > bestScore) {
              bestScore = score;
              best = it;
              bestMeta = meta;
            }
          }
          return best && bestScore >= MIN_BEST_SCORE ? { item: best, score: bestScore, meta: bestMeta } : null;
        };

        try {
          let bestPreferred = null;
          let bestFallback = null;
          const isPreferredMatch = (picked) => {
            if (!picked || !picked.item) return false;
            const item = picked.item;
            if (picked.meta && picked.meta.isTruncated) return false;
            if (queryHasCjk && countNativeCjk(item.syncedLyrics) < 12) return false;
            if (!wantDuet && (DUET_RE.test(String(item.artistName || '')) || DUET_RE.test(String(item.trackName || '')))) {
              return false;
            }
            return true;
          };
          const consider = (list) => {
            const picked = pickBest(list);
            if (!picked) return false;
            if (isPreferredMatch(picked)) {
              if (!bestPreferred || picked.score > bestPreferred.score) {
                bestPreferred = picked;
              }
              return true;
            }
            if (!bestFallback || picked.score > bestFallback.score) {
              bestFallback = picked;
            }
            return false;
          };

          const shortTitle = title
            .replace(/(?:\s*[\(\[【（][^\)\]】）]{1,40}[\)\]】）])+$/g, '')
            .replace(
              /\s*[-–—]\s*(?:國|国|粵|粤|國語|国语|粵語|粤语|Mandarin|Cantonese|Version|Ver\.?|Remaster(?:ed)?(?:\s*\d{4})?|\d{4}\s*Remaster(?:ed)?|Album\s*Version|Single\s*Version|Radio\s*Edit|Acoustic|Live)$/i,
              ''
            )
            .trim();
          const hasShortTitle = Boolean(shortTitle && shortTitle !== title && shortTitle.length >= 2);

          if (searchArtist && !internalSignal.aborted) {
            const exactUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(searchArtist)}`;
            const exact = await fetchJson(exactUrl);
            if (exact && !internalSignal.aborted) {
              consider([exact]);
            }
          }
          if (!bestPreferred && searchArtist && !internalSignal.aborted) {
            const q1 = `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(searchArtist)}`;
            consider(await fetchJson(q1));
          }
          if (!bestPreferred && !internalSignal.aborted) {
            const q2 = `https://lrclib.net/api/search?q=${encodeURIComponent(searchArtist ? `${title} ${searchArtist}` : title)}`;
            consider(await fetchJson(q2));
          }
          if (!bestPreferred && hasShortTitle && searchArtist && !internalSignal.aborted) {
            const q4a = `https://lrclib.net/api/search?track_name=${encodeURIComponent(shortTitle)}&artist_name=${encodeURIComponent(searchArtist)}`;
            consider(await fetchJson(q4a));
          }
          if (!bestPreferred && hasShortTitle && !internalSignal.aborted) {
            const q4b = `https://lrclib.net/api/search?q=${encodeURIComponent(searchArtist ? `${shortTitle} ${searchArtist}` : shortTitle)}`;
            consider(await fetchJson(q4b));
          }
          if (!bestPreferred && searchArtist && !internalSignal.aborted) {
            const q3 = `https://lrclib.net/api/search?q=${encodeURIComponent(title)}`;
            consider(await fetchJson(q3));
          }
          if (!bestPreferred && hasShortTitle && searchArtist && !internalSignal.aborted) {
            const q5 = `https://lrclib.net/api/search?q=${encodeURIComponent(shortTitle)}`;
            consider(await fetchJson(q5));
          }

          if (internalSignal.aborted) return [];
          const winner = bestPreferred || bestFallback;
          const parsed = winner && winner.meta ? winner.meta.lines : [];
          if (parsed.length > 0 || !hadTransientError) {
            setCache(cacheKey, parsed);
          }
          return parsed;
        } finally {
          if (inFlightMap.get(cacheKey) === entry) {
            inFlightMap.delete(cacheKey);
          }
        }
      })();

      inFlightMap.set(cacheKey, entry);
    }

    entry.refCount += 1;
    if (!extSignal) {
      return entry.promise.finally(() => {
        entry.refCount = Math.max(0, entry.refCount - 1);
      });
    }

    return new Promise((resolve) => {
      let done = false;
      const release = () => {
        if (done) return false;
        done = true;
        try {
          extSignal.removeEventListener('abort', onAbort);
        } catch (_) {}
        entry.refCount = Math.max(0, entry.refCount - 1);
        return true;
      };
      const onAbort = () => {
        if (!release()) return;
        if (entry.refCount <= 0) {
          try {
            entry.ctrl.abort();
          } catch (_) {}
        }
        resolve([]);
      };
      if (extSignal.aborted) {
        onAbort();
        return;
      }
      extSignal.addEventListener('abort', onAbort, { once: true });
      entry.promise.then(
        (result) => {
          if (release()) resolve(result);
        },
        () => {
          if (release()) resolve([]);
        }
      );
    });
  }

  return { fetchSyncedLyrics, cleanTrackQuery, parseLrc };
}

module.exports = {
  cleanTrackQuery,
  parseLrc,
  measureLrcCompleteness,
  createLyricsFetcher,
};
