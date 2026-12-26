// macOS Native Platform Adapter:
// - Media Bridge via AppleScript (Apple Music / Spotify playback info & control)
// - Native Offline OCR via Apple Vision Framework (swift + VNRecognizeTextRequest)
// - Login Item, Multi-Space Always-On-Top, and Desktop Launcher Alias
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

function getLoginLaunchConfig(_portableRoot, _appPath, execPath) {
  return { path: execPath, args: [] };
}

function shSingleQuote(str) {
  return "'" + String(str || '').replace(/'/g, "'\"'\"'") + "'";
}

function createDesktopShortcut({ portableRoot, appDir, appPath, execPath }) {
  return new Promise((resolve) => {
    try {
      const desktop = path.join(os.homedir(), 'Desktop');
      if (!fs.existsSync(desktop)) return resolve(false);
      const cmdPath = path.join(desktop, 'Chibi Desktop Pet.command');
      const workDir = portableRoot || appDir || os.homedir();
      let launchCmd = '';
      if (execPath) {
        const bundleMatch = String(execPath).match(/^(.+?\.app)\/Contents\/MacOS\/[^/]+$/);
        const isPackagedBundle = Boolean(
          bundleMatch &&
          appPath &&
          path.resolve(appPath).startsWith(path.resolve(bundleMatch[1]) + path.sep)
        );
        if (isPackagedBundle) {
          launchCmd = `open -a ${shSingleQuote(bundleMatch[1])}`;
        } else if (appPath) {
          launchCmd = `nohup ${shSingleQuote(execPath)} ${shSingleQuote(appPath)} >/dev/null 2>&1 &`;
        } else {
          launchCmd = `nohup ${shSingleQuote(execPath)} >/dev/null 2>&1 &`;
        }
      } else {
        launchCmd = 'nohup npm start >/dev/null 2>&1 &';
      }
      const script = `#!/bin/bash\ncd ${shSingleQuote(workDir)} || exit 1\n${launchCmd}\n`;
      fs.writeFileSync(cmdPath, script, { mode: 0o755 });
      resolve(true);
    } catch (_) {
      resolve(false);
    }
  });
}

const MAC_MEDIA_POLL_SCRIPT = `
set sep to ASCII character 31
try
  if application "Spotify" is running then
    tell application "Spotify"
      set st to player state as string
      if st is "playing" or st is "paused" then
        set tName to name of current track
        set tArt to artist of current track
        set tAlb to album of current track
        set tPos to player position
        set tDur to (duration of current track) / 1000
        return "Spotify" & sep & st & sep & tName & sep & tArt & sep & tAlb & sep & tPos & sep & tDur
      end if
    end tell
  end if
end try
try
  if application "Music" is running then
    tell application "Music"
      set st to player state as string
      if st is "playing" or st is "paused" then
        set tName to name of current track
        set tArt to artist of current track
        set tAlb to album of current track
        set tPos to player position
        set tDur to duration of current track
        return "Apple Music" & sep & st & sep & tName & sep & tArt & sep & tAlb & sep & tPos & sep & tDur
      end if
    end tell
  end if
end try
return ""
`;

