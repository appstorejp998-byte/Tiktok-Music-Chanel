const { app, dialog, ipcMain, shell } = require('electron');
const cp = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

let installed = false;
let lastCpuInfo = os.cpus();
let cachedGpu = { name: 'RTX 4060', util: 12, ts: 0 };
let artCacheMem = null;

function sampleCpuPercent() {
  const cpus = os.cpus();
  let idleDelta = 0;
  let totalDelta = 0;
  for (let i = 0; i < cpus.length; i++) {
    const cur = cpus[i].times;
    const prev = (lastCpuInfo[i] && lastCpuInfo[i].times) || cur;
    const idle = cur.idle - prev.idle;
    const total = (cur.user + cur.nice + cur.sys + cur.irq + cur.idle) -
                  (prev.user + prev.nice + prev.sys + prev.irq + prev.idle);
    idleDelta += Math.max(0, idle);
    totalDelta += Math.max(0, total);
  }
  lastCpuInfo = cpus;
  if (totalDelta <= 0) return 8;
  return Math.max(2, Math.min(99, Math.round(100 * (1 - idleDelta / totalDelta))));
}

function cleanGpuShortName(raw) {
  return String(raw || 'RTX 4060')
    .replace(/NVIDIA\s+GeForce\s+/i, '')
    .replace(/\s+Laptop\s+GPU/i, '')
    .replace(/\s+With\s+Max-Q.*/i, '')
    .trim() || 'RTX 4060';
}

function refreshGpuAsync() {
  if (Date.now() - cachedGpu.ts < 2800) return;
  cachedGpu.ts = Date.now();
  cp.execFile(
    'nvidia-smi',
    ['--query-gpu=name,utilization.gpu', '--format=csv,noheader,nounits'],
    { timeout: 1500, windowsHide: true },
    (err, stdout) => {
      if (err || !stdout) return;
      const line = String(stdout).trim().split(/\r?\n/)[0] || '';
      const parts = line.split(',');
      if (parts.length >= 2) {
        const util = parseInt(parts[1].trim(), 10);
        cachedGpu = {
          name: cleanGpuShortName(parts[0]),
          util: Number.isFinite(util) ? util : 0,
          ts: Date.now(),
        };
      }
    }
  );
}

function resolveDriveSyncRoot() {
  for (const drv of ['H', 'G', 'I', 'D', 'E']) {
    const p = `${drv}:\\My Drive\\Tiktok Music - Doan nhac`;
    if (fs.existsSync(p)) return p;
  }
  const localOut = path.join(os.homedir(), 'Videos', 'Tiktok Music');
  try { fs.mkdirSync(localOut, { recursive: true }); } catch {}
  return localOut;
}

function getPrefsPath() {
  const dir = app.getPath('userData');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  return path.join(dir, 'nle-export-prefs.json');
}

function readNlePrefs() {
  const driveRoot = resolveDriveSyncRoot();
  const defOut = path.join(driveRoot, 'Xuat');
  try { fs.mkdirSync(defOut, { recursive: true }); } catch {}
  const defaults = {
    format: 'mp4_h264_aac',
    resolution: '1080x1920',
    fps: 60,
    audioBitrate: '320k',
    phraseSnap: '-0.25s / +0.40s',
    studioLock: true,
    outputDir: defOut,
    customBgPath: '',
  };
  try {
    const p = getPrefsPath();
    if (fs.existsSync(p)) Object.assign(defaults, JSON.parse(fs.readFileSync(p, 'utf8')));
  } catch {}
  defaults.outputDir = global.__getTiktokOutputDir?.() || defaults.outputDir;
  return defaults;
}

function writeNlePrefs(patch) {
  const next = Object.assign(readNlePrefs(), patch || {});
  if (Object.hasOwn(patch || {}, 'outputDir')) global.__setTiktokOutputDir?.(next.outputDir);
  try {
    fs.writeFileSync(getPrefsPath(), JSON.stringify(next, null, 2), 'utf8');
    const studioPrefs = path.resolve(__dirname, '..', '..', 'Tiktok Studio files', 'nle-export-prefs.json');
    if (fs.existsSync(path.dirname(studioPrefs))) fs.writeFileSync(studioPrefs, JSON.stringify(next, null, 2), 'utf8');
    if (process.resourcesPath) {
      const resPrefs = path.join(process.resourcesPath, 'Tiktok Studio files', 'nle-export-prefs.json');
      if (fs.existsSync(path.dirname(resPrefs))) fs.writeFileSync(resPrefs, JSON.stringify(next, null, 2), 'utf8');
    }
  } catch {}
  return next;
}

function getArtCachePath() {
  return path.join(app.getPath('userData'), 'nle-artwork-cache.json');
}

