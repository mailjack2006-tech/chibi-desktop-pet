'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { formatDuration } = require('./utils');
const { isPrivateOrReservedHost } = require('../shared/net_safety');
const {
  ALLOWLISTED_APPS,
  resolveSafeTarget,
  buildLocalizedSearchAction,
  matchLocalCommand,
} = require('../../local_assistant');

const MAX_PENDING_CONFIRMATIONS = 32;
const MAX_CHAT_TEXT_CHARS = 32000;
const MAX_CHAT_IMAGE_DATA_URL_LEN = 14 * 1024 * 1024;
const SAFE_CHAT_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/i;

function formatSafeHostDisplay(hostname, maxLen = 56) {
  const h = String(hostname || '').trim().toLowerCase();
  if (h.length <= maxLen) return h;
  const labels = h.split('.').filter(Boolean);
  if (labels.length >= 2) {
    const tail = labels.slice(-2).join('.');
    if (tail.length + 12 <= maxLen) {
      const keepHead = Math.max(8, maxLen - tail.length - 4);
      return `${h.slice(0, keepHead)}…${tail}`;
    }
  }
  const keepTail = Math.max(18, Math.floor(maxLen * 0.65));
  const keepHead = Math.max(6, maxLen - keepTail - 1);
  return `${h.slice(0, keepHead)}…${h.slice(-keepTail)}`;
}

function formatSafeUrlDetail(rawUrl, maxLen = 140) {
  const s = String(rawUrl || '').trim();
  if (s.length <= maxLen) return s;
  try {
    const u = new URL(s);
    const safeHost = formatSafeHostDisplay(u.hostname, Math.min(64, maxLen - 24));
    const portPart = u.port ? `:${u.port}` : '';
    const originPart = `${u.protocol}//${safeHost}${portPart}`;
    const tail = `${u.pathname || ''}${u.search || ''}${u.hash || ''}`;
    const budget = Math.max(0, maxLen - originPart.length - 1);
    if (!tail || budget <= 4) return originPart;
    return tail.length > budget ? `${originPart}${tail.slice(0, budget)}…` : `${originPart}${tail}`;
  } catch (_) {
    return `${s.slice(0, Math.max(16, maxLen - 1))}…`;
  }
}

function resolveWindowsSystemExe(exeName) {
  const clean = path.basename(String(exeName || '').trim());
  if (!clean) return '';
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const candidates =
    clean.toLowerCase() === 'explorer.exe'
      ? [path.join(sysRoot, 'explorer.exe'), path.join(sysRoot, 'System32', 'explorer.exe')]
      : [path.join(sysRoot, 'System32', clean)];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch (_) {}
  }
  return clean;
}

