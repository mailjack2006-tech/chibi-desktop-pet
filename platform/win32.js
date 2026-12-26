const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

function translatePlatform(tFn, key, fallback) {
  if (typeof tFn === 'function') {
    const out = tFn(key);
    if (typeof out === 'string' && out && out !== key) return out;
  }
  return fallback;
}

function getLoginLaunchConfig(portableRoot, appPath, execPath) {
  const launcherExe = path.join(portableRoot, 'Chibi桌寵.exe');
  if (fs.existsSync(launcherExe)) {
    return { path: launcherExe, args: [] };
  }
  return { path: execPath, args: [`"${appPath}"`] };
}

function createDesktopShortcut({ portableRoot, appDir, appPath, execPath, t }) {
  return new Promise((resolve) => {
    const launcherExe = path.join(portableRoot, 'Chibi桌寵.exe');
    const useLauncher = fs.existsSync(launcherExe);
    const target = useLauncher ? launcherExe : execPath;
    const args = useLauncher ? '' : `"${appPath}"`;
    const workDir = useLauncher ? portableRoot : appDir;
    const icon = path.join(appDir, 'assets', 'app_icon.ico');
    const iconLoc = fs.existsSync(icon) ? `${icon},0` : '';
    const shortcutDesc = translatePlatform(
      t,
      'platform.shortcutDescription',
      'Chibi 桌寵（執行中雙擊即開啟控制中心）'
    );
    const psScript = [
      "$sh = New-Object -ComObject WScript.Shell;",
      "$desk = [Environment]::GetFolderPath('Desktop');",
      "$oldLnk = Join-Path $desk 'Chibi 設定中心.lnk';",
      "if (Test-Path -LiteralPath $oldLnk) { Remove-Item -LiteralPath $oldLnk -Force -ErrorAction SilentlyContinue };",
      "$lnk = $sh.CreateShortcut((Join-Path $desk 'Chibi 桌寵.lnk'));",
      "$lnk.TargetPath = [string]$env:CHIBI_TARGET;",
      "$lnk.Arguments = [string]$env:CHIBI_ARGS;",
      "$lnk.WorkingDirectory = [string]$env:CHIBI_WORKDIR;",
      "if (-not [string]::IsNullOrEmpty($env:CHIBI_ICON)) { $lnk.IconLocation = $env:CHIBI_ICON };",
      "$lnk.Description = [string]$env:CHIBI_DESC;",
      "$lnk.Save();",
    ].join(' ');
    let settled = false;
    let proc = null;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Boolean(ok));
    };
    const timer = setTimeout(() => {
      try {
        if (proc && !proc.killed) proc.kill();
      } catch (_) {}
      finish(false);
    }, 10000);
    try {
      proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        windowsHide: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          CHIBI_TARGET: String(target || ''),
          CHIBI_ARGS: String(args || ''),
          CHIBI_WORKDIR: String(workDir || ''),
          CHIBI_ICON: iconLoc,
          CHIBI_DESC: shortcutDesc,
        },
      });
      proc.on('exit', (code) => finish(code === 0));
      proc.on('error', () => finish(false));
    } catch (_) {
      finish(false);
    }
  });
}

