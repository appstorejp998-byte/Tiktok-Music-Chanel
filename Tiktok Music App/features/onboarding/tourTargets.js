export function detectCurrentAppStageIndex() {
  try {
    const btns = document.querySelectorAll('header button, .steps button, main [aria-current="step"]');
    for (const b of btns) {
      if (!b.classList.contains('active') && b.getAttribute('aria-current') !== 'step') continue;
      const txt = (b.textContent || '').trim();
      if (/^3\b|xuất video/i.test(txt)) return 2;
      if (/^2\b|chỉnh sửa/i.test(txt)) return 1;
      if (/^1\b|tìm bài/i.test(txt)) return 0;
    }
    if (document.querySelector('.timeline, .timeline-handle, .waveform')) return 1;
  } catch {}
  return 0;
}

export function isVisibleRect(r) {
  return Boolean(r && r.width > 12 && r.height > 12 && r.bottom > 0 && r.top < window.innerHeight);
}

export function findHeaderSearchInput() {
  const candidates = document.querySelectorAll(
    'input[placeholder*="Tìm"], input[placeholder*="link"], input[type="search"], header input, .topbar input, nav input'
  );
  for (const inp of candidates) {
    if (inp.closest('.help-tour-card, .tour-portal-root, dialog')) continue;
    if (isVisibleRect(inp.getBoundingClientRect())) return inp;
  }
  return null;
}

export function findButtonByLabel(pattern) {
  for (const b of document.querySelectorAll('button')) {
    if (b.closest('.help-tour-card, .tour-portal-root, dialog')) continue;
    const label = ((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.title || '')).trim();
    if (pattern.test(label) && isVisibleRect(b.getBoundingClientRect())) return b;
  }
  return null;
}

export function findSectionByHeadingText(pattern, maxWidthRatio = 0.99) {
  const nodes = document.querySelectorAll('h1, h2, h3, h4, b, strong, summary, label, span, div');
  for (const node of nodes) {
    if (node.closest('.help-tour-card, .tour-portal-root, dialog')) continue;
    if (node.children.length > 2) continue;
    const t = (node.textContent || '').trim();
    if (!t || t.length > 65 || !pattern.test(t)) continue;
    let cur = node.parentElement;
    let best = null;
    while (cur && cur.tagName !== 'MAIN' && cur !== document.body) {
      const r = cur.getBoundingClientRect();
      if (r.width >= 150 && r.height >= 52 && r.width <= window.innerWidth * maxWidthRatio && r.height <= window.innerHeight * 1.45) {
        best = cur;
        if (/section|aside|article|form/i.test(cur.tagName) || /panel|card|box|col|timeline|preview|lyric|export|chart|discover|result/i.test(cur.className || '')) {
          break;
        }
      }
      cur = cur.parentElement;
    }
    if (best && isVisibleRect(best.getBoundingClientRect())) return best;
  }
  return null;
}

function findLeft916PreviewPanel() {
  const W = window.innerWidth;
  // 1. Explicit class / canvas / phone frame inside left column of Step 2 Editor
  const explicit = document.querySelectorAll(
    'main .phone-preview, main .phone-frame, main .tiktok-preview, main .preview-panel, main .preview-card, main .preview-column, main .preview-box, main [class*="phone"], main [class*="preview"], main canvas'
  );
  let bestExplicit = null;
  let bestArea = 0;
  for (const node of explicit) {
    if (node.closest('.help-tour-card, .tour-portal-root, dialog')) continue;
    const card = node.tagName === 'CANVAS' ? (node.closest('section, aside, article, .panel, .card, div') || node) : node;
    const r = card.getBoundingClientRect();
    if (!isVisibleRect(r)) continue;
    if (r.left < W * 0.24 && r.width >= 140 && r.width <= W * 0.36 && r.height >= 220) {
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        bestExplicit = card;
      }
    }
  }
  if (bestExplicit) return bestExplicit;

  // 2. Geometry-guaranteed Left Column 9:16 card below the top Timeline
  let bestGeo = null;
  let bestGeoArea = 0;
  for (const el of document.querySelectorAll('main section, main aside, main article, main div')) {
    if (el.closest('.help-tour-card, .tour-portal-root, dialog')) continue;
    const r = el.getBoundingClientRect();
    if (!isVisibleRect(r)) continue;
    if (r.top >= 95 && r.left < W * 0.20 && r.width >= 140 && r.width <= W * 0.38 && r.height >= 180) {
      const area = r.width * r.height;
      if (area > bestGeoArea) {
        bestGeoArea = area;
        bestGeo = el;
      }
    }
  }
  return bestGeo;
}

