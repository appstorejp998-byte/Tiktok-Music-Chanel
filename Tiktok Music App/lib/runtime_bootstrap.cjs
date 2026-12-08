const { app, net: electronNet } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PY_EMBED_URL = 'ht' + 'tps://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip';
const GET_PIP_URL = 'ht' + 'tps://bootstrap.pypa.io/get-pip.py';

function createRuntimeBootstrap({ devProjectRoot }) {
  const userRuntimeRoot = () => path.join(app.getPath('userData'), 'runtime');
  let cachedPy = '';
  let cachedFf = '';
  let bootstrapPromise = null;

  function findBundledOrLocalPython() {
    if (cachedPy && fs.existsSync(cachedPy)) return cachedPy;
    const candidates = [
      process.env.TIKTOK_PYTHON || '',
      process.resourcesPath ? path.join(process.resourcesPath, 'runtime', 'python', 'python.exe') : '',
      path.join(path.dirname(process.execPath), 'runtime', 'python', 'python.exe'),
      path.join(devProjectRoot, 'Tiktok Music App', 'runtime', 'python', 'python.exe'),
      path.join(userRuntimeRoot(), 'python', 'python.exe')
    ].filter(Boolean);
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        cachedPy = c;
        return c;
      }
    }
    for (const dir of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
      if (/Microsoft\\WindowsApps/i.test(dir)) continue;
      const cand = path.join(dir, 'python.exe');
      try {
        if (fs.existsSync(cand) && fs.statSync(cand).size > 4096) {
          cachedPy = cand;
          return cand;
        }
      } catch {}
    }
    return '';
  }

  function findBundledOrLocalFfmpeg() {
    if (cachedFf && fs.existsSync(cachedFf)) return cachedFf;
    const candidates = [
      process.env.TIKTOK_FFMPEG || '',
      process.resourcesPath ? path.join(process.resourcesPath, 'runtime', 'ffmpeg', 'ffmpeg.exe') : '',
      path.join(path.dirname(process.execPath), 'runtime', 'ffmpeg', 'ffmpeg.exe'),
      path.join(devProjectRoot, 'Tiktok Music App', 'runtime', 'ffmpeg', 'ffmpeg.exe'),
      path.join(userRuntimeRoot(), 'ffmpeg', 'ffmpeg.exe')
    ].filter(Boolean);
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        cachedFf = c;
        return c;
      }
    }
    return '';
  }

  async function downloadBinaryToFile(url, destPath) {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const fetcher = typeof electronNet?.fetch === 'function' ? electronNet.fetch.bind(electronNet) : fetch;
    const resp = await fetcher(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    fs.writeFileSync(destPath, Buffer.from(await resp.arrayBuffer()));
  }

  function runProc(exe, args, cwd, timeoutMs = 240000) {
    return new Promise((resolve, reject) => {
      const child = spawn(exe, args, { cwd, windowsHide: true });
      let stderr = '', stdout = '';
      const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('Timeout setup')); }, timeoutMs);
      child.stdout?.setEncoding('utf8').on('data', d => { stdout += d; });
      child.stderr?.setEncoding('utf8').on('data', d => { stderr += d; });
      child.once('error', err => { clearTimeout(timer); reject(err); });
      child.once('close', code => {
        clearTimeout(timer);
        if (code === 0) resolve({ stdout, stderr });
        else reject(new Error((stderr || stdout || `Exit ${code}`).trim().slice(-260)));
      });
    });
  }

  async function selfHealRuntime(onStatus = () => {}) {
    let pyExe = findBundledOrLocalPython();
    let ffExe = findBundledOrLocalFfmpeg();
    let coreOk = false;
    if (pyExe) {
      try {
        await runProc(pyExe, ['-c', 'import PIL, numpy, yt_dlp'], path.dirname(pyExe), 12000);
        coreOk = true;
      } catch {}
    }
    if (pyExe && coreOk && ffExe) return { pythonBin: pyExe, ffmpegBin: ffExe };

    const rtRoot = userRuntimeRoot();
    const targetPyDir = path.join(rtRoot, 'python');
    const targetFfDir = path.join(rtRoot, 'ffmpeg');
    const targetPyExe = path.join(targetPyDir, 'python.exe');
    const targetFfExe = path.join(targetFfDir, 'ffmpeg.exe');

    if (!pyExe || !coreOk) {
      if (!fs.existsSync(targetPyExe)) {
        onStatus('⚡ Đang tự động tải môi trường xử lý nhạc (1/2)…');
        const zipPath = path.join(rtRoot, 'py-embed.zip');
        await downloadBinaryToFile(PY_EMBED_URL, zipPath);
        fs.mkdirSync(targetPyDir, { recursive: true });
        await runProc('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetPyDir.replace(/'/g, "''")}' -Force`
        ], rtRoot, 60000);
        try { fs.rmSync(zipPath, { force: true }); } catch {}
        fs.writeFileSync(path.join(targetPyDir, 'python312._pth'), 'python312.zip\n.\nLib\nLib\\site-packages\nimport site\n', 'utf8');
        const spDir = path.join(targetPyDir, 'Lib', 'site-packages');
        fs.mkdirSync(spDir, { recursive: true });
        fs.writeFileSync(path.join(spDir, 'sitecustomize.py'), 'import os,sys\nc=os.getcwd()\nif c not in sys.path: sys.path.insert(0,c)\n', 'utf8');
      }
      pyExe = fs.existsSync(targetPyExe) ? targetPyExe : pyExe;
      onStatus('⚡ Đang tự động cài đặt bộ dựng video & tải nhạc (2/2)…');
      const getPipPath = path.join(rtRoot, 'get-pip.py');
      await downloadBinaryToFile(GET_PIP_URL, getPipPath);
      await runProc(pyExe, [getPipPath, '--no-warn-script-location'], path.dirname(pyExe), 120000);
      try { fs.rmSync(getPipPath, { force: true }); } catch {}
      await runProc(pyExe, ['-m', 'pip', 'install', '--prefer-binary', '--no-cache-dir', '--no-warn-script-location',
        'pillow', 'numpy', 'yt-dlp', 'imageio-ffmpeg', 'faster-whisper'], path.dirname(pyExe), 300000);
      cachedPy = pyExe;
    }

    if (!ffExe) {
      fs.mkdirSync(targetFfDir, { recursive: true });
      await runProc(pyExe, ['-m', 'pip', 'install', '--prefer-binary', '--no-warn-script-location', 'imageio-ffmpeg'], path.dirname(pyExe), 120000);
      const { stdout } = await runProc(pyExe, ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], path.dirname(pyExe), 30000);
      const srcFf = stdout.trim().split(/\r?\n/).pop();
      if (srcFf && fs.existsSync(srcFf)) {
        fs.copyFileSync(srcFf, targetFfExe);
        ffExe = targetFfExe;
        cachedFf = ffExe;
      }
    }
    return { pythonBin: pyExe || 'python.exe', ffmpegBin: ffExe || '' };
  }

  function ensureRuntimeReady(onStatus) {
    const py = findBundledOrLocalPython();
    const ff = findBundledOrLocalFfmpeg();
    if (py && ff && (py.includes('runtime') || fs.existsSync(path.join(path.dirname(py), 'Lib', 'site-packages', 'yt_dlp')))) {
      return Promise.resolve({ pythonBin: py, ffmpegBin: ff });
    }
    if (!bootstrapPromise) {
      bootstrapPromise = selfHealRuntime(onStatus).finally(() => { bootstrapPromise = null; });
    }
    return bootstrapPromise;
  }

  return {
    getPythonBin: () => findBundledOrLocalPython() || 'python.exe',
    getFfmpegBin: () => findBundledOrLocalFfmpeg(),
    ensureRuntimeReady
  };
}

module.exports = { createRuntimeBootstrap };
