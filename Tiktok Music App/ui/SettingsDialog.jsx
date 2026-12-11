const _TT_MARKET_NAMES = { VN: 'Việt Nam', US: 'Âu Mỹ', KR: 'Hàn Quốc', JP: 'Nhật Bản', GB: 'Anh Quốc', UK: 'Anh Quốc', CN: 'Trung Quốc', TW: 'Đài Loan', TH: 'Thái Lan', GLOBAL: 'Toàn cầu' };
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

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

export function Settings({ busy, onPickFolder, onModelChange }) {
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

  useEffect(() => {
    const onOpen = () => {
      setMessage('');
      setKeyDraft('');
      dialog.current?.showModal();
      refreshKeySummary();
    };
    window.addEventListener('tiktok-open-ai-settings', onOpen);
    return () => window.removeEventListener('tiktok-open-ai-settings', onOpen);
  }, []);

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
          setMessage(`✓ Kết nối tốt!${poolNote} (${res.models.length} model Gemini mở + tự động bọc lót chống tạm hết lượt miễn phí trong phút).`);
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
      setMessage('Hãy dán ít nhất 1 mã kết nối AI (Gemini AIza..., Groq gsk_..., hoặc OpenRouter sk-or-...) vào ô bên trên.');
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
          ? `Đang kích hoạt: ${keySummary.summaryText || 'Đã lưu khóa'} · Tự xoay vòng chống tạm hết lượt miễn phí trong phút.`
          : 'Hỗ trợ dán một hoặc nhiều khóa: Gemini (AIza...), Groq (gsk_...) và OpenRouter (sk-or-...). Hạn mức tùy tài khoản và nhà cung cấp.'}</p>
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
          {modelOptions.map(([id, label]) => <option key={id} value={id}>{_TT_MARKET_NAMES[label] || label}</option>)}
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
        <label htmlFor="gemini-key">Dán mã kết nối AI (có thể dán nhiều khóa, cách nhau bằng xuống dòng hoặc dấu phẩy)</label>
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
