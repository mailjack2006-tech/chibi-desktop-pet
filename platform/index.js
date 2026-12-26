const win32Adapter = require('./win32');
const darwinAdapter = require('./darwin');

function translatePlatform(tFn, key, fallback) {
  if (typeof tFn === 'function') {
    const out = tFn(key);
    if (typeof out === 'string' && out && out !== key) return out;
  }
  return fallback;
}

const fallbackAdapter = {
  platformName: process.platform,
  ocrLabel: '本機離線 OCR',
  getOcrLabel: (tFn) => translatePlatform(tFn, 'platform.ocrLabelFallback', '本機離線 OCR'),
  windowIconFile: 'app_icon.png',
  keyEncryptionLabel: '已透過系統金鑰服務加密保護',
  getKeyEncryptionLabel: (tFn) => translatePlatform(tFn, 'platform.keyEncryptionFallback', '已透過系統金鑰服務加密保護'),
  supportsDesktopShortcut: false,
  getLoginLaunchConfig: (_root, _appPath, execPath) => ({ path: execPath, args: [] }),
  createDesktopShortcut: async () => false,
  createMediaBridge: () => null,
  runNativeOcr: async (_appDir, _pngPath, options = {}) => ({
    ok: false,
    error: translatePlatform(
      options && options.t,
      'platform.ocrErrUnsupportedOs',
      '目前作業系統不支援內建離線 OCR，可直接送交 AI 視覺辨識'
    ),
  }),
  triggerSystemVolume: async () => false,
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
