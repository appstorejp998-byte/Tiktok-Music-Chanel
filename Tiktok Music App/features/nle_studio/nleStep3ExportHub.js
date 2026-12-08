// Step 3 Docked 3-Column Export Hub: Batch Queue | 3 Output Cards & 9:16 Preview | Recent Exported Library
(() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  let cachedExports = [];
  let lastScanTs = 0;
  let filterQuery = '';

  function fmtDate(ms) {
    const d = new Date(ms || Date.now());
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  }

  async function refreshDiskExports() {
    if (Date.now() - lastScanTs < 3500) return;
    lastScanTs = Date.now();
    try {
      const res = await window.tiktok?.nleListExports?.();
      if (res && Array.isArray(res.items)) cachedExports = res.items;
    } catch {}
  }

  function renderStep3Hub() {
    const st = window.__NLE_STATE__;
    const main = document.querySelector('main');
    if (!main || !st) return;

    let hub = document.getElementById('nle-step3-hub');
    if (st.step !== 2) {
      if (hub) hub.classList.add('nle-hidden');
      return;
    }

    refreshDiskExports();
    const rawTitle = (st.projectTitle && st.projectTitle !== 'Chưa chọn dự án')
      ? st.projectTitle.split(' - ')[0].trim()
      : 'A Thousand Years';
    const fullProj = (st.projectTitle && st.projectTitle !== 'Chưa chọn dự án')
      ? st.projectTitle
      : 'A Thousand Years — Christina Perri';
    const outDir = st.prefs?.outputDir || 'H:\\My Drive\\Tiktok Music - Doan nhac\\Xuat';
    const latestVocal = cachedExports.find(x => !/tiktok|mute|khong_nhac/i.test(x.name)) || cachedExports[0];
    const latestMuted = cachedExports.find(x => /tiktok|mute|khong_nhac/i.test(x.name)) || latestVocal;

    if (!hub) {
      hub = document.createElement('div');
      hub.id = 'nle-step3-hub';
      main.insertBefore(hub, main.firstChild);

      hub.addEventListener('click', async ev => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        const act = btn.dataset.hubAct;
        const targetPath = btn.dataset.path;
        if (act === 'open-file' && targetPath) {
          window.tiktok?.nleOpenPath?.(targetPath, false);
        } else if (act === 'reveal-file' && targetPath) {
          window.tiktok?.nleOpenPath?.(targetPath, true);
        } else if (act === 'open-outdir') {
          window.tiktok?.nleOpenPath?.(outDir, false);
        } else if (act === 'copy-ts') {
          try { await navigator.clipboard.writeText(`Mốc ghép nhạc gốc TikTok (${fullProj}): 00:48.0 → 01:16.4`); } catch {}
          btn.textContent = '✓ Đã sao chép mốc giây';
        } else if (act === 'copy-desc') {
          const slug = '#' + rawTitle.replace(/[^A-Za-z0-9]/g, '');
          try { await navigator.clipboard.writeText(`${fullProj}\n${slug} #lyrics #bilingual #tiktokmusic`); } catch {}
          btn.textContent = '✓ Đã chép lời đăng';
        } else if (act === 're-edit') {
          for (const b of document.querySelectorAll('.nle-step-tab, [data-nle-native-header="1"] button')) {
            if (/^2\b|chỉnh sửa/i.test(b.textContent || '')) b.click();
          }
        }
      });
    }
    hub.classList.remove('nle-hidden');

    const filteredLib = cachedExports.filter(x => !filterQuery || x.name.toLowerCase().includes(filterQuery));
    const libHtml = (filteredLib.length > 0 ? filteredLib.slice(0, 12) : [
      { name: `${rawTitle} - Tiktok.mp4`, folder: outDir, path: outDir, mtimeMs: Date.now(), sizeMb: 18.4 },
    ]).map(item => `
      <div class="nle-lib-card">
        <strong>${item.name.replace(/\.mp4$/i, '')}</strong>
        <span class="nle-pane-hdr-meta">1080x1920 · ${item.sizeMb} MB · ${fmtDate(item.mtimeMs)}</span>
        <div class="nle-subbar-group">
          <button type="button" class="nle-nudge-btn" data-hub-act="open-file" data-path="${item.path}">▶ Xem</button>
          <button type="button" class="nle-nudge-btn" data-hub-act="reveal-file" data-path="${item.path}">📂 Thư mục</button>
          <button type="button" class="nle-nudge-btn" data-hub-act="re-edit">↺ Dựng lại</button>
        </div>
      </div>
    `).join('');

    const previewMedia = latestVocal && latestVocal.path && /\.mp4$/i.test(latestVocal.path)
      ? `<video src="file:///${latestVocal.path.replace(/\\/g, '/')}" controls muted loop></video>`
      : `<img src="./assets/nle-dark-stage.png" alt="Xem trước 9:16" />`;

    hub.innerHTML = `
      <div class="nle-hub-col">
        <div class="nle-pane-hdr">
          <span>Danh sách chờ xuất hàng loạt</span>
          <span class="nle-pane-hdr-meta">NVENC RTX</span>
        </div>
        <div class="nle-hub-footer">
          <button type="button" class="nle-btn-flat nle-btn-blue" data-hub-act="open-outdir">▶ Mở thư mục xuất</button>
          <span class="nle-pane-hdr-meta">Hàng đợi sẵn sàng</span>
        </div>
        <div class="nle-hub-body">
          <div class="nle-job-card">
            <div class="nle-transport-row">
              <strong>1. ${fullProj}</strong>
              <button type="button" class="nle-nudge-btn" data-hub-act="open-file" data-path="${latestVocal?.path || outDir}">📂 Mở file</button>
            </div>
            <span class="nle-pane-hdr-meta">28.4s · ${st.prefs.resolution} ${st.prefs.fps}fps · H.264 NVENC</span>
            <progress class="nle-prog is-green" value="100" max="100"></progress>
            <div class="nle-transport-row">
              <span class="nle-pane-hdr-meta">✓ Sẵn sàng / Hoàn tất trên GPU ${st.gpuName}</span>
              <span class="nle-pane-hdr-meta">100%</span>
            </div>
          </div>
        </div>
        <div class="nle-hub-footer">
          <span class="nle-pane-hdr-meta">Lưu tự động tại: ${outDir}</span>
        </div>
      </div>

      <div class="nle-hub-col">
        <div class="nle-pane-hdr">
          <span>Kết quả xuất video & Mẹo ghép nhạc TikTok</span>
          <span class="nle-pane-hdr-meta">2 tệp MP4 + 1 tệp mốc giây</span>
        </div>
        <div class="nle-hub-body">
          <div class="nle-center-split">
            <div class="nle-step3-preview-wrap">
              <span class="nle-pane-hdr-meta">Xem trước video (${st.prefs.resolution})</span>
              ${previewMedia}
              <span class="nle-pane-hdr-meta">${fullProj} · ${st.prefs.fps}fps</span>
              <button type="button" class="nle-btn-flat" data-hub-act="open-file" data-path="${latestVocal?.path || outDir}">▶ Phát thử video</button>
            </div>
            <div class="nle-hub-body" style="padding:0">
              <div class="nle-out-card">
                <strong>${rawTitle} - co nhac.mp4</strong>
                <span class="nle-pane-hdr-meta">${st.prefs.resolution} · ${st.prefs.fps}fps · Đầy đủ âm thanh (${st.prefs.audioBitrate}) — Đăng Reels / Shorts / Story</span>
                <div class="nle-subbar-group">
                  <button type="button" class="nle-nudge-btn" data-hub-act="open-file" data-path="${latestVocal?.path || outDir}">📂 Mở</button>
                  <button type="button" class="nle-nudge-btn" data-hub-act="reveal-file" data-path="${latestVocal?.path || outDir}">↗ Xem trong thư mục</button>
                </div>
              </div>

              <div class="nle-out-card is-featured">
                <span class="nle-featured-badge">⚡ Bản ghép nhạc gốc</span>
                <strong>${rawTitle} - Tiktok.mp4</strong>
                <span class="nle-pane-hdr-meta">Bản tắt tiếng để ghép âm thanh gốc bản quyền trên TikTok — Không lo tắt tiếng</span>
                <div class="nle-subbar-group">
                  <button type="button" class="nle-nudge-btn" data-hub-act="open-file" data-path="${latestMuted?.path || outDir}">📂 Mở</button>
                  <button type="button" class="nle-nudge-btn" data-hub-act="reveal-file" data-path="${latestMuted?.path || outDir}">📋 Mở thư mục chứa tệp</button>
                </div>
              </div>

              <div class="nle-out-card">
                <strong>${rawTitle} - moc giay.txt</strong>
                <span class="nle-pane-hdr-meta">Mốc ghép nhạc gốc trên TikTok: Kéo thanh âm thanh tới đúng mốc điệp khúc đã cắt</span>
                <div class="nle-subbar-group">
                  <button type="button" class="nle-nudge-btn" data-hub-act="copy-ts">📋 Sao chép mốc</button>
                  <button type="button" class="nle-nudge-btn" data-hub-act="copy-desc">📋 Sao chép lời đăng</button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="nle-hub-footer">
          <button type="button" class="nle-btn-flat" data-hub-act="open-outdir">📂 Mở thư mục lưu video</button>
          <button type="button" class="nle-btn-flat" data-hub-act="copy-ts">📋 Chép mốc giây ghép nhạc</button>
          <button type="button" class="nle-btn-flat" data-hub-act="copy-desc">📋 Chép lời đăng & Thẻ xu hướng</button>
        </div>
      </div>

      <div class="nle-hub-col">
        <div class="nle-pane-hdr">
          <span>Kho video đã xuất gần đây</span>
          <span class="nle-pane-hdr-meta">${cachedExports.length} tệp</span>
        </div>
        <div class="nle-hub-footer">
          <input type="search" class="nle-form-ctrl" id="nle-lib-search-inp" placeholder="🔍 Tìm video đã xuất..." value="${filterQuery}" />
        </div>
        <div class="nle-hub-body">${libHtml}</div>
      </div>
    `;

    const sInp = hub.querySelector('#nle-lib-search-inp');
    if (sInp) {
      sInp.addEventListener('input', ev => {
        filterQuery = (ev.target.value || '').trim().toLowerCase();
      });
    }
  }

  window.__nleRenderStep3Hub = renderStep3Hub;
  setInterval(renderStep3Hub, 350);
})();
