globalThis._otaPath = require('node:path');
globalThis._otaFs = require('node:fs');
globalThis._otaApp = require('electron').app;
globalThis._otaBW = require('electron').BrowserWindow;
// === Tiktok Music v25: Clean Non-Recursive Boot Header ===
try {
  const { app: _a } = require('electron'), _f = require('node:fs'), _p = require('node:path');
  global.__TIKTOK_BUNDLED_APP_DIR__ = __dirname;
  const _ud = _a.getPath('userData'), _sr = _p.join(_ud, 'hotpatch_slots'), _pf = _p.join(_ud, 'hotpatch-active.json');
  let _act = ''; try { if (_f.existsSync(_pf)) _act = String(JSON.parse(_f.readFileSync(_pf, 'utf8'))?.slot || ''); } catch {}
  if (_f.existsSync(_sr)) for (const _n of _f.readdirSync(_sr)) if (_n !== _act) try { _f.rmSync(_p.join(_sr, _n), { recursive: true, force: true }); } catch {}
} catch {}
// === End OTA Bootloader Hook ===
require('./lib/lifecycle.cjs').installCleanExitLifecycle();
require('./lib/nle_telemetry.cjs').installNleTelemetry();
require('./lib/trend_prefetcher.cjs').installTrendPrefetcher();
// === BEGIN_OTA_INSTANCE_V30 ===
let _hotReloadHandler = null;
let _hotReloadEngineSync = () => {};
const __ttBaseStudioDir = (() => {
  const _p = require('node:path');
  const _f = require('node:fs');
  return [
    process.resourcesPath ? _p.join(process.resourcesPath, 'Tiktok Studio files') : '',
    _p.resolve(__dirname, '..', 'Tiktok Studio files')
  ].find(d => d && _f.existsSync(_p.join(d, 'tiktok_ai.py')))
    || _p.resolve(__dirname, '..', 'Tiktok Studio files');
})();

const otaUpdater = require('./lib/ota_updater.cjs').createOtaUpdater({
  bundledAppDir: __dirname,
  bundledStudioDir: __ttBaseStudioDir,
  onHotReload: async w => { if (_hotReloadHandler) await _hotReloadHandler(w); }
});

const _loadTiktokUiSafely = async win => {
  if (!win || win.isDestroyed()) return;
  const _p = require('node:path');
  const targetHtml = otaUpdater.getActiveIndexHtmlPath();
  const fallbackHtml = _p.join(__dirname, 'index.html');
  try {
    await win.loadFile(targetHtml);
  } catch {
    try { otaUpdater.clearActivePointer(); } catch {}
    if (_hotReloadEngineSync) _hotReloadEngineSync();
    if (targetHtml !== fallbackHtml) await win.loadFile(fallbackHtml);
  }
  if (!win.isDestroyed() && !win.isVisible()) {
    try { win.show(); } catch {}
  }
};
// === END_OTA_INSTANCE_V30 ===

const { createOtaUpdater } = require('./lib/ota_updater.cjs');
const { createRuntimeBootstrap } = require('./lib/runtime_bootstrap.cjs');
function isWritableDirectory(dirPath) {
  try {
    require('node:fs').mkdirSync(dirPath, { recursive: true });
    const probe = require('node:path').join(dirPath, '.tt-write-' + process.pid + '.tmp');
    require('node:fs').writeFileSync(probe, 'ok');
    require('node:fs').rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

const devProjectRoot = require('node:path').resolve(__dirname, '..');

function resolveBundledStudioDir() {
  const candidates = [
    process.resourcesPath ? require('node:path').join(process.resourcesPath, 'Tiktok Studio files') : '',
    require('node:path').join(require('node:path').dirname(process.execPath), 'Tiktok Studio files'),
    require('node:path').join(devProjectRoot, 'Tiktok Studio files')
  ].filter(Boolean);
  return candidates.find(dir => require('node:fs').existsSync(require('node:path').join(dir, 'tiktok_ai.py'))) || candidates[candidates.length - 1];
}

const outputFolderPrefFile = () => require('node:path').join(require('electron').app.getPath('userData'), 'output-folder.txt');

function resolveOutputDir() {
  try {
    const custom = require('node:fs').readFileSync(outputFolderPrefFile(), 'utf8').trim();
    if (custom && require('node:path').isAbsolute(custom) && isWritableDirectory(custom)) return custom;
  } catch {}
  if (!require('electron').app.isPackaged) {
    return require('node:path').join(devProjectRoot, 'Video Tiktok');
  }
  const exeDir = require('node:path').dirname(process.execPath);
  const inProtectedDir = /^(?:[A-Za-z]:\\(?:Program Files|Program Files \(x86\)|Windows)\b)/i.test(exeDir);
  if (!inProtectedDir) {
    const portableOut = require('node:path').join(exeDir, 'Video Tiktok');
    if (isWritableDirectory(portableOut)) return portableOut;
  }
  const userVideos = require('electron').app.getPath('videos') || require('electron').app.getPath('documents') || require('electron').app.getPath('userData');
  const fallbackOut = require('node:path').join(userVideos, 'Tiktok Music Videos');
  try { require('node:fs').mkdirSync(fallbackOut, { recursive: true }); } catch {}
  return fallbackOut;
}

const bundledStudioDir = resolveBundledStudioDir();
const runtimeBootstrap = createRuntimeBootstrap({ devProjectRoot });
const getActivePythonBin = () => runtimeBootstrap.getPythonBin();
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell } = require('electron');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { fetchDiscovery, soundCloudRecording, discoverItunes, discoverSpotify, discoverSoundCloud, discoverBillboard } = require('./lib/discovery.cjs');
const { createTranslator } = require('./lib/translator.cjs');
const { createGpuDaemon } = require('./lib/gpu_daemon.cjs');
const { MAX_AUDIO_BYTES, MAX_IMAGE_BYTES, AUDIO_EXT_RE, IMAGE_EXT_RE, registerAllowedFile, validateRegularFile, validateBackgroundInput, normalizeResolvedRecording } = require('./lib/security.cjs');

// Keep the pre-rename profile while respecting an explicit profile override.
const appData = app.getPath('appData');
const userDataOverride = app.commandLine.getSwitchValue('user-data-dir');
const profile = userDataOverride ? path.resolve(userDataOverride) :
  app.getPath('userData') === path.join(appData, app.getName()) ? path.join(appData, 'vhs-glass') : null;
if (profile) {
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}

function isWritableDirectory(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, '.tt-write-' + process.pid + '.tmp');
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}
const project = require('electron').app.isPackaged ? require('node:path').dirname(process.execPath) : devProjectRoot;

function resolveEngineDir() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'Tiktok Studio files') : '',
    path.join(path.dirname(process.execPath), 'Tiktok Studio files'),
    path.join(devProjectRoot, 'Tiktok Studio files')
  ].filter(Boolean);
  return candidates.find(dir => fs.existsSync(path.join(dir, 'tiktok_ai.py'))) || candidates[candidates.length - 1];
}
function resolveOutputDir() {
  try {
    const custom = fs.readFileSync(outputFolderPrefFile(), 'utf8').trim();
    if (custom && path.isAbsolute(custom) && isWritableDirectory(custom)) return custom;
  } catch {}
  if (!app.isPackaged) {
    return path.join(devProjectRoot, 'Video Tiktok');
  }
  const exeDir = path.dirname(process.execPath);
  const inProtectedDir = /^(?:[A-Za-z]:\\(?:Program Files|Program Files \(x86\)|Windows)\b)/i.test(exeDir);
  if (!inProtectedDir) {
    const portableOut = path.join(exeDir, 'Video Tiktok');
    if (isWritableDirectory(portableOut)) return portableOut;
  }
  const userVideos = app.getPath('videos') || app.getPath('documents') || app.getPath('userData');
  const fallbackOut = path.join(userVideos, 'Tiktok Music Videos');
  try { fs.mkdirSync(fallbackOut, { recursive: true }); } catch {}
  return fallbackOut;
}
function resolvePythonBin() {
  if (resolvedPythonCache && (resolvedPythonCache === 'python.exe' || fs.existsSync(resolvedPythonCache))) {
    return resolvedPythonCache;
  }
  // 1. Explicit env or bundled portable Python inside packaged app
  const bundled = [
    process.env.TIKTOK_PYTHON || '',
    process.resourcesPath ? path.join(process.resourcesPath, 'python', 'python.exe') : '',
    path.join(path.dirname(process.execPath), 'python', 'python.exe'),
    path.join(devProjectRoot, 'python', 'python.exe')
  ].filter(Boolean);
  for (const cand of bundled) {
    if (fs.existsSync(cand)) {
      resolvedPythonCache = cand;
      return cand;
    }
  }
  // 2. Real python.exe in PATH (skipping fake 0-byte Microsoft Store WindowsApps alias!)
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    if (/Microsoft\\WindowsApps/i.test(dir)) continue;
    const cand = path.join(dir, 'python.exe');
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).size > 4096) {
        resolvedPythonCache = cand;
        return cand;
      }
    } catch {}
  }
  // 3. Common Windows Python installation folders (rescues users who forgot "Add Python to PATH")
  const localApp = process.env.LOCALAPPDATA || '';
  const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const searchRoots = [
    localApp ? path.join(localApp, 'Python') : '',
    localApp ? path.join(localApp, 'Programs', 'Python') : '',
    progFiles
  ].filter(Boolean);
  for (const rootDir of searchRoots) {
    try {
      if (!fs.existsSync(rootDir)) continue;
      const subDirs = fs.readdirSync(rootDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && /^python/i.test(d.name))
        .map(d => d.name)
        .sort()
        .reverse();
      for (const sub of subDirs) {
        const cand = path.join(rootDir, sub, 'python.exe');
        if (fs.existsSync(cand)) {
          resolvedPythonCache = cand;
          return cand;
        }
      }
    } catch {}
  }
  resolvedPythonCache = 'python.exe';
  return resolvedPythonCache;
}
let engine = otaUpdater.getActiveState().activeStudioDir;
_hotReloadEngineSync = () => {
  engine = otaUpdater.getActiveState().activeStudioDir;
  try { if (typeof killGpuDaemon === 'function') killGpuDaemon(); } catch {}
};
_hotReloadHandler = async win => {
  _hotReloadEngineSync();
  const targetWin = win || require('electron').BrowserWindow.getAllWindows()[0];
  await _loadTiktokUiSafely(targetWin);
};
let output = (() => {
  try {
    const current = fs.readFileSync(outputFolderPrefFile(), 'utf8').trim();
    if (path.isAbsolute(current) && isWritableDirectory(current)) return current;
  } catch {}
  try {
    const nleP = path.join(app.getPath('userData'), 'nle-export-prefs.json');
    if (fs.existsSync(nleP)) {
      const parsed = JSON.parse(fs.readFileSync(nleP, 'utf8'));
      if (parsed?.outputDir && path.isAbsolute(parsed.outputDir) && isWritableDirectory(parsed.outputDir)) {
        return parsed.outputDir;
      }
    }
  } catch {}
  return resolveOutputDir();
})();
global.__getTiktokOutputDir = () => output;
global.__setTiktokOutputDir = nextDir => {
  if (typeof nextDir !== 'string' || !path.isAbsolute(nextDir) || !isWritableDirectory(nextDir)) {
    throw new Error('Không ghi được vào thư mục xuất video đã chọn.');
  }
  writeCacheFile(outputFolderPrefFile(), staged => fs.writeFileSync(staged, nextDir, 'utf8'));
  output = nextDir;
};
const page = pathToFileURL(otaUpdater.getActiveIndexHtmlPath()).href;
let window;
let folder;
let selectedAudio = '';
let segment;
const queueRecordingDir = () => path.join(app.getPath('userData'), 'queue-recordings');
function queueRecordingPath(token) {
  return typeof token === 'string' && /^[0-9a-f-]{36}$/i.test(token)
    ? path.join(queueRecordingDir(), `${token}.txt`) : '';
}
function readQueueRecording(token) {
  const entry = queueRecordingPath(token);
  if (!entry) return '';
  try {
    return validateRegularFile(fs.readFileSync(entry, 'utf8'), {
      extRegex: AUDIO_EXT_RE, maxBytes: MAX_AUDIO_BYTES, label: 'Tệp âm thanh'
    });
  } catch { return ''; }
}
let timelineRevision = 0;
let currentPreview;
let verifiedSpotifySegment;
let recentMusicSearch;
let cacheId;
let busy = false;
let busyGen = 0;
let activeChild = null;
const activeChildren = new Set();
let activeSpotifyLyrics;
let processAbort = null;
let timelineJob;
let timelineAbort = null;
let timedLyricsAbort = null;
let streamUrlJob = null;
let streamUrlAbort = null;
let alignAbort = null;
let lastStreamUrl = '';
let timedLyrics;
const posterCache = new Map();
const themes = ['classic', 'retro_purple', 'midnight_neon', 'warm_tape', 'ocean_blue', 'rose_dusk', 'mono_tape'];

