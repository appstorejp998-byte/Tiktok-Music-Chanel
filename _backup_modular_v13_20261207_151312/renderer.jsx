import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

const api = window.tiktok;

const LEGACY_GEMINI_MAP = {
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
const fallbackTracks = [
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

const platformLabels = {
  itunes: 'iTunes', youtube: 'YouTube', spotify: 'Spotify', soundcloud: 'SoundCloud', billboard: 'Billboard', tiktok: 'TikTok'
};
const discoverySources = ['itunes', 'spotify', 'billboard'];
const discoveryPreviewCount = 5;

function DiscoveryPanel({ source, songs, market, expanded, onExpand, busy, onSelect, hideDone, isDone }) {
  const label = platformLabels[source];
  const markets = source === 'itunes' ? [...new Set(songs?.map(song => song.chart.market))] : [];
  const selectedMarket = markets.includes(market) ? market : markets[0];
  const rawItems = selectedMarket ? songs.filter(song => song.chart.market === selectedMarket) : songs;
  const items = rawItems && hideDone ? rawItems.filter(song => !isDone(song)) : rawItems;
  const chart = rawItems?.[0]?.chart;

  return <section className="chart-panel" aria-labelledby={'discover-' + source}>
    <div className="chart-panel-head">
      <div>
        <h2 id={'discover-' + source}>{label}</h2>
        {chart && <p className="secondary">{[chart.source, source !== 'itunes' && chart.market, chart.period].filter(Boolean).join(' · ')}</p>}
      </div>
      <div className="chart-panel-actions">
        {(expanded || items?.length > discoveryPreviewCount) &&
          <button className="action mini" type="button" onClick={onExpand}
            aria-label={expanded ? undefined : 'Xem tất cả bài từ ' + label}>{expanded ? 'Về tất cả nguồn' : 'Xem tất cả'}</button>}
      </div>
    </div>
    <div role="status">
      {!rawItems && <p className="secondary">Đang tải {label}…</p>}
      {rawItems?.length === 0 && <p className="secondary">Chưa tải được danh sách {label}.</p>}
      {rawItems?.length > 0 && items?.length === 0 && <p className="secondary">Tất cả bài trong danh sách này đều đã làm.</p>}
    </div>
    {items?.length > 0 && <div className="chart-list">
      {(expanded ? items : items.slice(0, discoveryPreviewCount)).map(song => {
        const done = isDone(song);
        return <button className={'chart-row' + (song.chart.rank ? '' : ' unranked')} type="button"
          key={song.lookupUrl || song.url || song.catalogId || song.chart.rank} disabled={busy} onClick={() => onSelect(song)}>
          {song.chart.rank && <b>#{song.chart.rank}</b>}
          <Cover track={song}/><span><strong>{song.title}</strong><small>{song.artist}</small></span>
          <div className="row-right-meta">
            {done && <span className="done-badge">✓ Đã làm</span>}
            <i>{song.lookupUrl ? 'Tìm bản thu' : 'Chọn'}</i>
          </div>
        </button>;
      })}
    </div>}
  </section>;
}

function cleanSongTitle(title, artist = '') {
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
function makeTikTokCaption(title, artist) {
  const shortTitle = cleanSongTitle(title, artist);
  const clean = value => (value || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, c => c === 'đ' ? 'd' : 'D').replace(/[^\p{L}\p{N}]/gu, '');
  const tags = [...new Set([clean(shortTitle), clean(artist), 'nhac'].filter(Boolean))];
  return [ [shortTitle, artist].filter(Boolean).join(' - '), tags.map(tag => '#' + tag).join(' ') ].filter(Boolean).join('\n');
}
const steps = ['Tìm bài hát', 'Chỉnh sửa video', 'Xuất video'];
const themes = [
  ['classic', 'Cổ điển'],
  ['retro_purple', 'Tím hoài niệm'],
  ['midnight_neon', 'Đêm Neon'],
  ['warm_tape', 'Băng từ ấm'], ['ocean_blue', 'Biển đêm'],
  ['rose_dusk', 'Hồng chiều'], ['mono_tape', 'Băng đen trắng']
];
const subtitleModes = [['bilingual', 'Song ngữ'], ['vi_only', 'Chỉ tiếng Việt']];
const fontFamilies = [
  ['default', 'Segoe UI'], ['arial', 'Arial'], ['times_new_roman', 'Times New Roman'], ['tahoma', 'Tahoma'],
  ['calibri', 'Calibri'], ['cambria', 'Cambria'], ['verdana', 'Verdana']
];
const readFontFamily = data => data.fontFamily === 'georgia' ? 'times_new_roman'
  : (fontFamilies.find(([id]) => id === data.fontFamily)?.[0] || 'default');
const fontSizes = [32, 36, 40, 44, 48, 52, 56, 61, 64, 68, 72, 76, 80, 84, 88, 92, 96];
const readFontSize = data => Number.isInteger(data.fontSize) && data.fontSize >= 32 && data.fontSize <= 96
  ? data.fontSize : ({ small: 52, medium: 61, large: 72 }[data.fontScale] ?? 61);
const subtitlePositions = [['bottom', 'Dưới'], ['middle', 'Giữa'], ['high', 'Cao (tránh nút TikTok)']];
const exportModes = [
  ['both', 'Xuất 2 bản: có nhạc và không tiếng'],
  ['audio_only', 'Xuất 1 bản có nhạc'],
  ['silent_only', 'Xuất 1 bản không tiếng']
];
const speedOptions = [[0.85, '0.85x Chậm'], [1, '1.0x Gốc'], [1.15, '1.15x Nhanh']];
const libraryFilters = [['all', 'Tất cả'], ['unposted', 'Chưa đăng'], ['posted', 'Đã đăng'], ['audio', 'Có nhạc'], ['silent', 'Không tiếng'], ['draft', 'Có bản nháp']];
const normalizeKey = text => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const DEFAULTS_KEY = 'tiktok_music_defaults_v1';
function readDefaults() {
  try { return JSON.parse(localStorage.getItem(DEFAULTS_KEY) || '{}') || {}; }
  catch { return {}; }
}
const DANGLING_TAIL_WORDS = new Set([
  'i', 'you', 'we', 'he', 'she', 'they', "i'm", "i'll", "i've", "i'd", "you're", "you'll", "we're", "we'll",
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'into', 'onto', 'about', 'that', 'which', 'who',
  'be', 'am', 'is', 'are', 'was', 'were', 'been', 'will', 'would', 'can', 'could', 'should', 'shall', 'may',
  'might', 'must', 'do', 'does', 'did', 'have', 'has', 'had', 'still', 'just', 'not', "don't", "won't", "can't",
  'the', 'a', 'an', 'my', 'your', 'our', 'his', 'her', 'their', 'this', 'these', 'those', 'and', 'or', 'but',
  'ở', 'tại', 'vào', 'đến', 'tới', 'cho', 'của', 'với', 'bằng', 'để', 'mà', 'rằng', 'là', 'sẽ', 'đang', 'đã',
  'vẫn', 'cứ', 'rất', 'quá', 'những', 'các', 'một', 'mỗi', 'mọi', 'không', 'chẳng', 'chưa', 'đừng', 'hãy'
]);
const CLAUSE_HEAD_WORDS = new Set([
  'and', 'but', 'so', 'or', 'yet', 'because', "'cause", 'cause', 'until', 'till', 'when', 'while', 'where',
  'if', 'though', 'although', 'unless', 'before', 'after', 'since',
  'và', 'nhưng', 'nên', 'vì', 'bởi', 'để', 'khi', 'mà', 'dù', 'nếu', 'cho', 'đến', 'còn', 'hoặc', 'hay'
]);
const INSEPARABLE_VI_PAIRS = new Set([
  'ở đây', 'ở đó', 'ở lại', 'ở bên', 'ở cạnh', 'chờ đợi', 'đợi chờ', 'thế giới', 'cho đến', 'đến khi',
  'lời thề', 'cất lên', 'nhắm mắt', 'xuôi tay', 'ngừng quay', 'bên em', 'bên anh', 'cạnh em', 'cạnh anh',
  'mãi mãi', 'ngàn năm', 'trái tim', 'nước mắt', 'nụ cười', 'hạnh phúc', 'cô đơn', 'kỷ niệm', 'bầu trời'
]);

function splitTextMid(text) {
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

function wrapTwoLinesSmart(text, maxSingleLine = 42) {
  const raw = String(text || '').trim();
  if (!raw || raw.includes('\n') || raw.length <= maxSingleLine) return raw;
  const [l1, l2] = splitTextMid(raw);
  if (!l1 || !l2) return raw;
  return l1 + '\n' + l2;
}

const formatTime = seconds => Number.isFinite(seconds) ?
  Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0') : '–';
const isLineTooLong = text => {
  const rows = String(text || '').split(/\r?\n/);
  return rows.length > 2 || (rows.length === 1 ? rows[0].length > 74 : rows.some(r => r.length > 46));
};
const makeLines = (lines = [], nextId) => lines.map(l => ({
  id: nextId(), time: l.time, text: l.text ?? '', translation: '', manualTranslation: false
}));

function Cover({ track }) {
  const [failed, setFailed] = useState(false);
  const src = track.youtubeId ? 'https://i.ytimg.com/vi/' + track.youtubeId + '/mqdefault.jpg' : track.cover;
  return src && !failed ? <img src={src} alt="" loading="lazy" decoding="async"
    referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span className="cover-fallback" aria-hidden="true">♫</span>;
}

const roundMark = time => Math.round(time * 1000) / 1000;
function formatMark(time) {
  const millis = Math.round(Math.max(0, time) * 1000);
  const fraction = String(millis % 1000).padStart(3, '0').replace(/0+$/, '');
  return formatTime(Math.floor(millis / 1000)) + (fraction ? ',' + fraction : '');
}
function formatFixedMark(time) {
  if (!Number.isFinite(time) || time < 0) return '0:00.0';
  const tenths = Math.floor(time * 10);
  const secs = Math.floor(tenths / 10);
  return formatTime(secs) + '.' + (tenths % 10);
}

let sharedAudioCtx = null;
const audioNodeCache = new WeakMap();

function getAudioAnalyser(el) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !el) return null;
  const src = el.currentSrc || el.src || '';
  if (/^https?:\/\//i.test(src)) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new AC();
  let bundle = audioNodeCache.get(el);
  if (!bundle) {
    const source = sharedAudioCtx.createMediaElementSource(el);
    const analyser = sharedAudioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.82;
    source.connect(analyser);
    analyser.connect(sharedAudioCtx.destination);
    bundle = { audioCtx: sharedAudioCtx, analyser, data: new Uint8Array(analyser.frequencyBinCount) };
    audioNodeCache.set(el, bundle);
  }
  return bundle;
}

function NeonRibbonWaveCanvas({ audioRef, active }) {
  const canvasRef = useRef(null);
  const energyRef = useRef({ bass: 0, mid: 0, high: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let bundle = null;
    if (active && audioRef?.current) {
      try {
        bundle = getAudioAnalyser(audioRef.current);
        if (bundle?.audioCtx.state === 'suspended') {
          bundle.audioCtx.resume().catch(() => {});
        }
      } catch {}
    }

    let phase = 0;
    const strands = [
      { freq: 1.8, speed: 1.35, amp: 0.95, offset: 0.0, width: 2.2, alpha: 0.92 },
      { freq: 2.4, speed: -1.05, amp: 0.78, offset: 1.1, width: 1.8, alpha: 0.80 },
      { freq: 3.1, speed: 1.65, amp: 0.64, offset: 2.3, width: 1.5, alpha: 0.72 },
      { freq: 1.4, speed: -0.85, amp: 0.85, offset: 3.6, width: 1.6, alpha: 0.65 },
      { freq: 3.8, speed: 1.20, amp: 0.48, offset: 4.7, width: 1.2, alpha: 0.58 },
      { freq: 2.8, speed: -1.45, amp: 0.56, offset: 5.4, width: 1.2, alpha: 0.50 },
      { freq: 4.5, speed: 0.95, amp: 0.36, offset: 0.7, width: 1.0, alpha: 0.42 }
    ];

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 800;
      const h = canvas.clientHeight || 76;
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const midY = h / 2;
      let targetBass = 0.06;
      let targetMid = 0.05;
      let targetHigh = 0.04;

      if (active) {
        let gotFFT = false;
        if (bundle) {
          bundle.analyser.getByteFrequencyData(bundle.data);
          let bSum = 0, mSum = 0, hSum = 0;
          for (let i = 1; i <= 10; i++) bSum += bundle.data[i];
          for (let i = 11; i <= 42; i++) mSum += bundle.data[i];
          for (let i = 43; i <= 96; i++) hSum += bundle.data[i];
          if (bSum + mSum + hSum > 25) {
            gotFFT = true;
            targetBass = Math.min(1, (bSum / (10 * 255)) * 1.25);
            targetMid = Math.min(1, (mSum / (32 * 255)) * 1.35);
            targetHigh = Math.min(1, (hSum / (54 * 255)) * 1.45);
          }
        }
        if (!gotFFT) {
          targetBass = 0.48 + 0.32 * Math.abs(Math.sin(phase * 1.7));
          targetMid = 0.42 + 0.30 * Math.abs(Math.cos(phase * 2.3 + 0.8));
          targetHigh = 0.35 + 0.28 * Math.abs(Math.sin(phase * 3.1 + 1.9));
        }
      }

      const e = energyRef.current;
      e.bass += (targetBass - e.bass) * (active ? 0.28 : 0.12);
      e.mid += (targetMid - e.mid) * (active ? 0.26 : 0.12);
      e.high += (targetHigh - e.high) * (active ? 0.24 : 0.12);

      phase += active ? (0.042 + e.bass * 0.045) : 0.012;

      const prevComp = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';

      const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
      strokeGrad.addColorStop(0.0, 'rgba(37, 99, 235, 0.15)');
      strokeGrad.addColorStop(0.15, 'rgba(56, 189, 248, 0.95)');
      strokeGrad.addColorStop(0.38, 'rgba(139, 92, 246, 0.95)');
      strokeGrad.addColorStop(0.52, 'rgba(244, 114, 182, 0.98)');
      strokeGrad.addColorStop(0.68, 'rgba(167, 139, 250, 0.95)');
      strokeGrad.addColorStop(0.85, 'rgba(56, 189, 248, 0.95)');
      strokeGrad.addColorStop(1.0, 'rgba(37, 99, 235, 0.15)');

      const glowH = Math.max(6, (e.bass * 0.65 + e.mid * 0.35) * (h * 0.65));
      const bgGlow = ctx.createRadialGradient(w * 0.5, midY, 2, w * 0.5, midY, w * 0.46);
      bgGlow.addColorStop(0, `rgba(192, 132, 252, ${active ? 0.22 : 0.07})`);
      bgGlow.addColorStop(0.5, `rgba(56, 189, 248, ${active ? 0.12 : 0.04})`);
      bgGlow.addColorStop(1, 'rgba(14, 11, 28, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, midY - glowH, w, glowH * 2);

      const maxAmp = (h * 0.44) * Math.min(1.08, 0.16 + e.bass * 0.55 + e.mid * 0.38);
      const stepX = Math.max(4, Math.floor(w / 150));

      for (let s = 0; s < strands.length; s++) {
        const st = strands[s];
        ctx.beginPath();
        ctx.lineWidth = st.width;
        ctx.strokeStyle = strokeGrad;
        ctx.globalAlpha = active ? st.alpha : st.alpha * 0.42;

        for (let x = 0; x <= w; x += stepX) {
          const u = x / w;
          const windowEnv = Math.pow(Math.sin(Math.PI * u), 1.35);
          const w1 = Math.sin(u * Math.PI * 2 * st.freq + phase * st.speed + st.offset);
          const w2 = 0.52 * Math.sin(u * Math.PI * 2 * (st.freq * 2.15) - phase * st.speed * 0.72 + s * 0.9);
          const w3 = (0.28 * e.high) * Math.cos(u * Math.PI * 2 * (st.freq * 3.7) + phase * 1.9);
          const y = midY + (w1 + w2 + w3) * (maxAmp * st.amp * 0.62) * windowEnv;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = prevComp;

      rafId = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(rafId);
  }, [active, audioRef]);

  return <canvas ref={canvasRef} className={'neon-ribbon-canvas' + (active ? ' is-active' : '')} aria-hidden="true" />;
}

function RecordingTimeline({ start, end, duration, onDuration, onCommit, onDragging, onRecording, disabled, unavailable, player, onClock, speed, visualizerAudio, visualizerPlaying, fullPlaying, onFullPlaying, volume, onVolume, clipControls, children }) {
  const [recording, setRecording] = useState(null);
  const [streamData, setStreamData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [draft, setDraft] = useState(null);
  const rail = useRef();
  const cursorRef = useRef();
  const drag = useRef(null);

  useEffect(() => {
    if (unavailable) return;
    let current = true;
    setStreamData(null);
    api.streamUrl?.().then(info => {
      if (!current || !info?.url) return;
      setStreamData(info);
      if (info.duration > 0) onDuration(prev => prev > 0 ? prev : info.duration);
      onRecording(prev => prev || { url: info.url, duration: info.duration || duration || 0, wave: info.wave || '', streaming: !info.cached });
    }).catch(() => {});
    return () => { current = false; };
  }, [attempt, unavailable]);

  useEffect(() => {
    if (unavailable) return;
    let current = true;
    setError('');
    api.timeline().then(data => {
      if (!current) return;
      setRecording(data);
      onDuration(data.duration);
      onRecording(data);
    }).catch(err => {
      if (current) setError(err.message.replace(/^Error invoking remote method '[^']+': Error: /, ''));
    });
    return () => { current = false; };
  }, [attempt, unavailable, onDuration, onRecording]);

  useEffect(() => () => onDragging(false), [onDragging]);
  useEffect(() => { if (player.current) player.current.playbackRate = speed; }, [recording, streamData, player, speed]);

  useEffect(() => {
    if (!visualizerPlaying || !duration || !visualizerAudio?.current) return;
    let rafId = 0;
    const syncCursor = () => {
      const el = visualizerAudio.current;
      if (el && cursorRef.current) {
        const t = Math.max(0, Math.min(duration, el.currentTime || 0));
        cursorRef.current.style.left = (t / duration * 100) + '%';
      }
      rafId = requestAnimationFrame(syncCursor);
    };
    syncCursor();
    return () => cancelAnimationFrame(rafId);
  }, [visualizerPlaying, visualizerAudio, duration]);

  const activeMediaUrl = recording?.url || streamData?.url || '';
  const hasAudioReady = Boolean(activeMediaUrl);

  const clamp = (time, min, max) => roundMark(Math.max(min, Math.min(max, time)));
  const effDuration = duration || recording?.duration || streamData?.duration || 0;
  const first = draft?.[0] ?? clamp(Number(start) || 0, 0, Math.max(0, effDuration - 1));
  const last = draft?.[1] ?? clamp(Number(end) || first + 1, Math.min(effDuration, first + 1), effDuration);
  const percent = time => effDuration ? (time / effDuration * 100) + '%' : '0%';

  function bounds(index, range) {
    return index === 0 ? [0, range[1] - 1] : [range[0] + 1, effDuration];
  }

  function begin(event, index) {
    if (disabled || event.button !== 0 || drag.current || effDuration < 1) return;
    drag.current = {
      id: event.pointerId, x: event.clientX, width: rail.current.clientWidth,
      index, initial: [first, last], range: [first, last]
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onDragging(true);
  }

  function move(event, index) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    const range = [...active.initial];
    const pixels = event.clientX - active.x;
    if (index === 2) {
      if (!active.moved && Math.abs(pixels) < 4) return;
      active.moved = true;
      const offset = clamp(pixels / active.width * effDuration, -range[0], effDuration - range[1]);
      range[0] = roundMark(range[0] + offset);
      range[1] = roundMark(range[1] + offset);
    } else {
      const [min, max] = bounds(index, range);
      range[index] = clamp(range[index] + pixels / active.width * effDuration, min, max);
    }
    active.range = range;
    setDraft(range);
  }

  function finish(event, commit) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    drag.current = null;
    setDraft(null);
    onDragging(false);
    if (!commit) return;
    if (active.index === 2 && !active.moved) {
      const rect = rail.current.getBoundingClientRect();
      seek(clamp((event.clientX - rect.left) / rect.width * effDuration, 0, effDuration), true);
    } else if (active.range.some((value, index) => value !== active.initial[index])) {
      onCommit(...active.range);
    }
  }

  function keyMove(event, index) {
    const range = [first, last];
    const [min, max] = bounds(index, range);
    const delta = event.shiftKey ? 5 : 0.5;
    const values = {
      ArrowLeft: range[index] - delta, ArrowDown: range[index] - delta,
      ArrowRight: range[index] + delta, ArrowUp: range[index] + delta, Home: min, End: max
    };
    if (!Object.hasOwn(values, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    range[index] = clamp(values[event.key], min, max);
    onCommit(...range);
  }

  function seek(time, play) {
    const audio = player.current;
    if (!audio) return;
    audio.currentTime = time;
    setCursor(time);
    onClock(time);
    if (play) audio.play().catch(() => setError('Không phát được bản thu toàn bài.'));
  }

  return <section className="timeline-panel" aria-labelledby="timeline-heading">
    <div className="timeline-head">
      <div className="timeline-title-row">
        <h2 id="timeline-heading">Chọn đoạn</h2>
        {!recording && hasAudioReady && <span className="instant-stream-pill">⚡ Phát trực tiếp tức thì · Đang dựng chi tiết sóng…</span>}
      </div>
      {effDuration > 0 && <div className="timeline-marks" aria-label="Đoạn đang chọn">
        <span><small>Bắt đầu</small>{formatFixedMark(first)}</span>
        <span><small>Kết thúc</small>{formatFixedMark(last)}</span>
        <span><small>Độ dài</small>{formatFixedMark(last - first)}</span>
      </div>}
    </div>
    <div className="timeline-rail unified-neon-rail" ref={rail}>
      <NeonRibbonWaveCanvas audioRef={visualizerAudio} active={visualizerPlaying} />
      {(hasAudioReady || effDuration > 0) && <>
        <div className="timeline-cursor" ref={cursorRef} style={{ left: percent(cursor) }} aria-hidden="true" />
        <input className="timeline-seek" type="range" aria-label="Tua bản thu"
          aria-valuetext={formatFixedMark(cursor)} min="0" max={effDuration || 1} step="0.001" value={Math.min(cursor, effDuration || 1)}
          onChange={event => seek(Number(event.target.value), false)}
          onPointerUp={event => {
            const { left, width } = rail.current.getBoundingClientRect();
            if (width && effDuration) seek(clamp((event.clientX - left) / width * effDuration, 0, effDuration), true);
          }} />
        <div className="timeline-selection" style={{ left: percent(first), width: percent(last - first),
          pointerEvents: disabled ? 'none' : undefined }} aria-hidden="true"
          onPointerDown={event => begin(event, 2)} onPointerMove={event => move(event, 2)}
          onPointerUp={event => { move(event, 2); finish(event, true); }}
          onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)} />
        {[first, last].map((value, index) => {
          const [min, max] = bounds(index, [first, last]);
          return <button type="button" key={index} className={'timeline-handle ' + (index ? 'end' : 'start')}
            role="slider" aria-label={index ? 'Mốc kết thúc' : 'Mốc bắt đầu'}
            aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={formatFixedMark(value)}
            aria-orientation="horizontal"
            disabled={disabled || effDuration < 1} style={{ left: percent(value) }}
            onKeyDown={event => keyMove(event, index)}
            onPointerDown={event => begin(event, index)}
            onPointerMove={event => move(event, index)}
            onPointerUp={event => { move(event, index); finish(event, true); }}
            onPointerCancel={event => finish(event, false)}
            onLostPointerCapture={event => finish(event, false)} />;
        })}
      </>}
      {!hasAudioReady && effDuration <= 0 && <span className="timeline-empty" role="status">{unavailable ? 'Chọn lại tệp bản thu để hiện sóng nhạc.' :
        error || 'Đang kết nối luồng nhạc…'}</span>}
    </div>
    {effDuration > 0 && <div className="timeline-scale" aria-label="Thời lượng toàn bài">
      {[0, .25, .5, .75, 1].map(point => <span key={point}>{point === 1 ? formatFixedMark(effDuration) : formatTime(Math.floor(point * effDuration))}</span>)}
    </div>}
    <div className="timeline-actions">
      {clipControls}
      {hasAudioReady && <>
        <audio ref={player} className="sr" src={activeMediaUrl} preload="auto"
          aria-label="Nghe toàn bản thu"
          onPlay={event => { onFullPlaying?.(true); onClock(event.currentTarget.currentTime); }}
          onPause={() => onFullPlaying?.(false)}
          onEnded={() => onFullPlaying?.(false)}
          onSeeking={event => onClock(event.currentTarget.currentTime)}
          onTimeUpdate={event => {
            const time = Math.min(effDuration || Infinity, event.currentTarget.currentTime);
            setCursor(time);
            onClock(time, false);
          }}
          onError={() => { if (recording) setError('Không phát được bản thu toàn bài.'); }} />
        <span className="timeline-sep" aria-hidden="true" />
        <button type="button" className={'action mini full-play-btn' + (fullPlaying ? ' primary' : '')}
          onClick={() => {
            const audio = player.current;
            if (!audio) return;
            if (!audio.paused) audio.pause();
            else audio.play().catch(() => setError('Không phát được bản thu toàn bài.'));
          }}>
          {fullPlaying ? '⏸ Toàn bài' : '▶ Toàn bài'}
        </button>
        <span className="full-clock">{formatFixedMark(cursor)} / {formatFixedMark(effDuration)}</span>
        <label className="vol-control" title="Âm lượng nghe thử">
          <span aria-hidden="true">{volume === 0 ? '🔇' : '🔊'}</span>
          <input type="range" min="0" max="1" step="0.05" value={volume}
            aria-label="Âm lượng nghe thử"
            onChange={e => onVolume?.(Number(e.target.value))} />
        </label>
        <button type="button" className="action mini" disabled={disabled || Boolean(draft) || effDuration < 1}
          onClick={() => {
            const length = Math.max(1, Math.min(last - first, effDuration));
            const nextStart = clamp(player.current?.currentTime ?? cursor, 0, effDuration - length);
            onCommit(nextStart, roundMark(nextStart + length));
          }}>Đặt đoạn tại đây</button>
      </>}
      {error && <button type="button" className="action mini" disabled={disabled}
        onClick={() => { setRecording(null); onRecording(null); setCursor(0); setAttempt(value => value + 1); }}>Thử tải lại sóng</button>}
      <div className="timeline-right-tools">
        <span className="shortcut-pill" title="Phím tắt biên tập">[ ] Cắt nhanh · Space Phát · M Gán mốc</span>
        {children}
      </div>
    </div>
  </section>;
}

function classifyStatusTone(msg, { forceError = false, isBusy = false } = {}) {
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

function StatusLeadIcon({ tone }) {
  if (tone === 'working') return <span className="status-spin-ring" aria-hidden="true" />;
  if (tone === 'done') return <span className="status-tone-icon" aria-hidden="true">✓</span>;
  if (tone === 'error') return <span className="status-tone-icon" aria-hidden="true">⚠</span>;
  if (tone === 'info') return <span className="status-tone-icon" aria-hidden="true">•</span>;
  return null;
}

function SettingTip({ text, children }) {
  const id = useId();
  const [dismissed, dismiss] = useState(false);
  return <div className="setting-tip" data-dismissed={dismissed || undefined}
    onMouseEnter={() => dismiss(false)} onFocus={() => dismiss(false)}
    onKeyDown={event => { if (event.key === 'Escape') dismiss(true); }}>
    {children(id)}<span id={id} role="tooltip">{text}</span>
  </div>;
}

function App() {
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState('');
  const [recentQueries, setRecentQueries] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tiktok_recent_queries') || '[]').filter(Boolean).slice(0, 8); }
    catch { return []; }
  });
  const [searchFocused, setSearchFocused] = useState(false);
  const [composingQuery, setComposingQuery] = useState(false);
  const [suggestions, setSuggestions] = useState(null);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const suggestionTerm = query.trim();
  const canSuggest = suggestionTerm.length >= 2 && suggestionTerm.length <= 160 &&
    !/^(?:[a-z][a-z\d+.-]*:\/\/|\/\/|(?:[\w-]+\.)+(?:com|be|link)\/)/i.test(suggestionTerm);
  const [discoveryBySource, setDiscoveryBySource] = useState({});
  const [searchResults, setSearchResults] = useState(null);
  const [searchNotice, setSearchNotice] = useState('');
  const [chartPlatform, setChartPlatform] = useState('all');
  const [chartMarket, setChartMarket] = useState('VN');
  const searched = searchResults !== null;
  const discoveryPending = discoverySources.some(source => !Object.hasOwn(discoveryBySource, source));
  const visibleSources = chartPlatform === 'all' ? discoverySources : [chartPlatform];
  const chartTracks = discoverySources.flatMap(source => discoveryBySource[source] ?? []);
  const discovery = chartTracks.length ? chartTracks : fallbackTracks;
  const tracks = searchResults ?? [];
  const typedSuggestions = suggestions?.term === suggestionTerm ? suggestions.items : [];

  const [track, setTrack] = useState(null);
  const [spotifyRetry, setSpotifyRetry] = useState(null);
  const [segment, setSegment] = useState(null);
  const reopenedDraftSegment = useRef(null);
  const [captions, setCaptions] = useState(null);
  const [manualRange, setManualRange] = useState(false);
  const [fullDuration, setFullDuration] = useState(0);
  const [fullLyrics, setFullLyrics] = useState(null);
  const [fullPosition, setFullPosition] = useState(null);
  const [posterBackground, setPosterBackground] = useState('');
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [draggingRange, setDraggingRange] = useState(false);
  const [captionTask, setCaptionTask] = useState(false);
  const [captionError, setCaptionError] = useState(false);
  const [rangeTouched, setRangeTouched] = useState(false);
  const [recordingMissing, setRecordingMissing] = useState(false);
  const [customLines, setCustomLines] = useState([]);
  const [lineUndo, setLineUndo] = useState([]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [lyricOffset, setLyricOffset] = useState(0);
  const [displayTitle, setDisplayTitle] = useState('');
  const [editedTikTokCaption, setEditedTikTokCaption] = useState(null);
  const [showTikTokPreview, setShowTikTokPreview] = useState(false);
  const [displayArtist, setDisplayArtist] = useState('');
  const [initialDefaults] = useState(readDefaults);
  const [showSubtitleProgress, setShowSubtitleProgress] = useState(initialDefaults.showSubtitleProgress !== false);
  const [subtitleMode, setSubtitleMode] = useState(initialDefaults.subtitleMode || 'bilingual');
  const [fontSize, setFontSize] = useState(() => readFontSize(initialDefaults));
  const [fontFamily, setFontFamily] = useState(() => readFontFamily(initialDefaults));
  const [subtitlePosition, setSubtitlePosition] = useState(initialDefaults.subtitlePosition || 'bottom');
  const [fadeAudio, setFadeAudio] = useState(initialDefaults.fadeAudio !== false);
  const [exportMode, setExportMode] = useState(initialDefaults.exportMode || 'both');
  const [playbackSpeed, setPlaybackSpeed] = useState([0.85, 1, 1.15].includes(Number(initialDefaults.playbackSpeed)) ? Number(initialDefaults.playbackSpeed) : 1);
  const [theme, setTheme] = useState(initialDefaults.theme || 'classic');
  const [backgroundImage, setBackgroundImage] = useState('');
  const [backgroundPreviewUrl, setBackgroundPreviewUrl] = useState('');
  const [saveSrt, setSaveSrt] = useState(Boolean(initialDefaults.saveSrt));
  const [pasteText, setPasteText] = useState('');
  const pasteDialog = useRef();
  const [pasteTransText, setPasteTransText] = useState('');
  const pasteTransDialog = useRef();
  const lastUntranslatedSigRef = useRef('');
  const [queue, setQueue] = useState([]);
  const queueLoaded = useRef(false);
  const [postedMap, setPostedMap] = useState({});
  const [doneItems, setDoneItems] = useState([]);
  const [localBases, setLocalBases] = useState([]);
  const [driveSynced, setDriveSynced] = useState(false);
  const [searchSourceFilter, setSearchSourceFilter] = useState('all');
  const [hideLongRemix, setHideLongRemix] = useState(true);
  const [dedupeResults, setDedupeResults] = useState(true);
  const [showDoneSearch, setShowDoneSearch] = useState(true);
  const [hideDoneDiscovery, setHideDoneDiscovery] = useState(false);
  const [loopCut, setLoopCut] = useState(false);
  const [fullPlaying, setFullPlaying] = useState(false);
  const [previewVolume, setPreviewVolume] = useState(0.9);
  const [selectedLineIndex, setSelectedLineIndex] = useState(0);
  const [libQuery, setLibQuery] = useState('');
  const [libFilter, setLibFilter] = useState('all');
  const [recording, setRecording] = useState('');
  const [clip, setClip] = useState(null);
  const [cutPlaying, setCutPlaying] = useState(false);
  const [cutError, setCutError] = useState(false);
  const [cutLoaded, setCutLoaded] = useState(false);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const showSuggestions = searchFocused && canSuggest && !composingQuery && !busy && typedSuggestions.length > 0;
  const [status, setStatus] = useState('');
  const [captionStatus, setCaptionStatus] = useState('');
  const [library, setLibrary] = useState([]);
  const [libraryView, setLibraryView] = useState(false);
  const [playing, setPlaying] = useState(null);
  const [result, setResult] = useState(null);
  const player = useRef();
  const fullPlayer = useRef();
  const activePlayer = useRef('clip');
  const sweepBar = useRef();
  const heading = useRef();
  const pending = useRef(false);
  const searchRevision = useRef(0);
  const automaticRange = useRef(null);
  const rangeRevision = useRef(0);
  const editedRanges = useRef(new Map());
  const translationMemory = useRef(new Map());
  const coveredAudioSpans = useRef([]);
  const lyricsEdited = useRef(false);
  const manualTimePinnedRef = useRef(false);
  const gpuSyncInFlightRef = useRef(false);
  const lineSeq = useRef(1);
  const nextLineId = () => 'l' + (lineSeq.current++);
  const captionsMatch = captions?.captionRange?.[0] === Number(start) &&
    captions?.captionRange?.[1] === Number(end);
  const captionsStale = (Boolean(captions) && !captionsMatch) ||
    (manualRange && !captionsMatch);
  const originalVietnamese = (captionsMatch ? captions.originalVietnamese : undefined) ?? segment?.originalVietnamese ?? false;
  const rangeBusy = busy && !captionTask;
  const rangeLength = Math.round((Number(end) - Number(start)) * 1000) / 1000;
  const validRange = Boolean(start.trim() && end.trim() && Number(start) >= 0 && Number(end) <= Math.min(fullDuration || 86400, 86400) &&
    rangeLength >= 1);
  const invalidRange = rangeTouched && !validRange;
  const rangeMessage = 'Chọn đoạn dài ít nhất 1 giây trong bản thu.';

  function refreshSyncState() {
    api.loadSyncState?.().then(data => {
      if (!data) return;
      setPostedMap(data.posted || {});
      setDoneItems(Array.isArray(data.doneItems) ? data.doneItems : []);
      setLocalBases(Array.isArray(data.localBases) ? data.localBases : []);
      setDriveSynced(Boolean(data.driveSynced));
    }).catch(() => {});
  }
  useEffect(() => {
    api.library().then(setLibrary).catch(error => setStatus(error.message));
    refreshSyncState();
    api.loadQueue?.().then(data => {
      if (data?.items?.length) setQueue(data.items);
      if (data?.driveSynced) setDriveSynced(true);
      queueLoaded.current = true;
    }).catch(() => { queueLoaded.current = true; });
  }, []);
  useEffect(() => {
    if (!queueLoaded.current) return;
    api.saveQueue?.(queue).then(res => {
      if (res && typeof res.driveSynced === 'boolean') setDriveSynced(res.driveSynced);
    }).catch(() => {});
  }, [queue]);
  useEffect(() => {
    let current = true;
    for (const source of discoverySources) {
      api.discover(source).catch(() => []).then(results => {
        if (current) setDiscoveryBySource(previous => ({ ...previous, [source]: results }));
      });
    }
    return () => { current = false; };
  }, []);
  useEffect(() => { heading.current?.focus(); }, [step, libraryView]);
  useEffect(() => {
    if (step !== 1 || !fullDuration || fullDuration < 1 || draggingRange) return;
    const s = Number(start);
    const e = Number(end);
    if (Number.isFinite(e) && e > fullDuration) {
      const clampedEnd = roundMark(fullDuration);
      const clampedStart = Number.isFinite(s) ? roundMark(Math.min(s, Math.max(0, clampedEnd - 1))) : 0;
      setStart(String(clampedStart));
      setEnd(String(clampedEnd));
      setCaptions(prev => prev?.captionRange ? { ...prev, captionRange: [clampedStart, clampedEnd] } : prev);
    }
  }, [step, fullDuration, draggingRange]);
  useEffect(() => {
    if (!searchFocused || !canSuggest || composingQuery || busy) return;
    let current = true;
    const timer = setTimeout(async () => {
      const items = await api.suggestMusic(suggestionTerm).catch(() => []);
      if (current) setSuggestions({ term: suggestionTerm, items });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [searchFocused, canSuggest, composingQuery, busy, suggestionTerm]);

  async function act(message, action, report = setStatus) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    report(message);
    try { await action(); }
    catch (error) { report(error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')); }
    finally { pending.current = false; setBusy(false); }
  }

  function navigate(next) {
    setStatus('');
    setCaptionStatus('');
    setLibraryView(false);
    setStep(next);
  }

  function rememberQuery(value) {
    const next = [value, ...recentQueries.filter(item => item.toLowerCase() !== value.toLowerCase())].slice(0, 8);
    setRecentQueries(next);
    try { localStorage.setItem('tiktok_recent_queries', JSON.stringify(next)); } catch {}
  }

  function clearRecentQueries() {
    setRecentQueries([]);
    try { localStorage.removeItem('tiktok_recent_queries'); } catch {}
  }

  function changeQuery(event) {
    const value = event.target.value;
    setActiveSuggestion(-1);
    setSuggestions(null);
    setSearchFocused(true);
    setQuery(value);
    searchRevision.current++;
    if (value.trim()) return;
    setSearchResults(null);
    setSearchNotice('');
    if (step === 0 && !libraryView) setStatus('');
  }

  function search(value) {
    const term = value.trim();
    if (!term || pending.current) return;
    setSearchFocused(false);
    setActiveSuggestion(-1);
    const revision = searchRevision.current;
    rememberQuery(term);
    act('Đang tìm bài hát…', async () => {
      setSpotifyRetry(null);
      setSearchNotice('');
      const found = await api.search(term).catch(error => {
        if (revision === searchRevision.current) {
          setSearchResults([]);
          setLibraryView(false);
          setStep(0);
          throw error;
        }
        return null;
      });
      if (revision !== searchRevision.current) return;
      const { results, unavailableSources, spotifyUnconfigured, spotifyUnmatched } = found;
      const displayedResults = results.filter((song, index) => song.source !== 'spotify' ||
        index === results.findIndex(other => other.source === 'spotify' && other.sourceUrl === song.sourceUrl));
      setSearchResults(displayedResults);
      setSearchSourceFilter(prev => (prev !== 'all' && displayedResults.length > 0 && !displayedResults.some(s => s.source === prev)) ? 'all' : prev);
      setSearchNotice([
        spotifyUnconfigured && 'Spotify chưa được cấu hình. Bạn vẫn có thể tìm trên SoundCloud và YouTube.',
        spotifyUnmatched && 'Chưa tìm thấy bản thu SoundCloud hoặc YouTube khớp với bài Spotify này. Bạn có thể tìm lại.',
        unavailableSources.length > 0 &&
          'Không lấy được kết quả từ ' + unavailableSources.map(source => platformLabels[source]).join(', ') + '. Bạn có thể thử lại.'
      ].filter(Boolean).join(' '));
      setStatus(displayedResults.length ? displayedResults.length + ' kết quả' : 'Chưa tìm thấy bài phù hợp.');
      setLibraryView(false);
      setStep(0);
    });
  }

  function chooseSuggestion(song) {
    const term = song.title + ' - ' + song.artist;
    setQuery(term);
    setSuggestions(null);
    search(term);
  }

  function handleSearchKey(event) {
    if (composingQuery || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && searchFocused) {
      event.preventDefault();
      setSearchFocused(false);
      setActiveSuggestion(-1);
    } else if (showSuggestions && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const count = typedSuggestions.length;
      setActiveSuggestion(index => event.key === 'ArrowDown' ? (index + 1) % count :
        index <= 0 ? count - 1 : index - 1);
    } else if (event.key === 'Enter' && showSuggestions && typedSuggestions[activeSuggestion]) {
      event.preventDefault();
      chooseSuggestion(typedSuggestions[activeSuggestion]);
    } else if (event.key === 'ArrowDown' && canSuggest && !searchFocused) {
      event.preventDefault();
      setSearchFocused(true);
    }
  }

  function applySavedDefaults() {
    const d = readDefaults();
    setSubtitleMode(d.subtitleMode || 'bilingual');
    setFontSize(readFontSize(d));
    setFontFamily(readFontFamily(d));
    setSubtitlePosition(d.subtitlePosition || 'bottom');
    setTheme(d.theme || 'classic');
    setFadeAudio(d.fadeAudio !== false);
    setExportMode(d.exportMode || 'both');
    setSaveSrt(Boolean(d.saveSrt));
    setPlaybackSpeed([0.85, 1, 1.15].includes(Number(d.playbackSpeed)) ? Number(d.playbackSpeed) : 1);
  }

  function saveChannelDefaults() {
    try {
      localStorage.setItem(DEFAULTS_KEY, JSON.stringify({
        subtitleMode, fontSize, fontFamily, subtitlePosition, theme, fadeAudio, exportMode, saveSrt, playbackSpeed,
        showSubtitleProgress
      }));
      setStatus('Đã lưu cài đặt mặc định của kênh.');
    } catch {
      setStatus('Không lưu được cài đặt mặc định.');
    }
  }

  function changeSubtitleProgress(event) {
    const enabled = event.target.checked;
    setShowSubtitleProgress(enabled);
    try {
      localStorage.setItem(DEFAULTS_KEY, JSON.stringify({ ...readDefaults(), showSubtitleProgress: enabled }));
    } catch {
      setStatus('Không lưu được tùy chọn thanh tiến độ phụ đề.');
    }
  }

  function select(song) {
    if (song === track && clip) { navigate(1); return; }
    const spotify = song.lookupUrl || song.source === 'spotify';
    act(spotify ? 'Đang tìm và kiểm tra bản thu cho bài Spotify…' : 'Đang lấy lời và mốc thời gian…', async () => {
      setSpotifyRetry(null);
      const data = await api.segment(song).catch(error => {
        if (spotify) {
          const message = error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
          setSpotifyRetry({ song, message });
          setStatus('');
          return null;
        }
        throw error;
      });
      if (!data) return;
      player.current?.pause();
      clearClip();
      setSegment(null);
      resetRangeMode();
      setTrack(song);
      if (Array.isArray(data.lines) && data.lines.some(l => l?.text?.trim())) {
        coveredAudioSpans.current = [[0, Math.max(data.duration || 0, 86400)]];
      }
      setCustomLines(makeLines(data.lines, nextLineId));
      setDisplayTitle(cleanSongTitle(data.title || '', data.artist || ''));
      setEditedTikTokCaption(null);
      setDisplayArtist(data.artist || '');
      setLyricOffset(0);
      applySavedDefaults();
      setSelectedLineIndex(0);
      setBackgroundImage('');
      setBackgroundPreviewUrl('');
      setRecording('');
      setSegment(data);
      if (data.duration > 0) setFullDuration(data.duration);
      const first = data.savedPreview?.start ?? Math.round(data.start * 1000) / 1000;
      const last = data.savedPreview?.end ?? Math.round(data.end * 1000) / 1000;
      setStart(String(first));
      setEnd(String(last));
      navigate(1);
      setPlaying(null);
    });
  }

  function openLocalAudio() {
    act('Đang đọc thông tin tệp nhạc…', async () => {
      const picked = await api.openLocalAudio();
      if (!picked) { setStatus(''); return; }
      setSpotifyRetry(null);
      player.current?.pause();
      clearClip();
      resetRangeMode();
      const seg = picked.segment;
      setTrack({ title: seg.title, artist: seg.artist });
      setSegment(seg);
      setCustomLines([]);
      setDisplayTitle(seg.title || '');
      setEditedTikTokCaption(null);
      setDisplayArtist(seg.artist || '');
      setLyricOffset(0);
      applySavedDefaults();
      setSelectedLineIndex(0);
      setBackgroundImage('');
      setBackgroundPreviewUrl('');
      setRecording(picked.name);
      setStart(String(seg.start));
      setEnd(String(seg.end));
      navigate(1);
    });
  }

  function clearClip() { player.current?.pause(); setClip(null); setPosition(0); setCutPlaying(false); setCutError(false); setCutLoaded(false); }
  function resetTimeline() {
    activePlayer.current = 'clip';
    setFullPosition(null);
    setFullLyrics(null);
    setFullDuration(0);
    setTimelineVersion(version => version + 1);
    setDraggingRange(false);
  }

  function resetRangeMode() {
    rangeRevision.current++;
    gpuSyncRef.current = '';
    manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';
    setGpuSyncState({ key: '', status: 'idle', detail: '' });
    editedRanges.current.clear();
    translationMemory.current.clear();
    coveredAudioSpans.current = [];
    manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';
    lyricsEdited.current = false;
    setLineUndo([]);
    automaticRange.current = null;
    resetTimeline();
    setCaptions(null);
    setManualRange(false);
    setCaptionError(false);
    setRangeTouched(false);
    setRecordingMissing(false);
  }

  function hydrateLinesWithMemory(rawRows) {
    return (rawRows || []).map(row => {
      const nk = normalizeKey(row.text);
      const mem = nk ? translationMemory.current.get(nk) : null;
      const tr = row.translation?.trim() ? row.translation : (mem?.tr || '');
      const manual = Boolean(row.manualTranslation || (tr && mem?.manual));
      return {
        id: row.id || nextLineId(),
        time: Number(row.time) || 0,
        text: row.text ?? '',
        translation: tr,
        manualTranslation: manual,
        ...(row.isUserAdded ? { isUserAdded: true } : {})
      };
    });
  }

  function isSpanCovered(a, b) {
    if (!(b > a)) return false;
    const spans = [...coveredAudioSpans.current].sort((x, y) => x[0] - y[0]);
    let cur = a;
    for (const [s, e] of spans) {
      if (s <= cur + 0.65 && e > cur) cur = e;
      if (cur >= b - 0.65) return true;
    }
    return false;
  }

  function recordCoveredSpan(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return;
    const next = [...coveredAudioSpans.current, [a, b]].sort((x, y) => x[0] - y[0]);
    const merged = [];
    for (const [s, e] of next) {
      if (!merged.length || s > merged.at(-1)[1] + 0.5) merged.push([s, e]);
      else merged.at(-1)[1] = Math.max(merged.at(-1)[1], e);
    }
    coveredAudioSpans.current = merged;
  }

  function changeRange(first, last) {
    if (first === start && last === end) return;
    for (const item of customLines) {
      const nk = normalizeKey(item.text);
      if (nk && item.translation?.trim()) {
        translationMemory.current.set(nk, { tr: item.translation, manual: Boolean(item.manualTranslation) });
      }
    }
    if (validRange && customLines.some(l => l.text?.trim())) {
      recordCoveredSpan(Number(start), Number(end));
    }

    setLineUndo([]);
    rangeRevision.current++;
    automaticRange.current = null;
    gpuSyncRef.current = '';
    setGpuSyncState({ key: '', status: 'idle', detail: '' });
    setStart(first);
    setEnd(last);
    setRangeTouched(false);
    setCaptionStatus('');
    setCaptionError(false);

    const nFirst = Number(first);
    const nLast = Number(last);
    const maxAllowed = Math.min(fullDuration || 86400, 86400);
    const nextValid = Boolean(String(first).trim() && String(last).trim() && nFirst >= 0 && nLast <= maxAllowed + 0.5 && nLast - nFirst >= 1);

    if (lyricsEdited.current && validRange && (captionsMatch || (!captions && manualRange))) {
      editedRanges.current.set(JSON.stringify([Number(start), Number(end)]), {
        lines: customLines, offset: lyricOffset,
        captions: captions || { captionRange: [Number(start), Number(end)], originalVietnamese }
      });
    }
    const saved = editedRanges.current.get(JSON.stringify([nFirst, nLast]));
    if (saved) {
      setCaptions({ ...(saved.captions || {}), captionRange: [nFirst, nLast] });
      setCustomLines(hydrateLinesWithMemory(saved.lines));
      setLyricOffset(saved.offset);
      setSelectedLineIndex(0);
      lyricsEdited.current = true;
      return;
    }

    // ZERO-RELOAD FAST PATH 1: Full-song timed lyrics available (`segment.lines` or `fullLyrics.lines`)
    const masterCatalog = (Array.isArray(segment?.lines) && segment.lines.some(l => l?.text?.trim()))
      ? segment.lines
      : ((Array.isArray(fullLyrics?.lines) && fullLyrics.lines.some(l => l?.text?.trim())) ? fullLyrics.lines : null);

    if (nextValid && masterCatalog) {
      const prevStart = Number(start);
      const prevEnd = Number(end);
      const hasPrevOverlap = Number.isFinite(prevStart) && Number.isFinite(prevEnd) && prevEnd > prevStart &&
        customLines.some(l => l?.text?.trim()) && Math.max(prevStart, nFirst) < Math.min(prevEnd, nLast);

      let mergedRows;
      if (hasPrevOverlap) {
        const kept = customLines.filter(l => {
          const t = shiftTime(l.time);
          return t >= prevStart - 0.4 && t <= prevEnd + 0.4 && (Boolean(l.text?.trim()) || t < prevEnd - 0.15);
        });
        const outside = masterCatalog.filter(l => {
          const t = Number(l.time) || 0;
          return t < prevStart - 0.35 || t > prevEnd - 0.1;
        });
        mergedRows = hydrateLinesWithMemory([...kept, ...outside]).sort((a, b) => a.time - b.time);
      } else {
        mergedRows = hydrateLinesWithMemory(masterCatalog).sort((a, b) => a.time - b.time);
      }

      const origVi = captions?.originalVietnamese ?? Boolean(segment?.originalVietnamese ?? fullLyrics?.originalVietnamese);
      const inNewRange = mergedRows.filter((line, idx, arr) =>
        Boolean(line.text?.trim()) &&
        shiftTime(line.time) < nLast &&
        (arr[idx + 1] ? shiftTime(arr[idx + 1].time) : Infinity) > nFirst
      );
      const needMoreTr = !origVi && inNewRange.some(l => !l.manualTranslation && !l.translation?.trim());

      recordCoveredSpan(0, Math.max(fullDuration || 0, 86400));
      setCustomLines(mergedRows);
      setCaptions(prev => ({
        ...(prev || {}),
        captionSource: prev?.captionSource || 'recording',
        captionRange: [nFirst, nLast],
        originalVietnamese: origVi,
        needsTranslation: needMoreTr
      }));
      if (!needMoreTr) {
        automaticRange.current = JSON.stringify([nFirst, nLast]);
      }
      lyricsEdited.current = false;
      return;
    }

    // ZERO-RELOAD FAST PATH 2: Trimming or adjusting within already-transcribed audio span
    if (nextValid && isSpanCovered(nFirst, nLast) && customLines.some(l => l.text?.trim())) {
      const hydrated = hydrateLinesWithMemory(customLines);
      const origVi = captions?.originalVietnamese ?? Boolean(segment?.originalVietnamese);
      const inNewRange = hydrated.filter((line, idx, arr) =>
        Boolean(line.text?.trim()) &&
        shiftTime(line.time) < nLast &&
        (arr[idx + 1] ? shiftTime(arr[idx + 1].time) : Infinity) > nFirst
      );
      const needMoreTr = !origVi && inNewRange.some(l => !l.manualTranslation && !l.translation?.trim());
      setCustomLines(hydrated);
      setCaptions(prev => ({
        ...(prev || {}),
        captionSource: prev?.captionSource || 'auto',
        captionRange: [nFirst, nLast],
        originalVietnamese: origVi,
        needsTranslation: needMoreTr
      }));
      if (!needMoreTr) {
        automaticRange.current = JSON.stringify([nFirst, nLast]);
      }
      return;
    }

    if (captions || manualRange) lyricsEdited.current = Boolean(saved);
  }

  function useSuggestedRange() {
    setManualRange(false);
    changeRange(String(segment.start), String(Math.min(segment.end, fullDuration || Infinity)));
  }

  function commitManualRange(first, last) {
    const nextStart = String(first);
    const nextEnd = String(last);
    if (nextStart === start && nextEnd === end) return;
    setManualRange(true);
    changeRange(nextStart, nextEnd);
  }

  function adjustRange(which, nextVal) {
    const first = Number(start);
    const last = Number(end);
    if (!Number.isFinite(first) || !Number.isFinite(last) || !Number.isFinite(nextVal)) return;
    if (which === 'start') {
      if (last < 1) return;
      const clamped = roundMark(Math.max(0, Math.min(last - 1, nextVal)));
      commitManualRange(clamped, end);
    } else {
      const clamped = roundMark(Math.max(first + 1, Math.min(fullDuration || 86400, 86400, nextVal)));
      commitManualRange(start, clamped);
    }
  }
  function cut(report = setStatus) {
    const first = Number(start);
    const last = Number(end);
    if (!validRange) {
      setRangeTouched(true);
      report(rangeMessage);
      return null;
    }
    return [first, last];
  }

  function chooseRecording() {
    act('', async () => {
      const picked = await api.pickAudio();
      if (!picked) return;
      rangeRevision.current++;
      automaticRange.current = null;
      resetTimeline();
      if (!recordingMissing) {
        editedRanges.current.clear();
        lyricsEdited.current = false;
        setCaptions({ captionRange: null });
        setCustomLines([]);
        setLyricOffset(0);
      }
      setCaptionError(false);
      setCaptionStatus('');
      setRecordingMissing(false);
      setSegment(picked.segment);
      setRecording(picked.name);
      clearClip();
    });
  }

  const shiftTime = time => Math.max(0, Math.round((time + lyricOffset) * 1000) / 1000);
  const toPayloadLines = (lines = customLines) => lines.map(item => ({
    time: shiftTime(item.time),
    text: item.text,
    translation: item.translation,
    manualTranslation: item.manualTranslation
  }));

  function editLine(id, field, value) {
    lyricsEdited.current = true;
    setCustomLines(previous => previous.map(item => {
      if (item.id !== id) return item;
      const updated = {
        ...item,
        isUserAdded: true,
        [field]: value,
        ...(field === 'translation' && { manualTranslation: true })
      };
      const nk = normalizeKey(updated.text);
      if (nk && updated.translation?.trim()) {
        translationMemory.current.set(nk, { tr: updated.translation, manual: Boolean(updated.manualTranslation) });
      }
      return updated;
    }));
  }

  function shiftSingleLine(id, nextTime) {
    const safeTime = Math.max(0, Math.round(nextTime * 1000) / 1000);
    const line = customLines.find(item => item.id === id);
    if (!line || line.time === safeTime) return;
    setLineUndo(previous => [...previous, { line, timeOnly: true }]);
    manualTimePinnedRef.current = true;
    lyricsEdited.current = true;
    setCustomLines(previous => previous
      .map(item => item.id === id ? { ...item, time: safeTime } : item)
      .sort((a, b) => a.time - b.time));
  }

  function removeLine(id) {
    const index = customLines.findIndex(item => item.id === id);
    if (index < 0) return;
    setLineUndo(previous => [...previous, { line: customLines[index], index }]);
    lyricsEdited.current = true;
    setCustomLines(previous => previous.filter(item => item.id !== id));
  }

  function undoLineEdit() {
    const edit = lineUndo.at(-1);
    if (!edit) return;
    setLineUndo(previous => previous.slice(0, -1));
    lyricsEdited.current = true;
    if (edit.snapshot) {
      setCustomLines(edit.snapshot);
      return;
    }
    setCustomLines(previous => {
      if (edit.index !== undefined) {
        const restored = [...previous];
        restored.splice(edit.index, 0, edit.line);
        return restored.sort((a, b) => a.time - b.time);
      }
      return previous.filter(item => item.id !== edit.secondId).map(item => {
        if (item.id !== edit.line.id) return item;
        return edit.timeOnly ? { ...item, time: edit.line.time } : edit.line;
      }).sort((a, b) => a.time - b.time);
    });
  }

  function mergeWithNextLine(line) {
    const idx = customLines.findIndex(l => l.id === line.id);
    if (idx < 0) return;
    let nextIdx = idx + 1;
    while (nextIdx < customLines.length && !customLines[nextIdx].text?.trim() && !customLines[nextIdx].translation?.trim() && !customLines[nextIdx].isUserAdded) {
      nextIdx++;
    }
    if (nextIdx >= customLines.length) {
      setCaptionStatus('Không có dòng kế tiếp để gộp.');
      return;
    }
    const nextRow = customLines[nextIdx];
    const joinClean = (a, b) => [String(a || '').replace(/\s*\r?\n\s*/g, ' ').trim(), String(b || '').replace(/\s*\r?\n\s*/g, ' ').trim()].filter(Boolean).join(' ');
    const mergedOrig = wrapTwoLinesSmart(joinClean(line.text, nextRow.text), 44);
    const mergedTrans = wrapTwoLinesSmart(joinClean(line.translation, nextRow.translation), 42);
    setLineUndo(prev => [...prev, { snapshot: customLines }]);
    lyricsEdited.current = true;
    setCustomLines(prev => prev
      .filter((_, i) => i !== nextIdx && !(i > idx && i < nextIdx))
      .map(item => item.id === line.id ? {
        ...item,
        text: mergedOrig,
        translation: mergedTrans,
        manualTranslation: item.manualTranslation || nextRow.manualTranslation
      } : item));
    setCaptionStatus('Đã gộp liền 2 dòng bị đứt câu (Ctrl+Z để hoàn tác).');
  }

  function addLineAtCurrent() {
    if (!acceptManualLyrics()) return;
    lyricsEdited.current = true;
    const rawTime = Math.max(0, roundMark(currentMark() - lyricOffset));
    const id = nextLineId();
    setCustomLines(previous => [
      ...previous,
      { id, time: rawTime, text: '', translation: '', manualTranslation: false, isUserAdded: true }
    ].sort((a, b) => a.time - b.time));
  }

  function splitLine(line) {
    const idx = customLines.findIndex(l => l.id === line.id);
    if (idx < 0) return;
    const next = customLines[idx + 1];
    const [orig1, orig2] = splitTextMid(line.text);
    const [tr1, tr2] = splitTextMid(line.translation);
    const totalLen = Math.max(1, orig1.length + orig2.length);
    const ratio = Math.min(0.72, Math.max(0.28, orig1.length / totalLen));
    const span = next ? Math.max(0.6, next.time - line.time) : 2.6;
    const nextTime = Math.round((line.time + span * ratio) * 1000) / 1000;
    if (!orig2 || nextTime <= line.time || (next && nextTime >= next.time) ||
        shiftTime(nextTime) <= shiftTime(line.time) || shiftTime(nextTime) >= Number(end)) {
      setCaptionStatus('Cần ít nhất hai cụm từ và đủ thời gian để tách câu.');
      return;
    }
    const second = { id: nextLineId(), time: nextTime, text: orig2, translation: tr2, manualTranslation: line.manualTranslation };
    setLineUndo(previous => [...previous, { line, secondId: second.id }]);
    lyricsEdited.current = true;
    setCustomLines(previous => previous
      .flatMap(item => item.id === line.id ? [{ ...item, text: orig1, translation: tr1 }, second] : [item])
      .sort((a, b) => a.time - b.time));
  }

  function splitAllLongLines() {
    let wrappedCount = 0;
    let splitCount = 0;
    const snapshot = customLines;
    const next = [];
    for (let i = 0; i < customLines.length; i++) {
      const line = customLines[i];
      const inRange = shiftTime(line.time) < Number(end) &&
        (customLines[i + 1] ? shiftTime(customLines[i + 1].time) : Infinity) > Number(start);
      const longOrig = isLineTooLong(line.text);
      const longTrans = !originalVietnamese && isLineTooLong(line.translation);
      if (inRange && (longOrig || longTrans)) {
        const plainOrig = String(line.text || '').replace(/\s*\r?\n\s*/g, ' ').trim();
        const plainTrans = String(line.translation || '').replace(/\s*\r?\n\s*/g, ' ').trim();
        if (plainOrig.length <= 88 && plainTrans.length <= 88) {
          const wOrig = plainOrig.length > 44 ? wrapTwoLinesSmart(plainOrig, 44) : plainOrig;
          const wTrans = !originalVietnamese && plainTrans.length > 40 ? wrapTwoLinesSmart(plainTrans, 40) : plainTrans;
          if (wOrig !== line.text || wTrans !== line.translation) {
            wrappedCount++;
            next.push({ ...line, text: wOrig, translation: wTrans });
            continue;
          }
        }
        const nextRow = customLines[i + 1];
        const [orig1, orig2] = splitTextMid(plainOrig);
        const [tr1, tr2] = splitTextMid(plainTrans);
        const ratio = Math.min(0.72, Math.max(0.28, orig1.length / Math.max(1, orig1.length + orig2.length)));
        const span = nextRow ? Math.max(0.6, nextRow.time - line.time) : 2.8;
        const nextTime = Math.round((line.time + span * ratio) * 1000) / 1000;
        if (orig2 && nextTime > line.time && (!nextRow || nextTime < nextRow.time) && shiftTime(nextTime) < Number(end)) {
          splitCount++;
          next.push({ ...line, text: wrapTwoLinesSmart(orig1, 44), translation: wrapTwoLinesSmart(tr1, 40) });
          next.push({ id: nextLineId(), time: nextTime, text: wrapTwoLinesSmart(orig2, 44), translation: wrapTwoLinesSmart(tr2, 40), manualTranslation: line.manualTranslation });
          continue;
        }
      }
      next.push(line);
    }
    if (!wrappedCount && !splitCount) {
      setCaptionStatus('Các câu đã vừa khung 2 dòng, không cần tách thêm.');
      return;
    }
    setLineUndo(prev => [...prev, { snapshot }]);
    lyricsEdited.current = true;
    setCustomLines(next.sort((a, b) => a.time - b.time));
    setCaptionStatus(`Đã căn gọn ${wrappedCount + splitCount} câu dài (Ctrl+Z nếu muốn hoàn tác).`);
  }

  function copyClipTimestamps() {
    const title = displayTitle.trim() || segment?.title || '';
    const artist = displayArtist.trim() || segment?.artist || '';
    const first = Number(start);
    const last = Number(end);
    const dur = Number.isFinite(first) && Number.isFinite(last) ? Math.max(0, last - first) : 0;
    const text = [
      [title, artist].filter(Boolean).join(' - '),
      `Mốc giây: ${formatMark(first)} → ${formatMark(last)} (Độ dài: ${formatMark(dur)})`
    ].filter(Boolean).join('\n');
    navigator.clipboard.writeText(text)
      .then(() => setStatus('Đã chép mốc giây (.txt).'))
      .catch(() => setStatus('Không chép được vào bộ nhớ tạm.'));
  }

  const doneKeySet = React.useMemo(() => {
    const set = new Set();
    const add = value => { const k = normalizeKey(value); if (k.length >= 3) set.add(k); };
    for (const base of localBases) add(base);
    for (const file of library) add(file.name.replace(/(?: - (?:VHS|Tiktok Music|Tiktok))?(?: - co nhac)?\.mp4$/i, ''));
    for (const item of doneItems) {
      if (item?.base) add(item.base);
      if (item?.title) add(item.title + ' ' + (item.artist || ''));
    }
    return set;
  }, [localBases, library, doneItems]);

  function isSongDone(song) {
    if (!song) return false;
    const rawTitle = cleanSongTitle(song.source === 'youtube' ? (song.videoTitle || song.title) : song.title, song.artist);
    const kFull = normalizeKey(rawTitle + ' ' + (song.artist || ''));
    const kTitle = normalizeKey(rawTitle);
    if (!kTitle || kTitle.length < 3) return false;
    if (doneKeySet.has(kFull) || doneKeySet.has(kTitle)) return true;
    for (const key of doneKeySet) {
      if (key.includes(kTitle) && (!song.artist || key.includes(normalizeKey(String(song.artist).split(',')[0])))) return true;
    }
    return false;
  }

  function togglePosted(file) {
    const base = file.name.replace(/(?: - co nhac)?\.mp4$/i, '');
    const nextVal = !postedMap[base];
    api.setPosted?.(file.name, nextVal).then(res => {
      if (res?.posted) setPostedMap(res.posted);
      if (typeof res?.driveSynced === 'boolean') setDriveSynced(res.driveSynced);
      setStatus(nextVal ? 'Đã đánh dấu video là Đã đăng.' : 'Đã chuyển video về Chưa đăng.');
    }).catch(err => setStatus(err.message));
  }

  function copyOriginalExcerpt() {
    const src = excerpt.map(l => String(l.text || '').replace(/\s*\r?\n\s*/g, ' ').trim()).filter(Boolean);
    if (!src.length) {
      setStatus('Chưa có lời gốc trong đoạn này để chép.');
      return;
    }
    navigator.clipboard.writeText(src.join('\n'))
      .then(() => setStatus(`Đã chép ${src.length} dòng lời gốc vào bộ nhớ tạm.`))
      .catch(() => setStatus('Không chép được vào bộ nhớ tạm.'));
  }

  function applyPastedTranslations(event) {
    event.preventDefault();
    const rows = pasteTransText.split(/\r?\n/).map(r => r.replace(/^\s*(?:\[?\d+\]?[.):\-]\s*)/, '').trim()).filter(Boolean);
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

  function applyPastedLyrics(event) {
    event.preventDefault();
    const rows = pasteText.split(/\r?\n/).map(r => r.trim()).filter(Boolean);
    if (!rows.length) return;
    if (!acceptManualLyrics()) return;
    lyricsEdited.current = true;
    const first = Number(start) || 0;
    const last = Number(end) || (first + rows.length * 2);
    const stepSec = rows.length > 1 ? Math.max(0.5, (last - first) / rows.length) : 2;
    const nextLines = rows.map((text, i) => ({
      id: nextLineId(),
      time: Math.round((first + i * stepSec) * 1000) / 1000,
      text,
      translation: '',
      manualTranslation: false
    }));
    setLineUndo([]);
    setCustomLines(nextLines);
    setLyricOffset(0);
    setSelectedLineIndex(0);
    manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';
    gpuSyncRef.current = '';
    setPasteText('');
    pasteDialog.current?.close();
    setStatus(`Đã tách ${nextLines.length} câu hát. Bấm phím M khi nghe thử để gán nhịp nhanh.`);
  }

  function acceptManualLyrics() {
    const range = cut(setCaptionStatus);
    if (!range) return false;
    if (!captionsStale && !captionError && !captions?.needsTranslation) return true;
    automaticRange.current = JSON.stringify(range);
    if (captionsStale) setCustomLines([]);
    setCaptions({ captionRange: range, originalVietnamese: captionsStale ? false : originalVietnamese });
    setCaptionError(false);
    setCaptionStatus('Đang dùng lời bạn nhập cho đoạn này.');
    return true;
  }

  function showLine(time) {
    if (player.current?.paused && fullPlayer.current?.paused !== false) seekCut(time);
  }

  async function translateRange(first, last, linesSource, report = setStatus, replaceAutomatic = false,
    captionData = captionsMatch ? captions : null, offset = lyricOffset) {
    const revision = rangeRevision.current;
    const timeFor = time => Math.max(0, Math.round((time + offset) * 1000) / 1000);
    report('Đang dịch lời sang tiếng Việt…');
    const sentTimeById = new Map(linesSource.map(item => [item.id, timeFor(item.time)]));
    const payload = linesSource.map(item => ({ ...item, time: sentTimeById.get(item.id) }));
    const translated = await api.translate(first, last, replaceAutomatic ? { forceRefresh: true } : {}, false, offset, payload, captionData);
    if (revision !== rangeRevision.current) return;
    const usedFallback = Array.isArray(translated) && translated.some(item => item?.fallback);
    const exactTransMap = new Map(translated.map(item => [Number(item.time), item.text]));
    const normTextTransMap = new Map();
    for (const srcItem of payload) {
      const trTxt = exactTransMap.get(Number(srcItem.time));
      const nk = normalizeKey(srcItem.text);
      if (trTxt && nk) normTextTransMap.set(nk, trTxt);
    }
    const lookupTranslation = item => {
      const origSent = sentTimeById.get(item.id);
      if (origSent !== undefined && exactTransMap.has(Number(origSent))) return exactTransMap.get(Number(origSent));
      const curT = Number(timeFor(item.time));
      if (exactTransMap.has(curT)) return exactTransMap.get(curT);
      const nk = normalizeKey(item.text);
      if (nk && normTextTransMap.has(nk)) return normTextTransMap.get(nk);
      for (const [kTime, valText] of exactTransMap.entries()) {
        if (Math.abs(kTime - curT) < 0.48) return valText;
      }
      return undefined;
    };
    setCustomLines(previous => previous.map(item => {
      const matched = lookupTranslation(item);
      const nk = normalizeKey(item.text);
      if (matched && nk && !item.manualTranslation) {
        if (!usedFallback || !translationMemory.current.has(nk)) {
          translationMemory.current.set(nk, { tr: matched, manual: false, fallback: usedFallback });
        }
      }
      if (matched && !item.manualTranslation && (replaceAutomatic || !item.translation.trim())) {
        return { ...item, translation: matched };
      }
      return item;
    }));
    const engineName = Array.isArray(translated) ? translated.find(it => it?.engine)?.engine : '';
    report(usedFallback
      ? '✓ Đã dịch tự động qua cổng dự phòng (Khóa AI đang nghỉ 429 — có thể Xuất ngay).'
      : (engineName && !/^gemini-/i.test(engineName) ? `✓ Đã dịch xong qua ${engineName}.` : '✓ Đã cập nhật bản dịch tiếng Việt.'));
  }

  function translate() {
    const range = cut();
    if (!range) return;
    const linesForTranslation = customLines.map(item =>
      item.manualTranslation ? item : { ...item, translation: '' }
    );
    act('Đang dịch lời sang tiếng Việt…',
      async () => {
        await translateRange(...range, linesForTranslation, setStatus, true);
        setCaptionError(false);
        setCaptions(previous => previous?.needsTranslation ? { ...previous, needsTranslation: false } : previous);
      });
  }

  const [gpuSyncState, setGpuSyncState] = useState({ key: '', status: 'idle', detail: '' });
  const gpuSyncRef = useRef('');

  const hasHallucinationSpam = rows => Array.isArray(rows) && rows.some(l =>
    /ghiền\s*mì\s*gõ|subscribe\s*cho\s*kênh|bỏ\s*lỡ\s*những\s*video|amara\.org/i.test(String(l?.text || ''))
  );

  async function runGpuSync(manual = false) {
    const range = cut(manual ? setCaptionStatus : () => {});
    if (!range || recordingMissing) return;
    const [first, last] = range;
    const poisoned = hasHallucinationSpam(excerpt);
    if (poisoned || (manual && !excerpt.length)) {
      loadCaptions('auto');
      return;
    }
    if (!manual && manualTimePinnedRef.current) return;

    const rangeKey = `${first}-${last}`;
    const hasLocalClip = Boolean(clip?.url && !clip?.streaming);
    const revision = rangeRevision.current;
    gpuSyncRef.current = rangeKey;
    gpuSyncInFlightRef.current = true;
    setGpuSyncState({ key: rangeKey, status: 'syncing', detail: '⚡ Đang tự động khớp giọng hát trên GPU…' });
    if (manual) setCaptionStatus('⚡ Đang căn khớp mốc phụ đề theo giọng hát trên GPU…');

    try {
      const snapshot = customLines;
      const payloadLines = customLines.map(item => ({ ...item, time: shiftTime(item.time) }));
      const res = await api.alignCaptions?.(first, last, payloadLines, false);
      if (revision !== rangeRevision.current) return;

      if (res?.pendingAudio) {
        gpuSyncRef.current = '';
        setGpuSyncState({ key: '', status: 'idle', detail: '' });
        return;
      }
      if (!manual && manualTimePinnedRef.current) {
        setGpuSyncState({ key: rangeKey, status: 'idle', detail: 'Giữ nguyên mốc bạn vừa chỉnh tay.' });
        return;
      }
      if (!res?.aligned || !Array.isArray(res.lines) || !res.lines.length) {
        // If local audio wasn't ready yet when this attempt started, clear gpuSyncRef so it auto-retries when timeline.wav lands!
        if (!hasLocalClip && !manual) {
          gpuSyncRef.current = '';
        }
        const msg = res?.reason || 'Giữ nguyên mốc phụ đề hiện tại.';
        setGpuSyncState({ key: hasLocalClip ? rangeKey : '', status: 'idle', detail: msg });
        if (manual) setCaptionStatus(msg);
        return;
      }

      if (manual) {
        manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';
        setLineUndo(prev => [...prev, { snapshot }]);
      }

      if (!res.reselected) {
        const timeById = new Map(res.lines.filter(r => r.id).map(r => [r.id, Number(r.time)]));
        setCustomLines(prev => prev
          .map((item, idx) => {
            const nextT = timeById.has(item.id) ? timeById.get(item.id) : Number(res.lines[idx]?.time ?? item.time);
            const nk = normalizeKey(item.text);
            const mem = nk ? translationMemory.current.get(nk) : null;
            const tr = item.translation?.trim() ? item.translation : (mem?.tr || '');
            return {
              ...item,
              time: Number.isFinite(nextT) ? nextT : item.time,
              translation: tr,
              manualTranslation: Boolean(item.manualTranslation || (tr && mem?.manual))
            };
          })
          .sort((a, b) => a.time - b.time));
        setLyricOffset(0);
      } else {
        let builtLines = [];
        setCustomLines(prev => {
          const prevTrans = new Map();
          for (const item of prev) {
            const k = normalizeKey(item.text);
            if (k && item.translation?.trim()) prevTrans.set(k, { tr: item.translation, manual: item.manualTranslation });
          }
          builtLines = res.lines.map(row => {
            const nk = normalizeKey(row.text);
            const hit = prevTrans.get(nk) || (nk ? translationMemory.current.get(nk) : null);
            return {
              id: nextLineId(),
              time: Number(row.time) || 0,
              text: row.text ?? '',
              translation: row.translation || hit?.tr || '',
              manualTranslation: Boolean(row.manualTranslation || hit?.manual)
            };
          }).sort((a, b) => a.time - b.time);
          return builtLines;
        });
        setLyricOffset(0);
        if (res.originalVietnamese) {
          setCaptions(prev => ({ ...(prev || {}), captionRange: [first, last], originalVietnamese: true }));
        } else if (!originalVietnamese) {
          const needTr = builtLines.some(l => l.text.trim() && !l.translation.trim() && l.time < last);
          if (needTr) {
            automaticRange.current = null;
          }
        }
      }

      const off = Number(res.offset) || 0;
      const offText = Math.abs(off) >= 0.05 ? ` (bù ${off > 0 ? '+' : ''}${off.toFixed(2)}s)` : ' (chuẩn từng câu)';
      const devText = res.device ? ` · ${res.device}` : '';
      const summary = `⚡ Đã tự khớp giọng GPU${offText}`;
      setGpuSyncState({ key: rangeKey, status: 'synced', detail: summary + devText });
      if (manual) setCaptionStatus(summary + '.');
    } catch (err) {
      if (revision !== rangeRevision.current) return;
      if (!hasLocalClip && !manual) {
        gpuSyncRef.current = '';
      }
      const cleanMsg = (err?.message || '').replace(/^Error invoking remote method '[^']+': Error: /, '');
      setGpuSyncState({ key: '', status: 'idle', detail: cleanMsg });
      if (manual) setCaptionStatus(cleanMsg || 'Chưa căn khớp được bằng GPU.');
    } finally {
      gpuSyncInFlightRef.current = false;
    }
  }

  function loadCaptions(source, translationOnly = false) {
    const range = cut(setCaptionStatus);
    if (!range || pending.current || recordingMissing) return;
    const revision = rangeRevision.current;
    const current = () => revision === rangeRevision.current;
    const report = message => { if (current()) { setCaptionStatus(message); setStatus(message); } };
    automaticRange.current = JSON.stringify(range);
    setCaptionTask(true);
    setCaptionError(false);
    const progress = {
      auto: 'Đang lấy lời cho đoạn đã chọn…',
      youtube: 'Đang lấy phụ đề YouTube…',
      whisper: '⚡ Đang tách giọng hát & khớp mốc từng từ bằng GPU (faster-whisper)…',
      audio: 'Đang chuẩn bị âm thanh và chép lời bằng Gemini…',
      video: 'Đang tải video và đọc chữ trong hình bằng Gemini…'
    };
    act(translationOnly ? 'Đang thử dịch lại…' : progress[source], async () => {
      setStatus('');
      try {
        let data = captions;
        let lines = customLines;
        if (!translationOnly) {
          let fetchRange = range;
          let mergeMode = 'replace';
          let boundarySec = 0;
          if (source === 'auto' && customLines.some(l => l.text?.trim()) && coveredAudioSpans.current.length > 0) {
            const ov = coveredAudioSpans.current.find(([cs, ce]) => Math.max(cs, range[0]) < Math.min(ce, range[1]) - 0.5);
            if (ov) {
              const [cs, ce] = ov;
              if (range[0] >= cs - 0.5 && range[1] > ce + 0.5) {
                boundarySec = ce;
                fetchRange = [roundMark(Math.max(0, Math.min(ce - 0.15, range[1] - 1.2))), range[1]];
                mergeMode = 'append_tail';
              } else if (range[1] <= ce + 0.5 && range[0] < cs - 0.5) {
                boundarySec = cs;
                fetchRange = [range[0], roundMark(Math.max(cs + 0.15, range[0] + 1.2))];
                mergeMode = 'prepend_head';
              }
            }
          }

          const response = await api.captions(...fetchRange, source);
          if (!current()) return;
          const { lines: fetched, ...metadata } = response;
          if (metadata.captionRange && (Math.abs(metadata.captionRange[0] - fetchRange[0]) > 1.0 || Math.abs(metadata.captionRange[1] - fetchRange[1]) > 3.0)) {
            throw new Error('Phụ đề trả về sai mốc. Hãy thử lại.');
          }

          const freshRows = hydrateLinesWithMemory(makeLines(fetched, nextLineId)).map(r =>
            lyricOffset ? { ...r, time: roundMark(Math.max(0, r.time - lyricOffset)) } : r
          );

          if (mergeMode === 'append_tail') {
            const keptHead = hydrateLinesWithMemory(customLines).filter(l => {
              const t = shiftTime(l.time);
              return t < fetchRange[0] + 0.05 && (Boolean(l.text?.trim()) || t < boundarySec - 0.25);
            });
            lines = [...keptHead, ...freshRows].sort((a, b) => a.time - b.time);
          } else if (mergeMode === 'prepend_head') {
            const trimmedHead = freshRows.filter(l => shiftTime(l.time) < boundarySec - 0.05);
            const keptTail = hydrateLinesWithMemory(customLines).filter(l => shiftTime(l.time) >= boundarySec - 0.05);
            lines = [...trimmedHead, ...keptTail].sort((a, b) => a.time - b.time);
          } else {
            const preservedOutside = hydrateLinesWithMemory(customLines).filter(l => {
              const t = shiftTime(l.time);
              return Boolean(l.text?.trim()) && (t < range[0] - 0.35 || t > range[1] + 0.35);
            });
            lines = [...preservedOutside, ...freshRows].sort((a, b) => a.time - b.time);
          }

          recordCoveredSpan(range[0], range[1]);
          if (metadata.captionSource === 'lrclib' || metadata.captionSource === 'youtube') {
            recordCoveredSpan(0, Math.max(fullDuration || 0, 86400));
          }
          const activeInClip = lines.filter((l, idx, arr) =>
            Boolean(l.text?.trim()) && shiftTime(l.time) < range[1] &&
            (arr[idx + 1] ? shiftTime(arr[idx + 1].time) : Infinity) > range[0]
          );
          data = {
            ...metadata,
            captionRange: range,
            needsTranslation: !metadata.originalVietnamese && activeInClip.some(line => !line.translation.trim())
          };
          lyricsEdited.current = false;
          editedRanges.current.delete(JSON.stringify(range));
          setCaptions(data);
          setLineUndo([]);
          setCustomLines(lines);
          if (metadata.gpuAligned) {
            const rKey = `${range[0]}-${range[1]}`;
            const off = Number(metadata.gpuOffset) || 0;
            const offTxt = Math.abs(off) >= 0.05 ? ` (bù ${off > 0 ? '+' : ''}${off.toFixed(2)}s)` : ' (chuẩn từng câu)';
            gpuSyncRef.current = rKey;
            setGpuSyncState({ key: rKey, status: 'synced', detail: `⚡ Đã tự khớp giọng GPU${offTxt}` });
          }
          setLyricOffset(0);
          setSelectedLineIndex(0);
        }
        const count = lines.filter(line => line.text.trim()).length;
        if (count && !data.originalVietnamese) {
          await translateRange(...range, lines, report, false, data, translationOnly ? lyricOffset : 0);
        }
        if (!current()) return;
        setCaptions(previous => ({ ...previous, needsTranslation: false }));
        report(count ? `Đã cập nhật ${count} dòng phụ đề cho đoạn này.` : 'Đoạn này không có lời.');
      } catch (error) {
        if (current()) setCaptionError(true);
        throw error;
      } finally {
        setCaptionTask(false);
      }
    }, report);
  }

  function swapPronouns() {
    const range = cut();
    if (!range) return;
    act('Đang đối chiếu cách xưng hô…', async () => {
      const changed = await api.translate(...range, {}, true, lyricOffset, toPayloadLines(), captionsMatch ? captions : null);
      if (!changed.length) {
        setStatus('Chưa tìm thấy chỗ xưng hô anh hoặc em đủ rõ để đổi.');
        return;
      }
      setCustomLines(previous => previous.map(item => {
        const hit = changed.find(c => c.time === shiftTime(item.time));
        return hit ? { ...item, translation: hit.text, manualTranslation: true } : item;
      }));
      setStatus(`Đã đổi đại từ ở ${changed.length} dòng phụ đề.`);
    });
  }

  function buildExportOptions(includeSnapshot = false) {
    const title = displayTitle.trim() || segment.title;
    const artist = displayArtist.trim() || segment.artist;
    const payload = audioOnly ? [] : toPayloadLines();
    return {
      title,
      artist,
      subtitleMode,
      fontSize,
      fontFamily,
      subtitlePosition,
      showSubtitleProgress,
      fadeAudio,
      exportMode,
      playbackSpeed,
      theme,
      backgroundImage,
      saveSrt,
      customLines: payload,
      captions: captionsMatch ? captions : null,
      draft: {
        track,
        segment,
        start,
        end,
        lyricOffset,
        displayTitle: title,
        displayArtist: artist,
        tiktokCaption,
        subtitleMode,
        fontSize,
        fontFamily,
        subtitlePosition,
        showSubtitleProgress,
        theme,
        backgroundImage,
        fadeAudio,
        exportMode,
        playbackSpeed,
        saveSrt,
        customLines,
        captions,
        manualRange
      },
      ...(includeSnapshot && {
        segmentSnapshot: {
          title: segment.title,
          artist: segment.artist,
          lines: segment.lines,
          source: segment.source,
          duration: segment.duration,
          youtubeId: segment.youtubeId,
          recordingUrl: segment.recordingUrl,
          sourceUrl: segment.sourceUrl || track?.sourceUrl,
          lookupUrl: segment.lookupUrl || track?.lookupUrl,
          originalVietnamese: segment.originalVietnamese
        }
      })
    };
  }

  function exportVideo() {
    if (exportBlockedReason) {
      setStatus(exportBlockedReason);
      return;
    }
    const range = cut();
    if (!range || (!canExportRemoteDraft && !audioOnly && !excerpt.some(line => line.text.trim()))) {
      if (range) setStatus('Đoạn xuất cần có lời kèm mốc.');
      return;
    }
    const options = buildExportOptions(false);
    player.current?.pause();
    clearClip();
    setResult(null);
    const message = canExportRemoteDraft && !recording ? 'Đang tìm bản thu…' :
      audioOnly || originalVietnamese ? 'Đang dựng MP4…' : 'Đang rà bản dịch và dựng MP4…';
    setStatus(message);
    navigate(2);
    act(message, async () => {
      console.info('[export] request', { title: options.title, artist: options.artist,
        sourceUrl: options.segmentSnapshot?.sourceUrl || options.draft?.track?.sourceUrl,
        lookupUrl: options.draft?.track?.lookupUrl, recordingMissing });
      const output = await api.export(...range, {}, lyricOffset, options);
      if (output.reviewedTranslations?.length) {
        setCustomLines(previous => previous.map(item => {
          if (item.manualTranslation) return item;
          const hit = output.reviewedTranslations.find(r => r.time === shiftTime(item.time));
          return hit ? { ...item, translation: hit.text } : item;
        }));
      }
      setResult({ ...output, title: options.title, artist: options.artist, theme: options.theme, backgroundImage: options.backgroundImage, tiktokCaption: options.draft.tiktokCaption });
      setStatus(output.warning || (output.reviewedTranslations?.length
        ? 'Đã xuất video và cập nhật bản dịch sau khi rà.' : 'Đã xuất video.'));
      setLibrary(await api.library());
      refreshSyncState();
    });
  }

  function enqueueExport() {
    if (exportBlocked) return;
    const range = cut();
    if (!range || (!audioOnly && !excerpt.some(line => line.text.trim()))) {
      if (range) setStatus('Đoạn xuất cần có lời kèm mốc.');
      return;
    }
    const options = buildExportOptions(true);
    act('', async () => {
      options.recordingToken = await api.queueRecording();
      const id = nextLineId();
      setQueue(prev => [...prev, { id, title: options.title, artist: options.artist, start: range[0], end: range[1], options }]);
      setStatus(`Đã đưa "${options.title}" vào hàng đợi (${queue.length + 1} bài).`);
    });
  }

  function runQueue() {
    if (!queue.length) return;
    const items = [...queue];
    act(`Đang xuất hàng đợi (1/${items.length}): ${items[0].title}…`, async () => {
      const failed = [];
      let succeeded = 0;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        setStatus(`Đang xuất hàng đợi (${i + 1}/${items.length}): ${item.title}…`);
        try {
          await api.export(item.start, item.end, {}, 0, item.options);
          succeeded++;
          setQueue(prev => prev.filter(q => q.id !== item.id));
          setLibrary(await api.library());
        } catch (err) {
          failed.push(item.title);
          console.error('[queue] failed:', item.title, err);
        }
      }
      setStatus(failed.length
        ? `Đã xuất ${succeeded}/${items.length} video. Lỗi (${failed.length}): ${failed.join(', ')}.`
        : `Đã xuất xong toàn bộ ${items.length} video trong hàng đợi.`);
    });
  }

  const canAutoResolveRecording = Boolean(
    recordingMissing && segment?.source !== 'local' &&
    (segment?.lookupUrl || segment?.sourceUrl || track?.lookupUrl || track?.sourceUrl ||
      (segment?.title && segment?.artist) || (track?.title && track?.artist))
  );
  const exportBlocked = busy || draggingRange || !validRange || captionsStale || captionError || captions?.needsTranslation ||
    (recordingMissing && !canAutoResolveRecording);
  const canExportRemoteDraft = Boolean(segment && reopenedDraftSegment.current === segment &&
    segment.source !== 'local' && segment.title?.trim() && segment.artist?.trim());
  let exportBlockedReason = '';
  if (busy) exportBlockedReason = 'Đang xử lý tác vụ khác.';
  else if (draggingRange) exportBlockedReason = 'Thả tay kéo để chốt đoạn xuất.';
  else if (!validRange) exportBlockedReason = rangeMessage;
  else if (!canExportRemoteDraft && exportBlocked) {
    exportBlockedReason = recordingMissing && !canAutoResolveRecording
      ? 'Cần bản thu để xuất video.' : 'Phụ đề hoặc bản dịch của đoạn này chưa sẵn sàng.';
  }
  const audioOnly = Boolean((segment?.youtubeId || segment?.recordingUrl) && !customLines.some(line => line.text.trim()));
  const excerpt = customLines.filter((line, index, lines) =>
    (Boolean(line.text?.trim()) || Boolean(line.translation?.trim()) || Boolean(line.isUserAdded)) &&
    shiftTime(line.time) < Number(end) &&
    (lines[index + 1] ? shiftTime(lines[index + 1].time) : Infinity) > Number(start));

  useEffect(() => {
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
  }, [step, libraryView, busy, draggingRange, segment, fullLyrics, customLines, excerpt.length, captionError, start, end, captions, manualRange, recordingMissing, validRange]);

  useEffect(() => {
    // Wait until audio (`clip?.url`) is ready so Step 1 startup & Gemini translation run with zero competition!
    if (step !== 1 || libraryView || !clip?.url || !validRange || captionTask || draggingRange || recordingMissing) return;
    if (!excerpt.length) return;
    if (hasHallucinationSpam(excerpt)) {
      automaticRange.current = null;
      setCustomLines([]);
      setCaptions(null);
      return;
    }
    if (manualTimePinnedRef.current) return;
    const rangeKey = `${Number(start)}-${Number(end)}`;
    if (gpuSyncRef.current === rangeKey) return;
    // Prefer local decoded audio (`!clip.streaming`, ~0.25s); if only remote stream exists, wait 1.4s in case timeline.wav is finishing
    const waitMs = clip.streaming ? 1400 : 120;
    const timer = setTimeout(() => {
      if (gpuSyncRef.current !== rangeKey && !manualTimePinnedRef.current && !draggingRange && !captionTask) {
        runGpuSync(false);
      }
    }, waitMs);
    return () => clearTimeout(timer);
  }, [step, libraryView, clip?.url, clip?.streaming, validRange, start, end, excerpt.length, captionTask, draggingRange, recordingMissing]);

  useEffect(() => {
    const duration = fullDuration || (!recording ? segment?.duration : 0);
    if (step !== 1 || libraryView || recordingMissing || !(duration >= 1)) return;
    let current = true;
    api.timedLyrics(duration).then(data => {
      if (!current) return;
      setFullLyrics(data);
      if (Array.isArray(data?.lines) && data.lines.some(l => l?.text?.trim())) {
        recordCoveredSpan(0, Math.max(duration, 86400));
        setCustomLines(prev => prev.some(l => l?.text?.trim()) ? prev : hydrateLinesWithMemory(makeLines(data.lines, nextLineId)));
      }
    }).catch(() => {
      if (current) setFullLyrics(null);
    });
    return () => { current = false; };
  }, [step, libraryView, fullDuration, timelineVersion, recordingMissing, recording, segment]);

  useEffect(() => {
    if (step !== 1) return;
    let current = true;
    api.posterBackground(theme, backgroundImage).then(url => {
      if (current) setPosterBackground(url);
    }).catch(() => {
      if (current) setPosterBackground('');
    });
    return () => { current = false; };
  }, [step, theme, backgroundImage]);

  function readFullClock(time, activate = true) {
    if (activate) {
      activePlayer.current = 'full';
      player.current?.pause();
    }
    if (activePlayer.current === 'full') setFullPosition(time);
  }

  const songPosition = position * playbackSpeed;
  const currentMark = () => fullPosition ?? player.current?.currentTime ?? (Number(start) + songPosition);
  const clipDuration = Math.max((Number(end) - Number(start)) / playbackSpeed, 0);
  const cutReady = Boolean(clip && validRange && !cutError);
  const cutStart = Number(start);
  const cutEnd = Number(end);
  const cutWidth = cutReady ? (cutEnd - cutStart) / clip.duration : 1;

  function seekCut(time) {
    const audio = player.current;
    if (!audio || !cutReady || !cutLoaded) return;
    activePlayer.current = 'clip';
    setFullPosition(null);
    fullPlayer.current?.pause();
    audio.currentTime = Math.max(cutStart, Math.min(cutEnd, time));
    setPosition((audio.currentTime - cutStart) / playbackSpeed);
  }

  function toggleCut() {
    const audio = player.current;
    if (!audio || !cutReady) return;
    if (!audio.paused) { audio.pause(); return; }
    if (audio.currentTime < cutStart || audio.currentTime >= cutEnd - .02) seekCut(cutStart);
    audio.play().catch(() => setCutError(true));
  }

  useEffect(() => {
    if (player.current) player.current.volume = previewVolume;
    if (fullPlayer.current) fullPlayer.current.volume = previewVolume;
  }, [previewVolume, clip, fullDuration]);

  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    audio.playbackRate = playbackSpeed;
    audio.volume = previewVolume;
    if (!cutReady) { audio.pause(); return; }
    if (audio.currentTime < cutStart || audio.currentTime >= cutEnd) audio.currentTime = cutStart;
    setPosition((audio.currentTime - cutStart) / playbackSpeed);
  }, [clip, cutReady, cutStart, cutEnd, playbackSpeed, step, libraryView]);

  useEffect(() => {
    if (!cutPlaying || !cutReady) return;
    let frame;
    function stopAtEnd() {
      const audio = player.current;
      if (!audio || audio.paused) return;
      if (audio.currentTime >= cutEnd) {
        if (loopCut) {
          audio.currentTime = cutStart;
          setPosition(0);
          frame = requestAnimationFrame(stopAtEnd);
        } else {
          audio.pause();
          audio.currentTime = cutEnd;
          setPosition(clipDuration);
        }
      } else {
        setPosition(Math.max(0, Math.min(clipDuration, (audio.currentTime - cutStart) / playbackSpeed)));
        frame = requestAnimationFrame(stopAtEnd);
      }
    }
    frame = requestAnimationFrame(stopAtEnd);
    return () => cancelAnimationFrame(frame);
  }, [cutPlaying, cutReady, cutStart, cutEnd, clipDuration, loopCut, playbackSpeed]);

  useEffect(() => {
    if (step !== 1 || libraryView || busy) return;
    function onKeyDown(event) {
      if (event.target?.closest?.('input, textarea, select, dialog, audio, .timeline-panel')) return;
      if (event.code === 'Space') {
        if (!player.current || !clip) return;
        event.preventDefault();
        toggleCut();
      } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        if (!player.current || !clip) return;
        event.preventDefault();
        const delta = event.code === 'ArrowRight' ? 1 : -1;
        seekCut(player.current.currentTime + delta * playbackSpeed);
      } else if (event.key?.toLowerCase() === 'm') {
        if (!clip || !excerpt.length) return;
        event.preventDefault();
        const target = excerpt[selectedLineIndex] || excerpt[0];
        if (!target) return;
        const rawTime = Math.max(0, Math.round((Number(start) + position * playbackSpeed - lyricOffset) * 1000) / 1000);
        shiftSingleLine(target.id, rawTime);
        setSelectedLineIndex(prev => Math.min(excerpt.length - 1, prev + 1));
      } else if (event.key === '[') {
        event.preventDefault();
        adjustRange('start', currentMark());
      } else if (event.key === ']') {
        event.preventDefault();
        adjustRange('end', currentMark());
      } else if ((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === 'z') {
        if (lineUndo.length) {
          event.preventDefault();
          undoLineEdit();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, libraryView, busy, clip, clipDuration, excerpt, selectedLineIndex, start, end, position, playbackSpeed, lyricOffset, lineUndo.length]);

  const playTime = fullPosition ?? (Number(start) + songPosition);
  const inSelection = playTime >= Number(start) && playTime < Number(end);
  const useFullLyrics = fullPosition !== null && (!inSelection || captionsStale || !customLines.length);
  const playingLines = useFullLyrics ? (fullLyrics?.lines || []) : inSelection && !captionsStale ? customLines : [];
  const lineTime = useFullLyrics ? time => time : shiftTime;
  const currentIdx = playingLines.findLastIndex(line => lineTime(line.time) <= playTime + 0.000001);
  const playingLine = playingLines[currentIdx];
  const currentLine = playingLine?.text.trim() ? playingLine : null;
  const nextLine = playingLines[currentIdx + 1];
  const lineStart = currentLine ? lineTime(currentLine.time) : 0;
  const limit = useFullLyrics ? fullDuration : Number(end);
  const lineEnd = nextLine ? Math.min(limit, lineTime(nextLine.time)) : limit;
  const usingFullPlayer = fullPosition !== null;
  const clockLower = Math.max(playingLine ? lineTime(playingLine.time) : 0, inSelection ? cutStart : playTime >= cutEnd ? cutEnd : 0);
  const clockUpper = Math.min(nextLine ? lineTime(nextLine.time) : Infinity, inSelection ? cutEnd : playTime < cutStart ? cutStart : Infinity);

  useLayoutEffect(() => {
    if (!showSubtitleProgress || step !== 1 || libraryView) return;
    const audio = usingFullPlayer ? fullPlayer.current : player.current;
    const bar = sweepBar.current;
    let frame;
    let crossedBoundary = false;
    let waiting = false;
    const events = ['playing', 'pause', 'seeking', 'seeked', 'ratechange', 'ended', 'waiting', 'timeupdate'];

    function paint() {
      const time = audio && audio.readyState > 0 ? audio.currentTime : cutStart;
      if (bar) {
        const fill = Math.max(0, Math.min(1, (time - lineStart) / Math.max(.001, lineEnd - lineStart)));
        bar.style.transform = 'scaleX(' + fill + ')';
      }
      const outsideCue = time < clockLower || time >= clockUpper;
      if (!outsideCue) crossedBoundary = false;
      if (audio && outsideCue && !crossedBoundary && activePlayer.current === (usingFullPlayer ? 'full' : 'clip')) {
        crossedBoundary = true;
        if (usingFullPlayer) setFullPosition(time);
        else setPosition(Math.max(0, Math.min(clipDuration, (time - cutStart) / playbackSpeed)));
      }
    }

    function tick() {
      paint();
      if (audio && !audio.paused && !audio.ended && !audio.seeking && !waiting) {
        frame = requestAnimationFrame(tick);
      }
    }

    function sync(event) {
      if (event?.type === 'waiting') waiting = true;
      if (event?.type === 'playing' || event?.type === 'seeked') waiting = false;
      cancelAnimationFrame(frame);
      tick();
    }

    sync();
    events.forEach(event => audio?.addEventListener(event, sync));
    return () => {
      cancelAnimationFrame(frame);
      events.forEach(event => audio?.removeEventListener(event, sync));
    };
  }, [showSubtitleProgress, step, libraryView, clip, usingFullPlayer, currentLine, lineStart, lineEnd,
    clockLower, clockUpper, cutStart, clipDuration, playbackSpeed]);
  const showOriginal = useFullLyrics || subtitleMode === 'bilingual' || originalVietnamese;

  const videoTitle = file => file.name.replace(/(?: - (?:VHS|Tiktok Music|Tiktok))?(?: - co nhac)?\.mp4$/i, '');
  const isFilePosted = file => Boolean(postedMap[file.name.replace(/(?: - co nhac)?\.mp4$/i, '')]);
  const filteredLibrary = library.filter(file => {
    const matchesText = !libQuery.trim() || file.name.toLowerCase().includes(libQuery.trim().toLowerCase());
    if (!matchesText) return false;
    if (libFilter === 'posted') return isFilePosted(file);
    if (libFilter === 'unposted') return !isFilePosted(file);
    if (libFilter === 'audio') return /co nhac/i.test(file.name);
    if (libFilter === 'silent') return !/co nhac/i.test(file.name);
    if (libFilter === 'draft') return Boolean(file.hasDraft);
    return true;
  });

  const filteredSearchTracks = React.useMemo(() => {
    const order = { spotify: 0, youtube: 1, soundcloud: 2 };
    let list = [...tracks].sort((a, b) => (order[a.source] ?? 9) - (order[b.source] ?? 9));
    if (searchSourceFilter !== 'all') list = list.filter(s => s.source === searchSourceFilter);
    if (hideLongRemix) list = list.filter(s => !(s.duration > 480));
    if (!showDoneSearch) list = list.filter(s => !isSongDone(s));
    if (dedupeResults) {
      const seen = new Set();
      list = list.filter(s => {
        const key = normalizeKey(cleanSongTitle(s.source === 'youtube' ? (s.videoTitle || s.title) : s.title, s.artist) + ' ' + (s.artist || ''));
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    return list;
  }, [tracks, searchSourceFilter, hideLongRemix, showDoneSearch, dedupeResults, doneKeySet]);

  const itunesMarkets = [...new Set((discoveryBySource.itunes || []).map(s => s.chart?.market).filter(Boolean))];
  const longLineCount = excerpt.filter(l => isLineTooLong(l.text) || (!originalVietnamese && isLineTooLong(l.translation))).length;
  const rangeStatusText = recordingMissing
    ? (canAutoResolveRecording ? 'Bản nháp sẽ tự tìm lại bản thu khi xuất.' : 'Chọn lại tệp bản thu của bản nháp.')
    : invalidRange ? rangeMessage
    : captionStatus || (captionsStale && validRange ? 'Đang chờ phụ đề khớp với hai mốc mới.' : '');
  const rangeStatusTone = classifyStatusTone(rangeStatusText, {
    forceError: invalidRange || captionError || (recordingMissing && !canAutoResolveRecording),
    isBusy: busy || captionTask
  });
  const isTranslatingNow = Boolean((busy || captionTask) && !originalVietnamese && /đang\s+(?:dịch|thử\s+dịch)/i.test(captionStatus || status));
  const subtitleLiveMsg = captionStatus || (isTranslatingNow ? status : '') || (invalidRange ? rangeMessage : '');
  const subtitleLiveTone = classifyStatusTone(subtitleLiveMsg, {
    forceError: invalidRange || captionError,
    isBusy: busy || captionTask
  });
  const saveCover = payload => act('Đang xuất ảnh bìa 9:16…', async () => {
    const res = await api.exportCover(payload);
    setStatus('Đã lưu ảnh bìa: ' + (res.name || 'PNG'));
  });
  const exportCoverForFile = file => act('Đang xuất ảnh bìa 9:16…', async () => {
    const raw = videoTitle(file);
    const sep = raw.lastIndexOf(' - ');
    const fallbackTitle = sep > 0 ? raw.slice(0, sep).trim() : raw;
    const fallbackArtist = sep > 0 ? raw.slice(sep + 3).trim() : '';
    let payload = { title: fallbackTitle, artist: fallbackArtist, theme: 'classic', outputName: raw + ' - Bia.png' };
    if (file.hasDraft) {
      try {
        const d = await api.loadDraft(file.name);
        payload = {
          title: d.displayTitle || d.segment?.title || fallbackTitle,
          artist: d.displayArtist || d.segment?.artist || fallbackArtist,
          theme: d.theme || 'classic',
          backgroundImage: d.backgroundImage || '',
          outputName: (d.displayTitle || raw) + ' - Bia.png'
        };
      } catch {}
    }
    const res = await api.exportCover(payload);
    setStatus('Đã lưu ảnh bìa: ' + (res.name || 'PNG'));
  });
  const tiktokCaption = editedTikTokCaption ?? makeTikTokCaption(displayTitle.trim() || segment?.title || '', displayArtist.trim() || segment?.artist || '');
  const copyTikTokCaption = caption => {
    navigator.clipboard.writeText(caption)
      .then(() => setStatus('Đã chép mô tả TikTok.'))
      .catch(() => setStatus('Không chép được vào bộ nhớ tạm.'));
  };
  const copyCaptionForFile = async file => {
    const raw = videoTitle(file);
    const sep = raw.lastIndexOf(' - ');
    if (file.hasDraft) {
      try {
        const d = await api.loadDraft(file.name);
        return copyTikTokCaption(d.tiktokCaption ?? makeTikTokCaption(d.displayTitle || d.segment?.title || raw, d.displayArtist || d.segment?.artist || ''));
      } catch {}
    }
    copyTikTokCaption(makeTikTokCaption(sep > 0 ? raw.slice(0, sep) : raw, sep > 0 ? raw.slice(sep + 3) : ''));
  };
  const openDraft = file => act('Đang nạp bản nháp…', async () => {
    const d = await api.resumeDraft(file.name);
    player.current?.pause();
    clearClip();
    resetRangeMode();
    const savedCaptionsMatch = d.captions?.captionRange?.[0] === Number(d.start) &&
      d.captions?.captionRange?.[1] === Number(d.end);
    if (!d.captions || savedCaptionsMatch) automaticRange.current = JSON.stringify([Number(d.start), Number(d.end)]);
    setCaptions(d.captions || null);
    setManualRange(d.manualRange === true);
    setRecording(d.recording);
    setRecordingMissing(d.recordingMissing);
    setTrack(d.track || null);
    reopenedDraftSegment.current = d.segment;
    setSegment(d.segment);
    setStart(String(d.start ?? ''));
    setEnd(String(d.end ?? ''));
    setLyricOffset(Number(d.lyricOffset) || 0);
    setDisplayTitle(d.displayTitle || d.segment?.title || '');
    setEditedTikTokCaption(typeof d.tiktokCaption === 'string' ? d.tiktokCaption : null);
    setDisplayArtist(d.displayArtist || d.segment?.artist || '');
    setSubtitleMode(d.subtitleMode || 'bilingual');
    setFontSize(readFontSize(d));
    setFontFamily(readFontFamily(d));
    setSubtitlePosition(d.subtitlePosition || 'bottom');
    setTheme(d.theme || 'classic');
    setBackgroundImage(d.backgroundImage || '');
    setShowSubtitleProgress(d.showSubtitleProgress !== false);
    setBackgroundPreviewUrl(d.backgroundPreviewUrl || '');
    setFadeAudio(d.fadeAudio !== false);
    setExportMode(d.exportMode || 'both');
    setPlaybackSpeed([0.85, 1, 1.15].includes(Number(d.playbackSpeed)) ? Number(d.playbackSpeed) : 1);
    setSaveSrt(Boolean(d.saveSrt));
    setSelectedLineIndex(0);
    lyricsEdited.current = Array.isArray(d.customLines);
    setCustomLines(Array.isArray(d.customLines) ? d.customLines.map(l => ({ ...l, id: nextLineId() })) : makeLines(d.segment?.lines, nextLineId));
    navigate(1);
    setStatus('Đã mở lại bản nháp để chỉnh sửa.');
  });
  const playVideo = file => act('Đang mở video xem thử…', async () => {
    setPlaying({ name: file.name, url: await api.videoUrl(file.name), title: videoTitle(file) });
    setStatus('');
  });
  const deleteVideo = file => {
    if (!window.confirm(`Bạn có chắc muốn xóa video "${videoTitle(file)}"?`)) return;
    act('Đang xóa video…', async () => {
      const updated = await api.deleteVideo(file.name);
      setLibrary(updated);
      if (playing?.name === file.name) setPlaying(null);
      setStatus('Đã xóa video.');
    });
  };

  return <main className="app">
    <search className="search-row unified-header glass">
      <button type="button" className="brand-badge brand-btn" onClick={() => { setSearchResults(null); setQuery(''); navigate(0); }}>♫ Tiktok Music</button>
      <form className="search compact-search" onSubmit={event => {
        event.preventDefault();
        if (!composingQuery) search(query);
      }} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setSearchFocused(false);
          setActiveSuggestion(-1);
        }
      }}>
        <label htmlFor="query" className="sr">Tên bài hát, nghệ sĩ hoặc link SoundCloud, Spotify, YouTube</label>
        <input id="query" name="query" type="search" placeholder="Tìm bài hát, nghệ sĩ hoặc dán link" required maxLength={2048}
          role="combobox" aria-autocomplete="list" aria-expanded={showSuggestions}
          aria-controls={showSuggestions ? 'music-suggestions' : undefined}
          aria-activedescendant={showSuggestions && typedSuggestions[activeSuggestion] ? 'music-suggestion-' + activeSuggestion : undefined}
          value={query} onFocus={() => setSearchFocused(true)} onChange={changeQuery} onKeyDown={handleSearchKey}
          onCompositionStart={() => { setComposingQuery(true); setActiveSuggestion(-1); }}
          onCompositionEnd={() => setComposingQuery(false)} autoComplete="off" enterKeyHint="search" />
        {query && <button className="search-clear" type="button" aria-label="Xóa từ khóa" onClick={() => {
          setQuery(''); setSearchResults(null); setSearchNotice(''); setSuggestions(null);
        }}>×</button>}
        <button className="icon search-submit" type="submit" aria-label="Tìm bài hát" title="Tìm bài hát" disabled={busy}/>
        {showSuggestions && <div className="search-suggestions">
          <div className="suggestion-head" aria-hidden="true"><strong>Gợi ý từ iTunes</strong></div>
          <div id="music-suggestions" role="listbox" aria-label="Bài hát gợi ý">
            {typedSuggestions.map((song, index) => <div className="suggestion-item" key={song.title + ' · ' + song.artist}
              id={'music-suggestion-' + index} role="option" aria-selected={index === activeSuggestion}
              onMouseDown={event => event.preventDefault()} onClick={() => chooseSuggestion(song)}>
              {song.title}<small>{song.artist}</small>
            </div>)}
          </div>
        </div>}
        {searchFocused && !query.trim() && (recentQueries.length > 0 || discovery?.length > 0) && <div className="search-suggestions">
          {recentQueries.length > 0 && <section><div className="suggestion-head"><strong>Tìm gần đây</strong><button type="button" onMouseDown={event => event.preventDefault()} onClick={clearRecentQueries}>Xóa</button></div>
            {recentQueries.map(item => <button className="suggestion-item" type="button" key={item} onMouseDown={event => event.preventDefault()} onClick={() => { setQuery(item); setSuggestions(null); setSearchFocused(false); search(item); }}>{item}</button>)}</section>}
          {discovery?.length > 0 && <section><div className="suggestion-head"><strong>Bài hát gợi ý</strong></div>
            {discovery.slice(0, 5).map(item => <button className="suggestion-item" type="button" key={item.catalogId || item.title} onMouseDown={event => event.preventDefault()} onClick={() => { const term = `${item.title} - ${item.artist}`; setQuery(term); setSuggestions(null); setSearchFocused(false); search(term); }}>{item.title}<small>{item.artist}</small></button>)}</section>}
        </div>}
      </form>
      <nav className="inline-steps" aria-label="Các bước tạo video">
        {steps.map((label, index) => {
          const canJump = index === 0 || (index === 1 && Boolean(segment)) || (index === 2 && Boolean(result));
          return <button key={label} type="button" className="step-pill"
            aria-current={!libraryView && index === step ? 'step' : undefined}
            disabled={busy || !canJump}
            onClick={() => { if (index === 0) clearClip(); navigate(index); }}>
            {index + 1} · {label}
          </button>;
        })}
      </nav>
      <div className="header-right-actions">
        <button className={'action nav-lib-btn' + (libraryView ? ' is-active' : '')} type="button" disabled={busy}
          onClick={() => { setLibraryView(v => !v); setStatus(''); refreshSyncState(); }}>▤ Video đã xuất</button>
        <button className="action" type="button" disabled={busy} onClick={() => openLocalAudio()}>Mở tệp nhạc</button>
        <Settings busy={busy} onModelChange={nextModel => {
          if (step === 1 && segment && !originalVietnamese) {
            automaticRange.current = null;
            setCaptionError(false);
            const first = Number(start), last = Number(end);
            if (validRange && !pending.current && customLines.some(l => l.text.trim() && !l.manualTranslation)) {
              const linesForTr = customLines.map(item => item.manualTranslation ? item : { ...item, translation: '' });
              automaticRange.current = JSON.stringify([first, last]);
              const reportModelTr = msg => { setCaptionStatus(msg); setStatus(msg); };
              act(`Đang dịch lời sang tiếng Việt (${nextModel})…`, async () => {
                try {
                  await translateRange(first, last, linesForTr, reportModelTr, true);
                  setCaptionError(false);
                  setCaptions(prev => prev?.needsTranslation ? { ...prev, needsTranslation: false } : prev);
                } catch (err) {
                  setCaptionError(true);
                  throw err;
                }
              }, reportModelTr);
            }
          }
        }} onPickFolder={() => act('', async () => {
          const directory = await api.pickClipCache();
          if (directory) { setStatus('Thư mục lưu đoạn nhạc đã chọn · ' + directory); refreshSyncState(); }
        })}/>
      </div>
    </search>
    <section className="workspace glass">
      <h1 className="sr" tabIndex={-1} ref={heading}>{libraryView ? 'Video đã xuất' : step === 0 ? searched ? 'Kết quả tìm kiếm' : 'Khám phá bài hát' : steps[step]}</h1>
      {!libraryView && step === 0 && <>
        {!searched && <div className="chart-filters unified-filter-bar">
          <div className="chart-tabs" role="group" aria-label="Nền tảng">
            <button type="button" className={chartPlatform === 'all' ? 'active' : ''} aria-pressed={chartPlatform === 'all'} onClick={() => setChartPlatform('all')}>Tất cả</button>
            {discoverySources.map(source => <button type="button" key={source} className={chartPlatform === source ? 'active' : ''}
              aria-pressed={chartPlatform === source} onClick={() => setChartPlatform(source)}>{platformLabels[source]}</button>)}
          </div>
          <div className="filter-bar-right">
            {itunesMarkets.length > 1 && <label className="market-select">Thị trường:
              <select value={chartMarket} onChange={e => setChartMarket(e.target.value)}>
                {itunesMarkets.map(opt => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            </label>}
            <label className="switch-label">
              <input type="checkbox" checked={hideDoneDiscovery} onChange={e => setHideDoneDiscovery(e.target.checked)} />
              <span>Ẩn bài đã làm</span>
            </label>
          </div>
        </div>}
        {searched && <div className="unified-filter-bar search-filter-bar">
          <div className="chart-tabs">
            <button type="button" className="back-discover-btn" onClick={() => { setSearchResults(null); setSearchNotice(''); setQuery(''); }}>← Khám phá</button>
            {[['all', 'Tất cả'], ['spotify', 'Spotify'], ['youtube', 'YouTube'], ['soundcloud', 'SoundCloud']].map(([id, label]) =>
              <button key={id} type="button" className={searchSourceFilter === id ? 'active' : ''} onClick={() => setSearchSourceFilter(id)}>{label}</button>
            )}
          </div>
          <div className="filter-bar-right">
            <label className="switch-label"><input type="checkbox" checked={hideLongRemix} onChange={e => setHideLongRemix(e.target.checked)} /><span>Ẩn remix &gt; 8 phút</span></label>
            <label className="switch-label"><input type="checkbox" checked={dedupeResults} onChange={e => setDedupeResults(e.target.checked)} /><span>Gộp bài trùng</span></label>
            <label className="switch-label"><input type="checkbox" checked={showDoneSearch} onChange={e => setShowDoneSearch(e.target.checked)} /><span>Hiện bài đã làm</span></label>
          </div>
        </div>}
        <div role="status">{searched && searchNotice && <p className="secondary">{searchNotice}</p>}
          {spotifyRetry && <p className="secondary">{spotifyRetry.message}</p>}
        </div>
        {spotifyRetry && <button className="action" type="button" disabled={busy}
          onClick={() => select(spotifyRetry.song)}>Thử lại</button>}
        {searched && filteredSearchTracks.length > 0 && <div className="search-results-list">
          {filteredSearchTracks.map((song, index) => {
            const done = isSongDone(song);
            return <button className="chart-row" type="button" key={song.source + ':' + (song.source === 'spotify' ? song.sourceUrl : song.url || song.sourceUrl || index)} disabled={busy} onClick={() => select(song)}>
              <Cover track={song}/><span><strong>{song.source === 'youtube' ? song.videoTitle || song.title : song.title}</strong><small>{song.artist}{song.duration > 0 && ' · ' + formatTime(song.duration)}</small><em>{platformLabels[song.source]}</em></span>
              <div className="row-right-meta">
                {done && <span className="done-badge">✓ Đã làm</span>}
                <i>{song.source === 'spotify' ? 'Tìm bản thu' : 'Chọn'}</i>
              </div>
            </button>;
          })}
        </div>}
        {searched && !filteredSearchTracks.length && <div className="empty-search">
          <strong>{tracks.length > 0 ? `Tìm thấy ${tracks.length} bài nhưng đang ẩn bởi bộ lọc` : (searchNotice ? 'Chưa có kết quả để chọn' : 'Chưa tìm thấy bài phù hợp')}</strong>
          <p>{tracks.length > 0 ? 'Bấm nút bên dưới để hiện toàn bộ kết quả vừa tìm được.' : 'Thử tìm tên bài kèm nghệ sĩ hoặc dán link YouTube / Spotify / SoundCloud.'}</p>
          {tracks.length > 0 && <div className="controls"><button type="button" className="action mini primary" onClick={() => { setSearchSourceFilter('all'); setHideLongRemix(false); setShowDoneSearch(true); }}>Hiện tất cả {tracks.length} kết quả</button></div>}
        </div>}
        {!searched && <div className="discovery-layout">
          <div className={'chart-sections three-col' + (chartPlatform === 'all' ? '' : ' single-source')}>
            {visibleSources.map(source => <DiscoveryPanel key={source} source={source} songs={discoveryBySource[source]}
              market={chartMarket} expanded={chartPlatform !== 'all'} hideDone={hideDoneDiscovery} isDone={isSongDone}
              onExpand={() => setChartPlatform(chartPlatform === 'all' ? source : 'all')} busy={busy} onSelect={select}/>)}
          </div>
        </div>}
        {!searched && chartPlatform === 'all' && !discoveryPending && !chartTracks.length && <section className="discovery-fallback">
          <h2>Bài hát gợi ý</h2>
          <div className="search-results-list">
            {fallbackTracks.map(song => <button className="chart-row" type="button" key={song.title + song.artist} disabled={busy} onClick={() => select(song)}>
              <Cover track={song}/><span><strong>{song.title}</strong><small>{song.artist}</small></span><i>Chọn</i>
            </button>)}
          </div>
        </section>}
        <div className="home-footer">
          <div className="home-recent">
            <strong>Video gần đây</strong>
            {library.slice(0, 3).map(file => <div key={file.name} className="recent-chip">
              <span>{videoTitle(file)}</span>
              <button className="action mini" type="button" disabled={busy} onClick={() => playVideo(file)}>Xem</button>
              {file.hasDraft && <button className="action mini" type="button" disabled={busy} onClick={() => openDraft(file)}>Sửa</button>}
            </div>)}
            {!library.length && <span className="secondary">Chưa có video nào.</span>}
          </div>
          <div className="home-queue-summary">
            <span className="sync-badge">{driveSynced ? '☁ Đồng bộ Drive' : 'Lưu cục bộ'}</span>
            {queue.length > 0 && <>
              <span className="queue-count-pill">Hàng đợi ({queue.length} bài)</span>
              <button className="action mini primary" type="button" disabled={busy} onClick={runQueue}>Xuất tất cả</button>
            </>}
          </div>
        </div>
      </>}
      {libraryView && <section aria-label="Thư viện video">
        <div className="lib-toolbar">
          <input type="search" placeholder="Tìm tên video…" value={libQuery} onChange={e => setLibQuery(e.target.value)} />
          <div className="option-group">
            {libraryFilters.map(([id, label]) => <button key={id} type="button"
              className={'action mini' + (libFilter === id ? ' active-pill' : '')}
              onClick={() => setLibFilter(id)}>{label}</button>)}
          </div>
          <div className="lib-toolbar-right">
            <span className="sync-badge">{driveSynced ? '☁ Đồng bộ Drive' : 'Lưu cục bộ'}</span>
            <button className="action mini" type="button" disabled={busy} onClick={() => act('', api.openOutputFolder)}>Mở thư mục video</button>
          </div>
        </div>
        {!filteredLibrary.length && <p className="secondary">Chưa có video phù hợp.</p>}
        {filteredLibrary.map(file => {
          const posted = isFilePosted(file);
          return <div key={file.name} className="output">
            <img src="TiktokPoster.png" alt=""/>
            <div className="output-info">
              <strong>{videoTitle(file)}</strong>
              <span className="output-tag">{/co nhac/i.test(file.name) ? 'Có nhạc' : 'Không tiếng'}</span>
            </div>
            <button type="button" className={'posted-pill ' + (posted ? 'is-posted' : 'is-unposted')}
              onClick={() => togglePosted(file)} title="Bấm để đổi trạng thái đăng TikTok">
              {posted ? '✓ Đã đăng' : '● Chưa đăng'}
            </button>
            <div className="output-actions">
              <button className="action mini" type="button" disabled={busy} onClick={() => playVideo(file)}>Xem thử</button>
              {file.hasDraft && <button className="action mini" type="button" disabled={busy} onClick={() => openDraft(file)}>Sửa lại</button>}
              <button className="action mini" type="button" disabled={busy} onClick={() => copyCaptionForFile(file)}>Chép mô tả</button>
              {file.hasNotes && <button className="action mini" type="button" disabled={busy} onClick={() => act('', () => api.openNotes(file.name))}>Mở mốc (.txt)</button>}
              <button className="action mini" type="button" disabled={busy} onClick={() => exportCoverForFile(file)}>Ảnh bìa</button>
              <button className="action mini" type="button" disabled={busy} onClick={() => act('', () => api.openVideo(file.name))}>Mở ngoài</button>
              <button className="action mini danger" type="button" disabled={busy} onClick={() => deleteVideo(file)}>Xóa</button>
            </div>
          </div>;
        })}
      </section>}
      {!libraryView && step === 1 && <div className="detail preview">
        {clip && <audio ref={player} className="sr" preload="auto" src={clip.url}
          onLoadedMetadata={event => {
            const audio = event.currentTarget;
            setCutError(false);
            setCutLoaded(true);
            const targetTime = cutStart + position * playbackSpeed;
            if (targetTime >= cutStart && targetTime < cutEnd) audio.currentTime = targetTime;
            else if (audio.currentTime < cutStart || audio.currentTime >= cutEnd) audio.currentTime = cutStart;
            if (cutPlaying && audio.paused) audio.play().catch(() => {});
          }}
          onPlay={() => {
            setCutPlaying(true);
            activePlayer.current = 'clip';
            setFullPosition(null);
            fullPlayer.current?.pause();
          }}
          onPause={() => setCutPlaying(false)}
          onEnded={() => setCutPlaying(false)}
          onTimeUpdate={event => {
            const audio = event.currentTarget;
            if (!cutReady) return;
            if (audio.currentTime >= cutEnd && !audio.paused) {
              if (loopCut) { audio.currentTime = cutStart; }
              else { audio.pause(); audio.currentTime = cutEnd; }
            }
            setPosition(Math.max(0, Math.min(clipDuration, (audio.currentTime - cutStart) / playbackSpeed)));
          }}
          onError={() => setCutError(true)} />}
        <RecordingTimeline key={timelineVersion} start={start} end={end} duration={fullDuration}
          onDuration={setFullDuration} onRecording={setClip} onCommit={commitManualRange} onDragging={setDraggingRange}
          disabled={rangeBusy} unavailable={recordingMissing} player={fullPlayer}
          onClock={readFullClock} speed={playbackSpeed}
          visualizerAudio={cutPlaying ? player : fullPlayer}
          visualizerPlaying={cutPlaying || fullPlaying}
          fullPlaying={fullPlaying}
          onFullPlaying={setFullPlaying}
          volume={previewVolume}
          onVolume={setPreviewVolume}
          clipControls={<div className="clip-bar-controls">
            <button type="button" className={'action mini clip-play-btn' + (cutPlaying ? ' primary' : '')} disabled={!cutReady || !cutLoaded} onClick={toggleCut}>
              {cutPlaying ? '⏸ Tạm dừng' : '▶ Nghe đoạn'}
            </button>
            <span className="clip-clock">{formatFixedMark(position)} / {formatFixedMark(clipDuration)}</span>
            <button type="button" className={'action mini loop-btn' + (loopCut ? ' is-on' : '')} onClick={() => setLoopCut(v => !v)} title="Tự phát lặp lại đoạn đang chọn">
              ⟳ Lặp đoạn
            </button>
            {cutError && clip && <button type="button" className="action mini danger" onClick={() => { player.current?.load(); setCutError(false); }}>Thử lại</button>}
          </div>}>
          <button className="action mini" disabled={busy || draggingRange} onClick={chooseRecording}>Chọn bản thu…</button>
          {segment.suggested && <button className="action mini" disabled={busy || draggingRange} onClick={useSuggestedRange}>
            AI chọn · {formatTime(segment.start)}→{formatTime(segment.end)}
          </button>}
          {captionError && <button className="action mini warn-btn" disabled={busy || recordingMissing || draggingRange}
            onClick={() => loadCaptions('auto', captionsMatch && captions.needsTranslation)}>
            {captionsMatch && captions.needsTranslation ? 'Dịch lại lời' : 'Tải lời lại'}
          </button>}
        </RecordingTimeline>
        <div className="preview-art">
          <figure className={'poster theme-' + theme + (cutReady ? ' poster-clickable' : '')} data-sub-pos={subtitlePosition}
            onClick={() => { if (cutReady && cutLoaded) toggleCut(); }} title="Bấm để Phát / Tạm dừng đoạn đang chọn" 
            style={{ '--caption-font': fontFamilies.find(([id]) => id === fontFamily)?.[1] || 'Segoe UI',
              '--caption-size': (fontSize / 10.8) + 'cqi',
              '--original-size': (Math.round(fontSize * 46 / 61) / 10.8) + 'cqi' }}>
            {(posterBackground || backgroundPreviewUrl) && <img src={posterBackground || backgroundPreviewUrl} alt=""/>}
            {cutReady && <div className={'poster-play-badge' + (cutPlaying ? ' is-playing' : '')} aria-hidden="true">
              <span>{cutPlaying ? '⏸' : '▶'}</span>
              <small>{formatFixedMark(position)}</small>
            </div>}
            <div className="poster-meta">
              <strong>{displayTitle.trim() || segment.title}</strong>
              <span>{displayArtist.trim() || segment.artist}</span>
            </div>
            {currentLine && <figcaption>
              {showOriginal && <span className={originalVietnamese && !useFullLyrics ? 'caption-vi' : 'caption-original'}>{currentLine.text}</span>}
              {!useFullLyrics && !originalVietnamese && currentLine.translation && <span className="caption-vi" lang="vi">{currentLine.translation}</span>}
              {showSubtitleProgress && <i className="sweep-bar" ref={sweepBar} aria-hidden="true"/>}
            </figcaption>}
            {showTikTokPreview && <div className="tiktok-preview" aria-label="Mô phỏng giao diện TikTok 9:16">
              <div className="tiktok-top-tabs" aria-hidden="true">
                <span>Đang theo dõi</span><b className="tt-active-tab">Đề xuất</b>
              </div>
              <div className="tiktok-bottom-scrim" aria-hidden="true" />
              <div className="tiktok-preview-caption">
                <strong className="tiktok-handle">@tiktok.music</strong>
                <div className="tiktok-caption-body">{tiktokCaption}</div>
                <div className="tiktok-music-ticker">♫ Nhạc nền — {displayTitle.trim() || segment.title}</div>
              </div>
              <div className="tiktok-preview-actions" aria-hidden="true">
                <div className="tt-avatar"><span>♫</span><i>+</i></div>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg><small>12.4K</small></span>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 2H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4l4 3 4-3h4a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg><small>328</small></span>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg><small>1.9K</small></span>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z"/></svg><small>412</small></span>
                <div className="tt-disc"><span>♫</span></div>
              </div>
              <div className="tiktok-bottom-bar" aria-hidden="true" />
            </div>}
          </figure>
          <label className="check tiktok-preview-toggle"><input type="checkbox" checked={showTikTokPreview}
            onChange={e => setShowTikTokPreview(e.target.checked)} /> Xem thử khi đăng TikTok</label>
          <div className="theme-picker" aria-label="Mẫu nền Tiktok Music">
            <label className="theme-choice">Mẫu nền
              <select value={theme} disabled={busy} onChange={event => setTheme(event.target.value)}>
                {themes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <button className="action mini" type="button" disabled={busy} onClick={() => act('', async () => {
              const picked = await api.pickBackground();
              if (picked) { setBackgroundImage(picked.path); setBackgroundPreviewUrl(picked.url); }
            })}>Chọn ảnh riêng…</button>
            {backgroundImage && <button className="action mini danger" type="button" disabled={busy}
              onClick={() => { setBackgroundImage(''); setBackgroundPreviewUrl(''); }}>Bỏ ảnh</button>}
          </div>
        </div>
        <section className="subtitle-editor">
          <div className="meta-edit compact-meta-edit">
            <label>Tên bài hiển thị<input type="text" maxLength={120} disabled={busy} value={displayTitle}
              onChange={e => setDisplayTitle(e.target.value)} /></label>
            <label>Tên ca sĩ hiển thị<input type="text" maxLength={120} disabled={busy} value={displayArtist}
              onChange={e => setDisplayArtist(e.target.value)} /></label>
            <button className="action mini meta-restore-btn" type="button"
              disabled={busy || (displayTitle === (segment.title || '') && displayArtist === (segment.artist || ''))}
              title="Khôi phục tên bài và ca sĩ ban đầu"
              onClick={() => { setDisplayTitle(segment.title || ''); setDisplayArtist(segment.artist || ''); }}>↺</button>
          </div>
          <details className="style-accordion">
            <summary className="style-accordion-summary">
              <span>Giao diện chữ: {(subtitleModes.find(([id]) => id === subtitleMode)?.[1] || 'Song ngữ')} · {fontSize}px · {(fontFamilies.find(([id]) => id === fontFamily)?.[1] || 'Segoe UI')} · {(subtitlePositions.find(([id]) => id === subtitlePosition)?.[1] || 'Dưới')}</span>
              <button className="action mini" type="button" disabled={busy} onClick={e => { e.preventDefault(); e.stopPropagation(); saveChannelDefaults(); }}>Lưu mặc định kênh</button>
            </summary>
            <div className="style-options">
              <div className="subtitle-options-row">
              {!originalVietnamese && <div className="option-group">
                <span className="secondary">Kiểu chữ:</span>
                {subtitleModes.map(([id, label]) => <button key={id} type="button" disabled={busy}
                  className={'action mini' + (subtitleMode === id ? ' active-pill' : '')}
                  onClick={() => setSubtitleMode(id)}>{label}</button>)}
              </div>}
              <label>Cỡ chữ
                <select value={fontSize} disabled={busy} onChange={event => setFontSize(Number(event.target.value))}>
                  {[...new Set([...fontSizes, fontSize])].sort((a, b) => a - b).map(size =>
                    <option value={size} key={size}>{size} px</option>)}
                </select>
              </label>
              <label>Phông chữ
                <select value={fontFamily} disabled={busy} onChange={event => setFontFamily(event.target.value)}>
                  {fontFamilies.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
              </div>
              <div className="subtitle-options-row">
              <div className="option-group">
                <span className="secondary">Vị trí chữ:</span>
                {subtitlePositions.map(([id, label]) => <button key={id} type="button" disabled={busy}
                  className={'action mini' + (subtitlePosition === id ? ' active-pill' : '')}
                  onClick={() => setSubtitlePosition(id)}>{label}</button>)}
              </div>
              <label className="check">
                <input type="checkbox" checked={showSubtitleProgress} onChange={changeSubtitleProgress} />
                Thanh tiến độ phụ đề
              </label>
              </div>
            </div>
          </details>
          <div className="lyrics-top">
            <div className="lyrics-title-wrap">
              <h3>Phụ đề</h3>
              <span className="help-tip" title="−/+ 0,2s dời từng dòng. Bấm M khi nghe để gán mốc nhanh. Ctrl+Z để hoàn tác.">?</span>
              {subtitleLiveTone !== 'empty' && <span className={'sub-live-badge tone-' + subtitleLiveTone} role="status" title={subtitleLiveMsg}>
                <StatusLeadIcon tone={subtitleLiveTone} />
                <span className="sub-live-text">{subtitleLiveMsg.replace(/^[✓⚠⚡]\s*/, '')}</span>
              </span>}
            </div>
            <div className="lyrics-head-actions">
              <button
                className={'action mini gpu-sync-btn' + (gpuSyncState.status === 'synced' && gpuSyncState.key === `${Number(start)}-${Number(end)}` ? ' is-synced' : '') + (gpuSyncState.status === 'syncing' ? ' is-syncing' : '')}
                type="button"
                disabled={gpuSyncState.status === 'syncing' || recordingMissing}
                title={gpuSyncState.detail || 'Tự động khớp mốc phụ đề theo giọng hát trên GPU RTX 4060 (bấm nếu muốn khớp lại sau khi chỉnh tay)'}
                onClick={() => runGpuSync(true)}>
                {gpuSyncState.status === 'syncing' ? '⚡ Tự khớp GPU…' :
                  (gpuSyncState.status === 'synced' && gpuSyncState.key === `${Number(start)}-${Number(end)}` ? '✓ Đã khớp GPU' : '⚡ Tự khớp GPU')}
              </button>
              {longLineCount > 0 && <button className="action mini warn-btn" type="button" disabled={busy}
                title="Căn ngắt 2 dòng tự nhiên không đứt ý (đoạn quá dài >88 ký tự mới tách mốc)" onClick={splitAllLongLines}>Căn câu dài ({longLineCount})</button>}
              <button className="action mini" type="button" disabled={busy || !lineUndo.length}
                title="Hoàn tác (Ctrl+Z)" onClick={undoLineEdit}>Hoàn tác</button>
              <button className="action mini" type="button" disabled={busy} onClick={addLineAtCurrent}>+ Thêm dòng</button>
            </div>
            <details className="lyrics-tools"><summary>Công cụ phụ đề</summary>
              <div className="lyrics-sync" aria-label="Đồng bộ toàn bộ lời">
                <strong>Đồng bộ toàn bộ lời</strong>
                <button className="action mini" type="button" disabled={busy}
                  onClick={() => setLyricOffset(prev => Math.round((prev - 0.5) * 1000) / 1000)}>-0.5s</button>
                <span className="secondary">Lệch: {lyricOffset > 0 ? '+' : ''}{lyricOffset}s</span>
                <button className="action mini" type="button" disabled={busy}
                  onClick={() => setLyricOffset(prev => Math.round((prev + 0.5) * 1000) / 1000)}>+0.5s</button>
                <button className="action mini" type="button" disabled={busy || lyricOffset === 0}
                  onClick={() => setLyricOffset(0)}>Đặt lại</button>
              </div>
              <div className="lyrics-content-tools" role="group" aria-label="Nội dung phụ đề">
              <button className="action mini" type="button" disabled={busy} onClick={() => { setPasteText(''); pasteDialog.current?.showModal(); }}>Dán lời…</button>
              {!originalVietnamese && <button className="action mini" type="button" disabled={busy || !excerpt.length} onClick={copyOriginalExcerpt} title="Chép toàn bộ lời gốc của đoạn đang chọn">Chép lời gốc</button>}
              {!originalVietnamese && <button className="action mini" type="button" disabled={busy || !excerpt.length} onClick={() => { setPasteTransText(excerpt.map(l => l.translation || '').join('\n').trim()); pasteTransDialog.current?.showModal(); }} title="Dán nhanh bản dịch tiếng Việt cho toàn bộ các dòng trong đoạn">Dán bản dịch…</button>}
              {!originalVietnamese && <>
                <button className="action mini" disabled={busy || !excerpt.some(line => line.text.trim())} onClick={translate}>Dịch lại</button>
                <button className="action mini" disabled={busy || !excerpt.some(line =>
                  !line.manualTranslation && /\b(?:anh|em)\b/iu.test(line.translation ?? ''))}
                  onClick={swapPronouns}>Đổi anh/em</button>
              </>}
            </div></details>
          </div>
          {excerpt.length > 0 && <div className={'lyrics-col-heads' + (originalVietnamese ? ' single-col' : '')}>
            <span>{originalVietnamese ? 'Tiếng Việt (lời gốc)' : 'Lời gốc'}</span>
            {!originalVietnamese && <span>Tiếng Việt{isTranslatingNow && <em className="col-translating-tag"><span className="status-spin-ring" aria-hidden="true" />Đang dịch…</em>}</span>}
          </div>}
          <div className="lyrics compact-lyrics">{excerpt.map((line, index) => {
            const origLong = isLineTooLong(line.text);
            const transLong = !originalVietnamese && isLineTooLong(line.translation);
            return <div key={line.id}
              onClick={() => setSelectedLineIndex(index)}
              className={'lyric-row compact-row' + (line === currentLine ? ' active' : '') + (index === selectedLineIndex ? ' selected' : '')}>
              <div className="lyric-time-col">
                <span className="lyric-time">{formatTime(Math.max(shiftTime(line.time), Number(start)))}</span>
                <div className="line-tools">
                  <button className="action mini" type="button" disabled={busy} title="Sớm hơn 0,2 giây" aria-label="Sớm hơn 0,2 giây" onClick={() => shiftSingleLine(line.id, line.time - 0.2)}>−0,2s</button>
                  <button className="action mini" type="button" disabled={busy} title="Muộn hơn 0,2 giây" aria-label="Muộn hơn 0,2 giây" onClick={() => shiftSingleLine(line.id, line.time + 0.2)}>+0,2s</button>
                  <button className="action mini" type="button" disabled={busy || !clip} title="Đặt thời điểm bắt đầu dòng theo vị trí đang phát" aria-label="Gán mốc đang phát"
                    onClick={() => shiftSingleLine(line.id, currentMark() - lyricOffset)}>Gán mốc</button>
                  <button className={'action mini' + (origLong || transLong ? ' warn-btn' : '')} type="button" disabled={busy}
                    title="Tách thành 2 câu theo ranh giới mệnh đề" aria-label="Tách câu" onClick={() => splitLine(line)}>Tách</button>
                  {index + 1 < excerpt.length && <button className="action mini" type="button" disabled={busy}
                    title="Gộp liền với dòng kế tiếp (dùng khi phụ đề gốc bị cắt lửng câu)" aria-label="Gộp với dòng dưới"
                    onClick={() => mergeWithNextLine(line)}>Gộp ↓</button>}
                  <button className="action mini danger" type="button" disabled={busy} title="Xóa dòng phụ đề" aria-label="Xóa dòng phụ đề"
                    onClick={() => removeLine(line.id)}>Xóa</button>
                </div>
              </div>
              <div className="lyric-field">
                <textarea aria-label={originalVietnamese ? 'Tiếng Việt (lời gốc)' : 'Lời gốc'} lang={originalVietnamese ? 'vi' : undefined} rows={1} maxLength={1000} disabled={busy}
                  className={origLong ? 'too-long' : undefined}
                  value={line.text}
                  onFocus={() => { setSelectedLineIndex(index); showLine(shiftTime(line.time)); }}
                  onChange={event => editLine(line.id, 'text', event.target.value)} />
                {origLong && <span className="line-warn">Câu dài ({line.text.length})</span>}
              </div>
              {!originalVietnamese && <div className="lyric-field">
                <textarea aria-label="Tiếng Việt" lang="vi" rows={1} maxLength={1000} disabled={busy}
                  placeholder={!line.translation && isTranslatingNow ? 'Đang dịch sang tiếng Việt…' : undefined}
                  className={[transLong && 'too-long', (!line.translation && isTranslatingNow) && 'translating-box'].filter(Boolean).join(' ') || undefined}
                  value={line.translation}
                  onFocus={() => { setSelectedLineIndex(index); showLine(shiftTime(line.time)); }}
                  onChange={event => editLine(line.id, 'translation', event.target.value)} />
                {transLong && <span className="line-warn">Câu dài ({line.translation.length})</span>}
              </div>}
            </div>;
          })}
          {!excerpt.length && <p className="secondary">Đoạn này chưa có lời kèm mốc.</p>}
          </div>
          <details>
            <summary>Nguồn phụ đề khác</summary>
            <div className="controls">
            <button className="action primary" type="button" disabled={busy} onClick={() => loadCaptions('whisper')}>⚡ Chép lời &amp; khớp mốc · RTX GPU</button>
            {segment.youtubeId && !recording && <button className="action" disabled={busy}
              onClick={() => loadCaptions('youtube')}>Lấy phụ đề YouTube</button>}
            <button className="action" disabled={busy} onClick={() => loadCaptions('audio')}>Chép lời từ nhạc · Gemini</button>
            {segment.youtubeId && !recording && <button className="action" disabled={busy}
              onClick={() => loadCaptions('video')}>Đọc chữ trong video · Gemini</button>}
            </div>
            <p className="secondary">Tiktok Music tự lấy phụ đề và dịch. Khi cần nhận dạng, Gemini nhận đoạn đã chọn và có thể tính phí API.</p>
          </details>
        </section>
        <section className="export-panel"><h2>Dựng video</h2>
          <label className="tiktok-caption-editor">Mô tả TikTok
            <textarea rows={4} value={tiktokCaption} disabled={busy} onChange={e => setEditedTikTokCaption(e.target.value)} />
          </label>
          <div className="caption-copy-row">
            <button className="action mini" type="button" onClick={() => copyTikTokCaption(tiktokCaption)}>Chép mô tả</button>
            <button className="action mini" type="button" onClick={copyClipTimestamps}>Chép mốc giây (.txt)</button>
          </div>
          <details className="export-accordion"><summary>Chỉnh điểm đầu và cuối (giây)</summary>
          <div className="timing">
            <div className="timing-field">
              <label>Bắt đầu (giây)<input type="number" min="0" max={fullDuration || undefined} step="0.001" value={start} disabled={rangeBusy}
                aria-invalid={invalidRange || undefined} aria-describedby={invalidRange ? 'range-status' : undefined}
                onBlur={() => setRangeTouched(true)}
                onChange={event => commitManualRange(event.target.value, end)}/></label>
              <div className="mini-controls">
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('start', Number(start) - 0.5)}>-0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('start', Number(start) + 0.5)}>+0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy || (!clip && fullPosition === null)} onClick={() => adjustRange('start', currentMark())}>Lấy thời điểm hiện tại</button>
              </div>
            </div>
            <div className="timing-field">
              <label>Kết thúc (giây)<input type="number" min="0" max={fullDuration || undefined} step="0.001" value={end} disabled={rangeBusy}
                aria-invalid={invalidRange || undefined} aria-describedby={invalidRange ? 'range-status' : undefined}
                onBlur={() => setRangeTouched(true)}
                onChange={event => commitManualRange(start, event.target.value)}/></label>
              <div className="mini-controls">
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('end', Number(end) - 0.5)}>-0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('end', Number(end) + 0.5)}>+0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy || (!clip && fullPosition === null)} onClick={() => adjustRange('end', currentMark())}>Lấy thời điểm hiện tại</button>
              </div>
            </div>
          </div>
          </details>
          <p id="range-status" className={'range-status ' + (rangeStatusTone === 'empty' ? 'is-empty' : 'has-tone tone-' + rangeStatusTone)} role="status">
            {rangeStatusTone !== 'empty' && <>
              <StatusLeadIcon tone={rangeStatusTone} />
              <span className="range-status-text">{rangeStatusText.replace(/^[✓⚠]\s*/, '')}</span>
            </>}
          </p>
          <details className="export-accordion">
            <summary>Tùy chọn xuất: {exportMode === 'both' ? '2 bản' : exportMode === 'audio_only' ? 'Có nhạc' : 'Không tiếng'} · {playbackSpeed}x · {fadeAudio ? 'Fade' : 'Không fade'} · {saveSrt ? 'Kèm .srt' : 'Không .srt'}</summary>
            <div className="export-opts">
              <label>Video xuất ra
                <select value={exportMode} disabled={busy} onChange={e => setExportMode(e.target.value)}>
                  {exportModes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label>Tốc độ phát
                <select value={playbackSpeed} disabled={busy} onChange={e => setPlaybackSpeed(Number(e.target.value))}>
                  {speedOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="check"><input type="checkbox" checked={fadeAudio} disabled={busy}
                onChange={e => setFadeAudio(e.target.checked)} /> Tăng dần âm lượng ở đầu, giảm dần ở cuối</label>
              <label className="check"><input type="checkbox" checked={saveSrt} disabled={busy}
                onChange={e => setSaveSrt(e.target.checked)} /> Lưu kèm tệp phụ đề (.srt)</label>
            </div>
          </details>
          {queue.length > 0 && <div className="queue-box">
            <div className="queue-head">
              <strong>Hàng đợi ({queue.length}) · {driveSynced ? '☁ Drive' : 'Cục bộ'}</strong>
              <button className="action mini primary" type="button" disabled={busy} onClick={runQueue}>Xuất tất cả</button>
            </div>
            {queue.map(item => <div key={item.id} className="queue-item">
              <span>{item.title} · {formatTime(item.start)}→{formatTime(item.end)}</span>
              <button className="action mini danger" type="button" disabled={busy}
                onClick={() => setQueue(prev => prev.filter(q => q.id !== item.id))}>×</button>
            </div>)}
          </div>}
          <div className="export-sticky-footer">
            <div className="controls">
              <SettingTip text="Lưu đoạn và thiết lập vào hàng đợi đồng bộ Drive.">{id =>
                <button className="action" aria-describedby={id} disabled={exportBlocked} onClick={enqueueExport}>Đưa vào hàng đợi</button>}
              </SettingTip>
              <button className="action primary" disabled={Boolean(exportBlockedReason)} onClick={exportVideo}
                aria-describedby={exportBlockedReason ? 'export-blocked-reason' : undefined}>{audioOnly ? 'Xuất ngay (không sub)' : 'Xuất ngay'}</button>
            </div>
            {exportBlockedReason && <p id="export-blocked-reason" className="secondary" role="status">{exportBlockedReason}</p>}
          </div>
        </section>
      </div>}
      {!libraryView && step === 2 && <section>
        {busy && <progress aria-label="Đang dựng video"/>}
        {!busy && <div className="controls">
          {result && <button className="action primary" onClick={() => act('', () => api.openVideo(result.name))}>Mở video</button>}
          {result && <button className="action" type="button" onClick={() => saveCover({
            title: result.title,
            artist: result.artist,
            theme: result.theme || theme,
            backgroundImage: result.backgroundImage ?? backgroundImage,
            outputName: (result.title || 'Tiktok Music') + ' - Bia.png'
          })}>Lưu ảnh bìa (.png)</button>}
          {result && <button className="action" type="button" onClick={() => copyTikTokCaption(result.tiktokCaption ?? makeTikTokCaption(result.title, result.artist))}>Chép mô tả TikTok</button>}
          <button className="action" onClick={() => navigate(1)}>Về chỉnh sửa video</button>
        </div>}
      </section>}
      <div className="status-bar">
        <p className={'status' + (busy && status ? ' is-busy-status' : '')} role="status">
          {busy && status && <span className="status-spin-ring" aria-hidden="true" />}
          <span>{status}</span>
        </p>
        {busy && <button className="action" type="button" onClick={() => {
          api.cancelTask().catch(() => {});
          setStatus('Đang hủy tác vụ…');
        }}>Hủy</button>}
      </div>
    </section>
    {playing && <section className="dock glass" aria-label="Trình phát video">
      <div className="dock-head">
        <span>{playing.title}</span>
        <button className="icon" type="button" aria-label="Đóng trình phát" onClick={() => setPlaying(null)}>✕</button>
      </div>
      <video key={playing.url} controls autoPlay src={playing.url}
        onError={() => setStatus('Không phát được tệp video này.')} />
    </section>}
    <dialog className="gemini-dialog paste-dialog" ref={pasteTransDialog} aria-labelledby="paste-trans-heading">
      <form onSubmit={applyPastedTranslations}>
        <h2 id="paste-trans-heading">Dán bản dịch Tiếng Việt ({excerpt.length} dòng)</h2>
        <p className="secondary">Mỗi dòng tiếng Việt sẽ tự động gán khớp 1-1 vào từng câu lời gốc của đoạn đang chọn (hỗ trợ Ctrl+Z hoàn tác).</p>
        <textarea rows={8} value={pasteTransText} onChange={e => setPasteTransText(e.target.value)}
          placeholder={excerpt.slice(0, 4).map((l, i) => `Dòng ${i + 1}: ${l.text.replace(/\s+/g, ' ')}`).join('\n')} />
        <div className="controls">
          <button className="action primary" type="submit" disabled={!pasteTransText.trim()}>Áp dụng bản dịch</button>
          <button className="action" type="button" onClick={() => pasteTransDialog.current?.close()}>Đóng</button>
        </div>
      </form>
    </dialog>
        <dialog className="gemini-dialog paste-dialog" ref={pasteDialog} aria-labelledby="paste-heading">
      <form onSubmit={applyPastedLyrics}>
        <h2 id="paste-heading">Dán lời cả bài hát</h2>
        <p className="secondary">Mỗi dòng sẽ tự tách thành 1 câu để bạn bấm phím M gán nhịp nhanh.</p>
        <textarea rows={8} value={pasteText} onChange={e => setPasteText(e.target.value)}
          placeholder="Dán toàn bộ lời bài hát vào đây…" />
        <div className="controls">
          <button className="action primary" type="submit">Tách thành câu</button>
          <button className="action" type="button" onClick={() => pasteDialog.current?.close()}>Đóng</button>
        </div>
      </form>
    </dialog>
  </main>;
}

createRoot(document.getElementById('root')).render(<App/>);
