import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

export const fallbackTracks = [
  ['Take Care of You', 'Adina Thembi'],
  ['Risk It All', 'Alex Brown'],
  ['Starboy', 'The Weeknd'],
  ['Girl Band', 'Bonum Vol'],
  ['The Ophelia', 'Composed Excels'],
  ['Yellow', 'Coldplay'],
  ['Dreams', 'Fleetwood Mac'],
  ['Fast Car', 'Tracy Chapman'],
  ['Linger', 'The Cranberries'],
  ['The Scientist', 'Coldplay'],
  ['Sweet Dreams (Are Made of This)', 'Eurythmics'],
  ['Everywhere', 'Fleetwood Mac'],
  ['Beautiful Day', 'U2'],
  ['Wicked Game', 'Chris Isaak'],
  ['Iris', 'The Goo Goo Dolls'],
  ['Torn', 'Natalie Imbruglia'],
  ['No Surprises', 'Radiohead']
].map(([title, artist], index) => ({ title, artist, cover: index < 5 ? 'cover-' + (index + 1) + '.webp' : undefined }));

export const platformLabels = {
  itunes: 'iTunes', youtube: 'YouTube', spotify: 'Spotify', soundcloud: 'SoundCloud', billboard: 'Billboard', tiktok: 'TikTok'
};
export const discoverySources = ['itunes', 'spotify', 'billboard'];
export const discoveryPreviewCount = 25;

export function cleanSongTitle(title, artist = '') {
  let text = String(title || '').trim();
  const noiseRe = /\s*(?:[\[(][^\])]*(?:lyrics?|vietsub|viet\s*sub|sub|pinyin|karaoke|engsub|official|audio|visualizer|music\s*video|mv|hd|4k|hq|remastered|slowed|sped\s*up|tiktok)[^\])]*[\])]|(?:\s+[|–—-]\s+)(?:official\s+)?(?:lyrics?(?:\s*(?:&|\+|and)\s*vietsub)?|vietsub(?:\s*(?:&|\+|and)\s*lyrics?)?|audio|visualizer|music\s*video|mv|video|hd|4k))\s*$/i;
  while (noiseRe.test(text)) text = text.replace(noiseRe, '').trim();
  if (artist && text.includes(' - ')) {
    const idx = text.indexOf(' - ');
    const left = text.slice(0, idx).trim();
    const right = text.slice(idx + 3).trim();
    const artistLower = String(artist).trim().toLowerCase();
    const primaryLower = artistLower.split(',')[0].trim();
    if (left.toLowerCase() === artistLower || left.toLowerCase() === primaryLower) text = right;
    else if (right.toLowerCase() === artistLower || right.toLowerCase() === primaryLower) text = left;
  }
  return text || String(title || '').trim();
}
export function makeTikTokCaption(title, artist) {
  const shortTitle = cleanSongTitle(title, artist);
  const clean = value => (value || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, c => c === 'đ' ? 'd' : 'D').replace(/[^\p{L}\p{N}]/gu, '');
  const tags = [...new Set([clean(shortTitle), clean(artist), 'nhac'].filter(Boolean))];
  return [ [shortTitle, artist].filter(Boolean).join(' - '), tags.map(tag => '#' + tag).join(' ') ].filter(Boolean).join('\n');
}
export const steps = ['Tìm bài hát', 'Chỉnh sửa video', 'Xuất video'];
export const themes = [
  ['classic', 'Cổ điển'],
  ['retro_purple', 'Tím hoài niệm'],
  ['midnight_neon', 'Đêm Neon'],
  ['warm_tape', 'Băng từ ấm'], ['ocean_blue', 'Biển đêm'],
  ['rose_dusk', 'Hồng chiều'], ['mono_tape', 'Băng đen trắng']
];
export const subtitleModes = [['bilingual', 'Song ngữ'], ['vi_only', 'Chỉ tiếng Việt']];
export const fontFamilies = [
  ['default', 'Segoe UI'], ['arial', 'Arial'], ['times_new_roman', 'Times New Roman'], ['tahoma', 'Tahoma'],
  ['calibri', 'Calibri'], ['cambria', 'Cambria'], ['verdana', 'Verdana']
];
export const readFontFamily = data => data.fontFamily === 'georgia' ? 'times_new_roman'
  : (fontFamilies.find(([id]) => id === data.fontFamily)?.[0] || 'default');
export const fontSizes = [32, 36, 40, 44, 48, 52, 56, 61, 64, 68, 72, 76, 80, 84, 88, 92, 96];
export const readFontSize = data => Number.isInteger(data.fontSize) && data.fontSize >= 32 && data.fontSize <= 96
  ? data.fontSize : ({ small: 52, medium: 61, large: 72 }[data.fontScale] ?? 61);
