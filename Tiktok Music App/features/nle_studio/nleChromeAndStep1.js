// Step 1 Single-Layer CTA + Icon-Only Built Checkmark + Clean Billboard Subtitle + Responsive (v54)
(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const SVG = {
    tiktokNote: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M16.5 3v11.2a3.8 3.8 0 1 1-3.1-3.73V7.2a7 7 0 1 0 5.9 6.92V8.8c1.15.82 2.54 1.3 4.05 1.3V7.3c-2.1 0-3.85-1.7-3.85-4.3h-3Z" fill="#25F4EE" transform="translate(-0.8,-0.6)"/><path d="M16.5 3v11.2a3.8 3.8 0 1 1-3.1-3.73V7.2a7 7 0 1 0 5.9 6.92V8.8c1.15.82 2.54 1.3 4.05 1.3V7.3c-2.1 0-3.85-1.7-3.85-4.3h-3Z" fill="#FE2C55" transform="translate(0.8,0.6)"/><path d="M16.5 3v11.2a3.8 3.8 0 1 1-3.1-3.73V7.2a7 7 0 1 0 5.9 6.92V8.8c1.15.82 2.54 1.3 4.05 1.3V7.3c-2.1 0-3.85-1.7-3.85-4.3h-3Z" fill="#FFFFFF"/></svg>',
    check: '<svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 10.5 8.2 14.5 16 6"/></svg>',
    builtCheck: '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 10.5 8.2 14.5 16 6"/></svg>',
    dot: '<svg width="8" height="8" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3" fill="currentColor" opacity="0.75"/></svg>',
    exportBox: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6"/><path d="M9 10h8m0 0-3-3m3 3-3 3"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#71717a" stroke-width="1.9" stroke-linecap="round"><circle cx="9" cy="9" r="5.8"/><line x1="13.5" y1="13.5" x2="17.5" y2="17.5"/></svg>',
    folder: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.6l1.7 1.8H16A1.5 1.5 0 0 1 17.5 7.3v7.2A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z"/></svg>',
    help: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M7.9 7.8a2.2 2.2 0 1 1 2.9 2.1c-.6.25-.8.6-.8 1.3"/><circle cx="10" cy="14.2" r="0.85" fill="currentColor"/></svg>',
    gear: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2m0 11v2M2.5 10h2m11 0h2M4.7 4.7l1.4 1.4m7.8 7.8 1.4 1.4m0-10.6-1.4 1.4M6.1 13.9l-1.4 1.4"/></svg>',
    boltAmber: '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linejoin="round"><polygon points="11 2 4 11.5 10 11.5 9 18 16 8.5 10 8.5 11 2"/></svg>',
    chevron: '<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 7.5 10 12.5 15 7.5"/></svg>',
  };

  const MARKETS = [
    { code: 'VN', label: 'Việt Nam' },
    { code: 'US', label: 'Âu Mỹ (US)' },
    { code: 'KR', label: 'Hàn Quốc' },
    { code: 'JP', label: 'Nhật Bản' },
    { code: 'GB', label: 'Anh Quốc' },
  ];

  const SVG_TAGS = new Set(['SVG', 'PATH', 'CIRCLE', 'RECT', 'LINE', 'POLYLINE', 'POLYGON', 'G', 'DEFS']);

  const state = (window.__NLE_STATE__ = window.__NLE_STATE__ || {
    step: 0,
    forceStep3: false,
    showLegacyTools: false,
    market: 'VN',
    expandedChartKind: '',
    artworkMap: {},
    artPending: new Set(),
    artQueueTimer: null,
    lastSearchVal: '',
    lastSearchTs: 0,
    gpuName: 'RTX 4060',
    gpuUtil: 0,
    cpuUtil: 6,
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

  function normAscii(text) {
    let s = String(text || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return s;
  }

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

  function isPickActionLabel(text) {
    const a = normAscii(text);
    return a === 'chon' || a === 'chon_bai' || a === 'tim_ban_thu' || a === 'chon_nhac' || a === 'dung_bai';
  }

  function isBuiltStatusLabel(text) {
    const a = normAscii(text);
    return a === 'da_dung' || a === 'da_lam' || a === 'da_xuat';
  }

  function isViewAllLabel(text) {
    const a = normAscii(text);
    return a === 'xem_tat_ca' || a === 'thu_gon' || a === 'xem_it_hon' || a.includes('quay_lai');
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
    const b1 = btns.find(b => normAscii(b.textContent).includes('tim_bai'));
    const bSet = btns.find(b => normAscii(b.textContent).includes('cai_dat'));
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

  function triggerNativeButton(asciiPart, scope) {
    const root = scope || document;
    for (const b of root.querySelectorAll('button')) {
      if (b.closest('#nle-header-bar, #nle-subbar, #nle-bottom-statusbar')) continue;
      if (normAscii(b.textContent).includes(asciiPart)) {
        b.click();
        return true;
      }
    }
    return false;
  }

  function findHiddenFilterTab(main, exactAscii) {
    if (!main) return null;
    return [...main.querySelectorAll('button')].find(
      b => !b.closest('.nle-col-tophdr, [data-nle-track-row="1"]') && normAscii(b.textContent) === exactAscii
    ) || null;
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
      const goBtn = btns.find(b => !/^(?:x|xoa)$/i.test(normAscii(b.textContent)));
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

  function formatGpuText() {
    const w = window.innerWidth;
    if (w <= 920) return `GPU ${state.gpuUtil}%`;
    if (w <= 1340) return `${state.gpuName} (${state.gpuUtil}%) | CPU ${state.cpuUtil}%`;
    return `GPU: ${state.gpuName} (${state.gpuUtil}%) | CPU: ${state.cpuUtil}%`;
  }

  // 1. Build Responsive Header Bar + Inset Rounded Subbar + Responsive Bottom Status Bar
  function ensureNleShellChrome() {
    document.getElementById('nle-top-menubar')?.remove();
    document.getElementById('nle-step1-view')?.remove();
    findNativeHeader();

    if (!document.getElementById('nle-header-bar')) {
      const hb = document.createElement('div');
      hb.id = 'nle-header-bar';
      hb.innerHTML = `
        <div class="nle-brand" id="nle-brand-home" title="Trang chủ Tiktok Music">
          <span class="nle-brand-icon">${SVG.tiktokNote}</span>
          <span>Tiktok Music</span>
        </div>
        <div class="nle-steps-group">
          <button type="button" class="nle-step-tab is-active" data-nle-goto="0">${SVG.check}<span>1. Tìm bài hát</span></button>
          <button type="button" class="nle-step-tab" data-nle-goto="1">${SVG.dot}<span>2. Chỉnh sửa video</span></button>
          <button type="button" class="nle-step-tab" data-nle-goto="2">${SVG.exportBox}<span>3. Xuất video</span></button>
        </div>
        <div class="nle-hdr-vsep"></div>
        <div class="nle-hdr-step2-chips" id="nle-hdr-step2-chips">
          <span class="nle-hdr-chip" id="nle-hdr-chip-ready">${SVG.boltAmber}<span>Kho sẵn sàng: <strong id="nle-hdr-ready-val">${state.readyCount} bài</strong></span></span>
          <span class="nle-hdr-chip is-shrinkable"><span class="nle-hdr-chip-muted">Dự án:</span><span class="nle-hdr-chip-strong" id="nle-hdr-proj-val">${escHtml(state.projectTitle)}</span></span>
          <span class="nle-hdr-chip is-shrinkable" id="nle-hdr-chip-drive"><span class="nle-hdr-chip-muted">Đồng bộ:</span><span class="nle-hdr-chip-strong" id="nle-hdr-drive-val">${escHtml(state.driveRoot)}</span></span>
        </div>
        <form class="nle-search-form" id="nle-search-form">
          ${SVG.search}
          <input type="search" id="nle-search-input" data-tour-search="1" placeholder="Tìm bài hát, ca sĩ hoặc dán đường dẫn..." />
        </form>
        <button type="button" class="nle-hdr-btn" id="nle-btn-openfile" title="Mở tệp nhạc từ máy tính">${SVG.folder}<span class="nle-btn-lbl-opt">Mở tệp nhạc</span></button>
        <button type="button" class="nle-hdr-btn help-guide-btn" id="nle-btn-tour" title="Hướng dẫn từng bước">${SVG.help}<span class="nle-btn-lbl-opt">Hướng dẫn</span></button>
        <button type="button" class="nle-hdr-btn" id="nle-btn-settings" title="Cài đặt hệ thống">${SVG.gear}<span class="nle-btn-lbl-opt">Cài đặt</span></button>
        <div id="nle-hw-pill">${formatGpuText()}</div>
      `;

      hb.querySelector('#nle-brand-home')?.addEventListener('click', () => {
        state.expandedChartKind = '';
        findHiddenFilterTab(document.querySelector('main'), 'tat_ca')?.click();
        switchNleStep(0);
      });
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
      hb.querySelector('#nle-btn-openfile')?.addEventListener('click', () => triggerNativeButton('mo_tep_nhac'));
      hb.querySelector('#nle-btn-tour')?.addEventListener('click', () => {
        const nh = findNativeHeader();
        const nativeTour = nh?.querySelector('.help-guide-btn') || [...document.querySelectorAll('button')].find(b => b.id !== 'nle-btn-tour' && normAscii(b.textContent).includes('huong_dan'));
        nativeTour?.click();
      });
      hb.querySelector('#nle-btn-settings')?.addEventListener('click', () => triggerNativeButton('cai_dat'));
      document.body.appendChild(hb);

      window.addEventListener('resize', () => {
        const pill = document.getElementById('nle-hw-pill');
        if (pill) pill.textContent = formatGpuText();
      });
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
        <div class="nle-status-left">
          <span id="nle-fb-left1" title="">Video gần đây: Chưa có video nào</span>
          <span class="nle-sep">|</span>
          <span id="nle-fb-cache">Đã lưu đệm: 0 bài</span>
          <span class="nle-sep" id="nle-fb-drive-sep">|</span>
          <span id="nle-fb-drive" title="${escHtml(state.driveRoot)}">${escHtml(state.driveRoot)}</span>
        </div>
        <div class="nle-status-right">
          <button type="button" class="nle-btn-flat" id="nle-fb-sync">Sao lưu Google Drive</button>
          <span class="nle-sep">|</span>
          <span id="nle-fb-gpu">GPU: ${state.gpuUtil}%</span>
          <span class="nle-sep">|</span>
          <span>100% Sẵn sàng</span>
        </div>
      `;
      fb.querySelector('#nle-fb-sync')?.addEventListener('click', () => triggerNativeButton('google_drive'));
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
        <div class="nle-subbar-right">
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
        <div class="nle-subbar-right">
          <span class="nle-subbar-note">${state.prefs.resolution} · ${state.prefs.fps} FPS · NVENC</span>
        </div>
      `;
    }
  }

  function switchNleStep(targetIdx) {
    if (targetIdx === 2) {
      state.forceStep3 = true;
      triggerNativeButton('xuat_video', findNativeHeader());
      syncActiveStepAndWorkspace();
      window.__nleRenderStep3Hub?.();
      return;
    }
    state.forceStep3 = false;
    if (targetIdx === 0) triggerNativeButton('tim_bai', findNativeHeader());
    else if (targetIdx === 1) triggerNativeButton('chinh_sua', findNativeHeader());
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
        const resolved = await window.tiktok.nleResolveArtworks(pendingPairs.slice(0, 24));
        if (resolved && typeof resolved === 'object') {
          Object.assign(state.artworkMap, resolved);
          enhanceLiveStep1Dom(document.querySelector('main'));
        }
      } catch {}
    }, 120);
  }

  function isInsideFilterToolbar(node, main) {
    let cur = node;
    for (let d = 0; d < 4 && cur && cur !== main; d++) {
      const a = normAscii(cur.textContent || '');
      if ((a.includes('tat_ca') || a.includes('an_bai_da_dung')) && !a.includes('xem_tat_ca') && !a.includes('thinh_hanh') && !a.includes('top_50')) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function hasRealTracksOrChartMeta(col) {
    if (!col) return false;
    if (col.querySelector('li, img, [data-nle-track-row="1"]')) return true;
    const a = normAscii(col.textContent || '');
    return (
      a.includes('xem_tat_ca') ||
      a.includes('thu_gon') ||
      a.includes('thinh_hanh') ||
      a.includes('top_50') ||
      a.includes('hot_100') ||
      a.includes('dang_tai')
    );
  }

  // Hides ALL native header titles, subtitles (including Billboard's `100 bài thịnh hành... Tuần...`), & native View All buttons!
  function hideOnlyNativeColumnHeader(col, kind) {
    const candidates = [...col.querySelectorAll('*')].filter(
      el => !SVG_TAGS.has(el.tagName) && !el.closest('.nle-col-tophdr, [data-nle-track-row="1"], [data-nle-tracklist="1"]')
    );

    const hiddenNodes = [];
    for (const el of candidates) {
      // Never touch any container that holds song images, track rows, list items, or `#1` ranks!
      if (el.querySelector('img, li, [data-nle-track-row="1"]')) continue;
      const raw = (el.textContent || '').trim();
      if (!raw || /#\d+/.test(raw)) continue;
      const a = normAscii(raw);
      if (a.includes('dang_tai')) continue;

      const isTitleLeaf = el.children.length === 0 && !el.closest('button') && raw.toLowerCase() === kind;
      const isSubtitleBlock = !el.querySelector('button') && raw.length <= 120 && (
        a.includes('bai_hat_thinh_hanh') ||
        a.includes('bai_thinh_hanh') ||
        a.includes('spotify_top') ||
        a.includes('cap_nhat_hang_ngay') ||
        a.includes('billboard_us') ||
        a.includes('hot_100')
      );
      const isViewAllBtn = el.tagName === 'BUTTON' && isViewAllLabel(raw);

      if (isTitleLeaf || isSubtitleBlock || isViewAllBtn) {
        el.setAttribute('data-nle-hide-hdr', '1');
        hiddenNodes.push(el);
      }
    }

    // Collapse pure-header wrapper ONLY when 100% of its children are tagged `data-nle-hide-hdr="1"`
    for (let pass = 0; pass < 3; pass++) {
      for (const node of hiddenNodes) {
        const p = node?.parentElement;
        if (p && p !== col && !p.classList.contains('nle-col-tophdr') && p.children.length > 0) {
          const allKidsHidden = [...p.children].every(ch => ch.getAttribute('data-nle-hide-hdr') === '1');
          if (allKidsHidden) p.setAttribute('data-nle-hide-hdr', '1');
        }
      }
    }

    return [...col.querySelectorAll('button')].find(
      b => !b.closest('.nle-col-tophdr, [data-nle-track-row="1"]') && isViewAllLabel(b.textContent)
    ) || null;
  }

  function containerHasMultipleSongs(container) {
    if (!container) return false;
    let rankCount = 0;
    let pickCount = 0;
    for (const el of container.querySelectorAll('*')) {
      if (el.children.length > 0 || SVG_TAGS.has(el.tagName)) continue;
      if (el.closest('.nle-col-tophdr, [data-nle-hide-hdr="1"]')) continue;
      const t = (el.textContent || '').trim();
      if (!t) continue;
      if (/^#\d+$/.test(t)) {
        rankCount++;
        if (rankCount >= 2) return true;
      } else if (isPickActionLabel(t)) {
        pickCount++;
        if (pickCount >= 2) return true;
      }
    }
    return false;
  }

  function resolveSingleSongRowFromLeaf(leaf, stopBoundary, main) {
    let cur = leaf;
    while (cur && cur.parentElement && cur.parentElement !== stopBoundary && cur.parentElement !== main) {
      if (containerHasMultipleSongs(cur.parentElement)) break;
      cur = cur.parentElement;
    }
    if (!cur || cur === stopBoundary || cur === main || cur.hasAttribute('data-nle-chart-col')) return null;

    if (cur.parentElement && !cur.parentElement.hasAttribute('data-nle-chart-col') && cur.parentElement !== main) {
      cur.parentElement.removeAttribute('data-nle-hide-legacy');
      cur.parentElement.removeAttribute('data-nle-hide-hdr');
      cur.parentElement.setAttribute('data-nle-tracklist', '1');
    }

    while (cur.children.length === 1 && !SVG_TAGS.has(cur.firstElementChild.tagName) && !isPickActionLabel(cur.firstElementChild.textContent)) {
      if (cur.tagName === 'LI') cur.setAttribute('data-nle-track-li', '1');
      cur = cur.firstElementChild;
    }
    return cur;
  }

  function decorateConfirmedSongRow(row, main, readySet, artRequests) {
    if (!row || row === main || row.hasAttribute('data-nle-chart-col') || row.classList.contains('nle-col-tophdr')) return;
    row.removeAttribute('data-nle-hide-legacy');
    row.removeAttribute('data-nle-hide-hdr');
    row.setAttribute('data-nle-track-row', '1');

    if (!row.closest('[data-nle-chart-col]')) {
      const searchSec = row.closest('section, article');
      if (searchSec && !searchSec.hasAttribute('data-nle-charts-grid')) {
        searchSec.removeAttribute('data-nle-hide-legacy');
        searchSec.setAttribute('data-nle-search-panel', '1');
      }
    }

    // 1. SINGLE-LAYER CTA (`Chọn bài`) — Eliminates 100% of "Button inside Button"!
    const descendants = [...row.querySelectorAll('*')].filter(el => !SVG_TAGS.has(el.tagName));
    const matchingCtaNodes = descendants.filter(el => isPickActionLabel(el.textContent));

    let ctaEl = null;
    if (matchingCtaNodes.length > 0) {
      // Clear any duplicate `[data-nle-pick-btn]` on nested children first
      for (const n of matchingCtaNodes) n.removeAttribute('data-nle-pick-btn');
      // Prefer the outermost `<button>` among matching CTA nodes, or `matchingCtaNodes[0]`
      ctaEl = matchingCtaNodes.find(n => n.tagName === 'BUTTON') || matchingCtaNodes[0];
      ctaEl.setAttribute('data-nle-pick-btn', '1');

      // Update text leaf safely without creating or leaving inner pill boxes
      const deepestLeaf = [...matchingCtaNodes].reverse().find(el => el.children.length === 0);
      if (deepestLeaf && (deepestLeaf.textContent || '').trim() !== 'Chọn bài') {
        deepestLeaf.textContent = 'Chọn bài';
      }
    } else {
      ctaEl = row.querySelector('[data-nle-pick-btn="1"]');
      if (!ctaEl) {
        ctaEl = document.createElement('span');
        ctaEl.setAttribute('data-nle-pick-btn', '1');
        ctaEl.textContent = 'Chọn bài';
        row.appendChild(ctaEl);
      }
    }

    // Neutralize any action-group wrapper between `row` and `ctaEl` so it NEVER draws an outer button box!
    let pWrap = ctaEl.parentElement;
    while (pWrap && pWrap !== row) {
      const hasSongMetaInside = pWrap.querySelector('img, [data-nle-song-title="1"]') || /#\d+/.test(pWrap.textContent || '');
      if (!hasSongMetaInside) {
        pWrap.setAttribute('data-nle-cta-wrap', '1');
      }
      pWrap = pWrap.parentElement;
    }

    // 2. ICON-ONLY BUILT CHECKMARK (`✓`, Delete "Đã dựng" text!)
    let isBuiltRow = row.getAttribute('data-nle-is-built') === '1';
    for (const el of descendants) {
      if (el === ctaEl || ctaEl.contains(el) || el.contains(ctaEl)) continue;
      if (el.getAttribute('data-nle-built-check') === '1') {
        isBuiltRow = true;
        continue;
      }
      // Match outermost pill whose text is `✓ Đã dựng` / `Đã dựng` / `✓ Đã làm`
      if (isBuiltStatusLabel(el.textContent)) {
        if (el.parentElement && el.parentElement !== row && isBuiltStatusLabel(el.parentElement.textContent)) {
          continue; // Let the outermost built pill element handle it
        }
        el.setAttribute('data-nle-built-check', '1');
        el.setAttribute('title', 'Video đã dựng');
        el.innerHTML = SVG.builtCheck;
        isBuiltRow = true;
      }
    }

    if (isBuiltRow) {
      row.setAttribute('data-nle-is-built', '1');
      // Remove redundant `⚡ Mở ngay` on built rows so 3 items never crowd the row!
      row.querySelector('.tt-ready-chip')?.remove();
    }

    // 3. Tag Rank (`#1`), `♪` Thumb, Metadata box, Title, and Artist
    const leafEls = [...row.querySelectorAll('*')].filter(el => {
      if (SVG_TAGS.has(el.tagName) || el.children.length > 0) return false;
      if (ctaEl && (el === ctaEl || ctaEl.contains(el))) return false;
      if (el.closest('[data-nle-built-check="1"], .tt-ready-chip')) return false;
      return (el.textContent || '').trim().length > 0;
    });

    let titleEl = null;
    let titleText = '';
    let artistText = '';
    let noteLeaf = null;

    for (const el of leafEls) {
      const t = (el.textContent || '').trim();
      const ta = normAscii(t);
      if (/^#\d+$/.test(t)) {
        el.setAttribute('data-nle-rank', '1');
      } else if (/^[♪♫🎵🎶]$/.test(t)) {
        noteLeaf = el;
      } else if (!isBuiltStatusLabel(t) && ta !== 'mo_ngay' && !isPickActionLabel(t)) {
        if (!titleText) {
          titleText = t;
          titleEl = el;
          el.setAttribute('data-nle-song-title', '1');
        } else if (!artistText) {
          artistText = t;
          el.setAttribute('data-nle-song-artist', '1');
        }
      }
    }

    if (titleEl && titleEl.parentElement && titleEl.parentElement !== row) {
      titleEl.parentElement.setAttribute('data-nle-song-meta', '1');
    }

    // 4. Enrich Spotify/Billboard `♪` placeholder with real cached 44x44 album cover
    const existingThumb = row.querySelector('[data-nle-thumb-box="1"]');
    const noteBox = existingThumb || (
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

    // Only attach `⚡ Mở ngay` if track is cached AND not already marked with `✓` built icon!
    if (!isBuiltRow && titleText && readySet.has(normSlug(titleText)) && !row.querySelector('.tt-ready-chip') && ctaEl) {
      const chip = document.createElement('span');
      chip.className = 'tt-ready-chip';
      chip.textContent = '⚡ Mở ngay';
      ctaEl.parentElement?.insertBefore(chip, ctaEl);
    }
  }

  function enhanceLiveStep1Dom(main) {
    if (!main || state.step !== 0) return;

    // 1. Charts-First Discovery
    const candidates = { itunes: [], spotify: [], billboard: [] };
    for (const el of main.querySelectorAll('h1, h2, h3, h4, strong, b, span, div')) {
      if (el.children.length > 0) continue;
      if (el.closest('button, .nle-col-tophdr, [data-nle-track-row="1"]')) continue;
      const t = (el.textContent || '').trim().toLowerCase();
      if ((t === 'itunes' || t === 'spotify' || t === 'billboard') && !isInsideFilterToolbar(el, main)) {
        candidates[t].push(el);
      }
    }

    const iNode = candidates.itunes[candidates.itunes.length - 1] || null;
    const sNode = candidates.spotify[candidates.spotify.length - 1] || null;
    const bNode = candidates.billboard[candidates.billboard.length - 1] || null;
    const foundNodes = [['itunes', iNode], ['spotify', sNode], ['billboard', bNode]].filter(([, n]) => Boolean(n));

    let chartsGrid = main.querySelector('[data-nle-charts-grid="1"]');
    const colMap = new Map();

    if (foundNodes.length >= 2) {
      const grid = getLCA(foundNodes[0][1], foundNodes[1][1]);
      if (grid && grid !== main) {
        chartsGrid = grid;
        chartsGrid.removeAttribute('data-nle-hide-legacy');
        chartsGrid.setAttribute('data-nle-charts-grid', '1');
        let anc = chartsGrid.parentElement;
        while (anc && anc !== main) {
          anc.removeAttribute('data-nle-hide-legacy');
          anc.setAttribute('data-nle-step1-shell', '1');
          anc = anc.parentElement;
        }
        for (const [k, node] of foundNodes) {
          const col = directChildOf(chartsGrid, node);
          if (col && hasRealTracksOrChartMeta(col)) {
            col.removeAttribute('data-nle-hide-legacy');
            col.setAttribute('data-nle-chart-col', k);
            colMap.set(k, col);
          }
        }
      }
    } else if (foundNodes.length === 1) {
      const [onlyKind, onlyNode] = foundNodes[0];
      if (chartsGrid && chartsGrid.contains(onlyNode)) {
        const col = directChildOf(chartsGrid, onlyNode);
        if (col) {
          col.removeAttribute('data-nle-hide-legacy');
          col.setAttribute('data-nle-chart-col', onlyKind);
          colMap.set(onlyKind, col);
        }
      } else {
        let col = onlyNode.parentElement;
        while (col && col.parentElement && col.parentElement !== main && !hasRealTracksOrChartMeta(col)) {
          col = col.parentElement;
        }
        if (col && col.parentElement) {
          chartsGrid = col.parentElement;
          chartsGrid.removeAttribute('data-nle-hide-legacy');
          chartsGrid.setAttribute('data-nle-charts-grid', '1');
          let anc = chartsGrid.parentElement;
          while (anc && anc !== main) {
            anc.removeAttribute('data-nle-hide-legacy');
            anc.setAttribute('data-nle-step1-shell', '1');
            anc = anc.parentElement;
          }
          col.removeAttribute('data-nle-hide-legacy');
          col.setAttribute('data-nle-chart-col', onlyKind);
          colMap.set(onlyKind, col);
        }
      }
    }

    if (chartsGrid) {
      for (const existingCol of chartsGrid.querySelectorAll(':scope > [data-nle-chart-col]')) {
        const k = existingCol.getAttribute('data-nle-chart-col');
        if (k && !colMap.has(k)) colMap.set(k, existingCol);
      }
    }

    // 2. Hide ONLY non-chart sibling bars AFTER `chartsGrid` is locked
    if (chartsGrid) {
      let cur = chartsGrid;
      while (cur && cur !== main && cur.parentElement) {
        const parent = cur.parentElement;
        for (const sib of parent.children) {
          if (sib === cur || sib.contains(chartsGrid)) continue;
          const hasSearchPicks = [...sib.querySelectorAll('*')].some(
            n => n.children.length === 0 && !SVG_TAGS.has(n.tagName) && isPickActionLabel(n.textContent)
          );
          if (hasSearchPicks) {
            sib.removeAttribute('data-nle-hide-legacy');
            sib.setAttribute('data-nle-search-panel', '1');
            continue;
          }
          const sa = normAscii(sib.textContent || '');
          if (sa.includes('video_gan_day')) {
            const itemTxt = [...sib.querySelectorAll('span, strong, b, div')]
              .filter(n => n.children.length === 0 && !n.closest('button'))
              .map(n => (n.textContent || '').trim())
              .find(t => t.length > 3 && !/video_gan_day|chua_co_video/.test(normAscii(t)));
            if (itemTxt) state.recentLabel = itemTxt.slice(0, 44);
          }
          sib.setAttribute('data-nle-hide-legacy', '1');
        }
        cur = parent;
      }
    }

    // 3. Full-Width Single-Chart Mode (`Xem tất cả`) vs 3-Column Mode
    if (colMap.size === 1) {
      state.expandedChartKind = [...colMap.keys()][0];
    } else if (colMap.size >= 3 && !state.expandedChartKind) {
      state.expandedChartKind = '';
    }
    const isExpandedSingle = Boolean(state.expandedChartKind && colMap.has(state.expandedChartKind));
    if (chartsGrid) {
      if (isExpandedSingle) {
        chartsGrid.setAttribute('data-nle-expanded-single', '1');
        for (const [k, cEl] of colMap.entries()) {
          if (k === state.expandedChartKind) cEl.setAttribute('data-nle-active-single', '1');
          else cEl.removeAttribute('data-nle-active-single');
        }
      } else {
        chartsGrid.removeAttribute('data-nle-expanded-single');
        for (const cEl of colMap.values()) cEl.removeAttribute('data-nle-active-single');
      }
    }

    // 4. Mount Clean Sticky `.nle-col-tophdr` & Hide ALL Native Column Titles/Subtitles
    const mObj = MARKETS.find(x => x.code === state.market) || MARKETS[0];
    const colMeta = {
      itunes: { title: 'iTunes', sub: `iTunes Bài hát thịnh hành · ${mObj.label}` },
      spotify: { title: 'Spotify', sub: `50 bài thịnh hành Spotify · ${mObj.label}` },
      billboard: { title: 'Billboard', sub: '100 bài thịnh hành Billboard · US' },
    };

    for (const [kind, col] of colMap.entries()) {
      if (!colMeta[kind]) continue;
      hideOnlyNativeColumnHeader(col, kind);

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
          const nativeBtnNow = [...col.querySelectorAll('button')].find(
            b => !b.closest('.nle-col-tophdr, [data-nle-track-row="1"]') && isViewAllLabel(b.textContent)
          );
          if (state.expandedChartKind === kind) {
            state.expandedChartKind = '';
            const allBtn = findHiddenFilterTab(main, 'tat_ca');
            if (allBtn) allBtn.click();
            setTimeout(() => {
              const btnAfter = [...col.querySelectorAll('button')].find(
                b => !b.closest('.nle-col-tophdr, [data-nle-track-row="1"]') && isViewAllLabel(b.textContent)
              );
              if (btnAfter && normAscii(btnAfter.textContent) !== 'xem_tat_ca') {
                btnAfter.click();
              }
              enhanceLiveStep1Dom(main);
            }, 40);
          } else {
            state.expandedChartKind = kind;
            if (nativeBtnNow && normAscii(nativeBtnNow.textContent) === 'xem_tat_ca') {
              nativeBtnNow.click();
            } else {
              findHiddenFilterTab(main, kind)?.click();
            }
            setTimeout(() => enhanceLiveStep1Dom(main), 45);
          }
        });
        col.insertBefore(topHdr, col.firstChild);
      } else {
        const subSpan = topHdr.querySelector('.nle-col-sub');
        if (subSpan && subSpan.textContent !== colMeta[kind].sub) subSpan.textContent = colMeta[kind].sub;
      }

      const vaProxy = topHdr.querySelector('.nle-col-viewall');
      if (vaProxy) {
        const showBack = state.expandedChartKind === kind;
        const desiredText = showBack ? '← Thu gọn (Xem cả 3 BXH)' : 'Xem tất cả';
        if (vaProxy.textContent !== desiredText) vaProxy.textContent = desiredText;
        vaProxy.classList.toggle('is-expanded-back', showBack);
      }
    }

    // 5. Detect & Decorate Song Rows
    const readySet = new Set(state.readyTitles || []);
    const artRequests = [];
    const confirmedRows = new Set();

    for (const el of main.querySelectorAll('*')) {
      if (el.children.length > 0 || SVG_TAGS.has(el.tagName)) continue;
      if (el.closest('.nle-col-tophdr, [data-nle-hide-legacy="1"], [data-nle-hide-hdr="1"]')) continue;
      const t = (el.textContent || '').trim();
      if (!t) continue;

      const isRank = /^#\d+$/.test(t) && Boolean(el.closest('[data-nle-chart-col]'));
      const isPick = isPickActionLabel(t);
      if (!isRank && !isPick) continue;

      const existingRow = el.closest('[data-nle-track-row="1"]');
      if (existingRow) {
        confirmedRows.add(existingRow);
        continue;
      }
      const boundary = el.closest('[data-nle-chart-col]') || el.closest('section, article') || main;
      const row = resolveSingleSongRowFromLeaf(el, boundary, main);
      if (row) confirmedRows.add(row);
    }

    for (const row of confirmedRows) {
      decorateConfirmedSongRow(row, main, readySet, artRequests);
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
    const activeAscii = normAscii(activeNativeBtn?.textContent || '');
    const hasPortraitCanvas = Boolean(main.querySelector('canvas:not(#nle-timeline-canvas):not(#nle-subtrack-canvas)'));

    let idx = 0;
    if (state.forceStep3 || window.__TT_TOUR_STAGE3__ || activeAscii.includes('xuat_video')) {
      idx = 2;
    } else if (hasPortraitCanvas || activeAscii.includes('chinh_sua')) {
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
    if (pill) pill.textContent = formatGpuText();
    const fbCache = document.getElementById('nle-fb-cache');
    if (fbCache) fbCache.textContent = `Đã lưu đệm: ${state.readyCount} bài`;
    const fbGpu = document.getElementById('nle-fb-gpu');
    if (fbGpu) fbGpu.textContent = `GPU: ${state.gpuUtil}%`;
    const fbLeft1 = document.getElementById('nle-fb-left1');
    if (fbLeft1) {
      const txt = state.step === 1
        ? `${state.projectTitle} ${state.clipRangeText}  |  ${state.clipDurText || '28.40s'}`
        : `Video gần đây: ${state.recentLabel}`;
      const hrVal = document.getElementById('nle-hdr-ready-val');
      if (hrVal) hrVal.textContent = `${state.readyCount} bài`;
      const hpVal = document.getElementById('nle-hdr-proj-val');
      if (hpVal) hpVal.textContent = state.projectTitle;
      fbLeft1.textContent = txt;
      fbLeft1.title = txt;
    }
  }

  function tick() {
    ensureNleShellChrome();
    syncActiveStepAndWorkspace();
  }

  window.addEventListener('DOMContentLoaded', tick);
  setTimeout(tick, 40);
  setInterval(tick, 220);
  setTimeout(pollBackendStatus, 180);
  setInterval(pollBackendStatus, 2500);
})();
