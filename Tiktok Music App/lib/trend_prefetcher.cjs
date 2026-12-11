const { app, ipcMain } = require('electron');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

let installed = false;
const state = {
  running: false,
  pausedForUser: false,
  limit: 15,
  done: 0,
  total: 0,
  currentTrack: '',
  queue: [],
  activeChild: null,
  foregroundBusy: 0,
  foregroundCooldownUntil: 0,
  discoveredTracks: [],
};

function normSlug(text) {
  let s = String(text || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/\([^)]*(?:feat|ft|official|audio|video|mv|lyrics)[^)]*\)/g, ' ');
  s = s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return s.slice(0, 48) || 'track';
}

function makeTrackKey(title, artist) {
  const ts = normSlug(title);
  const as = artist ? normSlug(artist) : 'any';
  const raw = `${ts}__${as}`;
  const digest = crypto.createHash('sha1').update(raw, 'utf8').digest('hex').slice(0, 8);
  return `${ts.slice(0, 28)}_${as.slice(0, 18)}_${digest}`;
}

function resolveTurboCacheRoot() {
  for (const drv of ['H', 'G', 'I', 'D', 'E']) {
    const gd = `${drv}:\\My Drive`;
    if (fs.existsSync(gd)) {
      const target = path.join(gd, 'Tiktok Music - Doan nhac', 'Kho_Nhac_Trend_San_Sang');
      try {
        fs.mkdirSync(target, { recursive: true });
        return target;
      } catch {}
    }
  }
  const fallback = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Tiktok Music', 'Kho_Nhac_Trend_San_Sang');
  try { fs.mkdirSync(fallback, { recursive: true }); } catch {}
  return fallback;
}

function resolveStudioAndPython() {
  const studioCandidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'Tiktok Studio files') : '',
    path.resolve(__dirname, '..', '..', 'Tiktok Studio files'),
  ];
  const studioDir = studioCandidates.find(d => d && fs.existsSync(path.join(d, 'tiktok_ai.py'))) || studioCandidates[1];
  const pyCandidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'runtime', 'python', 'python.exe') : '',
    path.resolve(__dirname, '..', 'runtime', 'python', 'python.exe'),
    path.resolve(__dirname, '..', '..', 'runtime', 'python', 'python.exe'),
  ];
  const pyBin = pyCandidates.find(p => p && fs.existsSync(p)) || 'python';
  return { studioDir, pyBin };
}

function readReadyIndex() {
  const root = resolveTurboCacheRoot();
  const idxPath = path.join(root, 'prefetch-ready-index.json');
  const readyTitles = [];
  const readyKeys = [];
  if (fs.existsSync(idxPath)) {
    try {
      const obj = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
      const tracks = (obj && obj.tracks) || {};
      for (const [k, info] of Object.entries(tracks)) {
        if (info && info.audioPath && fs.existsSync(info.audioPath)) {
          readyKeys.push(k);
          readyTitles.push(normSlug(info.title || ''));
        }
      }
    } catch {}
  }
  return { cacheDir: root, readyKeys, readyTitles };
}

function harvestTracksFromDiscoveryPayload(payload) {
  if (!payload || typeof payload !== 'object') return;
  const found = [];
  const visit = (node, depth = 0) => {
    if (!node || depth > 5) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      if (typeof node.title === 'string' && node.title.trim() && (typeof node.artist === 'string' || typeof node.subtitle === 'string')) {
        found.push({ title: node.title.trim(), artist: String(node.artist || node.subtitle || '').trim() });
        return;
      }
      for (const val of Object.values(node)) visit(val, depth + 1);
    }
  };
  visit(payload, 0);
  if (found.length > 0) {
    const seen = new Set();
    const dedup = [];
    for (const t of found) {
      const k = makeTrackKey(t.title, t.artist);
      if (!seen.has(k)) {
        seen.add(k);
        dedup.push(t);
      }
    }
    state.discoveredTracks = dedup;
  }
}