const posterScript = `
import base64, io, json, sys
from render_tiktok import backdrop
args = json.load(sys.stdin)
image = backdrop(" ", " ", args["theme"], args["background"])
image.thumbnail((360, 640))
output = io.BytesIO()
image.save(output, format="PNG")
print(json.dumps(base64.b64encode(output.getvalue()).decode("ascii")))
`;

const timelineScript = `
import json, sys
from pathlib import Path
from tiktok_ai import ffmpeg, probe_audio

request = json.load(sys.stdin)
folder = Path(request["folder"])
audio = request["audio"]
inputs = [] if request["local"] else [
    "-protocol_whitelist", "file",
    "-format_whitelist", "aac,flac,matroska,mov,mp3,ogg,wav"
]
ffmpeg(*inputs, "-i", audio, "-vn", "-ac", 2, "-ar", 24000, "-c:a", "pcm_s16le", folder / "timeline.wav")
playback_duration = probe_audio({"audio": str(folder / "timeline.wav")})["duration"]
print(json.dumps({"duration": playback_duration}))
`;

function killActiveChild() {
  const child = activeChild;
  if (!child) return false;
  activeChild = null;
  killChild(child);
  return true;
}

function killChild(child) {
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    } else {
      child.kill('SIGKILL');
    }
  } catch {}
}

function cancelActiveTask() {
  busyGen++;
  timelineRevision++;
  busy = false;
  activeSpotifyLyrics?.abort(new Error('Đã hủy tác vụ.'));
  activeSpotifyLyrics = null;
  processAbort?.abort(new Error('Đã hủy tác vụ.'));
  processAbort = null;
  timelineAbort?.abort(new Error('Đã hủy tải sóng nhạc.'));
  timelineAbort = null;
  timelineJob = null;
  timedLyricsAbort?.abort(new Error('Đã hủy tải lời.'));
  timedLyricsAbort = null;
  timedLyrics = null;
  streamUrlAbort?.abort(new Error('Đã hủy luồng nhạc.'));
  streamUrlAbort = null;
  streamUrlJob = null;
  alignAbort?.abort(new Error('Đã hủy căn khớp.'));
  alignAbort = null;
  if (activeChild) {
    activeChild._cancelled = true;
    killActiveChild();
  }
  for (const ch of [...activeChildren]) {
    ch._cancelled = true;
    activeChildren.delete(ch);
    killChild(ch);
  }
}

function run(mode, input, argument, background = false, signal) {
  const timeout = mode === 'preview-export' ? 12 * 60 * 1000 :
    mode === 'preview-translate' ? 110 * 1000 :
    mode === 'preview-captions' ? 150 * 1000 : 140 * 1000;
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const script = mode === 'timeline-waveform' ? timelineScript : mode === 'poster-background' ? posterScript : null;
    const command = script
      ? ['-B', '-c', script]
      : ['-B', path.join(engine, 'tiktok_ai.py'), '--' + mode];
    if (argument) command.push(argument);
    const debugInput = ['resolve-recording', 'music-search', 'preview-export', 'preview-translate', 'preview-captions'].includes(mode);
    if (debugInput) console.info(`[engine] start mode=${mode} argv=${JSON.stringify(command.slice(2))} stdinBytes=${Buffer.byteLength(input || '', 'utf8')}`);
    const child = spawn(getActivePythonBin(), command, {
      cwd: engine, windowsHide: true, env: engineEnvironment(mode)
    });
    if (!background) activeChild = child;
    if (mode !== 'poster-background') activeChildren.add(child);
    const abort = () => killChild(child);
    signal?.addEventListener('abort', abort, { once: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      child._timedOut = true;
      if (debugInput) console.error(`[engine] timeout mode=${mode} stderr=${JSON.stringify(stderr.trim().slice(-1000))}`);
      if (activeChild === child) killActiveChild();
      else if (signal) killChild(child);
      else child.kill();
      if (!settled) {
        settled = true;
        reject(new Error('Tác vụ hết thời gian chờ.'));
      }
    }, timeout);
    child.stdout.setEncoding('utf8').on('data', data => { stdout += data; });
    child.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
    child.stdin.on('error', () => {});
    child.once('error', err => {
      signal?.removeEventListener('abort', abort);
      activeChildren.delete(child);
      if (activeChild === child) activeChild = null;
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(new Error('Không mở được công cụ Python: ' + err.message));
    });
    child.once('close', code => {
      signal?.removeEventListener('abort', abort);
      activeChildren.delete(child);
      if (activeChild === child) activeChild = null;
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (signal?.aborted) return reject(signal.reason);
      if (child._cancelled) return reject(new Error('Đã hủy tác vụ.'));
      if (child._timedOut) return;
      if (debugInput) console.info(`[engine] close mode=${mode} code=${code} stdoutBytes=${Buffer.byteLength(stdout, 'utf8')} stderr=${JSON.stringify(stderr.trim().slice(-1000))}`);
      if (code !== 0) return reject(new Error(stderr.trim().split('\n').at(-1) || 'Tác vụ Python thất bại.'));
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error('Công cụ xử lý trả dữ liệu không hợp lệ.')); }
    });
    child.stdin.end(input, 'utf8');
  });
}

function handle(name, callback) {
  const _origFn39 = callback;
  if (/align/i.test(String(name))) {
    callback = async (..._a) => {
      try {
        return await Promise.race([
          Promise.resolve(_origFn39(..._a)),
          new Promise((_, rej) => setTimeout(() => rej(new Error('ALIGN_IPC_TIMEOUT')), 18000))
        ]);
      } catch (_e) {
        try { if (typeof killGpuDaemon === 'function') killGpuDaemon(); } catch {}
        const _pl = _a.find(x => x && typeof x === 'object' && Array.isArray(x.lines)) || _a[0];
        if (_pl && Array.isArray(_pl.lines)) {
          return await _runFastDspAlignFallback(engine, typeof getActivePythonBin !== 'undefined' ? getActivePythonBin : 'python', _pl);
        }
        throw _e;
      }
    };
  }
  ipcMain.handle(name, (event, ...args) => {
    if (event.senderFrame?.url !== page || event.sender !== window.webContents) throw new Error('Nguồn yêu cầu không hợp lệ.');
    return callback(...args);
  });
}
const { readGeminiKey, readGeminiModel, prewarmGeminiLiveModels, nativeTranslateClip } = createTranslator({
  handle,
  writeCacheFile,
  getSegment: () => segment,
  processClip: (...args) => processClip(...args)
});

const spotifyCredentialsFile = () => path.join(app.getPath('userData'), 'spotify-credentials.bin');
const spotifyEnvironmentNames = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'];
const validSpotifyCredentials = credentials => [credentials?.clientId, credentials?.clientSecret].every(
  value => typeof value === 'string' && /^[\x21-\x7e]{1,512}$/.test(value) && !value.includes(':')
);

function engineEnvironment(mode) {
  const env = { ...process.env, PYTHONUTF8: '1', TIKTOK_OUTPUT_DIR: output, ...(runtimeBootstrap.getFfmpegBin() ? { TIKTOK_FFMPEG: runtimeBootstrap.getFfmpegBin() } : {}), TIKTOK_GEMINI_MODEL: readGeminiModel(), TIKTOK_OUTPUT_DIR: output };
  for (const name of Object.keys(env)) {
    if (spotifyEnvironmentNames.includes(name.toUpperCase())) delete env[name];
  }
  if (mode !== 'music-search') return env;

  let credentials = { clientId: process.env.SPOTIFY_CLIENT_ID, clientSecret: process.env.SPOTIFY_CLIENT_SECRET };
  if (!validSpotifyCredentials(credentials)) {
    try {
      credentials = JSON.parse(safeStorage.decryptString(fs.readFileSync(spotifyCredentialsFile())));
    } catch {
      return env;
    }
  }
  if (validSpotifyCredentials(credentials)) {
    env.SPOTIFY_CLIENT_ID = credentials.clientId;
    env.SPOTIFY_CLIENT_SECRET = credentials.clientSecret;
  }
  return env;
}

function provisionSpotify() {
  const input = Buffer.alloc(4097);
  let length = 0;
  while (length < input.length) {
    const count = fs.readSync(0, input, length, input.length - length);
    if (!count) break;
    length += count;
  }
  if (length === input.length) throw new Error('Cấu hình Spotify quá dài.');
  let credentials;
  try { credentials = JSON.parse(input.toString('utf8', 0, length)); }
  catch { throw new Error('Cấu hình Spotify phải là JSON.'); }
  if (!validSpotifyCredentials(credentials)) throw new Error('Cần Client ID và Client Secret Spotify hợp lệ.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows chưa sẵn sàng để mã hóa khóa.');
  const { clientId, clientSecret } = credentials;
  const encrypted = safeStorage.encryptString(JSON.stringify({ clientId, clientSecret }));
  writeCacheFile(spotifyCredentialsFile(), staged => fs.writeFileSync(staged, encrypted));
}

const draftsDir = () => path.join(app.getPath('userData'), 'drafts');
const draftBase = name => name.replace(/(?: - co nhac)?\.mp4$/i, '');
const draftFileName = name => createHash('sha256').update(draftBase(name)).digest('hex') + '.json';
function draftFolders() {
  const dirs = [draftsDir()];
  try {
    const synced = fs.readFileSync(cachePreference(), 'utf8').trim();
    if (path.isAbsolute(synced)) dirs.push(path.join(synced, 'Tiktok Music - Doan nhac', 'drafts'));
  } catch {}
  return dirs;
}
const draftPath = name => {
  const file = draftFileName(name);
  for (const dir of draftFolders()) {
    const candidate = path.join(dir, file);
    if (fs.existsSync(candidate)) return candidate;
  }
  return path.join(draftsDir(), file);
};

