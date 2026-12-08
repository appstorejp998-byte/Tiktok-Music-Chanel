// Step 1 Bulletproof Live-DOM NLE Enhancer + Scaled-Up Typography + Custom Dark Select (v48)
(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const SVG = {
    tiktokNote: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none"><path d="M16.5 3v11.2a3.8 3.8 0 1 1-3.1-3.73V7.2a7 7 0 1 0 5.9 6.92V8.8c1.15.82 2.54 1.3 4.05 1.3V7.3c-2.1 0-3.85-1.7-3.85-4.3h-3Z" fill="#25F4EE" transform="translate(-0.8,-0.6)"/><path d="M16.5 3v11.2a3.8 3.8 0 1 1-3.1-3.73V7.2a7 7 0 1 0 5.9 6.92V8.8c1.15.82 2.54 1.3 4.05 1.3V7.3c-2.1 0-3.85-1.7-3.85-4.3h-3Z" fill="#FE2C55" transform="translate(0.8,0.6)"/><path d="M16.5 3v11.2a3.8 3.8 0 1 1-3.1-3.73V7.2a7 7 0 1 0 5.9 6.92V8.8c1.15.82 2.54 1.3 4.05 1.3V7.3c-2.1 0-3.85-1.7-3.85-4.3h-3Z" fill="#FFFFFF"/></svg>',
    check: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 10.5 8.2 14.5 16 6"/></svg>',
    dot: '<svg width="8" height="8" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3" fill="currentColor" opacity="0.75"/></svg>',
    exportBox: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6"/><path d="M9 10h8m0 0-3-3m3 3-3 3"/></svg>',
    search: '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#71717a" stroke-width="1.9" stroke-linecap="round"><circle cx="9" cy="9" r="5.8"/><line x1="13.5" y1="13.5" x2="17.5" y2="17.5"/></svg>',
    help: '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M7.9 7.8a2.2 2.2 0 1 1 2.9 2.1c-.6.25-.8.6-.8 1.3"/><circle cx="10" cy="14.2" r="0.85" fill="currentColor"/></svg>',
    gear: '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2m0 11v2M2.5 10h2m11 0h2M4.7 4.7l1.4 1.4m7.8 7.8 1.4 1.4m0-10.6-1.4 1.4M6.1 13.9l-1.4 1.4"/></svg>',
    boltAmber: '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linejoin="round"><polygon points="11 2 4 11.5 10 11.5 9 18 16 8.5 10 8.5 11 2"/></svg>',
    chevron: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 7.5 10 12.5 15 7.5"/></svg>',
  };

  const MARKETS = [
    { code: 'VN', label: 'Việt Nam' },
    { code: 'US', label: 'Âu Mỹ (US)' },
    { code: 'KR', label: 'Hàn Quốc' },
    { code: 'JP', label: 'Nhật Bản' },
    { code: 'GB', label: 'Anh Quốc' },
  ];

  const state = (window.__NLE_STATE__ = window.__NLE_STATE__ || {
    step: 0,
    forceStep3: false,
    showLegacyTools: false,
    market: 'VN',
    artworkMap: {},
    artPending: new Set(),
    artQueueTimer: null,
    lastSearchVal: '',
    lastSearchTs: 0,
    gpuName: 'RTX 4060',
    gpuUtil: 12,
    cpuUtil: 8,
    driveRoot: 'H:\\My Drive\\Tiktok Music - Doan nhac',
    recentLabel: 'Chưa có video nào',
    readyCount: 0,
    readyTitles: [],
    pfRunning: false,
    pfPaused: false,
    pfDone: 0,
    pfTotal: 0,
    pfCurrent: '',
    projectTitle: 'A Thousand Years - Christina Perri',
    clipRangeText: '[00:48.25 - 01:16.65] | 28.40s',
    prefs: {
      format: 'mp4_h264_aac',
      resolution: '1080x1920',
      fps: 60,
      audioBitrate: '320k',
      phraseSnap: '-0.25s / +0.40s',
      studioLock: true,
      outputDir: 'H:\\My Drive\\Tiktok Music - Doan nhac\\Xuat',
      customBgPath: '',
    },
  });

  function normSlug(text) {
    let s = String(text || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/\([^)]*(?:feat|ft|official|audio|video|mv|lyrics)[^)]*\)/g, ' ');
    s = s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return s.slice(0, 48) || 'track';
  }

  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>')
      .replace(/"/g, '"');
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

  function directChildOf(parent, node) {
    if (!parent || !node) return null;
    let cur = node;
    while (cur && cur.parentElement && cur.parentElement !== parent) cur = cur.parentElement;
    return (cur && cur.parentElement === parent) ? cur : null;
  }

  function findNativeHeader() {
    const cached = document.querySelector('[data-nle-native-header="1"]');
    if (cached) return cached;
    const direct = document.querySelector('header, .header, .topbar, .top-bar, .app-header');
    if (direct && direct.id !== 'nle-header-bar') {
      direct.setAttribute('data-nle-native-header', '1');
      return direct;
    }
    const btns = [...document.querySelectorAll('#root button')];
    const b1 = btns.find(b => /1\s*[·.]?\s*tìm bài/i.test(b.textContent || ''));
    const bSet = btns.find(b => /cài đặt/i.test(b.textContent || ''));
    const lca = getLCA(b1, bSet);
    if (lca && lca !== document.body && lca.tagName !== 'MAIN' && lca.id !== 'root') {
      lca.setAttribute('data-nle-native-header', '1');
      return lca;
    }
    return null;
  }

  function setReactInputVal(inp, val) {
    if (!inp) return;
    const prev = inp.value;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(inp, val);
    else inp.value = val;
    if (inp._valueTracker) inp._valueTracker.setValue(prev);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setReactSelectVal(sel, val) {
    if (!sel) return;
    const prev = sel.value;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
    if (setter) setter.call(sel, val);
    else sel.value = val;
    if (sel._valueTracker) sel._valueTracker.setValue(prev);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function triggerNativeButton(regex, scope) {
    const root = scope || document;
    for (const b of root.querySelectorAll('button')) {
      if (b.closest('#nle-header-bar, #nle-subbar, #nle-bottom-statusbar')) continue;
      if (regex.test((b.textContent || '').trim())) {
        b.click();
        return true;
      }
    }
    return false;
  }

  function submitNativeSearch(queryText) {
    const clean = String(queryText || '').trim();
    if (!clean) return;
    if (clean === state.lastSearchVal && Date.now() - state.lastSearchTs < 450) return;
    state.lastSearchVal = clean;
    state.lastSearchTs = Date.now();
    state.forceStep3 = false;

    const nh = findNativeHeader();
    const nativeInp = nh?.querySelector('input[type="search"], input[type="text"], input:not([type])');
    if (!nativeInp) return;
    setReactInputVal(nativeInp, clean);

    setTimeout(() => {
      const form = nativeInp.closest('form');
      if (form) {
        if (typeof form.requestSubmit === 'function') form.requestSubmit();
        else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return;
      }
      const btns = [...(nativeInp.parentElement?.querySelectorAll('button') || [])];
      const goBtn = btns.find(b => !/^[x×✕]|xóa|xoá$/i.test((b.textContent || '').trim()));
      if (goBtn) goBtn.click();
      else nativeInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    }, 20);
  }

  function closeAllCustomSelects(exceptEl) {
    for (const cs of document.querySelectorAll('.nle-custom-select.is-open')) {
      if (cs === exceptEl) continue;
      cs.classList.remove('is-open');
      cs.querySelector('.nle-select-menu')?.classList.add('nle-hidden');
    }
  }
  document.addEventListener('click', () => closeAllCustomSelects(null));
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') closeAllCustomSelects(null);
  });

  function upgradeFormSelectsToCustom() {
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
        closeAllCustomSelects(wrap);
        if (willOpen) {
          rebuildMenu();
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
        closeAllCustomSelects(null);
      });

      sel.parentElement?.insertBefore(wrap, sel);
    }
  }

  // 1. Build Main Header Bar + Subbar + Bottom Status Bar
  function ensureNleShellChrome() {
    document.getElementById('nle-top-menubar')?.remove();
    document.getElementById('nle-step1-view')?.remove();
    findNativeHeader();

    if (!document.getElementById('nle-header-bar')) {
      const hb = document.createElement('div');
      hb.id = 'nle-header-bar';
      hb.innerHTML = `
        <div class="nle-brand" id="nle-brand-home">
          <span class="nle-brand-icon">${SVG.tiktokNote}</span>
          <span>Tiktok Music</span>
        </div>
        <div class="nle-steps-group">
          <button type="button" class="nle-step-tab is-active" data-nle-goto="0">${SVG.check}<span>1. Tìm bài hát</span></button>
          <button type="button" class="nle-step-tab" data-nle-goto="1">${SVG.dot}<span>2. Chỉnh sửa video</span></button>
          <button type="button" class="nle-step-tab" data-nle-goto="2">${SVG.exportBox}<span>3. Xuất video</span></button>
        </div>
        <div class="nle-hdr-vsep"></div>
        <form class="nle-search-form" id="nle-search-form">
          ${SVG.search}
          <input type="search" id="nle-search-input" data-tour-search="1" placeholder="Tìm bài hát, ca sĩ hoặc dán đường dẫn..." />
        </form>
        <button type="button" class="nle-hdr-btn" id="nle-btn-openfile"><span>Mở tệp nhạc</span></button>
        <button type="button" class="nle-hdr-btn help-guide-btn" id="nle-btn-tour">${SVG.help}<span>Hướng dẫn</span></button>
        <button type="button" class="nle-hdr-btn" id="nle-btn-settings">${SVG.gear}<span>Cài đặt</span></button>
        <div id="nle-hw-pill">GPU: ${state.gpuName} (${state.gpuUtil}%) | CPU: ${state.cpuUtil}%</div>
      `;

      hb.querySelector('#nle-brand-home')?.addEventListener('click', () => switchNleStep(0));
      for (const tab of hb.querySelectorAll('.nle-step-tab')) {
        tab.addEventListener('click', () => switchNleStep(Number(tab.dataset.nleGoto)));
      }
      const sInp = hb.querySelector('#nle-search-input');
      sInp?.addEventListener('input', () => {
        const nh = findNativeHeader();
        const nativeInp = nh?.querySelector('input[type="search"], input[type="text"], input:not([type])');
        if (nativeInp) setReactInputVal(nativeInp, sInp.value);
      });
      hb.querySelector('#nle-search-form')?.addEventListener('submit', ev => {
        ev.preventDefault();
        const val = (sInp?.value || '').trim();
        if (val) submitNativeSearch(val);
      });
      hb.querySelector('#nle-btn-openfile')?.addEventListener('click', () => triggerNativeButton(/mở tệp nhạc/i));
      hb.querySelector('#nle-btn-tour')?.addEventListener('click', () => {
        const nh = findNativeHeader();
        const nativeTour = nh?.querySelector('.help-guide-btn') || [...document.querySelectorAll('button')].find(b => b.id !== 'nle-btn-tour' && /hướng dẫn/i.test(b.textContent || ''));
        nativeTour?.click();
      });
      hb.querySelector('#nle-btn-settings')?.addEventListener('click', () => triggerNativeButton(/cài đặt/i));
      document.body.appendChild(hb);
    }

    if (!document.getElementById('nle-subbar')) {
      const sb = document.createElement('div');
      sb.id = 'nle-subbar';
      document.body.appendChild(sb);

      sb.addEventListener('click', async ev => {
        const trig = ev.target.closest('#nle-market-trigger');
        if (trig) {
          ev.stopPropagation();
          const box = document.getElementById('nle-market-dropdown');
          const menu = box?.querySelector('.nle-select-menu');
          if (!box || !menu) return;
          const willOpen = !box.classList.contains('is-open');
          closeAllCustomSelects(box);
          if (willOpen) {
            box.classList.add('is-open');
            menu.classList.remove('nle-hidden');
          } else {
            box.classList.remove('is-open');
            menu.classList.add('nle-hidden');
          }
          return;
        }

        const opt = ev.target.closest('[data-market-opt]');
        if (opt) {
          ev.stopPropagation();
          const code = opt.dataset.marketOpt;
          state.market = code;
          closeAllCustomSelects(null);
          const nativeSel = document.querySelector('main select');
          if (nativeSel) setReactSelectVal(nativeSel, code);
          sb.dataset.renderKey = '';
          renderSubbarContent();
          return;
        }

        const b = ev.target.closest('button');
        if (!b) return;
        if (b.dataset.pfLimit) startChartPrefetch(Number(b.dataset.pfLimit));
        else if (b.dataset.pfStop) {
          const st = await window.tiktok?.prefetchStop?.();
          if (st) applyPrefetchSnapshot(st);
        }
      });
    }

    if (!document.getElementById('nle-bottom-statusbar')) {
      const fb = document.createElement('div');
      fb.id = 'nle-bottom-statusbar';
      fb.innerHTML = `
        <div class="nle-status-seg">
          <span id="nle-fb-left1">Video gần đây: Chưa có video nào</span>
          <span class="nle-sep">|</span>
          <span id="nle-fb-cache">Đã lưu đệm: 0 bài</span>
          <span class="nle-sep">|</span>
          <span id="nle-fb-drive">${escHtml(state.driveRoot)}</span>
        </div>
        <div class="nle-status-seg">
          <button type="button" class="nle-btn-flat" id="nle-fb-sync">Sao lưu Google Drive</button>
          <span class="nle-sep">|</span>
          <span id="nle-fb-gpu">GPU: ${state.gpuUtil}%</span>
          <span class="nle-sep">|</span>
          <span>100% Sẵn sàng</span>
        </div>
      `;
      fb.querySelector('#nle-fb-sync')?.addEventListener('click', () => triggerNativeButton(/google drive/i));
      document.body.appendChild(fb);
    }
  }

  function renderSubbarContent() {
    const sb = document.getElementById('nle-subbar');
    if (!sb) return;
    if (sb.querySelector('.nle-custom-select.is-open')) return;

    const nativeSel = document.querySelector('main select');
    if (nativeSel && nativeSel.value && MARKETS.some(x => x.code === nativeSel.value)) {
      state.market = nativeSel.value;
    }

    const modeKey = `${state.step}_${state.market}_${state.pfRunning}_${state.pfPaused}_${state.readyCount}_${state.pfDone}_${state.projectTitle}`;
    if (sb.dataset.renderKey === modeKey) return;
    sb.dataset.renderKey = modeKey;

    if (state.step === 0) {
      const curM = MARKETS.find(x => x.code === state.market) || MARKETS[0];
      const optsHtml = MARKETS.map(m => {
        const sel = m.code === curM.code;
        return `
          <button type="button" class="nle-select-opt ${sel ? 'is-selected' : ''}" data-market-opt="${m.code}">
            <span class="nle-opt-left">
              <span class="nle-opt-badge">${m.code}</span>
              <span>${escHtml(m.label)}</span>
            </span>
            ${sel ? `<span class="nle-opt-check">${SVG.check}</span>` : ''}
          </button>
        `;
      }).join('');

      const rightNote = state.pfRunning
        ? (state.pfPaused
            ? `⏸ Đang nhường mạng & GPU cho bài bạn chọn (${state.pfDone}/${state.pfTotal})`
            : `Đang tải & khớp lời ngầm (${state.pfDone}/${state.pfTotal}): ${escHtml(state.pfCurrent)}`)
        : 'Tự động tải đệm & khớp lời chạy ngầm vào kho Drive';

      sb.innerHTML = `
        <div class="nle-subbar-group">
          <span class="nle-ready-stat">${SVG.boltAmber}<span>Kho sẵn sàng: ${state.readyCount} bài</span></span>
          <button type="button" class="nle-sub-btn" data-pf-limit="15">${SVG.boltAmber}<span>Tải sẵn Top 15</span></button>
          <button type="button" class="nle-sub-btn" data-pf-limit="50"><span>Tải sẵn Top 50</span></button>
          ${state.pfRunning ? '<button type="button" class="nle-sub-btn" data-pf-stop="1"><span>⏸ Tạm dừng</span></button>' : ''}

          <div class="nle-custom-select" id="nle-market-dropdown">
            <button type="button" class="nle-select-trigger" id="nle-market-trigger">
              <span class="nle-sel-prefix">Khu vực nhạc:</span>
              <span class="nle-sel-val">${escHtml(curM.label)}</span>
              <span class="nle-sel-chevron">${SVG.chevron}</span>
            </button>
            <div class="nle-select-menu nle-hidden" role="listbox">
              ${optsHtml}
            </div>
          </div>
        </div>
        <div class="nle-subbar-group">
          <span class="nle-subbar-note">${rightNote}</span>
        </div>
      `;
    } else {
      const lockTxt = state.prefs.studioLock !== false ? 'Bật (±1.8s)' : 'Tắt (Remix/Live)';
      sb.innerHTML = `
        <div class="nle-subbar-group">
          <span class="nle-ready-stat">${SVG.boltAmber}<span>Kho sẵn sàng: ${state.readyCount} bài</span></span>
          <span class="nle-chip">Dự án: ${escHtml(state.projectTitle)}</span>
          <span class="nle-chip">Đồng bộ: ${escHtml(state.driveRoot)}</span>
          <span class="nle-chip">Khóa phòng thu: ${lockTxt}</span>
        </div>
        <div class="nle-subbar-group">
          <span class="nle-subbar-note">${state.prefs.resolution} · ${state.prefs.fps} FPS · NVENC</span>
        </div>
      `;
    }
  }

  function switchNleStep(targetIdx) {
    if (targetIdx === 2) {
      state.forceStep3 = true;
      triggerNativeButton(/^3\b|xuất video/i, findNativeHeader());
      syncActiveStepAndWorkspace();
      window.__nleRenderStep3Hub?.();
      return;
    }
    state.forceStep3 = false;
    if (targetIdx === 0) triggerNativeButton(/^1\b|tìm bài/i, findNativeHeader());
    else if (targetIdx === 1) triggerNativeButton(/^2\b|chỉnh sửa/i, findNativeHeader());
    setTimeout(syncActiveStepAndWorkspace, 40);
  }

  window.addEventListener('tiktok-tour-sync-stage', ev => {
    const stg = Number(ev?.detail?.stageIdx ?? -1);
    state.forceStep3 = (stg === 2);
    setTimeout(() => {
      syncActiveStepAndWorkspace();
      if (stg === 1) window.__nleEnhanceStep2?.();
      if (stg === 2) window.__nleRenderStep3Hub?.();
    }, 90);
  });

  function scheduleArtworkEnrichment(pendingPairs) {
    if (!pendingPairs.length || !window.tiktok?.nleResolveArtworks) return;
    if (state.artQueueTimer) return;
    state.artQueueTimer = setTimeout(async () => {
      state.artQueueTimer = null;
      try {
        const resolved = await window.tiktok.nleResolveArtworks(pendingPairs.slice(0, 18));
        if (resolved && typeof resolved === 'object') {
          Object.assign(state.artworkMap, resolved);
          enhanceLiveStep1Dom(document.querySelector('main'));
        }
      } catch {}
    }, 120);
  }

  // Strict Safety Predicate: Is `el` purely a compact leaf toolbar/footer (NEVER a chart or main wrapper)?
  function isSafeCompactBarToHide(el, main) {
    if (!el || el === main || el === document.body) return false;
    // Never hide the sole wrapper child of <main>
    if (el.parentElement === main && main.children.length <= 1) return false;
    if (el.hasAttribute('data-nle-charts-grid') || el.hasAttribute('data-nle-chart-col') || el.hasAttribute('data-nle-step1-shell')) return false;
    if (el.querySelector('[data-nle-charts-grid="1"], [data-nle-chart-col], [data-nle-track-row="1"], .nle-col-tophdr')) return false;
    const h = el.getBoundingClientRect().height;
    if (h > 115) return false;
    const txt = el.textContent || '';
    if (/xem tất cả|chọn bài|đang tải|#1\b/i.test(txt)) return false;
    // Check non-button chart headings inside `el`
    const hasChartTitle = [...el.querySelectorAll('h1, h2, h3, h4, strong, b, span, div')].some(
      n => n.children.length === 0 && !n.closest('button') && /^(?:itunes|spotify|billboard)$/i.test((n.textContent || '').trim())
    );
    if (hasChartTitle) return false;
    return true;
  }

  function enhanceLiveStep1Dom(main) {
    if (!main || state.step !== 0) return;

    // 0. SELF-HEALING PASS: Immediately unhide any container that holds charts, loading text, or exceeds 130px!
    for (const hiddenEl of main.querySelectorAll('[data-nle-hide-legacy="1"]')) {
      if (
        hiddenEl === main ||
        (hiddenEl.parentElement === main && main.children.length <= 1) ||
        hiddenEl.hasAttribute('data-nle-charts-grid') ||
        hiddenEl.hasAttribute('data-nle-chart-col') ||
        hiddenEl.querySelector('[data-nle-chart-col], [data-nle-track-row="1"], .nle-col-tophdr')
      ) {
        hiddenEl.removeAttribute('data-nle-hide-legacy');
      }
    }

    // A. Hide ONLY the compact top filter toolbar (`[Tất cả] [iTunes]...` + `Khu vực nhạc: [select]`)
    const allTabBtn = [...main.querySelectorAll('button')].find(b => /^tất cả$/i.test((b.textContent || '').trim()));
    if (allTabBtn) {
      const nativeSel = main.querySelector('select');
      const lcaToolbar = nativeSel ? getLCA(allTabBtn, nativeSel) : null;
      if (lcaToolbar && isSafeCompactBarToHide(lcaToolbar, main)) {
        lcaToolbar.setAttribute('data-nle-hide-legacy', '1');
      } else if (allTabBtn.parentElement && allTabBtn.parentElement.querySelectorAll('button').length <= 6 && isSafeCompactBarToHide(allTabBtn.parentElement, main)) {
        allTabBtn.parentElement.setAttribute('data-nle-hide-legacy', '1');
      }
    }

    // B. Hide ONLY the compact bottom `Video gần đây` strip (using LCA with `Sao lưu Google Drive` button)
    const recentLeaf = [...main.querySelectorAll('h2, h3, h4, strong, b, span, div')].find(
      el => el.children.length === 0 && !el.closest('button') && /^video gần đây$/i.test((el.textContent || '').trim())
    );
    if (recentLeaf) {
      const driveBtn = [...main.querySelectorAll('button')].find(b => /google drive/i.test((b.textContent || '').trim()));
      let targetRecentBar = driveBtn ? getLCA(recentLeaf, driveBtn) : recentLeaf.parentElement;
      if (targetRecentBar && isSafeCompactBarToHide(targetRecentBar, main)) {
        const itemTxt = [...targetRecentBar.querySelectorAll('span, strong, b, div')]
          .filter(n => n.children.length === 0 && !n.closest('button'))
          .map(n => (n.textContent || '').trim())
          .find(t => t.length > 3 && !/^video gần đây$/i.test(t) && !/chưa có video/i.test(t));
        if (itemTxt) state.recentLabel = itemTxt.slice(0, 42);
        targetRecentBar.setAttribute('data-nle-hide-legacy', '1');
      }
    }

    // C. Locate the 3 Chart Columns (`iTunes`, `Spotify`, `Billboard`) — works on Tick #1 AND every subsequent tick!
    const colMap = new Map();
    for (const taggedCol of main.querySelectorAll('[data-nle-chart-col]')) {
      colMap.set(taggedCol.getAttribute('data-nle-chart-col'), taggedCol);
    }
    if (colMap.size < 3) {
      const titleNodes = [];
      const seen = new Set();
      for (const el of main.querySelectorAll('h1, h2, h3, h4, strong, b, span, div')) {
        if (el.children.length > 0) continue;
        if (el.closest('button, .nle-col-tophdr, [data-nle-track-row="1"]')) continue;
        const t = (el.textContent || '').trim().toLowerCase();
        if ((t === 'itunes' || t === 'spotify' || t === 'billboard') && !seen.has(t)) {
          seen.add(t);
          titleNodes.push({ kind: t, node: el });
        }
      }
      if (titleNodes.length >= 2) {
        const grid = getLCA(titleNodes[0].node, titleNodes[1].node);
        if (grid && grid !== main) {
          grid.removeAttribute('data-nle-hide-legacy');
          grid.setAttribute('data-nle-charts-grid', '1');
          let anc = grid.parentElement;
          while (anc && anc !== main) {
            anc.removeAttribute('data-nle-hide-legacy');
            anc.setAttribute('data-nle-step1-shell', '1');
            anc = anc.parentElement;
          }
          for (const { kind, node } of titleNodes) {
            const col = directChildOf(grid, node);
            if (col) {
              col.removeAttribute('data-nle-hide-legacy');
              col.setAttribute('data-nle-chart-col', kind);
              colMap.set(kind, col);
            }
          }
        }
      }
    }

    const mObj = MARKETS.find(x => x.code === state.market) || MARKETS[0];
    const colMeta = {
      itunes: { title: 'iTunes', sub: `iTunes Bài hát thịnh hành · ${mObj.label}` },
      spotify: { title: 'Spotify', sub: `50 bài thịnh hành Spotify · ${mObj.label}` },
      billboard: { title: 'Billboard', sub: '100 bài thịnh hành Billboard · US' },
    };

    for (const [kind, col] of colMap.entries()) {
      if (!colMeta[kind]) continue;
      const nativeViewAll = [...col.querySelectorAll('button')].find(
        b => !b.closest('.nle-col-tophdr') && /xem tất cả|thu gọn/i.test((b.textContent || '').trim())
      );
      const firstTrackBtn = [...col.querySelectorAll('button')].find(
        b => !b.closest('.nle-col-tophdr') && /^(?:chọn|chọn bài|tìm bản thu)$/i.test((b.textContent || '').trim())
      );
      const trackListChild = firstTrackBtn ? directChildOf(col, firstTrackBtn) : col.querySelector('[data-nle-tracklist="1"]');
      if (trackListChild) {
        trackListChild.removeAttribute('data-nle-hide-legacy');
        trackListChild.setAttribute('data-nle-tracklist', '1');
        for (const ch of [...col.children]) {
          if (ch !== trackListChild && !ch.classList.contains('nle-col-tophdr')) {
            ch.setAttribute('data-nle-hide-legacy', '1');
          }
        }
      }

      let topHdr = col.querySelector('.nle-col-tophdr');
      if (!topHdr) {
        topHdr = document.createElement('div');
        topHdr.className = 'nle-col-tophdr';
        topHdr.innerHTML = `
          <div class="nle-col-titles">
            <h2>${colMeta[kind].title}</h2>
            <span class="nle-col-sub">${escHtml(colMeta[kind].sub)}</span>
          </div>
          <button type="button" class="nle-col-viewall">Xem tất cả</button>
        `;
        topHdr.querySelector('.nle-col-viewall')?.addEventListener('click', () => {
          const btnNow = [...col.querySelectorAll('button')].find(
            b => !b.closest('.nle-col-tophdr') && /xem tất cả|thu gọn/i.test((b.textContent || '').trim())
          );
          btnNow?.click();
        });
        col.insertBefore(topHdr, col.firstChild);
      } else {
        const subSpan = topHdr.querySelector('.nle-col-sub');
        if (subSpan && subSpan.textContent !== colMeta[kind].sub) subSpan.textContent = colMeta[kind].sub;
        const vaProxy = topHdr.querySelector('.nle-col-viewall');
        if (vaProxy && nativeViewAll) {
          const lbl = (nativeViewAll.textContent || '').trim();
          if (lbl && vaProxy.textContent !== lbl) vaProxy.textContent = lbl;
        }
      }
    }

    // D. Style All Song Rows & Enrich Real 52x52 Album Covers for Spotify/Billboard
    const readySet = new Set(state.readyTitles || []);
    const artRequests = [];

    for (const btn of main.querySelectorAll('button')) {
      if (btn.closest('.nle-col-tophdr')) continue;
      const lbl = (btn.textContent || '').trim();
      if (!/^(?:chọn|chọn bài|tìm bản thu)$/i.test(lbl)) continue;

      if (lbl !== 'Chọn bài') btn.textContent = 'Chọn bài';
      btn.setAttribute('data-nle-pick-btn', '1');

      let row = btn.parentElement;
      while (row && row !== main && row.children.length < 2) row = row.parentElement;
      if (!row || row === main || row.children.length > 9) continue;
      row.removeAttribute('data-nle-hide-legacy');
      row.setAttribute('data-nle-track-row', '1');

      if (!row.closest('[data-nle-chart-col]')) {
        const searchSec = row.closest('section, article');
        if (searchSec && !searchSec.hasAttribute('data-nle-charts-grid')) {
          searchSec.removeAttribute('data-nle-hide-legacy');
          searchSec.setAttribute('data-nle-search-panel', '1');
        }
      }

      const leafEls = [...row.querySelectorAll('span, strong, b, h4, div, p')].filter(
        el => el.children.length === 0 && !el.closest('button')
      );
      let titleText = '';
      let artistText = '';
      let noteLeaf = null;

      for (const el of leafEls) {
        const t = (el.textContent || '').trim();
        if (!t) continue;
        if (/^#\d+$/.test(t)) {
          el.setAttribute('data-nle-rank', '1');
        } else if (/^[♪♫🎵🎶]$/.test(t)) {
          noteLeaf = el;
        } else if (!/^(?:✓\s*đã dựng|✓\s*đã làm|⚡\s*mở ngay)$/i.test(t)) {
          if (!titleText) {
            titleText = t;
            el.setAttribute('data-nle-song-title', '1');
          } else if (!artistText) {
            artistText = t;
            el.setAttribute('data-nle-song-artist', '1');
          }
        }
      }

      const existingThumbBox = row.querySelector('[data-nle-thumb-box="1"]');
      const noteBox = existingThumbBox || (
        noteLeaf
          ? ((noteLeaf.parentElement && noteLeaf.parentElement !== row && noteLeaf.parentElement.children.length === 1)
              ? noteLeaf.parentElement
              : noteLeaf)
          : null
      );

      if (noteBox && !row.querySelector('img:not(.nle-injected-art)') && titleText) {
        noteBox.setAttribute('data-nle-thumb-box', '1');
        const artKey = normSlug(titleText) + '__' + normSlug(artistText);
        const artUrl = state.artworkMap[artKey];
        let injImg = noteBox.querySelector('img.nle-injected-art');
        if (artUrl) {
          if (!injImg) {
            injImg = document.createElement('img');
            injImg.className = 'nle-injected-art';
            injImg.alt = '';
            injImg.addEventListener('error', () => injImg.remove());
            noteBox.appendChild(injImg);
          }
          if (injImg.getAttribute('src') !== artUrl) injImg.src = artUrl;
        } else if (!state.artPending.has(artKey)) {
          state.artPending.add(artKey);
          artRequests.push({ key: artKey, query: `${titleText} ${artistText}`.trim() });
        }
      }

      if (titleText && readySet.has(normSlug(titleText)) && !row.querySelector('.tt-ready-chip')) {
        const chip = document.createElement('span');
        chip.className = 'tt-ready-chip';
        chip.textContent = '⚡ Mở ngay';
        btn.parentElement?.insertBefore(chip, btn);
      }
    }

    if (artRequests.length > 0) scheduleArtworkEnrichment(artRequests);
  }

  async function startChartPrefetch(limit) {
    const main = document.querySelector('main');
    const tracks = [];
    const seen = new Set();
    if (main) {
      for (const row of main.querySelectorAll('[data-nle-track-row="1"]')) {
        const t = (row.querySelector('[data-nle-song-title="1"]')?.textContent || '').trim();
        const a = (row.querySelector('[data-nle-song-artist="1"]')?.textContent || '').trim();
        if (t && !seen.has(normSlug(t))) {
          seen.add(normSlug(t));
          tracks.push({ title: t, artist: a });
        }
      }
    }
    const st = await window.tiktok?.prefetchStart?.({ limit, tracks });
    if (st) applyPrefetchSnapshot(st);
  }

  function applyPrefetchSnapshot(st) {
    state.readyCount = st.readyCount || 0;
    state.readyTitles = st.readyTitles || [];
    state.pfRunning = Boolean(st.running);
    state.pfPaused = Boolean(st.pausedForUser);
    state.pfDone = st.done || 0;
    state.pfTotal = st.total || 0;
    state.pfCurrent = st.currentTrack || '';
    renderSubbarContent();
  }

  function syncActiveStepAndWorkspace() {
    const main = document.querySelector('main');
    if (!main) return;

    const nh = findNativeHeader();
    const activeNativeBtn = nh ? [...nh.querySelectorAll('button')].find(b => b.classList.contains('active')) : null;
    const activeTxt = (activeNativeBtn?.textContent || '').trim();
    const hasPortraitCanvas = Boolean(main.querySelector('canvas:not(#nle-subtrack-canvas)'));

    let idx = 0;
    if (state.forceStep3 || window.__TT_TOUR_STAGE3__ || /^3\b|xuất video/i.test(activeTxt)) {
      idx = 2;
    } else if (hasPortraitCanvas || /^2\b|chỉnh sửa/i.test(activeTxt)) {
      idx = 1;
    } else {
      idx = 0;
    }

    const changed = state.step !== idx;
    state.step = idx;
    document.documentElement.setAttribute('data-nle-step', String(idx));

    const hb = document.getElementById('nle-header-bar');
    if (hb) {
      for (const tab of hb.querySelectorAll('.nle-step-tab')) {
        tab.classList.toggle('is-active', Number(tab.dataset.nleGoto) === idx);
      }
    }
    renderSubbarContent();

    if (idx === 0) {
      enhanceLiveStep1Dom(main);
    } else if (idx === 1) {
      if (changed) setTimeout(() => window.__nleEnhanceStep2?.(), 30);
      upgradeFormSelectsToCustom();
    } else if (idx === 2) {
      window.__nleRenderStep3Hub?.();
    }
  }

  async function pollBackendStatus() {
    try {
      if (window.tiktok?.nleTelemetry) {
        const t = await window.tiktok.nleTelemetry();
        if (t) {
          state.gpuName = t.gpuName || state.gpuName;
          state.gpuUtil = t.gpuUtil ?? state.gpuUtil;
          state.cpuUtil = t.cpuUtil ?? state.cpuUtil;
          state.driveRoot = t.driveRoot || state.driveRoot;
          if (t.prefs) state.prefs = Object.assign(state.prefs, t.prefs);
        }
      }
      if (window.tiktok?.prefetchStatus) {
        const pf = await window.tiktok.prefetchStatus();
        if (pf) applyPrefetchSnapshot(pf);
      }
    } catch {}

    const pill = document.getElementById('nle-hw-pill');
    if (pill) pill.textContent = `GPU: ${state.gpuName} (${state.gpuUtil}%) | CPU: ${state.cpuUtil}%`;
    const fbCache = document.getElementById('nle-fb-cache');
    if (fbCache) fbCache.textContent = `Đã lưu đệm: ${state.readyCount} bài`;
    const fbGpu = document.getElementById('nle-fb-gpu');
    if (fbGpu) fbGpu.textContent = `GPU: ${state.gpuUtil}%`;
    const fbLeft1 = document.getElementById('nle-fb-left1');
    if (fbLeft1) {
      fbLeft1.textContent = state.step === 1
        ? `${state.projectTitle} ${state.clipRangeText}`
        : `Video gần đây: ${state.recentLabel}`;
    }
  }

  function tick() {
    ensureNleShellChrome();
    syncActiveStepAndWorkspace();
  }

  window.addEventListener('DOMContentLoaded', tick);
  setTimeout(tick, 40);
  setInterval(tick, 240);
  setTimeout(pollBackendStatus, 180);
  setInterval(pollBackendStatus, 2500);
})();
