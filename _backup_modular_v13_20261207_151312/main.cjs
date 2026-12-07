const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell } = require('electron');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { fetchDiscovery, soundCloudRecording, discoverItunes, discoverSpotify, discoverSoundCloud, discoverBillboard } = require('./lib/discovery.cjs');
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

const project = path.resolve(app.isPackaged ? path.dirname(process.execPath) : __dirname, '..');
const engine = path.join(project, 'Tiktok Studio files');
const output = path.join(project, 'Video Tiktok');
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
let timelineAbort = null;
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
  activeSpotifyLyrics?.abort(new Error('Đã hủy tác vụ.'));
  timelineAbort?.abort(new Error('Đã hủy tải sóng nhạc.'));
  timelineAbort = null;
  alignAbort?.abort(new Error('Đã hủy căn khớp.'));
  alignAbort = null;
  if (activeChild) {
    activeChild._cancelled = true;
    killActiveChild();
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

function parseKeyEntries(rawText) {
  const tokens = String(rawText || '')
    .split(/[\s,;]+/)
    .map(s => s.trim())
    .filter(s => s.length >= 14 && s.length <= 512 && /^[\x21-\x7e]+$/.test(s));
  return [...new Set(tokens)];
}

function detectKeyProvider(key) {
  if (/^AIza/i.test(key)) return 'gemini';
  if (/^gsk_/i.test(key)) return 'groq';
  if (/^sk-or-/i.test(key)) return 'openrouter';
  if (/^(?:deepseek:|sk-)/i.test(key)) return 'openai_compat';
  return 'gemini';
}

function readAllApiKeys() {
  let raw = '';
  try {
    raw = safeStorage.decryptString(fs.readFileSync(geminiKeyFile()));
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn('Khong giai ma duoc gemini-key.bin:', error.message);
    }
  }
  const all = parseKeyEntries(raw);
  const pools = { gemini: [], groq: [], openrouter: [], openai_compat: [], all };
  for (const k of all) {
    pools[detectKeyProvider(k)].push(k);
  }
  return pools;
}

function readGeminiKey() {
  const pools = readAllApiKeys();
  return pools.gemini[0] || '';
}

function writeStoredKeysList(keysList) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows chưa sẵn sàng để mã hóa khóa.');
  const unique = [...new Set(keysList)];
  const target = geminiKeyFile();
  if (!unique.length) {
    fs.rmSync(target, { force: true });
    return;
  }
  const staged = target + '.' + process.pid + '.tmp';
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    fs.writeFileSync(staged, safeStorage.encryptString(unique.join('\n')));
    fs.renameSync(staged, target);
  } finally {
    fs.rmSync(staged, { force: true });
  }
}

function buildKeySummary() {
  const pools = readAllApiKeys();
  const badges = [];
  if (pools.gemini.length) badges.push(`Gemini (${pools.gemini.length} khóa)`);
  if (pools.groq.length) badges.push(`Groq AI (${pools.groq.length} khóa)`);
  if (pools.openrouter.length) badges.push(`OpenRouter (${pools.openrouter.length} khóa)`);
  if (pools.openai_compat.length) badges.push(`DeepSeek/OpenAI (${pools.openai_compat.length} khóa)`);
  const masked = pools.all.map(k => {
    const prov = detectKeyProvider(k);
    const label = prov === 'gemini' ? 'Gemini' : prov === 'groq' ? 'Groq' : prov === 'openrouter' ? 'OpenRouter' : 'OpenAI/DeepSeek';
    return `${label}: ${k.slice(0, 6)}…${k.slice(-4)}`;
  });
  return { total: pools.all.length, summaryText: badges.join(' · '), masked };
}

handle('gemini-configured', () => readAllApiKeys().all.length > 0);
handle('get-key-summary', () => buildKeySummary());
handle('save-gemini-key', value => {
  const incoming = parseKeyEntries(value);
  if (!incoming.length) {
    throw new Error('Hãy dán ít nhất 1 khóa API hợp lệ (Gemini AIza..., Groq gsk_..., hoặc OpenRouter sk-or-...).');
  }
  KEY_MODEL_COOLDOWN_UNTIL.clear();
  writeStoredKeysList(incoming);
  prewarmGeminiLiveModels();
  return buildKeySummary();
});
handle('append-gemini-key', value => {
  const incoming = parseKeyEntries(value);
  if (!incoming.length) {
    throw new Error('Hãy dán khóa API cần thêm vào ô bên trên trước.');
  }
  const existing = readAllApiKeys().all;
  KEY_MODEL_COOLDOWN_UNTIL.clear();
  writeStoredKeysList([...existing, ...incoming]);
  prewarmGeminiLiveModels();
  return buildKeySummary();
});
handle('remove-gemini-key', () => {
  KEY_MODEL_COOLDOWN_UNTIL.clear();
  fs.rmSync(geminiKeyFile(), { force: true });
  return buildKeySummary();
});

const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const LEGACY_GEMINI_MODELS = {
  'gemini-2.0-flash': 'gemini-3.8-flash',
  'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite'
};
const GEMINI_MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/;
const geminiModelFile = () => path.join(app.getPath('userData'), 'gemini-model.txt');
function normalizeGeminiModelId(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return LEGACY_GEMINI_MODELS[trimmed.toLowerCase()] || trimmed;
}
function readGeminiModel() {
  try {
    const mapped = normalizeGeminiModelId(fs.readFileSync(geminiModelFile(), 'utf8'));
    if (GEMINI_MODEL_ID_RE.test(mapped)) return mapped;
  } catch {}
  return DEFAULT_GEMINI_MODEL;
}
handle('get-gemini-model', () => readGeminiModel());
handle('save-gemini-model', value => {
  const model = normalizeGeminiModelId(value);
  if (!GEMINI_MODEL_ID_RE.test(model)) throw new Error('Mã model Gemini không hợp lệ (chỉ gồm chữ, số, dấu chấm, gạch ngang).');
  NATIVE_UNAVAILABLE_MODELS.delete(model);
  KEY_MODEL_COOLDOWN_UNTIL.clear();
  writeCacheFile(geminiModelFile(), staged => fs.writeFileSync(staged, model, 'utf8'));
  return model;
});
handle('test-gemini-connection', async () => {
  const pools = readAllApiKeys();
  if (!pools.all.length) {
    throw new Error('Chưa lưu khóa API nào (vẫn dịch được qua chế độ dự phòng miễn phí, hoặc dán khóa Gemini/Groq để dịch AI sâu hơn).');
  }
  const current = readGeminiModel();
  let available = [];
  if (pools.gemini.length) {
    available = await getVerifiedLiveModels(pools.gemini[0], true);
  }
  const hasCurrent = available.includes(current);
  return {
    ok: true,
    currentModel: current,
    currentAvailable: hasCurrent,
    models: available,
    summary: buildKeySummary()
  };
});

// === Unbreakable 4-Layer Lyric Translation Engine v12 (Multi-Gemini + Groq/OpenRouter + BLOCK_NONE + Zero-Key Stanza Fallback) ===
const { net: electronNet } = require('electron');
const GEMINI_API_BASE = 'ht' + 'tps://generativelanguage.googleapis.com/v1beta/models';
const GROQ_CHAT_URL = 'ht' + 'tps://api.groq.com/openai/v1/chat/completions';
const OPENROUTER_CHAT_URL = 'ht' + 'tps://openrouter.ai/api/v1/chat/completions';
const DEEPSEEK_CHAT_URL = 'ht' + 'tps://api.deepseek.com/chat/completions';
const OPENAI_CHAT_URL = 'ht' + 'tps://api.openai.com/v1/chat/completions';
const GTX_API_URL = 'ht' + 'tps://translate.googleapis.com/translate_a/single';
const MYMEMORY_API_URL = 'ht' + 'tps://api.mymemory.translated.net/get';

