const win32Adapter = require('./win32');
const darwinAdapter = require('./darwin');

const fallbackAdapter = {
  platformName: process.platform,
  ocrLabel: '本機離線 OCR',
  windowIconFile: 'app_icon.png',
  keyEncryptionLabel: '已透過系統金鑰服務加密保護',
  supportsDesktopShortcut: false,
  getLoginLaunchConfig: (_root, _appPath, execPath) => ({ path: execPath, args: [] }),
  createDesktopShortcut: async () => false,
  createMediaBridge: () => null,
  runNativeOcr: async () => ({ ok: false, error: '目前作業系統不支援內建離線 OCR，可直接送交 AI 視覺辨識' }),
  applyAlwaysOnTop(win, isPet) {
    if (!win || win.isDestroyed()) return;
    try {
      win.setAlwaysOnTop(true, isPet ? 'screen-saver' : 'floating');
    } catch (_) {}
  },
};

const adapter =
  process.platform === 'win32'
    ? win32Adapter
    : process.platform === 'darwin'
      ? darwinAdapter
      : fallbackAdapter;

module.exports = adapter;
