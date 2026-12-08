const { createHash } = require('node:crypto');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const EXTS = new Set(['.js', '.cjs', '.mjs', '.html', '.css', '.json', '.py', '.png', '.webp', '.svg', '.ico', '.mp3', '.wav', '.txt', '.md']);
const SKIP = new Set(['node_modules', 'runtime', 'dist', '__pycache__', '.git']);

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  let names = []; try { names = fs.readdirSync(src); } catch { return; }
  for (const n of names) {
    if (n.startsWith('_backup_') || SKIP.has(n)) continue;
    const sp = path.join(src, n), dp = path.join(dst, n);
    let st; try { st = fs.statSync(sp); } catch { continue; }
    if (st.isDirectory()) copyTree(sp, dp);
    else if (EXTS.has(path.extname(n).toLowerCase())) { try { fs.writeFileSync(dp, fs.readFileSync(sp)); } catch {} }
  }
}
function unpackBundleToSlot({ bundle, slotsRoot, pointerFile, baseAppDir, baseStudioDir }) {
  fs.mkdirSync(slotsRoot, { recursive: true });
  let slot = 'v' + bundle.version, slotDir = path.join(slotsRoot, slot);
  if (fs.existsSync(slotDir)) { slot = `v${bundle.version}_${Date.now()}`; slotDir = path.join(slotsRoot, slot); }
  copyTree(baseAppDir, path.join(slotDir, 'app'));
  copyTree(baseStudioDir, path.join(slotDir, 'studio'));
  for (const [rk, ent] of Object.entries(bundle.files)) {
    const rel = path.posix.normalize(String(rk).replace(/\\/g, '/'));
    if (rel.startsWith('../') || (!rel.startsWith('app/') && !rel.startsWith('studio/')) || !EXTS.has(path.posix.extname(rel).toLowerCase())) continue;
    const raw = zlib.gunzipSync(Buffer.from(String(ent.gzBase64 || ''), 'base64'));
    if (ent.sha256 && createHash('sha256').update(raw).digest('hex') !== ent.sha256) throw new Error('Tệp tải về chưa toàn vẹn: ' + rel);
    const dst = path.join(slotDir, ...rel.split('/'));
    if (!path.resolve(dst).startsWith(path.resolve(slotDir) + path.sep)) continue;
    fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, raw);
  }
  const ptr = JSON.stringify({ version: bundle.version, slot, notes: bundle.notes || '', appliedAt: new Date().toISOString() }, null, 2);
  const tmp = pointerFile + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, ptr, 'utf8');
  try { fs.renameSync(tmp, pointerFile); } catch { fs.writeFileSync(pointerFile, ptr, 'utf8'); try { fs.rmSync(tmp, { force: true }); } catch {} }
  return bundle.version;
}
module.exports = { unpackBundleToSlot };
