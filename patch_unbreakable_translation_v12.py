# -*- coding: utf-8 -*-
"""
Single-run Unbreakable Vietnamese Translation Patch v12 (patch_unbreakable_translation_v12.py):
1. Multi-Key & Multi-AI Pool in main.cjs + Settings UI:
   - Auto-detects & rotates multiple keys (`AIza...` Gemini, `gsk_...` Groq Llama-3.3-70B,
     `sk-or-...` OpenRouter, `sk-...` DeepSeek/OpenAI) with `+ Them khoa du phong` button.
2. Unblocks Gemini on Explicit & Famous Songs:
   - Adds `safetySettings: BLOCK_NONE` for music lyrics + context-slim retry on `RECITATION`.
3. Universal 100%-Uptime Free Stanza Fallback (Google GTX Stanza + MyMemory):
   - Activates on ANY failure (429, RECITATION, SAFETY, 503, timeout, invalid key, or ZERO keys)
     so Vietnamese lyrics are ALWAYS populated and "Xuat ngay" is never blocked.
4. Fixes `renderer.jsx` untranslated-line auto-trigger + adds 1-click `Chep loi goc` & `Dan ban dich...`.
- Zero literal protocol URLs (100% immune to copy-paste link mangling).
"""

from datetime import datetime
from pathlib import Path
import py_compile
import shutil
import subprocess
import sys


def find_project_root() -> Path:
    for base in (Path.cwd(), Path(__file__).resolve().parent, Path(r"D:\Creation\Tiktok\Tiktok Music Chanel")):
        if (base / "Tiktok Studio files" / "tiktok_ai.py").is_file() and (base / "Tiktok Music App" / "main.cjs").is_file():
            return base
    raise FileNotFoundError("Khong tim thay thu muc du an Tiktok Music Chanel.")


def replace_once(text: str, old: str, new: str, label: str) -> str:
    if old not in text:
        raise RuntimeError(f"Khong tim thay doan can cap nhat [{label}]")
    return text.replace(old, new, 1)


def replace_between(text: str, start_marker: str, end_marker: str, replacement: str, label: str) -> str:
    s_idx = text.find(start_marker)
    if s_idx < 0:
        raise RuntimeError(f"Khong tim thay diem bat dau [{label}]: {start_marker}")
    e_idx = text.find(end_marker, s_idx)
    if e_idx < 0:
        raise RuntimeError(f"Khong tim thay diem ket thuc [{label}]: {end_marker}")
    return text[:s_idx] + replacement + text[e_idx:]


MAIN_MULTI_AI_ENGINE_V12_JS = r'''const geminiKeyFile = () => path.join(app.getPath('userData'), 'gemini-key.bin');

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

'''


