'use strict';

const MEDIA_SOURCE_FALLBACK_LABELS = Object.freeze({
  spotify: 'Spotify',
  bilibili: 'Bilibili',
  applemusic: 'Apple Music',
  ytmusic: 'YouTube Music',
  qqmusic: 'QQ Music',
  kugou: 'KuGou Music',
  kuwo: 'KuWo Music',
  chrome: 'Chrome',
  edge: 'Edge',
  firefox: 'Firefox',
  brave: 'Brave',
  potplayer: 'PotPlayer',
  vlc: 'VLC',
  foobar2000: 'foobar2000',
});

function resolveMediaSourceLabel(sourceId, fallbackSource, t) {
  const id = String(sourceId || '').trim().toLowerCase();
  if (id) {
    const customKey = `pet.music.sources.${id}`;
    const localized = t(customKey);
    if (localized && localized !== customKey) return localized;
    if (id === 'netease') return t('assistant.sites.netease');
    if (id === 'music' || id === 'mediaplayer') return t('pet.music.defaultSource');
    if (Object.prototype.hasOwnProperty.call(MEDIA_SOURCE_FALLBACK_LABELS, id)) {
      return MEDIA_SOURCE_FALLBACK_LABELS[id];
    }
  }
  return String(fallbackSource || '');
}