const GEMINI_MUSIC_SAFETY = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
];

const NATIVE_LYRIC_GUIDE = [
  'Bạn là dịch giả lời bài hát chuyên nghiệp cho video nhạc song ngữ TikTok (Pop, Ballad, Indie, R&B, Country, Rock, Rap, C-Pop, J-Pop, K-Pop).',
  'Mục tiêu: bản dịch tiếng Việt ĐÚNG Ý NGHĨA THẬT & ẨN DỤ 100%, mượt mà, giàu nhạc tính, tự nhiên như lời hát thật.',
  '1. ĐỌC MẠCH BÀI HÁT & GIẢI MÃ THÀNH NGỮ / LỐI NÓI NGƯỢC (CẤM DỊCH TỪNG CHỮ):',
  '- Đọc ngữ cảnh bài hát để nắm cốt truyện và cảm xúc thật.',
  '- Dịch đúng nghĩa bóng thực tế của thành ngữ, cụm động từ (phrasal verbs), tiếng lóng và lối nói ngược tiếng Anh (VD: "the last thing you need" = điều tệ nhất em chẳng nên tìm đến, KHÔNG dịch "điều cuối cùng em cần"; "wear your heart out" = tự làm trái tim mình kiệt sức).',
  '2. KHỚP ĐÚNG TỪNG KHÓA DÒNG 1-1 (TUYỆT ĐỐI KHÔNG BỎ SÓT HAY GỘP MẤT KHÓA):',
  '- Mỗi khóa `L0`, `L1`... trong `translate_keys` là một mốc phụ đề riêng biệt. Khi câu vắt qua 2 dòng, hãy chia vế dịch tự nhiên cho CẢ 2 khóa, tuyệt đối không gộp vào 1 khóa rồi bỏ trống khóa kia.',
  '3. VĂN PHONG TỰ NHIÊN & XƯNG HÔ NHẤT QUÁN:',
  '- CẤM hư từ dịch máy: "nói rằng", "tin rằng", "nghĩ rằng", "biết rằng", "một cách...", "những sự...".',
  '- Chọn cặp xưng hô chuẩn theo vai bài hát (ưu tiên anh–em / em–anh cho nhạc tình cảm) và giữ NHẤT QUÁN 100% toàn đoạn.',
  '- Không đặt dấu chấm "." ở cuối dòng (giữ "?", "!", "…" hoặc âm đệm "(ah-ah)" tự nhiên). Không thêm ngoặc giải thích.',
  'Trả về DUY NHẤT một đối tượng JSON chứa ĐẦY ĐỦ tất cả các khóa trong `translate_keys` (ví dụ {"L0": "...", "L1": "..."}), không để khóa nào rỗng.'
].join('\n');

const NATIVE_UNAVAILABLE_MODELS = new Set(['gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash', 'gemini-1.5-pro']);
const KEY_MODEL_COOLDOWN_UNTIL = new Map();
const IN_FLIGHT_TRANSLATIONS = new Map();
let cachedLiveModelsList = null;
let cachedLiveModelsKeyHash = '';
let liveModelsRefreshPromise = null;
let geminiKeyRoundRobin = 0;

let persistentLineCache = null;
let lineCacheSaveTimer = null;
const lineCachePath = () => path.join(app.getPath('userData'), 'lyric-line-cache.json');

function getPersistentLineCache() {
  if (persistentLineCache) return persistentLineCache;
  persistentLineCache = new Map();
  try {
    const p = lineCachePath();
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (typeof v === 'string' && v.trim()) persistentLineCache.set(k, v);
        }
      }
    }
  } catch {}
  return persistentLineCache;
}

function scheduleSavePersistentLineCache() {
  if (lineCacheSaveTimer) return;
  lineCacheSaveTimer = setTimeout(() => {
    lineCacheSaveTimer = null;
    try {
      const map = getPersistentLineCache();
      while (map.size > 5000) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
      fs.promises.writeFile(lineCachePath(), JSON.stringify(Object.fromEntries(map.entries())), 'utf8').catch(() => {});
    } catch {}
  }, 1200);
}

function makeLineCacheKey(title, artist, originalText) {
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return `${norm(title)}|${norm(artist)}|${norm(originalText)}`;
}

function cleanViTranslationText(raw) {
  const rows = [];
  for (const line of String(raw || '').split(/\r?\n/)) {
    let s = line.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (s.length >= 2 && ((s[0] === s.at(-1) && (s[0] === '"' || s[0] === "'")) || (s[0] === '“' && s.at(-1) === '”'))) {
      s = s.slice(1, -1).trim();
    }
    if (s.endsWith('.') && !s.endsWith('..')) s = s.slice(0, -1).trimEnd();
    if (s) rows.push(s);
  }
  return rows.join('\n');
}

const VOCABLE_TOKEN_RE = /^(?:a|ah+|oh+|ooh+|uh+|um+|umm+|mm+|mmm+|hm+|hmm+|la+|na+|da+|ba+|pa+|sha+|tra+|fa+|yeah+|yep+|woah+|whoa+|ha+|hah+|eh+|ay+|ayy+|woo+|whew+|doo+|wop+|dum+|bum+|pom+|rum+|pum+|ding+|dong+|ting+|ling+)$/i;
const CHIME_COMPOUND_RE = /(?:ring-a-ling|ting-a-ling|ding-a-ling|ding-dong|fa-la-la|tra-la-la|sha-la-la|ooh-la-la)/i;

