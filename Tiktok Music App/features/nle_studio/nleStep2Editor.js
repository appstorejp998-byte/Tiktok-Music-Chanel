// Step 2 Pure NLE Workspace: Structural Pane Detection + 100% Legacy Clutter Purge + Bottom Timeline
(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const bgImg = new Image();
  bgImg.src = './assets/nle-dark-stage.png';

  window.__nlePickCustomBackdrop = async () => {
    const next = await window.tiktok?.nlePickBg?.();
    if (next && next.customBgPath) {
      bgImg.src = 'file:///' + String(next.customBgPath).replace(/\\/g, '/') + '?t=' + Date.now();
    }
  };

  function installDarkStageCanvasInterceptor() {
    if (CanvasRenderingContext2D.prototype.__nleStagePatched) return;
    CanvasRenderingContext2D.prototype.__nleStagePatched = true;
    const origFillRect = CanvasRenderingContext2D.prototype.fillRect;
    const origArc = CanvasRenderingContext2D.prototype.arc;
    const origFillText = CanvasRenderingContext2D.prototype.fillText;

    const isPortrait = ctx => {
      const c = ctx && ctx.canvas;
      return Boolean(c && c.id !== 'nle-subtrack-canvas' && c.height > c.width * 1.25 && c.width >= 150);
    };

    CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
      const c = this.canvas;
      if (isPortrait(this)) {
        if (x <= 2 && y <= 2 && w >= c.width - 4 && h >= c.height - 4) {
          this.__nleTextDrawn = false;
          if (bgImg.complete && bgImg.naturalWidth > 0) {
            const sc = Math.max(c.width / bgImg.naturalWidth, c.height / bgImg.naturalHeight);
            const dw = bgImg.naturalWidth * sc;
            const dh = bgImg.naturalHeight * sc;
            this.drawImage(bgImg, (c.width - dw) * 0.5, (c.height - dh) * 0.5, dw, dh);
            this.save();
            this.fillStyle = 'rgba(8, 10, 14, 0.36)';
            origFillRect.call(this, 0, 0, c.width, c.height);
            this.restore();
            return;
          }
        }
        if (!this.__nleTextDrawn && h >= 2 && h <= c.height * 0.05 && w >= c.width * 0.22 && y < c.height * 0.68) {
          return;
        }
      }
      return origFillRect.call(this, x, y, w, h);
    };

    CanvasRenderingContext2D.prototype.arc = function (x, y, r, s, e, ccw) {
      if (isPortrait(this) && !this.__nleTextDrawn && r > this.canvas.width * 0.13) return;
      return origArc.call(this, x, y, r, s, e, ccw);
    };

    CanvasRenderingContext2D.prototype.fillText = function (t, x, y, mw) {
      if (isPortrait(this)) this.__nleTextDrawn = true;
      return mw !== undefined ? origFillText.call(this, t, x, y, mw) : origFillText.call(this, t, x, y);
    };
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

  function fmtTimecode(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mm = Math.floor(s / 60);
    const ss = Math.floor(s % 60);
    const cc = Math.floor((s - Math.floor(s)) * 100);
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cc).padStart(2, '0')}`;
  }

  function parseFlexTime(str) {
    const clean = String(str || '').trim().replace(',', '.');
    const m = clean.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    const n = Number(clean);
    return Number.isFinite(n) ? n : 0;
  }

  // Structural Landmark Locator (100% immune to heading text / nested spans!)
  function locateStep2Panes(main) {
    const canvas = main.querySelector('canvas:not(#nle-subtrack-canvas)');
    if (!canvas) return null;

    const allBtns = [...main.querySelectorAll('button')];
    const exportBtn = allBtns.find(b => b.id !== 'nle-primary-export-btn' && /xuất video ngay|^xuất ngay$|danh sách chờ|hàng đợi/i.test((b.textContent || '').trim()));
    const waveAnchor = allBtns.find(b => /nghe đoạn|nghe cả bài|toàn bài|lặp đoạn|lặp lại|nguồn nhạc/i.test((b.textContent || '').trim()));
    if (!exportBtn) return null;

    const grid3 = getLCA(canvas, exportBtn);
    if (!grid3) return null;

    const previewSec = directChild(grid3, canvas);
    const exportSec = directChild(grid3, exportBtn);
    let timelineSec = null;

    if (waveAnchor && grid3.contains(waveAnchor)) {
      timelineSec = directChild(grid3, waveAnchor);
      grid3.setAttribute('data-nle-all4-grid', '1');
    } else if (waveAnchor) {
      const root2 = getLCA(grid3, waveAnchor);
      if (root2) {
        timelineSec = directChild(root2, waveAnchor);
        const upper = directChild(root2, grid3);
        root2.setAttribute('data-nle-step2-root', '1');
        if (upper) upper.setAttribute('data-nle-upper-grid', '1');
      }
    }

    const subsSec = [...grid3.children].find(c => c !== previewSec && c !== exportSec && c !== timelineSec) || null;
    if (!timelineSec || !previewSec || !exportSec) return null;
    return { timelineSec, previewSec, subsSec, exportSec };
  }

  function cleanAndStructurePreviewPane(previewSec, timelineSec, startSec) {
    previewSec.setAttribute('data-nle-pane', 'preview');
    const canvas = previewSec.querySelector('canvas:not(#nle-subtrack-canvas)');

    // Hide old floating "PLAY •" button & old title overlay blocks inside previewSec (keep ONLY canvas + our NLE header/transport)
    for (const b of previewSec.querySelectorAll('button')) {
      if (!b.closest('.nle-pane-hdr, .nle-preview-transport')) {
        b.setAttribute('data-nle-hide-legacy', '1');
      }
    }
    for (const ch of [...previewSec.children]) {
      if (ch.classList.contains('nle-pane-hdr') || ch.classList.contains('nle-preview-transport')) continue;
      if (canvas && (ch === canvas || ch.contains(canvas))) continue;
      ch.setAttribute('data-nle-hide-legacy', '1');
    }

    if (!previewSec.querySelector('.nle-pane-hdr')) {
      const hdr = document.createElement('div');
      hdr.className = 'nle-pane-hdr';
      hdr.innerHTML = `
        <span>Xem trước (9:16) · <span class="nle-pane-hdr-meta" id="nle-prev-tc">1080x1920 · ${fmtTimecode(startSec)}</span></span>
        <div class="nle-subbar-group">
          <button type="button" class="nle-icon-btn" id="nle-bg-pick-btn" title="Đổi ảnh nền khung 9:16">🖼</button>
        </div>
      `;
      hdr.querySelector('#nle-bg-pick-btn')?.addEventListener('click', () => window.__nlePickCustomBackdrop?.());
      previewSec.insertBefore(hdr, previewSec.firstChild);
    } else {
      const tc = previewSec.querySelector('#nle-prev-tc');
      if (tc) tc.textContent = `1080x1920 · ${fmtTimecode(startSec)}`;
    }

    if (!previewSec.querySelector('.nle-preview-transport')) {
      const tr = document.createElement('div');
      tr.className = 'nle-preview-transport';
      tr.innerHTML = `
        <input type="range" class="nle-seek-range" min="0" max="100" value="25" />
        <div class="nle-transport-row">
          <button type="button" class="nle-icon-btn" data-tr="play" title="Phát / Tạm dừng đoạn cắt">▷</button>
          <button type="button" class="nle-icon-btn" data-tr="pause" title="Tạm dừng">⏸</button>
          <button type="button" class="nle-icon-btn" data-tr="full" title="Nghe cả bài">⏮</button>
          <button type="button" class="nle-icon-btn" data-tr="suggest" title="Nhảy tới điệp khúc gợi ý">⏭</button>
          <button type="button" class="nle-icon-btn" data-tr="loop" title="Phát lặp lại">🔁</button>
          <span class="nle-timecode-readout">${fmtTimecode(startSec)} / 03:45.10</span>
        </div>
      `;
      tr.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        const m = b.dataset.tr;
        const tlBtns = [...timelineSec.querySelectorAll('button')];
        if (m === 'play' || m === 'pause') tlBtns.find(x => /nghe đoạn|tạm dừng|dừng/i.test(x.textContent || ''))?.click();
        else if (m === 'full') tlBtns.find(x => /cả bài|toàn bài/i.test(x.textContent || ''))?.click();
        else if (m === 'suggest') tlBtns.find(x => /gợi ý|ai chọn/i.test(x.textContent || ''))?.click();
        else if (m === 'loop') tlBtns.find(x => /lặp lại|lặp đoạn/i.test(x.textContent || ''))?.click();
      });
      previewSec.appendChild(tr);
    }
  }

  function cleanAndStructureSubtitlesPane(subsSec, st) {
    if (!subsSec) return [];
    subsSec.setAttribute('data-nle-pane', 'subtitles');

    // Harvest display title & artist before hiding legacy metadata boxes
    const allInps = [...subsSec.querySelectorAll('input[type="text"], input:not([type])')];
    if (allInps.length >= 2 && allInps[0].value && !allInps[0].closest('[data-nle-lyric-row="1"]')) {
      const tVal = allInps[0].value.trim();
      const aVal = allInps[1].value.trim();
      if (tVal && tVal.length < 70) st.projectTitle = aVal ? `${tVal} - ${aVal}` : tVal;
    }

    if (!subsSec.querySelector('.nle-pane-hdr')) {
      const sh = document.createElement('div');
      sh.className = 'nle-pane-hdr';
      sh.innerHTML = `
        <span>Biên tập phụ đề song ngữ (Bilingual Subtitles)</span>
        <button type="button" class="nle-nudge-btn" id="nle-toggle-style-tools" title="Mở nhanh Kiểu chữ, Đổi tên bài & Nguồn lời khác">⚙ Kiểu chữ & Lời</button>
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
        <button type="button" class="nle-btn-flat" data-sact="add">+ Thêm dòng</button>
        <button type="button" class="nle-btn-flat" data-sact="align">🪄 Tự động khớp AI</button>
        <button type="button" class="nle-btn-flat" data-sact="trans">文A Dịch Việt</button>
        <button type="button" class="nle-btn-flat" data-sact="sync">⇄ Đồng bộ nhịp</button>
        <input type="search" id="nle-sub-search" placeholder="🔍 Tìm câu..." />
      `;
      tb.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        const act = b.dataset.sact;
        const nativeBtns = [...subsSec.querySelectorAll('button')].filter(x => !x.closest('#nle-sub-toolbar, .nle-pane-hdr, .nle-cell-ctrls'));
        if (act === 'add') nativeBtns.find(x => /thêm câu|thêm dòng/i.test(x.textContent || ''))?.click();
        else if (act === 'align' || act === 'sync') nativeBtns.find(x => /tự khớp/i.test(x.textContent || ''))?.click();
        else if (act === 'trans') {
          const dBtn = nativeBtns.find(x => /dịch/i.test(x.textContent || ''));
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

    // Locate every subtitle row via its `-0,2s` / `-0.1s` nudge button and convert to clean 1-tier NLE row!
    let listContainer = null;
    for (const b of subsSec.querySelectorAll('button')) {
      if (b.closest('#nle-sub-toolbar, .nle-pane-hdr, .nle-cell-ctrls')) continue;
      const lbl = (b.textContent || '').trim();
      if (/^-[0.,][12]s$/i.test(lbl)) {
        // Walk up to the row card holding both the buttons bar and the 2 text inputs
        let row = b.parentElement;
        while (row && row !== subsSec && row.querySelectorAll('input, textarea').length < 1) {
          row = row.parentElement;
        }
        if (!row || row === subsSec) continue;
        row.setAttribute('data-nle-lyric-row', '1');
        listContainer = row.parentElement;
        listContainer?.setAttribute('data-nle-sub-list', '1');

        const rowBtns = [...row.querySelectorAll('button')].filter(x => !x.closest('.nle-cell-ctrls'));
        const minusBtn = b;
        const plusBtn = rowBtns.find(x => /^\+[0.,][12]s$/i.test((x.textContent || '').trim()));
        const timeBtn = rowBtns.find(x => /^\d{1,2}:\d{2}/.test((x.textContent || '').trim()));
        const markBtn = rowBtns.find(x => /chốt mốc|gán mốc/i.test(x.textContent || ''));
        const splitBtn = rowBtns.find(x => /tách/i.test(x.textContent || ''));
        const mergeBtn = rowBtns.find(x => /gộp/i.test(x.textContent || ''));
        const delBtn = rowBtns.find(x => /xóa|xoá/i.test(x.textContent || ''));

        const inps = [...row.querySelectorAll('input[type="text"], input:not([type]), textarea')];
        if (inps[0]) inps[0].setAttribute('data-nle-line-role', 'orig');
        if (inps[1]) inps[1].setAttribute('data-nle-line-role', 'trans');
        if (inps[0] && inps[0].parentElement && inps[0].parentElement !== row) {
          inps[0].parentElement.classList.add('nle-cell-lines');
        }

        // Hide the legacy 7-button top bar inside this row!
        if (minusBtn.parentElement && minusBtn.parentElement !== row) {
          minusBtn.parentElement.setAttribute('data-nle-hide-legacy', '1');
        }

        const rawTc = (timeBtn?.textContent || '0:00').trim();
        const secVal = parseFlexTime(rawTc);
        row.dataset.nleTimeSec = String(secVal);

        let tcSpan = row.querySelector('.nle-cell-tc');
        if (!tcSpan) {
          tcSpan = document.createElement('span');
          tcSpan.className = 'nle-cell-tc';
          tcSpan.title = 'Bấm để nghe từ câu này';
          tcSpan.addEventListener('click', () => timeBtn?.click());
          row.insertBefore(tcSpan, row.firstChild);
        }
        tcSpan.textContent = fmtTimecode(secVal);

        if (!row.querySelector('.nle-cell-ctrls')) {
          const ctrls = document.createElement('div');
          ctrls.className = 'nle-cell-ctrls';
          ctrls.innerHTML = `
            <button type="button" class="nle-nudge-btn" data-ract="minus">-0.1s</button>
            <button type="button" class="nle-nudge-btn" data-ract="plus">+0.1s</button>
            <button type="button" class="nle-nudge-btn" data-ract="edit" title="Tùy chọn dòng">✎</button>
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
            if (ract === 'minus') minusBtn?.click();
            else if (ract === 'plus') plusBtn?.click();
            else if (ract === 'edit') pop?.classList.toggle('nle-hidden');
            else {
              pop?.classList.add('nle-hidden');
              if (ract === 'mark') markBtn?.click();
              else if (ract === 'split') splitBtn?.click();
              else if (ract === 'merge') mergeBtn?.click();
              else if (ract === 'del') delBtn?.click();
            }
          });
          document.addEventListener('click', () => pop?.classList.add('nle-hidden'));
          row.appendChild(ctrls);
        }
      }
    }

    // Hide all legacy metadata/drawer blocks above the subtitle list unless user toggled `⚙ Kiểu chữ & Lời`
    if (listContainer) {
      let topListBranch = directChild(subsSec, listContainer) || listContainer;
      for (const ch of [...subsSec.children]) {
        if (ch.classList.contains('nle-pane-hdr') || ch.id === 'nle-sub-toolbar' || ch === topListBranch) continue;
        if (st.showLegacyTools) ch.removeAttribute('data-nle-hide-legacy');
        else ch.setAttribute('data-nle-hide-legacy', '1');
      }
    }

    const model = [];
    for (const r of subsSec.querySelectorAll('[data-nle-lyric-row="1"]')) {
      const origInp = r.querySelector('input[data-nle-line-role="orig"]') || r.querySelector('input');
      model.push({ row: r, time: Number(r.dataset.nleTimeSec || 0), text: origInp?.value || '' });
    }
    return model;
  }

  function cleanAndStructureInspectorPane(exportSec, st, clipDur) {
    exportSec.setAttribute('data-nle-pane', 'inspector');

    const nativeExportBtn = [...exportSec.querySelectorAll('button')].find(
      b => b.id !== 'nle-primary-export-btn' && /xuất video ngay|^xuất ngay$/i.test((b.textContent || '').trim())
    );
    const nativeQueueBtn = [...exportSec.querySelectorAll('button')].find(
      b => /danh sách chờ|hàng đợi/i.test((b.textContent || '').trim())
    );

    // Hide ALL legacy children inside exportSec (old description box, drawers, duplicate buttons)
    for (const ch of [...exportSec.children]) {
      if (ch.classList.contains('nle-pane-hdr') || ch.id === 'nle-spec-form' || ch.classList.contains('nle-export-cta-box')) continue;
      ch.setAttribute('data-nle-hide-legacy', '1');
    }

    if (!exportSec.querySelector('.nle-pane-hdr')) {
      const eh = document.createElement('div');
      eh.className = 'nle-pane-hdr';
      eh.innerHTML = `
        <span>Cấu hình & Xuất video</span>
        <button type="button" class="nle-nudge-btn" id="nle-add-queue-proxy" title="Thêm bài này vào danh sách chờ xuất hàng loạt">+ Hàng đợi</button>
      `;
      eh.querySelector('#nle-add-queue-proxy')?.addEventListener('click', () => nativeQueueBtn?.click());
      exportSec.insertBefore(eh, exportSec.firstChild);
    }

    if (!document.getElementById('nle-spec-form')) {
      const form = document.createElement('div');
      form.id = 'nle-spec-form';
      const p = st.prefs;
      form.innerHTML = `
        <div class="nle-form-row">
          <span class="nle-form-lbl">Tên video:</span>
          <input type="text" class="nle-form-ctrl" id="nle-f-title" value="${st.projectTitle} - Tiktok Music" />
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
          <input type="text" class="nle-form-ctrl" id="nle-f-outdir" readonly title="Bấm để chọn thư mục lưu video" value="${p.outputDir}" />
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
        <button type="button" id="nle-primary-export-btn">Xuất video →</button>
        <div class="nle-export-eta" id="nle-export-eta">Sẵn sàng xuất · Ước tính xử lý ~${Math.max(4, Math.round(clipDur * 0.26))} giây</div>
      `;
      cta.querySelector('#nle-primary-export-btn')?.addEventListener('click', () => nativeExportBtn?.click());
      exportSec.appendChild(form);
      exportSec.appendChild(cta);
    } else {
      const tInp = document.getElementById('nle-f-title');
      if (tInp && document.activeElement !== tInp) tInp.value = `${st.projectTitle} - Tiktok Music`;
      const dEl = document.getElementById('nle-f-dur');
      if (dEl) dEl.textContent = `${clipDur.toFixed(2)} giây`;
    }
  }

  function cleanAndStructureBottomTimeline(timelineSec, subsModel, startSec, endSec) {
    timelineSec.setAttribute('data-nle-timeline-dock', '1');

    // Locate the actual WaveSurfer element so we keep ONLY the waveform + ruler and hide the old header & 8-button row!
    let waveBranch = null;
    for (const ch of [...timelineSec.children]) {
      if (ch.classList.contains('nle-timeline-toprow') || ch.id === 'nle-subtrack-canvas') continue;
      const hasManyButtons = ch.querySelectorAll('button').length >= 3;
      const hasHeading = Boolean(ch.querySelector('h1, h2, h3, h4')) || /bắt đầu[\s\S]*kết thúc/i.test(ch.textContent || '');
      if (hasManyButtons || hasHeading) {
        ch.setAttribute('data-nle-hide-legacy', '1');
      } else if (!waveBranch) {
        waveBranch = ch;
      }
    }

    if (!timelineSec.querySelector('.nle-timeline-toprow')) {
      const topRow = document.createElement('div');
      topRow.className = 'nle-timeline-toprow';
      topRow.innerHTML = `
        <span class="nle-timeline-title">Dòng thời gian & Cắt điệp khúc (Timeline)</span>
        <div class="nle-subbar-group">
          <button type="button" class="nle-nudge-btn" data-tl="suggest">⚡ Đoạn gợi ý</button>
          <button type="button" class="nle-nudge-btn" data-tl="src">Đổi nguồn nhạc</button>
          <button type="button" class="nle-nudge-btn" data-tl="zout">−</button>
          <button type="button" class="nle-nudge-btn" data-tl="zin">+</button>
        </div>
      `;
      topRow.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        const allTlBtns = [...timelineSec.querySelectorAll('button')].filter(x => !x.closest('.nle-timeline-toprow'));
        if (b.dataset.tl === 'suggest') allTlBtns.find(x => /gợi ý|ai chọn/i.test(x.textContent || ''))?.click();
        else if (b.dataset.tl === 'src') allTlBtns.find(x => /nguồn nhạc|bản thu/i.test(x.textContent || ''))?.click();
      });
      timelineSec.insertBefore(topRow, timelineSec.firstChild);
    }

    let trackCanvas = document.getElementById('nle-subtrack-canvas');
    if (!trackCanvas) {
      trackCanvas = document.createElement('canvas');
      trackCanvas.id = 'nle-subtrack-canvas';
      trackCanvas.addEventListener('click', ev => {
        const r = trackCanvas.getBoundingClientRect();
        const x = ev.clientX - r.left;
        const hit = (trackCanvas.__nleHitBoxes || []).find(hb => x >= hb.x0 && x <= hb.x1);
        if (hit && hit.item?.row) {
          hit.item.row.scrollIntoView({ block: 'center', behavior: 'smooth' });
          for (const el of document.querySelectorAll('[data-nle-lyric-row="1"]')) el.classList.remove('is-playing-line');
          hit.item.row.classList.add('is-playing-line');
          hit.item.row.querySelector('.nle-cell-tc')?.click();
        }
      });
      timelineSec.appendChild(trackCanvas);
    }

    // Paint CapCut-style Subtitle Blocks underneath the waveform
    const dpr = window.devicePixelRatio || 1;
    const rect = trackCanvas.getBoundingClientRect();
    if (rect.width >= 100) {
      const w = Math.round(rect.width * dpr);
      const h = Math.round(26 * dpr);
      if (trackCanvas.width !== w || trackCanvas.height !== h) {
        trackCanvas.width = w;
        trackCanvas.height = h;
      }
      const ctx = trackCanvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#121215';
      ctx.fillRect(0, 0, rect.width, 26);

      const span = Math.max(5, endSec - startSec);
      const visible = subsModel.filter(x => x.time >= startSec - 1.5 && x.time <= endSec + 1.5);
      const list = visible.length > 0 ? visible : subsModel.slice(0, 8);
      const trackLeft = rect.width * 0.48;
      const trackWidth = rect.width * 0.38;
      trackCanvas.__nleHitBoxes = [];

      list.forEach((cur, i) => {
        const nextT = i + 1 < list.length ? list[i + 1].time : endSec;
        const r0 = Math.max(0, Math.min(1, (cur.time - startSec) / span));
        const r1 = Math.max(r0 + 0.08, Math.min(1, (nextT - startSec) / span));
        const bx = trackLeft + r0 * trackWidth;
        const bw = Math.max(38, (r1 - r0) * trackWidth - 2);

        ctx.fillStyle = '#202228';
        ctx.strokeStyle = '#363944';
        ctx.fillRect(bx, 3, bw, 20);
        ctx.strokeRect(bx + 0.5, 3.5, bw - 1, 19);

        ctx.save();
        ctx.beginPath();
        ctx.rect(bx + 4, 3, Math.max(0, bw - 8), 20);
        ctx.clip();
        ctx.fillStyle = '#d1d5db';
        ctx.font = '10.5px Inter, Segoe UI, sans-serif';
        ctx.fillText(String(cur.text || `Câu ${i + 1}`).trim().slice(0, 16), bx + 5, 16.5);
        ctx.restore();
        trackCanvas.__nleHitBoxes.push({ x0: bx, x1: bx + bw, item: cur });
      });

      ctx.fillStyle = '#ef4444';
      ctx.fillRect(trackLeft - 1, 0, 2, 26);
    }
  }

  function enhanceStep2Workspace() {
    const st = window.__NLE_STATE__;
    if (!st || st.step !== 1) return;
    const main = document.querySelector('main');
    if (!main) return;

    const panes = locateStep2Panes(main);
    if (!panes) return;
    const { timelineSec, previewSec, subsSec, exportSec } = panes;

    const nums = (timelineSec.textContent || '').match(/\b\d{1,2}:\d{2}(?:\.\d)?\b/g) || [];
    const startSec = nums[0] ? parseFlexTime(nums[0]) : 48.25;
    const endSec = nums[1] ? parseFlexTime(nums[1]) : startSec + 28.4;
    const clipDur = Math.max(1, endSec - startSec);
    st.clipRangeText = `[${fmtTimecode(startSec)} - ${fmtTimecode(endSec)}] | ${clipDur.toFixed(2)}s`;

    cleanAndStructurePreviewPane(previewSec, timelineSec, startSec);
    const subsModel = cleanAndStructureSubtitlesPane(subsSec, st);
    cleanAndStructureInspectorPane(exportSec, st, clipDur);
    cleanAndStructureBottomTimeline(timelineSec, subsModel, startSec, endSec);
  }

  installDarkStageCanvasInterceptor();
  window.__nleEnhanceStep2 = enhanceStep2Workspace;
  setInterval(enhanceStep2Workspace, 250);
})();
