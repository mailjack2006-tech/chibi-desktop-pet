const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

function getLoginLaunchConfig(portableRoot, appPath, execPath) {
  const launcherExe = path.join(portableRoot, 'Chibi桌寵.exe');
  if (fs.existsSync(launcherExe)) {
    return { path: launcherExe, args: [] };
  }
  return { path: execPath, args: [`"${appPath}"`] };
}

function createDesktopShortcut({ portableRoot, appDir, appPath, execPath }) {
  return new Promise((resolve) => {
    const launcherExe = path.join(portableRoot, 'Chibi桌寵.exe');
    const useLauncher = fs.existsSync(launcherExe);
    const target = useLauncher ? launcherExe : execPath;
    const args = useLauncher ? '' : `"${appPath}"`;
    const workDir = useLauncher ? portableRoot : appDir;
    const icon = path.join(appDir, 'assets', 'app_icon.ico');
    const esc = (s) => String(s).replace(/'/g, "''");
    const psScript = [
      "$sh = New-Object -ComObject WScript.Shell;",
      "$desk = [Environment]::GetFolderPath('Desktop');",
      "$oldLnk = Join-Path $desk 'Chibi 設定中心.lnk';",
      "if (Test-Path $oldLnk) { Remove-Item $oldLnk -Force -ErrorAction SilentlyContinue };",
      "$lnk = $sh.CreateShortcut((Join-Path $desk 'Chibi 桌寵.lnk'));",
      `$lnk.TargetPath = '${esc(target)}';`,
      `$lnk.Arguments = '${esc(args)}';`,
      `$lnk.WorkingDirectory = '${esc(workDir)}';`,
      fs.existsSync(icon) ? `$lnk.IconLocation = '${esc(icon)},0';` : '',
      "$lnk.Description = 'Chibi 桌寵（執行中雙擊即開啟控制中心）';",
      "$lnk.Save();",
    ].join(' ');
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { windowsHide: true });
    proc.on('exit', (code) => resolve(code === 0));
    proc.on('error', () => resolve(false));
  });
}

function createMediaBridge(appDir, { onMessage, onExit }) {
  const scriptPath = path.join(appDir, 'scripts', 'smtc_bridge.ps1');
  if (!fs.existsSync(scriptPath)) return null;

  const proc = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, String(process.pid)],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );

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
  proc.on('exit', () => {
    if (onExit) onExit();
  });

  return {
    sendCommand(rawCmd) {
      if (!proc || proc.killed || !proc.stdin || !proc.stdin.writable) return false;
      try {
        proc.stdin.write(`${rawCmd}\n`);
        return true;
      } catch (_) {
        return false;
      }
    },
    stop() {
      try {
        if (proc.stdin && proc.stdin.writable) proc.stdin.write('quit\n');
      } catch (_) {}
      try {
        proc.kill();
      } catch (_) {}
    },
  };
}

function runNativeOcr(appDir, pngPath) {
  return new Promise((resolve) => {
    const scriptPath = path.join(appDir, 'scripts', 'win_ocr.ps1');
    if (!fs.existsSync(scriptPath)) {
      return resolve({ ok: false, error: '找不到 OCR 腳本 scripts/win_ocr.ps1' });
    }
    const ps = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-ImagePath', pngPath],
      { windowsHide: true }
    );
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try {
        ps.kill();
      } catch (_) {}
      resolve({ ok: false, error: 'OCR 辨識逾時' });
    }, 12000);
    ps.stdout.on('data', (d) => (out += d.toString('utf8')));
    ps.stderr.on('data', (d) => (err += d.toString('utf8')));
    ps.on('close', () => {
      clearTimeout(timer);
      try {
        const line = out.trim().split(/\r?\n/).pop() || '{}';
        const parsed = JSON.parse(line);
        resolve(parsed);
      } catch (_) {
        resolve({ ok: false, error: err.trim() || 'OCR 輸出解析失敗' });
      }
    });
    ps.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: e.message });
    });
  });
}

function applyAlwaysOnTop(win) {
  if (!win || win.isDestroyed()) return;
  try {
    win.setAlwaysOnTop(true, 'screen-saver');
  } catch (_) {}
}

module.exports = {
  platformName: 'win32',
  ocrLabel: 'Windows 離線 OCR',
  windowIconFile: 'app_icon.ico',
  keyEncryptionLabel: '已透過 Windows 系統級加密（DPAPI）保護',
  supportsDesktopShortcut: true,
  getLoginLaunchConfig,
  createDesktopShortcut,
  createMediaBridge,
  runNativeOcr,
  applyAlwaysOnTop,
};
