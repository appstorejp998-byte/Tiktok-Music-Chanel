const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell } = require('electron');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { fileURLToPath, pathToFileURL } = require('node:url');

// Keep the pre-rename profile while respecting an explicit profile override.
const appData = app.getPath('appData');
const userDataOverride = app.commandLine.getSwitchValue('user-data-dir');
const profile = userDataOverride ? path.resolve(userDataOverride) :
  app.getPath('userData') === path.join(appData, app.getName()) ? path.join(appData, 'vhs-glass') : null;
if (profile) {
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}

const project = path.resolve(app.isPackaged ? path.dirname(process.execPath) : __dirname, '..');
const engine = path.join(project, 'VHS Studio files');
const output = path.join(project, 'Video VHS');
const page = pathToFileURL(path.join(__dirname, 'index.html')).href;
let window;
let folder;
let selectedAudio = '';
let segment;
const queuedRecordings = new Map();
let currentPreview;
let verifiedSpotifySegment;
let recentMusicSearch;
let cacheId;
let busy = false;
let activeChild = null;
let activeSpotifyLyrics;
let timelineJob;
let timedLyrics;
const posterCache = new Map();
const themes = ['classic', 'retro_purple', 'midnight_neon', 'warm_tape', 'ocean_blue', 'rose_dusk', 'mono_tape'];

