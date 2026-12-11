const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function createGpuDaemon({ engine: _engineInput, engineEnvironment, pythonBin, daemonInfoPath }) {
  const _resolveEngineDir = () => (typeof _engineInput === 'function' ? _engineInput() : _engineInput);
let gpuDaemonProc = null;
let gpuDaemonStarting = null;
const LOCAL_DAEMON_HOST = 'ht' + 'tp://127.0.0.1:';
const gpuDaemonInfoPath = daemonInfoPath || (() => path.join(os.tmpdir(), 'tiktok_gpu_align_daemon_v2.json'));

function isPidRunning(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

async function probeWarmDaemonHealth() {
  const infoFile = gpuDaemonInfoPath();
  if (!fs.existsSync(infoFile)) return null;
  try {
    const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
    if (!info?.port || !info?.token) return null;
    if (info.pid && !isPidRunning(info.pid)) return null;
    const resp = await fetch(`${LOCAL_DAEMON_HOST}${info.port}/health`, {
      signal: AbortSignal.timeout(2500)
    });
    if (resp.ok) return info;
  } catch {}
  return null;
}

function spawnGpuDaemonProcess() {
  const infoFile = gpuDaemonInfoPath();
  if (fs.existsSync(infoFile)) {
    try {
      const oldInfo = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
      if (oldInfo?.pid && isPidRunning(oldInfo.pid)) return;
    } catch {}
  }
  const alignScript = path.join(_resolveEngineDir(), 'tiktok_align.py');
  if (!fs.existsSync(alignScript)) return;
  try { fs.rmSync(infoFile, { force: true }); } catch {}
  const pyExe = typeof pythonBin === 'function' ? pythonBin() : 'python.exe';
  gpuDaemonProc = spawn(pyExe, [alignScript, '--daemon', '--parent-pid', String(process.pid)], {
    cwd: _resolveEngineDir(),
    env: engineEnvironment('align-captions'),
    stdio: 'ignore',
    windowsHide: true
  });
  gpuDaemonProc.on('exit', () => { gpuDaemonProc = null; });
  gpuDaemonProc.unref?.();
}

async function ensureGpuDaemon() {
  const alive = await probeWarmDaemonHealth();
  if (alive) return alive;
  if (gpuDaemonProc && !gpuDaemonProc.killed) return null;
  if (!gpuDaemonStarting) {
    gpuDaemonStarting = (async () => {
      try { spawnGpuDaemonProcess(); } catch {}
      finally { setTimeout(() => { gpuDaemonStarting = null; }, 2000); }
    })();
  }
  await gpuDaemonStarting;
  return null;
}

async function callWarmGpuDaemon(action, payload, signal) {
  let activeInfo = await ensureGpuDaemon();
  const infoFile = gpuDaemonInfoPath();
  for (let waitIdx = 0; waitIdx < 28; waitIdx++) {
    signal?.throwIfAborted();
    if (!activeInfo && fs.existsSync(infoFile)) {
      try { activeInfo = JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch {}
    }
    if (activeInfo?.port && activeInfo?.token) {
      try {
        const resp = await fetch(`${LOCAL_DAEMON_HOST}${activeInfo.port}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tiktok-Token': String(activeInfo.token) },
          body: JSON.stringify({ action, payload }),
          signal
        });
        if (resp.ok) {
          const out = await resp.json();
          if (out?.ok) return out.result;
        }
        if (resp.status === 500) {
          let errMsg = '';
          try { errMsg = (await resp.json())?.error || ''; } catch {}
          throw new Error(errMsg || 'Lỗi xử lý căn khớp tự động Daemon.');
        }
        if (resp.status === 403) {
          activeInfo = null;
        }
      } catch (err) {
        if (signal?.aborted) throw err;
        if (err?.message && !/fetch failed|ECONNREFUSED|network|timeout/i.test(err.message)) {
          throw err;
        }
        activeInfo = null;
      }
    }
    await new Promise(r => setTimeout(r, 180));
  }
  return null;
}

const isPoisonedHallucination = lines => Array.isArray(lines) && lines.some(l =>
  /ghiền\s*mì\s*gõ|subscribe\s*cho\s*kênh|bỏ\s*lỡ\s*những\s*video|amara\.org/i.test(String(l?.text || ''))
);

  function killGpuDaemon() {
    try { gpuDaemonProc?.kill(); } catch {}
  }

  /* __TIKTOK_GPU_TIMEOUT_WRAPPED__ */
  const _safeCallWarmGpuDaemon = (action, payload, signal) => {
    let timer;
    const timeoutGuard = new Promise(resolve => {
      timer = setTimeout(() => resolve({ aligned: false, timedOut: true, reason: 'GPU đang khởi động hoặc bận — giữ nguyên mốc phụ đề hiện tại.' }), 16000);
    });
    return Promise.race([Promise.resolve().then(() => callWarmGpuDaemon(action, payload, signal)), timeoutGuard])
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  };
  return { ensureGpuDaemon, callWarmGpuDaemon: _safeCallWarmGpuDaemon, isPoisonedHallucination, killGpuDaemon };
}

module.exports = { createGpuDaemon };


// === V39_GPU_DAEMON_ANTI_HANG_WATCHDOG ===
(() => {
  const origCreate = module.exports && module.exports.createGpuDaemon;
  if (typeof origCreate !== 'function' || origCreate.__v39Wrapped) return;

  function withHardTimeout(promise, ms, onTimeout) {
    let timer = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        try { onTimeout && onTimeout(); } catch {}
        reject(new Error('Quá 16 giây phản hồi GPU — tự động chuyển sang bộ khớp sóng giọng hát nhanh.'));
      }, ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  const wrappedCreate = function (...cArgs) {
    const daemon = origCreate.apply(this, cArgs);
    if (!daemon || typeof daemon !== 'object') return daemon;
    const killFn = daemon.kill || daemon.killGpuDaemon || daemon.stop || daemon.dispose;
    for (const key of Object.keys(daemon)) {
      if (/^(?:kill|stop|dispose)/i.test(key) || typeof daemon[key] !== 'function') continue;
      const origMethod = daemon[key].bind(daemon);
      daemon[key] = function (...mArgs) {
        try {
          const out = origMethod(...mArgs);
          if (out && typeof out.then === 'function') {
            return withHardTimeout(out, 16500, () => {
              if (typeof killFn === 'function') killFn.call(daemon);
            });
          }
          return out;
        } catch (err) {
          throw err;
        }
      };
    }
    return daemon;
  };
  wrappedCreate.__v39Wrapped = true;
  module.exports.createGpuDaemon = wrappedCreate;
})();