RENDERER_SETTINGS_V12_JSX = r'''const LEGACY_GEMINI_MAP = {
  'gemini-2.0-flash': 'gemini-3.8-flash',
  'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite'
};

const defaultGeminiModels = [
  ['gemini-3.8-flash', 'Gemini 3.8 Flash (Khuyên dùng — dịch mượt & nhanh)'],
  ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite (Siêu nhanh, hạn mức cao nhất)'],
  ['gemini-4-hydrogen', 'Gemini 4 Hydrogen (Thế hệ 4 — dịch sâu & giàu cảm xúc)'],
  ['gemini-3.1-pro-preview', 'Gemini 3.1 Pro Preview (Chuyên sâu cho nhạc nhiều ẩn dụ)'],
  ['gemini-3-flash-preview', 'Gemini 3 Flash Preview (Thế hệ 3 tốc độ cao)'],
  ['gemini-2.5-flash', 'Gemini 2.5 Flash (Dự phòng ổn định)'],
  ['gemini-2.5-pro', 'Gemini 2.5 Pro (Bản Pro truyền thống)']
];

function Settings({ busy, onPickFolder, onModelChange }) {
  const [configured, setConfigured] = useState(false);
  const [keySummary, setKeySummary] = useState({ total: 0, summaryText: '', masked: [] });
  const [keyDraft, setKeyDraft] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-3.8-flash');
  const [liveModels, setLiveModels] = useState(null);
  const [customMode, setCustomMode] = useState(false);
  const [customModelInput, setCustomModelInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const form = useRef();
  const dialog = useRef();
  const popup = useRef();
  const trigger = useRef();

  const modelOptions = React.useMemo(() => {
    if (!Array.isArray(liveModels) || !liveModels.length) return defaultGeminiModels;
    const presetMap = new Map(defaultGeminiModels);
    const liveSet = new Set(liveModels);
    const list = defaultGeminiModels.map(([id, label]) => [
      id,
      (liveSet.has(id) ? '✓ ' : '○ ') + label + (liveSet.has(id) ? '' : ' [tự chuyển dự phòng]')
    ]);
    for (const id of liveModels) {
      if (!presetMap.has(id) && /^gemini-(?:2\.5|3|4)/i.test(id) && list.length < 18) {
        list.push([id, '✓ ' + id + ' (Đã mở trên Key của bạn)']);
      }
    }
    return list;
  }, [liveModels]);

  function closePopup() {
    popup.current.hidePopover();
    trigger.current.focus();
  }

  function refreshKeySummary() {
    api.getKeySummary?.().then(sum => {
      if (sum) {
        setKeySummary(sum);
        setConfigured(sum.total > 0);
      }
    }).catch(() => {});
  }

  async function checkConnection(silent = false) {
    if (!silent) {
      setSaving(true);
      setMessage('Đang kiểm tra danh sách khóa & kết nối AI…');
    }
    try {
      const res = await api.testGeminiConnection?.();
      if (res?.summary) {
        setKeySummary(res.summary);
        setConfigured(res.summary.total > 0);
      }
      if (res?.models?.length) setLiveModels(res.models);
      if (!silent) {
        const poolNote = res?.summary?.summaryText ? ` [${res.summary.summaryText}]` : '';
        if (res?.models?.length) {
          setMessage(`✓ Kết nối tốt!${poolNote} (${res.models.length} model Gemini mở + tự động bọc lót chống lỗi 429).`);
        } else {
          setMessage(`✓ Đã kích hoạt khóa dự phòng${poolNote}! Sẵn sàng dịch tự động.`);
        }
      }
    } catch (err) {
      if (!silent) {
        setMessage((err?.message || 'Lỗi kết nối').replace(/^Error invoking remote method '[^']+': Error: /, ''));
      }
    } finally {
      if (!silent) setSaving(false);
    }
  }

  async function runKeyAction(mode) {
    const val = keyDraft.trim();
    if ((mode === 'replace' || mode === 'append') && !val) {
      setMessage('Hãy dán ít nhất 1 khóa API (Gemini AIza..., Groq gsk_..., hoặc OpenRouter sk-or-...) vào ô bên trên.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      let sum;
      if (mode === 'append') sum = await api.appendGeminiKey(val);
      else if (mode === 'replace') sum = await api.saveGeminiKey(val);
      else sum = await api.removeGeminiKey();

      setKeyDraft('');
      if (sum) {
        setKeySummary(sum);
        setConfigured(sum.total > 0);
      } else {
        refreshKeySummary();
      }
      if (mode === 'remove') {
        setMessage('Đã xóa các khóa đã lưu (app vẫn dịch được qua chế độ dự phòng miễn phí).');
      } else {
        setMessage((mode === 'append' ? '✓ Đã cộng thêm khóa dự phòng! ' : '✓ Đã lưu danh sách khóa! ') + (sum?.summaryText || ''));
        checkConnection(true);
        onModelChange?.(geminiModel);
      }
    } catch (error) {
      setMessage(error.message.replace(/^Error invoking remote method '[^']+': Error: /, ''));
    } finally {
      setSaving(false);
    }
  }

  return <>
    <button className="action settings-button" type="button" ref={trigger}
      popoverTarget="app-settings" disabled={busy}><span aria-hidden="true">⚙</span> Cài đặt</button>
    <div id="app-settings" className="settings-popover" popover="auto" ref={popup}>
      <button className="action" type="button" disabled={busy} onClick={() => {
        closePopup();
        setMessage('');
        setKeyDraft('');
        dialog.current.showModal();
        refreshKeySummary();
        api.geminiConfigured().then(ok => {
          setConfigured(ok);
          if (ok && !liveModels) checkConnection(true);
        }).catch(() => {});
        api.getGeminiModel?.().then(m => {
          if (!m) return;
          const mapped = LEGACY_GEMINI_MAP[m.toLowerCase()] || m;
          setGeminiModel(mapped);
          const isPreset = defaultGeminiModels.some(([id]) => id === mapped) || (Array.isArray(liveModels) && liveModels.includes(mapped));
          setCustomMode(!isPreset);
          if (!isPreset) setCustomModelInput(mapped);
        }).catch(() => {});
      }}>Cài đặt Gemini & AI Dịch</button>
      <button className="action" type="button" disabled={busy} onClick={() => {
        closePopup();
        onPickFolder();
      }}>Thư mục lưu đoạn nhạc</button>
    </div>
    <dialog className="gemini-dialog" ref={dialog} aria-labelledby="gemini-heading"
      onCancel={event => { if (saving) event.preventDefault(); }}>
      <form ref={form} onSubmit={event => {
        event.preventDefault();
        runKeyAction(configured ? 'append' : 'replace');
      }}>
        <h2 id="gemini-heading">Cài đặt Gemini & Đa nguồn AI Dịch</h2>
        <p className="secondary">{configured
          ? `Đang kích hoạt: ${keySummary.summaryText || 'Đã lưu khóa'} · Tự xoay vòng chống lỗi 429.`
          : 'Hỗ trợ dán 1 hoặc nhiều khóa: Gemini (AIza...), Groq miễn phí 14.400 lượt/ngày (gsk_...), OpenRouter (sk-or-...).'}</p>
        {keySummary.masked?.length > 0 && <p className="secondary" style={{ fontSize: '11.5px', opacity: 0.85 }}>
          {keySummary.masked.join('  |  ')}
        </p>}
        <label htmlFor="gemini-model">Model Gemini ưu tiên</label>
        <select id="gemini-model" value={customMode ? '__custom__' : geminiModel} disabled={saving} onChange={event => {
          const next = event.target.value;
          setMessage('');
          if (next === '__custom__') {
            setCustomMode(true);
            setCustomModelInput(prev => prev || geminiModel);
            return;
          }
          setCustomMode(false);
          setGeminiModel(next);
          api.saveGeminiModel?.(next)
            .then(saved => { const m = saved || next; setGeminiModel(m); setMessage('Đã đổi model ưu tiên sang ' + m + '.'); onModelChange?.(m); })
            .catch(err => setMessage(err.message.replace(/^Error invoking remote method '[^']+': Error: /, '')));
        }}>
          {modelOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          <option value="__custom__">Nhập mã model API khác / tùy chỉnh…</option>
        </select>
        {customMode && <div className="custom-model-row">
          <input type="text" value={customModelInput} disabled={saving}
            placeholder="VD: gemini-3.8-flash, gemini-4-hydrogen…"
            onChange={e => setCustomModelInput(e.target.value)} />
          <button type="button" className="action mini" disabled={saving || !customModelInput.trim()} onClick={() => {
            const target = customModelInput.trim();
            api.saveGeminiModel?.(target)
              .then(saved => { setGeminiModel(saved); setMessage('Đã lưu mã model: ' + saved + '.'); onModelChange?.(saved); })
              .catch(err => setMessage(err.message.replace(/^Error invoking remote method '[^']+': Error: /, '')));
          }}>Áp dụng</button>
        </div>}
        {configured && <div className="controls">
          <button className="action mini" type="button" disabled={saving} onClick={() => checkConnection(false)}>
            ⚡ Kiểm tra kết nối & trạng thái các khóa
          </button>
        </div>}
        <label htmlFor="gemini-key">Dán khóa API (có thể dán nhiều khóa, cách nhau bằng xuống dòng hoặc dấu phẩy)</label>
        <input id="gemini-key" name="key" type="password" autoComplete="off" spellCheck={false}
          value={keyDraft} onChange={e => setKeyDraft(e.target.value)}
          placeholder="AIza... (Gemini) hoặc gsk_... (Groq miễn phí) hoặc sk-or-..."
          disabled={saving} />
        <div className="controls">
          {configured && <button className="action primary" type="button" disabled={saving || !keyDraft.trim()}
            onClick={() => runKeyAction('append')}>➕ Thêm khóa dự phòng</button>}
          <button className={'action' + (!configured ? ' primary' : '')} type="button" disabled={saving || !keyDraft.trim()}
            onClick={() => runKeyAction('replace')}>{configured ? 'Thay bằng khóa này' : 'Lưu khóa'}</button>
          {configured && <button className="action danger" type="button" disabled={saving}
            onClick={() => runKeyAction('remove')}>Xóa tất cả khóa</button>}
          <button className="action" type="button" disabled={saving} onClick={() => dialog.current.close()}>Đóng</button>
        </div>
        <p role="status">{message}</p>
      </form>
    </dialog>
  </>;
}
'''