export function resolveTargetElement(targetKey) {
  if (!targetKey) return null;

  if (targetKey === 'search') {
    const inp = findHeaderSearchInput();
    if (!inp) return null;
    const box = inp.closest('form, .search-box, .search, .search-bar, .search-wrap') || inp;
    return isVisibleRect(box.getBoundingClientRect()) ? box : inp;
  }

  if (targetKey === 'local_open') {
    return findButtonByLabel(/mở tệp nhạc/i);
  }

  if (targetKey === 'settings_btn') {
    const sBtn = document.querySelector('.settings-button');
    if (sBtn && isVisibleRect(sBtn.getBoundingClientRect())) return sBtn;
    return findButtonByLabel(/cài đặt/i);
  }

  if (targetKey === 'discovery') {
    const grid = document.querySelector('.discovery-grid, .discovery-panel, .charts');
    if (grid && isVisibleRect(grid.getBoundingClientRect())) return grid;
    return findSectionByHeadingText(/^itunes$|^spotify$|^billboard$|thịnh hành|bảng xếp hạng/i, 0.99) ||
      document.querySelector('main section, main > div');
  }

  if (targetKey === 'timeline') {
    const tl = document.querySelector('.timeline-selection, .timeline-handle')?.closest('section, .panel, .card, .timeline')?.parentElement ||
      document.querySelector('.timeline, .waveform')?.closest('section, .panel, .card, div');
    if (tl && isVisibleRect(tl.getBoundingClientRect())) return tl;
    return document.querySelector('[data-nle-timeline-dock="1"]') || findSectionByHeadingText(/^(?:chọn đoạn|cắt đoạn nhạc|dòng thời gian)/i, 0.99);
  }

  if (targetKey === 'subtitles') {
    return findSectionByHeadingText(/^phụ đề$|công cụ phụ đề|^lời gốc$/i, 0.78);
  }

  if (targetKey === 'preview') {
    return findLeft916PreviewPanel();
  }

  if (targetKey === 'export_box') {
    return findSectionByHeadingText(/^dựng video$|mô tả tiktok|lời đăng|thẻ xu hướng/i, 0.55) ||
      findButtonByLabel(/^xuất(?: video)? ngay$|hàng đợi|danh sách chờ/i)?.closest('aside, section, .panel, .card, div');
  }

  if (targetKey === 'publish_panel') {
    const results = document.querySelector('#nle-step3-hub .nle-hub-col:nth-child(2)');
    if (results && isVisibleRect(results.getBoundingClientRect())) return results;
    // On Step 3 (`3 - Xuất video`), spotlight the primary Step 3 export/output panel
    const step3Panel = findSectionByHeadingText(/đã xuất|kết quả|xuất video|danh sách chờ|tệp xuất|mp4|mở thư mục/i, 0.96);
    if (step3Panel) return step3Panel;
    for (const el of document.querySelectorAll('main section, main .panel, main .card, main article, main > div')) {
      const r = el.getBoundingClientRect();
      if (isVisibleRect(r) && r.width >= 260 && r.height >= 100) return el;
    }
    return findSectionByHeadingText(/^dựng video$/i, 0.55);
  }

  return null;
}
