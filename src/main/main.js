'use strict';const { T } = require('./i18n');
const i18n = require('./i18n');

const {
  app, BrowserWindow, ipcMain, dialog, Tray, Menu, nativeImage, shell,
  globalShortcut, powerSaveBlocker, screen, powerMonitor
} = require('electron');
const fs = require('fs');
const path = require('path');
const { ConfigStore } = require('./config');
const { Ds4Bridge } = require('./ds4-bridge');
const pm = require('./process-manager');
const system = require('./system-info');
const gameService = require('./game-service');
const netService = require('./net-service');
const { InGameController } = require('./ingame-controller');
const { QuickResumeHost } = require('./quick-resume-host');
const { HidHideGuard } = require('./hidhide');
const { InputGuard } = require('./input-guard');
const { QuickResumeServices } = require('./qr-services');
const { listMedia, capturesRoot } = require('./capture-engine');
const { DisplayService } = require('./display-service');

// Resolution / refresh rate from Settings (session-only until confirmed, auto-revert after 10 s).
const display = new DisplayService({
  log: (e) => {const { event, ...rest } = e || {};logMain(event || 'display', rest);},
  onReverted: (info) => send('display:reverted', info)
});
const { pathToFileURL } = require('url');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const IS_DEV = !app.isPackaged;
const IS_SHELL = process.argv.includes('--shell');
const WINDOWED = process.env.XBOX_LAUNCHER_WINDOWED === '1' || process.argv.includes('--windowed');
const NO_CLEANUP = process.env.XBOX_NO_CLEANUP === '1';
const SYSTEM_TWEAKS_OFF = process.env.XBOX_SYSTEM_TWEAKS_OFF === '1';
const DATA_DIR = process.env.XBOX_LAUNCHER_DATA ?
path.resolve(process.env.XBOX_LAUNCHER_DATA) :
path.join(app.getPath('appData'), 'XboxLauncher');
const RESOURCES_DIR = IS_DEV ? path.join(APP_ROOT, 'resources') : process.resourcesPath;

// Per-game background music for the Home screen (copied here so the original file can be moved/deleted).
const MUSIC_DIR = path.join(DATA_DIR, 'game-music');
const MUSIC_EXTS = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus', 'weba'];
const MUSIC_FILE_RE = /^[A-Za-z0-9_-]{1,100}\.(mp3|wav|ogg|flac|m4a|aac|opus|weba)$/i;
const MAX_MUSIC_BYTES = 40 * 1024 * 1024;

function removeMusicFile(name) {
  const file = String(name || '');
  if (!MUSIC_FILE_RE.test(file)) return;
  try {fs.unlinkSync(path.join(MUSIC_DIR, file));} catch {/* ignore */}
}

function findAnyLibraryGame(id) {
  const lib = gameService.buildLibrary(store.get());
  return lib.games.find((g) => g.id === id) || (lib.hidden || []).find((g) => g.id === id) || null;
}

// Isolate Chromium profile per data dir (useful for tests, profiles and portable setups).
app.setPath('userData', path.join(DATA_DIR, 'chromium'));

let mainWindow = null;
let tray = null;
let store = null;
let bridge = null;
let monitor = null;
let sessions = null;
let ingame = null;
let quickResume = null;
let qrServices = null;
let qrLastSummary = null;
let hidhide = null;
let inputGuard = null;
let libraryCache = null;
let powerBlockerId = null;
let cleanupTimer = null;
let quitting = false;
let quitCleanupDone = false;
let gameBarChain = Promise.resolve();

// ---------- Shell runtime (launcher replaces explorer.exe) ----------
// shellRuntimeActive is the single source of truth for the UI: with XBOX_SYSTEM_TWEAKS_OFF=1 it is
// driven only by simulated toggles (registry / explorer are never touched), so tests are deterministic.

let shellRuntimeActive = false;
let shellSimulated = SYSTEM_TWEAKS_OFF;
let shellGuardTimer = null;
let shellGuardBusy = false;
let shellReassertTimers = [];
let allowShellClose = false;

function logMain(event, extra = {}) {
  try {
    const dir = path.join(DATA_DIR, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'main.log'), `${JSON.stringify({ at: new Date().toISOString(), event, ...extra })}\n`, 'utf8');
  } catch {/* ignore */}
}

// An uncaught main-process error normally opens a native modal "Error" box: in shell mode it is
// hidden behind the fullscreen launcher and the whole console looks frozen. Log it instead.
process.on('uncaughtException', (err) => {
  logMain('uncaught-exception', { error: err && err.stack ? String(err.stack).slice(0, 3000) : String(err) });
});
process.on('unhandledRejection', (reason) => {
  logMain('unhandled-rejection', { error: reason && reason.stack ? String(reason.stack).slice(0, 3000) : String(reason) });
});

function shellStateInfo(regInfo) {
  const base = regInfo && typeof regInfo === 'object' ? regInfo : {};
  if (shellSimulated) {
    return {
      active: shellRuntimeActive,
      runtime: false,
      simulated: true,
      available: true,
      currentShell: shellRuntimeActive ? 'X-GAME.exe --shell' : 'explorer.exe',
      backup: shellRuntimeActive ? 'explorer.exe' : null,
      registryActive: false
    };
  }
  return {
    active: shellRuntimeActive,
    runtime: shellRuntimeActive,
    simulated: false,
    available: true,
    currentShell: shellRuntimeActive ?
    base.active && base.currentShell ? base.currentShell : 'X-GAME.exe --shell' :
    base.currentShell || 'explorer.exe',
    backup: base.backup || null,
    registryActive: Boolean(base.active)
  };
}

async function currentShellInfo() {
  const regInfo = await system.getShellMode(DATA_DIR, shellExePath()).catch(() => ({ active: false, currentShell: 'explorer.exe', backup: null }));
  return shellStateInfo(regInfo);
}

function broadcastShell() {
  currentShellInfo().then((info) => {
    send('shell:changed', info);
    rebuildTrayMenu();
  }).catch(() => {rebuildTrayMenu();});
}

function shellGameAsideActive() {
  return Boolean(shellRuntimeActive && !shellSimulated && mainWindow && !mainWindow.isDestroyed() && mainWindow.__shellGameAside);
}

function applyShellWindowMode({ force = false } = {}) {
  if (!mainWindow || mainWindow.isDestroyed() || WINDOWED) return;
  // Never pull the fullscreen topmost launcher back while it intentionally stepped aside for a game.
  if (!force && shellGameAsideActive()) return;
  try {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.setSkipTaskbar(true);
    mainWindow.setFullScreen(true);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    mainWindow.show();
    mainWindow.moveTop();
    mainWindow.focus();
  } catch {/* ignore */}
}

function stopShellWindowReassert() {
  for (const timer of shellReassertTimers) clearTimeout(timer);
  shellReassertTimers = [];
}

// Terminating explorer.exe (or Windows trying to restart it) can briefly deactivate/minimize the
// launcher window on some setups. Re-assert fullscreen/topmost visibility a few times after switching,
// but never while a game session is active (the launcher is minimized on purpose then).
function scheduleShellWindowReassert() {
  stopShellWindowReassert();
  if (!shellRuntimeActive || shellSimulated || WINDOWED) return;
  for (const delay of [120, 500, 1200, 2600]) {
    const timer = setTimeout(() => {
      shellReassertTimers = shellReassertTimers.filter((t) => t !== timer);
      if (!shellRuntimeActive || shellSimulated || quitting) return;
      if (sessions && sessions.active) return;
      if (shellGameAsideActive()) return;
      applyShellWindowMode();
    }, delay);
    if (timer.unref) timer.unref();
    shellReassertTimers.push(timer);
  }
}

function restoreNormalWindowMode() {
  if (!mainWindow || mainWindow.isDestroyed() || WINDOWED) return;
  try {
    mainWindow.setAlwaysOnTop(Boolean(store && store.get().settings.interface.alwaysOnTop), 'screen-saver');
    mainWindow.setSkipTaskbar(false);
    mainWindow.setFullScreen(Boolean(store && store.get().settings.interface.fullscreen));
  } catch {/* ignore */}
}

function stopShellGuard() {
  if (shellGuardTimer) clearInterval(shellGuardTimer);
  shellGuardTimer = null;
  shellGuardBusy = false;
}

function startShellGuard() {
  stopShellGuard();
  if (!shellRuntimeActive || shellSimulated) return;
  // Windows can restart explorer.exe on its own (e.g. after a crash); in shell mode it is closed again.
  shellGuardTimer = setInterval(() => {
    if (!shellRuntimeActive || shellSimulated || quitting) return;
    // The launcher IS the desktop: if it ended up minimized, hidden or out of fullscreen while no
    // game session is active, bring it back. This heals any failed restore after a game closed.
    if (!WINDOWED && mainWindow && !mainWindow.isDestroyed() && !(sessions && sessions.active) && !shellGameAsideActive()) {
      if (!mainWindow.isVisible() || mainWindow.isMinimized() || !mainWindow.isFullScreen()) {
        logMain('shell-window-watchdog', { visible: mainWindow.isVisible(), minimized: mainWindow.isMinimized(), fullscreen: mainWindow.isFullScreen() });
        applyShellWindowMode();
      }
    }
    if (shellGuardBusy) return;
    shellGuardBusy = true;
    system.isExplorerRunning().then((running) => {
      if (!running || !shellRuntimeActive || quitting) return null;
      return system.terminateExplorer({ attempts: 2, delayMs: 220 }).then((res) => {
        if (shellRuntimeActive && !shellSimulated && !quitting && !(sessions && sessions.active)) applyShellWindowMode();
        return res;
      });
    }).catch(() => {}).then(() => {shellGuardBusy = false;});
  }, 1000);
  if (shellGuardTimer.unref) shellGuardTimer.unref();
}