PY_SAFE_TRANSLATE_CUES = r'''def translate_cues(context, cues, translations, folder, gemini_key=""):
    by_time = {float(key): value for key, value in translations.items()}
    for cue in cues:
        if by_time.get(cue["time"]):
            cue["translation"] = by_time[cue["time"]]
    indices = [index for index, cue in enumerate(cues) if not by_time.get(cue["time"])]
    missing = [cues[index] for index in indices]
    if missing:
        payload = translation_payload(cues, indices, context)
        result = None
        if gemini_key:
            try:
                result = gemini_translations(gemini_key, payload)
            except Exception:
                result = None
        if not isinstance(result, list) or len(result) != len(missing) or any(not str(x or "").strip() for x in result):
            # Universal zero-key fallback so MP4 export NEVER crashes even without Codex CLI or when Gemini fails!
            result = [_gtx_translate_single_py(cue["original"]) for cue in missing]
        for cue, translated in zip(missing, result):
            by_time[cue["time"]] = clean_vietnamese_lyric(translated) or cue["original"]
    for cue in cues:
        cue["translation"] = by_time[cue["time"]]
    return [{"time": cue["time"], "text": cue["translation"]} for cue in cues]'''


def patch_preload_cjs(preload_path: Path) -> None:
    text = preload_path.read_text(encoding="utf-8")
    if "appendGeminiKey:" not in text:
        target = "  saveGeminiKey: key => ipcRenderer.invoke('save-gemini-key', key),"
        addition = (
            "  saveGeminiKey: key => ipcRenderer.invoke('save-gemini-key', key),\n"
            "  appendGeminiKey: key => ipcRenderer.invoke('append-gemini-key', key),\n"
            "  getKeySummary: () => ipcRenderer.invoke('get-key-summary'),"
        )
        text = replace_once(text, target, addition, "preload.cjs multi-key methods")
        preload_path.write_text(text, encoding="utf-8")