function isPureVocalOrSymbol(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  const noPunct = s.replace(/[\s()[\]{}♪♫♬~.,!?…'"“”‘’\-–—*/\\]+/g, '');
  if (!noPunct) return true;
  const tokens = s.replace(/[()[\]{}♪♫♬~.,!?…'"“”‘’*/\\]+/g, ' ').trim().split(/[\s\-–—]+/).filter(Boolean);
  if (!tokens.length) return true;
  if (tokens.every(tok => VOCABLE_TOKEN_RE.test(tok))) return true;
  if (CHIME_COMPOUND_RE.test(s) && tokens.every(tok => VOCABLE_TOKEN_RE.test(tok) || /^ring$/i.test(tok))) return true;
  return false;
}

function splitTrailingVocableParen(text) {
  const s = String(text || '').trim();
  const m = s.match(/^(.*?\S)\s*(\([^()]+\))\s*$/);
  if (m && isPureVocalOrSymbol(m[2])) {
    return { core: m[1].trim(), suffix: ' ' + m[2].trim() };
  }
  return { core: s, suffix: '' };
}

function normLyricBaseKeys(text) {
  const raw = String(text || '').toLowerCase().trim();
  const withoutTrailingParen = raw.replace(/\s*\([^)]*\)\s*$/g, '').trim();
  const clean = s => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return [...new Set([clean(raw), clean(withoutTrailingParen)].filter(Boolean))];
}

function buildExactSlotSchema(batch) {
  const properties = {};
  const required = [];
  for (const idx of batch) {
    const key = 'L' + idx;
    required.push(key);
    properties[key] = { type: 'string' };
  }
  return { type: 'object', required, properties };
}

function extractBatchTranslations(parsed, batch, cues) {
  const result = new Map();
  if (!parsed) return result;

  if (!Array.isArray(parsed) && typeof parsed === 'object') {
    const bag = (parsed.translations && !Array.isArray(parsed.translations) && typeof parsed.translations === 'object')
      ? parsed.translations
      : ((parsed.items && !Array.isArray(parsed.items) && typeof parsed.items === 'object') ? parsed.items : parsed);
    for (const idx of batch) {
      const rawVal = bag['L' + idx] ?? bag['l' + idx] ?? bag[String(idx)];
      if (typeof rawVal === 'string') {
        const cleaned = cleanViTranslationText(rawVal);
        if (cleaned) result.set(idx, cleaned);
      } else if (rawVal && typeof rawVal === 'object') {
        const cleaned = cleanViTranslationText(rawVal.translation ?? rawVal.vietnamese ?? rawVal.text ?? '');
        if (cleaned) result.set(idx, cleaned);
      }
    }
  }

  if (result.size < batch.length) {
    const arr = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed.items) ? parsed.items : (Array.isArray(parsed.translations) ? parsed.translations : null));
    if (arr) {
      const ordered = [];
      for (const it of arr) {
        if (it && typeof it === 'object') {
          const tr = cleanViTranslationText(it.translation ?? it.vietnamese ?? it.text ?? '');
          const kRaw = String(it.key ?? it.id ?? it.index ?? '').trim();
          const m = kRaw.match(/^L?(\d+)$/i);
          if (m && tr) {
            const numIdx = Number(m[1]);
            if (batch.includes(numIdx) && !result.has(numIdx)) result.set(numIdx, tr);
          }
          if (tr) ordered.push(tr);
        } else if (typeof it === 'string' && it.trim()) {
          ordered.push(cleanViTranslationText(it));
        }
      }
      if (result.size === 0 && ordered.length === batch.length) {
        batch.forEach((idx, k) => { if (ordered[k]) result.set(idx, ordered[k]); });
      }
    }
  }

  for (const idx of batch) {
    if (!result.has(idx) && isPureVocalOrSymbol(cues[idx]?.original)) {
      result.set(idx, cues[idx].original);
    }
  }
  return result;
}

function buildNativeGeminiConfig(modelName, schemaObj, temperature = 0.28, opts = {}) {
  const m = String(modelName || '').toLowerCase();
  const cfg = {
    temperature,
    maxOutputTokens: 8192,
    responseMimeType: 'application/json'
  };
  if (schemaObj && !opts.omitSchema) {
    cfg.responseSchema = schemaObj;
  }
  if (!opts.omitThinking) {
    if (m.includes('2.5-pro')) {
      cfg.thinkingConfig = { thinkingBudget: 128 };
    } else if (/^gemini-[34]/i.test(m) && !m.includes('lite')) {
      cfg.thinkingConfig = { thinkingLevel: 'LOW' };
    } else if (m.startsWith('gemini-2.5-flash') && !m.includes('lite')) {
      cfg.thinkingConfig = { thinkingBudget: 0 };
    }
  }
  return cfg;
}

async function chromiumFetchJson(url, options = {}, timeoutMs = 11000) {
  const primaryFetch = typeof electronNet?.fetch === 'function' ? electronNet.fetch.bind(electronNet) : fetch;
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ...(options.headers || {})
  };
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Quá thời gian chờ (${Math.round(timeoutMs / 1000)}s)`));
  }, timeoutMs);
  try {
    const resp = await primaryFetch(url, { ...options, headers, signal: controller.signal });
    const text = await resp.text();
    return { ok: resp.ok, status: resp.status, text };
  } catch (err) {
    if (!timedOut && primaryFetch !== fetch && typeof fetch === 'function') {
      const c2 = new AbortController();
      const t2 = setTimeout(() => c2.abort(new Error('Quá thời gian chờ kết nối dự phòng')), Math.min(7500, timeoutMs));
      try {
        const r2 = await fetch(url, { ...options, headers, signal: c2.signal });
        const txt2 = await r2.text();
        return { ok: r2.ok, status: r2.status, text: txt2 };
      } finally {
        clearTimeout(t2);
      }
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function cooldownSlotKey(apiKey, modelName) {
  return `${apiKey.slice(-8)}:${modelName}`;
}

function recordSlotCooldown(apiKey, modelName, responseBodyText, defaultMs = 25000) {
  const slot = cooldownSlotKey(apiKey, modelName);
  const body = String(responseBodyText || '');
  if (/limit:\s*0\b|billing|paid\s+tier|not\s+available/i.test(body)) {
    KEY_MODEL_COOLDOWN_UNTIL.set(slot, Date.now() + 6 * 3600 * 1000);
    return;
  }
  if (/PerDay|RequestsPerDay|GenerateRequestsPerDay/i.test(body)) {
    KEY_MODEL_COOLDOWN_UNTIL.set(slot, Date.now() + 45 * 60 * 1000);
    return;
  }
  let delayMs = defaultMs;
  const m = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (m) delayMs = Math.min(55000, Math.max(12000, Math.ceil(Number(m[1]) * 1000)));
  KEY_MODEL_COOLDOWN_UNTIL.set(slot, Date.now() + delayMs);
}

function isSlotOnCooldown(apiKey, modelName) {
  const slot = cooldownSlotKey(apiKey, modelName);
  const until = KEY_MODEL_COOLDOWN_UNTIL.get(slot);
  if (!until) return false;
  if (Date.now() >= until) {
    KEY_MODEL_COOLDOWN_UNTIL.delete(slot);
    return false;
  }
  return true;
}

// === LAYER 2: OpenAI-Compatible Fast AI Translators (Groq Llama-3.3-70B / OpenRouter / DeepSeek) ===
async function tryOpenAiCompatiblePool(pools, systemPrompt, userPayloadStr, validator = null) {
  const attempts = [];
  for (const k of pools.groq) {
    attempts.push({ key: k, url: GROQ_CHAT_URL, model: 'llama-3.3-70b-versatile', label: 'Groq Llama-3.3-70B' });
    attempts.push({ key: k, url: GROQ_CHAT_URL, model: 'llama-3.1-8b-instant', label: 'Groq Llama-3.1-8B' });
  }
  for (const k of pools.openrouter) {
    attempts.push({ key: k, url: OPENROUTER_CHAT_URL, model: 'google/gemini-2.5-flash', label: 'OpenRouter Gemini' });
    attempts.push({ key: k, url: OPENROUTER_CHAT_URL, model: 'meta-llama/llama-3.3-70b-instruct:free', label: 'OpenRouter Llama-70B' });
  }
  for (const rawK of pools.openai_compat) {
    const cleanK = rawK.replace(/^deepseek:/i, '');
    const isDs = /^deepseek:/i.test(rawK);
    if (isDs) {
      attempts.push({ key: cleanK, url: DEEPSEEK_CHAT_URL, model: 'deepseek-chat', label: 'DeepSeek-V3' });
    } else {
      attempts.push({ key: cleanK, url: OPENAI_CHAT_URL, model: 'gpt-4o-mini', label: 'OpenAI GPT-4o-mini' });
      attempts.push({ key: cleanK, url: DEEPSEEK_CHAT_URL, model: 'deepseek-chat', label: 'DeepSeek-V3' });
    }
  }

  for (const att of attempts) {
    if (isSlotOnCooldown(att.key, att.model)) continue;
    try {
      const res = await chromiumFetchJson(att.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${att.key}`
        },
        body: JSON.stringify({
          model: att.model,
          temperature: 0.28,
          max_tokens: 4096,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPayloadStr }
          ]
        })
      }, 12000);

      if (!res.ok) {
        if (res.status === 429 || res.status === 503) recordSlotCooldown(att.key, att.model, res.text, 25000);
        if (res.status === 401 || res.status === 403 || res.status === 404) recordSlotCooldown(att.key, att.model, 'limit: 0', 3600000);
        continue;
      }

      const data = JSON.parse(res.text);
      let content = String(data?.choices?.[0]?.message?.content || '').trim();
      if (content.startsWith('```')) content = content.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
      const parsed = JSON.parse(content);
      if (typeof validator === 'function') validator(parsed);
      return { parsed, usedModel: att.label };
    } catch (err) {
      console.warn(`[multi-ai] ${att.label} skipped:`, err?.message || err);
    }
  }
  return null;
}