function createMediaBridge(_appDir, { onMessage }) {
  let stopped = false;
  let smtcEnabled = true;
  let inFlight = false;
  let lastPlayer = '';
  let lastKey = '';
  let cmdPollTimer = null;

  const poll = () => {
    if (stopped || !smtcEnabled || inFlight) return;
    inFlight = true;
    execFile('osascript', ['-e', MAC_MEDIA_POLL_SCRIPT], { timeout: 2500 }, (err, stdout) => {
      inFlight = false;
      if (stopped || !smtcEnabled) return;
      const raw = String(stdout || '').replace(/\r?\n$/, '');
      if (err || !raw) {
        if (lastKey) {
          lastKey = '';
          if (onMessage) onMessage({ kind: 'media', active: false, status: 'Stopped', title: '', artist: '', source: '', cover: '' });
        }
        return;
      }
      const parts = raw.split('\x1f');
      if (parts.length < 7) return;
      const [source, rawState, title, artist, album, posStr, durStr] = parts;
      lastPlayer = source === 'Spotify' ? 'Spotify' : 'Music';
      const status = rawState.toLowerCase() === 'playing' ? 'Playing' : 'Paused';
      const parseLocaleNum = (s) => {
        const n = Number(String(s || '').trim().replace(',', '.'));
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      const position = parseLocaleNum(posStr);
      const duration = parseLocaleNum(durStr);
      lastKey = `${source}|${title}|${artist}`;
      if (onMessage) {
        onMessage({
          kind: 'media',
          active: true,
          status,
          source,
          title,
          artist,
          album,
          trackKey: lastKey,
          cover: '',
          position,
          duration,
          hasTimeline: duration > 0,
          canSeek: duration > 0,
          canPrev: true,
          canNext: true,
          canToggle: true,
          canRepeat: false,
          repeatMode: 'None',
        });
      }
    });
  };

  const timer = setInterval(poll, 1600);
  const initialTimer = setTimeout(poll, 350);

  const stop = () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(initialTimer);
    if (cmdPollTimer) {
      clearTimeout(cmdPollTimer);
      cmdPollTimer = null;
    }
  };

  return {
    sendCommand(rawCmd) {
      if (stopped) return false;
      const cmd = String(rawCmd || '').trim();
      if (cmd === 'quit' || cmd === 'exit') {
        stop();
        return true;
      }
      if (cmd === 'smtc:off') {
        smtcEnabled = false;
        if (cmdPollTimer) {
          clearTimeout(cmdPollTimer);
          cmdPollTimer = null;
        }
        return true;
      }
      if (cmd === 'smtc:on' || cmd === 'smtc:refresh') {
        smtcEnabled = true;
        poll();
        return true;
      }
      const appName = lastPlayer || 'Music';
      let asCmd = '';
      if (cmd === 'toggle') asCmd = `tell application "${appName}" to playpause`;
      else if (cmd === 'pause') asCmd = `tell application "${appName}" to pause`;
      else if (cmd === 'play') asCmd = `tell application "${appName}" to play`;
      else if (cmd === 'next') asCmd = `tell application "${appName}" to next track`;
      else if (cmd === 'prev') asCmd = `tell application "${appName}" to previous track`;
      else if (cmd.startsWith('seek:')) {
        const sec = Number(cmd.slice(5));
        if (Number.isFinite(sec) && sec >= 0) {
          asCmd = `tell application "${appName}" to set player position to ${sec.toFixed(2)}`;
        }
      } else if (cmd === 'vol:up' || cmd === 'vol_up') {
        asCmd = 'set volume output volume ((output volume of (get volume settings)) + 6)';
      } else if (cmd === 'vol:down' || cmd === 'vol_down') {
        asCmd = 'set volume output volume ((output volume of (get volume settings)) - 6)';
      } else if (cmd === 'vol:mute' || cmd === 'vol_mute') {
        asCmd = 'set volume output muted (not (output muted of (get volume settings)))';
      }
      if (!asCmd) return false;
      execFile('osascript', ['-e', asCmd], { timeout: 2000 }, () => {
        if (stopped || !smtcEnabled) return;
        if (cmdPollTimer) clearTimeout(cmdPollTimer);
        cmdPollTimer = setTimeout(() => {
          cmdPollTimer = null;
          poll();
        }, 220);
      });
      return true;
    },
    stop,
  };
}

function translatePlatform(tFn, key, fallback) {
  if (typeof tFn === 'function') {
    const out = tFn(key);
    if (typeof out === 'string' && out && out !== key) return out;
  }
  return fallback;
}

const MAC_VISION_OCR_SWIFT = `
import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1 else { exit(1) }
let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path),
      let cgImg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  print("{\\"ok\\":false,\\"errorCode\\":\\"read_failed\\"}")
  exit(0)
}
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.recognitionLanguages = ["zh-Hant", "zh-Hans", "en-US", "ja-JP"]
req.usesLanguageCorrection = true
let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
do {
  try handler.perform([req])
  let lines = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }
  let payload: [String: Any] = ["ok": true, "text": lines.joined(separator: "\\n")]
  if let data = try? JSONSerialization.data(withJSONObject: payload),
     let str = String(data: data, encoding: .utf8) {
    print(str)
  }
} catch {
  print("{\\"ok\\":false,\\"errorCode\\":\\"vision_failed\\"}")
}
`;