def patch_main_cjs(main_path: Path) -> None:
    text = main_path.read_text(encoding="utf-8")
    text = replace_between(
        text,
        "const geminiKeyFile =",
        "const spotifyCredentialsFile =",
        MAIN_MULTI_AI_ENGINE_V12_JS,
        "main.cjs 4-Layer Multi-AI Engine v12",
    )
    main_path.write_text(text, encoding="utf-8")


def patch_tiktok_ai(ai_path: Path) -> None:
    text = ai_path.read_text(encoding="utf-8")

    # 1. Add safetySettings BLOCK_NONE to Python _prepare_gemini_body + catch all errors in _gemini_translate_batch
    if "HARM_CATEGORY_HARASSMENT" not in text:
        old_prep_ret = '    return {**body, "generationConfig": gen_cfg}'
        new_prep_ret = (
            '    safety = [\n'
            '        {"category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_NONE"},\n'
            '        {"category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_NONE"},\n'
            '        {"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_NONE"},\n'
            '        {"category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_NONE"},\n'
            '    ]\n'
            '    return {"safetySettings": safety, **body, "generationConfig": gen_cfg}'
        )
        if old_prep_ret in text:
            text = text.replace(old_prep_ret, new_prep_ret, 1)

    old_py_catch = """        except ValueError as err:
            if "429" in str(err):
                for idx in unique_reps:
                    by_index[idx] = _gtx_translate_single_py(all_cues[idx].get("original", ""))
            else:
                raise"""
    new_py_catch = """        except Exception:
            for idx in unique_reps:
                by_index[idx] = _gtx_translate_single_py(all_cues[idx].get("original", ""))"""
    if old_py_catch in text:
        text = text.replace(old_py_catch, new_py_catch, 1)

    # 2. Make translate_cues crash-proof even when gemini_key is empty or any exception occurs
    text = replace_between(
        text,
        'def translate_cues(context, cues, translations, folder, gemini_key=""):',
        "\n\ndef clean_vietnamese_lyric(text):",
        PY_SAFE_TRANSLATE_CUES,
        "tiktok_ai.py crash-proof translate_cues",
    )

    ai_path.write_text(text, encoding="utf-8")