// === LAYER 3: Universal Zero-Key Contextual Stanza Translator (Google GTX Stanza + MyMemory Backup) ===
function polishFallbackVietnameseLyric(viText) {
  let s = String(viText || '').trim();
  s = s
    .replace(/\bnói rằng\b/gi, 'nói là')
    .replace(/\btin rằng\b/gi, 'tin là')
    .replace(/\bnghĩ rằng\b/gi, 'nghĩ là')
    .replace(/\bbiết rằng\b/gi, 'biết là')
    .replace(/\bmột cách\s+/gi, '');
  return cleanViTranslationText(s);
}

async function myMemoryTranslateSingle(coreText) {
  const params = new URLSearchParams({ q: coreText, langpair: 'en|vi' });
  const res = await chromiumFetchJson(`${MYMEMORY_API_URL}?${params.toString()}`, { method: 'GET' }, 6500);
  if (!res.ok) throw new Error('MyMemory HTTP ' + res.status);
  const data = JSON.parse(res.text);
  const tr = String(data?.responseData?.translatedText || '').trim();
  if (!tr || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(tr)) throw new Error('MyMemory quota');
  return polishFallbackVietnameseLyric(tr);
}

async function gtxTranslateSingleLine(rawText) {
  if (isPureVocalOrSymbol(rawText)) return String(rawText || '').trim();
  const { core, suffix } = splitTrailingVocableParen(rawText);
  if (!core || isPureVocalOrSymbol(core)) return String(rawText || '').trim();
  try {
    const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: 'vi', dt: 't', q: core });
    const res = await chromiumFetchJson(`${GTX_API_URL}?${params.toString()}`, { method: 'GET' }, 6500);
    if (!res.ok) throw new Error('GTX HTTP ' + res.status);
    const data = JSON.parse(res.text);
    const segs = Array.isArray(data?.[0]) ? data[0] : [];
    const vi = polishFallbackVietnameseLyric(segs.map(p => (Array.isArray(p) ? (p[0] || '') : '')).join(''));
    if (vi) return vi + suffix;
  } catch {
    try {
      const mm = await myMemoryTranslateSingle(core);
      if (mm) return mm + suffix;
    } catch {}
  }
  return core + suffix;
}

async function universalFreeStanzaTranslateBatch(indices, cues) {
  const out = new Map();
  const todo = [];
  for (const idx of indices) {
    const orig = String(cues[idx]?.original || '').trim();
    if (!orig || isPureVocalOrSymbol(orig)) {
      out.set(idx, orig);
    } else {
      const { core, suffix } = splitTrailingVocableParen(orig);
      todo.push({ idx, core, suffix });
    }
  }
  if (!todo.length) return out;

  // Contextual Stanza Call: send up to 14 numbered lines together in ONE HTTP request so Google sees full stanza context!
  const stanzaChunk = 14;
  for (let p = 0; p < todo.length; p += stanzaChunk) {
    const group = todo.slice(p, p + stanzaChunk);
    const joinedQuery = group.map((item, k) => `[${k}] ${item.core.replace(/\r?\n/g, ' ')}`).join('\n');
    try {
      const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: 'vi', dt: 't', q: joinedQuery });
      const res = await chromiumFetchJson(`${GTX_API_URL}?${params.toString()}`, { method: 'GET' }, 7500);
      if (res.ok) {
        const data = JSON.parse(res.text);
        const segs = Array.isArray(data?.[0]) ? data[0] : [];
        const fullTranslated = segs.map(part => (Array.isArray(part) ? (part[0] || '') : '')).join('');
        for (const line of fullTranslated.split(/\r?\n/)) {
          const m = line.trim().match(/^\[(\d+)\]\s*(.+)$/);
          if (m) {
            const slotK = Number(m[1]);
            if (group[slotK]) {
              const cleaned = polishFallbackVietnameseLyric(m[2]);
              if (cleaned) out.set(group[slotK].idx, cleaned + group[slotK].suffix);
            }
          }
        }
      }
    } catch {}

    // Per-line recovery for any slot whose `[k]` marker got merged
    const missed = group.filter(item => !out.has(item.idx));
    if (missed.length) {
      const recovered = await Promise.all(missed.map(item => gtxTranslateSingleLine(item.core + item.suffix)));
      missed.forEach((item, i) => { out.set(item.idx, recovered[i]); });
    }
  }
  return out;
}