function runNativeOcr(_appDir, pngPath, options = {}) {
  const tFn = options && typeof options.t === 'function' ? options.t : null;
  return new Promise((resolve) => {
    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) {
      return resolve({ ok: false, aborted: true, error: translatePlatform(tFn, 'platform.ocrErrDarwinAborted', '已取消 macOS Vision OCR') });
    }
    let tmpDir = '';
    let tmpSwift = '';
    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chibi-mac-ocr-'));
      try {
        fs.chmodSync(tmpDir, 0o700);
      } catch (_) {}
      tmpSwift = path.join(tmpDir, 'vision_ocr.swift');
      fs.writeFileSync(tmpSwift, MAC_VISION_OCR_SWIFT, { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      if (tmpDir) {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch (_) {}
      }
      return resolve({ ok: false, error: err.message });
    }

    let proc = null;
    let settled = false;
    let cancelling = false;
    let cancelRes = null;
    let cancelWaitTimer = null;
    let out = '';
    let err = '';
    const MAX_OCR_IO_CHARS = 256 * 1024;
    const cleanup = () => {
      if (tmpDir) {
        const dirToRemove = tmpDir;
        tmpDir = '';
        try {
          fs.rmSync(dirToRemove, { recursive: true, force: true });
        } catch (_) {}
      }
    };
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (cancelWaitTimer) {
        clearTimeout(cancelWaitTimer);
        cancelWaitTimer = null;
      }
      if (signal) {
        try {
          signal.removeEventListener('abort', onAbort);
        } catch (_) {}
      }
      cleanup();
      resolve(res);
    };
    const killAndFinish = (res) => {
      if (settled || cancelling) return;
      cancelling = true;
      cancelRes = res;
      clearTimeout(timer);
      try {
        if (proc && !proc.killed) proc.kill();
      } catch (_) {}
      if (!proc || proc.exitCode !== null || proc.signalCode !== null) {
        finish(res);
        return;
      }
      cancelWaitTimer = setTimeout(() => {
        cancelWaitTimer = null;
        finish(res);
      }, 400);
      if (cancelWaitTimer.unref) cancelWaitTimer.unref();
    };
    const onAbort = () => {
      killAndFinish({ ok: false, aborted: true, error: translatePlatform(tFn, 'platform.ocrErrDarwinAborted', '已取消 macOS Vision OCR') });
    };
    const timer = setTimeout(() => {
      killAndFinish({ ok: false, error: translatePlatform(tFn, 'platform.ocrErrDarwinTimeout', 'macOS Vision OCR 逾時') });
    }, 15000);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      proc = spawn('swift', [tmpSwift, pngPath], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return finish({ ok: false, error: e.message || translatePlatform(tFn, 'platform.ocrErrDarwinSpawnSwift', '啟動 swift 失敗') });
    }
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (d) => {
      if (out.length < MAX_OCR_IO_CHARS) out += d.slice(0, MAX_OCR_IO_CHARS - out.length);
    });
    proc.stderr.on('data', (d) => {
      if (err.length < MAX_OCR_IO_CHARS) err += d.slice(0, MAX_OCR_IO_CHARS - err.length);
    });
    proc.on('close', () => {
      if (cancelling) {
        finish(cancelRes);
        return;
      }
      try {
        const line = out.trim().split(/\r?\n/).pop() || '{}';
        const parsed = JSON.parse(line);
        if (parsed && !parsed.ok && parsed.errorCode) {
          if (parsed.errorCode === 'read_failed') {
            parsed.error = translatePlatform(tFn, 'platform.ocrErrDarwinReadFailed', '無法讀取截圖');
          } else if (parsed.errorCode === 'vision_failed') {
            parsed.error = translatePlatform(tFn, 'platform.ocrErrDarwinVisionFailed', 'macOS Vision OCR 失敗');
          }
        }
        finish(parsed);
      } catch (_) {
        finish({
          ok: false,
          error:
            err.trim() ||
            translatePlatform(tFn, 'platform.ocrErrDarwinNeedClt', 'macOS 需要安裝 Command Line Tools 才可使用離線 Vision OCR'),
        });
      }
    });
    proc.on('error', () => {
      finish({
        ok: false,
        error: translatePlatform(
          tFn,
          'platform.ocrErrDarwinNoSwift',
          '找不到 swift 工具，請改用 AI 視覺解題或安裝 Xcode Command Line Tools'
        ),
      });
    });
  });
}

function triggerSystemVolume(action) {
  return new Promise((resolve) => {
    let asCmd = '';
    if (action === 'up') {
      asCmd = 'set volume output volume ((output volume of (get volume settings)) + 6)';
    } else if (action === 'down') {
      asCmd = 'set volume output volume ((output volume of (get volume settings)) - 6)';
    } else if (action === 'mute') {
      asCmd = 'set volume output muted (not (output muted of (get volume settings)))';
    }
    if (!asCmd) return resolve(false);
    execFile('osascript', ['-e', asCmd], { timeout: 2500 }, (err) => {
      resolve(!err);
    });
  });
}

function getOcrLabel(tFn) {
  return translatePlatform(tFn, 'platform.ocrLabelDarwin', 'macOS Vision OCR');
}

function getKeyEncryptionLabel(tFn) {
  return translatePlatform(tFn, 'platform.keyEncryptionDarwin', '已透過 macOS 鑰匙圈（Keychain）加密保護');
}

function applyAlwaysOnTop(win, isPet = false, opts = {}) {
  if (!win || win.isDestroyed()) return;
  try {
    win.setAlwaysOnTop(true, isPet ? 'screen-saver' : 'floating');
    if (
      isPet &&
      opts &&
      typeof opts.visibleOnFullScreen === 'boolean' &&
      typeof win.setVisibleOnAllWorkspaces === 'function'
    ) {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: opts.visibleOnFullScreen });
    }
  } catch (_) {}
}

module.exports = {
  platformName: 'darwin',
  ocrLabel: 'macOS Vision OCR',
  getOcrLabel,
  windowIconFile: 'app_icon.png',
  keyEncryptionLabel: '已透過 macOS 鑰匙圈（Keychain）加密保護',
  getKeyEncryptionLabel,
  supportsDesktopShortcut: true,
  getLoginLaunchConfig,
  createDesktopShortcut,
  createMediaBridge,
  runNativeOcr,
  triggerSystemVolume,
  applyAlwaysOnTop,
};