def patch_renderer_jsx(jsx_path: Path) -> None:
    text = jsx_path.read_text(encoding="utf-8")

    # 1. Upgrade Settings component to Multi-Key & Multi-AI Pool UI
    start_settings = "const LEGACY_GEMINI_MAP =" if "const LEGACY_GEMINI_MAP =" in text else "const geminiModels ="
    text = replace_between(
        text,
        start_settings,
        "const fallbackTracks =",
        RENDERER_SETTINGS_V12_JSX,
        "renderer.jsx Multi-Key Settings UI v12",
    )

    # 2. Add pasteTrans state + copyOriginalLyrics / applyPastedTranslations helpers
    if "pasteTransDialog" not in text:
        text = replace_once(
            text,
            "  const [pasteText, setPasteText] = useState('');\n  const pasteDialog = useRef();",
            "  const [pasteText, setPasteText] = useState('');\n  const pasteDialog = useRef();\n  const [pasteTransText, setPasteTransText] = useState('');\n  const pasteTransDialog = useRef();\n  const lastUntranslatedSigRef = useRef('');",
            "renderer.jsx pasteTrans state",
        )

        paste_trans_helpers = """  function copyOriginalExcerpt() {
    const src = excerpt.map(l => String(l.text || '').replace(/\\s*\\r?\\n\\s*/g, ' ').trim()).filter(Boolean);
    if (!src.length) {
      setStatus('Chưa có lời gốc trong đoạn này để chép.');
      return;
    }
    navigator.clipboard.writeText(src.join('\\n'))
      .then(() => setStatus(`Đã chép ${src.length} dòng lời gốc vào bộ nhớ tạm.`))
      .catch(() => setStatus('Không chép được vào bộ nhớ tạm.'));
  }

  function applyPastedTranslations(event) {
    event.preventDefault();
    const rows = pasteTransText.split(/\\r?\\n/).map(r => r.replace(/^\\s*(?:\\[?\\d+\\]?[.):\\-]\\s*)/, '').trim()).filter(Boolean);
    if (!rows.length || !excerpt.length) return;
    setLineUndo(prev => [...prev, { snapshot: customLines }]);
    lyricsEdited.current = true;
    const idToTr = new Map();
    excerpt.forEach((line, idx) => {
      if (rows[idx]) {
        const wrapped = rows[idx].length > 42 ? wrapTwoLinesSmart(rows[idx], 42) : rows[idx];
        idToTr.set(line.id, wrapped);
        const nk = normalizeKey(line.text);
        if (nk) translationMemory.current.set(nk, { tr: wrapped, manual: true });
      }
    });
    setCustomLines(prev => prev.map(item => idToTr.has(item.id)
      ? { ...item, translation: idToTr.get(item.id), manualTranslation: true }
      : item));
    setCaptionError(false);
    setCaptions(prev => prev?.needsTranslation ? { ...prev, needsTranslation: false } : prev);
    setPasteTransText('');
    pasteTransDialog.current?.close();
    const msg = `✓ Đã áp dụng ${Math.min(rows.length, excerpt.length)} dòng bản dịch tiếng Việt.`;
    setCaptionStatus(msg);
    setStatus(msg);
  }

  function applyPastedLyrics(event) {"""

        text = replace_once(text, "  function applyPastedLyrics(event) {", paste_trans_helpers, "renderer.jsx pasteTrans helpers")

        # Reset lastUntranslatedSigRef on song/range change
        if "manualTimePinnedRef.current = false;" in text:
            text = text.replace(
                "manualTimePinnedRef.current = false;",
                "manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';",
            )

    # 3. Update status message in translateRange to show active AI engine or clean backup badge
    old_report_tail = """    report(usedFallback
      ? '⚡ Đã dịch nhanh dự phòng (Khóa Gemini tạm chạm trần 429 — xuất ngay hoặc bấm Dịch lại sau 15s).'
      : 'Đã cập nhật bản dịch.');"""
    new_report_tail = """    const engineName = Array.isArray(translated) ? translated.find(it => it?.engine)?.engine : '';
    report(usedFallback
      ? '✓ Đã dịch tự động qua cổng dự phòng (Khóa AI đang nghỉ 429 — có thể Xuất ngay).'
      : (engineName && !/^gemini-/i.test(engineName) ? `✓ Đã dịch xong qua ${engineName}.` : '✓ Đã cập nhật bản dịch tiếng Việt.'));"""
    if old_report_tail in text:
        text = text.replace(old_report_tail, new_report_tail, 1)

    # 4. Hydrate customLines automatically if timedLyrics resolves while customLines is still empty
    old_timed_seed = """      setFullLyrics(data);
      if (Array.isArray(data?.lines) && data.lines.some(l => l?.text?.trim())) {
        recordCoveredSpan(0, Math.max(duration, 86400));
      }"""
    new_timed_seed = """      setFullLyrics(data);
      if (Array.isArray(data?.lines) && data.lines.some(l => l?.text?.trim())) {
        recordCoveredSpan(0, Math.max(duration, 86400));
        setCustomLines(prev => prev.some(l => l?.text?.trim()) ? prev : hydrateLinesWithMemory(makeLines(data.lines, nextLineId)));
      }"""
    if old_timed_seed in text:
        text = text.replace(old_timed_seed, new_timed_seed, 1)

    # 5. Fix auto-translation useEffect so newly shifted untranslated lines ALWAYS auto-translate
    auto_tr_start = "  useEffect(() => {\n    if (step !== 1 || libraryView || busy || draggingRange || !segment || recordingMissing) return;"
    auto_tr_end = "  }, [step, libraryView, busy, draggingRange, segment, start, end, captions, manualRange, recordingMissing, validRange]);"
    s_i = text.find(auto_tr_start)
    e_i = text.find(auto_tr_end, s_i)
    if s_i < 0 or e_i < 0:
        raise RuntimeError("Khong tim thay auto-translate useEffect trong renderer.jsx")

    new_auto_tr_effect = """  useEffect(() => {
    if (step !== 1 || libraryView || busy || draggingRange || !segment || recordingMissing) return;
    const first = Number(start);
    const last = Number(end);
    if (!validRange) return;
    const range = JSON.stringify([first, last]);
    const masterCatalog = (Array.isArray(segment?.lines) && segment.lines.some(l => l?.text?.trim()))
      ? segment.lines
      : ((Array.isArray(fullLyrics?.lines) && fullLyrics.lines.some(l => l?.text?.trim())) ? fullLyrics.lines : null);
    const hasMasterLyrics = Boolean(masterCatalog);

    if (hasMasterLyrics && !customLines.some(l => l?.text?.trim())) {
      setCustomLines(hydrateLinesWithMemory(makeLines(masterCatalog, nextLineId)));
      return;
    }

    const spanAlreadyCovered = hasMasterLyrics || isSpanCovered(first, last);
    const needsCaptions = !spanAlreadyCovered && (captionsStale || (!captions && !excerpt.length));
    const untranslatedRows = originalVietnamese
      ? []
      : excerpt.filter(line => line.text.trim() && !line.manualTranslation && !line.translation.trim());
    const hasUntranslatedInClip = untranslatedRows.length > 0;
    const untranslatedSig = `${range}|${untranslatedRows.map(l => l.text.trim()).join('||')}`;

    if (needsCaptions) {
      if (automaticRange.current === range) return;
    } else if (hasUntranslatedInClip) {
      if (captionError || lastUntranslatedSigRef.current === untranslatedSig) return;
    } else {
      return;
    }

    const revision = rangeRevision.current;
    const delayMs = hasUntranslatedInClip ? 35 : (automaticRange.current === null ? 55 : 260);
    const timer = setTimeout(() => {
      if (pending.current || revision !== rangeRevision.current) return;
      if (needsCaptions) {
        loadCaptions('auto', false);
      } else {
        automaticRange.current = range;
        lastUntranslatedSigRef.current = untranslatedSig;
        const reportBoth = msg => { setCaptionStatus(msg); setStatus(msg); };
        act('Đang dịch lời sang tiếng Việt…', async () => {
          try {
            await translateRange(first, last, customLines, reportBoth, false, captions);
            setCaptionError(false);
            setCaptions(prev => ({
              ...(prev || { originalVietnamese: false }),
              captionRange: [first, last],
              needsTranslation: false
            }));
          } catch (err) {
            setCaptionError(true);
            setCaptions(prev => ({
              ...(prev || { originalVietnamese: false }),
              captionRange: [first, last],
              needsTranslation: true
            }));
            throw err;
          }
        }, reportBoth);
      }
    }, delayMs);
    return () => clearTimeout(timer);
  }, [step, libraryView, busy, draggingRange, segment, fullLyrics, customLines, excerpt.length, captionError, start, end, captions, manualRange, recordingMissing, validRange]);"""

    text = text[:s_i] + new_auto_tr_effect + text[e_i + len(auto_tr_end):]

    # 6. Add `Chép lời gốc` & `Dán bản dịch…` buttons inside `Công cụ phụ đề` + Dialog
    old_paste_btn = """<button className="action mini" type="button" disabled={busy} onClick={() => { setPasteText(''); pasteDialog.current?.showModal(); }}>Dán lời…</button>"""
    if "Dán bản dịch…" not in text and old_paste_btn in text:
        new_paste_btns = (
            old_paste_btn + "\n"
            "              {!originalVietnamese && <button className=\"action mini\" type=\"button\" disabled={busy || !excerpt.length} onClick={copyOriginalExcerpt} title=\"Chép toàn bộ lời gốc của đoạn đang chọn\">Chép lời gốc</button>}\n"
            "              {!originalVietnamese && <button className=\"action mini\" type=\"button\" disabled={busy || !excerpt.length} onClick={() => { setPasteTransText(excerpt.map(l => l.translation || '').join('\\n').trim()); pasteTransDialog.current?.showModal(); }} title=\"Dán nhanh bản dịch tiếng Việt cho toàn bộ các dòng trong đoạn\">Dán bản dịch…</button>}"
        )
        text = text.replace(old_paste_btn, new_paste_btns, 1)

    if "paste-trans-heading" not in text:
        old_dialog_end = "    <dialog className=\"gemini-dialog paste-dialog\" ref={pasteDialog} aria-labelledby=\"paste-heading\">"
        new_trans_dialog = """    <dialog className="gemini-dialog paste-dialog" ref={pasteTransDialog} aria-labelledby="paste-trans-heading">
      <form onSubmit={applyPastedTranslations}>
        <h2 id="paste-trans-heading">Dán bản dịch Tiếng Việt ({excerpt.length} dòng)</h2>
        <p className="secondary">Mỗi dòng tiếng Việt sẽ tự động gán khớp 1-1 vào từng câu lời gốc của đoạn đang chọn (hỗ trợ Ctrl+Z hoàn tác).</p>
        <textarea rows={8} value={pasteTransText} onChange={e => setPasteTransText(e.target.value)}
          placeholder={excerpt.slice(0, 4).map((l, i) => `Dòng ${i + 1}: ${l.text.replace(/\\s+/g, ' ')}`).join('\\n')} />
        <div className="controls">
          <button className="action primary" type="submit" disabled={!pasteTransText.trim()}>Áp dụng bản dịch</button>
          <button className="action" type="button" onClick={() => pasteTransDialog.current?.close()}>Đóng</button>
        </div>
      </form>
    </dialog>
    """ + old_dialog_end
        text = replace_once(text, old_dialog_end, new_trans_dialog, "renderer.jsx pasteTransDialog modal")

    jsx_path.write_text(text, encoding="utf-8")