function createMediaBridge(appDir, { onMessage, onExit }) {
  const scriptPath = path.join(appDir, 'scripts', 'smtc_bridge.ps1');
  if (!fs.existsSync(scriptPath)) return null;

  let proc;
  try {
    proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, String(process.pid)],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );
  } catch (_) {
    return null;
  }

  let exited = false;
  const notifyExit = () => {
    if (exited) return;
    exited = true;
    if (onExit) onExit();
  };

  if (proc.stdin) proc.stdin.on('error', () => {});
  if (proc.stdout) proc.stdout.on('error', () => {});
  if (proc.stderr) proc.stderr.on('error', () => {});

  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (onMessage) onMessage(msg);
      } catch (_) {}
    }
  });
  proc.stderr.on('data', () => {});
  proc.on('error', () => {
    notifyExit();
  });
  proc.on('exit', () => {
    notifyExit();
  });

  return {
    sendCommand(rawCmd) {
      if (exited || !proc || proc.killed || !proc.stdin || proc.stdin.destroyed || !proc.stdin.writable) return false;
      try {
        proc.stdin.write(`${rawCmd}\n`);
        return true;
      } catch (_) {
        return false;
      }
    },
    stop() {
      exited = true;
      try {
        if (proc.stdin && !proc.stdin.destroyed && proc.stdin.writable) proc.stdin.write('quit\n');
      } catch (_) {}
      try {
        if (!proc.killed) proc.kill();
      } catch (_) {}
    },
  };
}

function runNativeOcr(appDir, pngPath, options = {}) {
  const tFn = options && typeof options.t === 'function' ? options.t : null;
  const appLocale =
    options && typeof options.locale === 'string' && options.locale.trim()
      ? options.locale.trim()
      : '';
  return new Promise((resolve) => {
    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) {
      return resolve({ ok: false, aborted: true, error: translatePlatform(tFn, 'platform.ocrErrAborted', '已取消 OCR 辨識') });
    }
    const scriptPath = path.join(appDir, 'scripts', 'win_ocr.ps1');
    if (!fs.existsSync(scriptPath)) {
      return resolve({ ok: false, error: translatePlatform(tFn, 'platform.ocrErrMissingScript', '找不到 OCR 腳本 scripts/win_ocr.ps1') });
    }
    let ps = null;
    let settled = false;
    let cancelling = false;
    let cancelRes = null;
    let cancelWaitTimer = null;
    let out = '';
    let err = '';
    const MAX_OCR_IO_CHARS = 256 * 1024;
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
      resolve(res);
    };
    const killAndFinish = (res) => {
      if (settled || cancelling) return;
      cancelling = true;
      cancelRes = res;
      clearTimeout(timer);
      try {
        if (ps && !ps.killed) ps.kill();
      } catch (_) {}
      if (!ps || ps.exitCode !== null || ps.signalCode !== null) {
        finish(res);
        return;
      }
      // Wait briefly for powershell.exe to close file handles before caller unlinks temp PNG
      cancelWaitTimer = setTimeout(() => {
        cancelWaitTimer = null;
        finish(res);
      }, 400);
      if (cancelWaitTimer.unref) cancelWaitTimer.unref();
    };
    const onAbort = () => {
      killAndFinish({ ok: false, aborted: true, error: translatePlatform(tFn, 'platform.ocrErrAborted', '已取消 OCR 辨識') });
    };
    const timer = setTimeout(() => {
      killAndFinish({ ok: false, error: translatePlatform(tFn, 'platform.ocrErrTimeout', 'OCR 辨識逾時') });
    }, 12000);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const spawnEnv = appLocale
      ? { ...process.env, CHIBI_APP_LOCALE: appLocale }
      : process.env;
    try {
      ps = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-ImagePath', pngPath],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: spawnEnv }
      );
    } catch (e) {
      return finish({ ok: false, error: e.message });
    }
    ps.stdout.setEncoding('utf8');
    ps.stderr.setEncoding('utf8');
    ps.stdout.on('data', (d) => {
      if (out.length < MAX_OCR_IO_CHARS) out += d.slice(0, MAX_OCR_IO_CHARS - out.length);
    });
    ps.stderr.on('data', (d) => {
      if (err.length < MAX_OCR_IO_CHARS) err += d.slice(0, MAX_OCR_IO_CHARS - err.length);
    });
    ps.on('close', () => {
      if (cancelling) {
        finish(cancelRes);
        return;
      }
      try {
        const line = out.trim().split(/\r?\n/).pop() || '{}';
        const parsed = JSON.parse(line);
        if (parsed && !parsed.ok && parsed.error) {
          const rawCode = String(parsed.error);
          parsed.errorCode = rawCode;
          const locLow = appLocale.toLowerCase();
          if (rawCode === 'no_ocr_language_pack') {
            parsed.error = locLow.startsWith('en')
              ? translatePlatform(tFn, 'platform.ocrErrNoLangPack', 'No Windows OCR language pack installed. Install a language pack in Windows Settings or use Ask AI.')
              : locLow === 'zh-cn'
                ? translatePlatform(tFn, 'platform.ocrErrNoLangPack', '系统未安装 Windows OCR 语言包，请在系统设置中安装语言包或点击“AI 深度解读”')
                : translatePlatform(tFn, 'platform.ocrErrNoLangPack', '系統未安裝 Windows OCR 語言包，請在系統設定中安裝語言包或點選「AI 深度解讀」');
          } else if (rawCode === 'image_not_found') {
            parsed.error = locLow.startsWith('en')
              ? translatePlatform(tFn, 'platform.ocrErrImageNotFound', 'Failed to read captured screenshot')
              : locLow === 'zh-cn'
                ? translatePlatform(tFn, 'platform.ocrErrImageNotFound', '无法读取截图文件')
                : translatePlatform(tFn, 'platform.ocrErrImageNotFound', '無法讀取截圖檔案');
          }
        }
        finish(parsed);
      } catch (_) {
        finish({ ok: false, error: err.trim() || translatePlatform(tFn, 'platform.ocrErrParseFailed', 'OCR 輸出解析失敗') });
      }
    });
    ps.on('error', (e) => {
      finish({ ok: false, error: e.message });
    });
  });
}