function createAiToolsHost(deps) {
  const {
    t,
    getLocale,
    petState,
    saveSettings,
    isValidUiTheme,
    getAiService = () => null,
    getActiveCharacterPack = () => null,
    getCharThumbDataUrl = () => '',
    getLastMusicBrief = () => '',
    getMainWindow = () => null,
    getTodoWindow = () => null,
    getChatWindow = () => null,
    setPetHidden = () => {},
    broadcastState = () => {},
    refreshTrayMenu = () => {},
    sendPomodoroCmd = () => {},
    startScreenSnip = () => {},
    sendSmtcCommand = () => {},
    triggerSystemVolume = async () => false,
    sampleCpuPercent = () => 0,
    getTodoShortcut = () => (platform === 'darwin' ? 'Cmd+Alt+Shift+T' : 'Ctrl+Alt+Shift+T'),
    shell,
    externalTodoAddedAt = new Map(),
    spawnFn = spawn,
    osModule = os,
    platform = process.platform,
  } = deps;

  const activeReminders = []; // [{ id, rawMessage, message, fireAt, timer }]
  const pendingConfirmations = new Map(); // id -> { kind, title, detail, target, appKey, expiresAt }

  function getAiContextSnapshot() {
    const pack = getActiveCharacterPack();
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return {
      timeStr: `${hh}:${mm}`,
      characterName: pack ? pack.name : t('pet.defaultCharacter'),
      charPersona: pack && pack.persona ? pack.persona : '',
      avatarUrl: getCharThumbDataUrl(pack),
      posture: petState.posture,
      musicText: getLastMusicBrief(),
      locale: getLocale(),
    };
  }

  function getSanitizedChatHistory() {
    const aiService = getAiService();
    if (!aiService || !Array.isArray(aiService.history)) return [];
    const out = [];
    for (const m of aiService.history.slice(-20)) {
      if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
      if (typeof m.content !== 'string' || !m.content.trim()) continue;
      out.push({ role: m.role, content: m.content });
    }
    return out;
  }

  // === Local Countdown Reminders & Safe One-Click Confirmation Engine ===
  function scheduleReminder(seconds, message) {
    const sec = Math.max(5, Math.min(12 * 3600, Math.round(Number(seconds) || 60)));
    const rawMessage = typeof message === 'string' ? message.trim().slice(0, 80) : '';
    const msg = rawMessage || t('mainToast.reminderDefaultMsg');
    if (activeReminders.length >= 12) {
      const oldest = activeReminders.shift();
      if (oldest && oldest.timer) clearTimeout(oldest.timer);
    }
    const id = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const fireAt = Date.now() + sec * 1000;
    const entry = { id, rawMessage, message: msg, fireAt, timer: null };
    entry.timer = setTimeout(() => {
      const idx = activeReminders.findIndex((r) => r.id === id);
      if (idx !== -1) activeReminders.splice(idx, 1);
      if (petState.isHidden) setPetHidden(false);
      const mainWindow = getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        const resolvedMsg = entry.rawMessage || t('mainToast.reminderDefaultMsg');
        mainWindow.webContents.send('pet:celebrate');
        mainWindow.webContents.send('pet:toast', t('mainToast.reminderFired', { message: resolvedMsg }));
      }
    }, sec * 1000);
    activeReminders.push(entry);
    return { id, seconds: sec, message: msg, durLabel: formatDuration(sec, t) };
  }

  function cancelAllReminders() {
    const count = activeReminders.length;
    while (activeReminders.length > 0) {
      const r = activeReminders.pop();
      if (r && r.timer) clearTimeout(r.timer);
    }
    return count;
  }

  function createConfirmCard(action) {
    const now = Date.now();
    for (const [k, v] of pendingConfirmations.entries()) {
      if (!v || v.expiresAt < now) pendingConfirmations.delete(k);
    }
    while (pendingConfirmations.size >= MAX_PENDING_CONFIRMATIONS) {
      const oldestKey = pendingConfirmations.keys().next().value;
      if (oldestKey === undefined) break;
      pendingConfirmations.delete(oldestKey);
    }
    const id = `cf_${now.toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
    const rawTarget = String(action.target || '');
    let safeTitle = String(action.title || t('confirm.defaultTitle'));
    let safeDetail = String(action.detail || '');
    if (action.kind === 'open_url' && rawTarget) {
      try {
        const u = new URL(rawTarget);
        const safeHost = formatSafeHostDisplay(u.hostname, 56);
        if (safeTitle.length > 80 || u.hostname.length > 56) {
          // Ensure the rightmost registrable domain is NEVER truncated out of title
          if (u.hostname && safeTitle.includes(u.hostname)) {
            safeTitle = safeTitle.replace(u.hostname, safeHost);
          } else {
            safeTitle = `${safeTitle.slice(0, 22)} (${safeHost})`;
          }
        }
        safeDetail = formatSafeUrlDetail(u.href, 140);
      } catch (_) {
        safeTitle = safeTitle.slice(0, 80);
        safeDetail = safeDetail.slice(0, 140);
      }
    } else {
      safeTitle = safeTitle.slice(0, 80);
      safeDetail = safeDetail.slice(0, 140);
    }
    const record = {
      id,
      kind: action.kind,
      title: safeTitle.slice(0, 96),
      detail: safeDetail.slice(0, 160),
      target: rawTarget,
      appKey: action.appKey || '',
      expiresAt: now + 5 * 60 * 1000,
    };
    pendingConfirmations.set(id, record);
    return { id: record.id, kind: record.kind, title: record.title, detail: record.detail };
  }

  function cancelConfirmation(id) {
    pendingConfirmations.delete(String(id || ''));
  }

  async function executeConfirmedAction(id) {
    const rec = pendingConfirmations.get(id);
    pendingConfirmations.delete(id);
    if (!rec || rec.expiresAt < Date.now()) {
      return { ok: false, error: t('confirm.errExpired') };
    }
    try {
      if (rec.kind === 'open_url') {
        const u = new URL(rec.target);
        if (
          (u.protocol !== 'https:' && u.protocol !== 'http:') ||
          !u.hostname ||
          u.username ||
          u.password ||
          isPrivateOrReservedHost(u.hostname)
        ) {
          return { ok: false, error: t('confirm.errHttpOnly') };
        }
        await shell.openExternal(u.href);
        const mainWindow = getMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:celebrate');
        return { ok: true, label: t('confirm.openedHost', { host: formatSafeHostDisplay(u.hostname, 64) }) };
      }
      if (rec.kind === 'open_app') {
        if (platform !== 'win32') {
          return { ok: false, error: t('confirm.errWindowsOnly') };
        }
        const allowed = ALLOWLISTED_APPS[rec.appKey];
        if (!allowed) return { ok: false, error: t('confirm.errNotAllowlisted') };
        if (allowed.uri) {
          await shell.openExternal(allowed.uri);
        } else if (allowed.exe) {
          const exePath = spawnFn === spawn ? resolveWindowsSystemExe(allowed.exe) : allowed.exe;
          await new Promise((resolve, reject) => {
            let settled = false;
            const done = (err) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              if (err) reject(err);
              else resolve();
            };
            let child;
            try {
              child = spawnFn(exePath, [], { detached: true, stdio: 'ignore', windowsHide: false });
            } catch (spawnErr) {
              return done(spawnErr);
            }
            const timer = setTimeout(() => {
              try { child.unref(); } catch (_) {}
              done(null);
            }, 250);
            child.once('error', (err) => done(err));
            child.once('spawn', () => {
              try { child.unref(); } catch (_) {}
              done(null);
            });
          });
        }
        const mainWindow = getMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet:celebrate');
        const localizedAppLabel = t(`assistant.apps.${rec.appKey}`);
        const appDisplay =
          localizedAppLabel && localizedAppLabel !== `assistant.apps.${rec.appKey}`
            ? localizedAppLabel
            : allowed.label;
        return { ok: true, label: t('confirm.launchedApp', { label: appDisplay }) };
      }
      return { ok: false, error: t('confirm.errUnsupportedType') };
    } catch (err) {
      return { ok: false, error: err.message || t('confirm.errLaunchFailed') };
    }
  }

  async function executeAiTool(name, args = {}) {
    const aiService = getAiService();
    try {
      if (
        name !== 'stop_pomodoro' &&
        name !== 'list_reminders' &&
        name !== 'cancel_reminders' &&
        name !== 'start_snip' &&
        aiService &&
        typeof aiService.isToolAllowed === 'function' &&
        !aiService.isToolAllowed(name)
      ) {
        return {
          ok: false,
          error: t('assistantTools.errPermissionDenied'),
          label: t('assistantTools.labelPermissionSkipped'),
        };
      }
      if (name === 'stop_pomodoro') {
        sendPomodoroCmd('stop', 0);
        return { ok: true, label: t('assistantTools.labelPomoStopped') };
      }
      if (name === 'start_snip') {
        setTimeout(() => startScreenSnip(), 120);
        return { ok: true, label: t('assistantTools.labelSnipStarted') };
      }
      if (name === 'set_reminder') {
        const rem = scheduleReminder(args.seconds || (args.minutes ? args.minutes * 60 : 60), args.message);
        return {
          ok: true,
          label: t('assistantTools.labelReminderSet', {
            duration: rem.durLabel,
            message: rem.message.slice(0, 16),
          }),
        };
      }
      if (name === 'list_reminders') {
        if (activeReminders.length === 0) {
          return {
            ok: true,
            label: t('assistantTools.labelNoReminders'),
            replyText: t('assistantTools.replyNoReminders'),
          };
        }
        const lines = activeReminders.map((r, i) => {
          const left = Math.max(1, Math.round((r.fireAt - Date.now()) / 1000));
          return t('assistantTools.reminderItem', {
            index: i + 1,
            duration: formatDuration(left, t),
            message: r.rawMessage || t('mainToast.reminderDefaultMsg'),
          });
        });
        return {
          ok: true,
          label: t('assistantTools.labelRemindersCount', { count: activeReminders.length }),
          replyText: t('assistantTools.replyRemindersList', { list: lines.join('\n') }),
        };
      }
      if (name === 'cancel_reminders') {
        const n = cancelAllReminders();
        return {
          ok: true,
          label:
            n > 0
              ? t('assistantTools.labelRemindersCancelled', { count: n })
              : t('assistantTools.labelNoRemindersShort'),
          replyText:
            n > 0
              ? t('assistantTools.replyRemindersCancelled', { count: n })
              : t('assistantTools.replyNoRemindersToCancel'),
        };
      }
      if (name === 'open_website_or_app') {
        const sq = String(args.searchQuery || '').trim();
        let action = null;
        if (sq) {
          action = buildLocalizedSearchAction(sq, { t, locale: getLocale() });
        } else {
          action = resolveSafeTarget(args.target, { t, locale: getLocale() });
        }
        if (!action) {
          return { ok: false, error: t('assistantTools.errTargetNotAllowed') };
        }
        const confirmCard = createConfirmCard(action);
        return { ok: true, label: t('assistantTools.labelWaitingConfirm'), confirmCard };
      }
      if (name === 'start_pomodoro') {
        const mode = args.mode === 'break' ? 'break' : 'focus';
        const maxMin = mode === 'break' ? 30 : 120;
        const mins = Math.max(1, Math.min(maxMin, Math.round(Number(args.minutes) || (mode === 'break' ? 5 : 25))));
        sendPomodoroCmd(mode === 'break' ? 'start-break' : 'start', mins);
        return {
          ok: true,
          label:
            mode === 'break'
              ? t('assistantTools.labelPomoBreak', { minutes: mins })
              : t('assistantTools.labelPomoFocus', { minutes: mins }),
        };
      }
      if (name === 'control_music') {
        const act = args.action;
        if (act === 'toggle' || act === 'next' || act === 'prev') {
          sendSmtcCommand(act);
          const map = {
            toggle: t('assistantTools.labelMusicToggle'),
            next: t('assistantTools.labelMusicNext'),
            prev: t('assistantTools.labelMusicPrev'),
          };
          return { ok: true, label: map[act] };
        }
        return { ok: false, error: t('assistantTools.errUnsupportedMusicAction') };
      }
      if (name === 'add_todo') {
        const text = String(args.text || '').trim().slice(0, 120);
        if (!text) return { ok: false, error: t('assistantTools.errEmptyTodo') };
        const nowTs = Date.now();
        for (const [k, ts] of externalTodoAddedAt.entries()) {
          if (nowTs - ts > 10000) externalTodoAddedAt.delete(k);
        }
        if (petState.todos.length >= 30) petState.todos.shift();
        const newTodo = {
          id: `${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
          text,
          done: false,
        };
        petState.todos.push(newTodo);
        externalTodoAddedAt.set(newTodo.id, nowTs);
        saveSettings(true);
        const todoWindow = getTodoWindow();
        if (todoWindow && !todoWindow.isDestroyed()) {
          todoWindow.webContents.send('todo:sync', petState.todos);
        }
        const mainWindow = getMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('pet:celebrate');
        }
        return { ok: true, label: t('assistantTools.labelTodoAdded', { text: text.slice(0, 18) }) };
      }
      if (name === 'control_pet') {
        const doneLabels = [];
        if (args.posture === 'sitting' || args.posture === 'standing') {
          const pack = getActiveCharacterPack();
          if (args.posture === 'sitting' && pack && !pack.capabilities.sitting) {
            doneLabels.push(t('assistantTools.labelNoSitSprite'));
          } else {
            petState.posture = args.posture;
            doneLabels.push(
              args.posture === 'sitting' ? t('assistantTools.labelSatDown') : t('assistantTools.labelStoodUp')
            );
          }
        }
        if (args.size === 'small' || args.size === 'medium' || args.size === 'large') {
          petState.sizeKey = args.size;
          const sm = {
            small: t('control.appearance.sizeSmall'),
            medium: t('control.appearance.sizeMedium'),
            large: t('control.appearance.sizeLarge'),
          };
          doneLabels.push(t('assistantTools.labelSizeChanged', { size: sm[args.size] }));
        }
        if (isValidUiTheme(args.theme)) {
          petState.uiTheme = args.theme;
          const tm = {
            'ios-light': t('assistantTools.themeLight'),
            'ios-dark': t('assistantTools.themeDark'),
            'warm-editorial': t('assistantTools.themeWarm'),
            custom: t('assistantTools.themeCustom'),
          };
          doneLabels.push(t('assistantTools.labelThemeChanged', { theme: tm[args.theme] }));
        }
        if (doneLabels.length > 0) {
          saveSettings();
          broadcastState();
          refreshTrayMenu();
        }
        return { ok: true, label: doneLabels.join(t('common.listSep')) || t('assistantTools.labelPetUpdated') };
      }
      if (name === 'control_volume') {
        const act = args.action;
        if (act === 'up' || act === 'down' || act === 'mute') {
          const ok = await triggerSystemVolume(act);
          if (!ok) {
            return { ok: false, error: t('assistantTools.errExecFailed') };
          }
          const map = {
            up: t('assistantTools.labelVolUp'),
            down: t('assistantTools.labelVolDown'),
            mute: t('assistantTools.labelVolMute'),
          };
          return { ok: true, label: map[act] };
        }
        return { ok: false, error: t('assistantTools.errUnsupportedVolAction') };
      }
      if (name === 'get_system_status') {
        const cpu = sampleCpuPercent();
        const totalMem = osModule.totalmem();
        const freeMem = osModule.freemem();
        const ram = totalMem > 0 ? Math.round((1 - freeMem / totalMem) * 100) : 0;
        const openTodos = petState.todos.filter((item) => !item.done).length;
        return {
          ok: true,
          label: t('assistantTools.labelSystemStatus', { cpu, ram }),
          cpuPercent: cpu,
          ramPercent: ram,
          music: getLastMusicBrief() || t('assistantTools.musicNotPlaying'),
          posture: petState.posture,
          unfinishedTodos: openTodos,
        };
      }
      return { ok: false, error: t('assistantTools.errUnknownTool') };
    } catch (err) {
      return { ok: false, error: err.message || t('assistantTools.errExecFailed') };
    }
  }

  async function handleChatSend(payload) {
    const aiService = getAiService();
    if (!aiService || !payload) return;
    const text = String(payload.text || '').trim().slice(0, MAX_CHAT_TEXT_CHARS);
    const rawImg = typeof payload.imageDataUrl === 'string' ? payload.imageDataUrl.trim() : '';
    const imageDataUrl =
      rawImg && rawImg.length <= MAX_CHAT_IMAGE_DATA_URL_LEN && SAFE_CHAT_IMAGE_DATA_URL_RE.test(rawImg)
        ? rawImg
        : '';
    if (!text && !imageDataUrl) return;

    if (aiService.readyPromise) {
      try {
        await aiService.readyPromise;
      } catch (_) {}
    }

    const requestId = payload.requestId !== undefined ? payload.requestId : undefined;
    const emitToChat = (ev) => {
      if (ev.type === 'emotion' && ev.emotion) {
        const mainWindow = getMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('pet:ai-emotion', ev.emotion);
        }
        return;
      }
      const chatWindow = getChatWindow();
      if (chatWindow && !chatWindow.isDestroyed()) {
        const tagged = requestId !== undefined ? { ...ev, requestId } : ev;
        chatWindow.webContents.send('chat:stream-event', tagged);
      }
    };

    // === Layer 1: Zero-API-Key Local Command Engine (works 100% offline & without any API Key!) ===
    const aiReady = aiService.isConfigured();
    const localCmd = !imageDataUrl
      ? matchLocalCommand(text, { t, locale: getLocale(), todoShortcut: getTodoShortcut() })
      : null;
    const alwaysLocal =
      localCmd &&
      (!aiReady ||
        localCmd.intent === 'open_url_command' ||
        localCmd.intent === 'direct_url' ||
        localCmd.name === 'start_snip' ||
        localCmd.name === 'list_reminders' ||
        localCmd.name === 'cancel_reminders');

    if (alwaysLocal) {
      aiService.abortActive();
      if (localCmd.type === 'confirm') {
        if (aiService && !aiService.isToolAllowed('open_website_or_app')) {
          emitToChat({ type: 'done', text: t('assistantTools.errSysPermDisabled') });
          return;
        }
        const confirmCard = createConfirmCard(localCmd.action);
        if (localCmd.emotion) emitToChat({ type: 'emotion', emotion: localCmd.emotion });
        emitToChat({ type: 'confirm', confirm: confirmCard });
        emitToChat({ type: 'done', text: localCmd.reply || t('assistantTools.confirmPromptFallback') });
        return;
      }
      if (localCmd.type === 'tool') {
        const res = await executeAiTool(localCmd.name, localCmd.args || {});
        if (localCmd.emotion && res && res.ok !== false) {
          emitToChat({ type: 'emotion', emotion: localCmd.emotion });
        }
        if (res && res.label) emitToChat({ type: 'tool', label: res.label, ok: res.ok !== false });
        let reply = localCmd.reply || '';
        if (res && res.replyText) {
          reply = res.replyText;
        } else if (localCmd.name === 'get_system_status' && res && res.ok) {
          reply = t('assistantTools.replySystemStatus', {
            cpu: res.cpuPercent,
            ram: res.ramPercent,
            todos: res.unfinishedTodos,
            music: res.music,
          });
        } else if (res && res.ok === false) {
          reply = res.error || t('assistantTools.errCmdFailed');
        }
        emitToChat({ type: 'done', text: reply || t('assistantTools.replyDoneFallback') });
        return;
      }
    }

    if (!aiReady) {
      aiService.abortActive();
      emitToChat({
        type: 'done',
        text: t('assistantTools.keylessHelp'),
      });
      return;
    }

    // === Layer 2: Full AI Mode (streaming + tools + confirmation cards + emotion tags) ===
    aiService
      .sendMessage({
        text,
        imageDataUrl,
        contextInfo: getAiContextSnapshot(),
        executeTool: executeAiTool,
        onEvent: emitToChat,
      })
      .catch((err) => {
        emitToChat({ type: 'error', message: err.message || t('assistantTools.errCallFailed') });
      });
  }

  return {
    getActiveReminders: () => activeReminders,
    scheduleReminder,
    cancelAllReminders,
    createConfirmCard,
    cancelConfirmation,
    executeConfirmedAction,
    getAiContextSnapshot,
    getSanitizedChatHistory,
    executeAiTool,
    handleChatSend,
  };
}

module.exports = {
  createAiToolsHost,
};