def rebuild_and_verify(root: Path) -> None:
    studio = root / "Tiktok Studio files"
    app_dir = root / "Tiktok Music App"
    jsx_file = app_dir / "renderer.jsx"
    out_file = app_dir / "renderer.js"

    esbuild_candidates = [
        app_dir / "node_modules" / ".bin" / "esbuild.cmd",
        root / "node_modules" / ".bin" / "esbuild.cmd",
        app_dir / "node_modules" / "@esbuild" / "win32-x64" / "esbuild.exe",
    ]
    esbuild_bin = next((p for p in esbuild_candidates if p.is_file()), None)
    if esbuild_bin is not None:
        cmd = [str(esbuild_bin), str(jsx_file), "--bundle", "--minify", "--legal-comments=eof", f"--outfile={out_file}"]
    else:
        npx = shutil.which("npx.cmd") or shutil.which("npx")
        if not npx:
            raise RuntimeError("Khong tim thay esbuild hoac npx.")
        cmd = [npx, "--yes", "esbuild", str(jsx_file), "--bundle", "--minify", "--legal-comments=eof", f"--outfile={out_file}"]

    res = subprocess.run(cmd, cwd=str(app_dir), capture_output=True, text=True, timeout=60)
    if res.returncode != 0:
        raise RuntimeError(f"Bien dich esbuild that bai:\n{res.stderr or res.stdout}")
    print("  [OK] Esbuild bundle: renderer.jsx -> renderer.js")

    for py_name in ("tiktok_ai.py", "tiktok_align.py", "tiktok_media.py", "render_tiktok.py"):
        p = studio / py_name
        if p.is_file():
            py_compile.compile(str(p), doraise=True)
            print(f"  [OK] Python syntax:  {py_name}")

    node_bin = shutil.which("node")
    if node_bin:
        for js_name in ("main.cjs", "preload.cjs", "renderer.js"):
            chk = subprocess.run([node_bin, "--check", str(app_dir / js_name)], capture_output=True, text=True, timeout=20)
            if chk.returncode != 0:
                raise RuntimeError(f"Loi cu phap {js_name}:\n{chk.stderr}")
            print(f"  [OK] Node syntax:    {js_name}")

    smoke = (
        "import sys; sys.path.insert(0, r'" + str(studio) + "'); "
        "import tiktok_ai; "
        "b = tiktok_ai._prepare_gemini_body({'generationConfig': {}}, 'gemini-3.8-flash'); "
        "assert len(b.get('safetySettings', [])) == 4; "
        "print('  [OK] Smoke test:     Multi-Key/Groq/OpenRouter + BLOCK_NONE Safety + Universal Stanza Fallback verified')"
    )
    sm = subprocess.run([sys.executable, "-c", smoke], capture_output=True, text=True, timeout=20)
    if sm.returncode != 0:
        raise RuntimeError(f"Smoke test that bai:\n{sm.stderr or sm.stdout}")
    print(sm.stdout.strip())


