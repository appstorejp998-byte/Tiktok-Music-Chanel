const { app, dialog } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const { compareSemver, expandCandidateUrls, fetchOtaBundle } = require('./ota/ota_network.cjs');
const { unpackBundleToSlot } = require('./ota/ota_storage.cjs');

function createOtaUpdater({ bundledAppDir, bundledStudioDir, onHotReload }) {
  const slotsRoot = () => path.join(app.getPath('userData'), 'hotpatch_slots');
  const ptrFile = () => path.join(app.getPath('userData'), 'hotpatch-active.json');
  const cfgFile = () => path.join(app.getPath('userData'), 'update-channel.json');
  const baseApp = global.__TIKTOK_BUNDLED_APP_DIR__ || bundledAppDir;
  let bundledVer = '1.0.0', cached = null;
  try { bundledVer = JSON.parse(fs.readFileSync(path.join(baseApp, 'package.json'), 'utf8')).version || '1.0.0'; } catch {}

  const clearActivePointer = () => { try { fs.rmSync(ptrFile(), { force: true }); } catch {} };
  function readUrls() {
    const u = [];
    try { if (fs.existsSync(cfgFile())) { const c = JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); if (c?.updateUrl) u.push(c.updateUrl); } } catch {}
    try { const p = path.join(baseApp, 'update-config.json'); if (fs.existsSync(p)) { const c = JSON.parse(fs.readFileSync(p, 'utf8')); u.push(c.driveUrl, c.updateUrl, c.githubRepo); } } catch {}
    return [...new Set(u.map(x => String(x || '').trim()).filter(Boolean))];
  }
  function getActiveState() {
    if (app.isPackaged && fs.existsSync(ptrFile())) {
      try {
        const p = JSON.parse(fs.readFileSync(ptrFile(), 'utf8')), sd = path.join(slotsRoot(), String(p.slot || ''));
        if (p?.version && compareSemver(p.version, bundledVer) > 0 && fs.existsSync(path.join(sd, 'app', 'renderer.js')) && fs.existsSync(path.join(sd, 'studio', 'tiktok_ai.py')))
          return { isHotpatched: true, activeVersion: p.version, bundledVersion: bundledVer, notes: p.notes || '', activeAppDir: path.join(sd, 'app'), activeStudioDir: path.join(sd, 'studio') };
        clearActivePointer();
      } catch { clearActivePointer(); }
    }
    return { isHotpatched: false, activeVersion: bundledVer, bundledVersion: bundledVer, notes: '', activeAppDir: baseApp, activeStudioDir: bundledStudioDir };
  }
  async function checkOnline(override = '') {
    const st = getActiveState(), srcs = override ? [override] : readUrls();
    if (!srcs.length) return { configured: false, hasUpdate: false, currentVersion: st.activeVersion, bundledVersion: bundledVer };
    let errMsg = '';
    for (const s of srcs) for (const u of expandCandidateUrls(s)) {
      try {
        const { bundle, sizeKB } = await fetchOtaBundle(u); cached = bundle;
        return { configured: true, hasUpdate: compareSemver(bundle.version, st.activeVersion) > 0, currentVersion: st.activeVersion, latestVersion: bundle.version, notes: bundle.notes || '', sizeKB, isHotpatched: st.isHotpatched, updateUrl: srcs[0] };
      } catch (e) { errMsg = e?.message || String(e); }
    }
    throw new Error(errMsg || 'Không kết nối được kênh cập nhật.');
  }
  const hotReload = getWin => setTimeout(async () => { const w = getWin?.(); if (onHotReload) await onHotReload(w); else if (w && !w.isDestroyed()) await w.loadFile(path.join(getActiveState().activeAppDir, 'index.html')); }, 100);
  const doInstall = b => unpackBundleToSlot({ bundle: b, slotsRoot: slotsRoot(), pointerFile: ptrFile(), baseAppDir: baseApp, baseStudioDir: [process.resourcesPath ? path.join(process.resourcesPath, 'Tiktok Studio files') : '', bundledStudioDir].filter(Boolean).find(d => fs.existsSync(path.join(d, 'tiktok_ai.py'))) || bundledStudioDir });

  function registerHandlers(handle, getWin) {
    handle('get-update-info', () => { const st = getActiveState(), u = readUrls(); return { currentVersion: st.activeVersion, bundledVersion: bundledVer, isHotpatched: st.isHotpatched, notes: st.notes, configured: u.length > 0, updateUrl: u[0] || '' }; });
    handle('save-update-url', raw => { const c = String(raw || '').trim(); if (c && !expandCandidateUrls(c).length) throw new Error('Đường dẫn chưa hợp lệ.'); fs.writeFileSync(cfgFile(), JSON.stringify({ updateUrl: c }), 'utf8'); cached = null; return { ok: true, updateUrl: c }; });
    handle('check-for-updates', async (u = '') => await checkOnline(u));
    handle('apply-online-update', async () => { if (!cached) await checkOnline(); const v = doInstall(cached); hotReload(getWin); return { ok: true, version: v }; });
    handle('apply-file-update', async () => {
      const r = await dialog.showOpenDialog(getWin(), { filters: [{ name: 'OTA JSON', extensions: ['json', 'ttupdate'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths?.[0]) return { canceled: true };
      const v = doInstall(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))); hotReload(getWin); return { ok: true, version: v };
    });
    handle('reset-hotpatch', () => { clearActivePointer(); hotReload(getWin); return { ok: true }; });
  }
  return { getActiveState, clearActivePointer, getActiveIndexHtmlPath: () => path.join(getActiveState().activeAppDir, 'index.html'), getActivePreloadPath: () => path.join(baseApp, 'preload.cjs'), registerHandlers };
}
module.exports = { createOtaUpdater };