function triggerSystemVolume(action) {
  return new Promise((resolve) => {
    const vk = action === 'up' ? '0xAF' : action === 'down' ? '0xAE' : action === 'mute' ? '0xAD' : '';
    if (!vk) return resolve(false);
    const count = action === 'mute' ? 1 : 3;
    const cmd = `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class V{[DllImport("user32.dll")]public static extern void keybd_event(byte b,byte s,uint f,UIntPtr e);}'; for($i=0;$i -lt ${count};$i++){[V]::keybd_event(${vk},0,0,[UIntPtr]::Zero);[V]::keybd_event(${vk},0,2,[UIntPtr]::Zero);Start-Sleep -Milliseconds 25}`;
    let settled = false;
    let child = null;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Boolean(ok));
    };
    const timer = setTimeout(() => {
      try {
        if (child && !child.killed) child.kill();
      } catch (_) {}
      finish(false);
    }, 4000);
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
        windowsHide: true,
        stdio: 'ignore',
      });
      child.on('exit', (code) => finish(code === 0));
      child.on('error', () => finish(false));
    } catch (_) {
      finish(false);
    }
  });
}

function getOcrLabel(tFn) {
  return translatePlatform(tFn, 'platform.ocrLabelWin32', 'Windows 離線 OCR');
}

function getKeyEncryptionLabel(tFn) {
  return translatePlatform(tFn, 'platform.keyEncryptionWin32', '已透過 Windows 系統級加密（DPAPI）保護');
}

function applyAlwaysOnTop(win, isPet = false, _opts = {}) {
  if (!win || win.isDestroyed()) return;
  try {
    win.setAlwaysOnTop(true, isPet ? 'screen-saver' : 'floating');
  } catch (_) {}
}

module.exports = {
  platformName: 'win32',
  ocrLabel: 'Windows 離線 OCR',
  getOcrLabel,
  windowIconFile: 'app_icon.ico',
  keyEncryptionLabel: '已透過 Windows 系統級加密（DPAPI）保護',
  getKeyEncryptionLabel,
  supportsDesktopShortcut: true,
  getLoginLaunchConfig,
  createDesktopShortcut,
  createMediaBridge,
  runNativeOcr,
  triggerSystemVolume,
  applyAlwaysOnTop,
};
