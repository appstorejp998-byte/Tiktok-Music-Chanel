const { app, safeStorage } = require('electron');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function createTranslator({ handle, writeCacheFile, getSegment, processClip }) {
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
    throw new Error('Hãy dán ít nhất 1 mã kết nối AI hợp lệ (Gemini AIza..., Groq gsk_..., hoặc OpenRouter sk-or-...).');
  }
  KEY_MODEL_COOLDOWN_UNTIL.clear();
  writeStoredKeysList(incoming);
  prewarmGeminiLiveModels();
  return buildKeySummary();
});
handle('append-gemini-key', value => {
  const incoming = parseKeyEntries(value);
  if (!incoming.length) {
    throw new Error('Hãy dán mã kết nối AI cần thêm vào ô bên trên trước.');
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

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const LEGACY_GEMINI_MODELS = {
  'gemini-3.8-flash': 'gemini-2.5-flash',
  'gemini-3.5-flash-lite': 'gemini-2.5-flash',
  'gemini-2.5-flash-lite': 'gemini-2.5-flash'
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
    throw new Error('Chưa lưu mã kết nối AI nào (vẫn dịch được qua chế độ dự phòng miễn phí, hoặc dán mã kết nối Gemini/Groq để dịch AI sâu hơn).');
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
  'Mục tiêu: dịch đúng ý theo ngữ cảnh, giữ sắc thái và hình ảnh ẩn dụ, đồng thời dùng tiếng Việt tự nhiên, giàu cảm xúc. Không tự thêm nội dung nếu câu còn mơ hồ.',
  '1. ĐỌC MẠCH BÀI HÁT & GIẢI MÃ THÀNH NGỮ / LỐI NÓI NGƯỢC (CẤM DỊCH TỪNG CHỮ):',
  '- Đọc ngữ cảnh bài hát để nắm cốt truyện và cảm xúc thật.',
  '- Dịch đúng nghĩa bóng thực tế của thành ngữ, cụm động từ (phrasal verbs), tiếng lóng và lối nói ngược tiếng Anh (VD: "the last thing you need" = điều tệ nhất em chẳng nên tìm đến, KHÔNG dịch "điều cuối cùng em cần"; "wear your heart out" = tự làm trái tim mình kiệt sức).',
  '- Giữ đúng chủ thể, đối tượng, phủ định và sắc thái. Không tự thêm tình tiết. Nếu chưa rõ đại từ hoặc cách hiểu, dùng câu trung tính thay vì đoán.',
  '- Giữ nguyên tên riêng, địa danh và tên nghệ sĩ. Tiếng đệm/âm hát có thể giữ nguyên, không ép thành câu văn.',
  '2. KHỚP ĐÚNG TỪNG KHÓA DÒNG 1-1 (TUYỆT ĐỐI KHÔNG BỎ SÓT HAY GỘP MẤT KHÓA):',
  '- Mỗi khóa `L0`, `L1`... trong `translate_keys` là một mốc phụ đề riêng biệt. Khi câu vắt qua 2 dòng, hãy chia vế dịch tự nhiên cho CẢ 2 khóa, tuyệt đối không gộp vào 1 khóa rồi bỏ trống khóa kia.',
  '3. VĂN PHONG TỰ NHIÊN & XƯNG HÔ NHẤT QUÁN:',
  '- CẤM hư từ dịch máy: "nói rằng", "tin rằng", "nghĩ rằng", "biết rằng", "một cách...", "những sự...".',
  '- Chọn cặp xưng hô chuẩn theo vai bài hát (ưu tiên anh–em / em–anh cho nhạc tình cảm) và giữ NHẤT QUÁN 100% toàn đoạn.',
  '- Không đặt dấu chấm "." ở cuối dòng (giữ "?", "!", "…" hoặc âm đệm "(ah-ah)" tự nhiên). Không thêm ngoặc giải thích.',
  'Trả về DUY NHẤT một đối tượng JSON chứa ĐẦY ĐỦ tất cả các khóa trong `translate_keys` (ví dụ {"L0": "...", "L1": "..."}), không để khóa nào rỗng.'
].join('\n');

const NATIVE_UNAVAILABLE_MODELS = new Set(['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-4-hydrogen', 'gemini-1.5-flash', 'gemini-1.5-pro']);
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
  out.untranslatedIndices = new Set(todo
    .filter(item => String(out.get(item.idx) || '').trim().toLocaleLowerCase() === item.core.trim().toLocaleLowerCase())
    .map(item => item.idx));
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
      throw new Error(`Không xác thực được mã kết nối Gemini với AI Studio (HTTP ${listRes.status}${msg ? ': ' + msg : ''}).`);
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
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gemini-2.0-flash',
    ...(liveModels || []).filter(m => /flash|pro/i.test(m))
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
    ? freshPairs.slice(0, Math.max(6, rotatedKeys.length * 3))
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
  const activeSeg = getSegment();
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
    const untranslatedIndices = new Set();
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
        for (const idx of stanzaMap.untranslatedIndices || []) untranslatedIndices.add(idx);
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
        for (const idx of fillMap.untranslatedIndices || []) untranslatedIndices.add(idx);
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
    return cues.map((c, idx) => ({
      time: c.time,
      text: c.translation,
      ...(usedFreeBackup ? { fallback: true } : {}),
      ...(untranslatedIndices.has(idx) ? { untranslated: true } : {}),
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

  return {
    readGeminiKey,
    readGeminiModel,
    prewarmGeminiLiveModels: typeof prewarmGeminiLiveModels === 'function' ? prewarmGeminiLiveModels : () => {},
    nativeTranslateClip: typeof nativeTranslateClip === 'function'
      ? nativeTranslateClip
      : (start, end, swapPronouns, lyricOffset, customLines, captions) =>
          processClip('preview-translate', start, end, {}, { swapPronouns, lyricOffset, customLines, captions })
  };
}

module.exports = { createTranslator };