function syncedDriveRoot() {
  try {
    const synced = fs.readFileSync(cachePreference(), 'utf8').trim();
    if (!path.isAbsolute(synced)) return '';
    return path.basename(synced).toLowerCase() === 'tiktok music - doan nhac'
      ? synced
      : path.join(synced, 'Tiktok Music - Doan nhac');
  } catch {
    return '';
  }
}

function syncedStateDirs() {
  const local = app.getPath('userData');
  const drive = syncedDriveRoot();
  return drive ? [drive, local] : [local];
}

function readSyncedJson(filename, fallback) {
  let driveSynced = Boolean(syncedDriveRoot());
  let best = null;
  let bestMtime = -1;
  for (const dir of syncedStateDirs()) {
    try {
      const full = path.join(dir, filename);
      if (!fs.existsSync(full)) continue;
      const mtime = fs.statSync(full).mtimeMs;
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (mtime >= bestMtime) {
        best = parsed;
        bestMtime = mtime;
      }
    } catch {}
  }
  return { data: best ?? fallback, driveSynced };
}

function writeSyncedJson(filename, data) {
  const payload = JSON.stringify(data, null, 2);
  let driveOk = false;
  const drive = syncedDriveRoot();
  for (const dir of syncedStateDirs()) {
    try {
      writeCacheFile(path.join(dir, filename), staged => fs.writeFileSync(staged, payload, 'utf8'));
      if (drive && dir === drive) driveOk = true;
    } catch (err) {
      console.warn('Khong ghi duoc tep dong bo', filename, err.code || err.message);
    }
  }
  return driveOk;
}

function recordDoneTrack(outName, title, artist) {
  const base = draftBase(outName);
  const { data } = readSyncedJson('done-history.json', { items: [] });
  const items = Array.isArray(data?.items) ? data.items : [];
  const entry = { base, title: String(title || '').trim(), artist: String(artist || '').trim(), at: Date.now() };
  const next = [entry, ...items.filter(it => it && it.base !== base)].slice(0, 2000);
  writeSyncedJson('done-history.json', { items: next });
}

function listVideos() {
  if (!fs.existsSync(output)) return [];
  return fs.readdirSync(output, { withFileTypes: true })
    .filter(item => item.isFile() && !item.name.startsWith('.') && /\.mp4$/i.test(item.name))
    .map(item => {
      const txtName = item.name.replace(/(?: - co nhac)?\.mp4$/i, '.txt');
      return {
        name: item.name,
        modified: fs.statSync(path.join(output, item.name)).mtimeMs,
        hasNotes: fs.existsSync(path.join(output, txtName)),
        hasDraft: fs.existsSync(draftPath(item.name))
      };
    })
    .sort((a, b) => b.modified - a.modified);
}
function videoPath(name) {
  if (!listVideos().some(item => item.name === name)) throw new Error('Không tìm thấy video trong thư viện.');
  return path.join(output, name);
}
function notesPath(name) {
  if (!listVideos().some(item => item.name === name)) throw new Error('Không tìm thấy video trong thư viện.');
  const txtName = name.replace(/(?: - co nhac)?\.mp4$/i, '.txt');
  const full = path.join(output, txtName);
  if (!fs.existsSync(full)) throw new Error('Không tìm thấy tệp mốc (.txt).');
  return full;
}
function releasePreviewFolder() {
  const oldFolder = folder;
  const oldTimeline = timelineJob;
  timelineRevision++;
  timelineAbort?.abort(new Error('Đã đổi bài hát.'));
  timelineAbort = null;
  alignAbort?.abort(new Error('Đã đổi bài hát.'));
  alignAbort = null;
  timedLyricsAbort?.abort(new Error('Đã đổi bài hát.'));
  timedLyricsAbort = null;
  streamUrlAbort?.abort(new Error('Đã đổi bài hát.'));
  streamUrlAbort = null;
  streamUrlJob = null;
  lastStreamUrl = '';
  folder = '';
  timelineJob = null;
  timedLyrics = null;
  currentPreview = null;
  verifiedSpotifySegment = null;
  if (!oldFolder) return;
  const remove = () => fs.rm(oldFolder, { recursive: true, force: true, maxRetries: 2 }, error => {
    if (error) console.warn('Không dọn được thư mục nghe thử cũ:', error.code);
  });
  if (oldTimeline) oldTimeline.result.then(remove, remove);
  else remove();
}

function resetPreview() {
  releasePreviewFolder();
  selectedAudio = '';
  segment = null;
  cacheId = null;
}

const cachePreference = () => path.join(app.getPath('userData'), 'clip-cache-folder.txt');
const publicClipFolder = '1r7Ozw3sWUEvnsbrhO0qdFIqFhcWFMOcP';

async function readDriveFile(url, limit) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const host = new URL(response.url).hostname;
  if (!response.ok || !/^(?:drive\.google\.com|drive\.usercontent\.google\.com)$/.test(host)) {
    await response.body?.cancel();
    throw new Error('Drive file unavailable');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('Drive file too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function validSegment(saved) {
  return saved && typeof saved.title === 'string' && typeof saved.artist === 'string' &&
    Array.isArray(saved.lines) && saved.lines.every(line => Number.isFinite(line?.time) && typeof line.text === 'string') &&
    Number.isFinite(saved.start) && Number.isFinite(saved.end) && Number.isFinite(saved.duration);
}

function validPreview(saved) {
  return Number.isFinite(saved?.start) && Number.isFinite(saved?.end) && saved.start >= 0 &&
    saved.end - saved.start >= 0.999 && saved.end <= 86400 &&
    Array.isArray(saved.peaks) && saved.peaks.every(Number.isFinite);
}

async function restoreFromPublicDrive(request) {
  try {
    const listing = await readDriveFile('https://drive.google.com/embeddedfolderview?id=' + publicClipFolder, 2_000_000);
    const files = new Map();
    // Drive's public folder view pairs each file link with a title inside the same anchor.
    for (const match of listing.toString().matchAll(
      /href="https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view[^"]*"[^>]*>((?:(?!<\/a>).)*)<\/a>/gs
    )) {
      const name = match[2].match(/<div class="flip-entry-title">([\w.-]+)<\/div>/)?.[1];
      if (name?.startsWith(cacheId)) files.set(name, match[1]);
    }
    const download = (suffix, limit) => {
      const id = files.get(cacheId + suffix);
      if (!id) throw new Error('Cache file missing');
      return readDriveFile('https://drive.usercontent.google.com/download?export=download&id=' + id, limit);
    };
    const [metadata, preview] = await Promise.all([
      download('.segment.json', 4_000_000), download('.preview.json', 64_000)
    ]);
    const saved = JSON.parse(metadata.toString());
    const clip = JSON.parse(preview.toString());
    if (!validSegment(saved) || !validPreview(clip) || (saved.youtubeId ?? null) !== (request.youtubeId ?? null)) return null;
    const suffix = '-' + clip.start + '-' + clip.end + '.wav';
    const audio = await download(suffix, 24_000_000);
    if (audio.toString('ascii', 0, 4) !== 'RIFF' || audio.toString('ascii', 8, 12) !== 'WAVE') return null;
    const local = clipCacheFolders()[0];
    writeCacheFile(path.join(local, cacheId + suffix), staged => fs.writeFileSync(staged, audio));
    writeCacheFile(path.join(local, cacheId + '.preview.json'), staged => fs.writeFileSync(staged, preview));
    writeCacheFile(path.join(local, cacheId + '.segment.json'), staged => fs.writeFileSync(staged, metadata));
    return saved;
  } catch {
    return null;
  }
}

function clipCacheFolders(forWrite = false) {
  const local = path.join(app.getPath('userData'), 'chorus-cache');
  try {
    const synced = fs.readFileSync(cachePreference(), 'utf8').trim();
    if (!path.isAbsolute(synced)) return [local];
    const primary = path.join(synced, 'Tiktok Music - Doan nhac');
    return forWrite ? [local, primary] : [local, primary, path.join(synced, 'VHS Glass - Doan nhac')];
  } catch {
    return [local];
  }
}

function writeCacheFile(target, write) {
  const staged = target + '.' + randomUUID() + '.tmp';
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    write(staged);
    fs.renameSync(staged, target);
  } finally {
    fs.rmSync(staged, { force: true });
  }
}

function readClipCache(root, suffix, id = cacheId) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, id + suffix), 'utf8'));
  } catch {
    return null;
  }
}

function saveClipCache(suffix, data, audioPath) {
  const roots = clipCacheFolders(true);
  let saved = true;
  for (const root of roots) {
    const target = path.join(root, cacheId + suffix);
    try {
      if (audioPath) writeCacheFile(path.join(root, cacheId + '-' + data.start + '-' + data.end + '.wav'),
        staged => fs.copyFileSync(audioPath, staged));
      writeCacheFile(target, staged => fs.writeFileSync(staged, JSON.stringify(data)));
    } catch (error) {
      console.warn('Tiktok Music clip cache:', error.code || error.name);
      saved = false;
    }
  }
  return saved;
}

function restoreClip(start, end, playbackSpeed = 1) {
  for (const root of clipCacheFolders()) {
    const saved = readClipCache(root, '.preview.json');
    if (!validPreview(saved) || (start !== undefined && (saved.start !== start || saved.end !== end || (saved.playbackSpeed ?? 1) !== playbackSpeed))) continue;
    try {
      folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
      const copy = path.join(folder, randomUUID() + '.wav');
      fs.copyFileSync(path.join(root, cacheId + '-' + saved.start + '-' + saved.end + '.wav'), copy);
      return { ...saved, url: pathToFileURL(copy).href };
    } catch {
      // A Drive file may still be syncing. Try the next available copy.
    }
  }
  return null;
}

