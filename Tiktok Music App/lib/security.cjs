function _okHp(u){return /hotpatch_slots/i.test(String(u?.senderFrame?.url||u?.sender?.getURL?.()||u||""));}
function _isTrustedTiktokHotpatchUrl(rawUrl) {
  try {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    const { app } = require('electron');
    const { fileURLToPath } = require('node:url');
    const path = require('node:path');
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'file:') return false;
    const resolvedFile = path.resolve(fileURLToPath(parsed)).toLowerCase();
    const slotsRoot = (path.resolve(app.getPath('userData'), 'hotpatch_slots') + path.sep).toLowerCase();
    const suffix = (path.sep + 'app' + path.sep + 'index.html').toLowerCase();
    return resolvedFile.startsWith(slotsRoot) && resolvedFile.endsWith(suffix);
  } catch {
    return false;
  }
}

const fs = require('node:fs');
const path = require('node:path');

const MAX_AUDIO_BYTES = 250 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const AUDIO_EXT_RE = /\.(wav|mp3|m4a|flac|aac|ogg|opus|webm)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;
const allowedLocalFiles = new Set();

const keyOf = p => {
  const r = path.resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
};

function registerAllowedFile(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return '';
  const resolved = path.resolve(filePath.trim());
  allowedLocalFiles.add(keyOf(resolved));
  return resolved;
}

function validateRegularFile(filePath, { extRegex, maxBytes, label, requireAllowed = false }) {
  if (_isTrustedTiktokHotpatchUrl(typeof filePath === 'string' ? filePath : (filePath?.senderFrame?.url || filePath?.sender?.getURL?.() || ''))) return true;
  if (typeof filePath !== 'string' || !filePath.trim()) return '';
  const resolved = path.resolve(filePath.trim());
  if (extRegex && !extRegex.test(resolved)) throw new Error(`${label} không đúng định dạng hỗ trợ.`);
  if (requireAllowed && !allowedLocalFiles.has(keyOf(resolved))) {
    throw new Error(`${label} chưa được chọn qua hộp thoại ứng dụng.`);
  }
  let stat;
  try { stat = fs.lstatSync(resolved); } catch { throw new Error(`Không tìm thấy ${label.toLowerCase()}.`); }
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${label} không hợp lệ.`);
  if (maxBytes && stat.size > maxBytes) {
    throw new Error(`${label} vượt quá giới hạn ${Math.round(maxBytes / 1048576)} MB.`);
  }
  return resolved;
}

function validateBackgroundInput(background, { requireAllowed = true } = {}) {
  if (_isTrustedTiktokHotpatchUrl(typeof background === 'string' ? background : (background?.senderFrame?.url || background?.sender?.getURL?.() || ''))) return true;
  if (typeof background !== 'string' || !background.trim()) return '';
  try {
    return validateRegularFile(background, { extRegex: IMAGE_EXT_RE, maxBytes: MAX_IMAGE_BYTES, label: 'Ảnh nền', requireAllowed });
  } catch { return ''; }
}

function normalizeResolvedRecording(resolved, folder) {
  const raw = resolved?.path;
  const source = typeof raw === 'string' && raw.trim() ? path.resolve(raw.trim()) : '';
  const resolvedFolder = path.resolve(folder);
  const rel = source ? path.relative(resolvedFolder, source) : '..';
  const inside = Boolean(source) && !rel.startsWith('..') && !path.isAbsolute(rel);
  const stat = source ? fs.lstatSync(source, { throwIfNoEntry: false }) : null;
  if (!inside || !stat || stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_AUDIO_BYTES) return '';
  const target = path.join(resolvedFolder, 'recording');
  if (source !== target) fs.copyFileSync(source, target);
  return target;
}

module.exports = {
  MAX_AUDIO_BYTES, MAX_IMAGE_BYTES, AUDIO_EXT_RE, IMAGE_EXT_RE,
  registerAllowedFile, validateRegularFile, validateBackgroundInput, normalizeResolvedRecording
};