function createMediaBridgeService(deps) {
  const {
    appDir,
    platformAdapter,
    lyricsFetcher,
    screen,
    t,
    petState,
    isQuitting = () => false,
    isOverlayActiveForLyricsOnly = () => false,
    wantsHiddenLyricsOverlay = null,
    getTargetDisplay,
    getMainWindow = () => null,
    getChatWindow = () => null,
    isChatVisible = () => false,
    getAiContextSnapshot = () => ({}),
    onFullscreenEvent = () => {},
    platform = process.platform,
  } = deps;

  let mediaBridge = null;
  let smtcRetryTimer = null;
  let smtcRetryCount = 0;
  let smtcStopping = false;
  let lastMediaCover = '';
  let lastMediaTrackKey = '';
  let lastLyricsTrackKey = '';
  let lastMusicBrief = '';
  let lyricsAbortCtrl = null;

  function abortActiveLyricsFetch() {
    if (lyricsAbortCtrl) {
      try {
        lyricsAbortCtrl.abort();
      } catch (_) {}
      lyricsAbortCtrl = null;
    }
  }

  function clearMediaCache(notifyChat = true) {
    abortActiveLyricsFetch();
    lastMusicBrief = '';
    lastMediaTrackKey = '';
    lastLyricsTrackKey = '';
    lastMediaCover = '';
    if (notifyChat) {
      const chatWindow = getChatWindow();
      if (chatWindow && !chatWindow.isDestroyed()) {
        chatWindow.webContents.send('chat:context-sync', getAiContextSnapshot());
      }
    }
  }

  function clearLyricsTrackCache() {
    abortActiveLyricsFetch();
    lastLyricsTrackKey = '';
  }

  async function fetchLyricsForTrack(trackKey, rawTitle, rawArtist, duration) {
    abortActiveLyricsFetch();
    if (!petState.lyricsEnabled || !petState.musicBarEnabled || !trackKey || !rawTitle) return;
    const ctrl = new AbortController();
    lyricsAbortCtrl = ctrl;
    try {
      const synced = await lyricsFetcher.fetchSyncedLyrics(rawTitle, rawArtist, duration, {
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted) return;
      const mainWindow = getMainWindow();
      if (
        trackKey === lastLyricsTrackKey &&
        petState.lyricsEnabled &&
        petState.musicBarEnabled &&
        mainWindow &&
        !mainWindow.isDestroyed()
      ) {
        mainWindow.webContents.send('pet:lyrics-update', { trackKey, lines: synced });
      }
    } finally {
      if (lyricsAbortCtrl === ctrl) {
        lyricsAbortCtrl = null;
      }
    }
  }

  function shouldRunBridge() {
    if (isQuitting()) return false;
    const keepLyricsHidden =
      typeof wantsHiddenLyricsOverlay === 'function'
        ? wantsHiddenLyricsOverlay()
        : isOverlayActiveForLyricsOnly();
    if (petState.isHidden && !keepLyricsHidden) return false;
    if (platform === 'win32') {
      return Boolean(petState.musicBarEnabled || petState.fullscreenAutoHide);
    }
    if (platform === 'darwin') {
      return Boolean(petState.musicBarEnabled);
    }
    return false;
  }

  function sendBridgeRaw(line) {
    if (mediaBridge && typeof mediaBridge.sendCommand === 'function') {
      return Boolean(mediaBridge.sendCommand(line));
    }
    return false;
  }

  function syncBridgeMonitorBounds() {
    if (!mediaBridge || platform !== 'win32') return;
    try {
      const display = getTargetDisplay();
      const phys = screen.dipToScreenRect ? screen.dipToScreenRect(null, display.bounds) : display.bounds;
      const l = Math.round(phys.x);
      const top = Math.round(phys.y);
      const r = Math.round(phys.x + phys.width);
      const b = Math.round(phys.y + phys.height);
      sendBridgeRaw(`fsbounds:${l},${top},${r},${b}`);
    } catch (_) {}
  }

  function handleBridgeMessage(data) {
    if (!data || typeof data !== 'object') return;
    smtcRetryCount = 0;
    if (data.kind === 'fullscreen') {
      onFullscreenEvent(Boolean(data.fullscreen));
      return;
    }
    if (!petState.musicBarEnabled) return;
    if (typeof data.sourceId === 'string' && data.sourceId) {
      data.source = resolveMediaSourceLabel(data.sourceId, data.source, t);
    }
    if (typeof data.cover === 'string') {
      lastMediaCover = data.cover;
    } else if (data.active && data.trackKey === lastMediaTrackKey) {
      data.cover = lastMediaCover;
    }
    if (data.active && data.trackKey) {
      lastMediaTrackKey = data.trackKey;
      lastMusicBrief = data.artist ? `${data.title} - ${data.artist}` : data.title || '';
      const chatWindow = getChatWindow();
      if (isChatVisible() && chatWindow && !chatWindow.isDestroyed()) {
        chatWindow.webContents.send('chat:context-sync', getAiContextSnapshot());
      }
      if (petState.lyricsEnabled && data.trackKey !== lastLyricsTrackKey) {
        lastLyricsTrackKey = data.trackKey;
        fetchLyricsForTrack(data.trackKey, data.title, data.artist, data.duration).catch(() => {});
      }
    } else if (!data.active) {
      abortActiveLyricsFetch();
      lastMediaTrackKey = '';
      lastLyricsTrackKey = '';
      lastMediaCover = '';
      lastMusicBrief = '';
      const chatWindow = getChatWindow();
      if (isChatVisible() && chatWindow && !chatWindow.isDestroyed()) {
        chatWindow.webContents.send('chat:context-sync', getAiContextSnapshot());
      }
    }
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pet:media-update', data);
    }
  }

  function startSmtcBridge() {
    if (!shouldRunBridge()) return;
    if (mediaBridge) {
      sendBridgeRaw(petState.musicBarEnabled ? 'smtc:on' : 'smtc:off');
      syncBridgeMonitorBounds();
      return;
    }

    if (smtcRetryTimer) {
      clearTimeout(smtcRetryTimer);
      smtcRetryTimer = null;
    }

    smtcStopping = false;
    try {
      const bridge = platformAdapter.createMediaBridge(appDir, {
        onMessage: handleBridgeMessage,
        onExit: () => {
          if (mediaBridge !== bridge) return;
          mediaBridge = null;
          if (!smtcStopping && shouldRunBridge() && smtcRetryCount < 5) {
            smtcRetryCount++;
            if (smtcRetryTimer) clearTimeout(smtcRetryTimer);
            smtcRetryTimer = setTimeout(() => {
              smtcRetryTimer = null;
              startSmtcBridge();
            }, 4000);
          }
        },
      });
      if (!bridge) return;
      mediaBridge = bridge;
      if (!petState.musicBarEnabled) {
        sendBridgeRaw('smtc:off');
      }
      syncBridgeMonitorBounds();
    } catch (err) {
      console.warn('[ChibiPet] Failed to start media bridge:', err.message);
    }
  }

  function stopSmtcBridge() {
    smtcStopping = true;
    smtcRetryCount = 0;
    abortActiveLyricsFetch();
    if (smtcRetryTimer) {
      clearTimeout(smtcRetryTimer);
      smtcRetryTimer = null;
    }
    const bridge = mediaBridge;
    mediaBridge = null;
    if (bridge && typeof bridge.stop === 'function') {
      bridge.stop();
    }
  }

  function restartSmtcBridge() {
    stopSmtcBridge();
    if (!shouldRunBridge()) return false;
    startSmtcBridge();
    return Boolean(mediaBridge);
  }

  function handlePowerWake() {
    if (!shouldRunBridge()) return false;
    smtcRetryCount = 0;
    if (!mediaBridge) {
      startSmtcBridge();
      return Boolean(mediaBridge);
    }
    const ok = sendBridgeRaw('smtc:refresh');
    if (!ok) {
      return restartSmtcBridge();
    }
    syncBridgeMonitorBounds();
    return true;
  }

  function sendSmtcCommand(cmd) {
    const c = String(cmd || '').trim();
    const allowed = new Set(['toggle', 'play', 'pause', 'prev', 'next', 'repeat']);
    let wireCmd = '';
    if (allowed.has(c)) {
      wireCmd = c;
    } else if (c.startsWith('seek:')) {
      const sec = Number(c.slice(5));
      if (Number.isFinite(sec) && sec >= 0 && sec <= 86400) {
        wireCmd = `seek:${sec.toFixed(2)}`;
      }
    }
    if (!wireCmd) return false;

    smtcRetryCount = 0;
    if (!mediaBridge && shouldRunBridge()) {
      startSmtcBridge();
    }
    if (sendBridgeRaw(wireCmd)) {
      return true;
    }
    // Stale/broken stdin pipe: transparently restart the bridge and retry once
    if (shouldRunBridge() && restartSmtcBridge()) {
      return sendBridgeRaw(wireCmd);
    }
    return false;
  }

  async function triggerSystemVolume(action) {
    if (action !== 'up' && action !== 'down' && action !== 'mute') return false;
    const key = action === 'up' ? 'vol:up' : action === 'down' ? 'vol:down' : 'vol:mute';
    if (mediaBridge && sendBridgeRaw(key)) {
      return true;
    }
    if (typeof platformAdapter.triggerSystemVolume === 'function') {
      try {
        return Boolean(await platformAdapter.triggerSystemVolume(action));
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  return {
    getLastMusicBrief: () => lastMusicBrief,
    isRunning: () => Boolean(mediaBridge),
    abortActiveLyricsFetch,
    clearMediaCache,
    clearLyricsTrackCache,
    fetchLyricsForTrack,
    shouldRunBridge,
    syncBridgeMonitorBounds,
    handleBridgeMessage,
    startSmtcBridge,
    stopSmtcBridge,
    restartSmtcBridge,
    handlePowerWake,
    sendBridgeRaw,
    sendSmtcCommand,
    triggerSystemVolume,
  };
}

module.exports = {
  MEDIA_SOURCE_FALLBACK_LABELS,
  resolveMediaSourceLabel,
  createMediaBridgeService,
};
