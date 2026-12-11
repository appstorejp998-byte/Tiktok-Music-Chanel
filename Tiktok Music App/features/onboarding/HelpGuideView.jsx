import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const api = window.tiktok;
const GUIDE_SEEN_KEY = 'tiktok_music_welcome_dismissed_v1';
const AI_STUDIO_URL = 'ht' + 'tps://aistudio.google.com/apikey';
const GROQ_KEYS_URL = 'ht' + 'tps://console.groq.com/keys';

import { TOUR_STAGES } from './tourStages.js';
import { detectCurrentAppStageIndex, findHeaderSearchInput, isVisibleRect, resolveTargetElement } from './tourTargets.js';

export function HeaderUpdateButton({ busy }) {
  const [avail, setAvail] = useState(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    let lastCheckTs = 0;
    const probeNow = (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckTs < 15000) return;
      lastCheckTs = now;
      api.checkForUpdates?.()
        .then(res => { if (res?.hasUpdate) setAvail(res); })
        .catch(() => {});
    };
    const bootTimer = setTimeout(() => probeNow(true), 2000);
    const pollTimer = setInterval(() => probeNow(true), 90000);
    const onWinFocus = () => probeNow(false);
    const onDetected = ev => { if (ev?.detail?.hasUpdate) setAvail(ev.detail); };
    window.addEventListener('focus', onWinFocus);
    window.addEventListener('tiktok-update-found', onDetected);
    return () => {
      clearTimeout(bootTimer);
      clearInterval(pollTimer);
      window.removeEventListener('focus', onWinFocus);
      window.removeEventListener('tiktok-update-found', onDetected);
    };
  }, []);

  if (!avail?.hasUpdate) return null;

  async function installNow() {
    setApplying(true);
    try {
      await api.applyOnlineUpdate?.();
    } catch {
      setApplying(false);
      window.dispatchEvent(new CustomEvent('tiktok-open-guide', { detail: 'update' }));
    }
  }

  return <button type="button" className="action header-ota-btn" disabled={busy || applying}
    title={avail.notes ? `Bản mới v${avail.latestVersion}: ${avail.notes}` : `Cập nhật nhanh lên v${avail.latestVersion}`}
    onClick={installNow}>
    {applying ? '⟳ Đang cập nhật…' : `⬇ Cập nhật v${avail.latestVersion} (${avail.sizeKB || 320} KB)`}
  </button>;
}

export function WelcomeTipBanner() {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(GUIDE_SEEN_KEY) === '1'; }
    catch { return false; }
  });

  if (dismissed) return null;

  function closeBanner() {
    setDismissed(true);
    try { localStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch {}
  }

  return <div className="welcome-tip-banner" role="region" aria-label="Hướng dẫn nhanh cho người mới">
    <div className="welcome-tip-body">
      <span className="welcome-badge">Mới</span>
      <span>
        <strong>Làm quen nhanh theo từng màn hình!</strong> Bấm <em>Xem hướng dẫn nhanh</em> để trải nghiệm thực tế ngay trên bài mẫu <strong>A Thousand Years</strong>.
      </span>
    </div>
    <div className="welcome-tip-actions">
      <button type="button" className="action mini primary" onClick={() => window.dispatchEvent(new CustomEvent('tiktok-open-guide', { detail: 'tour' }))}>
        ▶ Xem hướng dẫn nhanh
      </button>
      <button type="button" className="action mini" onClick={() => window.dispatchEvent(new CustomEvent('tiktok-open-guide', { detail: 'ai' }))}>
        Bật AI dịch lời miễn phí
      </button>
      <button type="button" className="search-clear" aria-label="Ẩn thanh chào mừng" title="Ẩn thông báo này" onClick={closeBanner}>×</button>
    </div>
  </div>;
}


class TourSafeBoundary extends React.Component {
  constructor(p) { super(p); this.state = { err: false }; }
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e) { console.warn('[tour-boundary]', e); this.props.onRecover?.(); }
  render() { return this.state.err ? null : this.props.children; }
}


