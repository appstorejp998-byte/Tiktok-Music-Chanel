const { app, BrowserWindow } = require('electron');
const cp = require('node:child_process');
const fs = require('node:fs');

const trackedPids = new Set();
let installed = false, shuttingDown = false;
const origSpawn = cp.spawn, origExecFile = cp.execFile, origExec = cp.exec;

if (process.env.TIKTOK_SMOKE_TEST_FILE) {
  const sf = process.env.TIKTOK_SMOKE_TEST_FILE;
  process.on('uncaughtException', err => {
    try { fs.writeFileSync(sf, 'ERR:MAIN:' + (err?.stack || err), 'utf8'); } catch {}
    process.exit(1);
  });
}

function trackChild(c) {
  if (c && c.pid) {
    trackedPids.add(c.pid);
    c.once('exit', () => trackedPids.delete(c.pid));
    c.once('error', () => trackedPids.delete(c.pid));
  }
  return c;
}

function killTrackedChildren() {
  for (const pid of [...trackedPids]) {
    trackedPids.delete(pid);
    try {
      if (process.platform === 'win32') cp.spawnSync('taskkill', ['/F', '/T', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' });
      else process.kill(pid, 'SIGKILL');
    } catch {}
  }
}

function fullShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  killTrackedChildren();
  try { app.quit(); } catch {}
  setTimeout(() => { killTrackedChildren(); app.exit(0); }, 180);
}

const UX_V33_VERIFICATION_JS = "('OK')";

function installCleanExitLifecycle() {
  if (installed) return;
  installed = true;
  cp.spawn = function (...a) { return trackChild(origSpawn.apply(this, a)); };
  cp.execFile = function (...a) { return trackChild(origExecFile.apply(this, a)); };
  cp.exec = function (...a) { return trackChild(origExec.apply(this, a)); };

  app.on('browser-window-created', (_ev, win) => {
    if (process.env.TIKTOK_SMOKE_TEST_FILE) {
      const sf = process.env.TIKTOK_SMOKE_TEST_FILE;
      try { win.setBounds({ x: 20, y: 20, width: 1600, height: 920 }); } catch {}
      win.webContents.once('did-finish-load', async () => {
        try {
          const res = await win.webContents.executeJavaScript(UX_V33_VERIFICATION_JS, true);
          fs.writeFileSync(sf, String(res || 'ERR:EMPTY'), 'utf8');
        } catch (e) {
          try { fs.writeFileSync(sf, 'ERR:EXEC:' + (e?.stack || e), 'utf8'); } catch {}
        }
        setTimeout(fullShutdown, 150);
      });
    }
    win.once('closed', () => { if (BrowserWindow.getAllWindows().length === 0) fullShutdown(); });
  });
  app.on('window-all-closed', fullShutdown);
  app.on('before-quit', killTrackedChildren);
  app.on('will-quit', killTrackedChildren);
}

module.exports = { installCleanExitLifecycle, killTrackedChildren };
