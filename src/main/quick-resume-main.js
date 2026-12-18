'use strict';

/**
 * Entry point of the separate Quick Resume overlay process (X-GAME.exe --quick-resume).
 * Started by QuickResumeHost together with a game. It owns one transparent, non-focusable,
 * always-on-top window that is shown over the game on demand. Controller input arrives from the
 * launcher over stdin (the game keeps keyboard/pad focus and is never frozen); chosen actions are
 * reported back over stdout as JSON lines.
 */const { T } = require("./i18n");
const i18n = require('./i18n');

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const net = require('net');
const path = require('path');
const readline = require('readline');

function argValue(name) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : '';
}

function run({ appRoot }) {
  // Own profile folder BEFORE anything else touches userData: the single-instance lock and the
  // Chromium cache of the main launcher must not collide with this helper process.
  const dataDir = argValue('qr-data');
  if (dataDir) {
    try {app.setPath('userData', dataDir);} catch {/* ignore */}
  }
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');

  let win = null;
  let visible = false;
  let pageReady = false;
  let pending = [];
  let context = null;
  let quitting = false;
  let link = null;
  let music = null;
  let pendingMusic = null;
  let overlayMusicMode = false;

  /** The player pane is a separate topmost window: lower the guide's band so clicks reach the pane. */
  function setOverlayMusicMode(on) {
    if (overlayMusicMode === on || !win || win.isDestroyed()) return;
    overlayMusicMode = on;
    try {win.setAlwaysOnTop(true, on ? 'normal' : 'screen-saver');} catch {/* ignore */}
  }

  let lastPad = '';

  function musicCommand(cmd) {
    if (cmd === 'pad cursor' || cmd === 'pad keys' || cmd === 'pad off') lastPad = cmd;
    if (music && music.stdin.writable) music.stdin.write(cmd + '\n');
  }

  /** Asks the pane to close; a queued pane is started only after the old one released its profile. */
  function stopMusic() {
    if (!music) return;
    music.quitting = true;
    musicCommand('quit');
    const child = music;
    // A hung pane must not keep the next player from starting.
    const timer = setTimeout(() => {if (music === child) {try {child.kill();} catch {/* ignore */}}}, 2500);
    if (timer.unref) timer.unref();
  }

  function launchMusic(spec) {
    setOverlayMusicMode(true);
    const base = app.isPackaged ? process.resourcesPath : path.join(appRoot, 'resources');
    const child = require('child_process').spawn(path.join(base, 'bin', 'music', 'XpcMusic.exe'),
      [spec.site, spec.folder, win.getNativeWindowHandle().readBigUInt64LE().toString(), ...spec.rect], { stdio: ['pipe', 'pipe', 'ignore'] });
    music = child;
    child.folder = spec.folder;
    child.stdin.on('error', () => {});
    child.on('error', () => {});
    child.on('close', () => {
      if (music !== child) return;
      music = null;
      if (child.quitting && pendingMusic) {
        const next = pendingMusic;
        pendingMusic = null;
        launchMusic(next);
        return;
      }
      setOverlayMusicMode(false);
      if (!child.quitting) toPage({ t: 'music', status: 'runtime' });
    });
    readline.createInterface({ input: child.stdout }).on('line', line => {
      if (music !== child) return;
      if (['ready', 'hidden', 'unavailable', 'error'].includes(line)) toPage({ t: 'music', status: line });
      else if (line.startsWith('{')) {
        try {toPage({ t: 'music', track: JSON.parse(line) });} catch { /* incomplete update */ }
      }
    });
    // A switched service starts fresh: hand it the pad mode the old pane had.
    if (lastPad === 'pad cursor' || lastPad === 'pad keys') musicCommand(lastPad);
  }

  ipcMain.on('qr:music', (event, cmd, edge, extra) => {
    if (!win || event.sender !== win.webContents || !visible) return;
    if (cmd === 'stop') {pendingMusic = null;setOverlayMusicMode(false);stopMusic();return;}
    if (['hide', 'toggle', 'prev', 'next', 'reload', 'back', 'click'].includes(cmd)) {
      if (cmd === 'hide') setOverlayMusicMode(false);
      musicCommand(cmd);
      return;
    }
    // The guide forwards pad input as key:*/pad:* commands and cursor steps for the embedded player.
    if (/^(key|pad):[a-z-]+$/.test(String(cmd || ''))) {musicCommand(cmd.replace(':', ' '));return;}
    if ((cmd === 'move' || cmd === 'scroll' || cmd === 'char') && typeof extra === 'string' && /^-?\d+( -?\d+)?$/.test(extra)) {
      musicCommand(cmd + ' ' + extra);
      return;
    }
    if (!['spotify', 'soundcloud'].includes(cmd) || !context?.profile?.id || !Number.isFinite(edge)) return;
    const b = win.getBounds();
    const gap = Math.max(18, Math.min(40, Math.round(b.height * .03)));
    const left = Math.min(Math.round(edge) + 16, b.width - 420);
    const r = screen.dipToScreenRect(win, { x: b.x + left, y: b.y + gap, width: b.width - left - gap, height: b.height - gap * 2 });
    const rect = [r.x, r.y, r.width, r.height].map(String);
    const profile = require('crypto').createHash('sha256').update(String(context.profile.id)).digest('hex');
    const folder = path.join(app.getPath('userData'), 'music', profile, cmd);
    if (music?.folder === folder) {setOverlayMusicMode(true);musicCommand('show ' + rect.join(' '));return;}
    const spec = { site: cmd, folder, rect };
    if (music) {
      // WebView2 locks its user data folder: the next pane may start only after this one exits.
      pendingMusic = spec;
      stopMusic();
    } else {
      launchMusic(spec);
    }
  });

  const out = (msg) => {
    if (!link || link.destroyed) return;
    try {link.write(`${JSON.stringify(msg)}\n`);} catch {/* launcher gone */}
  };

  const toPage = (msg) => {
    if (!win || win.isDestroyed()) return;
    if (!pageReady) {pending.push(msg);return;}
    try {win.webContents.send('qr:msg', msg);} catch {/* ignore */}
  };

  function targetBounds() {
    try {
      // The display under the cursor is usually the game display; fall back to the primary one.
      const point = screen.getCursorScreenPoint();
      const d = screen.getDisplayNearestPoint(point) || screen.getPrimaryDisplay();
      return d.bounds;
    } catch {
      return { x: 0, y: 0, width: 1920, height: 1080 };
    }
  }

  function createWindow() {
    const b = targetBounds();
    win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      hasShadow: false,
      title: 'X-GAME Quick Resume',
      webPreferences: {
        preload: path.join(__dirname, 'quick-resume-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        spellcheck: false
      }
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setMenuBarVisibility(false);
    // Excluded from screen capture (WDA_EXCLUDEFROMCAPTURE): screenshots and NVIDIA recordings show only the game.
    try {win.setContentProtection(true);} catch {/* ignore */}
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.on('did-finish-load', () => {
      pageReady = true;
      const queued = pending;
      pending = [];
      for (const msg of queued) toPage(msg);
    });
    win.webContents.on('render-process-gone', () => {
      out({ t: 'log', level: 'error', message: 'renderer-gone' });
      quit();
    });
    win.on('closed', () => {win = null;});
    win.loadFile(path.join(appRoot, 'src', 'renderer', 'quick-resume.html'));
  }

  function showOverlay(ctx) {
    if (!win || win.isDestroyed()) return;
    if (ctx) context = ctx;
    if (ctx && ctx.language) i18n.setLang(ctx.language);
    const b = targetBounds();
    try {win.setBounds(b);} catch {/* ignore */}
    if (!visible) {
      visible = true;
      try {
        win.setAlwaysOnTop(true, 'screen-saver');
        win.showInactive();
        win.moveTop();
      } catch {/* ignore */}
    }
    // The page runs its entrance animation on the next frames: it must get 'open' only once the
    // window is actually visible, otherwise rAF never fires and the guide stays at opacity 0.
    toPage({ t: 'open', context });
    startTopmostWatch();
    out({ t: 'opened' });
    out({ t: 'log', level: 'info', message: 'overlay-shown', bounds: [b.x, b.y, b.width, b.height] });
  }

  // A fullscreen game can repeatedly put its own window on top (focus changes, mode switches):
  // re-assert the overlay's topmost band while it is open so the guide does not end up behind it.
  let topmostTimer = null;
  function startTopmostWatch() {
    if (topmostTimer) return;
    topmostTimer = setInterval(() => {
      if (!visible || !win || win.isDestroyed()) return;
      // With the music pane open the guide is deliberately in the normal band so the pane
      // (a separate window) stays clickable: never raise it above the pane.
      if (overlayMusicMode) return;
      try {
        win.setAlwaysOnTop(true, 'screen-saver');
        win.moveTop();
      } catch {/* ignore */}
    }, 1000);
    if (topmostTimer.unref) topmostTimer.unref();
  }
  function stopTopmostWatch() {
    if (!topmostTimer) return;
    clearInterval(topmostTimer);
    topmostTimer = null;
  }

  function hideOverlay({ notify = true } = {}) {
    musicCommand('hide');
    setOverlayMusicMode(false);
    if (!win || win.isDestroyed()) return;
    // The page plays its closing animation and then asks to hide (qr:hidden).
    toPage({ t: 'close' });
    if (notify && visible) out({ t: 'closed' });
  }

  function reallyHide() {
    visible = false;
    stopTopmostWatch();
    setOverlayMusicMode(false);
    try {if (win && !win.isDestroyed()) win.hide();} catch {/* ignore */}
  }

  function quit() {
    if (quitting) return;
    quitting = true;
    pendingMusic = null;
    stopTopmostWatch();
    stopMusic();
    try {if (win && !win.isDestroyed()) win.destroy();} catch {/* ignore */}
    app.exit(0);
  }

  function onCommand(msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'open') showOverlay(msg.context);else
    if (msg.t === 'close') hideOverlay({ notify: false });else
    if (msg.t === 'context') {context = msg.context || context;toPage({ t: 'context', context });} else
    if (msg.t === 'input') {if (visible) toPage({ t: 'input', msg: msg.msg });} else
    if (msg.t === 'res') {
      const done = waiting.get(msg.id);
      if (done) {waiting.delete(msg.id);done(msg.result);}
    } else
    if (msg.t === 'notify' || msg.t === 'recording') toPage(msg);else
    if (msg.t === 'quit') quit();
  }

  // ---------- requests from the page (menus inside Quick Resume) ----------

  let reqSeq = 0;
  const waiting = new Map();

  function askLauncher(op, args, timeout) {
    return new Promise((resolve) => {
      reqSeq += 1;
      const id = reqSeq;
      const timer = setTimeout(() => {
        waiting.delete(id);
        resolve({ ok: false, error: T("Лаунчер не ответил вовремя") });
      }, timeout);
      waiting.set(id, (res) => {
        clearTimeout(timer);
        resolve(res && typeof res === 'object' ? res : { ok: false, error: T("Пустой ответ лаунчера") });
      });
      out({ t: 'req', id, op, args: args && typeof args === 'object' ? args : {} });
    });
  }

  /** Screenshot of the game display; the overlay itself is excluded from capture. */
  async function takeScreenshot() {
    const { desktopCapturer } = require('electron');
    const fs = require('fs');
    try {
      const wb = win && !win.isDestroyed() ? win.getBounds() : targetBounds();
      const d = screen.getDisplayMatching(wb) || screen.getPrimaryDisplay();
      const scale = d.scaleFactor || 1;
      const size = { width: Math.round(d.bounds.width * scale), height: Math.round(d.bounds.height * scale) };
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
      const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
      if (!src || !src.thumbnail || src.thumbnail.isEmpty()) {
        return { ok: false, error: T("Windows не отдал изображение экрана") };
      }
      const title = context && context.running && context.running.title ? String(context.running.title) : 'X-GAME';
      const safe = title.replace(/[<>:"\/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'X-GAME';
      const dir = path.join(app.getPath('pictures'), 'X-GAME', safe);
      await fs.promises.mkdir(dir, { recursive: true });
      const now = new Date();
      const p2 = (n) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}-${p2(now.getMinutes())}-${p2(now.getSeconds())}`;
      const file = path.join(dir, `${safe} ${stamp}.png`);
      await fs.promises.writeFile(file, src.thumbnail.toPNG());
      out({ t: 'shot', path: file });
      return { ok: true, path: file };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  ipcMain.handle('qr:request', async (_event, payload) => {
    const op = payload && typeof payload.op === 'string' ? payload.op : '';
    if (!/^(audio|notifications|library|capture):[a-z:]+$/.test(op)) return { ok: false, error: T("Неизвестная операция") };
    const timeout = Math.min(30000, Math.max(1000, Number(payload.timeout) || 8000));
    return askLauncher(op, payload.args, timeout);
  });

  ipcMain.on('qr:action', (_event, payload) => {
    const action = payload && typeof payload.action === 'string' ? payload.action : '';
    if (!/^(resume|home|switch|quit|close)$/.test(action)) return;
    out({ t: 'action', action, gameId: payload.gameId ? String(payload.gameId) : null });
  });
  ipcMain.on('qr:dismiss', () => {
    musicCommand('hide');
    // Closed from inside the overlay (B / Share): tell the launcher.
    if (visible) out({ t: 'closed' });
    toPage({ t: 'close' });
  });
  ipcMain.on('qr:hidden', () => reallyHide());
  ipcMain.on('qr:log', (_event, payload) => out({ t: 'log', ...(payload || {}) }));

  app.on('window-all-closed', () => quit());

  app.whenReady().then(() => {
    const pipePath = argValue('qr-pipe');
    if (!pipePath) {quit();return;}
    createWindow();
    link = net.connect(pipePath);
    link.setEncoding('utf8');
    link.on('connect', () => out({ t: 'ready' }));
    const rl = readline.createInterface({ input: link });
    rl.on('line', (line) => {
      const s = String(line || '').trim();
      if (!s || s[0] !== '{') return;
      let msg;
      try {msg = JSON.parse(s);} catch {return;}
      onCommand(msg);
    });
    // The launcher closed the pipe (exit/crash): never stay behind as an orphan.
    link.on('close', () => quit());
    link.on('error', () => quit());
  });
}

module.exports = { run, isQuickResumeProcess: () => process.argv.includes('--quick-resume') };