handle('pick-clip-cache', async () => {
  const result = await dialog.showOpenDialog(window, {
    title: 'Chọn thư mục lưu đoạn nhạc, có thể dùng Google Drive',
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled) return null;
  const selected = result.filePaths[0];
  const target = path.join(selected, 'Tiktok Music - Doan nhac');
  try {
    fs.mkdirSync(target, { recursive: true });
    fs.accessSync(target, fs.constants.W_OK);
  } catch {
    throw new Error('Không ghi được vào thư mục đã chọn.');
  }
  writeCacheFile(cachePreference(), staged => fs.writeFileSync(staged, selected));
  return target;
});

handle('discover', async source => {
  const load = { itunes: discoverItunes, spotify: discoverSpotify, soundcloud: discoverSoundCloud, billboard: discoverBillboard };
  if (!Object.hasOwn(load, source)) throw new Error('Nguồn khám phá không hợp lệ.');
  return load[source]();
});
const musicSources = ['soundcloud', 'spotify', 'youtube'];
const validYoutubeId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id);
const spotifyTrackUrl = /^https:\/\/open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?track\/[a-zA-Z0-9]{22}(?:\?[^#\s]*)?$/;
const validTrackMetadata = track => [track?.title, track?.artist].every(
  value => typeof value === 'string' && value.trim().length > 0 && value.length <= 300
);
const hasRecording = track => track.audioSource === 'soundcloud' ? Boolean(soundCloudRecording(track.url)) :
  track.audioSource === 'youtube' && validYoutubeId(track.youtubeId);

async function searchMusic(query) {
  if (typeof query !== 'string' || !query.trim() || query.length > 2048) throw new Error('Nội dung tìm kiếm không hợp lệ.');
  const { results, sourceErrors } = await run('music-search', JSON.stringify({ query: query.trim() }), '--stdin');
  if (!Array.isArray(results)) throw new Error('Kết quả tìm nhạc không hợp lệ.');
  const spotifyUnconfigured = typeof sourceErrors?.spotify === 'string' &&
    sourceErrors.spotify.includes('SPOTIFY_CLIENT_ID') && sourceErrors.spotify.includes('SPOTIFY_CLIENT_SECRET');
  const spotifyUnmatched = sourceErrors?.spotify === 'Chưa tìm thấy bản thu khớp với bài Spotify này.';
  return {
    results: musicSources.flatMap(source => results.filter(track => track?.source === source &&
      (source === 'spotify'
        ? typeof track.sourceUrl === 'string' && spotifyTrackUrl.test(track.sourceUrl) && validTrackMetadata(track) &&
          (hasRecording(track) || (track.recordingPending === true && track.lookupUrl === track.sourceUrl))
        : hasRecording(track)))),
    unavailableSources: musicSources.filter(source => sourceErrors?.[source] &&
      !(source === 'spotify' && (spotifyUnconfigured || spotifyUnmatched))),
    spotifyUnconfigured,
    spotifyUnmatched
  };
}
async function resolveSpotifyRecording(track) {
  const sourceUrl = track?.lookupUrl || track?.sourceUrl;
  if (sourceUrl && !spotifyTrackUrl.test(sourceUrl)) throw new Error('Spotify track URL không hợp lệ.');
  console.info(`[export] search start title=${JSON.stringify(track?.title)} artist=${JSON.stringify(track?.artist)}`);
  let found = await searchMusic(sourceUrl || `${track.title} ${track.artist}`);
  let candidates = found.results.filter(item => sourceUrl
    ? item.source === 'spotify' && item.sourceUrl === sourceUrl && hasRecording(item)
    : hasRecording(item));
  if (!candidates.length && sourceUrl && validTrackMetadata(track)) {
    found = await searchMusic(`${track.title} ${track.artist}`);
    candidates = found.results.filter(item => hasRecording(item));
  }
  console.info(`[export] search result candidates=${candidates.length}`);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
  if (!candidates.length) {
    try {
      console.info('[export] resolve start metadata');
      const resolved = await run('resolve-recording', JSON.stringify({
        ...(sourceUrl ? { sourceUrl, lookupUrl: sourceUrl } : {}), title: track.title, artist: track.artist,
        duration: Number(track.duration) || 0, folder
      }));
      const recordingPath = normalizeResolvedRecording(resolved, folder);
      console.info(`[export] resolve result path=${JSON.stringify(recordingPath)}`);
      if (!resolved?.track || !recordingPath) {
        throw new Error('Không nhận được bản thu đầy đủ cho bài Spotify này.');
      }
      return { ...resolved, path: recordingPath, folder, sourceUrl };
    } catch (error) {
      fs.rm(folder, { recursive: true, force: true }, () => {});
      throw error;
    }
  }
  try {
    const recordingCandidates = candidates.map(item => item.source === 'spotify' ? item : { ...item, source: 'spotify' });
    console.info(`[export] resolve start candidates=${recordingCandidates.length}`);
    const resolved = await run('resolve-recording', JSON.stringify({ results: recordingCandidates, folder }));
    const recordingPath = normalizeResolvedRecording(resolved, folder);
    console.info(`[export] resolve result path=${JSON.stringify(recordingPath)}`);
    if (!resolved?.track || !recordingPath) throw new Error('Không nhận được bản thu đầy đủ cho bài Spotify này.');
    return { ...resolved, path: recordingPath, folder, sourceUrl };
  } catch (error) {
    fs.rm(folder, { recursive: true, force: true }, () => {});
    throw error;
  }
}
handle('search', async query => {
  const key = typeof query === 'string' ? query.trim() : query;
  if (recentMusicSearch?.key === key && recentMusicSearch.expiresAt > Date.now()) {
    return recentMusicSearch.response;
  }
  const response = await searchMusic(query);
  if (response.results.length && !response.unavailableSources.length && !response.spotifyUnconfigured) {
    recentMusicSearch = { key, response, expiresAt: Date.now() + 60_000 };
  }
  return response;
});

const suggestCache = new Map();
handle('suggest-music', async query => {
  const term = typeof query === 'string' ? query.trim() : '';
  if (term.length < 2 || term.length > 160) return [];
  const cacheKey = term.toLowerCase();
  const cached = suggestCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.items;
  const url = new URL('https://itunes.apple.com/search');
  url.search = new URLSearchParams({ term, country: 'VN', media: 'music', entity: 'song', limit: '16' });
  const { results } = await (await fetchDiscovery(url)).json();
  const suggestions = new Map();
  for (const song of results ?? []) {
    const title = song.trackName?.trim();
    const artist = song.artistName?.trim();
    if (!title || !artist) continue;
    const key = JSON.stringify([title.toLowerCase(), artist.toLowerCase()]);
    if (!suggestions.has(key)) suggestions.set(key, { title, artist });
    if (suggestions.size === 6) break;
  }
  const items = [...suggestions.values()];
  if (suggestCache.size > 50) suggestCache.clear();
  suggestCache.set(cacheKey, { items, expiresAt: Date.now() + 120_000 });
  return items;
});

function segmentRequest(track) {
  const request = { title: track.title, artist: track.artist, duration: Number(track.duration) || 0 };
  if (Number.isSafeInteger(track.catalogId) && track.catalogId > 0) request.catalogId = track.catalogId;
  if (track.audioSource === 'soundcloud') {
    request.recordingUrl = soundCloudRecording(track.url);
    if (!request.recordingUrl) throw new Error('Link bản thu SoundCloud không hợp lệ.');
  } else if (validYoutubeId(track.youtubeId)) {
    request.youtubeId = track.youtubeId;
  } else if (musicSources.includes(track.source)) {
    throw new Error('Kết quả này chưa có bản thu dùng được.');
  }
  return request;
}

function segmentCacheId(request) {
  const identity = request.youtubeId ? ['v1', request.youtubeId] : ['v1', request];
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

function readSavedSegment(id) {
  return clipCacheFolders().map(root => readClipCache(root, '.segment.json', id)).find(validSegment);
}

function spotifyMapId(url) {
  return 'spmap-' + createHash('sha256').update(String(url)).digest('hex');
}
function readSpotifyMap(url, expectedDuration = 0) {
  const id = spotifyMapId(url);
  for (const root of clipCacheFolders()) {
    const data = readClipCache(root, '.json', id);
    if (!data || !(validYoutubeId(data.youtubeId) || (data.audioSource === 'soundcloud' && data.url))) continue;
    if (expectedDuration > 0 && data.duration > 0 && Math.abs(data.duration - expectedDuration) > 3.5) continue;
    return data;
  }
  return null;
}
function saveSpotifyMap(url, mapped) {
  const id = spotifyMapId(url);
  for (const root of clipCacheFolders(true)) {
    try {
      writeCacheFile(path.join(root, id + '.json'), staged => fs.writeFileSync(staged, JSON.stringify(mapped), 'utf8'));
    } catch {}
  }
}

handle('segment', async track => {
  if (busy) throw new Error('Đang xử lý đoạn nhạc.');
  if (!validTrackMetadata(track)) throw new Error('Thông tin bài hát không hợp lệ.');
  const mySegGen = ++busyGen;
  busy = true;
  let preparedFolder;
  let prefetchedLyrics;
  try {
    let spotifyUrl;
    if (track.lookupUrl || track.source === 'spotify') {
      const url = track.lookupUrl || track.sourceUrl;
      if (typeof url !== 'string' || !spotifyTrackUrl.test(url))
        throw new Error('Link bài Spotify không hợp lệ.');
      spotifyUrl = url;

      const cachedMap = readSpotifyMap(url, Number(track.duration) || 0);
      if (cachedMap) {
        track = {
          ...track,
          youtubeId: cachedMap.youtubeId,
          audioSource: cachedMap.audioSource,
          url: cachedMap.url,
          duration: cachedMap.duration || track.duration
        };
      } else {
        activeSpotifyLyrics = new AbortController();
        let candidates = [];
        try {
          const found = await searchMusic(url);
          candidates = found.results.filter(item => item.source === 'spotify' && item.sourceUrl === url && hasRecording(item));
        } catch {}
        if (!candidates.length && validTrackMetadata(track)) {
          try {
            const fallback = await searchMusic(`${track.title} ${track.artist}`);
            candidates = fallback.results
              .filter(item => hasRecording(item))
              .map(item => item.source === 'spotify' ? item : { ...item, source: 'spotify', sourceUrl: url });
          } catch {}
        }
        activeSpotifyLyrics?.signal.throwIfAborted();

        if (candidates.length) {
          const best = candidates[0];
          const mapped = {
            youtubeId: best.youtubeId,
            audioSource: best.audioSource,
            url: best.url,
            duration: best.duration || track.duration
          };
          saveSpotifyMap(url, mapped);
          track = { ...track, ...mapped };
        } else {
          preparedFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
          const resolved = await run('resolve-recording', JSON.stringify({
            sourceUrl: url, lookupUrl: url, title: track.title, artist: track.artist,
            duration: Number(track.duration) || 0, folder: preparedFolder
          }));
          const recordingPath = normalizeResolvedRecording(resolved, preparedFolder);
          if (!resolved?.track || !recordingPath) {
            throw new Error('Không nhận được bản thu đầy đủ cho bài Spotify này.');
          }
          const { youtubeId, audioSource, url: recordingUrl, duration } = resolved.track;
          saveSpotifyMap(url, { youtubeId, audioSource, url: recordingUrl, duration: duration || track.duration });
          track = { ...track, youtubeId, audioSource, url: recordingUrl, duration: duration || track.duration };
        }
      }
    }
    resetPreview();
    const request = segmentRequest(track);
    cacheId = segmentCacheId(request);
    let saved = readSavedSegment(cacheId);
    let clip = saved && !preparedFolder ? restoreClip() : null;
    // Bo quet Google Drive cong khai thua de tang toc mo bai moi
    const needsLyricsRefresh = request.youtubeId && saved && saved.lyricsLookupVersion !== 3;
    const input = JSON.stringify(request);
    if (saved && !needsLyricsRefresh) {
      segment = saved;
    } else if (prefetchedLyrics?.input === input) {
      const prepared = await prefetchedLyrics.result;
      activeSpotifyLyrics.signal.throwIfAborted();
      segment = prepared || await run('preview-segment', input);
    } else {
      activeSpotifyLyrics?.abort();
      segment = await run('preview-segment', input);
    }
    if (segment !== saved) saveClipCache('.segment.json', segment);
    if (clip && needsLyricsRefresh && clip.start === saved.start && clip.end === saved.end &&
        (clip.start !== segment.start || clip.end !== segment.end)) clip = null;
    if (preparedFolder) {
      folder = preparedFolder;
      preparedFolder = null;
      segment = { ...segment, spotifyUrl, audioSource: track.audioSource };
      verifiedSpotifySegment = segment;
    }
    if (clip) currentPreview = clip;
    return { ...segment, savedPreview: clip };
  } finally {
    activeSpotifyLyrics?.abort();
    activeSpotifyLyrics = null;
    if (preparedFolder) fs.rm(preparedFolder, { recursive: true, force: true }, () => {});
    if (busyGen === mySegGen) busy = false;
  }
});
handle('pick-audio', async () => {
  if (busy || !segment) return null;
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile'], filters: [{ name: 'Tệp âm thanh', extensions: ['wav', 'mp3', 'm4a', 'flac', 'aac', 'ogg', 'opus', 'webm'] }]
  });
  if (result.canceled) return null;
  releasePreviewFolder();
  const filePath = validateRegularFile(result.filePaths[0], { extRegex: AUDIO_EXT_RE, maxBytes: MAX_AUDIO_BYTES, label: 'Tệp âm thanh' });
  registerAllowedFile(filePath);
  selectedAudio = filePath;
  return { name: path.basename(selectedAudio), segment };
});
handle('open-local-audio', async () => {
  if (busy) return null;
  const result = await dialog.showOpenDialog(window, {
    title: 'Mở tệp nhạc từ máy',
    properties: ['openFile'],
    filters: [{ name: 'Tệp âm thanh', extensions: ['wav', 'mp3', 'm4a', 'flac', 'aac', 'ogg', 'opus', 'webm'] }]
  });
  if (result.canceled) return null;
  const filePath = validateRegularFile(result.filePaths[0], { extRegex: AUDIO_EXT_RE, maxBytes: MAX_AUDIO_BYTES, label: 'Tệp âm thanh' });
  registerAllowedFile(filePath);
  resetPreview();
  const myOpenGen = ++busyGen;
  busy = true;
  try {
    const probed = await run('probe-audio', JSON.stringify({ audio: filePath }));
    const duration = Number(probed?.duration) || 0;
    const base = path.basename(filePath, path.extname(filePath));
    const parts = base.split(' - ');
    const artist = parts.length >= 2 ? parts[0].trim() : 'Bản thu máy';
    const title = parts.length >= 2 ? parts.slice(1).join(' - ').trim() : base;
    const end = duration > 0 ? Math.min(30, Math.max(1, Math.round(duration * 1000) / 1000)) : 30;
    selectedAudio = filePath;
    segment = { title, artist, duration, start: 0, end, lines: [], source: 'local' };
    return { name: path.basename(filePath), segment };
  } finally { if (busyGen === myOpenGen) busy = false; }
});
handle('pick-background', async () => {
  if (busy) return null;
  const result = await dialog.showOpenDialog(window, {
    title: 'Chọn ảnh nền cho video Tiktok Music',
    properties: ['openFile'],
    filters: [{ name: 'Hình ảnh', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
  });
  if (result.canceled) return null;
  const filePath = validateRegularFile(result.filePaths[0], { extRegex: IMAGE_EXT_RE, maxBytes: MAX_IMAGE_BYTES, label: 'Ảnh nền' });
  registerAllowedFile(filePath);
  return { path: filePath, url: pathToFileURL(filePath).href, name: path.basename(filePath) };
});
handle('poster-background', async (theme, background) => {
  const chosen = themes.includes(theme) ? theme : 'classic';
  const image = validateBackgroundInput(background, { requireAllowed: true });
  const cached = !image && posterCache.get(chosen);
  if (cached) return cached;
  const result = run('poster-background', JSON.stringify({ theme: chosen, background: image }), undefined, true)
    .then(data => 'data:image/png;base64,' + data);
  if (!image) {
    posterCache.set(chosen, result);
    result.catch(() => posterCache.delete(chosen));
  }
  return result;
});
async function processClip(mode, start, end, edits = {}, options = {}) {
  const {
    captionSource, swapPronouns, lyricOffset = 0, customLines,
    title: customTitle, artist: customArtist, outputBaseName, allowEmptyCaptions,
    subtitleMode, fontScale, fontSize, fontFamily, subtitlePosition, showSubtitleProgress, fadeAudio, exportMode, theme, backgroundImage, saveSrt,
    playbackSpeed, draft, segmentSnapshot, captions, recordingToken
  } = options;
  const speed = [0.85, 1, 1.15].includes(Number(playbackSpeed)) ? Number(playbackSpeed) : 1;
  let activeSegment = segmentSnapshot || segment;
  if (!segmentSnapshot && draft?.track && typeof draft.track === 'object') {
    activeSegment = { ...draft.track, ...activeSegment };
  }
  if (mode === 'preview-export') console.info('[export] processClip', JSON.stringify({
    title: activeSegment?.title, artist: activeSegment?.artist,
    sourceUrl: activeSegment?.sourceUrl, lookupUrl: activeSegment?.lookupUrl,
    recordingMissing: !segmentSnapshot && !selectedAudio && !activeSegment?.youtubeId && !activeSegment?.recordingUrl
  }));
  if (busy && (mode === 'preview-translate' || mode === 'preview-captions')) {
    for (let w = 0; w < 45 && busy; w++) await new Promise(r => setTimeout(r, 100));
  }
  if (!activeSegment) throw new Error('Đoạn nhạc chưa sẵn sàng.');
  if (busy) throw new Error('Đang xử lý tác vụ khác, vui lòng chờ giây lát.');
  const myProcGen = ++busyGen;
  const procController = new AbortController();
  processAbort = procController;
  busy = true;
  let resolvedFolder;
  let queuedFolder;
  try {
    let audio = segmentSnapshot ? readQueueRecording(recordingToken) : selectedAudio;
    const needsFullAudioResolve = mode === 'preview-export' || mode === 'preview-audio';
    if (needsFullAudioResolve && !audio && (activeSegment.lookupUrl || activeSegment.sourceUrl || draft?.track?.lookupUrl || draft?.track?.sourceUrl || validTrackMetadata(activeSegment)) &&
        (activeSegment.source === 'spotify' || activeSegment.recordingPending === true ||
         (!activeSegment.youtubeId && !activeSegment.recordingUrl))) {
      const resolved = await resolveSpotifyRecording(activeSegment);
      resolvedFolder = resolved.folder;
      audio = resolved.path;
      activeSegment = { ...activeSegment, ...resolved.track, sourceUrl: resolved.sourceUrl };
      if (!segmentSnapshot) segment = activeSegment;
    }
    if (mode === 'preview-captions' && !audio && !activeSegment.youtubeId && !activeSegment.recordingUrl && validTrackMetadata(activeSegment)) {
      await ensureStreamUrlResolved(procController.signal).catch(() => null);
      if (!segmentSnapshot && segment) activeSegment = segment;
    }
    if ((recordingToken || activeSegment.source === 'local') && !audio) {
      throw new Error('Chọn lại tệp nhạc trước khi tiếp tục.');
    }
    const duration = Math.round((end - start) * 1000) / 1000;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > 86400 || duration < 1)
      throw new Error('Chọn đoạn dài ít nhất 1 giây trong bản thu.');
    if (captions?.captionRange && (Math.abs(Number(captions.captionRange[0]) - start) > 0.5 || Math.abs(Number(captions.captionRange[1]) - end) > 2.5)) {
      throw new Error('Phụ đề chưa khớp với đoạn đã chọn.');
    }
    if (Number.isFinite(activeSegment.duration) && activeSegment.duration > 0 && end > activeSegment.duration && end <= activeSegment.duration + 5) {
      activeSegment.duration = end;
      if (!segmentSnapshot && segment) segment.duration = end;
    }
    const fromCache = mode === 'preview-audio' && cacheId && !selectedAudio && restoreClip(start, end, speed);
    if (fromCache) {
      currentPreview = fromCache;
      return fromCache;
    }
    if (segmentSnapshot) queuedFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-queue-'));
    else folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
    if (!segmentSnapshot && !audio && timelineJob && mode !== 'preview-translate' && mode !== 'preview-captions') {
      await timelineJob.recording.catch(() => {});
    }
    const { title, artist, lines, source, duration: fullDuration } = activeSegment;
    const offset = Number.isFinite(lyricOffset) ? lyricOffset : 0;
    const translations = {};
    const lockedTranslations = [];
    const tidy = text => String(text ?? '').split(/\r?\n/).map(row => row.trim()).filter(Boolean).join('\n');
    let editedLines;
    if (Array.isArray(customLines)) {
      editedLines = customLines.map(item => {
        const t = Number(item?.time);
        if (!Number.isFinite(t) || t < 0) throw new Error('Mốc thời gian lời bài hát không hợp lệ.');
        if (![item.text, item.translation].every(val => val === undefined ||
          (typeof val === 'string' && val.length <= 1000))) throw new Error('Lời bài hát quá dài hoặc không hợp lệ.');
        const shiftedTime = Math.max(0, Math.round(t * 1000) / 1000);
        const translation = tidy(item.translation);
        if (translation) {
          translations[shiftedTime] = translation;
          if (item.manualTranslation === true) lockedTranslations.push(shiftedTime);
        }
        return { time: shiftedTime, text: tidy(item.text) };
      });
    } else {
      editedLines = lines.map(line => {
        const shiftedTime = Math.max(0, Math.round((line.time + offset) * 1000) / 1000);
        const edit = edits[line.time];
        if (!edit || !line.text) return { ...line, time: shiftedTime };
        if (![edit.original, edit.translation].every(text => text === undefined ||
          (typeof text === 'string' && text.length <= 1000))) throw new Error('Lời bài hát quá dài hoặc không hợp lệ.');
        const translation = tidy(edit.translation ?? '');
        if (translation) {
          translations[shiftedTime] = translation;
          if (edit.manualTranslation === true) lockedTranslations.push(shiftedTime);
        }
        return { ...line, time: shiftedTime, text: edit.original === undefined ? line.text : tidy(edit.original) };
      });
    }
    const request = {
      title: typeof customTitle === 'string' && customTitle.trim() ? customTitle.trim() : title,
      artist: typeof customArtist === 'string' && customArtist.trim() ? customArtist.trim() : artist,
      duration: fullDuration, lines: editedLines, translations, source, start, end, folder: queuedFolder || folder,
      audio: audio || '',
      youtubeId: activeSegment.youtubeId,
      recordingUrl: activeSegment.recordingUrl,
      contextLines: captions?.contextLines || [],
      originalVietnamese: captions?.originalVietnamese ?? activeSegment.originalVietnamese,
      lockedTranslations, swapPronouns
    };
    if (subtitleMode === 'bilingual' || subtitleMode === 'vi_only') request.subtitleMode = subtitleMode;
    if (['small', 'medium', 'large'].includes(fontScale)) request.fontScale = fontScale;
    if (Number.isInteger(fontSize) && fontSize >= 32 && fontSize <= 96) request.fontSize = fontSize;
    if (['default', 'arial', 'times_new_roman', 'tahoma', 'calibri', 'cambria', 'verdana'].includes(fontFamily)) request.fontFamily = fontFamily;
    if (['bottom', 'middle', 'high'].includes(subtitlePosition)) request.subtitlePosition = subtitlePosition;
    if (mode === 'preview-export') {
      request.showSubtitleProgress = showSubtitleProgress !== false;
      request.allowEmptyCaptions = allowEmptyCaptions === true;
    }
    if (typeof fadeAudio === 'boolean') request.fadeAudio = fadeAudio;
    if (['both', 'audio_only', 'silent_only'].includes(exportMode)) request.exportMode = exportMode;
    if (themes.includes(theme)) request.theme = theme;
    const validBg = validateBackgroundInput(backgroundImage, { requireAllowed: true });
    if (validBg) request.backgroundImage = validBg;
    if (typeof saveSrt === 'boolean') request.saveSrt = saveSrt;
    if (typeof outputBaseName === 'string' && outputBaseName.trim()) request.outputBaseName = outputBaseName.trim();
    if (speed !== 1) request.playbackSpeed = speed;
    if (!request.originalVietnamese && (mode === 'preview-translate' || mode === 'preview-export')) {
      request.geminiKey = readGeminiKey();
    }
    if (mode === 'preview-captions') {
      const bestLocal = pickBestLocalAlignAudio();
      if (bestLocal && !request.audio) request.cachedAudio = bestLocal;
      if (lastStreamUrl) request.streamUrl = lastStreamUrl;
      if (folder) request.folder = folder;
      const fullLyrics = captionSource === 'auto' && timedLyrics ? await timedLyrics.promise.catch(() => null) : null;
      if (fullLyrics?.lines.length) {
        const hasLyrics = fullLyrics.lines.some((line, index, rows) =>
          line.text.trim() && line.time < end && (rows[index + 1]?.time ?? fullDuration) > start);
        if (!hasLyrics) {
          return { ...fullLyrics, lines: [], contextLines: [], captionRange: [start, end] };
        }
        request.recordingLines = fullLyrics.lines;
        request.recordingLanguage = fullLyrics.language;
      } else if (captionSource === 'auto' && !audio && activeSegment.youtubeId &&
          activeSegment.source === 'https://www.youtube.com/watch?v=' + activeSegment.youtubeId) {
        request.recordingLines = lines;
        if (activeSegment.originalVietnamese) request.recordingLanguage = 'vi';
      }
      if (captionSource !== 'youtube') request.geminiKey = readGeminiKey();
      if (captionSource === 'audio' || captionSource === 'auto') {
        const saved = speed === 1 && currentPreview?.start === start && currentPreview.end === end &&
          (currentPreview.playbackSpeed ?? 1) === 1
          ? currentPreview
          : cacheId && !selectedAudio && restoreClip(start, end, 1);
        if (saved) request.cachedPreview = fileURLToPath(saved.url);
      }
    }
    if (mode === 'preview-export') console.info(`[export] render start audio=${JSON.stringify(request.audio)} duration=${request.duration}`);
    const result = await run(mode, JSON.stringify(request), captionSource, false, procController.signal);
    if (mode === 'preview-captions' || mode === 'preview-translate') return result;
    if (mode === 'preview-export') {
      const outName = path.basename(result.path);
      if (draft && typeof draft === 'object') {
        const draftPayload = JSON.stringify({ ...draft, audioPath: audio || '' });
        const file = draftFileName(outName);
        for (const dir of draftFolders()) {
          try {
            writeCacheFile(path.join(dir, file), staged => fs.writeFileSync(staged, draftPayload));
          } catch (err) {
            console.warn('Không lưu được bản nháp:', err.message);
          }
        }
      }
      try { recordDoneTrack(outName, request.title, request.artist); } catch {}
      return { name: outName, warning: [result.audio_error, result.reviewWarning].filter(Boolean).join(' '),
        reviewedTranslations: result.reviewedTranslations };
    }
    const audioPath = path.join(folder, 'preview.wav');
    const stored = selectedAudio || !cacheId ||
      saveClipCache('.preview.json', { start, end, playbackSpeed: speed, peaks: result.peaks }, audioPath);
    currentPreview = { start, end, playbackSpeed: speed, peaks: result.peaks, url: pathToFileURL(audioPath).href + '?v=' + Date.now(),
      warning: stored ? '' : 'Đã tạo đoạn nghe thử. Thư mục lưu đoạn nhạc hiện không ghi được.' };
    return currentPreview;
  } finally {
    if (processAbort === procController) processAbort = null;
    if (busyGen === myProcGen) busy = false;
    if (queuedFolder) fs.rm(queuedFolder, { recursive: true, force: true }, () => {});
    if (resolvedFolder) fs.rm(resolvedFolder, { recursive: true, force: true }, () => {});
  }
}
handle('timed-lyrics', duration => {
  if (!segment || !Number.isFinite(duration) || duration < 1 || duration > 86400) return null;
  if (timedLyrics && Math.abs(timedLyrics.duration - duration) <= 1) return timedLyrics.promise;
  const { title, artist, youtubeId, recordingUrl, source, lines, originalVietnamese } = segment;
  const request = { title, artist, youtubeId, recordingUrl, audio: selectedAudio, duration, start: 0, end: duration };
  if (!selectedAudio && youtubeId && source === 'https://www.youtube.com/watch?v=' + youtubeId && lines.length) {
    request.recordingLines = lines;
    if (originalVietnamese) request.recordingLanguage = 'vi';
  }
  timedLyricsAbort?.abort(new Error('Hủy tải lời cũ.'));
  const tlCtrl = new AbortController();
  timedLyricsAbort = tlCtrl;
  const promise = run('preview-captions', JSON.stringify(request), 'timed', true, tlCtrl.signal).finally(() => { if (timedLyricsAbort === tlCtrl) timedLyricsAbort = null; });
  timedLyrics = { duration, promise };
  return promise;
});
function restoreFullTimelineCache(workFolder) {
  if (!cacheId) return null;
  for (const root of clipCacheFolders()) {
    try {
      const metaPath = path.join(root, cacheId + '.timeline.json');
      const recPath = path.join(root, cacheId + '.recording.bin');
      if (!fs.existsSync(metaPath) || !fs.existsSync(recPath)) continue;
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (!Number.isFinite(meta?.duration) || meta.duration < 1) continue;
      if (segment?.duration > 0 && segment.source !== 'local' && !segment.youtubeId && Math.abs(meta.duration - segment.duration) > 3.5) continue;
      const cachedRec = path.join(workFolder, 'recording');
      if (!fs.existsSync(cachedRec)) fs.copyFileSync(recPath, cachedRec);
      return {
        duration: meta.duration,
        wave: '',
        url: pathToFileURL(cachedRec).href,
        cachedRecording: cachedRec
      };
    } catch {}
  }
  return null;
}

function saveFullTimelineCache(workFolder, fullDuration) {
  if (!cacheId || !Number.isFinite(fullDuration) || fullDuration < 1) return;
  const srcRec = path.join(workFolder, 'recording');
  if (!fs.existsSync(srcRec)) return;
  for (const root of clipCacheFolders(true)) {
    try {
      writeCacheFile(path.join(root, cacheId + '.recording.bin'), staged => fs.copyFileSync(srcRec, staged));
      writeCacheFile(path.join(root, cacheId + '.timeline.json'), staged =>
        fs.writeFileSync(staged, JSON.stringify({ duration: fullDuration, savedAt: Date.now() }), 'utf8'));
    } catch {}
  }
}

async function ensureStreamUrlResolved(extSignal) {
  if (!segment) return { url: '', duration: 0 };
  if (selectedAudio && fs.existsSync(selectedAudio)) {
    return { url: pathToFileURL(selectedAudio).href, duration: Number(segment.duration) || 0, local: true };
  }
  folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
  const cachedTl = restoreFullTimelineCache(folder);
  if (cachedTl) {
    if (segment && Number.isFinite(cachedTl.duration) && cachedTl.duration > 0) segment.duration = cachedTl.duration;
    return { url: cachedTl.url, duration: cachedTl.duration, wave: cachedTl.wave, cached: true };
  }
  const existingRec = path.join(folder, 'recording');
  if (fs.existsSync(existingRec)) {
    return { url: pathToFileURL(existingRec).href, duration: Number(segment.duration) || 0, local: true };
  }
  if (lastStreamUrl && (segment.youtubeId || segment.recordingUrl)) {
    return { url: lastStreamUrl, duration: Number(segment.duration) || 0 };
  }
  if (streamUrlJob) return streamUrlJob;

  const activeSegment = segment;
  const activeFolder = folder;
  const suCtrl = new AbortController();
  streamUrlAbort = suCtrl;
  const onExtAbort = () => suCtrl.abort(extSignal.reason);
  extSignal?.addEventListener('abort', onExtAbort, { once: true });

  const jobPromise = (async () => {
    try {
      const res = await run('stream-url', JSON.stringify({
        youtubeId: segment.youtubeId || '',
        recordingUrl: segment.recordingUrl || '',
        title: segment.title || '',
        artist: segment.artist || '',
        duration: Number(segment.duration) || 0
      }), undefined, true, suCtrl.signal);
      if (suCtrl.signal.aborted || segment !== activeSegment || folder !== activeFolder) return { url: '', duration: 0 };
      if (res?.youtubeId && !activeSegment.youtubeId && !activeSegment.recordingUrl) activeSegment.youtubeId = res.youtubeId;
      if (res?.url) lastStreamUrl = res.url;
      const probedDur = Number(res?.duration) || 0;
      if (segment && probedDur > 0 && (!segment.duration || Math.abs(probedDur - segment.duration) <= 15)) {
        segment.duration = Math.max(Number(segment.duration) || 0, probedDur);
      }
      return { url: res?.url || '', duration: Number(probedDur || segment?.duration) || 0 };
    } catch {
      return { url: '', duration: Number(segment?.duration) || 0 };
    } finally {
      extSignal?.removeEventListener('abort', onExtAbort);
      if (streamUrlAbort === suCtrl) streamUrlAbort = null;
      if (streamUrlJob === jobPromise) streamUrlJob = null;
    }
  })();
  streamUrlJob = jobPromise;
  return jobPromise;
}

handle('stream-url', () => ensureStreamUrlResolved());

handle('timeline', async () => {
  if (timelineJob) return timelineJob.result;
  if (!segment || (segment.source === 'local' && !selectedAudio)) throw new Error('Chọn tệp nhạc trước.');
  folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
  const workFolder = folder;
  const localAudio = selectedAudio;
  const activeSegment = segment;
  const revision = timelineRevision;
  const isCurrent = () => revision === timelineRevision && activeSegment === segment && workFolder === folder;

  if (!localAudio) {
    const hit = restoreFullTimelineCache(workFolder);
    if (hit) {
      if (segment && Number.isFinite(hit.duration) && hit.duration > 0) {
        segment.duration = hit.duration;
      }
      const instantJob = {
        recording: Promise.resolve(hit.cachedRecording),
        result: Promise.resolve({ duration: hit.duration, wave: hit.wave, url: hit.url })
      };
      timelineJob = instantJob;
      return instantJob.result;
    }
    if (!segment.youtubeId && !segment.recordingUrl && segment.title) {
      await Promise.race([
        ensureStreamUrlResolved().catch(() => null),
        new Promise(r => setTimeout(r, 4500))
      ]);
    }
  }
  if (!isCurrent()) throw new Error('Đã hủy tải sóng nhạc.');
  if (timelineJob) return timelineJob.result;

  const { title, artist, youtubeId, recordingUrl, duration, end } = activeSegment;
  const seedEnd = youtubeId || recordingUrl ? 1 : Math.max(1, Math.min(end || 1, duration || 86400));
  const cached = path.join(workFolder, 'recording');
  const controller = new AbortController();
  timelineAbort = controller;
  const signal = controller.signal;
  const downloadRecording = () => run('preview-audio', JSON.stringify({
      title, artist, youtubeId, recordingUrl, duration, start: seedEnd - 1, end: seedEnd, folder: workFolder, audio: ''
    }), undefined, true, signal).then(() => cached);
  const recording = (async () => {
    if (localAudio) return localAudio;
    if (!fs.existsSync(cached)) await downloadRecording();
    return cached;
  })();
  const job = { recording, result: recording.then(audio => run('timeline-waveform',
    JSON.stringify({ audio, folder: workFolder, local: Boolean(localAudio) }), undefined, true, signal))
    .then(({ duration: fullDuration }) => {
      if (!isCurrent()) throw new Error('Đã hủy tải sóng nhạc.');
      if (Number.isFinite(fullDuration) && fullDuration > 0) activeSegment.duration = fullDuration;
      if (!localAudio) saveFullTimelineCache(workFolder, fullDuration);
      return {
        duration: fullDuration,
        wave: '',
        url: pathToFileURL(path.join(workFolder, 'timeline.wav')).href
      };
    }).catch(error => {
      if (timelineJob === job) timelineJob = null;
      throw error;
    }).finally(() => {
      if (timelineAbort === controller) timelineAbort = null;
    }) };
  timelineJob = job;
  return job.result;
});
handle('preview', (start, end, playbackSpeed) => processClip('preview-audio', start, end, {}, { playbackSpeed }));
handle('translate', (start, end, edits, swapPronouns, lyricOffset, customLines, captions) =>
  nativeTranslateClip(start, end, swapPronouns === true, lyricOffset, customLines, captions, Boolean(edits?.forceRefresh)));
const { ensureGpuDaemon, callWarmGpuDaemon, isPoisonedHallucination, killGpuDaemon } = createGpuDaemon({ engine: () => engine, engineEnvironment, pythonBin: getActivePythonBin });

handle('captions', (start, end, source) => {
  if (!['auto', 'youtube', 'lrclib', 'whisper', 'audio', 'video'].includes(source)) throw new Error('Nguồn phụ đề không hợp lệ.');
  return processClip('preview-captions', start, end, {}, { captionSource: source });
});

function pickBestLocalAlignAudio() {
  if (selectedAudio && fs.existsSync(selectedAudio)) return selectedAudio;
  if (folder) {
    const wavTl = path.join(folder, 'timeline.wav');
    if (fs.existsSync(wavTl)) return wavTl;
    const rawRec = path.join(folder, 'recording');
    if (fs.existsSync(rawRec)) return rawRec;
  }
  return '';
}

handle('align-captions', async (start, end, customLines = [], forceTranscribe = false) => {
  if (!segment) return { aligned: false, reason: 'Chưa chọn bài hát.' };
  const s = Number(start);
  const e = Number(end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e - s < 1) {
    return { aligned: false, reason: 'Đoạn chọn chưa hợp lệ.' };
  }
  const alignSuffix = `-${s}-${e}.gpu-align-v2.json`;
  if (!forceTranscribe && cacheId && !selectedAudio) {
    for (const root of clipCacheFolders()) {
      const cached = readClipCache(root, alignSuffix);
      if (cached && cached.aligned === true && Array.isArray(cached.lines) && cached.lines.length > 0 && !isPoisonedHallucination(cached.lines)) {
        return { ...cached, fromCache: true };
      }
    }
  }

  let audio = pickBestLocalAlignAudio();
  if (!audio && !forceTranscribe && timelineJob) {
    return { aligned: false, pendingAudio: true };
  }
  if (!audio && forceTranscribe && timelineJob) {
    await Promise.race([
      timelineJob.recording.catch(() => null),
      new Promise(r => setTimeout(r, 4000))
    ]);
    audio = pickBestLocalAlignAudio();
  }
  const streamUrl = (!audio && typeof lastStreamUrl === 'string' && lastStreamUrl.includes('://')) ? lastStreamUrl : '';

  alignAbort?.abort(new Error('Hủy căn khớp cũ.'));
  const controller = new AbortController();
  alignAbort = controller;
  const hardTimer = setTimeout(() => {
    controller.abort(new Error('GPU phản hồi quá 18 giây — giữ nguyên mốc phụ đề hiện tại.'));
  }, 18000);

  const raceWithAbort = promise => new Promise((resolve, reject) => {
    const onAb = () => reject(controller.signal.reason || new Error('Đã hủy căn khớp.'));
    if (controller.signal.aborted) return onAb();
    controller.signal.addEventListener('abort', onAb, { once: true });
    Promise.resolve(promise).then(
      val => { controller.signal.removeEventListener('abort', onAb); resolve(val); },
      err => { controller.signal.removeEventListener('abort', onAb); reject(err); }
    );
  });

  try {
    if (!audio && !streamUrl && forceTranscribe) {
      folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
      const workFolder = folder;
      const recTarget = path.join(workFolder, 'recording');
      await raceWithAbort(run('preview-audio', JSON.stringify({
        title: segment.title, artist: segment.artist,
        youtubeId: segment.youtubeId, recordingUrl: segment.recordingUrl,
        duration: segment.duration, start: s, end: Math.min(s + 1, e), folder: workFolder, audio: ''
      }), undefined, true, controller.signal));
      if (fs.existsSync(recTarget)) audio = recTarget;
    }

    if (!audio && !streamUrl) {
      return { aligned: false, pendingAudio: true, reason: 'Đang tải âm thanh nền, hãy thử lại sau vài giây.' };
    }

    const safeLines = Array.isArray(customLines) ? customLines.map(item => ({
      id: item?.id,
      time: Number(item?.time) || 0,
      text: String(item?.text ?? ''),
      translation: String(item?.translation ?? ''),
      manualTranslation: Boolean(item?.manualTranslation),
      isUserAdded: Boolean(item?.isUserAdded)
    })) : [];

    const reqPayload = {
      audio,
      streamUrl: audio ? '' : streamUrl,
      start: s,
      end: e,
      duration: Number(segment.duration) || 0,
      title: segment.title || '',
      artist: segment.artist || '',
      customLines: safeLines,
      allLines: Array.isArray(segment.lines) ? segment.lines : [],
      forceTranscribe: Boolean(forceTranscribe)
    };

    let res = await raceWithAbort(callWarmGpuDaemon('align', reqPayload, controller.signal)).catch(() => null);
    if ((!res || res.timedOut) && forceTranscribe && !controller.signal.aborted) {
      res = await raceWithAbort(run('align-captions', JSON.stringify(reqPayload), undefined, true, controller.signal));
    }
    if (!res) {
      return { aligned: false, pendingAudio: !forceTranscribe, reason: 'GPU đang khởi tạo mô hình, giữ nguyên mốc phụ đề hiện tại.' };
    }

    if (res?.aligned && cacheId && !selectedAudio && !isPoisonedHallucination(res.lines)) {
      saveClipCache(alignSuffix, res);
    }
    return res;
  } catch (err) {
    return { aligned: false, reason: err?.message || 'Giữ nguyên mốc phụ đề hiện tại.' };
  } finally {
    clearTimeout(hardTimer);
    if (alignAbort === controller) alignAbort = null;
  }
});
handle('export', (start, end, edits, lyricOffset, options = {}) =>
  processClip('preview-export', start, end, edits, { ...options, lyricOffset }));
function readDraft(name) {
  const full = draftPath(name);
  if (!fs.existsSync(full)) throw new Error('Không tìm thấy bản nháp cho video này.');
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  const safeDraftBg = validateBackgroundInput(data.backgroundImage, { requireAllowed: false });
  if (safeDraftBg) {
    registerAllowedFile(safeDraftBg);
    data.backgroundImage = safeDraftBg;
    data.backgroundPreviewUrl = pathToFileURL(safeDraftBg).href;
  } else {
    data.backgroundPreviewUrl = '';
  }
  return data;
}
handle('load-draft', name => {
  const { audioPath, ...draft } = readDraft(name);
  return draft;
});
handle('resume-draft', name => {
  if (busy) throw new Error('Đang xử lý đoạn nhạc.');
  const data = readDraft(name);
  const { captionSource, captionRange, contextLines, language, ...savedSegment } = data.segment;
  // Older drafts keep the Spotify lookup URL on `track`, while `segment` only
  // contains the resolved preview metadata. Merge both so export can resolve
  // a missing recording after the draft is reopened.
  const source = { ...(data.track || {}), ...savedSegment };
  resetPreview();
  const savedAudio = data.audioPath;
  const oldClip = savedAudio && /^(?:vhs-glass|tiktok-music)(?:-queue)?-/i.test(path.basename(path.dirname(savedAudio))) &&
    /^(?:preview|recognition)\.wav$/i.test(path.basename(savedAudio));
  selectedAudio = savedAudio && !oldClip && fs.existsSync(savedAudio) ? savedAudio : '';
  const { audioPath, ...draft } = data;
  const recordingMissing = Boolean((source.source === 'local' || (audioPath && !(oldClip && source.youtubeId))) && !selectedAudio);
  if (captionSource) {
    draft.captions = { captionSource, captionRange, contextLines, language, originalVietnamese: source.originalVietnamese };
    source.lines = [];
  }
  segment = source;
  return { ...draft, segment, recordingMissing, recording: path.basename(selectedAudio) };
});
handle('queue-recording', async (relink) => {
  let audio = selectedAudio;
  if (relink === true) {
    const result = await dialog.showOpenDialog(window, {
      title: 'Chọn lại tệp nhạc cho mục chờ',
      properties: ['openFile'],
      filters: [{ name: 'Tệp âm thanh', extensions: ['wav', 'mp3', 'm4a', 'flac', 'aac', 'ogg', 'opus', 'webm'] }]
    });
    if (result.canceled) return '';
    audio = result.filePaths[0];
  }
  if (!audio) return '';
  const validAudio = validateRegularFile(audio, { extRegex: AUDIO_EXT_RE, maxBytes: MAX_AUDIO_BYTES, label: 'Tệp âm thanh' });
  const token = randomUUID();
  fs.mkdirSync(queueRecordingDir(), { recursive: true });
  writeCacheFile(queueRecordingPath(token), staged => fs.writeFileSync(staged, validAudio, 'utf8'));
  return token;
});
handle('export-cover', async (payload = {}) => {
  if (busy) throw new Error('Đang có tác vụ khác đang chạy.');
  const myCovGen = ++busyGen;
  busy = true;
  try {
    const req = {
      title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : 'Tiktok Music',
      artist: typeof payload.artist === 'string' ? payload.artist.trim() : '',
      theme: themes.includes(payload.theme) ? payload.theme : 'classic',
      backgroundImage: validateBackgroundInput(payload.backgroundImage, { requireAllowed: true }),
      outputName: typeof payload.outputName === 'string' ? payload.outputName.trim() : ''
    };
    const res = await run('export-cover', JSON.stringify(req));
    return { path: res.path, name: res.path ? path.basename(res.path) : req.outputName };
  } finally { if (busyGen === myCovGen) busy = false; }
});
handle('cancel-task', cancelActiveTask);
handle('library', listVideos);
handle('load-queue', () => {
  const { data, driveSynced } = readSyncedJson('queue.json', { items: [] });
  const items = Array.isArray(data?.items) ? data.items.filter(it => it && it.id && it.options) : [];
  return { items: items.map(item => ({ ...item, recordingMissing: Boolean(
    (item.options.recordingToken || item.options.segmentSnapshot?.source === 'local') && !readQueueRecording(item.options.recordingToken)
  ) })), driveSynced };
});
handle('save-queue', items => {
  const safe = Array.isArray(items) ? items.slice(0, 200).map(({ recordingMissing, ...item }) => item) : [];
  const driveSynced = writeSyncedJson('queue.json', { updatedAt: Date.now(), items: safe });
  return { driveSynced };
});
handle('load-sync-state', () => {
  const { data: postedData, driveSynced } = readSyncedJson('posted-status.json', {});
  const posted = postedData && typeof postedData === 'object' ? postedData : {};
  const { data: doneData } = readSyncedJson('done-history.json', { items: [] });
  const historyItems = Array.isArray(doneData?.items) ? doneData.items : [];
  const localBases = listVideos().map(v => draftBase(v.name));
  return { posted, doneItems: historyItems, localBases, driveSynced };
});
handle('set-posted', (name, isPosted) => {
  const base = draftBase(String(name || ''));
  if (!base) throw new Error('Ten video khong hop le.');
  const { data } = readSyncedJson('posted-status.json', {});
  const posted = data && typeof data === 'object' ? { ...data } : {};
  if (isPosted) posted[base] = true;
  else delete posted[base];
  const driveSynced = writeSyncedJson('posted-status.json', posted);
  return { posted, driveSynced };
});
handle('open-video', async name => {
  const error = await shell.openPath(videoPath(name));
  if (error) throw new Error(error);
});
const ALLOWED_HELP_HOSTS = new Set(['aistudio.google.com', 'console.groq.com', 'openrouter.ai']);

handle('open-help-link', async rawUrl => {
  const parsed = new URL(String(rawUrl || ''));
  if (parsed.protocol !== 'https:' || !ALLOWED_HELP_HOSTS.has(parsed.hostname)) {
    throw new Error('Liên kết ngoài không nằm trong danh sách cho phép.');
  }
  await shell.openExternal(parsed.href);
  return true;
});

handle('pick-output-folder', async () => {
  const result = await dialog.showOpenDialog(window, {
    title: 'Chọn thư mục lưu Video MP4 xuất ra',
    defaultPath: output,
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths?.[0]) return null;
  const selected = result.filePaths[0];
  if (!isWritableDirectory(selected)) {
    throw new Error('Không có quyền ghi tệp vào thư mục này. Hãy chọn thư mục khác (ví dụ trong Documents hoặc ổ D:).');
  }
  global.__setTiktokOutputDir(selected);
  return output;
});

handle('system-check', async () => {
  const pyBin = getActivePythonBin();
  const diagProbeScript = [
    'import importlib.util, json, sys',
    'from render_tiktok import FFMPEG',
    'from pathlib import Path',
    'import shutil',
    'ff_str = str(FFMPEG)',
    'ff_ok = Path(ff_str).is_file() or bool(shutil.which(ff_str))',
    'yt_ok = importlib.util.find_spec("yt_dlp") is not None',
    'wh_ok = importlib.util.find_spec("faster_whisper") is not None',
    'cuda_ok = False',
    'if wh_ok:',
    '    try:',
    '        import ctranslate2',
    '        cuda_ok = ctranslate2.get_cuda_device_count() > 0',
    '    except Exception:',
    '        cuda_ok = False',
    'print(json.dumps({"pythonVersion": "Python " + sys.version.split()[0], "ffmpegOk": ff_ok, "ffmpegPath": ff_str, "ytdlpOk": yt_ok, "whisperOk": wh_ok, "cudaOk": cuda_ok}))'
  ].join('\n');

  const pyCheck = await new Promise(resolve => {
    try {
      const child = spawn(pyBin, ['-B', '-c', diagProbeScript], {
        cwd: engine,
        windowsHide: true,
        env: engineEnvironment('system-check')
      });
      let out = '';
      const timer = setTimeout(() => { try { child.kill(); } catch {} resolve(null); }, 8000);
      child.stdout.setEncoding('utf8').on('data', d => { out += d; });
      child.once('error', () => { clearTimeout(timer); resolve(null); });
      child.once('close', code => {
        clearTimeout(timer);
        if (code !== 0) return resolve(null);
        try { resolve(JSON.parse(out)); } catch { resolve(null); }
      });
    } catch {
      resolve(null);
    }
  });

  let keyCount = 0;
  let keySummary = '';
  try {
    const kFile = path.join(app.getPath('userData'), 'gemini-key.bin');
    if (fs.existsSync(kFile)) {
      const raw = safeStorage.decryptString(fs.readFileSync(kFile));
      const keys = [...new Set(String(raw || '').split(/[\s,;]+/).map(s => s.trim()).filter(s => s.length >= 14))];
      keyCount = keys.length;
      const gCount = keys.filter(k => /^AIza/i.test(k)).length;
      const qCount = keys.filter(k => /^gsk_/i.test(k)).length;
      const oCount = keys.length - gCount - qCount;
      keySummary = [
        gCount && `Gemini (${gCount})`,
        qCount && `Groq (${qCount})`,
        oCount && `Khác (${oCount})`
      ].filter(Boolean).join(' · ');
    }
  } catch {}

  return {
    pythonOk: Boolean(pyCheck),
    pythonBin: pyBin,
    pythonVersion: pyCheck?.pythonVersion || 'Chưa tìm thấy',
    ffmpegOk: Boolean(pyCheck?.ffmpegOk),
    ffmpegPath: pyCheck?.ffmpegPath || '',
    ytdlpOk: Boolean(pyCheck?.ytdlpOk),
    whisperOk: Boolean(pyCheck?.whisperOk),
    cudaOk: Boolean(pyCheck?.cudaOk),
    keyCount,
    keySummary,
    outputDir: output
  };
});

otaUpdater.registerHandlers(handle, () => require('electron').BrowserWindow.getAllWindows()[0]);
handle('open-output-folder', async () => {
  fs.mkdirSync(output, { recursive: true });
  const error = await shell.openPath(output);
  if (error) throw new Error(error);
});
handle('open-notes', async name => {
  const error = await shell.openPath(notesPath(name));
  if (error) throw new Error(error);
});
handle('delete-video', name => {
  fs.rmSync(videoPath(name), { force: true });
  const base = draftBase(name);
  const remaining = listVideos();
  const hasSibling = remaining.some(item => draftBase(item.name) === base);
  if (!hasSibling) {
    fs.rmSync(path.join(output, base + '.txt'), { force: true });
    fs.rmSync(path.join(output, base + '.srt'), { force: true });
    const df = draftFileName(name);
    for (const dir of draftFolders()) fs.rmSync(path.join(dir, df), { force: true });
  }
  return remaining;
});
handle('video-url', name => pathToFileURL(videoPath(name)).href);

app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

app.on('will-quit', () => { killGpuDaemon(); });

app.whenReady().then(() => {
  setTimeout(() => { runtimeBootstrap.ensureRuntimeReady().then(() => ensureGpuDaemon()).catch(() => {}); }, 40);
  if (app.commandLine.hasSwitch('provision-spotify')) {
    try {
      provisionSpotify();
      // Let Electron persist the Windows encryption key before exiting.
      app.quit();
    } catch {
      console.error('Không lưu được cấu hình Spotify.');
      app.exit(1);
    }
    return;
  }
  window = new BrowserWindow({
    icon: path.join(global.__TIKTOK_BUNDLED_APP_DIR__ || __dirname, 'icon.ico'),
    width: 1370, height: 900, minWidth: 740, minHeight: 630, backgroundColor: '#292c25',
    title: 'Tiktok Music', autoHideMenuBar: true, show: false,
    webPreferences: { preload: require('node:path').join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  window.once('ready-to-show', () => window.show());
  window.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame) console.error(`Không tải được giao diện (${code}): ${description} — ${url}`);
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    console.error(`Renderer dừng: ${details.reason}`);
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('close', () => {
    cancelActiveTask();
    busy = false;
  });
  _loadTiktokUiSafely(window);
});
app.on('window-all-closed', () => {
  resetPreview();
  app.quit();
});


// === V39_MAIN_IPC_DSP_FALLBACK ===
function _runFastDspAlignFallback(studioDir, pythonBinGetter, payload) {
  return new Promise((resolve, reject) => {
    try {
      const cp = require('node:child_process');
      const fs = require('node:fs');
      const os = require('node:os');
      const path = require('node:path');
      const pyExe = (typeof pythonBinGetter === 'function' ? pythonBinGetter() : pythonBinGetter) || 'python';
      const tmpIn = path.join(os.tmpdir(), `tt_dsp_in_${Date.now()}_${process.pid}.json`);
      const tmpOut = path.join(os.tmpdir(), `tt_dsp_out_${Date.now()}_${process.pid}.json`);
      fs.writeFileSync(tmpIn, JSON.stringify(payload || {}), 'utf8');
      const pyCode = [
        "import json, sys",
        "sys.path.insert(0, '.')",
        "from domains.align.vocal_sync_engine import align_lines_pure_vocal_dsp",
        "d = json.load(open(sys.argv[1], encoding='utf-8'))",
        "ap = d.get('audioPath') or d.get('audio_path') or d.get('audio') or d.get('path') or ''",
        "lines = d.get('lines') or []",
        "cs = d.get('start') if isinstance(d.get('start'), (int, float)) else d.get('clipStart')",
        "ce = d.get('end') if isinstance(d.get('end'), (int, float)) else d.get('clipEnd')",
        "out = align_lines_pure_vocal_dsp(ap, lines, cs, ce)",
        "json.dump({'ok': True, 'lines': out, 'engine': 'vocal_dsp_fast'}, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)"
      ].join("; ");
      const child = cp.spawn(pyExe, ['-c', pyCode, tmpIn, tmpOut], {
        cwd: studioDir,
        windowsHide: true,
        stdio: 'ignore'
      });
      const timer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        reject(new Error('Quá thời gian khớp âm thanh dự phòng.'));
      }, 12000);
      child.on('close', () => {
        clearTimeout(timer);
        try { fs.rmSync(tmpIn, { force: true }); } catch {}
        if (fs.existsSync(tmpOut)) {
          try {
            const res = JSON.parse(fs.readFileSync(tmpOut, 'utf8'));
            try { fs.rmSync(tmpOut, { force: true }); } catch {}
            resolve(res);
            return;
          } catch {}
        }
        reject(new Error('Không đọc được tệp âm thanh để căn mốc giọng hát.'));
      });
    } catch (e) {
      reject(e);
    }
  });
}