function preemptForForegroundUserAction() {
  state.foregroundCooldownUntil = Date.now() + 9500;
  if (state.running) {
    state.pausedForUser = true;
    // Immediately abort active background download so user's manual search gets 100% network & GPU!
    if (state.activeChild && state.activeChild._currentItem) {
      state.queue.unshift(state.activeChild._currentItem);
      const pid = state.activeChild.pid;
      state.activeChild = null;
      try {
        if (process.platform === 'win32' && pid) {
          cp.spawn('taskkill', ['/F', '/T', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' });
        }
      } catch {}
    }
  }
}

function pumpQueue() {
  if (!state.running) return;
  if (state.activeChild) return;

  if (state.foregroundBusy > 0 || Date.now() < state.foregroundCooldownUntil) {
    state.pausedForUser = true;
    setTimeout(pumpQueue, 1200);
    return;
  }
  state.pausedForUser = false;

  if (state.queue.length === 0) {
    state.running = false;
    state.currentTrack = '';
    return;
  }

  const nextItem = state.queue.shift();
  state.currentTrack = `${nextItem.title}${nextItem.artist ? ' — ' + nextItem.artist : ''}`;
  const { studioDir, pyBin } = resolveStudioAndPython();
  const workerScript = path.join(studioDir, 'domains', 'media', 'studio_prefetch_worker.py');
  if (!fs.existsSync(workerScript)) {
    state.running = false;
    return;
  }

  const child = cp.spawn(pyBin, [workerScript, '--title', nextItem.title, '--artist', nextItem.artist || ''], {
    cwd: studioDir,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, TIKTOK_RECORDING_CAPTION_CACHE: path.join(app.getPath('userData'), 'recording-captions-v2') },
  });
  child._currentItem = nextItem;
  state.activeChild = child;

  child.on('close', () => {
    const wasPreempted = state.activeChild !== child;
    if (!wasPreempted) {
      state.activeChild = null;
      state.done = Math.min(state.total, state.done + 1);
    }
    if (state.running) {
      setTimeout(pumpQueue, wasPreempted ? 1200 : 350);
    }
  });
}

function buildStatusSnapshot() {
  const idx = readReadyIndex();
  return {
    ok: true,
    running: state.running,
    pausedForUser: state.pausedForUser,
    limit: state.limit,
    done: state.done,
    total: state.total,
    currentTrack: state.currentTrack,
    cacheDir: idx.cacheDir,
    readyCount: idx.readyKeys.length,
    readyKeys: idx.readyKeys,
    readyTitles: idx.readyTitles,
  };
}

function installTrendPrefetcher() {
  if (installed) return;
  installed = true;

  // Wrap ipcMain.handle BEFORE handlers register so manual search/song-load ALWAYS preempts background work!
  const origHandle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, listener) => {
    const ch = String(channel || '');
    if (ch.startsWith('tiktok:prefetch-')) {
      return origHandle(channel, listener);
    }
    return origHandle(channel, async (event, ...args) => {
      const isDiscovery = /discover|chart|home/i.test(ch);
      const isHeavyUserTask = /search|choose|select|song|track|record|segment|caption|lyric|align|translat|render|export/i.test(ch);
      if (isHeavyUserTask) {
        state.foregroundBusy += 1;
        preemptForForegroundUserAction();
      }
      try {
        const res = await listener(event, ...args);
        if (isDiscovery) harvestTracksFromDiscoveryPayload(res);
        return res;
      } finally {
        if (isHeavyUserTask) {
          state.foregroundBusy = Math.max(0, state.foregroundBusy - 1);
          state.foregroundCooldownUntil = Date.now() + 7500;
        }
      }
    });
  };

  origHandle('tiktok:prefetch-status', async () => buildStatusSnapshot());

  origHandle('tiktok:prefetch-stop', async () => {
    state.running = false;
    state.pausedForUser = false;
    state.queue = [];
    state.currentTrack = '';
    if (state.activeChild && state.activeChild.pid) {
      const pid = state.activeChild.pid;
      state.activeChild = null;
      try { cp.spawn('taskkill', ['/F', '/T', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' }); } catch {}
    }
    return buildStatusSnapshot();
  });

  origHandle('tiktok:prefetch-start', async (_ev, opts = {}) => {
    const limit = Math.max(1, Math.min(100, Number(opts.limit) || 15));
    const incoming = Array.isArray(opts.tracks) && opts.tracks.length > 0 ? opts.tracks : state.discoveredTracks;
    const seen = new Set();
    const cleanList = [];
    for (const item of [...incoming, ...state.discoveredTracks]) {
      if (!item || !item.title) continue;
      const k = makeTrackKey(item.title, item.artist || '');
      if (!seen.has(k)) {
        seen.add(k);
        cleanList.push({ title: String(item.title).trim(), artist: String(item.artist || '').trim(), key: k });
      }
      if (cleanList.length >= limit) break;
    }

    const { readyKeys } = readReadyIndex();
    const readySet = new Set(readyKeys);
    const todo = cleanList.filter(x => !readySet.has(x.key));

    state.limit = limit;
    state.total = cleanList.length;
    state.done = cleanList.length - todo.length;
    state.queue = todo;
    state.running = todo.length > 0;
    state.pausedForUser = false;
    state.currentTrack = todo.length > 0 ? `${todo[0].title}` : '';
    if (state.running) setTimeout(pumpQueue, 150);
    return buildStatusSnapshot();
  });
}

module.exports = { installTrendPrefetcher };
