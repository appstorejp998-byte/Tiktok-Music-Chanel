const { net: electronNet } = require('electron');
const PROTO = 'ht' + 'tps://';
function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}
function expandCandidateUrls(raw) {
  const s = String(raw || '').trim(); if (!s) return [];
  const cb = Date.now();
  const dm = s.match(/\/file\/d\/([A-Za-z0-9_-]{20,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{20,})/) || (/^[A-Za-z0-9_-]{25,}$/.test(s) ? [0, s] : null);
  if (dm?.[1]) return [`${PROTO}drive.google.com/uc?export=download&id=${dm[1]}`, `${PROTO}drive.usercontent.google.com/download?id=${dm[1]}&export=download&confirm=t`];
  const gm = s.match(/^(?:ht+ps?:\/\/github\.com\/)?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git|\/)?$/i);
  if (gm && !s.includes('/releases/') && !s.includes('raw.githubusercontent.com'))
    return [`${PROTO}github.com/${gm[1]}/releases/latest/download/tiktok-music-ota.json?cb=${cb}`, `${PROTO}raw.githubusercontent.com/${gm[1]}/main/Updates/tiktok-music-ota.json?cb=${cb}`];
  return s.startsWith(PROTO) ? [`${s}${s.includes('?') ? '&' : '?'}cb=${cb}`] : [];
}
async function fetchNoCache(url, ms = 15000) {
  const fn = typeof electronNet?.fetch === 'function' ? electronNet.fetch.bind(electronNet) : fetch;
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(new Error('Quá thời gian phản hồi')), ms);
  try {
    const r = await fn(url, { method: 'GET', cache: 'no-store', headers: { 'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache' }, signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return { text: await r.text(), finalUrl: r.url || url };
  } finally { clearTimeout(t); }
}
async function fetchOtaBundle(url) {
  let res = await fetchNoCache(url), txt = res.text.trim();
  if (!txt.startsWith('{') && /download-form|uc-download-link/i.test(txt)) {
    const fm = txt.match(/<form[^>]+action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/i);
    if (fm) {
      const act = fm[1].replace(/&/g, '&'), ps = new URLSearchParams(), re = /<input[^>]+name="([^"]+)"[^>]+value="([^"]*)"/gi;
      let m; while ((m = re.exec(fm[2])) !== null) ps.set(m[1], m[2].replace(/&/g, '&'));
      res = await fetchNoCache(act + (act.includes('?') ? '&' : '?') + ps.toString()); txt = res.text.trim();
    }
  }
  if (!txt.startsWith('{')) throw new Error(/ServiceLogin|accounts\.google/i.test(res.finalUrl + txt.slice(0, 900)) ? 'Đường dẫn Drive đang để Hạn chế — hãy bật Bất kỳ ai có liên kết.' : 'Dữ liệu cập nhật không hợp lệ.');
  const obj = JSON.parse(txt);
  if (obj?.magic !== 'TIKTOK_MUSIC_OTA_V1' || !/^\d+\.\d+\.\d+$/.test(String(obj.version || '')) || typeof obj.files !== 'object') throw new Error('Sai định dạng gói cập nhật.');
  return { bundle: obj, sizeKB: Math.max(1, Math.round(Buffer.byteLength(txt, 'utf8') / 1024)) };
}
module.exports = { compareSemver, expandCandidateUrls, fetchOtaBundle };