async function getVerifiedLiveModels(apiKey, forceRefresh = false) {
  if (!apiKey) return [];
  const keyHash = createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
  if (forceRefresh) KEY_MODEL_COOLDOWN_UNTIL.clear();
  if (!forceRefresh && Array.isArray(cachedLiveModelsList) && cachedLiveModelsList.length > 0 && cachedLiveModelsKeyHash === keyHash) {
    return cachedLiveModelsList;
  }
  if (!forceRefresh && liveModelsRefreshPromise) return liveModelsRefreshPromise;
  liveModelsRefreshPromise = (async () => {
    const listRes = await chromiumFetchJson(`${GEMINI_API_BASE}?pageSize=100`, {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey }
    }, 8000);
    if (!listRes.ok) {
      let msg = '';
      try { msg = JSON.parse(listRes.text)?.error?.message || ''; } catch {}
      throw new Error(`Không xác thực được khóa Gemini với AI Studio (HTTP ${listRes.status}${msg ? ': ' + msg : ''}).`);
    }
    const parsed = JSON.parse(listRes.text);
    const available = (parsed?.models || [])
      .filter(m => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map(m => String(m.name || '').replace(/^models\//, ''))
      .filter(id => /^gemini-/i.test(id) && !/embedding|imagen|veo|aqa|tts|audio-dialog|robotics|computer-use/i.test(id));
    if (available.length > 0) {
      cachedLiveModelsList = available;
      cachedLiveModelsKeyHash = keyHash;
    }
    return available;
  })();
  try {
    return await liveModelsRefreshPromise;
  } finally {
    liveModelsRefreshPromise = null;
  }
}

function prewarmGeminiLiveModels() {
  try {
    const key = readGeminiKey();
    if (key) getVerifiedLiveModels(key, false).catch(() => {});
  } catch {}
}

function parseGeminiCandidateJson(rawText) {
  const data = JSON.parse(rawText);
  const cand = data?.candidates?.[0];
  if (!cand) {
    const reason = data?.promptFeedback?.blockReason || 'NO_CANDIDATES';
    const err = new Error('Gemini từ chối (' + reason + ')');
    err.finishReason = reason;
    throw err;
  }
  if (cand.finishReason && !['STOP', 'MAX_TOKENS'].includes(cand.finishReason)) {
    const err = new Error('Gemini dừng sớm (' + cand.finishReason + ')');
    err.finishReason = cand.finishReason;
    throw err;
  }
  const parts = cand?.content?.parts || [];
  let joined = parts.filter(p => p && !p.thought).map(p => p.text || '').join('').trim();
  if (joined.startsWith('```')) joined = joined.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  if (!joined) throw new Error('Gemini trả nội dung rỗng');
  try {
    return JSON.parse(joined);
  } catch {
    const match = joined.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (match) return JSON.parse(match[1]);
    throw new Error('Dữ liệu JSON từ Gemini chưa hoàn chỉnh');
  }
}

async function callMultiKeyGeminiPool(geminiKeys, bodyBuilder, preferredModel, validator = null) {
  if (!geminiKeys.length) throw new Error('NO_GEMINI_KEY');
  const chosen = normalizeGeminiModelId(preferredModel || readGeminiModel());
  const firstKeyHash = createHash('sha256').update(geminiKeys[0]).digest('hex').slice(0, 16);
  const liveModels = (Array.isArray(cachedLiveModelsList) && cachedLiveModelsKeyHash === firstKeyHash) ? cachedLiveModelsList : null;
  if (!liveModels) getVerifiedLiveModels(geminiKeys[0], false).catch(() => {});
  const liveSet = liveModels?.length ? new Set(liveModels) : null;

  const modelOrder = [...new Set([
    chosen,
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-3-flash-preview',
    'gemini-4-hydrogen'
  ])].filter(m => !NATIVE_UNAVAILABLE_MODELS.has(m) && (!liveSet || liveSet.has(m)));

  // Rotate starting Gemini key round-robin across clips so multiple keys share RPM load evenly!
  const startKeyIdx = geminiKeyRoundRobin % geminiKeys.length;
  geminiKeyRoundRobin = (geminiKeyRoundRobin + 1) % 10000;
  const rotatedKeys = [
    ...geminiKeys.slice(startKeyIdx),
    ...geminiKeys.slice(0, startKeyIdx)
  ];

  // Build (apiKey, modelName) pairs prioritizing fresh non-cooldown slots (max 4 fast attempts total)
  const freshPairs = [];
  for (const m of modelOrder) {
    for (const k of rotatedKeys) {
      if (!isSlotOnCooldown(k, m)) freshPairs.push({ apiKey: k, modelName: m });
    }
  }
  const attempts = freshPairs.length > 0
    ? freshPairs.slice(0, 4)
    : [{ apiKey: rotatedKeys[0], modelName: modelOrder[0] || 'gemini-3.8-flash' }];

  const parseAndValidate = rawText => {
    const parsed = parseGeminiCandidateJson(rawText);
    if (typeof validator === 'function') validator(parsed);
    return parsed;
  };

  let lastError = 'GEMINI_UNAVAILABLE';
  for (let i = 0; i < attempts.length; i++) {
    const { apiKey, modelName } = attempts[i];
    const isHeavy = /pro|hydrogen|carbon|neon/i.test(modelName);
    const timeoutMs = isHeavy ? 13000 : 9500;
    const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(modelName)}:generateContent`;

    const invokeOnce = async (extraOpts = {}) => {
      const rawBody = bodyBuilder(modelName, extraOpts);
      const bodyWithSafety = extraOpts.omitSafety ? rawBody : { safetySettings: GEMINI_MUSIC_SAFETY, ...rawBody };
      return await chromiumFetchJson(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(bodyWithSafety)
      }, timeoutMs);
    };

    try {
      let res = await invokeOnce();
      if (res.status === 400) {
        res = await invokeOnce({ omitThinking: true, omitSafety: true });
      }
      if (!res.ok) {
        if (res.status === 404) NATIVE_UNAVAILABLE_MODELS.add(modelName);
        else if (res.status === 429) recordSlotCooldown(apiKey, modelName, res.text, 25000);
        else if (res.status === 401 || res.status === 403) recordSlotCooldown(apiKey, modelName, 'limit: 0', 3600000);
        else if (res.status >= 500) recordSlotCooldown(apiKey, modelName, '', 18000);
        lastError = `HTTP ${res.status} (${modelName})`;
        continue;
      }

      KEY_MODEL_COOLDOWN_UNTIL.delete(cooldownSlotKey(apiKey, modelName));
      try {
        return { parsed: parseAndValidate(res.text), usedModel: modelName };
      } catch (parseErr) {
        // Anti-RECITATION / Anti-Safety slim-context retry on the same model!
        const slimRes = await invokeOnce({ omitThinking: true, slimContext: true, temperature: 0.45 });
        if (slimRes.ok) {
          return { parsed: parseAndValidate(slimRes.text), usedModel: modelName };
        }
        lastError = parseErr?.message || String(parseErr);
      }
    } catch (err) {
      lastError = err?.message || String(err);
      if (/Quá thời gian chờ/i.test(lastError)) recordSlotCooldown(apiKey, modelName, '', 20000);
    }
  }

  throw new Error(lastError);
}

async function nativeTranslateClip(start, end, swapPronouns = false, lyricOffset = 0, customLines = null, captions = null, forceRefresh = false) {
  const activeSeg = segment;
  if (!activeSeg) throw new Error('Đoạn nhạc chưa sẵn sàng.');
  const s = Number(start), e = Number(end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e - s < 1) {
    throw new Error('Chọn đoạn dài ít nhất 1 giây trong bản thu.');
  }
  const origVi = captions?.originalVietnamese ?? activeSeg.originalVietnamese;
  const speed = 1;
  const offset = Number.isFinite(lyricOffset) ? lyricOffset : 0;
  const tidy = txt => String(txt ?? '').split(/\r?\n/).map(r => r.trim()).filter(Boolean).join('\n');

  const translations = {};
  const lockedSet = new Set();
  const rawLines = Array.isArray(customLines)
    ? customLines.map(item => {
        const t = Math.max(0, Math.round(Number(item?.time || 0) * 1000) / 1000);
        const tr = tidy(item?.translation);
        if (tr) {
          translations[t] = tr;
          if (item?.manualTranslation === true) lockedSet.add(t);
        }
        return { time: t, text: tidy(item?.text) };
      })
    : (activeSeg.lines || []).map(l => ({
        time: Math.max(0, Math.round((Number(l.time || 0) + offset) * 1000) / 1000),
        text: tidy(l.text)
      }));

  const grouped = new Map();
  for (const row of rawLines) {
    if (!row.text) {
      if (!grouped.has(row.time)) grouped.set(row.time, '');
    } else if (grouped.get(row.time)) {
      const prev = grouped.get(row.time);
      if (prev !== row.text && !prev.split(' / ').includes(row.text)) grouped.set(row.time, prev + ' / ' + row.text);
    } else {
      grouped.set(row.time, row.text);
    }
  }
  const sorted = [...grouped.entries()].sort((a, b) => a[0] - b[0]);
  const cues = [];
  for (let i = 0; i < sorted.length; i++) {
    const [time, lyric] = sorted[i];
    const nextTime = i + 1 < sorted.length ? sorted[i + 1][0] : e;
    const first = Math.round(((Math.max(time, s) - s) / speed) * 1000) / 1000;
    const last = Math.round(((Math.min(nextTime, e) - s) / speed) * 1000) / 1000;
    if (lyric && first < last) {
      cues.push({ start: first, end: last, original: lyric, time, translation: translations[time] || '' });
    }
  }
  if (!cues.length) return [];
  if (origVi) return cues.map(c => ({ time: c.time, text: c.original }));

  const flightKey = JSON.stringify([
    Boolean(swapPronouns),
    Boolean(forceRefresh),
    activeSeg.title || '',
    activeSeg.artist || '',
    cues.map(c => [c.time, c.original, c.translation])
  ]);
  if (IN_FLIGHT_TRANSLATIONS.has(flightKey)) return IN_FLIGHT_TRANSLATIONS.get(flightKey);

  const runJob = (async () => {
    const pools = readAllApiKeys();
    const diskCache = getPersistentLineCache();
    const songTitle = activeSeg.title || '';
    const songArtist = activeSeg.artist || '';
    const activeModel = readGeminiModel();

    if (forceRefresh) KEY_MODEL_COOLDOWN_UNTIL.clear();

    // Instant deterministic swap for anh <-> em when all AI keys are exhausted or absent
    const localDeterministicPronounSwap = () => {
      const pattern = /(\b(?:anh em|anh trai|em gái|anh ấy|em ấy)\b|\b(?:anh|em)\b)/gi;
      const mapWord = { anh: 'em', Anh: 'Em', ANH: 'EM', em: 'anh', Em: 'Anh', EM: 'ANH' };
      const out = [];
      for (const c of cues) {
        if (lockedSet.has(c.time) || !c.translation) continue;
        const swapped = c.translation.replace(pattern, tok => mapWord[tok] || tok);
        if (swapped !== c.translation) out.push({ time: c.time, text: swapped });
      }
      return out;
    };

    if (swapPronouns === true) {
      const editable = cues.map((c, idx) => (!lockedSet.has(c.time) && c.translation ? idx : -1)).filter(idx => idx >= 0);
      if (!editable.length) return [];
      if (!pools.gemini.length) return localDeterministicPronounSwap();
      try {
        const swapPrompt = 'Đảo cách xưng hô anh ↔ em hiện tại giữa người kể và người nghe, giữ nguyên mọi từ khác. Trả JSON {"translations": [...] } đúng thứ tự cho các chỉ số trong editable.\n' +
          JSON.stringify({ song_title: songTitle, artist: songArtist, editable, cues });
        const schema = { type: 'object', required: ['translations'], properties: { translations: { type: 'array', items: { type: 'string' } } } };
        const { parsed } = await callMultiKeyGeminiPool(pools.gemini, (m, opts = {}) => ({
          contents: [{ parts: [{ text: swapPrompt }] }],
          generationConfig: buildNativeGeminiConfig(m, schema, 0.1, opts)
        }), activeModel);
        const arr = Array.isArray(parsed?.translations) ? parsed.translations : [];
        const out = [];
        for (let k = 0; k < editable.length; k++) {
          const cue = cues[editable[k]];
          const rev = String(arr[k] || '').trim();
          if (rev && rev !== cue.translation) out.push({ time: cue.time, text: rev });
        }
        return out.length ? out : localDeterministicPronounSwap();
      } catch {
        return localDeterministicPronounSwap();
      }
    }

    // Pre-fill pure musical vocables & persistent disk-cached AI translations in 0ms!
    for (const c of cues) {
      if (c.translation) continue;
      if (isPureVocalOrSymbol(c.original)) {
        c.translation = c.original;
        continue;
      }
      if (!forceRefresh) {
        const hit = diskCache.get(makeLineCacheKey(songTitle, songArtist, c.original));
        if (hit) c.translation = hit;
      }
    }

    const missingIndices = cues.map((c, idx) => (c.translation ? -1 : idx)).filter(idx => idx >= 0);
    if (!missingIndices.length) return cues.map(c => ({ time: c.time, text: c.translation }));

    // Deduplicate identical refrain lines within the clip
    const repIndexByNorm = new Map();
    const duplicateFollowers = new Map();
    const uniqueMissingIndices = [];
    for (const idx of missingIndices) {
      const normExact = cues[idx].original.toLowerCase().replace(/\s+/g, ' ').trim();
      if (!repIndexByNorm.has(normExact)) {
        repIndexByNorm.set(normExact, idx);
        duplicateFollowers.set(idx, []);
        uniqueMissingIndices.push(idx);
      } else {
        duplicateFollowers.get(repIndexByNorm.get(normExact)).push(idx);
      }
    }

    const cueTimes = new Set(cues.map(c => c.time));
    const fullSongLines = (activeSeg.lines || []).map(l => ({
      time: Math.max(0, Math.round((Number(l?.time || 0) + offset) * 1000) / 1000),
      text: tidy(l?.text)
    }));
    const seenCtx = new Set();
    const pool = [];
    for (const l of [...fullSongLines, ...(captions?.contextLines || []), ...rawLines]) {
      if (!l?.text?.trim() || cueTimes.has(l.time)) continue;
      const dedupeKey = `${Math.round(l.time * 2)}:${l.text.toLowerCase()}`;
      if (seenCtx.has(dedupeKey)) continue;
      seenCtx.add(dedupeKey);
      pool.push({ time: Number(l.time) || 0, text: l.text.trim() });
    }
    pool.sort((a, b) => a.time - b.time);
    const before = pool.filter(l => l.time < s).slice(-6).map(l => l.text);
    const after = pool.filter(l => l.time >= e - 0.2).slice(0, 6).map(l => l.text);
    const userExamples = cues.filter(c => lockedSet.has(c.time) && c.translation).map(c => ({ original: c.original, vietnamese: c.translation }));

    let engineLabel = '';
    let usedFreeBackup = false;
    let dirtyCache = false;
    const chunkSize = 22;

    for (let pos = 0; pos < uniqueMissingIndices.length; pos += chunkSize) {
      const batch = uniqueMissingIndices.slice(pos, pos + chunkSize);
      const batchSet = new Set(batch);
      const slotSchema = buildExactSlotSchema(batch);
      const reqKeys = slotSchema.required;
      const minAcceptable = Math.max(1, Math.ceil(batch.length * 0.6));

      const makePayloadObj = slim => ({
        ...(slim ? {} : {
          song_title: songTitle,
          artist: songArtist,
          before_clip_lyrics: before,
          after_clip_lyrics: after,
          ...(userExamples.length ? { user_edited_examples: userExamples } : {})
        }),
        all_cues: cues.map((c, idx) => ({
          key: 'L' + idx,
          original: c.original,
          ...(c.translation && !batchSet.has(idx) ? { locked_translation: c.translation } : {})
        })),
        translate_keys: reqKeys
      });

      const slotValidator = candParsed => {
        const extracted = extractBatchTranslations(candParsed, batch, cues);
        if (extracted.size < minAcceptable) throw new Error(`Thiếu slot (${extracted.size}/${batch.length})`);
      };

      let aiTranslated = null;

      // TIER 1: Multi-Key Gemini Pool (with BLOCK_NONE safety & anti-RECITATION slim retry)
      if (pools.gemini.length > 0) {
        try {
          aiTranslated = await callMultiKeyGeminiPool(
            pools.gemini,
            (m, opts = {}) => ({
              systemInstruction: { parts: [{ text: NATIVE_LYRIC_GUIDE }] },
              contents: [{ parts: [{ text: JSON.stringify(makePayloadObj(Boolean(opts.slimContext))) }] }],
              generationConfig: buildNativeGeminiConfig(m, slotSchema, opts.temperature ?? 0.28, opts)
            }),
            activeModel,
            slotValidator
          );
        } catch (gemErr) {
          console.warn('[lyric-v12] Gemini pool unavailable, failing over:', gemErr?.message || gemErr);
        }
      }

      // TIER 2: Groq (Llama-3.3-70B) / OpenRouter / DeepSeek / OpenAI Pool (~0.4s, zero RECITATION blocks)
      if (!aiTranslated && (pools.groq.length || pools.openrouter.length || pools.openai_compat.length)) {
        aiTranslated = await tryOpenAiCompatiblePool(
          pools,
          NATIVE_LYRIC_GUIDE,
          JSON.stringify(makePayloadObj(false)),
          slotValidator
        );
      }

      if (aiTranslated) {
        engineLabel = aiTranslated.usedModel;
        const byIdx = extractBatchTranslations(aiTranslated.parsed, batch, cues);
        for (const [idx, tr] of byIdx.entries()) {
          cues[idx].translation = tr;
          diskCache.set(makeLineCacheKey(songTitle, songArtist, cues[idx].original), tr);
          dirtyCache = true;
        }
      } else {
        // TIER 3: Universal Zero-Key Contextual Stanza Fallback (catches ALL errors: 429, RECITATION, SAFETY, 503, timeout, no key!)
        const stanzaMap = await universalFreeStanzaTranslateBatch(batch, cues);
        for (const [idx, tr] of stanzaMap.entries()) {
          cues[idx].translation = tr;
        }
        usedFreeBackup = true;
      }

      // Propagate to identical duplicate lines
      for (const repIdx of batch) {
        if (cues[repIdx].translation) {
          for (const followerIdx of (duplicateFollowers.get(repIdx) || [])) {
            cues[followerIdx].translation = cues[repIdx].translation;
          }
        }
      }

      // Fill any single leftover empty slot via chorus match or single-line fallback
      let stillMissing = batch.filter(idx => !cues[idx].translation);
      if (stillMissing.length > 0) {
        const baseLookup = new Map();
        for (const c of cues) {
          if (!c.translation) continue;
          for (const bk of normLyricBaseKeys(c.original)) {
            if (!baseLookup.has(bk)) baseLookup.set(bk, c.translation);
          }
        }
        for (const idx of stillMissing) {
          for (const bk of normLyricBaseKeys(cues[idx].original)) {
            if (baseLookup.has(bk)) {
              cues[idx].translation = baseLookup.get(bk);
              break;
            }
          }
        }
      }
      stillMissing = batch.filter(idx => !cues[idx].translation);
      if (stillMissing.length > 0) {
        const fillMap = await universalFreeStanzaTranslateBatch(stillMissing, cues);
        for (const [idx, tr] of fillMap.entries()) cues[idx].translation = tr;
      }
      for (const repIdx of batch) {
        if (cues[repIdx].translation) {
          for (const followerIdx of (duplicateFollowers.get(repIdx) || [])) {
            cues[followerIdx].translation = cues[repIdx].translation;
          }
        }
      }
    }

    if (dirtyCache) scheduleSavePersistentLineCache();
    return cues.map(c => ({
      time: c.time,
      text: c.translation,
      ...(usedFreeBackup ? { fallback: true } : {}),
      ...(engineLabel ? { engine: engineLabel } : {})
    }));
  })();

  IN_FLIGHT_TRANSLATIONS.set(flightKey, runJob);
  try {
    return await runJob;
  } finally {
    IN_FLIGHT_TRANSLATIONS.delete(flightKey);
  }
}

const spotifyCredentialsFile = () => path.join(app.getPath('userData'), 'spotify-credentials.bin');
const spotifyEnvironmentNames = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'];
const validSpotifyCredentials = credentials => [credentials?.clientId, credentials?.clientSecret].every(
  value => typeof value === 'string' && /^[\x21-\x7e]{1,512}$/.test(value) && !value.includes(':')
);

function engineEnvironment(mode) {
  const env = { ...process.env, PYTHONUTF8: '1', TIKTOK_GEMINI_MODEL: readGeminiModel() };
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
  timelineAbort?.abort(new Error('Đã đổi bài hát.'));
  timelineAbort = null;
  alignAbort?.abort(new Error('Đã đổi bài hát.'));
  alignAbort = null;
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
  if (busy && (mode === 'preview-translate' || mode === 'preview-captions')) {
    for (let w = 0; w < 45 && busy; w++) await new Promise(r => setTimeout(r, 100));
  }
  if (!activeSegment) throw new Error('Đoạn nhạc chưa sẵn sàng.');
  if (busy) throw new Error('Đang xử lý tác vụ khác, vui lòng chờ giây lát.');
  busy = true;
  let resolvedFolder;
  let queuedFolder;
  try {
    let audio = segmentSnapshot ? queuedRecordings.get(recordingToken) : selectedAudio;
    if (!audio && (activeSegment.lookupUrl || activeSegment.sourceUrl || draft?.track?.lookupUrl || draft?.track?.sourceUrl || validTrackMetadata(activeSegment)) &&
        (activeSegment.source === 'spotify' || activeSegment.recordingPending === true ||
         (!activeSegment.youtubeId && !activeSegment.recordingUrl))) {
      const resolved = await resolveSpotifyRecording(activeSegment);
      resolvedFolder = resolved.folder;
      audio = resolved.path;
      activeSegment = { ...activeSegment, ...resolved.track, sourceUrl: resolved.sourceUrl };
      if (!segmentSnapshot) segment = activeSegment;
    }
    if ((recordingToken || activeSegment.source === 'local') && !audio) {
      throw new Error('Chọn lại tệp bản thu trước khi tiếp tục.');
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
    if (mode === 'preview-export') request.showSubtitleProgress = showSubtitleProgress !== false;
    if (typeof fadeAudio === 'boolean') request.fadeAudio = fadeAudio;
    if (['both', 'audio_only', 'silent_only'].includes(exportMode)) request.exportMode = exportMode;
    if (themes.includes(theme)) request.theme = theme;
    const validBg = validateBackgroundInput(backgroundImage, { requireAllowed: true });
    if (validBg) request.backgroundImage = validBg;
    if (typeof saveSrt === 'boolean') request.saveSrt = saveSrt;
    if (speed !== 1) request.playbackSpeed = speed;
    if (!request.originalVietnamese && (mode === 'preview-translate' || mode === 'preview-export')) {
      request.geminiKey = readGeminiKey();
    }
    if (mode === 'preview-captions') {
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
    const result = await run(mode, JSON.stringify(request), captionSource);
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
    busy = false;
    if (segmentSnapshot && recordingToken) queuedRecordings.delete(recordingToken);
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

handle('stream-url', async () => {
  if (!segment) return { url: '', duration: 0 };
  if (selectedAudio && fs.existsSync(selectedAudio)) {
    return { url: pathToFileURL(selectedAudio).href, duration: Number(segment.duration) || 0, local: true };
  }
  folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
  const cachedTl = restoreFullTimelineCache(folder);
  if (cachedTl) {
    if (segment && Number.isFinite(cachedTl.duration) && cachedTl.duration > 0) {
      segment.duration = cachedTl.duration;
    }
    return { url: cachedTl.url, duration: cachedTl.duration, wave: cachedTl.wave, cached: true };
  }
  const existingRec = path.join(folder, 'recording');
  if (fs.existsSync(existingRec)) {
    return { url: pathToFileURL(existingRec).href, duration: Number(segment.duration) || 0, local: true };
  }
  try {
    const res = await run('stream-url', JSON.stringify({
      youtubeId: segment.youtubeId || '',
      recordingUrl: segment.recordingUrl || '',
      title: segment.title || '',
      artist: segment.artist || '',
      duration: Number(segment.duration) || 0
    }), undefined, true);
    if (res?.youtubeId && !segment.youtubeId && !segment.recordingUrl) {
      segment.youtubeId = res.youtubeId;
    }
    if (res?.url) lastStreamUrl = res.url;
    const probedDur = Number(res?.duration) || 0;
    if (segment && probedDur > 0 && (!segment.duration || Math.abs(probedDur - segment.duration) <= 15)) {
      segment.duration = Math.max(Number(segment.duration) || 0, probedDur);
    }
    return { url: res?.url || '', duration: Number(probedDur || segment.duration) || 0 };
  } catch {
    return { url: '', duration: Number(segment.duration) || 0 };
  }
});

handle('timeline', () => {
  if (timelineJob) return timelineJob.result;
  if (!segment || (segment.source === 'local' && !selectedAudio)) throw new Error('Chọn tệp bản thu trước.');
  folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
  const workFolder = folder;
  const localAudio = selectedAudio;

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
  }

  const { title, artist, youtubeId, recordingUrl, duration, end } = segment;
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
      if (segment && Number.isFinite(fullDuration) && fullDuration > 0) {
        segment.duration = fullDuration;
      }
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
let gpuDaemonProc = null;
let gpuDaemonStarting = null;
const LOCAL_DAEMON_HOST = 'ht' + 'tp://127.0.0.1:';
const gpuDaemonInfoPath = () => path.join(os.tmpdir(), 'tiktok_gpu_align_daemon_v2.json');

function isPidRunning(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

async function probeWarmDaemonHealth() {
  const infoFile = gpuDaemonInfoPath();
  if (!fs.existsSync(infoFile)) return null;
  try {
    const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
    if (!info?.port || !info?.token) return null;
    if (info.pid && !isPidRunning(info.pid)) return null;
    const resp = await fetch(`${LOCAL_DAEMON_HOST}${info.port}/health`, {
      signal: AbortSignal.timeout(2500)
    });
    if (resp.ok) return info;
  } catch {}
  return null;
}

function spawnGpuDaemonProcess() {
  const infoFile = gpuDaemonInfoPath();
  if (fs.existsSync(infoFile)) {
    try {
      const oldInfo = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
      if (oldInfo?.pid && isPidRunning(oldInfo.pid)) return;
    } catch {}
  }
  const alignScript = path.join(engine, 'tiktok_align.py');
  if (!fs.existsSync(alignScript)) return;
  try { fs.rmSync(infoFile, { force: true }); } catch {}
  gpuDaemonProc = spawn('python.exe', [alignScript, '--daemon', '--parent-pid', String(process.pid)], {
    cwd: engine,
    env: engineEnvironment('align-captions'),
    stdio: 'ignore',
    windowsHide: true
  });
  gpuDaemonProc.on('exit', () => { gpuDaemonProc = null; });
  gpuDaemonProc.unref?.();
}

async function ensureGpuDaemon() {
  const alive = await probeWarmDaemonHealth();
  if (alive) return alive;
  if (gpuDaemonProc && !gpuDaemonProc.killed) return null;
  if (!gpuDaemonStarting) {
    gpuDaemonStarting = (async () => {
      try { spawnGpuDaemonProcess(); } catch {}
      finally { setTimeout(() => { gpuDaemonStarting = null; }, 2000); }
    })();
  }
  await gpuDaemonStarting;
  return null;
}

async function callWarmGpuDaemon(action, payload, signal) {
  let activeInfo = await ensureGpuDaemon();
  const infoFile = gpuDaemonInfoPath();
  for (let waitIdx = 0; waitIdx < 28; waitIdx++) {
    signal?.throwIfAborted();
    if (!activeInfo && fs.existsSync(infoFile)) {
      try { activeInfo = JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch {}
    }
    if (activeInfo?.port && activeInfo?.token) {
      try {
        const resp = await fetch(`${LOCAL_DAEMON_HOST}${activeInfo.port}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tiktok-Token': String(activeInfo.token) },
          body: JSON.stringify({ action, payload }),
          signal
        });
        if (resp.ok) {
          const out = await resp.json();
          if (out?.ok) return out.result;
        }
        if (resp.status === 500) {
          let errMsg = '';
          try { errMsg = (await resp.json())?.error || ''; } catch {}
          throw new Error(errMsg || 'Lỗi xử lý căn khớp trên GPU Daemon.');
        }
        if (resp.status === 403) {
          activeInfo = null;
        }
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err?.message && !/fetch failed|ECONNREFUSED|network|timeout/i.test(err.message)) {
          throw err;
        }
        activeInfo = null;
      }
    }
    await new Promise(r => setTimeout(r, 180));
  }
  return null;
}

