// Step 2 (2. Chỉnh sửa video) Spacious 9:16 Stage + Unified Play/Pause + Real Subtitles & Real Audio Timeline (v59)
(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const SVG = {
    bgFrame: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="14" height="14" rx="2.2"/><circle cx="7.5" cy="7.5" r="1.3"/><path d="m17 13-3.8-3.8L5 17"/></svg>',
    expand: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="12.5 3.5 16.5 3.5 16.5 7.5"/><line x1="16.5" y1="3.5" x2="11.5" y2="8.5"/><polyline points="7.5 16.5 3.5 16.5 3.5 12.5"/><line x1="3.5" y1="16.5" x2="8.5" y2="11.5"/></svg>',
    musicSrc: '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 15V5l8-2v10"/><circle cx="5.5" cy="15" r="2.2"/><circle cx="13.5" cy="13" r="2.2"/></svg>',
    bolt: '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linejoin="round"><polygon points="11 2 4 11.5 10 11.5 9 18 16 8.5 10 8.5 11 2"/></svg>',
    play: '<svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor"><polygon points="5.5 3.8 16 10 5.5 16.2 5.5 3.8"/></svg>',
    pause: '<svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor"><rect x="4.8" y="3.8" width="3.5" height="12.4" rx="0.9"/><rect x="11.7" y="3.8" width="3.5" height="12.4" rx="0.9"/></svg>',
    prev: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4.5" y1="4.5" x2="4.5" y2="15.5"/><polygon points="15 4.5 7.5 10 15 15.5 15 4.5"/></svg>',
    next: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="15.5" y1="4.5" x2="15.5" y2="15.5"/><polygon points="5 4.5 12.5 10 5 15.5 5 4.5"/></svg>',
    loop: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="14 3 17 6 14 9"/><path d="M3 10V8a2 2 0 0 1 2-2h12"/><polyline points="6 17 3 14 6 11"/><path d="M17 10v2a2 2 0 0 1-2 2H3"/></svg>',
    vol: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polygon points="9 5 5 8.2 2.5 8.2 2.5 11.8 5 11.8 9 15 9 5"/><path d="M12.5 7.5a3.5 3.5 0 0 1 0 5"/><path d="M15 5.2a6.8 6.8 0 0 1 0 9.6"/></svg>',
    plus: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="10" y1="4" x2="10" y2="16"/><line x1="4" y1="10" x2="16" y2="10"/></svg>',
    wand: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 16.5 9-9"/><path d="m14.5 3.5 2 2-2 2-2-2 2-2Z"/><path d="M8 3v2M3 8h2M16 12v2M15 13h2"/></svg>',
    translate: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h8M7 3v2m2.5 0C8.8 8.2 6.6 10.8 3.5 12.2"/><path d="M5.5 8c1.1 1.6 2.6 3 4.5 3.8"/><path d="m11.5 17 3.2-8 3.2 8M12.6 14.5h4.2"/></svg>',
    sync: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="14 4 17 7 14 10"/><line x1="3" y1="7" x2="17" y2="7"/><polyline points="6 16 3 13 6 10"/><line x1="17" y1="13" x2="3" y2="13"/></svg>',
    search: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="#71717a" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="9" r="5.6"/><line x1="13.2" y1="13.2" x2="17.2" y2="17.2"/></svg>',
    editBox: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H4.5A1.5 1.5 0 0 0 3 5.5v10A1.5 1.5 0 0 0 4.5 17h10a1.5 1.5 0 0 0 1.5-1.5V10"/><path d="m14.5 3 2.5 2.5-6.5 6.5H8V9.5L14.5 3Z"/></svg>',
    gear: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2m0 11v2M2.5 10h2m11 0h2M4.7 4.7l1.4 1.4m7.8 7.8 1.4 1.4m0-10.6-1.4 1.4M6.1 13.9l-1.4 1.4"/></svg>',
    arrowRight: '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="10" x2="16" y2="10"/><polyline points="11 5 16 10 11 15"/></svg>',
    chevron: '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 7.5 10 12.5 15 7.5"/></svg>',
    check: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 10.5 8.2 14.5 16 6"/></svg>',
  };

  // ============================================================================
  // 100% REAL TIMELINE & PLAYBACK STATE (ZERO HARDCODED LYRICS OR FAKE PEAKS!)
  // ============================================================================
  const tlState = {
    startSec: 0,
    endSec: 0,
    totalDur: 0,
    playheadSec: 0,
    isPlaying: false,
    zoom: 1.0,
    panSec: 0,
    draggingMode: '', // 'left' | 'right' | 'window' | 'scrub' | 'pan'
    dragStartX: 0,
    dragOrigStart: 0,
    dragOrigEnd: 0,
    dragOrigPan: 0,
    loopEnabled: true,
    peaksSrc: '',
    peaksDecoding: false,
    peaks: null, // Float32Array(720) computed ONLY from real AudioBuffer or real WaveSurfer pixels!
    subsModel: [],
    hitBlocks: [],
  };

  function extractPeaksFromAudioBuffer(audioBuffer, buckets = 720) {
    if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function') return null;
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
    if (!ch0 || ch0.length < 32) return null;

    const step = Math.max(1, Math.floor(ch0.length / buckets));
    const out = new Float32Array(buckets);
    let maxVal = 0.005;

    for (let b = 0; b < buckets; b++) {
      let peak = 0;
      let sum = 0;
      let count = 0;
      const base = b * step;
      const lim = Math.min(ch0.length, base + step);
      const stride = Math.max(1, Math.floor((lim - base) / 64));
      for (let j = base; j < lim; j += stride) {
        const v = (Math.abs(ch0[j]) + Math.abs(ch1[j])) * 0.5;
        if (v > peak) peak = v;
        sum += v;
        count++;
      }
      const rms = count > 0 ? sum / count : 0;
      const val = peak * 0.65 + rms * 0.35;
      out[b] = val;
      if (val > maxVal) maxVal = val;
    }
    for (let b = 0; b < buckets; b++) {
      out[b] = Math.max(0.03, Math.min(0.98, out[b] / maxVal));
    }
    return out;
  }

  // Layer 1 Real Audio Capture: Hook `BaseAudioContext.prototype.decodeAudioData` (captures WaveSurfer's real AudioBuffer directly!)
  function installRealAudioAndWebAudioHooks() {
    if (HTMLMediaElement.prototype.__nleAudioHookedV59) return;
    HTMLMediaElement.prototype.__nleAudioHookedV59 = true;

    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      window.__NLE_ACTIVE_AUDIO__ = this;
      return origPlay.apply(this, args);
    };
    const origLoad = HTMLMediaElement.prototype.load;
    HTMLMediaElement.prototype.load = function (...args) {
      if (this.src) window.__NLE_ACTIVE_AUDIO__ = this;
      return origLoad.apply(this, args);
    };
    const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
    if (srcDesc && srcDesc.set) {
      Object.defineProperty(HTMLMediaElement.prototype, 'src', {
        configurable: true,
        enumerable: true,
        get: srcDesc.get,
        set(val) {
          if (val) window.__NLE_ACTIVE_AUDIO__ = this;
          return srcDesc.set.call(this, val);
        },
      });
    }

    const BaseCtx = window.BaseAudioContext || window.AudioContext || window.webkitAudioContext;
    if (BaseCtx && BaseCtx.prototype && !BaseCtx.prototype.__nleDecodeHooked) {
      BaseCtx.prototype.__nleDecodeHooked = true;
      const origDecode = BaseCtx.prototype.decodeAudioData;
      BaseCtx.prototype.decodeAudioData = function (buf, successCb, errorCb) {
        const onDecoded = decoded => {
          try {
            if (decoded && decoded.duration > 3) {
              const realPeaks = extractPeaksFromAudioBuffer(decoded, 720);
              if (realPeaks) {
                tlState.peaks = realPeaks;
                tlState.totalDur = decoded.duration;
              }
            }
          } catch {}
        };
        if (typeof successCb === 'function') {
          return origDecode.call(
            this,
            buf,
            decoded => { onDecoded(decoded); successCb(decoded); },
            errorCb
          );
        }
        const p = origDecode.call(this, buf);
        if (p && typeof p.then === 'function') {
          p.then(onDecoded).catch(() => {});
        }
        return p;
      };
    }
  }
  installRealAudioAndWebAudioHooks();

  function getActiveAudio() {
    for (const el of document.querySelectorAll('audio, video')) {
      if (el.src || el.currentSrc) {
        window.__NLE_ACTIVE_AUDIO__ = el;
        break;
      }
    }
    return window.__NLE_ACTIVE_AUDIO__ || null;
  }

  // Layer 2 Real Audio Decode: Electron IPC `nleReadAudio` (reads local `file://` directly via Node `fs`) + XHR `arraybuffer`
  async function decodeRealAudioFromElement(audio) {
    const src = audio && (audio.currentSrc || audio.src);
    if (!src || src === tlState.peaksSrc || tlState.peaksDecoding) return;
    tlState.peaksSrc = src;
    tlState.peaksDecoding = true;
    tlState.peaks = null; // Clear old song peaks immediately when a new song loads!

    try {
      let arrayBuf = null;
      if (src.startsWith('file:') && window.tiktok?.nleReadAudio) {
        const ipcBytes = await window.tiktok.nleReadAudio(src);
        if (ipcBytes) {
          arrayBuf = ipcBytes.buffer
            ? ipcBytes.buffer.slice(ipcBytes.byteOffset, ipcBytes.byteOffset + ipcBytes.byteLength)
            : ipcBytes;
        }
      }
      if (!arrayBuf) {
        arrayBuf = await new Promise(resolve => {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', src, true);
            xhr.responseType = 'arraybuffer';
            xhr.onload = () => resolve((xhr.status === 200 || xhr.status === 0) ? xhr.response : null);
            xhr.onerror = () => resolve(null);
            xhr.send();
          } catch {
            resolve(null);
          }
        });
      }

      if (arrayBuf && arrayBuf.byteLength > 256) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) {
          const ctx = new Ctx();
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          const realPeaks = extractPeaksFromAudioBuffer(decoded, 720);
          if (realPeaks) {
            tlState.peaks = realPeaks;
            if (Number.isFinite(decoded.duration) && decoded.duration > 3) {
              tlState.totalDur = decoded.duration;
            }
          }
          try { await ctx.close(); } catch {}
        }
      }
    } catch {
      // Layer 3 fallback: scan hidden WaveSurfer canvas pixels if available
    } finally {
      tlState.peaksDecoding = false;
    }
  }

  // Layer 3 Real Waveform Fallback: Sample vertical bar heights from React's hidden WaveSurfer `<canvas>` if present
  function trySampleHiddenWavesurferCanvas(timelineSec) {
    if (tlState.peaks || !timelineSec) return;
    const wsCanvas = [...timelineSec.querySelectorAll('canvas')].find(
      c => c.id !== 'nle-timeline-canvas' && c.width >= 200 && c.height >= 24
    );
    if (!wsCanvas) return;
    try {
      const ctx = wsCanvas.getContext('2d');
      const w = wsCanvas.width;
      const h = wsCanvas.height;
      const img = ctx.getImageData(0, 0, w, h).data;
      const buckets = Math.min(720, w);
      const out = new Float32Array(buckets);
      let nonZero = 0;
      let maxVal = 0.01;
      for (let b = 0; b < buckets; b++) {
        const x = Math.min(w - 1, Math.floor((b / buckets) * w));
        let topY = h;
        let botY = 0;
        for (let y = 0; y < h; y++) {
          const alpha = img[(y * w + x) * 4 + 3];
          if (alpha > 28) {
            if (y < topY) topY = y;
            if (y > botY) botY = y;
          }
        }
        if (botY > topY) {
          nonZero++;
          const span = (botY - topY) / h;
          out[b] = span;
          if (span > maxVal) maxVal = span;
        }
      }
      if (nonZero > buckets * 0.15) {
        for (let b = 0; b < buckets; b++) out[b] = Math.max(0.03, Math.min(0.98, out[b] / maxVal));
        tlState.peaks = out;
      }
    } catch {}
  }

  const bgImg = new Image();
  bgImg.src = './assets/nle-dark-stage.png';

  window.__nlePickCustomBackdrop = async () => {
    const next = await window.tiktok?.nlePickBg?.();
    if (next && next.customBgPath) {
      const fileUrl = 'file:///' + String(next.customBgPath).replace(/\\/g, '/') + '?t=' + Date.now();
      bgImg.src = fileUrl;
      const domStage = document.querySelector('[data-nle-dom-stage="1"]');
      if (domStage) {
        domStage.style.setProperty(
          'background-image',
          `linear-gradient(rgba(7, 9, 13, 0.32), rgba(7, 9, 13, 0.42)), url("${fileUrl}")`,
          'important'
        );
      }
    }
  };

  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>')
      .replace(/"/g, '"');
  }

  function normAscii(text) {
    let s = String(text || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return s;
  }

  function getLCA(a, b) {
    if (!a || !b) return null;
    const anc = new Set();
    let cur = a;
    while (cur) { anc.add(cur); cur = cur.parentElement; }
    cur = b;
    while (cur) { if (anc.has(cur)) return cur; cur = cur.parentElement; }
    return null;
  }

  function directChild(parent, node) {
    if (!parent || !node) return null;
    let cur = node;
    while (cur && cur.parentElement && cur.parentElement !== parent) cur = cur.parentElement;
    return (cur && cur.parentElement === parent) ? cur : null;
  }

  function isModalOrOverlay(el) {
    if (!el) return false;
    if (el.id === 'nle-step3-hub' || el.tagName === 'DIALOG' || el.getAttribute('role') === 'dialog') return true;
    const cls = String(el.className || '');
    return /\b(?:modal|dialog|overlay|tour|popover|toast)\b/i.test(cls);
  }

  function fmtTimecode(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mm = Math.floor(s / 60);
    const ss = Math.floor(s % 60);
    const cc = Math.floor((s - Math.floor(s)) * 100 + 1e-6);
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cc).padStart(2, '0')}`;
  }

  function fmtRulerTick(sec) {
    const s = Math.max(0, Math.round(sec));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${mm}:${String(ss).padStart(2, '0')}`;
  }

  function parseFlexTime(str) {
    const clean = String(str || '').trim().replace(',', '.');
    const m = clean.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    const n = Number(clean);
    return Number.isFinite(n) ? n : 0;
  }

  function setReactInputVal(inp, val) {
    if (!inp) return;
    const prev = inp.value;
    const proto = inp.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(inp, String(val));
    else inp.value = String(val);
    if (inp._valueTracker) inp._valueTracker.setValue(prev);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Detect live Playing vs Paused state from BOTH `<audio>` AND React's native playback button text!
  function detectIsCurrentlyPlaying(timelineSec) {
    const aud = getActiveAudio();
    if (aud && !aud.paused && !aud.ended && aud.readyState >= 1) return true;
    if (timelineSec) {
      const nativePlayToggle = [...timelineSec.querySelectorAll('button')].find(b => {
        if (b.closest('.nle-timeline-toprow')) return false;
        const a = normAscii(b.textContent);
        return a.includes('tam_dung') || a === 'dung' || a === 'pause';
      });
      if (nativePlayToggle) return true;
    }
    return false;
  }

  function togglePlaybackNow(timelineSec) {
    const aud = getActiveAudio();
    const tlBtns = timelineSec
      ? [...timelineSec.querySelectorAll('button')].filter(x => !x.closest('.nle-timeline-toprow'))
      : [];
    const nativeToggleBtn = tlBtns.find(x =>
      /nghe_doan|tam_dung|^dung$|^phat$/i.test(normAscii(x.textContent))
    );
    if (nativeToggleBtn) {
      nativeToggleBtn.click();
    } else if (aud) {
      if (aud.paused) aud.play().catch(() => {});
      else aud.pause();
    } else {
      // Offline / No-audio preview toggle fallback so UI state responds immediately
      tlState.isPlaying = !tlState.isPlaying;
    }
    setTimeout(() => syncPlayPauseButtonUi(timelineSec), 25);
  }

  function syncPlayPauseButtonUi(timelineSec) {
    const btn = document.getElementById('nle-tr-playpause');
    if (!btn) return;
    const aud = getActiveAudio();
    if (aud || (timelineSec && timelineSec.querySelectorAll('button').length > 2)) {
      tlState.isPlaying = detectIsCurrentlyPlaying(timelineSec);
    }
    const mode = tlState.isPlaying ? '1' : '0';
    if (btn.dataset.playingMode !== mode) {
      btn.dataset.playingMode = mode;
      btn.classList.toggle('is-playing', tlState.isPlaying);
      btn.innerHTML = tlState.isPlaying ? SVG.pause : SVG.play;
      btn.title = tlState.isPlaying ? 'Đang phát — Bấm để tạm dừng (Space)' : 'Đang dừng — Bấm để phát (Space)';
    }

    // Update live progress fill on scrub bar (`#nle-preview-seek`)
    const seekInp = document.getElementById('nle-preview-seek');
    if (seekInp) {
      const pct = Math.max(0, Math.min(100, (Number(seekInp.value) / 1000) * 100));
      const fillCol = tlState.isPlaying ? '#3b82f6' : '#94a3b8';
      seekInp.style.background = `linear-gradient(to right, ${fillCol} 0%, ${fillCol} ${pct}%, #2e2f3a ${pct}%, #2e2f3a 100%)`;
    }
  }

  // Spacebar shortcut for Play/Pause on Step 2 (when not typing in an input/textarea)
  window.addEventListener('keydown', ev => {
    if (ev.code !== 'Space' || window.__NLE_STATE__?.step !== 1) return;
    const tag = (ev.target && ev.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.target?.isContentEditable) return;
    ev.preventDefault();
    togglePlaybackNow(document.querySelector('main [data-nle-timeline-dock="1"]'));
  });

  function upgradeStep2InspectorSelectsNow() {
    for (const sel of document.querySelectorAll('#nle-spec-form select.nle-form-ctrl')) {
      if (sel.dataset.nleCustomUpgraded === '1') continue;
      sel.dataset.nleCustomUpgraded = '1';
      sel.classList.add('nle-hidden');

      const wrap = document.createElement('div');
      wrap.className = 'nle-custom-select is-block';
      const getSelectedLabel = () => sel.options[sel.selectedIndex]?.textContent || sel.value;

      wrap.innerHTML = `
        <button type="button" class="nle-select-trigger">
          <span class="nle-sel-val">${escHtml(getSelectedLabel())}</span>
          <span class="nle-sel-chevron">${SVG.chevron}</span>
        </button>
        <div class="nle-select-menu nle-hidden"></div>
      `;
      const trig = wrap.querySelector('.nle-select-trigger');
      const menu = wrap.querySelector('.nle-select-menu');

      const rebuildMenu = () => {
        menu.innerHTML = [...sel.options].map(opt => {
          const active = opt.value === sel.value;
          return `
            <button type="button" class="nle-select-opt ${active ? 'is-selected' : ''}" data-opt-val="${escHtml(opt.value)}">
              <span class="nle-opt-left"><span>${escHtml(opt.textContent)}</span></span>
              ${active ? `<span class="nle-opt-check">${SVG.check}</span>` : ''}
            </button>
          `;
        }).join('');
      };
      rebuildMenu();

      trig.addEventListener('click', ev => {
        ev.stopPropagation();
        const willOpen = !wrap.classList.contains('is-open');
        for (const cs of document.querySelectorAll('.nle-custom-select.is-open')) {
          if (cs !== wrap) {
            cs.classList.remove('is-open');
            cs.querySelector('.nle-select-menu')?.classList.add('nle-hidden');
          }
        }
        if (willOpen) {
          rebuildMenu();
          const tRect = trig.getBoundingClientRect();
          wrap.classList.toggle('is-drop-up', window.innerHeight - tRect.bottom < 185);
          wrap.classList.add('is-open');
          menu.classList.remove('nle-hidden');
        } else {
          wrap.classList.remove('is-open');
          menu.classList.add('nle-hidden');
        }
      });

      menu.addEventListener('click', ev => {
        const optBtn = ev.target.closest('.nle-select-opt');
        if (!optBtn) return;
        ev.stopPropagation();
        sel.value = optBtn.dataset.optVal;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        wrap.querySelector('.nle-sel-val').textContent = getSelectedLabel();
        wrap.classList.remove('is-open');
        menu.classList.add('nle-hidden');
      });

      sel.parentElement?.insertBefore(wrap, sel);
    }
  }

  // Topology-Independent 4-Card Resolver (`Subtitles + Export LCA`)
  function locateStep2Panes(main) {
    const cachedPv = main.querySelector('[data-nle-pane="preview"]');
    const cachedSubs = main.querySelector('[data-nle-pane="subtitles"]');
    const cachedExp = main.querySelector('[data-nle-pane="inspector"]');
    const cachedTl = main.querySelector('[data-nle-timeline-dock="1"]');
    if (
      cachedPv && cachedSubs && cachedExp && cachedTl &&
      new Set([cachedPv, cachedSubs, cachedExp, cachedTl]).size === 4
    ) {
      return { timelineSec: cachedTl, previewSec: cachedPv, subsSec: cachedSubs, exportSec: cachedExp };
    }

    const allBtns = [...main.querySelectorAll('button')].filter(
      b => !b.closest('.nle-pane-hdr, #nle-sub-toolbar, .nle-cell-ctrls, #nle-spec-form, .nle-export-cta-box, .nle-timeline-toprow, .nle-preview-transport')
    );
    const allLeaves = [...main.querySelectorAll('h1, h2, h3, h4, strong, b, span, div')].filter(
      el => el.children.length === 0 && !el.closest('button, .nle-pane-hdr, .nle-timeline-toprow')
    );

    const exportAnchor =
      allBtns.find(b => /xuat_video_ngay|^xuat_ngay$|danh_sach_cho|hang_doi/.test(normAscii(b.textContent))) ||
      allLeaves.find(el => /^(?:dung_video|xuat_video|cau_hinh_xuat_video)$/.test(normAscii(el.textContent)));

    const waveAnchor =
      allBtns.find(b => /nghe_doan|nghe_ca_bai|toan_bai|lap_doan|lap_lai|nguon_nhac/.test(normAscii(b.textContent))) ||
      allLeaves.find(el => /^(?:cat_doan_nhac|chon_doan_nhac|dong_thoi_gian)/.test(normAscii(el.textContent)));

    const subAnchor =
      allBtns.find(b => /^[-−–—+]\s*0[.,]\d+\s*s$/i.test((b.textContent || '').trim())) ||
      allBtns.find(b => /chot_moc|tach_cau|them_cau|them_dong|tu_khop|hoan_tac/.test(normAscii(b.textContent))) ||
      allLeaves.find(el => /^(?:phu_de|bien_tap_phu_de|loi_bai_hat)/.test(normAscii(el.textContent)));

    const previewHint =
      allLeaves.find(el => /^xem_truoc/.test(normAscii(el.textContent))) ||
      main.querySelector('.phone-preview, .preview-phone, .video-preview, .preview-stage');

    if (!exportAnchor || !waveAnchor || !subAnchor) return null;

    let colsParent = getLCA(subAnchor, exportAnchor);
    if (!colsParent || colsParent === document.body) return null;

    if (colsParent.children.length === 2 && previewHint && !colsParent.contains(previewHint)) {
      const wider = getLCA(colsParent, previewHint);
      if (wider && wider !== document.body && !wider.contains(waveAnchor)) colsParent = wider;
    }

    const subsSec = directChild(colsParent, subAnchor);
    const exportSec = directChild(colsParent, exportAnchor);
    if (!subsSec || !exportSec || subsSec === exportSec) return null;

    if (colsParent.contains(waveAnchor)) {
      const timelineSec = directChild(colsParent, waveAnchor);
      if (!timelineSec || timelineSec === subsSec || timelineSec === exportSec) return null;

      let previewSec = (previewHint && colsParent.contains(previewHint)) ? directChild(colsParent, previewHint) : null;
      if (!previewSec || previewSec === subsSec || previewSec === exportSec || previewSec === timelineSec) {
        previewSec = [...colsParent.children].find(
          c => c !== subsSec && c !== exportSec && c !== timelineSec && !isModalOrOverlay(c)
        ) || null;
      }
      if (!previewSec) return null;

      colsParent.setAttribute('data-nle-all4-grid', '1');
      for (const sib of colsParent.children) {
        if (sib !== previewSec && sib !== subsSec && sib !== exportSec && sib !== timelineSec && !isModalOrOverlay(sib)) {
          sib.setAttribute('data-nle-hide-legacy', '1');
        }
      }
      return { timelineSec, previewSec, subsSec, exportSec };
    } else {
      let previewSec = (previewHint && colsParent.contains(previewHint)) ? directChild(colsParent, previewHint) : null;
      if (!previewSec || previewSec === subsSec || previewSec === exportSec) {
        previewSec = [...colsParent.children].find(c => c !== subsSec && c !== exportSec && !isModalOrOverlay(c)) || null;
      }
      if (!previewSec) return null;

      const step2Root = getLCA(colsParent, waveAnchor);
      if (!step2Root || step2Root === document.body) return null;
      const timelineSec = directChild(step2Root, waveAnchor);
      const upperBranch = directChild(step2Root, colsParent);
      if (!timelineSec || !upperBranch || timelineSec === upperBranch) return null;

      step2Root.setAttribute('data-nle-step2-root', '1');
      colsParent.setAttribute('data-nle-upper-grid', '1');

      for (const sib of colsParent.children) {
        if (sib !== previewSec && sib !== subsSec && sib !== exportSec && !isModalOrOverlay(sib)) {
          sib.setAttribute('data-nle-hide-legacy', '1');
        }
      }

      let cur = colsParent;
      while (cur && cur !== step2Root && cur.parentElement) {
        const p = cur.parentElement;
        if (p !== step2Root) p.setAttribute('data-nle-upper-wrap', '1');
        for (const sib of p.children) {
          if (p === step2Root) {
            if (sib !== upperBranch && sib !== timelineSec && !isModalOrOverlay(sib)) {
              sib.setAttribute('data-nle-hide-legacy', '1');
            }
          } else if (sib !== cur && !sib.contains(colsParent) && !isModalOrOverlay(sib)) {
            sib.setAttribute('data-nle-hide-legacy', '1');
          }
        }
        cur = p;
      }

      if (new Set([timelineSec, previewSec, subsSec, exportSec]).size !== 4) return null;
      return { timelineSec, previewSec, subsSec, exportSec };
    }
  }

  // Read REAL Chorus `[startSec, endSec]` & `totalDur` from React's live Step 2 DOM + `<audio>`
  function readNativeChorusRange(timelineSec) {
    if (tlState.draggingMode) return;
    const aud = getActiveAudio();
    if (aud && Number.isFinite(aud.duration) && aud.duration > 3) {
      tlState.totalDur = aud.duration;
    }

    const rangeInps = [...timelineSec.querySelectorAll('input[type="number"], input[type="range"], input[type="text"]')].filter(
      i => !i.closest('.nle-timeline-toprow')
    );
    if (rangeInps.length >= 2) {
      const v0 = parseFlexTime(rangeInps[0].value);
      const v1 = parseFlexTime(rangeInps[1].value);
      if (v1 > v0 + 0.5) {
        tlState.startSec = v0;
        tlState.endSec = v1;
        const maxAttr = parseFloat(rangeInps[1].max);
        if (Number.isFinite(maxAttr) && maxAttr > tlState.totalDur) tlState.totalDur = maxAttr;
        if (tlState.totalDur < v1) tlState.totalDur = v1;
        return;
      }
    }

    const timeMatches = (timelineSec.textContent || '').match(/\b\d{1,2}:\d{2}(?:[.,]\d{1,2})?\b/g) || [];
    if (timeMatches.length >= 2) {
      const parsed = timeMatches.map(parseFlexTime);
      if (parsed[1] > parsed[0] + 0.5) {
        tlState.startSec = parsed[0];
        tlState.endSec = parsed[1];
      }
      const maxSeen = Math.max(...parsed, tlState.endSec);
      if (maxSeen > tlState.totalDur) tlState.totalDur = maxSeen;
    }
  }

  function pushChorusRangeToNative(timelineSec, newStart, newEnd) {
    const rangeInps = [...timelineSec.querySelectorAll('input[type="number"], input[type="range"], input[type="text"]')].filter(
      i => !i.closest('.nle-timeline-toprow')
    );
    if (rangeInps.length >= 2) {
      const usesColon = String(rangeInps[0].value || '').includes(':');
      setReactInputVal(rangeInps[0], usesColon ? fmtRulerTick(newStart) : newStart.toFixed(2));
      setReactInputVal(rangeInps[1], usesColon ? fmtRulerTick(newEnd) : newEnd.toFixed(2));
    }
    try {
      window.dispatchEvent(new CustomEvent('nle-chorus-range-change', { detail: { start: newStart, end: newEnd } }));
    } catch {}
  }

  // 1. CARD 1: Spacious 9:16 Preview Stage + Single-Line Header + Unified Play/Pause Toggle
  function structurePreviewCard(previewSec, timelineSec) {
    previewSec.setAttribute('data-nle-pane', 'preview');

    const canvas = previewSec.querySelector('canvas:not(#nle-timeline-canvas):not(#nle-subtrack-canvas)');
    if (canvas) {
      if (!canvas.hasAttribute('data-nle-portrait-canvas')) {
        canvas.setAttribute('data-nle-portrait-canvas', '1');
        canvas.addEventListener('click', () => togglePlaybackNow(timelineSec));
      }
      let cur = canvas;
      while (cur && cur.parentElement && cur.parentElement !== previewSec) {
        const p = cur.parentElement;
        p.setAttribute('data-nle-canvas-stage', '1');
        for (const sib of p.children) {
          if (sib !== cur && !sib.contains(canvas)) sib.setAttribute('data-nle-hide-legacy', '1');
        }
        cur = p;
      }
      for (const ch of [...previewSec.children]) {
        if (ch.classList.contains('nle-pane-hdr') || ch.classList.contains('nle-preview-transport')) continue;
        if (ch === canvas || ch.contains(canvas)) continue;
        ch.setAttribute('data-nle-hide-legacy', '1');
      }
    } else {
      const rawChildren = [...previewSec.children].filter(
        ch => !ch.classList.contains('nle-pane-hdr') && !ch.classList.contains('nle-preview-transport')
      );
      let stageBranch = rawChildren.find(ch => ch.hasAttribute('data-nle-dom-stage-wrap') || ch.hasAttribute('data-nle-dom-stage'));
      if (!stageBranch && rawChildren.length > 0) {
        const nonTrivial = rawChildren.filter(ch => {
          if (/^H[1-6]$|^BUTTON$/i.test(ch.tagName)) return false;
          const a = normAscii(ch.textContent);
          if (ch.children.length <= 2 && (a === 'xem_truoc' || a === 'xem_truoc_9_16' || a === 'play')) return false;
          return true;
        });
        stageBranch = nonTrivial[0] || rawChildren[rawChildren.length - 1];
      }
      if (stageBranch) {
        for (const ch of rawChildren) {
          if (ch !== stageBranch) ch.setAttribute('data-nle-hide-legacy', '1');
        }
        for (const b of stageBranch.querySelectorAll('button')) b.setAttribute('data-nle-hide-legacy', '1');
        const innerFrame = [...stageBranch.children].find(
          c => !c.hasAttribute('data-nle-hide-legacy') && c.tagName === 'DIV' && stageBranch.children.length === 1
        );
        const targetStage = innerFrame || stageBranch;
        if (innerFrame) stageBranch.setAttribute('data-nle-dom-stage-wrap', '1');
        if (!targetStage.hasAttribute('data-nle-dom-stage')) {
          targetStage.setAttribute('data-nle-dom-stage', '1');
          targetStage.addEventListener('click', () => togglePlaybackNow(timelineSec));
        }
      }
    }

    // Single-line guaranteed Header (only 2 clean icons on right — zero wrapping!)
    if (!previewSec.querySelector('.nle-pane-hdr')) {
      const hdr = document.createElement('div');
      hdr.className = 'nle-pane-hdr';
      hdr.innerHTML = `
        <span class="nle-pane-hdr-title">
          Xem trước (9:16) · <span id="nle-prev-meta" style="font-weight:500;color:#d4d4d8">1080x1920 · ${fmtTimecode(tlState.playheadSec)}</span>
        </span>
        <div class="nle-pane-hdr-actions">
          <button type="button" class="nle-hdr-sq-btn" id="nle-bg-pick-btn" title="Đổi ảnh nền khung xem trước 9:16">${SVG.bgFrame}</button>
          <button type="button" class="nle-hdr-sq-btn" id="nle-zoom-prev-btn" title="Phóng lớn / Thu nhỏ khung 9:16">${SVG.expand}</button>
        </div>
      `;
      hdr.querySelector('#nle-bg-pick-btn')?.addEventListener('click', () => window.__nlePickCustomBackdrop?.());
      hdr.querySelector('#nle-zoom-prev-btn')?.addEventListener('click', () => previewSec.classList.toggle('is-theater-zoom'));
      previewSec.insertBefore(hdr, previewSec.firstChild);
    }

    // Unified Play/Pause Transport Bar (Zero ambiguity between Playing and Paused, Zero timecode clipping!)
    if (!previewSec.querySelector('.nle-preview-transport')) {
      const tr = document.createElement('div');
      tr.className = 'nle-preview-transport';
      tr.innerHTML = `
        <input type="range" class="nle-range-bar" id="nle-preview-seek" min="0" max="1000" value="0" />
        <div class="nle-transport-row">
          <button type="button" id="nle-tr-playpause" data-playing-mode="0" title="Đang dừng — Bấm để phát (Space)">${SVG.play}</button>
          <button type="button" class="nle-tr-btn" data-tr="prev" title="Về đầu đoạn cắt">${SVG.prev}</button>
          <button type="button" class="nle-tr-btn" data-tr="next" title="Chuyển tới điệp khúc gợi ý">${SVG.next}</button>
          <button type="button" class="nle-tr-btn is-on" data-tr="loop" id="nle-tr-loop" title="Lặp lại đoạn cắt">${SVG.loop}</button>
          <button type="button" class="nle-tr-btn" data-tr="mute" id="nle-tr-mute" title="Bật / Tắt tiếng">${SVG.vol}</button>
          <input type="range" class="nle-range-bar nle-vol-slider" id="nle-tr-vol" min="0" max="100" value="85" title="Âm lượng" />
          <span class="nle-timecode-readout" id="nle-tr-tc">${fmtTimecode(tlState.playheadSec)} <span class="is-total">/ ${fmtTimecode(tlState.totalDur)}</span></span>
        </div>
      `;

      const seekInp = tr.querySelector('#nle-preview-seek');
      seekInp?.addEventListener('input', () => {
        const ratio = Number(seekInp.value) / 1000;
        const targetSec = ratio * Math.max(1, tlState.totalDur || tlState.endSec || 60);
        tlState.playheadSec = targetSec;
        const aud = getActiveAudio();
        if (aud) { try { aud.currentTime = targetSec; } catch {} }
        syncPlayPauseButtonUi(timelineSec);
      });

      const volInp = tr.querySelector('#nle-tr-vol');
      volInp?.addEventListener('input', () => {
        const aud = getActiveAudio();
        if (aud) {
          aud.volume = Math.max(0, Math.min(1, Number(volInp.value) / 100));
          aud.muted = aud.volume === 0;
        }
      });

      tr.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        if (b.id === 'nle-tr-playpause') {
          togglePlaybackNow(timelineSec);
          return;
        }
        const act = b.dataset.tr;
        const aud = getActiveAudio();
        const tlBtns = [...timelineSec.querySelectorAll('button')].filter(x => !x.closest('.nle-timeline-toprow'));

        if (act === 'prev') {
          tlState.playheadSec = tlState.startSec;
          if (aud) { try { aud.currentTime = tlState.startSec; } catch {} }
        } else if (act === 'next') {
          const sugBtn = tlBtns.find(x => /goi_y|ai_chon/.test(normAscii(x.textContent)));
          if (sugBtn) sugBtn.click();
          else if (aud) { try { aud.currentTime = tlState.endSec; } catch {} }
        } else if (act === 'loop') {
          tlState.loopEnabled = !tlState.loopEnabled;
          b.classList.toggle('is-on', tlState.loopEnabled);
          tlBtns.find(x => /lap_lai|lap_doan/.test(normAscii(x.textContent)))?.click();
        } else if (act === 'mute') {
          if (aud) {
            aud.muted = !aud.muted;
            b.classList.toggle('is-on', aud.muted);
          }
        }
      });

      previewSec.appendChild(tr);
    }
    syncPlayPauseButtonUi(timelineSec);
  }

  // 2. CARD 2: Center Bilingual Subtitles 1-Tier Spreadsheet (Fixes Unicode Minus `−0,2s` & Stacked Inputs!)
  function isRowActionAnchorButton(b) {
    const raw = (b.textContent || '').trim();
    if (/^[-−–—+]\s*0[.,]\d+\s*s$/i.test(raw)) return true;
    const a = normAscii(raw);
    return a === 'chot_moc' || a === 'tach_cau' || a.startsWith('gop_xuong');
  }

  function structureSubtitlesCard(subsSec, st) {
    if (!subsSec) return [];
    subsSec.setAttribute('data-nle-pane', 'subtitles');

    // Read real song title & artist from native metadata inputs before hiding legacy form!
    const metaInps = [...subsSec.querySelectorAll('input[type="text"], input:not([type])')].filter(
      i => !i.closest('[data-nle-lyric-row="1"], #nle-sub-toolbar')
    );
    if (metaInps.length >= 1 && metaInps[0].value) {
      const tVal = metaInps[0].value.trim();
      const aVal = (metaInps[1]?.value || '').trim();
      if (tVal && tVal.length < 85) {
        st.projectTitle = aVal ? `${tVal} - ${aVal}` : tVal;
      }
    }

    if (!subsSec.querySelector('.nle-pane-hdr')) {
      const sh = document.createElement('div');
      sh.className = 'nle-pane-hdr';
      sh.innerHTML = `
        <span class="nle-pane-hdr-title">Biên tập phụ đề song ngữ (Bilingual Subtitles)</span>
        <div class="nle-pane-hdr-actions">
          <button type="button" class="nle-hdr-sq-btn" id="nle-toggle-style-tools" title="Mở / Đóng tùy chỉnh Tên bài, Phông chữ & Nguồn lời">${SVG.gear}</button>
        </div>
      `;
      sh.querySelector('#nle-toggle-style-tools')?.addEventListener('click', () => {
        st.showLegacyTools = !st.showLegacyTools;
        enhanceStep2Workspace();
      });
      subsSec.insertBefore(sh, subsSec.firstChild);
    }

    if (!document.getElementById('nle-sub-toolbar')) {
      const tb = document.createElement('div');
      tb.id = 'nle-sub-toolbar';
      tb.innerHTML = `
        <button type="button" class="nle-sub-toolbtn" data-sact="add">${SVG.plus}<span>Thêm dòng</span></button>
        <button type="button" class="nle-sub-toolbtn" data-sact="align">${SVG.wand}<span>Tự động khớp AI</span></button>
        <button type="button" class="nle-sub-toolbtn" data-sact="trans">${SVG.translate}<span>Dịch Việt</span></button>
        <button type="button" class="nle-sub-toolbtn" data-sact="sync">${SVG.sync}<span>Đồng bộ nhịp</span></button>
        <div class="nle-sub-search-box">
          ${SVG.search}
          <input type="search" id="nle-sub-search" placeholder="Tìm câu..." />
        </div>
      `;
      tb.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        const act = b.dataset.sact;
        const nativeBtns = [...subsSec.querySelectorAll('button')].filter(
          x => !x.closest('#nle-sub-toolbar, .nle-pane-hdr, .nle-cell-ctrls')
        );
        if (act === 'add') nativeBtns.find(x => /them_cau|them_dong/.test(normAscii(x.textContent)))?.click();
        else if (act === 'align' || act === 'sync') nativeBtns.find(x => /tu_khop|dong_bo/.test(normAscii(x.textContent)))?.click();
        else if (act === 'trans') {
          const dBtn = nativeBtns.find(x => /dich/.test(normAscii(x.textContent)));
          if (dBtn) dBtn.click();
          else { st.showLegacyTools = !st.showLegacyTools; enhanceStep2Workspace(); }
        }
      });
      tb.querySelector('#nle-sub-search')?.addEventListener('input', ev => {
        const q = (ev.target.value || '').trim().toLowerCase();
        for (const r of subsSec.querySelectorAll('[data-nle-lyric-row="1"]')) {
          const txt = [...r.querySelectorAll('input, textarea')].map(i => i.value).join(' ').toLowerCase();
          r.classList.toggle('nle-hidden', Boolean(q && !txt.includes(q)));
        }
      });
      subsSec.insertBefore(tb, subsSec.children[1] || null);
    }

    // Multi-anchor Lyric Row Finder (handles `-0,2s`, Unicode `−0,2s`, `+0.1s`, `Chốt mốc`, `Tách câu`!)
    let listContainer = null;
    const processedRows = new Set();

    for (const anchorBtn of subsSec.querySelectorAll('button')) {
      if (anchorBtn.closest('#nle-sub-toolbar, .nle-pane-hdr, .nle-cell-ctrls')) continue;
      if (!isRowActionAnchorButton(anchorBtn)) continue;

      let row = anchorBtn.parentElement;
      while (row && row !== subsSec) {
        const inpCount = row.querySelectorAll('input[type="text"], input:not([type]), textarea').length;
        if (inpCount >= 1) break;
        row = row.parentElement;
      }
      // Guard: a single lyric row has 1..3 text inputs (never >= 4 which would be the whole list!)
      if (!row || row === subsSec) continue;
      const rowInps = [...row.querySelectorAll('input[type="text"], input:not([type]), textarea')];
      if (rowInps.length < 1 || rowInps.length > 3 || processedRows.has(row)) continue;
      processedRows.add(row);

      row.setAttribute('data-nle-lyric-row', '1');
      listContainer = row.parentElement;
      listContainer?.setAttribute('data-nle-sub-list', '1');

      const rowBtns = [...row.querySelectorAll('button')].filter(x => !x.closest('.nle-cell-ctrls'));
      const minusBtn = rowBtns.find(x => /^[-−–—]\s*0[.,]\d+\s*s$/i.test((x.textContent || '').trim()));
      const plusBtn = rowBtns.find(x => /^[+]\s*0[.,]\d+\s*s$/i.test((x.textContent || '').trim()));
      const timeBtn = rowBtns.find(x => /^\d{1,2}:\d{2}/.test((x.textContent || '').trim()));
      const markBtn = rowBtns.find(x => /chot_moc|gan_moc/.test(normAscii(x.textContent)));
      const splitBtn = rowBtns.find(x => /tach/.test(normAscii(x.textContent)));
      const mergeBtn = rowBtns.find(x => /gop/.test(normAscii(x.textContent)));
      const delBtn = rowBtns.find(x => /xoa/.test(normAscii(x.textContent)));

      if (rowInps[0]) rowInps[0].setAttribute('data-nle-line-role', 'orig');
      if (rowInps[1]) rowInps[1].setAttribute('data-nle-line-role', 'trans');

      const br0 = rowInps[0] ? directChild(row, rowInps[0]) : null;
      const br1 = rowInps[1] ? directChild(row, rowInps[1]) : null;
      if (br0 && (!br1 || br0 === br1)) {
        br0.setAttribute('data-nle-line-slot', 'both');
      } else {
        if (br0) br0.setAttribute('data-nle-line-slot', 'orig');
        if (br1) br1.setAttribute('data-nle-line-slot', 'trans');
      }
      for (const br of [br0, br1]) {
        if (br && br.tagName !== 'INPUT' && br.tagName !== 'TEXTAREA') {
          for (const sub of br.querySelectorAll('span, label, small')) {
            if (!sub.querySelector('input, textarea')) sub.setAttribute('data-nle-hide-legacy', '1');
          }
        }
      }

      // Parse real timestamp from native time pill (plus any fine 0.1s nudge delta)
      const rawTc = (timeBtn?.getAttribute('title') || '').match(/\d+:\d{2}(?:[.,]\d+)?/)?.[0] || (timeBtn?.textContent || '0:00').trim();
      const baseSec = parseFlexTime(rawTc);
      const prevBase = Number(row.dataset.nleBaseSec ?? NaN);
      if (!Number.isFinite(prevBase) || Math.abs(prevBase - baseSec) >= 0.45) {
        row.dataset.nleBaseSec = String(baseSec);
        row.dataset.nleFineOffset = '0';
      }
      const exactSec = Math.max(0, baseSec + Number(row.dataset.nleFineOffset || 0));
      row.dataset.nleTimeSec = String(exactSec);

      let tcSpan = row.querySelector(':scope > .nle-cell-tc');
      if (!tcSpan) {
        tcSpan = document.createElement('span');
        tcSpan.className = 'nle-cell-tc';
        tcSpan.title = 'Bấm để nghe từ câu này';
        tcSpan.addEventListener('click', () => {
          timeBtn?.click();
          const s = Number(row.dataset.nleTimeSec || 0);
          tlState.playheadSec = s;
          const aud = getActiveAudio();
          if (aud) { try { aud.currentTime = s; } catch {} }
          for (const r of subsSec.querySelectorAll('[data-nle-lyric-row="1"]')) r.classList.remove('is-playing-line');
          row.classList.add('is-playing-line');
        });
        row.insertBefore(tcSpan, row.firstChild);
      }
      tcSpan.textContent = fmtTimecode(exactSec);

      if (!row.querySelector(':scope > .nle-cell-ctrls')) {
        const ctrls = document.createElement('div');
        ctrls.className = 'nle-cell-ctrls';
        ctrls.innerHTML = `
          <button type="button" class="nle-nudge-btn" data-ract="minus">-0.1s</button>
          <button type="button" class="nle-nudge-btn" data-ract="plus">+0.1s</button>
          <button type="button" class="nle-edit-sq-btn" data-ract="edit" title="Tùy chọn dòng phụ đề">${SVG.editBox}</button>
          <div class="nle-row-popmenu nle-hidden">
            <button type="button" class="nle-menu-cmd" data-ract="mark">📍 Chốt mốc tại đây</button>
            <button type="button" class="nle-menu-cmd" data-ract="split">✂ Tách câu</button>
            <button type="button" class="nle-menu-cmd" data-ract="merge">⤵ Gộp xuống dòng dưới</button>
            <button type="button" class="nle-menu-cmd" data-ract="del">🗑 Xóa dòng này</button>
          </div>
        `;
        const pop = ctrls.querySelector('.nle-row-popmenu');
        ctrls.addEventListener('click', ev => {
          const ab = ev.target.closest('button');
          if (!ab) return;
          ev.stopPropagation();
          const ract = ab.dataset.ract;
          if (ract === 'minus') {
            row.dataset.nleFineOffset = String((Number(row.dataset.nleFineOffset || 0) - 0.1));
            minusBtn?.click();
          } else if (ract === 'plus') {
            row.dataset.nleFineOffset = String((Number(row.dataset.nleFineOffset || 0) + 0.1));
            plusBtn?.click();
          } else if (ract === 'edit') {
            for (const other of subsSec.querySelectorAll('.nle-row-popmenu')) {
              if (other !== pop) other.classList.add('nle-hidden');
            }
            pop?.classList.toggle('nle-hidden');
          } else {
            pop?.classList.add('nle-hidden');
            if (ract === 'mark') markBtn?.click();
            else if (ract === 'split') splitBtn?.click();
            else if (ract === 'merge') mergeBtn?.click();
            else if (ract === 'del') delBtn?.click();
          }
        });
        row.addEventListener('focusin', () => {
          for (const r of subsSec.querySelectorAll('[data-nle-lyric-row="1"]')) r.classList.remove('is-playing-line');
          row.classList.add('is-playing-line');
        });
        subsSec.addEventListener('click', () => pop?.classList.add('nle-hidden'));
        row.appendChild(ctrls);
      }

      // Hide every non-NLE child inside `row` (such as the old 7-button top bar!)
      for (const ch of [...row.children]) {
        if (ch.classList.contains('nle-cell-tc') || ch.classList.contains('nle-cell-ctrls') || ch.hasAttribute('data-nle-line-slot')) continue;
        ch.setAttribute('data-nle-hide-legacy', '1');
      }
    }

    // Hide ALL legacy metadata/drawer boxes (`Tên bài hiển thị`, `Kiểu chữ & Bố cục`, `Công cụ phụ đề`, `Lời gốc/Tiếng Việt`, `Tìm hoặc dán lời khác`)!
    if (listContainer) {
      let curBranch = listContainer;
      while (curBranch && curBranch.parentElement && curBranch.parentElement !== subsSec) {
        curBranch.parentElement.setAttribute('data-nle-sub-list-branch', '1');
        for (const sib of curBranch.parentElement.children) {
          if (sib !== curBranch && !sib.contains(listContainer)) {
            if (st.showLegacyTools) sib.removeAttribute('data-nle-hide-legacy');
            else sib.setAttribute('data-nle-hide-legacy', '1');
          }
        }
        curBranch = curBranch.parentElement;
      }
      const topListBranch = directChild(subsSec, listContainer) || listContainer;
      if (topListBranch !== listContainer) topListBranch.setAttribute('data-nle-sub-list-branch', '1');
      for (const ch of [...subsSec.children]) {
        if (ch.classList.contains('nle-pane-hdr') || ch.id === 'nle-sub-toolbar' || ch === topListBranch) continue;
        if (st.showLegacyTools) ch.removeAttribute('data-nle-hide-legacy');
        else ch.setAttribute('data-nle-hide-legacy', '1');
      }
    } else if (!st.showLegacyTools) {
      // Even when 0 rows exist yet, hide the top `Tên bài hiển thị` / `Kiểu chữ` metadata cards cleanly
      for (const ch of [...subsSec.children]) {
        if (ch.classList.contains('nle-pane-hdr') || ch.id === 'nle-sub-toolbar') continue;
        const a = normAscii(ch.textContent);
        if (a.includes('ten_bai_hien_thi') || a.includes('kieu_chu_bo_cuc')) {
          ch.setAttribute('data-nle-hide-legacy', '1');
        }
      }
    }

    const rows = [...subsSec.querySelectorAll('[data-nle-lyric-row="1"]')];
    if (rows.length > 0 && !rows.some(r => r.classList.contains('is-playing-line'))) {
      rows[0]?.classList.add('is-playing-line');
    }

    return rows.map(r => {
      const origInp = r.querySelector('[data-nle-line-role="orig"]') || r.querySelector('input, textarea');
      return { row: r, time: Number(r.dataset.nleTimeSec || 0), text: (origInp?.value || '').trim() };
    });
  }

  // 3. CARD 3: Right Spec-Sheet Inspector
  function structureInspectorCard(exportSec, st, clipDur) {
    exportSec.setAttribute('data-nle-pane', 'inspector');

    const nativeQueueBtn = [...exportSec.querySelectorAll('button')].find(
      b => /danh_sach_cho|hang_doi/.test(normAscii(b.textContent))
    );

    let liveExportStatus = '';
    for (const el of exportSec.querySelectorAll('div, span, p, strong')) {
      if (el.closest('.nle-pane-hdr, #nle-spec-form, .nle-export-cta-box')) continue;
      if (el.children.length === 0) {
        const t = (el.textContent || '').trim();
        if (/đang xuất|đang dựng|\d+%/i.test(t) && t.length < 70) {
          liveExportStatus = t;
          break;
        }
      }
    }

    for (const ch of [...exportSec.children]) {
      if (ch.classList.contains('nle-pane-hdr') || ch.id === 'nle-spec-form' || ch.classList.contains('nle-export-cta-box')) continue;
      ch.setAttribute('data-nle-hide-legacy', '1');
    }

    if (!exportSec.querySelector('.nle-pane-hdr')) {
      const eh = document.createElement('div');
      eh.className = 'nle-pane-hdr';
      eh.innerHTML = `
        <span class="nle-pane-hdr-title">Cấu hình & Xuất video</span>
        <div class="nle-pane-hdr-actions">
          ${nativeQueueBtn ? '<button type="button" class="nle-hdr-sq-btn" id="nle-add-queue-proxy" title="Thêm vào danh sách chờ xuất hàng loạt">+</button>' : ''}
        </div>
      `;
      eh.querySelector('#nle-add-queue-proxy')?.addEventListener('click', () => nativeQueueBtn?.click());
      exportSec.insertBefore(eh, exportSec.firstChild);
    }

    const shortSongName = String(st.projectTitle || 'Video mới').split(' - ')[0].trim();

    if (!document.getElementById('nle-spec-form')) {
      const form = document.createElement('div');
      form.id = 'nle-spec-form';
      const p = st.prefs;
      form.innerHTML = `
        <div class="nle-form-row">
          <span class="nle-form-lbl">Tên video:</span>
          <input type="text" class="nle-form-ctrl" id="nle-f-title" value="${escHtml(shortSongName)} - Tiktok Music" />
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Định dạng:</span>
          <select class="nle-form-ctrl" data-pref="format">
            <option value="mp4_h264_aac">MP4 (H.264 / AAC)</option>
            <option value="mp4_nvenc">MP4 (H.264 NVENC RTX)</option>
          </select>
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Tỷ lệ:</span>
          <select class="nle-form-ctrl" data-pref="resolution">
            <option value="1080x1920">9:16 Vertical (1080x1920) TikTok</option>
            <option value="1440x2560">9:16 2K QHD (1440x2560)</option>
          </select>
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Tốc độ khung hình:</span>
          <select class="nle-form-ctrl" data-pref="fps">
            <option value="60">60 FPS</option>
            <option value="30">30 FPS</option>
          </select>
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Âm thanh:</span>
          <select class="nle-form-ctrl" data-pref="audioBitrate">
            <option value="320k">320 kbps (AAC)</option>
            <option value="256k">256 kbps (AAC)</option>
          </select>
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Căn mốc chữ:</span>
          <select class="nle-form-ctrl" data-pref="phraseSnap">
            <option value="-0.25s / +0.40s">-0.25s / +0.40s</option>
            <option value="0.00s / 0.00s">Giữ nguyên mốc gốc</option>
          </select>
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Khóa phòng thu:</span>
          <select class="nle-form-ctrl" data-pref="studioLock">
            <option value="true">Bật (±1.8s)</option>
            <option value="false">Tắt (Remix / Live)</option>
          </select>
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Thư mục xuất:</span>
          <input type="text" class="nle-form-ctrl" id="nle-f-outdir" readonly style="cursor:pointer" title="Bấm để chọn thư mục lưu video" value="${escHtml(p.outputDir)}" />
        </div>
        <div class="nle-form-row">
          <span class="nle-form-lbl">Thời lượng đoạn:</span>
          <span class="nle-form-val" id="nle-f-dur">${clipDur.toFixed(2)} giây</span>
        </div>
      `;

      form.addEventListener('change', ev => {
        const key = ev.target?.dataset?.pref;
        if (!key) return;
        let val = ev.target.value;
        if (key === 'fps') val = Number(val);
        if (key === 'studioLock') val = val === 'true';
        st.prefs[key] = val;
        window.tiktok?.nleSavePrefs?.({ [key]: val });
      });

      form.querySelector('#nle-f-outdir')?.addEventListener('click', async ev => {
        const next = await window.tiktok?.nlePickDir?.();
        if (next && next.outputDir) {
          st.prefs.outputDir = next.outputDir;
          ev.target.value = next.outputDir;
        }
      });

      const cta = document.createElement('div');
      cta.className = 'nle-export-cta-box';
      cta.innerHTML = `
        <button type="button" id="nle-primary-export-btn"><span>Xuất video</span>${SVG.arrowRight}</button>
        <div class="nle-export-eta" id="nle-export-eta">Sẵn sàng xuất · Ước tính xử lý ~${Math.max(5, Math.round(clipDur * 0.28))} giây</div>
      `;
      cta.querySelector('#nle-primary-export-btn')?.addEventListener('click', () => {
        const expNow = [...exportSec.querySelectorAll('button')].find(
          b => b.id !== 'nle-primary-export-btn' && /xuat_video_ngay|^xuat_ngay$|xuat_video/.test(normAscii(b.textContent))
        );
        expNow?.click();
      });

      exportSec.appendChild(form);
      exportSec.appendChild(cta);
      upgradeStep2InspectorSelectsNow();
    } else {
      upgradeStep2InspectorSelectsNow();
      const tInp = document.getElementById('nle-f-title');
      if (tInp && document.activeElement !== tInp && tInp.dataset.lastProject !== shortSongName) {
        tInp.dataset.lastProject = shortSongName;
        tInp.value = `${shortSongName} - Tiktok Music`;
      }
      const dEl = document.getElementById('nle-f-dur');
      if (dEl) dEl.textContent = `${clipDur.toFixed(2)} giây`;
      const etaEl = document.getElementById('nle-export-eta');
      if (etaEl) {
        etaEl.textContent = liveExportStatus || `Sẵn sàng xuất · Ước tính xử lý ~${Math.max(5, Math.round(clipDur * 0.28))} giây`;
      }
    }
  }

  // ============================================================================
  // 4. CARD 4: 100% REAL-DATA INTERACTIVE TIMELINE CANVAS (ZERO HARDCODING!)
  // ============================================================================
  function getEffectiveTotalDuration() {
    const maxSubTime = tlState.subsModel.length > 0
      ? Math.max(...tlState.subsModel.map(s => s.time)) + 8
      : 0;
    return Math.max(20, tlState.totalDur || 0, tlState.endSec || 0, maxSubTime);
  }

  function getTimelineViewport() {
    const total = getEffectiveTotalDuration();
    // At zoom === 1.0, show 100% of the song [0 .. total] so BOTH `||` handles are ALWAYS visible!
    const visSpan = Math.max(15, Math.min(total, total / Math.max(1.0, tlState.zoom)));
    const center = tlState.endSec > tlState.startSec
      ? (tlState.startSec + tlState.endSec) * 0.5
      : total * 0.5;
    let vStart = (tlState.zoom <= 1.02) ? 0 : (center - visSpan * 0.5 + tlState.panSec);
    vStart = Math.max(0, Math.min(Math.max(0, total - visSpan), vStart));
    return { vStart, vEnd: vStart + visSpan, visSpan, total };
  }

  function structureBottomTimelineCard(timelineSec) {
    timelineSec.setAttribute('data-nle-timeline-dock', '1');

    for (const ch of [...timelineSec.children]) {
      if (ch.classList.contains('nle-timeline-toprow') || ch.id === 'nle-timeline-canvas') continue;
      ch.setAttribute('data-nle-hide-legacy', '1');
    }

    if (!timelineSec.querySelector('.nle-timeline-toprow')) {
      const topRow = document.createElement('div');
      topRow.className = 'nle-timeline-toprow';
      topRow.innerHTML = `
        <span class="nle-timeline-title">Dòng thời gian & Cắt điệp khúc (Timeline)</span>
        <div style="display:inline-flex;align-items:center;gap:6px">
          <button type="button" class="nle-tl-pill-btn" data-tl="suggest" title="AI tự chọn đoạn điệp khúc cao trào">${SVG.bolt}<span>Điệp khúc gợi ý</span></button>
          <button type="button" class="nle-tl-pill-btn" data-tl="src" title="Đổi nguồn nhạc / bản thu khác">${SVG.musicSrc}<span>Nguồn nhạc</span></button>
          <button type="button" class="nle-hdr-sq-btn" data-tl="zout" title="Thu nhỏ toàn bài">−</button>
          <button type="button" class="nle-hdr-sq-btn" data-tl="zin" title="Phóng to vùng cắt">+</button>
        </div>
      `;
      topRow.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        const tlBtns = [...timelineSec.querySelectorAll('button')].filter(x => !x.closest('.nle-timeline-toprow'));
        if (b.dataset.tl === 'suggest') {
          tlBtns.find(x => /goi_y|ai_chon/.test(normAscii(x.textContent)))?.click();
        } else if (b.dataset.tl === 'src') {
          tlBtns.find(x => /nguon_nhac|ban_thu/.test(normAscii(x.textContent)))?.click();
        } else if (b.dataset.tl === 'zin') {
          tlState.zoom = Math.min(6.0, tlState.zoom * 1.35);
          drawInteractiveTimeline();
        } else if (b.dataset.tl === 'zout') {
          tlState.zoom = Math.max(1.0, tlState.zoom / 1.35);
          if (tlState.zoom <= 1.05) tlState.panSec = 0;
          drawInteractiveTimeline();
        }
      });
      timelineSec.insertBefore(topRow, timelineSec.firstChild);
    }

    let cv = document.getElementById('nle-timeline-canvas');
    if (!cv) {
      cv = document.createElement('canvas');
      cv.id = 'nle-timeline-canvas';
      timelineSec.appendChild(cv);

      const xToSec = clientX => {
        const rect = cv.getBoundingClientRect();
        const { vStart, visSpan } = getTimelineViewport();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        return vStart + ratio * visSpan;
      };

      cv.addEventListener('mousedown', ev => {
        const rect = cv.getBoundingClientRect();
        const mx = ev.clientX - rect.left;
        const my = ev.clientY - rect.top;
        const { vStart, visSpan } = getTimelineViewport();
        const secToX = s => ((s - vStart) / visSpan) * rect.width;

        // Click on real subtitle block in bottom track -> jump to that lyric row & play from its timestamp!
        if (my >= rect.height - 32) {
          const hit = tlState.hitBlocks.find(b => mx >= b.x0 && mx <= b.x1);
          if (hit && hit.item?.row) {
            hit.item.row.scrollIntoView({ block: 'center', behavior: 'smooth' });
            hit.item.row.querySelector('.nle-cell-tc')?.click();
            return;
          }
        }

        const xStart = secToX(tlState.startSec);
        const xEnd = secToX(tlState.endSec);

        if (ev.button === 1 || ev.altKey) {
          tlState.draggingMode = 'pan';
        } else if (my >= 22 && my <= rect.height - 30) {
          if (Math.abs(mx - xStart) <= 11) tlState.draggingMode = 'left';
          else if (Math.abs(mx - xEnd) <= 11) tlState.draggingMode = 'right';
          else if (mx > xStart + 11 && mx < xEnd - 11 && ev.shiftKey) tlState.draggingMode = 'window';
          else tlState.draggingMode = 'scrub';
        } else {
          tlState.draggingMode = 'scrub';
        }

        tlState.dragStartX = ev.clientX;
        tlState.dragOrigStart = tlState.startSec;
        tlState.dragOrigEnd = tlState.endSec;
        tlState.dragOrigPan = tlState.panSec;

        if (tlState.draggingMode === 'scrub') {
          const s = xToSec(ev.clientX);
          tlState.playheadSec = s;
          const aud = getActiveAudio();
          if (aud) { try { aud.currentTime = s; } catch {} }
          drawInteractiveTimeline();
        }
      });

      window.addEventListener('mousemove', ev => {
        if (!tlState.draggingMode) {
          const rect = cv.getBoundingClientRect();
          if (ev.clientY >= rect.top + 22 && ev.clientY <= rect.bottom - 30) {
            const { vStart, visSpan } = getTimelineViewport();
            const mx = ev.clientX - rect.left;
            const xS = ((tlState.startSec - vStart) / visSpan) * rect.width;
            const xE = ((tlState.endSec - vStart) / visSpan) * rect.width;
            cv.style.cursor = (Math.abs(mx - xS) <= 11 || Math.abs(mx - xE) <= 11) ? 'ew-resize' : 'pointer';
          } else {
            cv.style.cursor = 'pointer';
          }
          return;
        }

        const rect = cv.getBoundingClientRect();
        const { visSpan, total } = getTimelineViewport();
        const deltaSec = ((ev.clientX - tlState.dragStartX) / Math.max(1, rect.width)) * visSpan;

        if (tlState.draggingMode === 'left') {
          tlState.startSec = Math.max(0, Math.min(tlState.endSec - 3, tlState.dragOrigStart + deltaSec));
          tlState.playheadSec = tlState.startSec;
        } else if (tlState.draggingMode === 'right') {
          tlState.endSec = Math.min(total, Math.max(tlState.startSec + 3, tlState.dragOrigEnd + deltaSec));
        } else if (tlState.draggingMode === 'window') {
          const len = tlState.dragOrigEnd - tlState.dragOrigStart;
          const ns = Math.max(0, Math.min(total - len, tlState.dragOrigStart + deltaSec));
          tlState.startSec = ns;
          tlState.endSec = ns + len;
        } else if (tlState.draggingMode === 'pan') {
          tlState.panSec = tlState.dragOrigPan - deltaSec;
        } else if (tlState.draggingMode === 'scrub') {
          const s = xToSec(ev.clientX);
          tlState.playheadSec = s;
          const aud = getActiveAudio();
          if (aud) { try { aud.currentTime = s; } catch {} }
        }
        drawInteractiveTimeline();
      });

      window.addEventListener('mouseup', () => {
        if (tlState.draggingMode) {
          const wasRangeEdit = (tlState.draggingMode === 'left' || tlState.draggingMode === 'right' || tlState.draggingMode === 'window');
          tlState.draggingMode = '';
          if (wasRangeEdit) pushChorusRangeToNative(timelineSec, tlState.startSec, tlState.endSec);
        }
      });

      cv.addEventListener('wheel', ev => {
        ev.preventDefault();
        if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
          const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
          tlState.panSec += delta * 0.06;
        } else {
          tlState.zoom = Math.max(1.0, Math.min(6.0, tlState.zoom * (ev.deltaY < 0 ? 1.15 : 0.87)));
          if (tlState.zoom <= 1.05) tlState.panSec = 0;
        }
        drawInteractiveTimeline();
      }, { passive: false });
    }

    trySampleHiddenWavesurferCanvas(timelineSec);
    drawInteractiveTimeline();
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawInteractiveTimeline() {
    const cv = document.getElementById('nle-timeline-canvas');
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 80) return;

    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(rect.width);
    const H = Math.round(rect.height);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }

    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const rulerH = 22;
    const subTrackH = 30;
    const waveTop = rulerH;
    const waveH = H - rulerH - subTrackH;
    const waveMidY = waveTop + waveH * 0.5;

    ctx.fillStyle = '#151518';
    ctx.fillRect(0, 0, W, rulerH);
    ctx.fillStyle = '#121215';
    ctx.fillRect(0, waveTop, W, waveH);
    ctx.fillStyle = '#141418';
    ctx.fillRect(0, H - subTrackH, W, subTrackH);

    ctx.fillStyle = '#23232a';
    ctx.fillRect(0, rulerH - 1, W, 1);
    ctx.fillRect(0, H - subTrackH, W, 1);

    const { vStart, vEnd, visSpan, total } = getTimelineViewport();
    const secToX = s => ((s - vStart) / visSpan) * W;

    // 1. Time Ruler (`0:00`, `0:15`, `0:30`... dynamically scaled to song duration)
    const stepSec = visSpan <= 45 ? 5 : (visSpan <= 100 ? 10 : (visSpan <= 190 ? 15 : 30));
    const firstTick = Math.floor(vStart / stepSec) * stepSec;
    ctx.font = '500 11px Inter, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';

    for (let t = firstTick; t <= vEnd + stepSec; t += stepSec) {
      if (t < 0) continue;
      const x = Math.round(secToX(t)) + 0.5;
      if (x < -10 || x > W + 10) continue;

      ctx.fillStyle = '#1c1c22';
      ctx.fillRect(x, rulerH, 1, waveH);
      ctx.fillStyle = '#34343f';
      ctx.fillRect(x, 4, 1, rulerH - 5);
      ctx.fillStyle = '#8e9299';
      ctx.fillText(fmtRulerTick(t), x + 5, rulerH * 0.5);

      const subStep = stepSec / 5;
      for (let st = 1; st < 5; st++) {
        const sx = Math.round(secToX(t + st * subStep));
        if (sx > 0 && sx < W) {
          ctx.fillStyle = '#272730';
          ctx.fillRect(sx, rulerH - 5, 1, 4);
        }
      }
    }

    // 2. 100% REAL Audio Waveform Bars (or clean center baseline while audio is decoding — ZERO fake sine waves!)
    const hasChorus = tlState.endSec > tlState.startSec + 0.5;
    const selStart = hasChorus ? tlState.startSec : 0;
    const selEnd = hasChorus ? tlState.endSec : total;
    const xSel0 = secToX(selStart);
    const xSel1 = secToX(selEnd);

    if (tlState.peaks && tlState.peaks.length > 0) {
      const peaks = tlState.peaks;
      const barStep = 3;
      const maxAmp = waveH * 0.42;
      for (let px = 0; px < W; px += barStep) {
        const secAtPx = vStart + (px / W) * visSpan;
        if (secAtPx < 0 || secAtPx > total) continue;
        const idx = Math.min(peaks.length - 1, Math.max(0, Math.floor((secAtPx / total) * peaks.length)));
        const amp = Math.max(2.5, peaks[idx] * maxAmp);
        const insideChorus = px >= xSel0 && px <= xSel1;
        ctx.fillStyle = insideChorus ? '#94a3b8' : '#434652';
        ctx.fillRect(px, waveMidY - amp, 2, amp * 2);
      }
    } else {
      // Honest flat baseline before audio decode finishes (NO synthetic fake waveform!)
      ctx.fillStyle = '#2c2e38';
      ctx.fillRect(0, Math.round(waveMidY), W, 1);
      if (tlState.peaksDecoding) {
        ctx.fillStyle = '#71717a';
        ctx.font = '500 11.5px Inter, "Segoe UI", sans-serif';
        ctx.fillText('Đang phân tích sóng âm từ tệp nhạc...', 14, waveMidY - 12);
      }
    }

    // 3. Chorus Selection Window + Draggable Left/Right `||` Handles
    if (hasChorus) {
      const boxX = Math.max(0, xSel0);
      const boxW = Math.max(10, Math.min(W, xSel1) - boxX);
      const boxY = waveTop + 6;
      const boxH = waveH - 12;

      ctx.save();
      roundRectPath(ctx, boxX, boxY, boxW, boxH, 5);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#94a3b8';
      ctx.stroke();
      ctx.restore();

      const drawGripHandle = hx => {
        if (hx < -8 || hx > W + 8) return;
        const hw = 11;
        const hh = 30;
        const hy = waveMidY - hh * 0.5;
        ctx.save();
        roundRectPath(ctx, hx - hw * 0.5, hy, hw, hh, 4);
        ctx.fillStyle = '#e4e4e7';
        ctx.fill();
        ctx.strokeStyle = '#52525b';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#3f3f46';
        ctx.fillRect(Math.round(hx - 2), Math.round(hy + 8), 1.3, hh - 16);
        ctx.fillRect(Math.round(hx + 1.2), Math.round(hy + 8), 1.3, hh - 16);
        ctx.restore();
      };
      drawGripHandle(xSel0);
      drawGripHandle(xSel1);
    }

    // 4. 100% REAL Subtitle Clip Blocks at Their Exact Song Timestamps (ZERO hardcoded fallback!)
    tlState.hitBlocks = [];
    const subs = tlState.subsModel || [];
    const subY = H - subTrackH + 4;
    const subH = subTrackH - 8;
    ctx.font = '500 11.2px Inter, "Segoe UI", sans-serif';

    if (subs.length > 0) {
      subs.forEach((item, idx) => {
        const t0 = item.time;
        const nextTime = idx + 1 < subs.length ? subs[idx + 1].time : Math.min(total, t0 + 3.8);
        const t1 = Math.max(t0 + 0.6, Math.min(nextTime, t0 + 9.0));
        if (t1 < vStart || t0 > vEnd) return;

        const bx0 = Math.max(0, secToX(t0) + 1);
        const bx1 = Math.min(W, secToX(t1) - 1.5);
        const bw = bx1 - bx0;
        if (bw < 6) return;

        const inChorus = !hasChorus || (t1 > selStart && t0 < selEnd);
        const isActive = Boolean(item.row && item.row.classList.contains('is-playing-line'));

        ctx.save();
        ctx.globalAlpha = inChorus ? 1.0 : 0.42;
        roundRectPath(ctx, bx0, subY, bw, subH, 4);
        ctx.fillStyle = isActive ? '#293347' : '#202229';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = isActive ? '#60a5fa' : '#343743';
        ctx.stroke();

        if (bw >= 22) {
          ctx.beginPath();
          ctx.rect(bx0 + 5, subY, Math.max(0, bw - 9), subH);
          ctx.clip();
          ctx.fillStyle = isActive ? '#ffffff' : '#e4e4e7';
          ctx.fillText(item.text || `Câu ${idx + 1}`, bx0 + 6, subY + subH * 0.5 + 0.5);
        }
        ctx.restore();

        tlState.hitBlocks.push({ x0: bx0, x1: bx1, item });
      });
    } else {
      ctx.fillStyle = '#6b7280';
      ctx.fillText('Chưa có dòng phụ đề — Bấm "+ Thêm dòng" hoặc "Tự động khớp AI" để tạo mốc chữ', 14, subY + subH * 0.5);
    }

    // 5. Red Playhead (`#ef4444`)
    const xp = Math.round(secToX(tlState.playheadSec));
    if (xp >= 0 && xp <= W) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(xp - 1, 7, 2, H - 7);
      ctx.beginPath();
      ctx.arc(xp, 7, 4.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function animationPlaybackLoop() {
    const st = window.__NLE_STATE__;
    if (st && st.step === 1) {
      const timelineSec = document.querySelector('main [data-nle-timeline-dock="1"]');
      const aud = getActiveAudio();
      if (aud) {
        decodeRealAudioFromElement(aud);
        if (Number.isFinite(aud.duration) && aud.duration > 3) tlState.totalDur = aud.duration;
        if (!tlState.draggingMode && (!aud.paused || aud.currentTime > 0)) {
          tlState.playheadSec = aud.currentTime;
          if (tlState.loopEnabled && !aud.paused && tlState.endSec > tlState.startSec + 1 && aud.currentTime >= tlState.endSec) {
            try { aud.currentTime = tlState.startSec; } catch {}
          }
        }
        const seekInp = document.getElementById('nle-preview-seek');
        if (seekInp && document.activeElement !== seekInp) {
          const denom = Math.max(1, getEffectiveTotalDuration());
          seekInp.value = String(Math.round((tlState.playheadSec / denom) * 1000));
        }
        if (!aud.paused && tlState.subsModel.length > 0) {
          let activeIdx = -1;
          for (let i = 0; i < tlState.subsModel.length; i++) {
            if (tlState.playheadSec + 0.08 >= tlState.subsModel[i].time) activeIdx = i;
          }
          if (activeIdx >= 0) {
            tlState.subsModel.forEach((m, idx) => {
              if (m.row) m.row.classList.toggle('is-playing-line', idx === activeIdx);
            });
          }
        }
      }

      syncPlayPauseButtonUi(timelineSec);

      const effTotal = getEffectiveTotalDuration();
      const prevMeta = document.getElementById('nle-prev-meta');
      if (prevMeta) prevMeta.textContent = `${st.prefs?.resolution || '1080x1920'} · ${fmtTimecode(tlState.playheadSec)}`;
      const trTc = document.getElementById('nle-tr-tc');
      if (trTc) trTc.innerHTML = `${fmtTimecode(tlState.playheadSec)} <span class="is-total">/ ${fmtTimecode(effTotal)}</span>`;
      drawInteractiveTimeline();
    }
    requestAnimationFrame(animationPlaybackLoop);
  }
  requestAnimationFrame(animationPlaybackLoop);

  function enhanceStep2Workspace() {
    const st = window.__NLE_STATE__;
    if (!st || st.step !== 1) return;
    const main = document.querySelector('main');
    if (!main) return;

    const panes = locateStep2Panes(main);
    if (!panes) return;
    const { timelineSec, previewSec, subsSec, exportSec } = panes;

    tlState.subsModel = structureSubtitlesCard(subsSec, st);
    readNativeChorusRange(timelineSec);

    const effTotal = getEffectiveTotalDuration();
    if (tlState.endSec <= tlState.startSec) {
      tlState.endSec = effTotal;
    }
    if (tlState.playheadSec < 0 || tlState.playheadSec > effTotal) {
      tlState.playheadSec = tlState.startSec;
    }
    const clipDur = Math.max(1, tlState.endSec - tlState.startSec);
    st.clipRangeText = `[${fmtTimecode(tlState.startSec)} - ${fmtTimecode(tlState.endSec)}]`;
    st.clipDurText = `${clipDur.toFixed(2)}s`;

    structurePreviewCard(previewSec, timelineSec);
    structureInspectorCard(exportSec, st, clipDur);
    structureBottomTimelineCard(timelineSec);

    const hdrReady = document.getElementById('nle-hdr-ready-val');
    if (hdrReady) hdrReady.textContent = `${st.readyCount || 0} bài`;
    const hdrProj = document.getElementById('nle-hdr-proj-val');
    if (hdrProj) hdrProj.textContent = st.projectTitle || 'Đang mở dự án';
    const hdrDrive = document.getElementById('nle-hdr-drive-val');
    if (hdrDrive) hdrDrive.textContent = st.driveRoot || 'H:\\My Drive\\Tiktok Music - Doan nhac';
  }

  window.addEventListener('resize', () => {
    if (window.__NLE_STATE__?.step === 1) drawInteractiveTimeline();
  });
  window.__nleEnhanceStep2 = enhanceStep2Workspace;
  setInterval(enhanceStep2Workspace, 220);
})();