function setReactInputValue(inp, text) {
  const prev = inp.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  if (setter) setter.call(inp, text);
  else inp.value = text;
  if (inp._valueTracker) inp._valueTracker.setValue(prev);
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

function submitHeaderSearchBox(inp) {
  if (!inp) return false;
  const form = inp.closest('form');
  if (form) {
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return true;
  }
  const container = inp.closest('.search-box, .search, .search-bar, .search-wrap') || inp.parentElement;
  if (container) {
    for (const btn of container.querySelectorAll('button')) {
      const meta = ((btn.className || '') + ' ' + (btn.title || '') + ' ' + (btn.getAttribute('aria-label') || '') + ' ' + (btn.textContent || '')).trim();
      const lbl = (btn.textContent || '').trim();
      if (/clear|reset|xóa|xoá/i.test(meta) || lbl === '×' || lbl === '✕' || lbl.toLowerCase() === 'x') continue;
      btn.click();
      return true;
    }
  }
  return false;
}

export function HelpGuide({ busy }) {
  const [tourOpen, setTourOpen] = useState(false);
  const [stageIdx, setStageIdx] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const [spotRect, setSpotRect] = useState(null);
  const [dockPos, setDockPos] = useState('bottom-right');

  const utilDialog = useRef();
  const [utilTab, setUtilTab] = useState('system');
  const [diag, setDiag] = useState(null);
  const [checking, setChecking] = useState(false);
  const [folderMsg, setFolderMsg] = useState('');
  const [updInfo, setUpdInfo] = useState(null);
  const [updCheck, setUpdCheck] = useState(null);
  const [updUrlInput, setUpdUrlInput] = useState('');
  const [updBusy, setUpdBusy] = useState(false);
  const [updMsg, setUpdMsg] = useState('');

  const activeStage = TOUR_STAGES[stageIdx] || TOUR_STAGES[0];
  const activeStep = activeStage.steps[stepIdx] || activeStage.steps[0];

  function switchTourStage(nextStageIdx, nextStepIdx = 0) {
    setStageIdx(nextStageIdx);
    setStepIdx(nextStepIdx);
    // Tell App to switch screen & auto-load "A Thousand Years" demo song if entering Stage 2/3 without a song!
    window.dispatchEvent(new CustomEvent('tiktok-tour-sync-stage', { detail: { stageIdx: nextStageIdx } }));
  }

  function startInteractiveTour(customStage = null, customStep = 0) {
    utilDialog.current?.close?.();
    const detected = customStage !== null ? customStage : detectCurrentAppStageIndex();
    setStageIdx(detected);
    setStepIdx(customStep);
    setTourOpen(true);
    window.dispatchEvent(new CustomEvent('tiktok-tour-sync-stage', { detail: { stageIdx: detected } }));
  }

  function openUtilityModal(initialTab = 'system') {
    setTourOpen(false);
    setUtilTab(initialTab);
    setFolderMsg('');
    utilDialog.current?.showModal();
    loadUpdateTab(initialTab === 'update');
    if (initialTab === 'system' || !diag) runDiagnostics();
  }

  useLayoutEffect(() => {
    if (!tourOpen) {
      setSpotRect(null);
      return;
    }
    let rafId = 0;
    const updateSpotlight = (allowScroll = false) => {
      const targetKey = activeStep?.target;
      const el = resolveTargetElement(targetKey);
      if (!el) {
        setSpotRect(null);
        setDockPos('bottom-right');
        return;
      }
      if (allowScroll) {
        const initR = el.getBoundingClientRect();
        if (initR.top < 6 || initR.bottom > window.innerHeight - 6) {
          try { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch {}
        }
      }
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) {
        setSpotRect(null);
        setDockPos('bottom-right');
        return;
      }
      const pad = 6;
      const box = {
        top: Math.max(4, Math.round(r.top - pad)),
        left: Math.max(4, Math.round(r.left - pad)),
        width: Math.min(window.innerWidth - 8, Math.round(r.width + pad * 2)),
        height: Math.min(window.innerHeight - 8, Math.round(r.height + pad * 2))
      };
      setSpotRect(box);

      if (box.top + box.height <= 115) {
        const centerX = box.left + box.width / 2;
        setDockPos(centerX < window.innerWidth * 0.5 ? 'top-left' : 'top-right');
      } else if (box.left + box.width * 0.5 < window.innerWidth * 0.44 && box.width < window.innerWidth * 0.52) {
        setDockPos('bottom-right');
      } else {
        const overlapsBR = (box.left + box.width > window.innerWidth * 0.56) && (box.top + box.height > window.innerHeight * 0.40) && (box.width < window.innerWidth * 0.75);
        setDockPos(overlapsBR ? 'bottom-left' : 'bottom-right');
      }
    };

    updateSpotlight(true);
    // Re-probe quickly after React switches screen / mounts demo song DOM
    const t1 = setTimeout(() => updateSpotlight(true), 90);
    const t2 = setTimeout(() => updateSpotlight(false), 280);
    const onResizeOrScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => updateSpotlight(false));
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [tourOpen, stageIdx, stepIdx, activeStep?.target]);

  useEffect(() => { if (!tourOpen) window.__TT_TOUR_STAGE3__ = false; }, [tourOpen]);

  // Auto-focus search input on Stage 1 Step 1 ('search')
  useEffect(() => {
    if (!tourOpen || activeStep?.target !== 'search') return;
    const t = setTimeout(() => {
      if (document.activeElement?.classList?.contains('help-guide-btn')) {
        try { document.activeElement.blur(); } catch {}
      }
      const inp = findHeaderSearchInput();
      if (inp) {
        try { inp.focus({ preventScroll: true }); } catch {}
      }
    }, 65);
    return () => clearTimeout(t);
  }, [tourOpen, stageIdx, stepIdx, activeStep?.target]);

  // Global Enter-to-Search + Tour keyboard navigation
  useEffect(() => {
    const onKeyCapture = ev => {
      if (ev.isComposing || ev.__ttSyntheticEnter) return;
      const searchInp = findHeaderSearchInput();
      const inSearchInput = Boolean(searchInp && ev.target === searchInp);
      const onTourSearchStep = Boolean(tourOpen && activeStep?.target === 'search' && !ev.target?.closest?.('.tour-nav-btns, .tour-close-btn, .tour-stage-pills, .tour-util-links'));

      if (ev.key === 'Enter' && (inSearchInput || onTourSearchStep) && searchInp) {
        const curVal = (searchInp.value || '').trim();
        if (curVal) {
          window.__TT_ENTER_SEARCH_FIRED__ = true;
          if (tourOpen) setTourOpen(false);
          submitHeaderSearchBox(searchInp);
          return;
        }
        if (tourOpen && activeStep?.target === 'search') {
          ev.preventDefault();
          ev.stopPropagation();
          setReactInputValue(searchInp, 'A Thousand Years');
          window.__TT_ENTER_SEARCH_FIRED__ = true;
          setTimeout(() => {
            setTourOpen(false);
            if (!submitHeaderSearchBox(searchInp)) {
              const enterEv = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true });
              enterEv.__ttSyntheticEnter = true;
              searchInp.dispatchEvent(enterEv);
            }
          }, 65);
          return;
        }
      }

      if (!tourOpen) return;
      const inEditable = /^(INPUT|TEXTAREA|SELECT)$/i.test(ev.target?.tagName || '');
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setTourOpen(false);
      } else if (ev.key === 'ArrowRight' && !inEditable) {
        ev.preventDefault();
        goNextStep();
      } else if (ev.key === 'ArrowLeft' && !inEditable) {
        ev.preventDefault();
        goPrevStep();
      }
    };
    window.addEventListener('keydown', onKeyCapture, true);
    return () => window.removeEventListener('keydown', onKeyCapture, true);
  }, [tourOpen, stageIdx, stepIdx, activeStep?.target]);

  useEffect(() => {
    const handler = ev => {
      const mode = ev?.detail || 'tour';
      if (mode === 'system' || mode === 'update' || mode === 'shortcuts') {
        openUtilityModal(mode);
      } else if (mode === 'ai') {
        startInteractiveTour(2, 1);
      } else {
        startInteractiveTour(null, 0);
      }
    };
    window.addEventListener('tiktok-open-guide', handler);
    return () => window.removeEventListener('tiktok-open-guide', handler);
  }, []);

  function goNextStep() {
    if (stepIdx + 1 < activeStage.steps.length) {
      setStepIdx(stepIdx + 1);
    } else if (stageIdx + 1 < TOUR_STAGES.length) {
      switchTourStage(stageIdx + 1, 0);
    } else {
      setTourOpen(false);
    }
  }

  function goPrevStep() {
    if (stepIdx > 0) {
      setStepIdx(stepIdx - 1);
    } else if (stageIdx > 0) {
      const prevStage = TOUR_STAGES[stageIdx - 1];
      switchTourStage(stageIdx - 1, prevStage.steps.length - 1);
    }
  }

  async function runDiagnostics() {
    setChecking(true);
    setFolderMsg('');
    try {
      const res = await api.systemCheck?.();
      if (res) setDiag(res);
    } catch (err) {
      setFolderMsg((err?.message || 'Không kiểm tra được hệ thống').replace(/^Error invoking remote method '[^']+': Error: /, ''));
    } finally {
      setChecking(false);
    }
  }

  async function loadUpdateTab(autoCheckOnline = false) {
    setUpdMsg('');
    try {
      const info = await api.getUpdateInfo?.();
      if (info) {
        setUpdInfo(info);
        setUpdUrlInput(prev => prev || info.updateUrl || '');
        if (autoCheckOnline && info.configured) await triggerCheckUpdate(info.updateUrl);
      }
    } catch {}
  }

  async function triggerCheckUpdate(overrideUrl = '') {
    setUpdBusy(true);
    setUpdMsg('Đang kiểm tra phiên bản mới…');
    try {
      const res = await api.checkForUpdates?.(overrideUrl);
      setUpdCheck(res);
      if (res?.hasUpdate) {
        window.dispatchEvent(new CustomEvent('tiktok-update-found', { detail: res }));
        setUpdMsg(`✓ Đã có bản mới v${res.latestVersion} (${res.sizeKB} KB)! Bấm "Cập nhật ngay" bên dưới.`);
      } else if (res?.configured) {
        setUpdMsg(`✓ Bạn đang dùng phiên bản mới nhất (v${res.currentVersion}).`);
      } else {
        setUpdMsg(res?.message || 'Chưa cấu hình đường dẫn cập nhật.');
      }
    } catch (err) {
      setUpdMsg((err?.message || 'Lỗi kiểm tra cập nhật').replace(/^Error invoking remote method '[^']+': Error: /, ''));
    } finally {
      setUpdBusy(false);
    }
  }

  async function changeOutputDir() {
    try {
      const picked = await api.pickOutputFolder?.();
      if (picked) {
        setDiag(prev => prev ? { ...prev, outputDir: picked } : prev);
        setFolderMsg('✓ Đã đổi thư mục lưu video xuất ra: ' + picked);
      }
    } catch (err) {
      setFolderMsg((err?.message || 'Không đổi được thư mục').replace(/^Error invoking remote method '[^']+': Error: /, ''));
    }
  }

  const isFirstOverall = stageIdx === 0 && stepIdx === 0;
  const isLastOverall = stageIdx === TOUR_STAGES.length - 1 && stepIdx === activeStage.steps.length - 1;

  const tourPortal = (tourOpen && typeof document !== 'undefined') ? createPortal(
    <div className="tour-portal-root">
      {spotRect
        ? <div className="tour-spotlight-ring" aria-hidden="true" style={{
            top: spotRect.top + 'px',
            left: spotRect.left + 'px',
            width: spotRect.width + 'px',
            height: spotRect.height + 'px'
          }} />
        : <div className="tour-subtle-backdrop" aria-hidden="true" onClick={() => setTourOpen(false)} />}

      <aside className={'help-tour-card dock-' + dockPos} role="dialog" aria-labelledby="tour-step-title">
        <div className="tour-card-heading">
          <span>Hướng dẫn</span>
          <button type="button" className="tour-close-btn" aria-label="Đóng hướng dẫn" title="Đóng (Esc)"
            onClick={() => setTourOpen(false)}>✕</button>
        </div>
        <div className="tour-stage-pills" role="tablist" aria-label="Chọn màn hình hướng dẫn">
            {TOUR_STAGES.map((st, idx) => (
              <button key={st.id} type="button" role="tab" aria-selected={stageIdx === idx}
                className={'tour-stage-pill' + (stageIdx === idx ? ' active' : '')}
                onClick={() => switchTourStage(idx, 0)}>
                {st.label}
              </button>
            ))}
        </div>

        <div className="tour-step-meta">
          <span className="tour-step-counter">
            Bước {stepIdx + 1}/{activeStage.steps.length}
          </span>
          <div className="tour-progress-dots" role="group" aria-label="Chọn bước hướng dẫn">
            {activeStage.steps.map((_, i) => (
              <button key={i} type="button" className={'tour-dot' + (i === stepIdx ? ' active' : (i < stepIdx ? ' done' : ''))}
                aria-label={'Bước ' + (i + 1)} aria-current={i === stepIdx ? 'step' : undefined}
                onClick={() => setStepIdx(i)} />
            ))}
          </div>
        </div>

        <h3 id="tour-step-title" className="tour-step-title">{activeStep.title}</h3>
        <p className="tour-step-desc">{activeStep.desc}</p>

        {Array.isArray(activeStep.tips) && activeStep.tips.length > 0 && (
          <ul className="tour-tips-list">
            {activeStep.tips.map((tip, i) => <li key={i}>{tip}</li>)}
          </ul>
        )}

        {activeStep.showAiActions && (
          <div className="tour-ai-actions">
            <button type="button" className="action mini primary" onClick={() => api.openHelpLink?.(AI_STUDIO_URL)}>
              ↗ Lấy mã kết nối Gemini
            </button>
            <button type="button" className="action mini" onClick={() => api.openHelpLink?.(GROQ_KEYS_URL)}>
              ↗ Lấy khóa Groq (hạn mức theo tài khoản)
            </button>
            <button type="button" className="action mini primary" onClick={() => {
              setTourOpen(false);
              window.dispatchEvent(new CustomEvent('tiktok-open-ai-settings'));
            }}>
              ⚙ Dán khóa ngay
            </button>
          </div>
        )}

        <div className="tour-card-footer">
          <div className="tour-util-links">
            <button type="button" className="tour-link-btn" onClick={() => openUtilityModal('shortcuts')}>
              ⌨ Phím tắt
            </button>
            <button type="button" className="tour-link-btn" onClick={() => openUtilityModal('system')}>
              🛠 Kiểm tra máy & Cập nhật
            </button>
          </div>
          <div className="tour-nav-btns">
            <button type="button" className="action mini" disabled={isFirstOverall} onClick={goPrevStep}>
              ← Trước
            </button>
            <button type="button" className="action mini primary" onClick={goNextStep}>
              {isLastOverall ? '✓ Hoàn tất' : (stepIdx + 1 < activeStage.steps.length ? 'Tiếp theo →' : 'Sang màn tiếp theo →')}
            </button>
          </div>
        </div>
      </aside>
    </div>,
    document.body
  ) : null;

  const utilityDialogPortal = (typeof document !== 'undefined') ? createPortal(
    <dialog className="gemini-dialog help-guide-dialog" ref={utilDialog} aria-labelledby="util-guide-heading">
      <div className="help-guide-head">
        <div>
          <h2 id="util-guide-heading">Công cụ Hệ thống & Cập nhật {updInfo?.currentVersion ? `(v${updInfo.currentVersion})` : ''}</h2>
          <p className="secondary">Kiểm tra môi trường máy, đổi thư mục xuất MP4, tra cứu phím tắt và cập nhật phiên bản mới.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button type="button" className="action mini primary" onClick={() => startInteractiveTour(null, 0)}>
            ▶ Mở lại Hướng dẫn từng bước
          </button>
          <button type="button" className="icon" aria-label="Đóng" onClick={() => utilDialog.current?.close()}>✕</button>
        </div>
      </div>

      <div className="chart-tabs help-guide-tabs" role="tablist">
        {[
          ['system', '1. Kiểm tra máy & Thư mục'],
          ['update', '2. Cập nhật bản mới (OTA)'],
          ['shortcuts', '3. Bảng phím tắt nhanh']
        ].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={utilTab === id}
            className={utilTab === id ? 'active' : ''}
            onClick={() => {
              setUtilTab(id);
              if (id === 'system') runDiagnostics();
              if (id === 'update') loadUpdateTab(true);
            }}>
            {label}
          </button>
        ))}
      </div>

      <div className="help-guide-content">
        {utilTab === 'system' && <div className="guide-cards">
          <div className="guide-step-card">
            <div className="sys-head-row">
              <b>Trạng thái công cụ trên máy tính này</b>
              <button type="button" className="action mini" disabled={checking} onClick={runDiagnostics}>
                {checking ? 'Đang kiểm tra…' : '↻ Kiểm tra lại'}
              </button>
            </div>
            {!diag && <p className="secondary">Đang quét cấu hình máy…</p>}
            {diag && <div className="sys-check-list">
              <div className="sys-item">
                <span className={'sys-dot ' + (diag.ffmpegOk ? 'ok' : 'err')}>{diag.ffmpegOk ? '✓' : '✕'}</span>
                <div>
                  <strong>Bộ dựng video & âm thanh (FFmpeg)</strong>
                  <small>{diag.ffmpegOk ? `Sẵn sàng (${diag.ffmpegPath})` : 'Tự động kích hoạt khi xuất video'}</small>
                </div>
              </div>
              <div className="sys-item">
                <span className={'sys-dot ' + (diag.pythonOk ? 'ok' : 'err')}>{diag.pythonOk ? '✓' : '✕'}</span>
                <div>
                  <strong>Động cơ xử lý Python & tải nhạc (yt-dlp)</strong>
                  <small>{diag.pythonOk ? `${diag.pythonVersion} · yt-dlp: ${diag.ytdlpOk ? 'Sẵn sàng' : 'Tự cài khi dùng'}` : 'Đang khởi tạo…'}</small>
                </div>
              </div>
              <div className="sys-item">
                <span className={'sys-dot ' + (diag.whisperOk ? 'ok' : 'warn')}>{diag.whisperOk ? '✓' : '•'}</span>
                <div>
                  <strong>AI Tự khớp giọng hát (faster-whisper)</strong>
                  <small>{diag.whisperOk ? `Sẵn sàng (${diag.cudaOk ? 'Tăng tốc phần cứng GPU CUDA' : 'Chế độ CPU thông minh'})` : 'Tùy chọn'}</small>
                </div>
              </div>
              <div className="sys-item">
                <span className={'sys-dot ' + (diag.keyCount > 0 ? 'ok' : 'warn')}>{diag.keyCount > 0 ? '✓' : '•'}</span>
                <div>
                  <strong>Khóa AI Dịch lời nhạc</strong>
                  <small>{diag.keyCount > 0 ? `Đang kích hoạt: ${diag.keySummary}` : 'Đang dùng cổng dịch miễn phí mặc định.'}</small>
                </div>
              </div>
              {diag.networkSources && <div className="sys-item">
                <span className={'sys-dot ' + (Object.values(diag.networkSources).every(item => item.ok) ? 'ok' : 'warn')}>
                  {Object.values(diag.networkSources).every(item => item.ok) ? '✓' : '•'}
                </span>
                <div>
                  <strong>Kết nối nguồn nhạc trực tuyến</strong>
                  <small>
                    {Object.entries(diag.networkSources).map(([id, item]) =>
                      `${id === 'lyrics' ? 'Lời' : id[0].toUpperCase() + id.slice(1)}: ${item.ok ? 'OK' : 'Bị chặn'}`
                    ).join(' · ')}
                  </small>
                </div>
              </div>}
            </div>}
          </div>
          <div className="guide-step-card">
            <b>Thư mục lưu Video MP4 xuất ra</b>
            <p className="secondary" style={{ wordBreak: 'break-all' }}>{diag?.outputDir || 'Đang đọc đường dẫn…'}</p>
            <p className="secondary">Nếu nguồn nhạc bị chặn, hãy kiểm tra Windows Firewall cho phép Tiktok Music và Python truy cập Internet. Mạng công ty có thể cần cho phép YouTube, SoundCloud, Spotify và LRCLIB.</p>
            <div className="controls">
              <button type="button" className="action mini primary" onClick={changeOutputDir}>📁 Đổi thư mục lưu video…</button>
              <button type="button" className="action mini" onClick={() => api.openOutputFolder?.()}>↗ Mở thư mục hiện tại</button>
            </div>
            {folderMsg && <p className="secondary" style={{ color: '#7dd3fc', marginTop: '6px' }}>{folderMsg}</p>}
          </div>
        </div>}

        {utilTab === 'update' && <div className="guide-cards">
          <div className="guide-step-card">
            <b>Phiên bản đang chạy: v{updInfo?.currentVersion || '1.0.0'} {updInfo?.isHotpatched ? '(Đã cập nhật nóng)' : '(Bản gốc)'}</b>
            <p>Cập nhật tính năng và giao diện bằng gói cập nhật nhỏ, không cần tải lại toàn bộ bộ cài. Cài đặt và khóa AI hiện có được giữ lại.</p>
            <div className="controls" style={{ marginTop: '10px' }}>
              <button type="button" className="action mini primary" disabled={updBusy} onClick={() => triggerCheckUpdate()}>
                {updBusy ? '⟳ Đang kiểm tra…' : '↻ Kiểm tra bản cập nhật trực tuyến'}
              </button>
              {updCheck?.hasUpdate && <button type="button" className="action mini header-ota-btn" disabled={updBusy} onClick={async () => {
                setUpdBusy(true);
                setUpdMsg(`Đang tải & áp dụng bản v${updCheck.latestVersion}…`);
                try { await api.applyOnlineUpdate?.(); }
                catch (e) { setUpdMsg(e?.message || 'Lỗi cập nhật'); setUpdBusy(false); }
              }}>
                ⬇ Cập nhật ngay lên v{updCheck.latestVersion} ({updCheck.sizeKB} KB)
              </button>}
              <button type="button" className="action mini" disabled={updBusy} onClick={async () => {
                setUpdBusy(true);
                try {
                  const r = await api.applyFileUpdate?.();
                  if (r?.ok) setUpdMsg(`✓ Đã nạp bản v${r.version}, đang khởi động lại…`);
                } catch (e) {
                  setUpdMsg((e?.message || 'Tệp không hợp lệ').replace(/^Error invoking remote method '[^']+': Error: /, ''));
                } finally {
                  setUpdBusy(false);
                }
              }}>
                📦 Nạp tệp cập nhật (.json) từ máy
              </button>
            </div>
            {updCheck?.notes && <p className="secondary" style={{ marginTop: '8px', color: '#a7f3d0' }}>Ghi chú bản mới: {updCheck.notes}</p>}
            {updMsg && <p className="secondary" style={{ marginTop: '8px', color: '#7dd3fc' }}>{updMsg}</p>}
          </div>

          <div className="guide-step-card">
            <b>Đường dẫn kênh cập nhật (Google Drive hoặc GitHub)</b>
            <div className="custom-model-row" style={{ marginTop: '8px' }}>
              <input type="text" value={updUrlInput} disabled={updBusy}
                placeholder="Đường dẫn Google Drive file tiktok-music-ota.json hoặc owner/repo GitHub…"
                onChange={e => setUpdUrlInput(e.target.value)} />
              <button type="button" className="action mini primary" disabled={updBusy} onClick={async () => {
                try {
                  await api.saveUpdateUrl?.(updUrlInput);
                  setUpdMsg('✓ Đã lưu kênh cập nhật!');
                  if (updUrlInput.trim()) await triggerCheckUpdate(updUrlInput.trim());
                } catch (e) {
                  setUpdMsg((e?.message || 'Đường dẫn chưa hợp lệ').replace(/^Error invoking remote method '[^']+': Error: /, ''));
                }
              }}>Lưu kênh</button>
            </div>
            {updInfo?.isHotpatched && <div className="controls" style={{ marginTop: '10px' }}>
              <button type="button" className="action mini danger" disabled={updBusy} onClick={() => api.resetHotpatch?.()}>
                Khôi phục về bản gốc v{updInfo.bundledVersion}
              </button>
            </div>}
          </div>
        </div>}

        {utilTab === 'shortcuts' && <div className="guide-cards">
          <div className="guide-step-card">
            <b>Bảng phím tắt biên tập nhanh (ở Màn hình 2 · Chỉnh sửa video)</b>
            <div className="shortcut-grid">
              <span><kbd>Space</kbd> Phát / Tạm dừng đoạn cắt</span>
              <span><kbd>←</kbd> / <kbd>→</kbd> Tua nhanh 1 giây</span>
              <span><kbd>[</kbd> Đặt điểm Bắt đầu tại vị trí đang nghe</span>
              <span><kbd>]</kbd> Đặt điểm Kết thúc tại vị trí đang nghe</span>
              <span><kbd>M</kbd> Gán mốc dòng phụ đề đang chọn theo nhịp hát</span>
              <span><kbd>Ctrl + Z</kbd> Hoàn tác thao tác sửa / tách / gộp dòng</span>
            </div>
          </div>
        </div>}
      </div>
    </dialog>,
    document.body
  ) : null;

  return <>
    <button className="action help-guide-btn" type="button" disabled={busy}
      onClick={() => tourOpen ? setTourOpen(false) : startInteractiveTour(null, 0)}
      title="Hướng dẫn từng bước theo màn hình & Công cụ hệ thống">
      <span aria-hidden="true">?</span> Hướng dẫn
    </button>
    <TourSafeBoundary key={String(tourOpen)} onRecover={() => setTourOpen(false)}>{tourPortal}</TourSafeBoundary>
    {utilityDialogPortal}
  </>;
}