const posterScript = `
import base64, io, json, sys
from render_vhs import backdrop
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
from vhs_ai import ffmpeg, probe_audio

request = json.load(sys.stdin)
folder = Path(request["folder"])
audio = request["audio"]
duration = probe_audio({"audio": audio})["duration"]
inputs = [] if request["local"] else [
    "-protocol_whitelist", "file",
    "-format_whitelist", "aac,flac,matroska,mov,mp3,ogg,wav"
]
ffmpeg(*inputs, "-i", audio, "-filter_complex",
       "[0:a:0]aformat=channel_layouts=mono,aresample=4000,showwavespic=s=1280x96:colors=0xc4b5fd:scale=lin:filter=peak[wave]",
       "-map", "[wave]", "-frames:v", 1, "-threads:v", 1, "-update", 1, folder / "timeline.png",
       "-map", "0:a:0", "-vn", "-ac", 2, "-ar", 22050, "-c:a", "pcm_s16le", folder / "timeline.wav")
playback_duration = probe_audio({"audio": str(folder / "timeline.wav")})["duration"]
if abs(playback_duration - duration) > 1:
    raise ValueError("Thời lượng bản nghe không khớp nguồn. Hãy thử tải lại sóng.")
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
  activeSpotifyLyrics?.abort(new Error('Đã hủy tác vụ.'));
  if (activeChild) {
    activeChild._cancelled = true;
    killActiveChild();
  }
}

function run(mode, input, argument, background = false, signal) {
  const timeout = mode === 'preview-export' ? 12 * 60 * 1000 :
    ['preview-translate', 'preview-captions'].includes(mode) ? 320 * 1000 : 160 * 1000;
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const script = mode === 'timeline-waveform' ? timelineScript : mode === 'poster-background' ? posterScript : null;
    const command = script
      ? ['-B', '-c', script]
      : ['-B', path.join(engine, 'vhs_ai.py'), '--' + mode];
    if (argument) command.push(argument);
    const debugInput = ['resolve-recording', 'music-search', 'preview-export'].includes(mode);
    if (debugInput) console.info(`[engine] start mode=${mode} argv=${JSON.stringify(command.slice(2))} stdinBytes=${Buffer.byteLength(input || '', 'utf8')}`);
    const child = spawn('python.exe', command, {
      cwd: engine, windowsHide: true, env: engineEnvironment(mode)
    });
    if (!background) activeChild = child;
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
      if (activeChild === child) activeChild = null;
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(new Error('Không mở được công cụ Python: ' + err.message));
    });
    child.once('close', code => {
      signal?.removeEventListener('abort', abort);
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
  ipcMain.handle(name, (event, ...args) => {
    if (event.senderFrame?.url !== page || event.sender !== window.webContents) throw new Error('Nguồn yêu cầu không hợp lệ.');
    return callback(...args);
  });
}
const geminiKeyFile = () => path.join(app.getPath('userData'), 'gemini-key.bin');

function readGeminiKey() {
  try {
    return safeStorage.decryptString(fs.readFileSync(geminiKeyFile()));
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw new Error('Không đọc được khóa Gemini đã lưu. Mở cài đặt Gemini để lưu lại khóa.');
  }
}

handle('gemini-configured', () => fs.existsSync(geminiKeyFile()));
handle('save-gemini-key', value => {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key || key.length > 4096 || /[^\x21-\x7e]/.test(key)) {
    throw new Error('Hãy dùng nút Sao chép trong Google AI Studio rồi dán nguyên khóa API vào đây.');
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows chưa sẵn sàng để mã hóa khóa.');
  const target = geminiKeyFile();
  const staged = target + '.' + process.pid + '.tmp';
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    fs.writeFileSync(staged, safeStorage.encryptString(key));
    fs.renameSync(staged, target);
  } finally {
    fs.rmSync(staged, { force: true });
  }
});
handle('remove-gemini-key', () => fs.rmSync(geminiKeyFile(), { force: true }));

const spotifyCredentialsFile = () => path.join(app.getPath('userData'), 'spotify-credentials.bin');
const spotifyEnvironmentNames = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'];
const validSpotifyCredentials = credentials => [credentials?.clientId, credentials?.clientSecret].every(
  value => typeof value === 'string' && /^[\x21-\x7e]{1,512}$/.test(value) && !value.includes(':')
);

function engineEnvironment(mode) {
  const env = { ...process.env, PYTHONUTF8: '1' };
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
const draftPath = name => path.join(draftsDir(), createHash('sha256').update(draftBase(name)).digest('hex') + '.json');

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

function clipCacheFolders() {
  const local = path.join(app.getPath('userData'), 'chorus-cache');
  try {
    const synced = fs.readFileSync(cachePreference(), 'utf8');
    return path.isAbsolute(synced) ? [local, path.join(synced, 'Tiktok Music - Doan nhac'), path.join(synced, 'VHS Glass - Doan nhac')] : [local];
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
  const roots = clipCacheFolders();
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
      folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'vhs-glass-'));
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

async function discoverItunes() {
  const charts = [
    { id: 'itunes-us', name: 'iTunes', market: 'US', period: 'Hiện tại', url: 'https://itunes.apple.com/us/rss/topsongs/limit=50/json', sourceUrl: 'https://www.apple.com/itunes/charts/songs/' },
    { id: 'itunes-vn', name: 'iTunes', market: 'VN', period: 'Hiện tại', url: 'https://itunes.apple.com/vn/rss/topsongs/limit=50/json', sourceUrl: 'https://www.apple.com/itunes/charts/songs/' }
  ];
  const markets = await Promise.all(charts.map(async chart => {
    try {
      const { feed } = await (await fetchDiscovery(chart.url)).json();
      const tracks = new Map();
      for (const entry of feed?.entry ?? []) {
        const title = entry['im:name']?.label?.trim();
        const artist = entry['im:artist']?.label?.trim();
        const catalogId = Number(entry.id?.attributes?.['im:id']);
        if (!title || !artist || !Number.isSafeInteger(catalogId) || catalogId <= 0) continue;
        const key = JSON.stringify([title.toLowerCase(), artist.toLowerCase()]);
        if (!tracks.has(key)) tracks.set(key, { title, artist, catalogId, cover: entry['im:image']?.at(-1)?.label,
          chart: { source: chart.name + ' Top Songs', market: chart.market, period: chart.period, rank: tracks.size + 1, updatedAt: new Date().toISOString(), sourceUrl: chart.sourceUrl } });
      }
      return [...tracks.values()];
    } catch { return []; }
  }));
  return markets.flat();
}

async function fetchDiscovery(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw new Error('Không tải được danh sách bài hát.');
  return response;
}

async function discoverSpotify() {
  const playlist = '37i9dQZEVXbLdGSmz6xilI';
  const sourceUrl = 'https://open.spotify.com/playlist/' + playlist;
  const html = await (await fetchDiscovery('https://open.spotify.com/embed/playlist/' + playlist)).text();
  const pageData = JSON.parse(html.match(/<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1] || '{}');
  const entity = pageData.props?.pageProps?.state?.data?.entity;
  return (entity?.trackList ?? []).flatMap((track, index) => {
    const id = track.uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1];
    if (!id || !track.title || !track.subtitle) return [];
    const duration = Number.isFinite(track.duration) && track.duration >= 1000 && track.duration <= 86400000
      ? track.duration / 1000 : undefined;
    return [{ title: track.title, artist: track.subtitle, duration, lookupUrl: 'https://open.spotify.com/track/' + id,
      chart: { source: 'Spotify Top 50 - Vietnam', market: 'VN', period: 'Danh sách Spotify cập nhật hằng ngày',
        rank: index + 1, updatedAt: new Date().toISOString(), sourceUrl } }];
  });
}

async function discoverSoundCloud() {
  const sourceUrl = 'https://soundcloud.com/soundcloud/sets/creator-radio';
  const html = await (await fetchDiscovery(sourceUrl)).text();
  const hydration = JSON.parse(html.match(/window\.__sc_hydration\s*=\s*(\[.*?\]);/s)?.[1] || '[]');
  const playlist = hydration.find(item => item.hydratable === 'playlist')?.data;
  return (playlist?.tracks ?? []).flatMap(track => {
    const url = soundCloudRecording(track.permalink_url);
    if (!url || !track.title || !track.user?.username || !track.streamable || track.policy !== 'ALLOW' ||
        !Number.isFinite(track.duration) || track.duration < 1000 || track.duration > 86400000) return [];
    return [{ title: track.title.slice(0, 300), artist: track.user.username.slice(0, 300),
      duration: track.duration / 1000, source: 'soundcloud', audioSource: 'soundcloud', url,
      chart: { source: 'SoundCloud Creator Radio', period: 'Playlist tuyển chọn',
        updatedAt: new Date().toISOString(), sourceUrl } }];
  });
}

async function discoverBillboard() {
  const sourceUrl = 'https://www.billboard.com/charts/hot-100/';
  const html = await (await fetchDiscovery(sourceUrl)).text();
  const period = html.match(/Week of ([^<\r\n]+)/)?.[1]?.trim();
  if (!period) return [];
  const decode = value => value.replace(/<[^>]+>/g, '').replace(/&(?:#(\d+)|(amp|quot|apos|lt|gt|nbsp));/g,
    (match, decimal, name) => decimal ? String.fromCodePoint(Math.min(Number(decimal), 0x10ffff)) :
      { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }[name]).trim();
  const rows = html.split(/<div class="o-chart-results-list-row-container\b/).slice(1);
  return rows.flatMap((row, index) => {
    const fields = row.match(/<h3 id="title-of-a-story"[^>]*>(.*?)<\/h3>\s*<span[^>]*>(.*?)<\/span>/s);
    if (!fields) return [];
    const [, rawTitle, rawArtist] = fields;
    const title = decode(rawTitle);
    const artist = decode(rawArtist);
    if (!title || !artist) return [];
    return [{ title, artist, chart: { source: 'Billboard Hot 100', market: 'US',
      period: 'Tuần ' + period, rank: index + 1, updatedAt: new Date().toISOString(), sourceUrl } }];
  });
}

handle('discover', async source => {
  const load = { itunes: discoverItunes, spotify: discoverSpotify, soundcloud: discoverSoundCloud, billboard: discoverBillboard };
  if (!Object.hasOwn(load, source)) throw new Error('Nguồn khám phá không hợp lệ.');
  return load[source]();
});
const musicSources = ['soundcloud', 'spotify', 'youtube'];
const validYoutubeId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id);
function soundCloudRecording(url) {
  if (typeof url !== 'string' || url.length > 2048) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(parsed.host) &&
        !parsed.username && !parsed.password && /^\/[\w-]+\/[\w-]+\/?$/.test(parsed.pathname)) {
      return 'https://soundcloud.com' + parsed.pathname.replace(/\/$/, '');
    }
  } catch {}
  return '';
}

const spotifyTrackUrl = /^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/;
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
function normalizeResolvedRecording(resolved, folder) {
  const raw = resolved?.path;
  const source = typeof raw === 'string' ? path.resolve(raw) : '';
  const stat = source ? fs.statSync(source, { throwIfNoEntry: false }) : null;
  console.info(`[engine] normalize recording path=${JSON.stringify(raw)} folder=${JSON.stringify(folder)} exists=${Boolean(stat)} isFile=${Boolean(stat?.isFile?.())}`);
  if (!stat?.isFile()) return '';
  const target = path.join(folder, 'recording');
  if (source !== target) fs.copyFileSync(source, target);
  return target;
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
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'vhs-glass-'));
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

handle('suggest-music', async query => {
  const term = typeof query === 'string' ? query.trim() : '';
  if (term.length < 2 || term.length > 160) return [];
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
  return [...suggestions.values()];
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

handle('segment', async track => {
  if (busy) throw new Error('Đang xử lý đoạn nhạc.');
  if (!validTrackMetadata(track)) throw new Error('Thông tin bài hát không hợp lệ.');
  busy = true;
  let preparedFolder;
  let prefetchedLyrics;
  try {
    let spotifyUrl;
    if (track.lookupUrl || track.source === 'spotify') {
      const url = track.lookupUrl || track.sourceUrl;
      if (typeof url !== 'string' || !spotifyTrackUrl.test(url))
        throw new Error('Link bài Spotify không hợp lệ.');
      if (segment && segment === verifiedSpotifySegment && segment.spotifyUrl === url && folder &&
          fs.statSync(path.join(folder, 'recording'), { throwIfNoEntry: false })?.isFile()) {
        return { ...segment, savedPreview: null };
      }
      const { results, spotifyUnconfigured, unavailableSources } = await searchMusic(url);
      const candidates = results.filter(item => item.source === 'spotify' && item.sourceUrl === url && hasRecording(item));
      if (!candidates.length) {
        if (spotifyUnconfigured) throw new Error('Spotify chưa được cấu hình.');
        if (unavailableSources.length) throw new Error('Chưa lấy được bản thu cho bài Spotify này. Hãy thử lại.');
        throw new Error('Chưa tìm thấy bản thu SoundCloud hoặc YouTube khớp với bài Spotify này.');
      }
      preparedFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'vhs-glass-'));
      const firstCandidate = candidates[0];
      const request = segmentRequest({ ...track, ...firstCandidate, title: track.title, artist: track.artist,
        catalogId: track.catalogId, duration: firstCandidate.duration || track.duration });
      const savedCandidate = readSavedSegment(segmentCacheId(request));
      if (!savedCandidate || (request.youtubeId && savedCandidate.lyricsLookupVersion !== 3)) {
        activeSpotifyLyrics = new AbortController();
        const input = JSON.stringify(request);
        const result = run('preview-segment', input, undefined, true, activeSpotifyLyrics.signal).catch(() => null);
        prefetchedLyrics = { input, result };
      }
      const resolved = await run('resolve-recording', JSON.stringify({ results: candidates, folder: preparedFolder }));
      activeSpotifyLyrics?.signal.throwIfAborted();
      const recordingPath = normalizeResolvedRecording(resolved, preparedFolder);
      if (!resolved?.track || !recordingPath) {
        throw new Error('Không nhận được bản thu đầy đủ cho bài Spotify này.');
      }
      spotifyUrl = url;
      const { youtubeId, audioSource, url: recordingUrl, duration } = resolved.track;
      track = { ...track, youtubeId, audioSource, url: recordingUrl, duration: duration || track.duration };
    }
    resetPreview();
    const request = segmentRequest(track);
    cacheId = segmentCacheId(request);
    let saved = readSavedSegment(cacheId);
    let clip = saved && !preparedFolder ? restoreClip() : null;
    if (!clip && !request.recordingUrl && !preparedFolder) {
      const remote = await restoreFromPublicDrive(request);
      if (remote) {
        saved = remote;
        clip = restoreClip();
      }
    }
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
    busy = false;
  }
});
handle('pick-audio', async () => {
  if (busy || !segment) return null;
  const result = await dialog.showOpenDialog(window, {
    properties: ['openFile'], filters: [{ name: 'Tệp âm thanh', extensions: ['wav', 'mp3', 'm4a', 'flac', 'aac', 'ogg', 'opus', 'webm'] }]
  });
  if (result.canceled) return null;
  releasePreviewFolder();
  selectedAudio = result.filePaths[0];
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
  const filePath = result.filePaths[0];
  resetPreview();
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
  } finally { busy = false; }
});
handle('pick-background', async () => {
  if (busy) return null;
  const result = await dialog.showOpenDialog(window, {
    title: 'Chọn ảnh nền cho video Tiktok Music',
    properties: ['openFile'],
    filters: [{ name: 'Hình ảnh', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
  });
  if (result.canceled) return null;
  const filePath = result.filePaths[0];
  return { path: filePath, url: pathToFileURL(filePath).href, name: path.basename(filePath) };
});
handle('poster-background', async (theme, background) => {
  const chosen = themes.includes(theme) ? theme : 'classic';
  const image = typeof background === 'string' && /\.(png|jpe?g|webp)$/i.test(background) && fs.existsSync(background) ? background : '';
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
    title: customTitle, artist: customArtist,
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
  if (busy || !activeSegment) throw new Error('Đoạn nhạc chưa sẵn sàng.');
  let resolvedFolder;
  let audio = segmentSnapshot ? queuedRecordings.get(recordingToken) : selectedAudio;
  if (!segmentSnapshot && !audio && (activeSegment.lookupUrl || activeSegment.sourceUrl || draft?.track?.lookupUrl || draft?.track?.sourceUrl || validTrackMetadata(activeSegment)) &&
      (activeSegment.source === 'spotify' || activeSegment.recordingPending === true ||
       !activeSegment.youtubeId && !activeSegment.recordingUrl)) {
    const resolved = await resolveSpotifyRecording(activeSegment);
    resolvedFolder = resolved.folder;
    audio = resolved.path;
    activeSegment = { ...activeSegment, ...resolved.track, sourceUrl: resolved.sourceUrl };
    segment = activeSegment;
  }
  if ((recordingToken || activeSegment.source === 'local') && !audio) {
    throw new Error('Chọn lại tệp bản thu trước khi tiếp tục.');
  }
  const duration = Math.round((end - start) * 1000) / 1000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > 86400 || duration < 1)
    throw new Error('Chọn đoạn dài ít nhất 1 giây trong bản thu.');
  if (captions && (captions.captionRange?.[0] !== start || captions.captionRange?.[1] !== end)) {
    throw new Error('Phụ đề chưa khớp với đoạn đã chọn.');
  }
  busy = true;
  let queuedFolder;
  try {
    const fromCache = mode === 'preview-audio' && cacheId && !selectedAudio && restoreClip(start, end, speed);
    if (fromCache) {
      currentPreview = fromCache;
      return fromCache;
    }
    if (segmentSnapshot) queuedFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'vhs-glass-queue-'));
    else folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'vhs-glass-'));
    if (!segmentSnapshot && !audio && timelineJob && mode !== 'preview-translate') {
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
    if (mode === 'preview-export') request.showSubtitleProgress = showSubtitleProgress !== false;
    if (typeof fadeAudio === 'boolean') request.fadeAudio = fadeAudio;
    if (['both', 'audio_only', 'silent_only'].includes(exportMode)) request.exportMode = exportMode;
    if (themes.includes(theme)) request.theme = theme;
    if (typeof backgroundImage === 'string' && backgroundImage.trim() && fs.existsSync(backgroundImage.trim())) {
      request.backgroundImage = backgroundImage.trim();
    }
    if (typeof saveSrt === 'boolean') request.saveSrt = saveSrt;
    if (speed !== 1) request.playbackSpeed = speed;
    if (!request.originalVietnamese && (mode === 'preview-translate' || mode === 'preview-export')) {
      request.geminiKey = readGeminiKey();
    }
    if (mode === 'preview-captions') {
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
    const result = await run(mode, JSON.stringify(request), captionSource);
    if (mode === 'preview-captions' || mode === 'preview-translate') return result;
    if (mode === 'preview-export') {
      const outName = path.basename(result.path);
      if (draft && typeof draft === 'object') {
        try {
          writeCacheFile(draftPath(outName), staged =>
            fs.writeFileSync(staged, JSON.stringify({ ...draft, audioPath: audio || '' })));
        } catch (err) {
          console.warn('Không lưu được bản nháp:', err.message);
        }
      }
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
    busy = false;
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
  const promise = run('preview-captions', JSON.stringify(request), 'timed', true);
  timedLyrics = { duration, promise };
  return promise;
});
handle('timeline', () => {
  if (timelineJob) return timelineJob.result;
  if (!segment || (segment.source === 'local' && !selectedAudio)) throw new Error('Chọn tệp bản thu trước.');
  if (busy) throw new Error('Đang xử lý bài hát. Hãy thử tải lại sóng nhạc.');
  folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'vhs-glass-'));
  const workFolder = folder;
  const localAudio = selectedAudio;
  const { title, artist, youtubeId, recordingUrl, duration, end } = segment;
  const seedEnd = youtubeId || recordingUrl ? 1 : Math.max(1, Math.min(end || 1, duration || 86400));
  const cached = path.join(workFolder, 'recording');
  const downloadRecording = () => run('preview-audio', JSON.stringify({
      title, artist, youtubeId, recordingUrl, duration, start: seedEnd - 1, end: seedEnd, folder: workFolder, audio: ''
    }), undefined, true).then(() => cached);
  const recording = (async () => {
    if (localAudio) return localAudio;
    if (!fs.existsSync(cached)) await downloadRecording();
    if ((youtubeId || recordingUrl) && duration > 0) {
      const probe = () => run('probe-audio', JSON.stringify({ audio: cached }), undefined, true);
      const existing = await probe().catch(() => null);
      if (!existing || existing.duration < duration - 2) {
        await fs.promises.rm(cached, { force: true });
        await downloadRecording();
        if ((await probe()).duration < duration - 2) {
          await fs.promises.rm(cached, { force: true });
          throw new Error('Bản thu tải về thiếu thời lượng. Hãy thử lại.');
        }
      }
    }
    return cached;
  })();
  const job = { recording, result: recording.then(audio => run('timeline-waveform',
    JSON.stringify({ audio, folder: workFolder, local: Boolean(localAudio) }), undefined, true))
    .then(({ duration: fullDuration }) => ({
      duration: fullDuration,
      wave: 'data:image/png;base64,' + fs.readFileSync(path.join(workFolder, 'timeline.png')).toString('base64'),
      url: pathToFileURL(path.join(workFolder, 'timeline.wav')).href
    })).catch(error => {
      if (timelineJob === job) timelineJob = null;
      throw error;
    }) };
  timelineJob = job;
  return job.result;
});
handle('preview', (start, end, playbackSpeed) => processClip('preview-audio', start, end, {}, { playbackSpeed }));
handle('translate', (start, end, edits, swapPronouns, lyricOffset, customLines, captions) =>
  processClip('preview-translate', start, end, edits, { swapPronouns: swapPronouns === true, lyricOffset, customLines, captions }));
handle('captions', (start, end, source) => {
  if (!['auto', 'youtube', 'lrclib', 'audio', 'video'].includes(source)) throw new Error('Nguồn phụ đề không hợp lệ.');
  return processClip('preview-captions', start, end, {}, { captionSource: source });
});
handle('export', (start, end, edits, lyricOffset, options = {}) =>
  processClip('preview-export', start, end, edits, { ...options, lyricOffset }));
function readDraft(name) {
  const full = draftPath(name);
  if (!fs.existsSync(full)) throw new Error('Không tìm thấy bản nháp cho video này.');
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  if (data.backgroundImage && fs.existsSync(data.backgroundImage)) {
    data.backgroundPreviewUrl = pathToFileURL(data.backgroundImage).href;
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
  const oldClip = savedAudio && /^vhs-glass(?:-queue)?-/i.test(path.basename(path.dirname(savedAudio))) &&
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
handle('queue-recording', () => {
  if (!selectedAudio) return '';
  const known = [...queuedRecordings].find(([, audio]) => audio === selectedAudio);
  if (known) return known[0];
  const token = randomUUID();
  queuedRecordings.set(token, selectedAudio);
  return token;
});
handle('export-cover', async (payload = {}) => {
  if (busy) throw new Error('Đang có tác vụ khác đang chạy.');
  busy = true;
  try {
    const req = {
      title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : 'Tiktok Music',
      artist: typeof payload.artist === 'string' ? payload.artist.trim() : '',
      theme: themes.includes(payload.theme) ? payload.theme : 'classic',
      backgroundImage: typeof payload.backgroundImage === 'string' && payload.backgroundImage.trim() && fs.existsSync(payload.backgroundImage.trim())
        ? payload.backgroundImage.trim() : '',
      outputName: typeof payload.outputName === 'string' ? payload.outputName.trim() : ''
    };
    const res = await run('export-cover', JSON.stringify(req));
    return { path: res.path, name: res.path ? path.basename(res.path) : req.outputName };
  } finally { busy = false; }
});
handle('cancel-task', cancelActiveTask);
handle('library', listVideos);
handle('open-video', async name => {
  const error = await shell.openPath(videoPath(name));
  if (error) throw new Error(error);
});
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
  return listVideos();
});
handle('video-url', name => pathToFileURL(videoPath(name)).href);

app.whenReady().then(() => {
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
    width: 1370, height: 900, minWidth: 740, minHeight: 630, backgroundColor: '#292c25',
    title: 'Tiktok Music', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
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
  window.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => {
  resetPreview();
  app.quit();
});