async function enterShellRuntime({ terminate = true, silent = false } = {}) {
  if (shellRuntimeActive) return { ok: true, active: true, explorerTerminated: null };
  shellRuntimeActive = true;
  logMain('shell-enter', { terminate, simulated: shellSimulated });
  let terminated = null;
  if (shellSimulated) {
    if (!silent) broadcastShell();
    return { ok: true, active: true, simulated: true, explorerTerminated: null };
  }
  applyShellWindowMode();
  startShellGuard();
  if (terminate) {
    terminated = await system.terminateExplorer().catch((err) => ({ ok: false, running: true, error: err && err.message ? err.message : String(err) }));
  }
  if (shellRuntimeActive && !shellSimulated && !(sessions && sessions.active)) {
    applyShellWindowMode();
    scheduleShellWindowReassert();
  }
  if (!silent) broadcastShell();
  return { ok: true, active: true, explorerTerminated: terminated };
}

async function exitShellRuntime({ restoreExplorer = true, silent = false } = {}) {
  const was = shellRuntimeActive;
  shellRuntimeActive = false;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.__shellGameAside = false;
  logMain('shell-exit', { was, restoreExplorer, simulated: shellSimulated });
  stopShellGuard();
  stopShellWindowReassert();
  if (shellSimulated) {
    if (!silent) broadcastShell();
    return { ok: true, active: false, simulated: true, explorer: null };
  }
  restoreNormalWindowMode();
  let explorer = null;
  if (restoreExplorer) {
    explorer = await system.ensureExplorer().catch((err) => ({ ok: false, running: false, error: err && err.message ? err.message : String(err) }));
  }
  if (!silent) broadcastShell();
  return { ok: true, active: false, wasActive: was, explorer };
}

async function initShellRuntime() {
  shellSimulated = SYSTEM_TWEAKS_OFF;
  if (shellSimulated) {
    shellRuntimeActive = false;
    return;
  }
  const info = await system.getShellMode(DATA_DIR, shellExePath()).catch(() => ({ active: false }));
  if (IS_SHELL || info.active) {
    await enterShellRuntime({ terminate: true, silent: true });
  }
}

/** Enables or disables the shell mode: registry + backup, runtime processes and window state. */
async function changeShellMode(enabled) {
  const want = Boolean(enabled);
  if (want) {
    if (shellSimulated) {
      if (!shellRuntimeActive) await enterShellRuntime({ silent: true });
      return { ok: true, shell: await currentShellInfo(), simulated: true };
    }
    const pre = await system.getShellMode(DATA_DIR, shellExePath()).catch(() => ({ active: false }));
    if (shellRuntimeActive && pre.active) return { ok: true, shell: await currentShellInfo() };
    const res = await system.setShellMode(true, { dataDir: DATA_DIR, exePath: shellExePath() });
    if (!res.ok) {
      return { ok: false, shell: await currentShellInfo(), error: res.error || T("Не удалось изменить оболочку входа Windows") };
    }
    store.mutate((draft) => {draft.settings.system.shellMode = true;});
    broadcastConfig();
    const entered = shellRuntimeActive ? { explorerTerminated: null } : await enterShellRuntime({ terminate: true, silent: true });
    const info = await currentShellInfo();
    broadcastShell();
    return { ok: true, shell: info, explorerTerminated: Boolean(entered.explorerTerminated && entered.explorerTerminated.ok) };
  }

  if (shellSimulated) {
    if (shellRuntimeActive) await exitShellRuntime({ restoreExplorer: false, silent: true });
    return { ok: true, shell: await currentShellInfo(), simulated: true };
  }

  const wasActive = shellRuntimeActive;
  const res = await system.setShellMode(false, { dataDir: DATA_DIR, exePath: shellExePath() });
  if (!res.ok) {
    return { ok: false, shell: await currentShellInfo(), error: res.error || T("Не удалось восстановить оболочку explorer.exe") };
  }
  store.mutate((draft) => {draft.settings.system.shellMode = false;});
  broadcastConfig();
  if (wasActive) {
    const exited = await exitShellRuntime({ restoreExplorer: true, silent: true });
    const info = await currentShellInfo();
    broadcastShell();
    return { ok: true, shell: info, explorer: exited.explorer };
  }
  const info = await currentShellInfo();
  broadcastShell();
  return { ok: true, shell: info };
}

// ---------- Game Bar guard ----------
// Serialises registry changes so startup / settings toggle / exit restoration never race each other.

function runGameBarTask(task) {
  const run = () => Promise.resolve().
  then(task).
  catch((err) => ({ ok: false, active: false, error: err && err.message ? err.message : String(err), errors: [String(err && err.message ? err.message : err)] }));
  const next = gameBarChain.then(run, run);
  gameBarChain = next.then(() => undefined, () => undefined);
  return next;
}

function gameBarEnabled() {
  return !store || store.get().settings.system.blockGameBar !== false;
}

function applyGameBarPreference(enabled) {
  const on = Boolean(enabled);
  if (SYSTEM_TWEAKS_OFF) return runGameBarTask(async () => ({ ok: true, active: on, skipped: true, errors: [] }));
  return runGameBarTask(() => on ?
  system.applyGameBarGuard({ dataDir: DATA_DIR, enabled: true }) :
  system.restoreGameBarGuard({ dataDir: DATA_DIR }));
}

function restoreGameBarOnExit() {
  if (SYSTEM_TWEAKS_OFF) return Promise.resolve({ ok: true, skipped: true });
  return runGameBarTask(() => system.restoreGameBarGuard({ dataDir: DATA_DIR }));
}

// ---------- Paths ----------

function assetRoot() {
  return path.join(APP_ROOT, 'assets');
}

function iconPath() {
  const candidates = [
  path.join(RESOURCES_DIR, 'icon.png'),
  path.join(assetRoot(), 'icon.png')];

  return candidates.find((p) => fs.existsSync(p)) || null;
}

function trayIconPath() {
  const candidates = [
  path.join(RESOURCES_DIR, 'tray.png'),
  path.join(RESOURCES_DIR, 'icon.png'),
  path.join(assetRoot(), 'icon.png')];

  return candidates.find((p) => fs.existsSync(p)) || null;
}

function executableForRegistry() {
  if (app.isPackaged) {
    return { exe: process.execPath, args: IS_SHELL ? '--shell' : '' };
  }
  return { exe: process.execPath, args: `"${APP_ROOT}"${IS_SHELL ? ' --shell' : ''}` };
}

function shellExePath() {
  return app.isPackaged ? process.execPath : process.execPath;
}

// ---------- Window ----------

function createWindow() {
  const cfg = store.get();
  const wantedFullscreen = Boolean(cfg.settings.interface.fullscreen) && !WINDOWED;
  const icon = iconPath();
  mainWindow = new BrowserWindow({
    width: WINDOWED ? 1600 : 1920,
    height: WINDOWED ? 900 : 1080,
    minWidth: 1024,
    minHeight: 576,
    show: false,
    frame: WINDOWED,
    fullscreen: wantedFullscreen,
    backgroundColor: '#060b07',
    title: 'X-GAME',
    icon: icon || undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  });
  if (WINDOWED) mainWindow.setMenuBarVisibility(false);
  if (!WINDOWED && cfg.settings.interface.alwaysOnTop) mainWindow.setAlwaysOnTop(true, 'screen-saver');
  Menu.setApplicationMenu(null);

  mainWindow.loadFile(path.join(APP_ROOT, 'src', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (WINDOWED) mainWindow.maximize();else
    mainWindow.show();
    if (!WINDOWED && wantedFullscreen) mainWindow.setFullScreen(true);
    if (shellRuntimeActive && !shellSimulated) applyShellWindowMode();
    mainWindow.focus();
    if (process.env.XBOX_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
    scheduleStartupCleanup();
  });

  // In real shell mode the window cannot be closed like an ordinary app: the only safe exit is
  // "Restore desktop" (or Windows shutdown / restart, which set allowShellClose).
  mainWindow.on('close', (event) => {
    if (shellRuntimeActive && !shellSimulated && !allowShellClose && !quitting) {
      logMain('close-blocked');
      event.preventDefault();
      applyShellWindowMode();
      send('shell:notice', {
        type: 'warn',
        message: T("Режим оболочки активен"),
        detail: T("Лаунчер заменяет рабочий стол. Чтобы закрыть его, сначала нажмите «Восстановить рабочий стол» в меню Guide или настройках.")
      });
    }
  });

  // The shell window must stay visible: never let Windows / explorer restart / user shortcuts
  // minimize or hide it while the launcher replaces the desktop. Intentional stepping aside while
  // a game is launched/running is flagged on the window with __shellGameAside and lasts for the whole
  // game session, so these guards (including leave-full-screen when a fullscreen window is minimized)
  // never bring the topmost launcher back over the game.
  mainWindow.on('minimize', (event) => {
    if (!shellRuntimeActive || shellSimulated || quitting || mainWindow.__shellGameAside) return;
    try {event.preventDefault();} catch {/* ignore */}
    setTimeout(() => {
      if (shellRuntimeActive && !shellSimulated && !quitting && !shellGameAsideActive() && !(sessions && sessions.active)) applyShellWindowMode();
    }, 30);
  });
  mainWindow.on('leave-full-screen', () => {
    if (!shellRuntimeActive || shellSimulated || quitting || shellGameAsideActive()) return;
    if (sessions && sessions.active && sessions.active.hidden) return;
    setTimeout(() => {
      if (shellRuntimeActive && !shellSimulated && !quitting && !shellGameAsideActive() && !(sessions && sessions.active && sessions.active.hidden)) applyShellWindowMode();
    }, 80);
  });
  mainWindow.on('hide', () => {
    if (!shellRuntimeActive || shellSimulated || quitting) return;
    logMain('window-hidden', { aside: shellGameAsideActive(), active: Boolean(sessions && sessions.active) });
    if (shellGameAsideActive()) return;
    if (sessions && sessions.active && sessions.active.hidden) return;
    setTimeout(() => {
      if (shellRuntimeActive && !shellSimulated && !quitting && !shellGameAsideActive() && !(sessions && sessions.active && sessions.active.hidden)) applyShellWindowMode();
    }, 50);
  });

  disableWindowAnimations(mainWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // The window is the whole desktop in shell mode: if its renderer dies or hangs, recover instead of
  // leaving a blank dark window over an empty desktop.
  let unresponsiveTimer = null;
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logMain('render-process-gone', { reason: details.reason, exitCode: details.exitCode });
    if (quitting || !mainWindow || mainWindow.isDestroyed()) return;
    // reload() can stay dead after a hard crash: load the UI again from disk.
    setTimeout(() => {
      if (quitting || !mainWindow || mainWindow.isDestroyed()) return;
      try { mainWindow.loadFile(path.join(APP_ROOT, 'src', 'renderer', 'index.html')); } catch {/* ignore */}
      if (shellRuntimeActive && !shellSimulated) setTimeout(() => applyShellWindowMode(), 400);
    }, 300);
  });
  mainWindow.webContents.on('unresponsive', () => {
    logMain('render-unresponsive');
    if (unresponsiveTimer) clearTimeout(unresponsiveTimer);
    unresponsiveTimer = setTimeout(() => {
      unresponsiveTimer = null;
      if (quitting || !mainWindow || mainWindow.isDestroyed()) return;
      logMain('render-unresponsive-reload');
      try { mainWindow.webContents.reload(); } catch {/* ignore */}
    }, 15000);
  });
  mainWindow.webContents.on('responsive', () => {
    if (unresponsiveTimer) {clearTimeout(unresponsiveTimer);unresponsiveTimer = null;}
    logMain('render-responsive');
  });

  // Never navigate away from the local app; external links open in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    }
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      if (!WINDOWED) {
        event.preventDefault();
        // In shell mode the launcher always stays fullscreen (F11 must not reveal the empty desktop).
        if (shellRuntimeActive && !shellSimulated) {applyShellWindowMode();return;}
        toggleFullscreen();
      }
    }
  });
}