export const subtitlePositions = [['bottom', 'Dưới'], ['middle', 'Giữa'], ['high', 'Cao (tránh nút TikTok)']];
export const exportModes = [
  ['both', 'Xuất 2 bản: có nhạc và không tiếng'],
  ['audio_only', 'Xuất 1 bản có nhạc'],
  ['silent_only', 'Xuất 1 bản không tiếng']
];
export const speedOptions = [[0.85, '0.85x Chậm'], [1, '1.0x Gốc'], [1.15, '1.15x Nhanh']];
export const libraryFilters = [['all', 'Tất cả'], ['unposted', 'Chưa đăng'], ['posted', 'Đã đăng'], ['audio', 'Có nhạc'], ['silent', 'Không tiếng'], ['draft', 'Có bản nháp']];
export const normalizeKey = text => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const DEFAULTS_KEY = 'tiktok_music_defaults_v1';
export function readDefaults() {
  try { return JSON.parse(localStorage.getItem(DEFAULTS_KEY) || '{}') || {}; }
  catch { return {}; }
}
export const DANGLING_TAIL_WORDS = new Set([
  'i', 'you', 'we', 'he', 'she', 'they', "i'm", "i'll", "i've", "i'd", "you're", "you'll", "we're", "we'll",
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'into', 'onto', 'about', 'that', 'which', 'who',
  'be', 'am', 'is', 'are', 'was', 'were', 'been', 'will', 'would', 'can', 'could', 'should', 'shall', 'may',
  'might', 'must', 'do', 'does', 'did', 'have', 'has', 'had', 'still', 'just', 'not', "don't", "won't", "can't",
  'the', 'a', 'an', 'my', 'your', 'our', 'his', 'her', 'their', 'this', 'these', 'those', 'and', 'or', 'but',
  'ở', 'tại', 'vào', 'đến', 'tới', 'cho', 'của', 'với', 'bằng', 'để', 'mà', 'rằng', 'là', 'sẽ', 'đang', 'đã',
  'vẫn', 'cứ', 'rất', 'quá', 'những', 'các', 'một', 'mỗi', 'mọi', 'không', 'chẳng', 'chưa', 'đừng', 'hãy'
]);
export const CLAUSE_HEAD_WORDS = new Set([
  'and', 'but', 'so', 'or', 'yet', 'because', "'cause", 'cause', 'until', 'till', 'when', 'while', 'where',
  'if', 'though', 'although', 'unless', 'before', 'after', 'since',
  'và', 'nhưng', 'nên', 'vì', 'bởi', 'để', 'khi', 'mà', 'dù', 'nếu', 'cho', 'đến', 'còn', 'hoặc', 'hay'
]);
export const INSEPARABLE_VI_PAIRS = new Set([
  'ở đây', 'ở đó', 'ở lại', 'ở bên', 'ở cạnh', 'chờ đợi', 'đợi chờ', 'thế giới', 'cho đến', 'đến khi',
  'lời thề', 'cất lên', 'nhắm mắt', 'xuôi tay', 'ngừng quay', 'bên em', 'bên anh', 'cạnh em', 'cạnh anh',
  'mãi mãi', 'ngàn năm', 'trái tim', 'nước mắt', 'nụ cười', 'hạnh phúc', 'cô đơn', 'kỷ niệm', 'bầu trời'
]);

export function splitTextMid(text) {
  const s = (text || '').replace(/\s*\r?\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return ['', ''];
  const mid = s.length / 2;

  const punctBreaks = [...s.matchAll(/(?:[,;:–—/?!]|\s+-)\s+|\s+(?=\()/g)]
    .filter(m => m.index >= s.length * 0.20 && m.index <= s.length * 0.80);
  if (punctBreaks.length) {
    const best = punctBreaks.sort((a, b) => Math.abs(a.index - mid) - Math.abs(b.index - mid))[0];
    const cutIdx = best[0].trim() ? best.index + best[0].trimEnd().length : best.index;
    const left = s.slice(0, cutIdx).trim();
    const right = s.slice(cutIdx).trim();
    if (left.length >= 8 && right.length >= 8) return [left, right];
  }

  const spaces = [...s.matchAll(/\s+/g)];
  if (!spaces.length) return [s, ''];

  let bestCut = null;
  let bestScore = -1e9;
  for (const m of spaces) {
    const idx = m.index;
    const ratio = idx / s.length;
    if (ratio < 0.24 || ratio > 0.76) continue;
    const left = s.slice(0, idx).trim();
    const right = s.slice(idx + m[0].length).trim();
    if (left.length < 10 || right.length < 10) continue;

    const prevWord = (left.split(/\s+/).at(-1) || '').replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '').toLowerCase();
    const nextWord = (right.split(/\s+/)[0] || '').replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '').toLowerCase();
    const pair = (prevWord + ' ' + nextWord).trim();

    let score = -Math.abs(ratio - 0.5) * 40;
    if (CLAUSE_HEAD_WORDS.has(nextWord)) score += 22;
    if (DANGLING_TAIL_WORDS.has(prevWord)) score -= 65;
    if (INSEPARABLE_VI_PAIRS.has(pair)) score -= 75;
    if (prevWord === 'still' && nextWord === 'be') score -= 80;
    if (score > bestScore) {
      bestScore = score;
      bestCut = [left, right];
    }
  }
  if (bestCut) return bestCut;

  const fallback = spaces.sort((a, b) => Math.abs(a.index - mid) - Math.abs(b.index - mid))[0];
  return [s.slice(0, fallback.index).trim(), s.slice(fallback.index + fallback[0].length).trim()];
}

