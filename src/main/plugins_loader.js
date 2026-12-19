// Modular Plugin Loader & Runtime for Chibi Desktop Pet Engine.
// Scans <root>/plugins/<id>/manifest.json (+ optional index.js) with zero core-code edits required.
const fs = require('fs');
const path = require('path');

function sanitizePluginId(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 42);
}

function buildDefaultConfig(schema) {
  const out = {};
  if (!Array.isArray(schema)) return out;
  for (const field of schema) {
    if (!field || !field.key) continue;
    out[field.key] = field.default !== undefined ? field.default : '';
  }
  return out;
}

function sanitizeWidgetView(raw, manifest) {
  if (!raw || typeof raw !== 'object') return null;
  const actions = Array.isArray(raw.actions)
    ? raw.actions
        .slice(0, 6)
        .map((a) => {
          if (!a || typeof a !== 'object') return null;
          const label = String(a.label || '').trim().slice(0, 24);
          const url = String(a.url || '').trim();
          if (!label || !/^https?:\/\//i.test(url)) return null;
          return { label, url };
        })
        .filter(Boolean)
    : [];

  return {
    id: manifest.id,
    name: manifest.name,
    icon: String(raw.icon || manifest.icon || 'spark').slice(0, 24),
    badge: String(raw.badge || '').trim().slice(0, 28),
    title: String(raw.title || manifest.name).trim().slice(0, 48),
    subtitle: String(raw.subtitle || '').trim().slice(0, 64),
    actions,
  };
}

class PluginManager {
  constructor(portableRoot, fallbackAppDir = '') {
    this.appRoot = portableRoot;
    this.pluginsDir = path.join(portableRoot, 'plugins');
    this.fallbackDir = fallbackAppDir && path.resolve(fallbackAppDir) !== path.resolve(portableRoot)
      ? path.join(fallbackAppDir, 'plugins')
      : '';
    this.plugins = []; // [{ id, dir, manifest, moduleRef }]
  }

  scan() {
    this.plugins = [];
    const seenIds = new Set();
    const dirsToScan = [this.pluginsDir];
    if (this.fallbackDir) dirsToScan.push(this.fallbackDir);

    for (const scanDir of dirsToScan) {
      if (!fs.existsSync(scanDir)) continue;
      let entries = [];
      try {
        entries = fs.readdirSync(scanDir, { withFileTypes: true });
      } catch (_) {
        continue;
      }

      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        if (ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
        const dir = path.join(scanDir, ent.name);
        const manifestPath = path.join(dir, 'manifest.json');
        if (!fs.existsSync(manifestPath)) continue;

        try {
          const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (!raw || typeof raw !== 'object') continue;
          const id = sanitizePluginId(raw.id || ent.name);
          if (!id || seenIds.has(id)) continue;
          seenIds.add(id);
          const manifest = {
            id,
            name: String(raw.name || id).trim().slice(0, 40),
            version: String(raw.version || '1.0.0').trim().slice(0, 16),
            author: String(raw.author || 'Community').trim().slice(0, 32),
            description: String(raw.description || '').trim().slice(0, 140),
            icon: String(raw.icon || 'puzzle').trim().slice(0, 24),
            category: String(raw.category || 'widget').trim().slice(0, 20),
            entry: typeof raw.entry === 'string' && raw.entry.trim() ? path.basename(raw.entry.trim()) : 'index.js',
            settingsSchema: Array.isArray(raw.settingsSchema) ? raw.settingsSchema.slice(0, 8) : [],
          };
          this.plugins.push({ id, dir, manifest, moduleRef: null });
        } catch (err) {
          console.warn(`[ChibiPlugins] Invalid manifest in ${ent.name}:`, err.message);
        }
      }
    }

    this.plugins.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, 'zh-Hant'));
    return this.plugins;
  }

  getPluginModule(entryObj) {
    if (entryObj.moduleRef) return entryObj.moduleRef;
    const entryPath = path.resolve(entryObj.dir, entryObj.manifest.entry);
    const dirRoot = path.resolve(entryObj.dir);
    if (!entryPath.startsWith(dirRoot + path.sep) || !fs.existsSync(entryPath)) return null;
    try {
      delete require.cache[require.resolve(entryPath)];
      const mod = require(entryPath);
      entryObj.moduleRef = mod;
      return mod;
    } catch (err) {
      console.warn(`[ChibiPlugins] Failed loading ${entryObj.id}:`, err.message);
      return null;
    }
  }

  getListWithState(enabledMap = {}, configMap = {}) {
    return this.plugins.map((p) => {
      const defaults = buildDefaultConfig(p.manifest.settingsSchema);
      const userCfg = configMap && typeof configMap[p.id] === 'object' ? configMap[p.id] : {};
      return {
        ...p.manifest,
        enabled: Boolean(enabledMap && enabledMap[p.id]),
        config: { ...defaults, ...userCfg },
      };
    });
  }

  buildActiveWidgets(enabledMap = {}, configMap = {}, context = {}) {
    const widgets = [];
    for (const p of this.plugins) {
      if (!enabledMap || !enabledMap[p.id]) continue;
      const defaults = buildDefaultConfig(p.manifest.settingsSchema);
      const userCfg = configMap && typeof configMap[p.id] === 'object' ? configMap[p.id] : {};
      const mergedCfg = { ...defaults, ...userCfg };
      const mod = this.getPluginModule(p);
      if (mod && typeof mod.render === 'function') {
        try {
          const view = sanitizeWidgetView(mod.render(mergedCfg, context), p.manifest);
          if (view) widgets.push(view);
        } catch (err) {
          console.warn(`[ChibiPlugins] render() failed for ${p.id}:`, err.message);
        }
      } else {
        widgets.push(
          sanitizeWidgetView(
            {
              title: p.manifest.name,
              subtitle: p.manifest.description,
            },
            p.manifest
          )
        );
      }
    }
    return widgets;
  }
}

module.exports = { PluginManager };