function showLauncher() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  resetOpacity(mainWindow);
  try {
    if (shellRuntimeActive && !shellSimulated && !WINDOWED) {
      // Explicit request (tray / hotkey / second instance): bring the launcher back even if a game
      // is currently running; the game can be returned to from the tray menu.
      mainWindow.__shellGameAside = false;
      applyShellWindowMode({ force: true });
      return;
    }
    mainWindow.setSkipTaskbar(false);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    if (!WINDOWED && mainWindow.isFullScreen()) mainWindow.setFullScreen(true);
    mainWindow.moveTop();
    mainWindow.focus();
  } catch {/* ignore */}
}

// ---------- Smooth launcher <-> game transitions (PS button) ----------
//
// Windows' own minimize/restore animation is turned off for the launcher window, so showing it and stepping
// aside are instant and only the opacity fade below is visible:
//   game -> Home: the window is shown fully transparent, the page paints its first frame, the window fades in
//                 over the game, and only then is the game minimized behind the opaque launcher;
//   Home -> game: the game is restored and focused behind the opaque, topmost launcher first, then the launcher
//                 fades out revealing the running game (never the desktop) and is minimized instantly.

const FADE_IN_MS = 300;
const FADE_OUT_MS = 260;
let fadeState = null;
let opacityRestoreTimer = null;

const transitionDelay = (ms) => new Promise((r) => setTimeout(r, ms));

/** DWMWA_TRANSITIONS_FORCEDISABLED for the window: no system zoom animation on minimize/restore. */
function disableWindowAnimations(win) {
  if (process.platform !== 'win32' || !win || win.isDestroyed() || win.__noAnimations) return;
  win.__noAnimations = true;
  try {
    const buf = win.getNativeWindowHandle();
    const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : String(buf.readUInt32LE(0));
    const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -TypeDefinition \'using System; using System.Runtime.InteropServices; public static class XpcDwm { [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size); }\'',
    '$v = 1',
    `Write-Output ([XpcDwm]::DwmSetWindowAttribute([IntPtr][Int64]${hwnd}, 3, [ref]$v, 4))`].
    join('\n');
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true, timeout: 15000 }, (err, stdout) => {
      const code = String(stdout || '').trim();
      logMain('window-animations-off', { ok: !err && code === '0', code, error: err ? err.message : null });
    });
  } catch (err) {
    logMain('window-animations-off', { ok: false, error: err && err.message ? err.message : String(err) });
  }
}

/** Resolves once the page has painted a frame after the window became visible (or after a short timeout). */
function waitForPaint(win, ms = 160) {
  let js;
  try {
    js = win.webContents.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))', false).catch(() => false);
  } catch {
    js = Promise.resolve(false);
  }
  return Promise.race([js, transitionDelay(ms)]);
}

function cancelFade() {
  if (opacityRestoreTimer) {clearTimeout(opacityRestoreTimer);opacityRestoreTimer = null;}
  if (!fadeState) return;
  clearInterval(fadeState.timer);
  const done = fadeState.resolve;
  fadeState = null;
  done();
}

/** Animates the window opacity on a high-resolution clock; a new fade cancels the previous one. */
function fadeWindow(win, to, ms) {
  cancelFade();
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) {resolve();return;}
    let from = 1;
    try {from = win.getOpacity();} catch {from = 1;}
    if (ms <= 0 || Math.abs(from - to) < 0.01) {
      try {win.setOpacity(to);} catch {/* ignore */}
      resolve();
      return;
    }
    const start = performance.now();
    // Fade-in decelerates (the screen "arrives"), fade-out is a soft ease-in-out.
    const ease = to > from ?
    (t) => 1 - Math.pow(1 - t, 3) :
    (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    let last = -1;
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / ms);
      const value = Math.round((from + (to - from) * ease(t)) * 1000) / 1000;
      if (value !== last) {
        last = value;
        try {if (!win.isDestroyed()) win.setOpacity(value);} catch {/* ignore */}
      }
      if (t >= 1 && fadeState && fadeState.timer === timer) cancelFade();
    };
    const timer = setInterval(tick, 8);
    fadeState = { timer, resolve };
    tick();
  });
}

function resetOpacity(win) {
  cancelFade();
  try {if (win && !win.isDestroyed() && win.getOpacity() !== 1) win.setOpacity(1);} catch {/* ignore */}
}

// PS during a game: the launcher Home screen fades in over the game (the game is minimized afterwards).
// The session stays active, so the shell guards keep treating this as an intentional state.
async function showLauncherOverGame() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const win = mainWindow;
  disableWindowAnimations(win);
  try {
    cancelFade();
    win.setOpacity(0);
    if (shellRuntimeActive && !shellSimulated && !WINDOWED) {
      win.__shellGameAside = false;
      applyShellWindowMode({ force: true });
    } else {
      win.setSkipTaskbar(false);
      if (win.isMinimized()) win.restore();
      win.show();
      // Temporarily topmost so a fullscreen game cannot cover Home; hideForGame() drops it again.
      if (!WINDOWED) win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop();
      win.focus();
    }
  } catch {
    resetOpacity(win);
    return;
  }
  // The page animation starts together with the fade, after the first frame is on screen (no half-drawn Home).
  send('ui:transition', { kind: 'enter' });
  await waitForPaint(win);
  if (win.isDestroyed()) return;
  await fadeWindow(win, 1, FADE_IN_MS);
}

// Back to the game: the game is brought back behind the launcher (beforeFade), the launcher fades out over it
// and then steps aside (minimized for the game session).
async function stepAsideWithFade({ beforeFade = null } = {}) {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  disableWindowAnimations(win);
  let visible = false;
  try {visible = Boolean(win && win.isVisible() && !win.isMinimized());} catch {visible = false;}
  const reveal = () => beforeFade ? Promise.resolve().then(beforeFade).catch(() => {}) : Promise.resolve();
  if (visible) {
    // Keep the launcher above the game while the game window is restored and repaints behind it.
    if (!WINDOWED) {try {win.setAlwaysOnTop(true, 'screen-saver');} catch {/* ignore */}}
    await Promise.race([reveal(), transitionDelay(1500)]);
    send('ui:transition', { kind: 'leave' });
    await fadeWindow(win, 0, FADE_OUT_MS);
  } else {
    await reveal();
  }
  sessions.hideForGame();
  if (!win) return;
  // Restore full opacity once the window is minimized, so every other way of showing it stays visible.
  if (opacityRestoreTimer) clearTimeout(opacityRestoreTimer);
  opacityRestoreTimer = setTimeout(() => {
    opacityRestoreTimer = null;
    if (!fadeState) {
      try {if (!win.isDestroyed()) win.setOpacity(1);} catch {/* ignore */}
    }
  }, 450);
}

function quickResumeData() {
  const cfg = store.get();
  const profile = (cfg.profiles || []).find((p) => p.id === cfg.activeProfileId) || (cfg.profiles || [])[0] || null;
  const lib = libraryCache || gameService.buildLibrary(cfg);
  const byId = new Map((lib && lib.games || []).map((g) => [g.id, g]));
  const recent = (profile && profile.recent || []).
  map((id) => byId.get(id)).
  filter((g) => g && g.installed).
  map((g) => ({ id: g.id, title: g.title || '', cover: g.coverDataUrl || g.cover || g.heroDataUrl || g.hero || '', accent: g.accent || '', playtimeMs: Number(g.playtimeMs) || 0 }));
  let capture = null;
  let unread = 0;
  if (qrServices) {
    capture = qrServices.captureInfo();
    unread = qrServices.unreadCount();
  }
  let pad = null;
  try {
    const info = bridge ? bridge.getInfo() : null;
    if (info) pad = { connected: Boolean(info.connected), battery: Number.isFinite(Number(info.battery)) && info.battery !== null ? Number(info.battery) : null };
  } catch {pad = null;}
  return {
    recent,
    language: cfg.settings && cfg.settings.interface && cfg.settings.interface.language === 'ru' ? 'ru' : 'en',
    profile: profile ? { id: profile.id, name: profile.name || '', avatar: typeof profile.avatar === 'string' ? profile.avatar : '', accent: profile.accent } : null,
    capture,
    unread,
    pad
  };
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {mainWindow.webContents.send(channel, payload);} catch {/* ignore */}
  }
}

function broadcastConfig() {
  send('config:changed', store.get());
}

function refreshLibrary({ broadcast = true } = {}) {
  const before = store.get();
  libraryCache = gameService.buildLibrary(before);
  // Drop pins / favourites / recent references to games that are no longer in the library
  // (e.g. removed catalog demo entries or a game uninstalled in Steam/Epic).
  const after = pruneProfileRefs(libraryCache);
  if (after !== before) broadcastConfig();
  if (broadcast) send('library:changed', libraryCache);
  return libraryCache;
}