export function wrapTwoLinesSmart(text, maxSingleLine = 42) {
  const raw = String(text || '').trim();
  if (!raw || raw.includes('\n') || raw.length <= maxSingleLine) return raw;
  const [l1, l2] = splitTextMid(raw);
  if (!l1 || !l2) return raw;
  return l1 + '\n' + l2;
}

export const formatTime = seconds => Number.isFinite(seconds) ?
  Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0') : '–';
export const isLineTooLong = text => {
  const rows = String(text || '').split(/\r?\n/);
  return rows.length > 2 || (rows.length === 1 ? rows[0].length > 74 : rows.some(r => r.length > 46));
};
export const makeLines = (lines = [], nextId) => lines.map(l => ({
  id: nextId(), time: l.time, text: l.text ?? '',
  translation: l.translation ?? '', manualTranslation: l.manualTranslation === true
}));

export function Cover({ track }) {
  const [failed, setFailed] = useState(false);
  const src = track.youtubeId ? 'https://i.ytimg.com/vi/' + track.youtubeId + '/mqdefault.jpg' : track.cover;
  return src && !failed ? <img src={src} alt="" loading="lazy" decoding="async"
    referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span className="cover-fallback" aria-hidden="true">♫</span>;
}

export const roundMark = time => Math.round(time * 1000) / 1000;
export function formatMark(time) {
  const millis = Math.round(Math.max(0, time) * 1000);
  const fraction = String(millis % 1000).padStart(3, '0').replace(/0+$/, '');
  return formatTime(Math.floor(millis / 1000)) + (fraction ? ',' + fraction : '');
}
export function formatFixedMark(time) {
  if (!Number.isFinite(time) || time < 0) return '0:00.0';
  const tenths = Math.floor(time * 10);
  const secs = Math.floor(tenths / 10);
  return formatTime(secs) + '.' + (tenths % 10);
}

export function classifyStatusTone(msg, { forceError = false, isBusy = false } = {}) {
  const text = String(msg || '').trim();
  if (!text) return 'empty';
  if (forceError) return 'error';
  if (/^(?:đang\s|⚡\s*đang\s)/i.test(text) || (isBusy && /đang\s/i.test(text))) return 'working';
  if (!/không\s+có\s+lời/i.test(text) &&
      /không\s|lỗi|chưa\s(?:tự\s|nhận\s|tải\s|căn\s|dịch\s|tìm\s)|sai\s+mốc|quá\s+thời\s+gian|vượt\s+quá|từ\s+chối|hạn\s+mức|429|đã\s+hủy|chọn\s+lại\s+tệp|ít\s+nhất\s+1\s+giây/i.test(text)) {
    return 'error';
  }
  if (/^(?:✓|⚡\s*đã\s|đã\s)/i.test(text)) return 'done';
  return 'info';
}

export function StatusLeadIcon({ tone }) {
  if (tone === 'working') return <span className="status-spin-ring" aria-hidden="true" />;
  if (tone === 'done') return <span className="status-tone-icon" aria-hidden="true">✓</span>;
  if (tone === 'error') return <span className="status-tone-icon" aria-hidden="true">⚠</span>;
  if (tone === 'info') return <span className="status-tone-icon" aria-hidden="true">•</span>;
  return null;
}

export function SettingTip({ text, children }) {
  const id = useId();
  const [dismissed, dismiss] = useState(false);
  return <div className="setting-tip" data-dismissed={dismissed || undefined}
    onMouseEnter={() => dismiss(false)} onFocus={() => dismiss(false)}
    onKeyDown={event => { if (event.key === 'Escape') dismiss(true); }}>
    {children(id)}<span id={id} role="tooltip">{text}</span>
  </div>;
}