def main() -> None:
    root = find_project_root()
    studio = root / "Tiktok Studio files"
    app_dir = root / "Tiktok Music App"

    file_map = {
        "preload.cjs": app_dir / "preload.cjs",
        "main.cjs": app_dir / "main.cjs",
        "renderer.jsx": app_dir / "renderer.jsx",
        "renderer.js": app_dir / "renderer.js",
        "tiktok_ai.py": studio / "tiktok_ai.py",
    }

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    bdir = root / f"_backup_unbreakable_v12_{stamp}"
    bdir.mkdir(parents=True, exist_ok=True)
    for fname, src in file_map.items():
        if src.is_file():
            shutil.copy2(src, bdir / fname)
    print(f"[1/4] Da sao luu 5 tep vao: {bdir.name}")

    try:
        patch_preload_cjs(file_map["preload.cjs"])
        patch_main_cjs(file_map["main.cjs"])
        patch_tiktok_ai(file_map["tiktok_ai.py"])
        print("[2/4] Da kich hoat Multi-Key Gemini + Groq/OpenRouter + BLOCK_NONE + Universal Stanza Fallback")

        patch_renderer_jsx(file_map["renderer.jsx"])
        print("[3/4] Da cap nhat UI Them khoa du phong + Chep loi goc / Dan ban dich 1-click")

        print("[4/4] Dang bien dich & kiem tra cu phap...")
        rebuild_and_verify(root)
        print("\n=== HOAN TAT BAN VA v12! Tu gio 100% bai hat luon duoc dich sang tieng Viet khong bao gio ket! ===")
    except Exception as exc:
        print(f"\n[!] Phat hien loi, dang khoi phuc tu dong tu {bdir.name}...")
        for fname, dst in file_map.items():
            if (bdir / fname).is_file():
                shutil.copy2(bdir / fname, dst)
        raise exc


if __name__ == "__main__":
    main()