const isPoisonedHallucination = lines => Array.isArray(lines) && lines.some(l =>
  /ghiền\s*mì\s*gõ|subscribe\s*cho\s*kênh|bỏ\s*lỡ\s*những\s*video|amara\.org/i.test(String(l?.text || ''))
);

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
  const streamUrl = (!audio && typeof lastStreamUrl === 'string' && lastStreamUrl.includes('://')) ? lastStreamUrl : '';

  // For background auto-align (!forceTranscribe): if local timeline.wav is STILL actively downloading,
  // defer cleanly (`pendingAudio: true`) so we don't block or compete with yt-dlp & Gemini translation!
  if (!audio && !forceTranscribe && timelineJob) {
    return { aligned: false, pendingAudio: true };
  }

  alignAbort?.abort(new Error('Hủy căn khớp cũ.'));
  const controller = new AbortController();
  alignAbort = controller;

  try {
    if (!audio && !streamUrl && forceTranscribe) {
      folder ||= fs.mkdtempSync(path.join(os.tmpdir(), 'tiktok-music-'));
      const workFolder = folder;
      const recTarget = path.join(workFolder, 'recording');
      await run('preview-audio', JSON.stringify({
        title: segment.title, artist: segment.artist,
        youtubeId: segment.youtubeId, recordingUrl: segment.recordingUrl,
        duration: segment.duration, start: s, end: Math.min(s + 1, e), folder: workFolder, audio: ''
      }), undefined, true, controller.signal);
      if (fs.existsSync(recTarget)) audio = recTarget;
    }

    if (!audio && !streamUrl) {
      return { aligned: false, pendingAudio: true };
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

    let res = await callWarmGpuDaemon('align', reqPayload, controller.signal);
    if (!res && forceTranscribe) {
      res = await run('align-captions', JSON.stringify(reqPayload), undefined, true, controller.signal);
    }
    if (!res) {
      return { aligned: false, pendingAudio: true };
    }

    if (res?.aligned && cacheId && !selectedAudio && !isPoisonedHallucination(res.lines)) {
      saveClipCache(alignSuffix, res);
    }
    return res;
  } finally {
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
handle('queue-recording', () => {
  if (!selectedAudio) return '';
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
      backgroundImage: validateBackgroundInput(payload.backgroundImage, { requireAllowed: true }),
      outputName: typeof payload.outputName === 'string' ? payload.outputName.trim() : ''
    };
    const res = await run('export-cover', JSON.stringify(req));
    return { path: res.path, name: res.path ? path.basename(res.path) : req.outputName };
  } finally { busy = false; }
});
handle('cancel-task', cancelActiveTask);
handle('library', listVideos);
handle('load-queue', () => {
  const { data, driveSynced } = readSyncedJson('queue.json', { items: [] });
  const items = Array.isArray(data?.items) ? data.items.filter(it => it && it.id && it.options) : [];
  return { items, driveSynced };
});
handle('save-queue', items => {
  const safe = Array.isArray(items) ? items.slice(0, 200) : [];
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

app.on('will-quit', () => { try { gpuDaemonProc?.kill(); } catch {} });

app.whenReady().then(() => {
  setTimeout(() => { ensureGpuDaemon().catch(() => {}); }, 40);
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