function loadArtCache() {
  if (artCacheMem) return artCacheMem;
  artCacheMem = {};
  try {
    const p = getArtCachePath();
    if (fs.existsSync(p)) artCacheMem = JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch {}
  return artCacheMem;
}

function saveArtCache() {
  if (!artCacheMem) return;
  try { fs.writeFileSync(getArtCachePath(), JSON.stringify(artCacheMem), 'utf8'); } catch {}
}

function fetchItunesCoverOnce(term) {
  return new Promise(resolve => {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=1`;
    const req = https.get(url, { timeout: 2600 }, res => {
      let raw = '';
      res.on('data', chunk => { if (raw.length < 35000) raw += chunk; });
      res.on('end', () => {
        try {
          const obj = JSON.parse(raw);
          const art = obj && obj.results && obj.results[0] && (obj.results[0].artworkUrl100 || obj.results[0].artworkUrl60);
          resolve(typeof art === 'string' ? art : '');
        } catch {
          resolve('');
        }
      });
    });
    req.on('error', () => resolve(''));
    req.on('timeout', () => { try { req.destroy(); } catch {} resolve(''); });
  });
}

function scanExportedVideos(dirPath) {
  const results = [];
  const roots = [dirPath, resolveDriveSyncRoot(), path.join(os.homedir(), 'Videos', 'Tiktok Music')].filter(Boolean);
  const seen = new Set();
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    let entries = [];
    try { entries = fs.readdirSync(r, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = path.join(r, ent.name);
      if (ent.isDirectory() && !ent.name.startsWith('_') && ent.name !== 'Kho_Nhac_Trend_San_Sang') {
        let sub = [];
        try { sub = fs.readdirSync(full); } catch {}
        for (const sf of sub) {
          if (/\.mp4$/i.test(sf)) {
            const fp = path.join(full, sf);
            if (!seen.has(fp)) {
              seen.add(fp);
              try {
                const st = fs.statSync(fp);
                results.push({ name: sf, folder: full, path: fp, mtimeMs: st.mtimeMs, sizeMb: +(st.size / 1048576).toFixed(1) });
              } catch {}
            }
          }
        }
      } else if (ent.isFile() && /\.mp4$/i.test(ent.name) && !seen.has(full)) {
        seen.add(full);
        try {
          const st = fs.statSync(full);
          results.push({ name: ent.name, folder: r, path: full, mtimeMs: st.mtimeMs, sizeMb: +(st.size / 1048576).toFixed(1) });
        } catch {}
      }
    }
  }
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.slice(0, 40);
}

function installNleTelemetry() {
  if (installed) return;
  installed = true;
  refreshGpuAsync();

  ipcMain.handle('tiktok:nle-read-audio', async (_ev, srcUrlOrPath) => {
    try {
      if (!srcUrlOrPath || typeof srcUrlOrPath !== 'string') return null;
      let filePath = srcUrlOrPath;
      if (filePath.startsWith('file://')) {
        const { fileURLToPath } = require('node:url');
        filePath = fileURLToPath(filePath.split('?')[0]);
      }
      if (!fs.existsSync(filePath)) return null;
      const st = fs.statSync(filePath);
      if (!st.isFile() || st.size > 90 * 1024 * 1024) return null;
      return await fs.promises.readFile(filePath);
    } catch {
      return null;
    }
  });

  ipcMain.handle('tiktok:nle-telemetry', async () => {
    refreshGpuAsync();
    const prefs = readNlePrefs();
    return {
      gpuName: cachedGpu.name,
      gpuUtil: cachedGpu.util,
      cpuUtil: sampleCpuPercent(),
      driveRoot: resolveDriveSyncRoot(),
      prefs,
    };
  });

  ipcMain.handle('tiktok:nle-resolve-artworks', async (_ev, items) => {
    const cache = loadArtCache();
    const out = {};
    const todo = [];
    for (const it of (Array.isArray(items) ? items : []).slice(0, 24)) {
      if (!it || !it.key || !it.query) continue;
      if (typeof cache[it.key] === 'string' && cache[it.key]) {
        out[it.key] = cache[it.key];
      } else if (cache[it.key] === undefined) {
        todo.push(it);
      }
    }
    let dirty = false;
    // Fetch up to 10 missing artworks concurrently in batches of 5
    for (let i = 0; i < Math.min(todo.length, 10); i += 5) {
      const batch = todo.slice(i, i + 5);
      await Promise.all(batch.map(async b => {
        const url = await fetchItunesCoverOnce(b.query);
        cache[b.key] = url || '';
        if (url) out[b.key] = url;
        dirty = true;
      }));
    }
    if (dirty) saveArtCache();
    return out;
  });

  ipcMain.handle('tiktok:nle-save-prefs', async (_ev, patch) => writeNlePrefs(patch));

  ipcMain.handle('tiktok:nle-pick-dir', async () => {
    const cur = readNlePrefs();
    const res = await dialog.showOpenDialog({
      title: 'Chọn thư mục lưu video xuất ra',
      defaultPath: cur.outputDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!res.canceled && res.filePaths && res.filePaths[0]) return writeNlePrefs({ outputDir: res.filePaths[0] });
    return cur;
  });

  ipcMain.handle('tiktok:nle-pick-bg', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Chọn ảnh nền khung dọc 9:16',
      filters: [{ name: 'Hình ảnh', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
      properties: ['openFile'],
    });
    if (!res.canceled && res.filePaths && res.filePaths[0]) return writeNlePrefs({ customBgPath: res.filePaths[0] });
    return readNlePrefs();
  });

  ipcMain.handle('tiktok:nle-list-exports', async () => {
    const prefs = readNlePrefs();
    return { ok: true, outputDir: prefs.outputDir, items: scanExportedVideos(prefs.outputDir) };
  });

  ipcMain.handle('tiktok:nle-open-path', async (_ev, targetPath, revealOnly) => {
    if (!targetPath) return false;
    try {
      if (revealOnly) shell.showItemInFolder(targetPath);
      else await shell.openPath(targetPath);
      return true;
    } catch {
      return false;
    }
  });
}

module.exports = { installNleTelemetry };