/** Removes ids that no longer exist in the installed library from profile lists and overrides. */
function pruneProfileRefs(lib) {
  const ids = new Set(lib && Array.isArray(lib.allIds) ? lib.allIds : (lib && lib.games || []).map((g) => g.id));
  const cfg = store.get();
  const stale = (arr) => Array.isArray(arr) && arr.some((id) => !ids.has(id));
  const profiles = cfg.profiles || [];
  const staleOverrides = Object.keys(cfg.gameOverrides || {}).some((id) => !ids.has(id));
  if (!staleOverrides && !profiles.some((p) => stale(p.pinned) || stale(p.favorites) || stale(p.recent))) return cfg;
  return store.mutate((draft) => {
    for (const p of draft.profiles) {
      p.pinned = (p.pinned || []).filter((id) => ids.has(id));
      p.favorites = (p.favorites || []).filter((id) => ids.has(id));
      p.recent = (p.recent || []).filter((id) => ids.has(id));
    }
    for (const id of Object.keys(draft.gameOverrides || {})) {
      if (!ids.has(id)) delete draft.gameOverrides[id];
    }
  });
}

function setFullscreen(enabled) {
  if (!mainWindow || WINDOWED) return false;
  const shellLocked = Boolean(shellRuntimeActive && !shellSimulated);
  const on = shellLocked || Boolean(enabled);
  mainWindow.setFullScreen(on);
  if (on) mainWindow.setAlwaysOnTop(Boolean(shellLocked || store.get().settings.interface.alwaysOnTop), 'screen-saver');
  return on;
}

// ---------- Tray & shortcuts ----------

function rebuildTrayMenu() {
  if (!tray) return;
  const state = sessions ? sessions.getPublicState() : { phase: 'idle' };
  const items = [
  { label: T("Открыть X-GAME"), click: () => showLauncher() }];

  if (state.phase !== 'idle' && state.phase !== 'exited') {
    const title = state.title || T("игра");
    if (state.phase === 'running') {
      items.push({ label: T`Вернуться в ${title}`, click: () => {if (state.gameId) focusRunningGame(state.gameId);} });
      items.push({ label: T`Закрыть ${title}`, click: () => {sessions.stop().catch(() => {});} });
    } else {
      items.push({ label: T`Отменить запуск (${title})`, click: () => {sessions.stop().catch(() => {});} });
    }
  }
  items.push({ type: 'separator' });
  if (shellRuntimeActive && !shellSimulated) {
    // While the launcher replaces the desktop, "Quit" is not offered without restoring explorer first.
    items.push({ label: T("Восстановить рабочий стол"), click: () => {changeShellMode(false).catch(() => {});} });
  } else {
    items.push({ label: T("Выход"), click: () => {quitting = true;allowShellClose = true;app.quit();} });
  }
  tray.setContextMenu(Menu.buildFromTemplate(items));
  tray.setToolTip(state.phase === 'running' && state.title ? `X-GAME — ${state.title}` : shellRuntimeActive ? T("X-GAME — режим оболочки") : 'X-GAME');
}

function focusRunningGame(gameId) {
  const cfg = store.get();
  const game = gameService.findGame(gameId, cfg);
  const names = game && game.processNames && game.processNames.length ? game.processNames : [];
  const tryFocus = async () => {
    if (names.length) {
      await pm.focusProcessWindow(names).catch(() => {});
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          if (shellRuntimeActive && !shellSimulated && !WINDOWED) {
            // Step aside and let the game take the foreground instead of staying topmost: just minimize
            // the launcher into the background (no hide()) for the whole game session.
            mainWindow.__shellGameAside = true;
            mainWindow.setAlwaysOnTop(false);
            mainWindow.setSkipTaskbar(true);
            mainWindow.minimize();
          } else {
            mainWindow.minimize();
          }
        } catch {/* ignore */}
      }
      return;
    }
    if (shellRuntimeActive) {
      // explorer.exe is not running in shell mode: bring the launcher itself back instead of the desktop.
      showLauncher();
      return;
    }
    system.openDesktop();
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {mainWindow.minimize();} catch {/* ignore */}
    }
  };
  tryFocus();
}

function createTray() {
  const icon = trayIconPath();
  if (!icon) return;
  try {
    const img = nativeImage.createFromPath(icon);
    tray = new Tray(img.resize({ width: 32, height: 32 }));
    tray.on('click', () => showLauncher());
    tray.on('double-click', () => showLauncher());
    rebuildTrayMenu();
  } catch (err) {
    tray = null;
  }
}

function registerShortcuts() {
  try {
    globalShortcut.register('CommandOrControl+Alt+X', () => showLauncher());
  } catch {/* ignore */}
}

// ---------- Startup cleanup ----------

function scheduleStartupCleanup() {
  if (NO_CLEANUP) return;
  const cfg = store.get();
  const gm = cfg.settings.gameMode;
  if (!gm.cleanupOnStart || gm.aggressiveness === 'off') return;
  cleanupTimer = setTimeout(async () => {
    cleanupTimer = null;
    if (sessions && sessions.active) return;
    try {
      const summary = await pm.runCleanup({
        mode: gm.aggressiveness,
        extraKillList: gm.extraKillList,
        reason: 'startup',
        extraProtectedNames: ['DS4Windows.exe']
      });
      send('cleanup:result', summary);
    } catch (err) {
      send('cleanup:result', { mode: gm.aggressiveness, reason: 'startup', closed: [], failed: 0, freedMb: 0, error: err.message });
    }
  }, 2500);
  if (cleanupTimer.unref) cleanupTimer.unref();
}

// ---------- IPC ----------

function registerIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        return await fn(event, ...args);
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    });
  };

  handle('app:bootstrap', async () => {
    let config = store.get();
    libraryCache = gameService.buildLibrary(config);
    const pruned = pruneProfileRefs(libraryCache);
    if (pruned !== config) config = pruned;
    const sysStatus = await monitor.refresh().catch(() => monitor.get());
    const regShell = await system.getShellMode(DATA_DIR, shellExePath()).catch(() => ({ active: false, currentShell: 'explorer.exe', backup: null }));
    const shellInfo = shellStateInfo(regShell);
    const autostart = await system.getAutostart().catch(() => false);
    return {
      ok: true,
      app: {
        name: 'X-GAME',
        version: app.getVersion(),
        isPackaged: app.isPackaged,
        isShell: Boolean(IS_SHELL || shellRuntimeActive),
        windowed: WINDOWED,
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        platform: `${system.getShellSetting ? 'Windows' : ''} ${require('os').release()}`.trim(),
        hostname: require('os').hostname(),
        dataDir: DATA_DIR,
        logsDir: path.join(DATA_DIR, 'logs'),
        assetBase: assetRoot(),
        dev: IS_DEV,
        tweaksOff: SYSTEM_TWEAKS_OFF,
        skipProfilePicker: process.env.XBOX_SKIP_PROFILE_PICKER === '1',
        skipOnboarding: process.env.XBOX_SKIP_ONBOARDING === '1' || process.env.XBOX_SKIP_PROFILE_PICKER === '1',
        fastBoot: process.env.XBOX_FAST_BOOT === '1'
      },
      config,
      library: libraryCache,
      system: sysStatus,
      ds4: bridge.getInfo(),
      shell: shellInfo,
      autostart,
      ds4Windows: {
        detectedPath: gameService.resolveDs4Windows(config) || '',
        configuredPath: config.settings.ds4.path || ''
      },
      session: sessions.getPublicState()
    };
  });

  handle('settings:update', async (event, section, values) => {
    if (!section || typeof values !== 'object' || values === null) return { ok: false, error: 'bad-args' };
    if (section === 'system' && 'blockGameBar' in values) {
      const enabled = values.blockGameBar !== false;
      const gameBar = await applyGameBarPreference(enabled);
      if (!gameBar.ok) {
        return { ok: false, error: gameBar.error || T("Не удалось изменить параметры Game Bar"), gameBar };
      }
      values = { ...values, blockGameBar: enabled };
    }
    const cfg = store.mutate((draft) => {
      if (!draft.settings[section]) draft.settings[section] = {};
      Object.assign(draft.settings[section], values);
    });
    if (section === 'interface' && 'language' in values) i18n.setLang(cfg.settings.interface.language);
    if (section === 'interface' && mainWindow && !WINDOWED) {
      if ('fullscreen' in values) setFullscreen(values.fullscreen);
      if ('alwaysOnTop' in values) mainWindow.setAlwaysOnTop(Boolean(shellRuntimeActive && !shellSimulated || cfg.settings.interface.alwaysOnTop && (!cfg.settings.interface.fullscreen || mainWindow.isFullScreen())), 'screen-saver');
    }
    broadcastConfig();
    return { ok: true, config: cfg };
  });

  handle('profile:switch', async (event, profileId) => {
    // Cannot switch profiles during a game session
    if (sessions && sessions.active) {
      return { ok: false, error: T("Невозможно переключиться, пока запущена игра") };
    }
    let removedGuests = [];
    const cfg = store.mutate((draft) => {
      if (!draft.profiles.some((p) => p.id === profileId)) return;
      draft.activeProfileId = profileId;
      // Guest profiles are temporary: drop them as soon as another profile signs in.
      const isGuest = (p) => String(p.tag || '').toUpperCase() === 'GUEST';
      removedGuests = draft.profiles.filter((p) => p.id !== profileId && isGuest(p)).map((p) => p.id);
      if (removedGuests.length) draft.profiles = draft.profiles.filter((p) => !removedGuests.includes(p.id));
    });
    // Update capture engine for the new profile
    if (qrServices) qrServices.setProfileId(profileId);
    // Library (own games, hidden games, play time) and media are per player.
    try {refreshLibrary();} catch {/* ignore */}
    broadcastConfig();
    send('media:changed', { profile: profileId });
    return { ok: true, config: store.get(), library: libraryCache, removedGuests };
  });

  // Hides a detected (Steam / Epic) game from the active player's library, or brings it back.
  handle('library:setHidden', async (event, gameId, hide) => {
    const id = String(gameId || '');
    if (!id) return { ok: false, error: T("Игра не найдена") };
    store.mutate((draft) => {
      const p = draft.profiles.find((x) => x.id === draft.activeProfileId) || draft.profiles[0];
      const list = (p.hiddenGames || []).filter((x) => x !== id);
      if (hide) {
        list.push(id);
        p.pinned = (p.pinned || []).filter((x) => x !== id);
      }
      p.hiddenGames = list;
    });
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: store.get(), library: lib };
  });

  handle('profile:update', async (event, profileId, patch) => {
    const allowed = ['name', 'tag', 'gamerscore', 'avatar', 'accent', 'background', 'backgroundDataUrl', 'animatedBackground'];
    const cfg = store.mutate((draft) => {
      const p = draft.profiles.find((x) => x.id === profileId);
      if (!p) return;
      for (const key of allowed) {
        if (patch && key in patch) p[key] = patch[key];
      }
    });
    broadcastConfig();
    return { ok: true, config: cfg };
  });

  handle('profile:create', async (event, name) => {
    const id = `p${Date.now().toString(36)}`;
    const avatars = ['astro', 'cat', 'robot', 'panda', 'planet', 'ninja', 'owl', 'racer', 'orb', 'fox', 'ghost', 'bolt', 'crown', 'leaf', 'star', 'wave'];
    const cfg = store.mutate((draft) => {
      draft.profiles.push({
        id,
        name: String(name || T("Новый игрок")).slice(0, 24) || T("Новый игрок"),
        tag: 'XGAME',
        gamerscore: 0,
        avatar: avatars[draft.profiles.length % avatars.length],
        accent: '#9bf00b',
        background: 'emerald',
        pinned: [],
        favorites: [],
        recent: [],
        autoSignIn: false,
        createdAt: new Date().toISOString()
      });
      draft.activeProfileId = id;
    });
    broadcastConfig();
    return { ok: true, config: cfg, profileId: id };
  });

  // Finishes the first-run setup: creates the player profile with the chosen look and marks setup as done.
  // The seeded demo profiles are removed in the same update, so the config ends up with a single real player.
  handle('onboarding:complete', async (event, payload) => {
    const data = payload && typeof payload === 'object' ? payload : {};
    const language = data.language === 'ru' ? 'ru' : data.language === 'en' ? 'en' : null;
    const profile = data.profile && typeof data.profile === 'object' ? data.profile : null;
    const removeIds = new Set((Array.isArray(data.removeProfileIds) ? data.removeProfileIds : []).map((x) => String(x)));
    const avatars = ['astro', 'cat', 'robot', 'panda', 'planet', 'ninja', 'owl', 'racer', 'orb', 'fox', 'ghost', 'bolt', 'crown', 'leaf', 'star', 'wave'];
    const backgrounds = ['emerald', 'midnight', 'violet', 'ember', 'arctic', 'aurora', 'dunes', 'orbit', 'city'];
    let profileId = null;
    const cfg = store.mutate((draft) => {
      draft.onboarding = { done: true, version: 1 };
      if (language) draft.settings.interface.language = language;
      if (!profile) return;
      const id = `p${Date.now().toString(36)}`;
      const name = String(profile.name || '').trim().slice(0, 24) || T("Игрок");
      const legacyTag = String(profile.tag || '').trim().toUpperCase();
      const rawTag = legacyTag === 'XBOX' || legacyTag === 'XPC' ? 'XGAME' : profile.tag;
      const tag = String(rawTag || 'XGAME').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').slice(0, 10) || 'XGAME';
      const avatar = avatars.includes(String(profile.avatar)) ? String(profile.avatar) : 'astro';
      const accent = /^#[0-9a-fA-F]{6}$/.test(String(profile.accent)) ? String(profile.accent) : '#9bf00b';
      const rawBackground = String(profile.background) === 'seriesx' ? 'emerald' : String(profile.background);
      const background = backgrounds.includes(rawBackground) ? rawBackground : 'emerald';
      draft.profiles.push({
        id, name, tag, gamerscore: 0, avatar, accent, background,
        backgroundDataUrl: '', animatedBackground: '',
        pinned: [], favorites: [], recent: [],
        autoSignIn: true, hiddenGames: [], stats: {},
        createdAt: new Date().toISOString()
      });
      draft.profiles = draft.profiles.filter((p) => p.id === id || !removeIds.has(p.id));
      draft.activeProfileId = id;
      profileId = id;
    });
    if (language) i18n.setLang(language);
    const activeId = cfg.activeProfileId;
    if (qrServices && activeId) qrServices.setProfileId(activeId);
    try {refreshLibrary();} catch {/* ignore */}
    broadcastConfig();
    send('media:changed', { profile: activeId });
    return { ok: true, config: store.get(), library: libraryCache, profileId: profileId || activeId };
  });

  handle('profile:delete', async (event, profileId) => {
    if (store.get().profiles.length <= 1) return { ok: false, error: T("Нельзя удалить единственный профиль") };
    let newActive = null;
    const cfg = store.mutate((draft) => {
      draft.profiles = draft.profiles.filter((p) => p.id !== profileId);
      if (draft.activeProfileId === profileId) draft.activeProfileId = draft.profiles[0].id;
      newActive = draft.activeProfileId;
    });
    broadcastConfig();
    return { ok: true, config: cfg, activeProfileId: newActive };
  });

  handle('profile:togglePin', async (event, gameId) => {
    let pinned = false;
    const cfg = store.mutate((draft) => {
      const p = draft.profiles.find((x) => x.id === draft.activeProfileId) || draft.profiles[0];
      if (p.pinned.includes(gameId)) p.pinned = p.pinned.filter((id) => id !== gameId);else
      {p.pinned = [...p.pinned, gameId].slice(0, 12);pinned = true;}
    });
    broadcastConfig();
    return { ok: true, config: cfg, pinned };
  });

  handle('profile:toggleFavorite', async (event, gameId) => {
    let favorite = false;
    const cfg = store.mutate((draft) => {
      const p = draft.profiles.find((x) => x.id === draft.activeProfileId) || draft.profiles[0];
      if (p.favorites.includes(gameId)) p.favorites = p.favorites.filter((id) => id !== gameId);else
      {p.favorites = [...p.favorites, gameId].slice(0, 40);favorite = true;}
    });
    broadcastConfig();
    return { ok: true, config: cfg, favorite };
  });

  handle('library:refresh', async () => {
    const lib = refreshLibrary();
    return { ok: true, library: lib };
  });

  handle('library:setDs4', async (event, gameId, value) => {
    const cfg = store.mutate((draft) => {
      const ov = draft.gameOverrides[gameId] || {};
      ov.useDs4Windows = Boolean(value);
      draft.gameOverrides[gameId] = ov;
    });
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: cfg, library: lib };
  });

  // Custom cover image chosen by the user (local games store it in localGames, detected games in overrides).
  handle('library:setCover', async (event, gameId, dataUrl) => {
    const id = String(gameId || '');
    const libNow = gameService.buildLibrary(store.get());
    const game = libNow.games.find((g) => g.id === id);
    if (!game) return { ok: false, error: T("Игра не найдена в библиотеке") };
    const raw = dataUrl == null ? '' : String(dataUrl);
    const cover = raw ? gameService.validCover(raw) : '';
    if (raw && !cover) return { ok: false, error: T("Некорректное изображение обложки") };
    const cfg = store.mutate((draft) => {
      if (game.isLocal) {
        const entry = (draft.localGames || []).find((g) => g.id === id);
        if (entry) entry.coverDataUrl = cover;
        const ov = draft.gameOverrides[id];
        if (ov) {delete ov.coverDataUrl;if (!Object.keys(ov).length) delete draft.gameOverrides[id];}
      } else {
        const ov = draft.gameOverrides[id] || {};
        if (cover) ov.coverDataUrl = cover;else
        delete ov.coverDataUrl;
        if (Object.keys(ov).length) draft.gameOverrides[id] = ov;else
        delete draft.gameOverrides[id];
      }
    });
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: cfg, library: lib };
  });

  // Custom wide 16:9 image chosen by the user for the Home screen: stored either as the profile wallpaper
  // (fallback when the selected game has no cover) or as a per-game Home cover override.
  handle('library:setHero', async (event, gameId, dataUrl) => {
    const id = String(gameId || '');
    const libNow = gameService.buildLibrary(store.get());
    const game = libNow.games.find((g) => g.id === id);
    if (!game) return { ok: false, error: T("Игра не найдена в библиотеке") };
    const raw = dataUrl == null ? '' : String(dataUrl);
    const hero = raw ? gameService.validHero(raw) : '';
    if (raw && !hero) return { ok: false, error: T("Некорректное изображение обложки главного экрана") };
    const cfg = store.mutate((draft) => {
      if (game.isLocal) {
        const entry = (draft.localGames || []).find((g) => g.id === id);
        if (entry) entry.heroDataUrl = hero;
        const ov = draft.gameOverrides[id];
        if (ov) {delete ov.heroDataUrl;if (!Object.keys(ov).length) delete draft.gameOverrides[id];}
      } else {
        const ov = draft.gameOverrides[id] || {};
        if (hero) ov.heroDataUrl = hero;else
        delete ov.heroDataUrl;
        if (Object.keys(ov).length) draft.gameOverrides[id] = ov;else
        delete draft.gameOverrides[id];
      }
    });
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: cfg, library: lib };
  });

  // Background music for a game on the Home screen (PS5-style theme music while the game is selected).
  // The chosen audio file is copied into the launcher data directory; only its safe name is stored.
  handle('library:pickMusic', async (event, gameId) => {
    const id = String(gameId || '');
    const game = findAnyLibraryGame(id);
    if (!game) return { ok: false, error: T("Игра не найдена в библиотеке") };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: T("Выберите фоновую музыку для игры"),
      properties: ['openFile'],
      filters: [{ name: T("Аудиофайлы"), extensions: MUSIC_EXTS }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    const ext = path.extname(file).slice(1).toLowerCase();
    if (!MUSIC_EXTS.includes(ext)) return { ok: false, error: T("Поддерживаются MP3, WAV, OGG, FLAC, M4A, AAC и Opus") };
    let stat;
    try {stat = fs.statSync(file);} catch {return { ok: false, error: T("Файл не найден") };}
    if (!stat.isFile() || stat.size <= 0) return { ok: false, error: T("Некорректный аудиофайл") };
    if (stat.size > MAX_MUSIC_BYTES) return { ok: false, error: T("Файл слишком большой (максимум 40 МБ)") };
    try {fs.mkdirSync(MUSIC_DIR, { recursive: true });} catch {/* ignore */}
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 50) || 'game';
    const name = `${safeId}-${Date.now().toString(36)}.${ext}`;
    try {fs.copyFileSync(file, path.join(MUSIC_DIR, name));} catch (err) {
      return { ok: false, error: err && err.message ? err.message : T("Не удалось добавить фоновую музыку") };
    }
    const oldFiles = [];
    let cfg;
    try {
      cfg = store.mutate((draft) => {
        if (game.isLocal) {
          const entry = (draft.localGames || []).find((g) => g.id === id);
          if (entry) {
            if (entry.musicFile && entry.musicFile !== name) oldFiles.push(entry.musicFile);
            entry.musicFile = name;
            entry.musicName = gameService.validMusicName(path.basename(file));
          }
          const ov = draft.gameOverrides[id];
          if (ov) {
            if (ov.musicFile && ov.musicFile !== name) oldFiles.push(ov.musicFile);
            delete ov.musicFile;delete ov.musicName;
            if (!Object.keys(ov).length) delete draft.gameOverrides[id];
          }
        } else {
          const ov = draft.gameOverrides[id] || {};
          if (ov.musicFile && ov.musicFile !== name) oldFiles.push(ov.musicFile);
          ov.musicFile = name;
          ov.musicName = gameService.validMusicName(path.basename(file));
          draft.gameOverrides[id] = ov;
        }
      });
    } catch (err) {
      removeMusicFile(name);
      return { ok: false, error: err && err.message ? err.message : T("Не удалось добавить фоновую музыку") };
    }
    for (const old of oldFiles) removeMusicFile(old);
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: cfg, library: lib, gameId: id, musicFile: name, musicName: gameService.validMusicName(path.basename(file)) };
  });

  handle('library:clearMusic', async (event, gameId) => {
    const id = String(gameId || '');
    const oldFiles = [];
    let cfg;
    try {
      cfg = store.mutate((draft) => {
        const entry = (draft.localGames || []).find((g) => g.id === id);
        if (entry && entry.musicFile) {oldFiles.push(entry.musicFile);delete entry.musicFile;delete entry.musicName;}
        const ov = draft.gameOverrides[id];
        if (ov) {
          if (ov.musicFile) oldFiles.push(ov.musicFile);
          delete ov.musicFile;delete ov.musicName;
          if (!Object.keys(ov).length) delete draft.gameOverrides[id];
        }
      });
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : T("Не удалось убрать фоновую музыку") };
    }
    for (const old of oldFiles) removeMusicFile(old);
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: cfg, library: lib };
  });

  handle('library:musicUrl', async (event, gameId) => {
    const id = String(gameId || '');
    const game = findAnyLibraryGame(id);
    const file = game && game.musicFile ? String(game.musicFile) : '';
    if (!file || !MUSIC_FILE_RE.test(file)) return { ok: false };
    const full = path.join(MUSIC_DIR, file);
    try {if (!fs.statSync(full).isFile()) return { ok: false };} catch {return { ok: false };}
    return { ok: true, url: pathToFileURL(full).href };
  });

  handle('game:launch', async (event, gameId) => {
    return sessions.launch(gameId);
  });

  handle('game:stop', async () => {
    return sessions.stop();
  });

  handle('ingame:state', async () => ingame ? ingame.getState() : { mode: 'idle', overlayOpen: false, gameId: null, title: '' });
  handle('ingame:resume', async () => ingame ? ingame.requestResume() : { ok: false, error: T("Недоступно") });
  handle('ingame:home', async () => ingame ? ingame.requestHome() : { ok: false, error: T("Недоступно") });

  handle('library:pickExe', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: T("Выберите исполняемый файл игры"),
      properties: ['openFile'],
      filters: [{ name: T("Программы"), extensions: ['exe', 'bat', 'cmd', 'lnk'] }, { name: T("Все файлы"), extensions: ['*'] }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    const ext = path.extname(file).toLowerCase();
    let base = path.basename(file, ext);
    try {
      if (ext === '.exe') {
        const { execFileSync } = require('child_process');
        const script = `(Get-Item -LiteralPath ${require('./ps').psLiteral(file)} -ErrorAction SilentlyContinue).VersionInfo.FileDescription`;
        const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 5000, windowsHide: true });
        if (out && out.trim()) base = out.trim();
      }
    } catch {/* ignore */}
    return { ok: true, path: file, suggestedTitle: base.slice(0, 60), processName: path.basename(file) };
  });

  async function pickWideImage(title) {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: title || T("Выберите широкое изображение 16:9"),
      properties: ['openFile'],
      filters: [{ name: T("Изображения"), extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    const MAX_CHARS = 1200000;
    try {
      const stat = fs.statSync(file);
      if (stat.size > 12 * 1024 * 1024) return { ok: false, error: T("Файл слишком большой (максимум 12 МБ)") };
      let buffer = fs.readFileSync(file);
      try {
        const sharp = require('sharp');
        buffer = await sharp(buffer).resize(1600, 900, { fit: 'cover', position: 'centre' }).jpeg({ quality: 80 }).toBuffer();
        return { ok: true, dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}` };
      } catch {
        const ext = path.extname(file).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`;
        if (dataUrl.length > MAX_CHARS) return { ok: false, error: T("Изображение слишком большое — выберите файл меньшего размера или установите модуль sharp") };
        return { ok: true, dataUrl };
      }
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  handle('profile:pickBackground', async () => pickWideImage(T("Выберите фон главного экрана (изображение 16:9)")));
  handle('library:pickHero', async () => pickWideImage(T("Выберите обложку главного экрана для игры (изображение 16:9)")));

  handle('library:pickCover', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: T("Выберите обложку игры (изображение)"),
      properties: ['openFile'],
      filters: [{ name: T("Изображения"), extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    try {
      const stat = fs.statSync(file);
      if (stat.size > 6 * 1024 * 1024) return { ok: false, error: T("Файл слишком большой (максимум 6 МБ)") };
      let buffer = fs.readFileSync(file);
      try {
        const sharp = require('sharp');
        buffer = await sharp(buffer).resize(480, 720, { fit: 'cover', position: 'centre' }).jpeg({ quality: 82 }).toBuffer();
        return { ok: true, dataUrl: `data:image/jpeg;base64,${buffer.toString('base64')}` };
      } catch {
        const mime = /\.png$/i.test(file) ? 'image/png' : 'image/jpeg';
        return { ok: true, dataUrl: `data:${mime};base64,${buffer.toString('base64')}` };
      }
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  handle('library:addLocal', async (event, payload) => {
    if (!payload || typeof payload.path !== 'string' || !payload.path) return { ok: false, error: T("Не выбран файл") };
    if (!fs.existsSync(payload.path)) return { ok: false, error: T("Файл не найден") };
    const id = `local-${Date.now().toString(36)}`;
    let addedId = id;
    const cfg = store.mutate((draft) => {
      // Avoid duplicates by path.
      const existing = draft.localGames.find((g) => g.path.toLowerCase() === payload.path.toLowerCase());
      if (existing) {addedId = existing.id;return;}
      const entry = {
        id,
        title: String(payload.title || path.basename(payload.path, path.extname(payload.path))).slice(0, 60),
        path: payload.path,
        args: String(payload.args || '').slice(0, 500),
        processName: String(payload.processName || (/\.exe$/i.test(payload.path) ? path.basename(payload.path) : '')).trim().slice(0, 120),
        coverDataUrl: typeof payload.coverDataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,/i.test(payload.coverDataUrl) && payload.coverDataUrl.length <= 600000 ? payload.coverDataUrl : '',
        addedAt: new Date().toISOString(),
        ownerId: draft.activeProfileId || ''
      };
      draft.localGames.push(entry);
      const p = draft.profiles.find((x) => x.id === draft.activeProfileId) || draft.profiles[0];
      if (!p.pinned.includes(id)) p.pinned = [...p.pinned, id].slice(0, 12);
    });
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: cfg, library: lib, id: addedId };
  });

  handle('library:removeLocal', async (event, id) => {
    const removedFiles = [];
    const cfg = store.mutate((draft) => {
      const entry = (draft.localGames || []).find((g) => g.id === id);
      if (entry && entry.musicFile) removedFiles.push(entry.musicFile);
      const ov = draft.gameOverrides[id];
      if (ov && ov.musicFile) removedFiles.push(ov.musicFile);
      draft.localGames = draft.localGames.filter((g) => g.id !== id);
      for (const p of draft.profiles) {
        p.pinned = p.pinned.filter((x) => x !== id);
        p.favorites = p.favorites.filter((x) => x !== id);
        p.recent = p.recent.filter((x) => x !== id);
      }
      delete draft.gameOverrides[id];
    });
    for (const file of removedFiles) removeMusicFile(file);
    const lib = refreshLibrary();
    broadcastConfig();
    return { ok: true, config: cfg, library: lib };
  });

  handle('display:list', async () => display.list());
  handle('display:apply', async (event, mode) => display.apply(mode));
  handle('display:confirm', async () => display.confirm());
  handle('display:revert', async () => display.revert('user'));

  handle('system:refresh', async () => {
    const status = await monitor.refresh();
    return { ok: true, status };
  });

  handle('system:cleanupPreview', async () => {
    const gm = store.get().settings.gameMode;
    const summary = await pm.runCleanup({
      mode: gm.aggressiveness === 'off' ? 'safe' : gm.aggressiveness,
      extraKillList: gm.extraKillList,
      reason: 'preview',
      extraProtectedNames: ['DS4Windows.exe'],
      dryRun: true
    });
    return { ok: true, summary };
  });

  handle('system:cleanup', async (event, options = {}) => {
    if (sessions.active) return { ok: false, error: T("Нельзя выполнять очистку во время запуска игры") };
    const gm = store.get().settings.gameMode;
    const mode = options.mode || (gm.aggressiveness === 'off' ? 'safe' : gm.aggressiveness);
    const summary = await pm.runCleanup({
      mode,
      extraKillList: gm.extraKillList,
      reason: 'manual',
      extraProtectedNames: ['DS4Windows.exe']
    });
    return { ok: true, summary };
  });

  handle('system:openSettings', async (event, target) => {
    if (shellRuntimeActive) {
      return { ok: false, code: 'SHELL_MODE', simulated: shellSimulated, error: T("Режим оболочки активен: Проводник и окно «Параметры Windows» недоступны. Сначала восстановите рабочий стол.") };
    }
    const ok = await system.openWindowsSettings(String(target || ''));
    return { ok };
  });

  handle('system:openUrl', async (event, url) => {
    if (shellRuntimeActive) {
      return { ok: false, code: 'SHELL_MODE', simulated: shellSimulated, error: T("Режим оболочки активен: браузер и Проводник недоступны. Сначала восстановите рабочий стол.") };
    }
    const s = String(url || '');
    if (!/^https:\/\/([a-z0-9-]+\.)*(steampowered\.com|epicgames\.com|fortnite\.com|xbox\.com|microsoft\.com|github\.com|ds4windows\.com|playstation\.com)(\/|$)/i.test(s) &&
    !/^https:\/\/github\.com\//i.test(s)) {
      return { ok: false, error: T("Ссылка заблокирована") };
    }
    try {await shell.openExternal(s);return { ok: true };} catch (err) {return { ok: false, error: err.message };}
  });

  handle('system:power', async (event, action) => {
    const allowed = ['desktop', 'lock', 'sleep', 'shutdown', 'restart'];
    if (!allowed.includes(action)) return { ok: false, error: 'bad-action' };
    if (action === 'desktop' && shellRuntimeActive) {
      return { ok: false, code: 'SHELL_MODE', error: T("Режим оболочки активен: рабочий стол заменён лаунчером. Используйте «Восстановить рабочий стол».") };
    }
    if ((action === 'shutdown' || action === 'restart') && sessions.active) {
      // Resuming helpers before power off keeps the system clean; game will be closed by Windows.
      await sessions.emergencyResume().catch(() => {});
    }
    if (action === 'shutdown' || action === 'restart') {
      // Windows is closing the session: do not block the window close in shell mode.
      allowShellClose = true;
      stopShellGuard();
    }
    const res = await system.powerAction(action);
    return res;
  });

  handle('system:setAutostart', async (event, enabled) => {
    const { exe, args } = executableForRegistry();
    const command = args ? `"${exe}" ${args}` : `"${exe}"`;
    const res = await system.setAutostart(Boolean(enabled), command);
    if (res.ok) {
      store.mutate((draft) => {draft.settings.system.autostart = Boolean(enabled);});
      broadcastConfig();
    }
    return { ok: res.ok, enabled: Boolean(enabled), error: res.error || null };
  });

  handle('system:setShellMode', async (event, enabled) => changeShellMode(enabled));

  // ---------- Wi-Fi / Bluetooth (own menus; explorer is not required) ----------
  const refreshSystemStatus = () => {
    if (!monitor) return;
    monitor.refresh().then((status) => send('system:status', status)).catch(() => {});
  };

  handle('net:wifiState', async () => netService.getWifiState());
  handle('net:wifiConnect', async (event, payload) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    const res = await netService.wifiConnect({ ssid: p.ssid, password: p.password });
    if (res && res.ok) refreshSystemStatus();
    return res;
  });
  handle('net:wifiDisconnect', async () => {
    const res = await netService.wifiDisconnect();
    if (res && res.ok) refreshSystemStatus();
    return res;
  });
  handle('net:wifiForget', async (event, ssid) => netService.wifiForget(String(ssid || '')));
  handle('net:wifiRadio', async (event, on) => {
    const res = await netService.setWifiRadio(Boolean(on));
    if (res && res.ok) refreshSystemStatus();
    return res;
  });
  handle('net:btState', async () => netService.getBluetoothState());
  handle('net:btConnect', async (event, id) => {
    const res = await netService.btConnect(id);
    if (res && res.ok) refreshSystemStatus();
    return res;
  });
  handle('net:btRadio', async (event, on) => {
    const res = await netService.setBluetoothRadio(Boolean(on));
    if (res && res.ok) refreshSystemStatus();
    return res;
  });

  handle('system:setGameBarGuard', async (event, enabled) => {
    const on = Boolean(enabled);
    const guard = await applyGameBarPreference(on);
    if (!guard.ok) {
      return { ok: false, error: guard.error || T("Не удалось изменить параметры Game Bar"), guard };
    }
    const cfg = store.mutate((draft) => {
      if (!draft.settings.system) draft.settings.system = {};
      draft.settings.system.blockGameBar = on;
    });
    broadcastConfig();
    return { ok: true, config: cfg, guard };
  });

  handle('system:pickDs4Path', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: T("Укажите DS4Windows.exe"),
      properties: ['openFile'],
      filters: [{ name: 'DS4Windows', extensions: ['exe'] }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    if (path.basename(file).toLowerCase() !== 'ds4windows.exe') return { ok: false, error: T("Выберите именно DS4Windows.exe") };
    const cfg = store.mutate((draft) => {draft.settings.ds4.path = file;});
    broadcastConfig();
    return { ok: true, path: file, config: cfg };
  });

  handle('system:openPath', async (event, which) => {
    if (shellRuntimeActive) {
      return { ok: false, code: 'SHELL_MODE', simulated: shellSimulated, error: T("Режим оболочки активен: Проводник Windows не запущен. Сначала восстановите рабочий стол.") };
    }
    const targets = {
      data: DATA_DIR,
      logs: path.join(DATA_DIR, 'logs'),
      logsFile: path.join(DATA_DIR, 'logs', 'sessions.log')
    };
    const target = targets[String(which || '')];
    if (!target) return { ok: false };
    if (which === 'logsFile') {
      try {fs.writeFileSync(target, fs.existsSync(target) ? '' : '', { flag: 'a' });} catch {/* ignore */}
      shell.showItemInFolder(target);
      return { ok: true };
    }
    const err = await shell.openPath(target);
    return { ok: !err, error: err || null };
  });

  // ---------- Media (screenshots and clips from the built-in capture) ----------

  // Every player sees only their own captures; files from before profiles belong to the first player.
  const mediaScope = () => {
    const cfg = store.get();
    const id = cfg.activeProfileId || cfg.profiles[0] && cfg.profiles[0].id || '';
    return { profileId: id, includeLegacy: Boolean(cfg.profiles[0] && cfg.profiles[0].id === id) };
  };
  const mediaItems = () => listMedia(APP_ROOT, DATA_DIR, mediaScope()).map((m) => ({ ...m, url: pathToFileURL(m.path).href }));

  handle('media:list', async () => {
    try {
      return { ok: true, items: mediaItems(), root: capturesRoot(APP_ROOT, DATA_DIR) };
    } catch (err) {
      return { ok: false, items: [], error: err.message };
    }
  });

  handle('media:delete', async (event, id) => {
    // Only files from the capture folders can be deleted: the id must match a listed item.
    const item = listMedia(APP_ROOT, DATA_DIR, mediaScope()).find((m) => m.id === String(id || ''));
    if (!item) return { ok: false, error: T("Файл не найден") };
    // The renderer has just released the file (video players keep it open); Windows may need a moment.
    let lastErr = null;
    for (let i = 0; i < 8; i++) {
      try {await shell.trashItem(item.path);lastErr = null;break;} catch (err) {lastErr = err;}
      try {
        await fs.promises.unlink(item.path);
        lastErr = null;
        break;
      } catch (err) {
        if (err && err.code === 'ENOENT') {lastErr = null;break;}
        lastErr = err;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (lastErr) {
      const busy = lastErr.code === 'EBUSY' || lastErr.code === 'EPERM';
      return { ok: false, error: busy ? T("Файл занят другой программой — закройте её и попробуйте снова") : lastErr.message || String(lastErr) };
    }
    send('media:changed', { removed: item.id });
    return { ok: true };
  });

  handle('media:openFolder', async () => {
    if (shellRuntimeActive) {
      return { ok: false, code: 'SHELL_MODE', error: T("Режим оболочки активен: Проводник Windows не запущен. Сначала восстановите рабочий стол.") };
    }
    const err = await shell.openPath(capturesRoot(APP_ROOT, DATA_DIR));
    return { ok: !err, error: err || null };
  });

  handle('logs:read', async () => {
    try {
      const file = path.join(DATA_DIR, 'logs', 'sessions.log');
      if (!fs.existsSync(file)) return { ok: true, lines: [] };
      const text = fs.readFileSync(file, 'utf8');
      const lines = text.trim().split(/\r?\n/).slice(-60).reverse();
      return { ok: true, lines };
    } catch (err) {
      return { ok: false, lines: [], error: err.message };
    }
  });

  handle('window:toggleFullscreen', async () => {
    if (WINDOWED) return { ok: true, fullscreen: false };
    if (shellRuntimeActive && !shellSimulated) {
      applyShellWindowMode();
      return { ok: false, code: 'SHELL_MODE', simulated: false, error: T("В режиме оболочки лаунчер всегда работает на весь экран.") };
    }
    const next = !mainWindow.isFullScreen();
    setFullscreen(next);
    const cfg = store.mutate((draft) => {draft.settings.interface.fullscreen = next;});
    broadcastConfig();
    return { ok: true, fullscreen: next };
  });

  handle('window:minimize', async () => {
    if (shellRuntimeActive) {
      return { ok: false, code: 'SHELL_MODE', simulated: shellSimulated, error: T("В режиме оболочки лаунчер нельзя свернуть: сначала восстановите рабочий стол.") };
    }
    if (mainWindow) mainWindow.minimize();
    return { ok: true };
  });

  handle('window:restart', async () => {
    quitting = true;
    allowShellClose = true;
    stopShellGuard();
    try {await restoreGameBarOnExit();} catch {/* ignore */}
    // app.relaunch() keeps the original command line (including --shell in shell mode);
    // if the registry still points to the launcher, the new instance also detects that on startup.
    app.relaunch();
    app.exit(0);
  });

  handle('window:quit', async () => {
    if (shellRuntimeActive) {
      return {
        ok: false,
        code: 'SHELL_MODE',
        error: T("Режим оболочки активен: лаунчер заменяет рабочий стол. Сначала нажмите «Восстановить рабочий стол».")
      };
    }
    quitting = true;
    allowShellClose = true;
    app.quit();
    return { ok: true };
  });

  handle('ds4:restart', async () => {
    if (bridge) {
      bridge.stop();
      bridge.start();
    }
    return { ok: true, ds4: bridge ? bridge.getInfo() : null };
  });
}

// ---------- App lifecycle ----------

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showLauncher();
  });

  app.whenReady().then(async () => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    store = new ConfigStore(DATA_DIR);
    i18n.setLang(store.get().settings.interface.language);
    // Detect a real shell-mode launch (--shell or our own registry Shell value) before the window exists:
    // the window is created fullscreen/topmost and explorer.exe is terminated right away.
    await initShellRuntime().catch(() => {});

    // Temporarily suppress the Game Bar / Game DVR hooks for this Windows user so launching
    // a game never shows "Get an app to open this 'ms-gamingoverlay' link". Original values are
    // backed up in DATA_DIR and restored when the launcher exits (including crash recovery next run).
    applyGameBarPreference(gameBarEnabled()).catch(() => {});

    bridge = new Ds4Bridge({
      resourcesPath: RESOURCES_DIR,
      appRoot: APP_ROOT,
      enabled: true
    });
    bridge.on('event', (msg) => {
      send('ds4:event', msg);
      if (ingame) ingame.onBridgeEvent(msg);
      if (msg && msg.t === 'device' && qrServices && sessions && sessions.active) {
        qrServices.notify({
          type: msg.connected ? 'success' : 'warn',
          title: msg.connected ? T("Контроллер подключён") : T("Контроллер отключён"),
          text: msg.connected ? T("DualShock 4 снова управляет игрой") : T("Подключите DualShock 4 по USB или Bluetooth")
        });
      }
    });

    bridge.on('vpad', (v) => {
      send('ds4:event', { t: 'vpad', active: Boolean(v && v.active), muted: Boolean(v && v.muted) });
    });

    monitor = new system.SystemMonitor();
    monitor.onChange = null;

    sessions = new gameService.SessionManager({
      store,
      bridge,
      getWindow: () => mainWindow,
      shouldHideForGame: () => Boolean(shellRuntimeActive && !shellSimulated),
      afterGameRestore: () => {if (shellRuntimeActive && !shellSimulated) applyShellWindowMode({ force: true });}
    });
    sessions.on('state', (state) => {
      logMain('state-handler', { phase: state && state.phase });
      send('session:state', state);
      rebuildTrayMenu();
      if (qrServices && state) {
        if (state.phase === 'running') {
          qrServices.warmup();
        } else if (state.phase === 'idle' || state.phase === 'restoring') {
          qrServices.onSessionEnd();
          const sum = state.summary;
          if (state.phase === 'idle' && sum && sum !== qrLastSummary) {
            qrLastSummary = sum;
            qrServices.notify({
              type: sum.error ? 'error' : 'info',
              title: T`«${sum.title || T("Игра")}» — сессия завершена`,
              text: sum.error ? String(sum.error) : ''
            });
          }
        }
      }
      // Bring the minimised shell launcher back as soon as the game session leaves "running"
      // (restoring phase starts immediately when the game process disappears) or a launch fails.
      // Never while another session is active: the game that is still shutting down must not pull
      // the launcher back over itself (the next session restores it when it ends).
      if (shellRuntimeActive && !shellSimulated && mainWindow && !mainWindow.isDestroyed()) {
        const phase = state && state.phase;
        if ((phase === 'restoring' || phase === 'idle') && mainWindow.__shellGameAside && !(sessions && sessions.active)) {
          logMain('restore-shell-window', { phase, gameId: state && state.gameId });
          mainWindow.__shellGameAside = false;
          applyShellWindowMode();
        }
      }
      if (state && state.phase === 'idle') {
        // A finished session changes recent/stats in the config and lastPlayedAt/playCount/playtime in the library.
        try {broadcastConfig();} catch {/* ignore */}
        try {refreshLibrary();} catch {/* ignore */}
      }
      logMain('state-handler-end', { phase: state && state.phase });
    });
    sessions.on('progress', (progress) => send('session:progress', progress));
    sessions.on('finished', () => {/* reserved */});

    const ingameLog = (entry) => {
      const { event, ...rest } = entry || {};
      logMain(event || 'ingame', rest);
    };
    quickResume = new QuickResumeHost({ appRoot: APP_ROOT, isDev: IS_DEV, dataDir: DATA_DIR, log: ingameLog });
    // Menus inside Quick Resume: sound, notifications, search, built-in capture.
    qrServices = new QuickResumeServices({
      appRoot: APP_ROOT,
      dataDir: DATA_DIR,
      getSession: () => sessions && sessions.active || null,
      getLibrary: () => libraryCache || gameService.buildLibrary(store.get()),
      getProfile: () => store.get().profiles.find((p) => p.id === store.get().activeProfileId) || store.get().profiles[0],
      getFirstProfileId: () => (store.get().profiles[0] || {}).id || '',
      log: ingameLog
    });
    quickResume.on('request', (req, reply) => {
      qrServices.handle(req.op, req.args).then(reply, (err) => reply({ ok: false, error: err && err.message ? err.message : String(err) }));
    });
    quickResume.on('shot', ({ path: file }) => {
      // The overlay already showed its own toast: only add it to the notification list.
      qrServices.notify({ type: 'success', title: T("Снимок экрана сохранён"), text: file, silent: true });
    });
    qrServices.on('notify', (item) => quickResume.notify(item));
    qrServices.on('recording', (rec) => quickResume.setRecording(rec));
    qrServices.on('media', () => send('media:changed', {}));
    // Games read a virtual XInput pad (no Share/PS, muted in the launcher); the real DS4 is hidden by HidHide.
    hidhide = new HidHideGuard({
      dataDir: DATA_DIR,
      allowApps: [bridge.resolvePath()],
      simulated: SYSTEM_TWEAKS_OFF,
      log: ingameLog
    });
    // A crash during a game could leave the DS4 hidden: undo it before anything else uses the pad.
    hidhide.recover().catch(() => {});
    inputGuard = new InputGuard({ bridge, hidhide, simulated: SYSTEM_TWEAKS_OFF, log: ingameLog });
    ingame = new InGameController({
      sessions,
      overlay: quickResume,
      send,
      log: ingameLog,
      showLauncher: () => showLauncherOverGame(),
      stepAside: (opts) => stepAsideWithFade(opts || {}),
      getQuickResumeData: () => quickResumeData(),
      inputGuard
    });

    registerIpc();
    createWindow();
    createTray();
    registerShortcuts();
    if (process.env.XBOX_TEST_HOOKS === '1') {
      global.__xpcTest = { sessions, ingame, quickResume, shellActive: () => shellRuntimeActive };
      const beat = setInterval(() => logMain('heartbeat', { active: Boolean(sessions && sessions.active) }), 1000);
      if (beat.unref) beat.unref();
    }

    // A game started outside the launcher (desktop shortcut, Steam/Epic) is adopted as a running
    // session, so Quick Resume and PS -> Home work for it too. Polling stops while a session is active.
    sessions.startExternalWatch();

    bridge.start();
    monitor.start(15000);
    const statusTimer = setInterval(() => {
      if (sessions && !sessions.active) send('system:status', monitor.get());
    }, 60000);
    if (statusTimer.unref) statusTimer.unref();

    try {
      if (!powerSaveBlocker.isStarted(powerBlockerId)) {
        powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
      }
    } catch {/* ignore */}

    // If started in shell mode (without explorer) keep the taskbar hidden; nothing else to do.
    app.on('activate', () => showLauncher());

    // Windows shutdown / logoff closes every window: never block it in shell mode.
    try {
      powerMonitor.on('shutdown', () => {
        allowShellClose = true;
        stopShellGuard();
        quitting = true;
      });
    } catch {/* ignore */}
  });

  app.on('before-quit', async (event) => {
    logMain('before-quit', { quitting, allowShellClose, quitCleanupDone, active: Boolean(sessions && sessions.active) });
    if (!quitCleanupDone) {
      // Run the asynchronous exit work exactly once, then let the second app.quit() finish.
      quitCleanupDone = true;
      allowShellClose = true;
      stopShellGuard();
      event.preventDefault();
      try {if (cleanupTimer) clearTimeout(cleanupTimer);} catch {/* ignore */}
      try {
        if (sessions && sessions.active && sessions.active.suspendedPids && sessions.active.suspendedPids.size) {
          await sessions.emergencyResume();
        }
      } catch {/* ignore */}
      try {await restoreGameBarOnExit();} catch {/* ignore */}
      try {sessions && sessions.stopExternalWatch();} catch {/* ignore */}
      // Unhide the DS4 and unplug the virtual pad while the bridge is still alive.
      try {if (inputGuard) await inputGuard.release('quit');} catch {/* ignore */}
      try {if (hidhide) await hidhide.release({ reason: 'quit' });} catch {/* ignore */}
      try {ingame && ingame.dispose();} catch {/* ignore */}
      try {quickResume && quickResume.dispose();} catch {/* ignore */}
      try {await display.dispose();} catch {/* ignore */}
      try {qrServices && qrServices.dispose();} catch {/* ignore */}
      try {bridge && bridge.stop();} catch {/* ignore */}
      try {monitor && monitor.stop();} catch {/* ignore */}
      try {globalShortcut.unregisterAll();} catch {/* ignore */}
      try {if (tray) {tray.destroy();tray = null;}} catch {/* ignore */}
      try {if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId);} catch {/* ignore */}
      quitting = true;
      app.quit();
      return;
    }
  });

  app.on('window-all-closed', () => {
    logMain('window-all-closed', { quitting, shellRuntimeActive, active: Boolean(sessions && sessions.active), hasTray: Boolean(tray) });
    if (quitting) {app.quit();return;}
    // In shell mode the launcher must keep running / recreate its window instead of quitting.
    if (shellRuntimeActive) {
      try {createWindow();} catch {/* ignore */}
      return;
    }
    // Keep running in tray only if a game session is active; otherwise exit.
    if (sessions && sessions.active) return;
    if (tray) return;
    app.quit();
  });
}
