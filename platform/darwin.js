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

function createDesktopShortcut({ portableRoot }) {
  return new Promise((resolve) => {
    try {
      const desktop = path.join(os.homedir(), 'Desktop');
      if (!fs.existsSync(desktop)) return resolve(false);
      const cmdPath = path.join(desktop, 'Chibi Desktop Pet.command');
      const escaped = String(portableRoot).replace(/"/g, '\\"');
      const script = `#!/bin/bash\ncd "${escaped}" && npm start >/dev/null 2>&1 &\n`;
      fs.writeFileSync(cmdPath, script, { mode: 0o755 });
      resolve(true);
    } catch (_) {
      resolve(false);
    }
  });
}

const MAC_MEDIA_POLL_SCRIPT = `
set outStr to ""
if application "Spotify" is running then
  tell application "Spotify"
    set st to player state as string
    if st is "playing" or st is "paused" then
      set tName to name of current track
      set tArt to artist of current track
      set tAlb to album of current track
      set tPos to player position
      set tDur to (duration of current track) / 1000
      return "Spotify||" & st & "||" & tName & "||" & tArt & "||" & tAlb & "||" & tPos & "||" & tDur
    end if
  end tell
end if
if application "Music" is running then
  tell application "Music"
    set st to player state as string
    if st is "playing" or st is "paused" then
      set tName to name of current track
      set tArt to artist of current track
      set tAlb to album of current track
      set tPos to player position
      set tDur to duration of current track
      return "Apple Music||" & st & "||" & tName & "||" & tArt & "||" & tAlb & "||" & tPos & "||" & tDur
    end if
  end tell
end if
return ""
`;

function createMediaBridge(_appDir, { onMessage }) {
  let stopped = false;
  let lastPlayer = '';
  let lastKey = '';

  const poll = () => {
    if (stopped) return;
    execFile('osascript', ['-e', MAC_MEDIA_POLL_SCRIPT], { timeout: 2500 }, (err, stdout) => {
      if (stopped) return;
      if (err || !stdout || !stdout.trim()) {
        if (lastKey) {
          lastKey = '';
          if (onMessage) onMessage({ type: 'media', active: false });
        }
        return;
      }
      const parts = stdout.trim().split('||');
      if (parts.length < 7) return;
      const [source, rawState, title, artist, album, posStr, durStr] = parts;
      lastPlayer = source === 'Spotify' ? 'Spotify' : 'Music';
      const status = rawState.toLowerCase() === 'playing' ? 'Playing' : 'Paused';
      const position = Math.max(0, Number(posStr) || 0);
      const duration = Math.max(0, Number(durStr) || 0);
      lastKey = `${source}|${title}|${artist}`;
      if (onMessage) {
        onMessage({
          type: 'media',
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
  setTimeout(poll, 350);

  return {
    sendCommand(rawCmd) {
      if (stopped) return false;
      const appName = lastPlayer || 'Music';
      const cmd = String(rawCmd || '').trim();
      let asCmd = '';
      if (cmd === 'toggle') asCmd = `tell application "${appName}" to playpause`;
      else if (cmd === 'next') asCmd = `tell application "${appName}" to next track`;
      else if (cmd === 'prev') asCmd = `tell application "${appName}" to previous track`;
      else if (cmd.startsWith('seek:')) {
        const sec = Number(cmd.slice(5));
        if (Number.isFinite(sec) && sec >= 0) {
          asCmd = `tell application "${appName}" to set player position to ${sec.toFixed(2)}`;
        }
      } else if (cmd === 'vol_up') {
        asCmd = 'set volume output volume ((output volume of (get volume settings)) + 6)';
      } else if (cmd === 'vol_down') {
        asCmd = 'set volume output volume ((output volume of (get volume settings)) - 6)';
      } else if (cmd === 'vol_mute') {
        asCmd = 'set volume output muted (not (output muted of (get volume settings)))';
      }
      if (!asCmd) return false;
      execFile('osascript', ['-e', asCmd], { timeout: 2000 }, () => {
        setTimeout(poll, 220);
      });
      return true;
    },
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

const MAC_VISION_OCR_SWIFT = `
import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1 else { exit(1) }
let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path),
      let cgImg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  print("{\\"ok\\":false,\\"error\\":\\"無法讀取截圖\\"}")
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
  print("{\\"ok\\":false,\\"error\\":\\"macOS Vision OCR 失敗\\"}")
}
`;

function runNativeOcr(_appDir, pngPath) {
  return new Promise((resolve) => {
    const tmpSwift = path.join(os.tmpdir(), 'chibi_mac_vision_ocr.swift');
    try {
      fs.writeFileSync(tmpSwift, MAC_VISION_OCR_SWIFT, 'utf8');
    } catch (err) {
      return resolve({ ok: false, error: err.message });
    }
    const proc = spawn('swift', [tmpSwift, pngPath], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch (_) {}
      resolve({ ok: false, error: 'macOS Vision OCR 逾時' });
    }, 15000);
    proc.stdout.on('data', (d) => (out += d.toString('utf8')));
    proc.stderr.on('data', (d) => (err += d.toString('utf8')));
    proc.on('close', () => {
      clearTimeout(timer);
      try {
        const line = out.trim().split(/\r?\n/).pop() || '{}';
        resolve(JSON.parse(line));
      } catch (_) {
        resolve({ ok: false, error: err.trim() || 'macOS 需要安裝 Command Line Tools 才可使用離線 Vision OCR' });
      }
    });
    proc.on('error', () => {
      clearTimeout(timer);
      resolve({ ok: false, error: '找不到 swift 工具，請改用 AI 視覺解題或安裝 Xcode Command Line Tools' });
    });
  });
}

function applyAlwaysOnTop(win, isPet) {
  if (!win || win.isDestroyed()) return;
  try {
    win.setAlwaysOnTop(true, isPet ? 'screen-saver' : 'floating');
    if (isPet && typeof win.setVisibleOnAllWorkspaces === 'function') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
  } catch (_) {}
}

module.exports = {
  platformName: 'darwin',
  ocrLabel: 'macOS Vision OCR',
  windowIconFile: 'app_icon.png',
  keyEncryptionLabel: '已透過 macOS 鑰匙圈（Keychain）加密保護',
  supportsDesktopShortcut: true,
  getLoginLaunchConfig,
  createDesktopShortcut,
  createMediaBridge,
  runNativeOcr,
  applyAlwaysOnTop,
};
