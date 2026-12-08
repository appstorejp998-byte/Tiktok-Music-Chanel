// CSP-Safe Glassmorphic Chart Prefetch Bar + Full-Width Step 1/2/3 Synchronizer + Chart Subtitle Cleaner (v41)
(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const MONTHS = {
    january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
    july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
    jan: '01', feb: '02', mar: '03', apr: '04', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };

  function normSlug(text) {
    let s = String(text || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/\([^)]*(?:feat|ft|official|audio|video|mv|lyrics)[^)]*\)/g, ' ');
    s = s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return s.slice(0, 48) || 'track';
  }

  // Ensures ancestor wrappers between #root and <main> sections never cap Step 1 or Step 3 narrower than <header> / Step 2
  function syncFullWidthContainers() {
    const hdr = document.querySelector('header, .topbar, .app-header');
    const main = document.querySelector('main');
    if (!main) return;
    main.setAttribute('data-tt-fullwidth', '1');
    let p = main.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      p.setAttribute('data-tt-fullwidth', '1');
      p = p.parentElement;
    }
    if (hdr) hdr.setAttribute('data-tt-fullwidth', '1');
    for (const child of main.children) {
      if (child && child.tagName && !/^(DIALOG|SCRIPT|STYLE)$/i.test(child.tagName)) {
        child.setAttribute('data-tt-fullwidth', '1');
      }
    }
  }

  // Scrubs any cached English chart dates/labels directly in the DOM so even offline disk cache stays Pure Vietnamese
  function scrubCachedChartSubtitles() {
    const main = document.querySelector('main');
    if (!main) return;
    for (const el of main.querySelectorAll('p, small, span, div')) {
      if (el.children.length > 0 || el.closest('.tt-prefetch-bar')) continue;
      const t = el.textContent || '';
      if (!/(?:Spotify\s+Top\s+50|Billboard\s+Hot\s+100|Vietnam\s*·\s*VN|·\s*US\s*·|January|February|March|April|May|June|July|August|September|October|November|December)/i.test(t)) {
        continue;
      }
      let next = t
        .replace(/Spotify\s+Top\s+50/gi, '50 bài thịnh hành Spotify')
        .replace(/Billboard\s+Hot\s+100/gi, '100 bài thịnh hành Billboard')
        .replace(/Vietnam\s*·\s*VN/gi, 'Việt Nam')
        .replace(/·\s*US\s*·/g, ' · Âu Mỹ · ')
        .replace(/·\s*KR\s*·/g, ' · Hàn Quốc · ')
        .replace(/·\s*JP\s*·/g, ' · Nhật Bản · ')
        .replace(/·\s*GB\s*·/g, ' · Anh Quốc · ');
      next = next.replace(
        /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(\d{4})\b/gi,
        (_m, mon, d, y) => `${String(d).padStart(2, '0')}/${MONTHS[mon.toLowerCase()] || '01'}/${y}`
      );
      if (next !== t) el.textContent = next;
    }
  }

  function scrapeVisibleChartTracks() {
    const tracks = [];
    const seen = new Set();
    const rows = document.querySelectorAll('main li, main .track-row, main .chart-item, main .song-row, main article, main div');
    for (const row of rows) {
      if (row.children.length < 2 || row.children.length > 7) continue;
      const btn = row.querySelector('button');
      if (!btn) continue;
      const bTxt = (btn.textContent || '').trim();
      if (!/^(?:chọn|chọn bài|tìm bản thu)$/i.test(bTxt)) continue;
      const texts = [...row.querySelectorAll('strong, b, h4, span, div, p')]
        .filter(el => el.children.length === 0 && !el.closest('button'))
        .map(el => (el.textContent || '').trim())
        .filter(t => t.length >= 2 && !/^#\d+$/.test(t) && !/đã dựng|đã làm|mở ngay/i.test(t));
      if (texts.length >= 1) {
        const title = texts[0];
        const artist = texts[1] || '';
        const k = normSlug(title) + '__' + normSlug(artist);
        if (!seen.has(k)) {
          seen.add(k);
          tracks.push({ title, artist, row, btn });
        }
      }
    }
    return tracks;
  }

  function findChartsGridContainer() {
    const main = document.querySelector('main');
    if (!main) return null;
    const explicit = main.querySelector('.discovery-grid, .charts, .charts-grid');
    if (explicit) return explicit;

    // Locate the 3-column grid parent that holds iTunes, Spotify & Billboard cards together
    let itunesHeading = null;
    for (const h of main.querySelectorAll('h2, h3, h4, b, strong, span')) {
      if (/^itunes$/i.test((h.textContent || '').trim())) {
        itunesHeading = h;
        break;
      }
    }
    if (!itunesHeading) return null;
    let cur = itunesHeading.parentElement;
    while (cur && cur !== main) {
      const txt = cur.textContent || '';
      if (/itunes/i.test(txt) && (/spotify/i.test(txt) || /billboard/i.test(txt))) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return itunesHeading.closest('section, div');
  }

  function renderBarState(bar, st) {
    if (!bar || !st) return;
    const badgeEl = bar.querySelector('.tt-prefetch-badge');
    const statusEl = bar.querySelector('.tt-prefetch-status');
    const meterEl = bar.querySelector('.tt-pf-meter');
    const stopBtn = bar.querySelector('[data-pf-act="stop"]');
    const btn15 = bar.querySelector('[data-pf-limit="15"]');
    const btn50 = bar.querySelector('[data-pf-limit="50"]');

    badgeEl.textContent = `⚡ Kho sẵn sàng: ${st.readyCount || 0} bài`;
    badgeEl.classList.toggle('is-active', Boolean(st.running));

    if (st.running) {
      stopBtn.classList.remove('tt-is-hidden');
      meterEl.classList.remove('tt-is-hidden');
      meterEl.max = Math.max(1, Number(st.total) || 15);
      meterEl.value = Math.min(meterEl.max, Number(st.done) || 0);
      btn15.classList.toggle('is-primary', Number(st.limit) <= 15);
      btn50.classList.toggle('is-primary', Number(st.limit) > 15);

      if (st.pausedForUser) {
        statusEl.textContent = `⏸ Đang tạm nhường mạng & GPU cho bài bạn vừa chọn (${st.done}/${st.total})`;
      } else {
        statusEl.textContent = `Đang tải & khớp lời ngầm (${st.done}/${st.total}): ${st.currentTrack || '...'}`;
      }
    } else {
      stopBtn.classList.add('tt-is-hidden');
      meterEl.classList.add('tt-is-hidden');
      btn15.classList.add('is-primary');
      btn50.classList.remove('is-primary');

      statusEl.textContent = (st.total > 0 && st.done >= st.total)
        ? `✓ Đã chuẩn bị xong ${st.done} bài vào kho Drive — bấm bài có nhãn "⚡ Mở ngay" để dựng tức thì`
        : 'Tải & căn khớp lời sẵn bảng xếp hạng vào kho Drive (tự nhường mạng ngay khi bạn tìm bài lẻ)';
    }

    const readySet = new Set(st.readyTitles || []);
    for (const item of scrapeVisibleChartTracks()) {
      const isReady = readySet.has(normSlug(item.title));
      let chip = item.row.querySelector('.tt-ready-chip');
      if (isReady && !chip) {
        chip = document.createElement('span');
        chip.className = 'tt-ready-chip';
        chip.textContent = '⚡ Mở ngay';
        item.btn.parentElement?.insertBefore(chip, item.btn);
      }
    }
  }

  async function refreshUiAndPrefetch() {
    syncFullWidthContainers();
    scrubCachedChartSubtitles();

    if (!window.tiktok?.prefetchStatus) return;
    try {
      const chartsContainer = findChartsGridContainer();
      let bar = document.getElementById('tt-trend-prefetch-bar');
      if (!chartsContainer) {
        if (bar) bar.remove();
        return;
      }

      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'tt-trend-prefetch-bar';
        bar.className = 'tt-prefetch-bar';
        bar.innerHTML = `
          <div class="tt-prefetch-info">
            <span class="tt-prefetch-badge">⚡ Kho sẵn sàng: 0 bài</span>
            <progress class="tt-pf-meter tt-is-hidden" value="0" max="15"></progress>
            <span class="tt-prefetch-status">Tải & căn khớp lời sẵn bảng xếp hạng vào kho Drive (tự nhường mạng ngay khi bạn tìm bài lẻ)</span>
          </div>
          <div class="tt-prefetch-actions">
            <button type="button" class="tt-pf-btn is-primary" data-pf-limit="15">⚡ Tải sẵn Top 15</button>
            <button type="button" class="tt-pf-btn" data-pf-limit="50">Tải sẵn Top 50</button>
            <button type="button" class="tt-pf-btn is-stop tt-is-hidden" data-pf-act="stop">⏸ Tạm dừng</button>
          </div>
        `;
        bar.addEventListener('click', async ev => {
          const btn = ev.target.closest('button');
          if (!btn) return;
          if (btn.dataset.pfAct === 'stop') {
            const st = await window.tiktok.prefetchStop?.();
            renderBarState(bar, st);
          } else if (btn.dataset.pfLimit) {
            const lim = Number(btn.dataset.pfLimit) || 15;
            const domTracks = scrapeVisibleChartTracks().map(({ title, artist }) => ({ title, artist }));
            const st = await window.tiktok.prefetchStart?.({ limit: lim, tracks: domTracks });
            renderBarState(bar, st);
          }
        });
      }

      // Place full-width bar right above the 3-column charts container
      if (bar.nextElementSibling !== chartsContainer && bar.parentElement !== chartsContainer.parentElement) {
        chartsContainer.parentElement?.insertBefore(bar, chartsContainer);
      }

      const st = await window.tiktok.prefetchStatus();
      renderBarState(bar, st);
    } catch {}
  }

  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(() => {
      syncFullWidthContainers();
      scrubCachedChartSubtitles();
    });
    window.addEventListener('DOMContentLoaded', () => {
      if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    });
    if (document.body) mo.observe(document.body, { childList: true, subtree: true });
  }

  setInterval(refreshUiAndPrefetch, 1500);
  setTimeout(refreshUiAndPrefetch, 120);
})();
