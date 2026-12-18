/*
 * Smoke / E2E test for X-GAME.
 *
 *   node tests/smoke.js            runs against the source tree (Electron from node_modules)
 *   node tests/smoke.js --packaged runs against dist/X-GAME-win32-x64/X-GAME.exe
 *
 * Safety: the test uses its own temporary data directory, sets XBOX_NO_CLEANUP=1 and
 * XBOX_SYSTEM_TWEAKS_OFF=1 (so the Game Bar registry guard never touches the real registry, shell mode is
 * only simulated, and Wi-Fi/Bluetooth mutations are simulated — adapter state is read read-only),
 * and disables background cleanup / launcher closing before launching anything. The only
 * program started by the test is Windows Notepad, which is closed again by the test.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { _electron: electron } = require('playwright-core');

const root = path.resolve(__dirname, '..');
const packaged = process.argv.includes('--packaged');
const exe = packaged
  ? path.join(root, 'dist', 'X-GAME-win32-x64', 'X-GAME.exe')
  : require('electron');
const dataDir = path.join(root, '.cache', `smoke-data-${Date.now()}`);

const results = [];
let failed = 0;
function check(name, cond, extra = '') {
  results.push({ name, ok: Boolean(cond), extra });
  if (!cond) failed += 1;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sysInfo = require(path.join(root, 'src', 'main', 'system-info.js'));

// In-memory stand-in for reg.exe so the Game Bar guard backup/restore logic can be tested end-to-end
// without touching the real Windows registry.
function makeFakeReg(initial) {
  const store = new Map(Object.entries(initial));
  const calls = [];
  const missing = { ok: false, stdout: '', stderr: 'ERROR: The system was unable to find the specified registry key or value.\r\n', error: 'Command failed' };
  const regFn = async (args) => {
    calls.push(args.slice());
    const op = args[0];
    const key = args[1] || '';
    const vi = args.indexOf('/v');
    const name = vi >= 0 ? args[vi + 1] : '';
    const id = `${key}\\${name}`;
    if (op === 'query') {
      if (!store.has(id)) return missing;
      const n = store.get(id);
      return { ok: true, stdout: `\r\n${key}\r\n    ${name}    REG_DWORD    0x${n.toString(16)}\r\n\r\n`, stderr: '', error: null };
    }
    if (op === 'add') {
      const di = args.indexOf('/d');
      store.set(id, parseInt(di >= 0 ? args[di + 1] : '0', 10));
      return { ok: true, stdout: '', stderr: '', error: null };
    }
    if (op === 'delete') {
      if (!store.has(id)) return missing;
      store.delete(id);
      return { ok: true, stdout: '', stderr: '', error: null };
    }
    return missing;
  };
  return { store, calls, regFn };
}

(async () => {
  if (packaged && !fs.existsSync(exe)) {
    console.error('Packaged executable not found. Run "npm run package" first.');
    process.exit(1);
  }

  // ---- Game Bar guard: isolated unit checks with a fake registry ----
  const guardDir = path.join(root, '.cache', `guard-unit-${Date.now()}`);
  try {
    const fake = makeFakeReg({
      'HKCU\\Software\\Microsoft\\GameBar\\UseNexusForGameBarEnabled': 1,
      'HKCU\\System\\GameConfigStore\\GameDVR_Enabled': 1,
    });
    const applied = await sysInfo.applyGameBarGuard({ dataDir: guardDir, regFn: fake.regFn });
    const backupFile = path.join(guardDir, 'gamebar-guard.json');
    const backup1 = fs.existsSync(backupFile) ? JSON.parse(fs.readFileSync(backupFile, 'utf8')) : null;
    const allZero = sysInfo.GAME_BAR_VALUES.every((v) => fake.store.get(`${v.key}\\${v.name}`) === 0);
    check('Game Bar guard zeros all four values and saves original backup', applied.ok && applied.applied === 4 && allZero && backup1 && backup1.values.length === 4 && sysInfo.getGameBarGuard(guardDir).active, JSON.stringify({ applied: applied.applied, allZero, backup: backup1 && backup1.values }));
    const savedNexus = backup1 && backup1.values.find((v) => v.name === 'UseNexusForGameBarEnabled');
    const savedDvr = backup1 && backup1.values.find((v) => v.name === 'GameDVR_Enabled');
    const savedMissing = backup1 && backup1.values.find((v) => v.name === 'AppCaptureEnabled');
    check('Game Bar guard backup remembers values that did not exist', savedNexus && savedNexus.exists && savedNexus.value === 1 && savedDvr && savedDvr.exists && savedDvr.value === 1 && savedMissing && savedMissing.exists === false);

    // A second apply (e.g. after a crash/restart) must never overwrite the original backup with zeros.
    const appliedAgain = await sysInfo.applyGameBarGuard({ dataDir: guardDir, regFn: fake.regFn });
    const backup2 = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
    check('Game Bar guard keeps the original backup on repeated apply', appliedAgain.ok && JSON.stringify(backup2.values) === JSON.stringify(backup1.values));

    const restored = await sysInfo.restoreGameBarGuard({ dataDir: guardDir, regFn: fake.regFn });
    const restoredNexus = fake.store.get('HKCU\\Software\\Microsoft\\GameBar\\UseNexusForGameBarEnabled');
    const restoredDvr = fake.store.get('HKCU\\System\\GameConfigStore\\GameDVR_Enabled');
    const createdGone = !fake.store.has('HKCU\\Software\\Microsoft\\GameBar\\ShowStartupPanel') && !fake.store.has('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR\\AppCaptureEnabled');
    check('Game Bar guard restores original values, removes newly created ones and deletes backup', restored.ok && restored.restored === 4 && restoredNexus === 1 && restoredDvr === 1 && createdGone && !fs.existsSync(backupFile) && !sysInfo.getGameBarGuard(guardDir).active, JSON.stringify({ restored, restoredNexus, restoredDvr, createdGone }));

    // Disabling the option with a leftover backup (crash recovery) restores values too.
    await sysInfo.applyGameBarGuard({ dataDir: guardDir, regFn: fake.regFn });
    const restoredOnDisable = await sysInfo.applyGameBarGuard({ dataDir: guardDir, enabled: false, regFn: fake.regFn });
    check('Game Bar guard restores a leftover backup when disabled', restoredOnDisable.ok && restoredOnDisable.restored === 4 && fake.store.get('HKCU\\System\\GameConfigStore\\GameDVR_Enabled') === 1 && !fs.existsSync(backupFile));
  } catch (err) {
    check('Game Bar guard unit checks completed', false, err && err.message ? err.message : String(err));
  } finally {
    try { fs.rmSync(guardDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  // ---- Shell mode: closing explorer.exe must never use a process-tree kill ----
  // The launcher is normally started by explorer.exe, so taskkill /T would terminate the launcher itself
  // (leaving a black/gray screen). Verify the explorer termination contract with an injected runner.
  try {
    const calls = [];
    const term = await sysInfo.terminateExplorer({
      attempts: 3,
      delayMs: 1,
      running: async () => calls.length === 0,
      run: async (file, args, opts) => { calls.push({ file, args: args.slice(), opts }); return { ok: true }; },
    });
    const targs = calls[0] ? calls[0].args : [];
    check('shell mode closes only explorer.exe itself, never its process tree (keeps the launcher alive)', calls.length === 1 && calls[0].file === 'taskkill.exe' && targs.includes('/F') && targs.includes('/IM') && targs.includes('explorer.exe') && !targs.includes('/T') && term.ok === true && term.running === false && term.killed === 1, JSON.stringify({ args: targs, term }));

    // A second explorer restart is handled by the same loop and still never uses /T.
    const calls2 = [];
    let alive = true;
    const term2 = await sysInfo.terminateExplorer({
      attempts: 2,
      delayMs: 1,
      running: async () => alive,
      run: async (file, args) => { calls2.push(args.slice()); return { ok: true }; },
    });
    alive = false; // simulate explorer staying down after this check; term2 already observed it still running
    check('shell mode explorer termination reports failure when explorer.exe keeps restarting', calls2.length === 2 && calls2.every((a) => !a.includes('/T')) && term2.ok === false && term2.running === true && term2.killed === 2, JSON.stringify({ calls: calls2.length, term2 }));
  } catch (err) {
    check('shell mode explorer termination unit checks completed', false, err && err.message ? err.message : String(err));
  }

  // ---- Shell mode: launching a game must step the fullscreen topmost launcher aside ----
  // In shell mode the launcher covers the whole screen and stays topmost. Launching a game (or its
  // bootstrapper like Epic Games Launcher) must remove topmost, minimize and hide it for the whole
  // session, and restore it only after the game exits — otherwise the game stays behind the launcher.
  try {
    const gameService = require(path.join(root, 'src', 'main', 'game-service.js'));
    const calls = [];
    const win = {
      isDestroyed: () => false,
      setAlwaysOnTop: (v) => calls.push(['top', v]),
      setSkipTaskbar: (v) => calls.push(['taskbar', v]),
      setFullScreen: (v) => calls.push(['fullscreen', v]),
      minimize: () => calls.push(['minimize']),
      hide: () => calls.push(['hide']),
      blur: () => calls.push(['blur']),
      isMinimized: () => false,
      restore: () => calls.push(['restore']),
      show: () => calls.push(['show']),
      focus: () => calls.push(['focus']),
    };
    const fakeStore = { get: () => ({ settings: { interface: { alwaysOnTop: false } } }) };
    const mgr = new gameService.SessionManager({
      store: fakeStore,
      getWindow: () => win,
      shouldHideForGame: () => true,
      afterGameRestore: (w, info) => calls.push(['after', Boolean(w.__shellGameAside), Boolean(info && info.shell)]),
    });
    mgr.hideForGame();
    const hideNames = calls.map((c) => c[0]);
    check('shell mode game launch removes topmost and minimizes the launcher into the background (no hide)', win.__shellGameAside === true && calls.some((c) => c[0] === 'top' && c[1] === false) && calls.some((c) => c[0] === 'taskbar' && c[1] === true) && hideNames.includes('minimize') && !hideNames.includes('hide') && !hideNames.includes('restore') && !hideNames.includes('show'), JSON.stringify({ calls, aside: win.__shellGameAside }));
    calls.length = 0;
    mgr.restoreAfterGame();
    check('shell mode restores the launcher through the shell window callback after the game exits', win.__shellGameAside === false && calls.length === 1 && calls[0][0] === 'after' && calls[0][1] === false && calls[0][2] === true, JSON.stringify({ calls, aside: win.__shellGameAside }));
  } catch (err) {
    check('shell mode game step-aside unit checks completed', false, err && err.message ? err.message : String(err));
  }

  // ---- Fortnite: name-based game process detection (EAC elevates the game, hiding its executable path) ----
  try {
    const gameService = require(path.join(root, 'src', 'main', 'game-service.js'));
    const configMod = require(path.join(root, 'src', 'main', 'config.js'));
    const libUnit = gameService.buildLibrary(configMod.defaultConfig());
    const fort = libUnit.games.find((g) => g.id === 'epic-fortnite');
    const fn = (fort && fort.processNames) || [];
    check('Fortnite process detection uses game executable names, not the bootstrapper or hidden exe path',
      fn.includes('FortniteClient-Win64-Shipping.exe') && fn.includes('FortniteClient-Win64-Shipping_EAC_EOS.exe') && !fn.includes('FortniteBootstrapper.exe') && !fn.includes('FortniteLauncher.exe'),
      JSON.stringify({ names: fn, exe: fort && fort.install && fort.install.executable }));
  } catch (err) {
    check('Fortnite process detection unit check completed', false, err && err.message ? err.message : String(err));
  }

  // ---- All other windows must minimize while a game runs (real Notepad window + compiled helper) ----
  try {
    const pm = require(path.join(root, 'src', 'main', 'process-manager.js'));
    const helper = pm.resolveWinHelper();
    const pre = await pm.getPidsByNames(['notepad.exe']);
    const child = require('child_process').spawn('notepad.exe', [], { detached: true, stdio: 'ignore' });
    child.unref();
    let pids = [];
    for (let i = 0; i < 25 && !pids.length; i++) {
      await sleep(350);
      pids = (await pm.getPidsByNames(['notepad.exe'])).filter((id) => !pre.includes(id));
    }
    try {
      await sleep(1800); // let Notepad create its main window
      const first = await pm.minimizeProcessWindows(['notepad.exe'], { excludePids: pre });
      await sleep(500);
      const second = JSON.parse(require('child_process').execFileSync(helper, ['minimize', '--names', 'notepad.exe', '--exclude-pids', pre.join(',')], { encoding: 'utf8' }).trim());
      check('window minimizer minimizes a real auxiliary window (Notepad) and leaves it minimized',
        Boolean(helper) && pids.length > 0 && first === true && second && second.ok === true && second.minimized === 0,
        JSON.stringify({ helper: Boolean(helper), pids, first, second }));
    } finally {
      if (pids.length) { try { await pm.killPids(pids, { tree: true }); } catch { /* ignore */ } }
    }
  } catch (err) {
    check('window minimizer real Notepad unit check completed', false, err && err.message ? err.message : String(err));
    try { require('child_process').execSync('taskkill /F /IM notepad.exe', { stdio: 'ignore' }); } catch { /* ignore */ }
  }

  // Seed a catalog-era config: the launcher must drop ids that are not in the real library on startup.
  fs.mkdirSync(dataDir, { recursive: true });
  const seedCfg = require(path.join(root, 'src', 'main', 'config.js')).defaultConfig();
  seedCfg.profiles[0].pinned = ['fortnite', 'cyberpunk-2077', 'missing-local-id'];
  seedCfg.profiles[0].favorites = ['fortnite', 'gta-v'];
  seedCfg.profiles[0].recent = ['cyberpunk-2077'];
  seedCfg.gameOverrides = {
    fortnite: { useDs4Windows: true, playCount: 7 },
    'cyberpunk-2077': { playCount: 3, useDs4Windows: true },
  };
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify(seedCfg, null, 2), 'utf8');

  const app = await electron.launch({
    executablePath: exe,
    args: packaged ? [] : [root],
    cwd: packaged ? path.dirname(exe) : root,
    env: { ...process.env, XBOX_LAUNCHER_WINDOWED: '1', XBOX_NO_CLEANUP: '1', XBOX_SYSTEM_TWEAKS_OFF: '1', XBOX_SKIP_PROFILE_PICKER: '1', XBOX_FAST_BOOT: '1', XBOX_LAUNCHER_DATA: dataDir },
    timeout: 90000,
  });
  const page = await app.firstWindow({ timeout: 40000 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const state = () => ev(() => ({
    top: XB.Focus.top() && XB.Focus.top().id,
    key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
    tab: XB.App.S.tab,
    heroId: XB.App.S.heroId,
    session: XB.App.S.session,
  }));
  const press = async (key, wait = 220) => { await page.keyboard.press(key); await sleep(wait); };
  const waitFor = async (fn, timeoutMs = 30000, interval = 250) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try { const v = await fn(); if (v) return v; } catch { /* keep polling */ }
      await sleep(interval);
    }
    return null;
  };
  const makeCover = (label) => ev((text) => {
    const c = document.createElement('canvas');
    c.width = 480; c.height = 720;
    const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 480, 720);
    gr.addColorStop(0, text === 'A' ? '#1b4332' : '#3a0ca3');
    gr.addColorStop(1, text === 'A' ? '#95d5b2' : '#f72585');
    x.fillStyle = gr; x.fillRect(0, 0, 480, 720);
    x.fillStyle = 'rgba(255,255,255,.92)'; x.font = 'bold 72px sans-serif'; x.textAlign = 'center';
    x.fillText(`TEST ${text}`, 240, 380);
    return c.toDataURL('image/jpeg', 0.86);
  }, label);

  // Wide 16:9 source image (1280×720 JPEG). normalizeHero() in the renderer crops it to 1600×900 JPEG.
  const makeWide = (label) => ev((text) => {
    const c = document.createElement('canvas');
    c.width = 1280; c.height = 720;
    const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 1280, 720);
    gr.addColorStop(0, text === 'A' ? '#023047' : '#4a1d1d');
    gr.addColorStop(1, text === 'A' ? '#8ecae6' : '#ffb703');
    x.fillStyle = gr; x.fillRect(0, 0, 1280, 720);
    x.fillStyle = 'rgba(255,255,255,.9)'; x.font = 'bold 96px sans-serif'; x.textAlign = 'center';
    x.fillText(`WIDE ${text}`, 640, 390);
    return c.toDataURL('image/jpeg', 0.85);
  }, label);

  let s;
  let notepadId = null;
  let cmdId = null;
  let dummyId = null;

  try {
    await page.waitForSelector('#app:not(.booting)', { timeout: 25000 });
    // The real OS cursor may hover over a tile when the window appears; disable mouse hover and
    // reset the Home view so the initial-focus checks are deterministic.
    await page.evaluate(() => {
      XB.Input.onMouseMove = () => {};
      XB.App.S.heroId = null;
      XB.App.setTab('home');
    });
    await sleep(1000);
    check('app booted without renderer errors', errors.length === 0, errors.join(' | '));

    const boot = await ev(() => {
      const S = XB.App.S;
      const games = S.library.games.map((g) => ({
        id: g.id, title: g.title, source: g.source, installed: g.installed, isLocal: g.isLocal,
        coverDataUrl: g.coverDataUrl || '', isCatalog: g.isCatalog, gamePass: g.gamePass, storeUrl: g.storeUrl, free: g.free,
      }));
      const cfg = S.config;
      const p = cfg.profiles.find((x) => x.id === 'p1') || cfg.profiles[0];
      const view = document.getElementById('view');
      return {
        games,
        ids: games.map((g) => g.id),
        counts: S.library.counts,
        tabs: XB.App.TABS.map((t) => t.id),
        migrated: { pinned: p.pinned, favorites: p.favorites, recent: p.recent, overrides: Object.keys(cfg.gameOverrides || {}) },
        isPackaged: S.app.isPackaged,
        ds4Available: S.ds4.available,
        focus: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        broken: Array.from(document.images).filter((i) => i.complete && i.naturalWidth === 0).length,
        legacyUI: document.querySelectorAll('[data-focus="tab-gamepass"],[data-focus="tab-store"],[data-focus="promo-gamepass"],[data-focus="promo-store"]').length,
        homeText: view ? view.innerText : '',
        hasCatalogFile: Boolean(window.xbox && window.xbox.catalog),
      };
    });
    const allowedSources = boot.games.every((g) => ['epic', 'steam', 'local'].includes(g.source));
    const noCatalogFields = boot.games.every((g) => g.isCatalog === undefined && g.gamePass === undefined && g.storeUrl === undefined && g.free === undefined && g.installed === true);
    check('library contains only real installed games with no catalog fields', boot.games.length >= 2 && allowedSources && noCatalogFields, JSON.stringify({ n: boot.games.length, ids: boot.ids }));
    check('installed Epic/Steam games are detected (Fortnite, Dota 2)', boot.games.some((g) => g.source === 'epic' && g.title === 'Fortnite') && boot.games.some((g) => g.source === 'steam' && g.title === 'Dota 2'), JSON.stringify(boot.games.map((g) => `${g.source}:${g.title}`)));
    check('library has no fake catalog ids', !boot.ids.some((id) => ['fortnite', 'forza-horizon-5', 'cyberpunk-2077', 'gta-v', 'the-witcher-3', 'balduers-gate-3', 'diablo-iv'].includes(id)), boot.ids.join(', '));
    check('library counts match the real games', boot.counts.total === boot.games.length && boot.counts.installed === boot.games.length, JSON.stringify(boot.counts));
    check('tabs are Home / Library / Search / Media / Settings', JSON.stringify(boot.tabs) === JSON.stringify(['home', 'library', 'search', 'media', 'settings']), JSON.stringify(boot.tabs));
    check('stale catalog ids pruned from profile lists and overrides on startup', boot.migrated.pinned.length === 0 && boot.migrated.favorites.length === 0 && boot.migrated.recent.length === 0 && boot.migrated.overrides.length === 0, JSON.stringify(boot.migrated));
    check('Home has no fake Game Pass / Store tabs, promos or catalog mentions', boot.legacyUI === 0 && !/Game Pass|Магазин|каталог/i.test(boot.homeText), `legacyUI=${boot.legacyUI}`);
    check('packaged mode matches executable', boot.isPackaged === packaged, `isPackaged=${boot.isPackaged}`);
    check('DS4 HID bridge found', boot.ds4Available);
    check('home starts on hero primary action', boot.focus === 'hero-primary', boot.focus);
    check('no broken images on Home', boot.broken === 0);
    check('Game Bar guard is on by default', await ev(() => XB.App.S.config.settings.blockGameBar !== false));

    // ---- Local games (with and without a custom cover) ----
    const coverA = await makeCover('A');
    const coverB = await makeCover('B');
    check('covers generated for the cover test', /^data:image\/jpeg;base64,/.test(coverA) && /^data:image\/jpeg;base64,/.test(coverB) && coverA !== coverB && coverA.length < 600000);
    const addA = await ev((p) => window.xbox.library.addLocal({ path: p.path, title: p.title, processName: 'notepad.exe', coverDataUrl: p.cover }), { path: 'C:\\Windows\\System32\\notepad.exe', title: 'Блокнот (тест)', cover: coverA });
    notepadId = addA && addA.id;
    check('local game with custom cover is added to the library', Boolean(addA && addA.ok && notepadId) && addA.library.games.some((g) => g.id === notepadId && g.coverDataUrl === coverA && g.isLocal), notepadId || JSON.stringify(addA));
    await sleep(350);
    const addB = await ev(() => window.xbox.library.addLocal({ path: 'C:\\Windows\\System32\\cmd.exe', title: 'CMD (тест)', processName: 'cmd.exe' }));
    cmdId = addB && addB.id;
    check('second local game is added for grid navigation', Boolean(addB && addB.ok && cmdId && cmdId !== notepadId), cmdId || JSON.stringify(addB));
    await sleep(600);
    const afterAdd = await ev((ids) => {
      const A = XB.App;
      const games = A.S.library.games;
      return {
        hasA: games.some((g) => g.id === ids.a), hasB: games.some((g) => g.id === ids.b),
        pins: A.activeProfile().pinned.slice(),
        tileCover: (document.querySelector(`.tile[data-focus="tile-${ids.a}"] .tile-cover`) || {}).src || '',
        hasFakeCards: Boolean(document.querySelector('.gcard.not-installed, .tile.not-installed')),
      };
    }, { a: notepadId, b: cmdId });
    check('renderer library, pins and Home tile use the added game and its cover', afterAdd.hasA && afterAdd.hasB && afterAdd.pins.includes(notepadId) && afterAdd.pins.includes(cmdId), JSON.stringify(afterAdd.pins));
    check('Home tile shows the uploaded cover image', afterAdd.tileCover.startsWith('data:image/jpeg;base64,') && afterAdd.tileCover === coverA);
    await ev((id) => { XB.App.S.libraryFilter = 'all'; XB.App.S.heroId = id; XB.Actions.goTab('home'); }, notepadId);
    await sleep(450);
    s = await state();
    check('Home hero is the first pinned local game', s.heroId === notepadId && s.key === 'hero-primary', `${s.heroId}/${s.key}`);

    // ---- Directional navigation (left/right never jump to another row or the top bar) ----
    await press('ArrowUp');
    s = await state();
    check('ArrowUp from content reaches the active tab', s.key === 'tab-home', s.key);
    await press('ArrowDown');
    s = await state();
    check('ArrowDown from the top bar returns to content', s.key === 'hero-primary', s.key);
    await press('ArrowRight');
    await press('ArrowRight');
    s = await state();
    check('ArrowRight stays in the hero row at its right edge', s.key === 'hero-appearance', s.key);
    await press('ArrowUp');
    s = await state();
    check('ArrowUp from content enters the top bar, not another zone jump', s.key === 'tab-home', s.key);
    await press('ArrowRight');
    s = await state();
    check('ArrowRight in the top bar moves only to the next tab', s.key === 'tab-library' && s.tab === 'home', `${s.key}/${s.tab}`);
    await press('ArrowRight');
    await press('ArrowRight');
    s = await state();
    check('ArrowRight in the top bar moves to the Media tab next to Home', s.key === 'tab-media', s.key);
    await press('ArrowLeft');
    await press('ArrowLeft');
    await press('ArrowLeft');
    await press('ArrowLeft');
    await press('ArrowLeft');
    await press('ArrowLeft');
    s = await state();
    check('ArrowLeft in the top bar stops at the profile chip without wrapping', s.key === 'top-profile', s.key);
    await press('ArrowDown');
    s = await state();
    check('ArrowDown from the top bar returns to the last focused content element', s.key === 'hero-appearance', s.key);
    await press('ArrowDown');
    s = await state();
    check('ArrowDown from hero buttons selects the hero tile', s.key === `tile-${notepadId}`, s.key);
    await press('ArrowLeft');
    s = await state();
    check('ArrowLeft stops at the first tile instead of jumping to the top bar', s.key === `tile-${notepadId}`, s.key);
    await press('ArrowRight');
    s = await state();
    check('ArrowRight moves to the next tile only', s.key === `tile-${cmdId}`, s.key);
    await press('ArrowRight');
    s = await state();
    check('ArrowRight stops at the last tile without wrapping', s.key === `tile-${cmdId}`, s.key);
    await press('ArrowLeft');
    await press('ArrowDown');
    await press('ArrowRight');
    await press('ArrowRight');
    s = await state();
    check('ArrowRight in the promo row stops at the last promo', s.key === 'promo-refresh', s.key);
    await ev(() => XB.Actions.goTab('home')); await sleep(250);
    s = await state();
    check('Home restarts on the hero primary action', s.key === 'hero-primary', s.key);

    // ---- Keyboard navigation & tabs ----
    await press('ArrowRight');
    s = await state();
    check('ArrowRight moves from hero to details button', s.key === 'hero-details', s.key);
    await press('ArrowRight');
    s = await state();
    check('ArrowRight moves from details to the cover button', s.key === 'hero-appearance', s.key);
    await press('ArrowLeft');
    await press('ArrowDown');
    await press('ArrowRight');
    s = await state();
    check('geometric navigation reaches game tiles', s.key === `tile-${cmdId}`, s.key);
    await ev(() => XB.Actions.goTab('library')); await sleep(300);
    await press('q');
    s = await state();
    check('L1/Q switches tab back', s.tab === 'home', s.tab);
    await press('e');
    s = await state();
    check('R1/E switches tab forward', s.tab === 'library', s.tab);
    await press('e');
    s = await state();
    check('R1/E reaches the Search tab', s.tab === 'search', s.tab);
    await press('Escape');
    s = await state();
    check('Circle/Escape returns to Home', s.tab === 'home', s.tab);

    // ---- Guide (PS) with keyboard and synthetic DualShock 4 events ----
    await press('g', 400);
    s = await state();
    check('PS/Guide opens overlay', s.top === 'guide' && s.key === 'guide-home', `${s.top}/${s.key}`);
    await press('Escape', 300);
    s = await state();
    check('Guide closes back to base layer', s.top === 'base', s.top);

    const sendDs4 = (payload) => app.evaluate(({ BrowserWindow }, p) => {
      BrowserWindow.getAllWindows()[0].webContents.send('ds4:event', p);
    }, payload);
    const ds4 = (buttons, extra = {}) => sendDs4({ t: 'state', transport: 'bt', battery: 80, charging: false, b: buttons, lx: 0, ly: 0, l2: 0, r2: 0, ...extra });
    await ev(() => { XB.Input.onMouseMove = () => {}; }); // Playwright's synthetic mouse would otherwise hover-focus elements
    await ds4({});
    await sleep(150);
    await ds4({ ps: true }); await sleep(120); await ds4({}); await sleep(300);
    s = await state();
    check('synthetic DS4 PS button opens Guide', s.top === 'guide', s.top);
    await ds4({ down: true }); await sleep(100); await ds4({}); await sleep(150);
    s = await state();
    check('synthetic DS4 D-pad navigates Guide', s.key === 'guide-library', s.key);
    await ds4({ circle: true }); await sleep(100); await ds4({}); await sleep(300);
    s = await state();
    check('synthetic DS4 Circle closes Guide', s.top === 'base', s.top);

    // Synthetic left stick: right must move right (and not up), left must move back.
    // Clear bridge direction state first so the stick press is treated as a fresh edge.
    await sendDs4({ t: 'state', transport: 'bt', battery: 80, charging: false, b: { up: true }, lx: 0, ly: 0, l2: 0, r2: 0 });
    await sleep(80);
    await ds4({});
    await sleep(80);
    await ev(() => XB.Actions.goTab('library')); await sleep(350);
    await press('ArrowDown');
    s = await state();
    const libStart = s.key;
    const readGrid = () => ev(() => {
      const cur = XB.Focus.currentEl;
      if (!cur) return null;
      const curCard = cur.closest('.gcard') || cur;
      const top0 = curCard.offsetTop;
      const cards = Array.from(document.querySelectorAll('#view .game-grid .gcard')).map((c) => {
        const b = c.getBoundingClientRect();
        return { key: c.dataset.focus, top: c.offsetTop, x: b.left + b.width / 2 };
      });
      const row = cards.filter((c) => Math.abs(c.top - top0) < 4).sort((a, b) => a.x - b.x);
      const i = row.findIndex((c) => c.key === cur.dataset.focus);
      return { start: cur.dataset.focus, right: i >= 0 && row[i + 1] ? row[i + 1].key : null, left: i > 0 ? row[i - 1].key : null, count: cards.length, row: row.map((c) => c.key) };
    });
    let grid = await readGrid();
    let guardMoves = 0;
    while (grid && !grid.right && guardMoves < 8) { await press('ArrowLeft', 140); grid = await readGrid(); guardMoves += 1; }
    check('library grid starts on a card with a right neighbour in the same row', libStart.startsWith('gcard-') && Boolean(grid && grid.right), `${libStart} ${JSON.stringify(grid)}`);
    if (grid && grid.right) {
      await ds4({}, { lx: 0.95 });
      await sleep(180);
      await ds4({}); await sleep(180);
      s = await state();
      check('synthetic DS4 left stick right moves right inside the grid', s.key === grid.right && s.tab === 'library', `${grid.start} -> ${s.key}`);
      await ds4({}, { lx: -0.95 });
      await sleep(180);
      await ds4({}); await sleep(180);
      s = await state();
      check('synthetic DS4 left stick left moves back left', s.key === grid.start, s.key);
    }
    await ev(() => XB.Actions.goTab('home')); await sleep(350);
    await press('ArrowRight');

    // ---- Search: Cyrillic query, dynamic suggestions, virtual keyboard ----
    await ev(() => XB.Actions.goTab('search')); await sleep(300);
    await ev((text) => { for (const ch of text) window.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true })); }, 'блокнот');
    await sleep(350);
    const searchCards = await ev(() => Array.from(document.querySelectorAll('#search-results [data-focus^="gcard-"]')).map((e) => e.dataset.arg));
    check('Russian search query finds a manually added local game', searchCards.includes(notepadId), JSON.stringify(searchCards));
    const sugInfo = await ev(() => {
      const sug = Array.from(document.querySelectorAll('.suggest-row [data-focus^="search-sug-"]')).map((e) => e.dataset.arg);
      const titles = XB.App.S.library.games.map((g) => g.title);
      const sources = XB.App.S.library.games.map((g) => XB.App.sourceLabel(g));
      return { sug, titles, sources, allReal: sug.every((w) => titles.includes(w) || sources.includes(w)), hasFakeLabel: sug.some((w) => /RPG|гонки|Кооператив|Экшен|Бесплатные/i.test(w)) };
    });
    check('search suggestions are built from the real library', sugInfo.sug.includes('Блокнот (тест)') && sugInfo.sug.includes('CMD (тест)') && sugInfo.allReal && !sugInfo.hasFakeLabel, JSON.stringify(sugInfo.sug));
    await press('Escape', 200);
    check('Escape clears search query', await ev(() => XB.App.S.searchQuery === ''));
    await ev(() => { XB.Actions.searchFocus(null, null, 'ds4'); }); await sleep(400);
    s = await state();
    check('gamepad A on search field opens virtual keyboard', s.top === 'keyboard', s.top);
    await page.keyboard.type('cmd', { delay: 50 }); await sleep(150);
    await press('Enter', 500);
    const searchAfterVk = await ev(() => ({ q: XB.App.S.searchQuery, cards: Array.from(document.querySelectorAll('#search-results [data-focus^="gcard-"]')).map((e) => e.dataset.arg), keys: Array.from(document.querySelectorAll('.suggest-row [data-focus^="search-sug-"]')).map((e) => e.dataset.arg) }));
    check('virtual keyboard fills search and finds the local command-line test entry', searchAfterVk.q === 'cmd' && searchAfterVk.cards.includes(cmdId), JSON.stringify(searchAfterVk));
    await press('Escape', 200); await press('Escape', 300);

    // ---- Profiles ----
    await ev(() => { XB.Actions.openProfiles(); }); await sleep(350);
    await ev(() => { XB.Actions.profileSelect('p2'); }); await sleep(400);
    check('profile switch updates active profile', await ev(() => XB.App.S.config.activeProfileId === 'p2' && XB.App.activeProfile().name === 'Player Two'));
    await ev(() => { XB.Actions.profilesClose(); }); await sleep(250);
    await ev(() => window.xbox.profile.switch('p1')); await sleep(350);

    // ---- Settings (safe toggles only) ----
    await ev(() => XB.Actions.goTab('settings')); await sleep(250);
    await ev(() => { XB.Actions.setBg('violet'); }); await sleep(350);
    check('background change persists for active profile', await ev(() => XB.App.activeProfile().background === 'violet'));
    await ev(() => { XB.Actions.setBg('emerald'); }); await sleep(250);

    // ---- Custom Home screen wallpaper (profile) and game Home cover (16:9) ----
    const wideA0 = await makeWide('A');
    const wideB0 = await makeWide('B');
    const wideNorm = await ev(async (src) => {
      const out = await XB.normalizeHero(src);
      return { isJpeg: /^data:image\/jpeg;base64,/.test(out), len: out.length, ok: out.length > 1000 && out.length <= 1150000 };
    }, wideA0);
    check('renderer crops a wide image to a 16:9 JPEG data URL', wideNorm.isJpeg && wideNorm.ok, JSON.stringify(wideNorm));
    const wideA = await ev((src) => XB.normalizeHero(src), wideA0);
    const wideB = await ev((src) => XB.normalizeHero(src), wideB0);
    check('wide cover test images differ and fit the config limit', wideA !== wideB && wideA.length <= 1150000 && wideB.length <= 1150000, `${wideA.length}/${wideB.length}`);

    const setProfileBg = await ev(async (bg) => {
      const res = await window.xbox.profile.update('p1', { backgroundDataUrl: bg });
      if (res && res.config) XB.App.setConfig(res.config, { force: true });
      XB.Actions.goTab('settings'); XB.Actions.settingsCat('interface');
      await new Promise((r) => setTimeout(r, 200));
      const prof = res.config.profiles.find((p) => p.id === 'p1');
      const theme = document.getElementById('bg-theme');
      const view = document.getElementById('view');
      return {
        ok: Boolean(res && res.ok), saved: prof && prof.backgroundDataUrl === bg,
        appBg: XB.App.activeProfile().backgroundDataUrl === bg,
        themeUsesImage: Boolean(theme && theme.style.backgroundImage.includes('data:image/jpeg;base64,')),
        hasCustomBtn: Boolean(view && view.querySelector('[data-focus="set-bg-custom"]')),
        customLabel: (view && view.querySelector('[data-focus="set-bg-custom"]') || {}).innerText || '',
        hasClearBtn: Boolean(view && view.querySelector('[data-focus="set-bg-clear"]')),
        presetActive: view ? view.querySelectorAll('.bg-swatch.active:not(.amb-swatch)').length : -1,
        bgUrlIsData: XB.App.backgroundUrl(XB.App.activeProfile()) === bg,
      };
    }, wideA);
    check('profile backgroundDataUrl is saved and used as the Home screen background', setProfileBg.ok && setProfileBg.saved && setProfileBg.appBg && setProfileBg.themeUsesImage && setProfileBg.bgUrlIsData, JSON.stringify({ ok: setProfileBg.ok, saved: setProfileBg.saved, theme: setProfileBg.themeUsesImage }));
    check('Settings -> Interface exposes custom wallpaper buttons for the active profile', setProfileBg.hasCustomBtn && /Заменить свою обложку/i.test(setProfileBg.customLabel) && setProfileBg.hasClearBtn && setProfileBg.presetActive === 0, JSON.stringify({ label: setProfileBg.customLabel, clear: setProfileBg.hasClearBtn, active: setProfileBg.presetActive }));

    const peBgState = await ev(async () => {
      XB.Actions.openEditor('p1');
      await new Promise((r) => setTimeout(r, 250));
      const root = document.querySelector('.layer-profile-edit');
      const custom = root && root.querySelector('[data-focus="pe-bg-custom"]');
      const out = {
        top: XB.Focus.top() && XB.Focus.top().id,
        draft: Boolean(XB.Overlays.instance('profile-edit') && XB.Overlays.instance('profile-edit').params.draft.backgroundDataUrl),
        customActive: Boolean(custom && custom.classList.contains('active')),
        hasClear: Boolean(root && root.querySelector('[data-focus="pe-bg-clear"]')),
        presetActive: root ? root.querySelectorAll('.bg-opt.active').length : -1,
      };
      XB.Actions.peCancel();
      await new Promise((r) => setTimeout(r, 150));
      return out;
    });
    check('profile editor shows the custom Home wallpaper as active and can remove it', peBgState.top === 'profile-edit' && peBgState.draft && peBgState.customActive && peBgState.hasClear && peBgState.presetActive === 1, JSON.stringify(peBgState));

    await ev(() => { XB.Actions.goTab('settings'); XB.Actions.setBg('ember'); }); await sleep(350);
    const afterPresetBg = await ev(() => ({
      background: XB.App.activeProfile().background,
      dataUrl: XB.App.activeProfile().backgroundDataUrl,
      themeSvg: Boolean(document.getElementById('bg-theme').style.backgroundImage.includes('backgrounds/ember.svg')),
      hasClear: Boolean(document.querySelector('[data-focus="set-bg-clear"]')),
    }));
    check('choosing a preset wallpaper clears the custom image and restores the SVG background', afterPresetBg.background === 'ember' && afterPresetBg.dataUrl === '' && afterPresetBg.themeSvg && !afterPresetBg.hasClear, JSON.stringify(afterPresetBg));
    const badProfileBg = await ev(() => window.xbox.profile.update('p1', { backgroundDataUrl: 'data:text/html;base64,PHNjcmlwdD4=' }));
    check('profile.update rejects invalid custom wallpaper data', Boolean(badProfileBg && badProfileBg.ok) && badProfileBg.config.profiles.find((p) => p.id === 'p1').backgroundDataUrl === '', JSON.stringify(badProfileBg && badProfileBg.config && badProfileBg.config.profiles.find((p) => p.id === 'p1').backgroundDataUrl));
    await ev(() => { XB.Actions.setBg('emerald'); }); await sleep(250);

    // ---- Game Bar guard setting (registry is disabled in tests via XBOX_SYSTEM_TWEAKS_OFF=1) ----
    const gbStates = await ev(async () => {
      const App = XB.App;
      XB.Actions.settingsCat('system');
      await new Promise((r) => setTimeout(r, 120));
      const toggle = () => document.querySelector('[data-focus="set-sys-gamebar"]');
      XB.Focus.focusEl(toggle(), { sound: false });
      const initial = { on: toggle() && toggle().classList.contains('on'), focus: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
      await XB.Actions.toggleSetting('system.blockGameBar');
      await new Promise((r) => setTimeout(r, 120));
      const afterOff = { on: toggle() && toggle().classList.contains('on'), cfg: App.S.config.settings.system.blockGameBar, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
      await XB.Actions.toggleSetting('system.blockGameBar');
      await new Promise((r) => setTimeout(r, 120));
      const afterOn = { on: toggle() && toggle().classList.contains('on'), cfg: App.S.config.settings.system.blockGameBar, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
      return { initial, afterOff, afterOn };
    });
    check('Game Bar guard has a working switch in Settings -> System', gbStates.initial.on === true && gbStates.initial.focus === 'set-sys-gamebar', JSON.stringify(gbStates.initial));
    check('Game Bar guard can be turned off and stays focused', gbStates.afterOff.on === false && gbStates.afterOff.cfg === false && gbStates.afterOff.key === 'set-sys-gamebar', JSON.stringify(gbStates.afterOff));
    check('Game Bar guard can be turned back on', gbStates.afterOn.on === true && gbStates.afterOn.cfg === true && gbStates.afterOn.key === 'set-sys-gamebar', JSON.stringify(gbStates.afterOn));
    await ev(() => XB.Actions.goTab('settings')); await sleep(200);

    // ---- Covers for any game: renderer crop, IPC save/clear, Details buttons ----
    const normCheck = await ev(async () => {
      const c = document.createElement('canvas');
      c.width = 640; c.height = 360;
      const x = c.getContext('2d');
      x.fillStyle = '#234'; x.fillRect(0, 0, 640, 360);
      x.fillStyle = '#9bf00b'; x.fillRect(40, 40, 560, 280);
      const out = await XB.normalizeCover(c.toDataURL('image/png'));
      return { prefix: out.slice(0, 23), len: out.length, isJpeg: /^data:image\/jpeg;base64,/.test(out), w: out.length > 1000 };
    });
    check('renderer crops and compresses a picked image to a 2:3 JPEG data URL', normCheck.isJpeg && normCheck.len <= 560000 && normCheck.w, JSON.stringify(normCheck));
    const setB = await ev((p) => window.xbox.library.setCover(p.id, p.cover), { id: notepadId, cover: coverB });
    check('library.setCover saves a new cover for a local game', Boolean(setB && setB.ok) && setB.library.games.find((g) => g.id === notepadId).coverDataUrl === coverB && setB.config.localGames.find((g) => g.id === notepadId).coverDataUrl === coverB);
    const setBad = await ev((id) => window.xbox.library.setCover(id, 'data:text/html;base64,PHNjcmlwdD4='), notepadId);
    check('library.setCover rejects invalid image data', Boolean(setBad && setBad.ok === false), JSON.stringify(setBad));
    const setMissing = await ev(() => window.xbox.library.setCover('missing-game', 'data:image/png;base64,AAAA'));
    check('library.setCover rejects an unknown game', Boolean(setMissing && setMissing.ok === false), JSON.stringify(setMissing));
    await sleep(350);
    const installedId = boot.games.find((g) => !g.isLocal).id;
    const setInstalled = await ev((p) => window.xbox.library.setCover(p.id, p.cover), { id: installedId, cover: coverB });
    const installedOv = setInstalled && setInstalled.config.gameOverrides[installedId];
    check('library.setCover saves a cover override for an installed game', Boolean(setInstalled && setInstalled.ok) && installedOv && installedOv.coverDataUrl === coverB && setInstalled.library.games.find((g) => g.id === installedId).coverDataUrl === coverB);
    const clearInstalled = await ev((id) => window.xbox.library.setCover(id, ''), installedId);
    check('clearing an installed game cover removes the override', Boolean(clearInstalled && clearInstalled.ok) && !clearInstalled.config.gameOverrides[installedId] && !clearInstalled.library.games.find((g) => g.id === installedId).coverDataUrl);
    await sleep(350);

    // ---- Game Home screen cover (16:9): independent from the 2:3 tile cover ----
    const setHeroInstalled = await ev((p) => window.xbox.library.setHero(p.id, p.hero), { id: installedId, hero: wideB });
    check('library.setHero saves a wide Home cover for an installed game', Boolean(setHeroInstalled && setHeroInstalled.ok) && setHeroInstalled.config.gameOverrides[installedId].heroDataUrl === wideB && setHeroInstalled.library.games.find((g) => g.id === installedId).heroDataUrl === wideB, JSON.stringify({ ok: setHeroInstalled && setHeroInstalled.ok }));
    const setBadHero = await ev((id) => window.xbox.library.setHero(id, 'data:text/html;base64,PHNjcmlwdD4='), installedId);
    check('library.setHero rejects invalid image data', Boolean(setBadHero && setBadHero.ok === false), JSON.stringify(setBadHero));
    const setMissingHero = await ev(() => window.xbox.library.setHero('missing-game', 'data:image/png;base64,AAAA'));
    check('library.setHero rejects an unknown game', Boolean(setMissingHero && setMissingHero.ok === false), JSON.stringify(setMissingHero));
    const setBothInstalled = await ev((p) => window.xbox.library.setCover(p.id, p.cover), { id: installedId, cover: coverB });
    const bothOv = setBothInstalled && setBothInstalled.config.gameOverrides[installedId];
    check('installed game keeps tile cover and Home cover as independent override fields', Boolean(setBothInstalled && setBothInstalled.ok) && bothOv && bothOv.coverDataUrl === coverB && bothOv.heroDataUrl === wideB, JSON.stringify({ cover: Boolean(bothOv && bothOv.coverDataUrl), hero: Boolean(bothOv && bothOv.heroDataUrl) }));
    // Pin the installed game so it appears as a tile in "Мои игры" on Home, then unpin it afterwards.
    const pinRes = await ev((id) => window.xbox.profile.togglePin(id), installedId);
    const pinAdded = Boolean(pinRes && pinRes.ok && pinRes.pinned);
    const heroHome = await ev(async (p) => {
      if (p.config) XB.App.setConfig(p.config, { force: true });
      if (p.library) XB.App.setLibrary(p.library, { force: true });
      XB.App.S.heroId = p.id;
      XB.Actions.goTab('home');
      await new Promise((r) => setTimeout(r, 350));
      const g = XB.App.game(p.id);
      const layer = document.getElementById('bg-game');
      const tileImg = document.querySelector(`.tile[data-focus="tile-${p.id}"] .tile-cover`);
      return {
        heroUrl: XB.App.heroUrl(g), coverUrl: XB.App.coverUrl(g),
        layerOn: Boolean(layer && layer.classList.contains('on')),
        layerImage: Boolean(layer && layer.style.backgroundImage.includes('data:image/jpeg;base64,')),
        tileExists: Boolean(document.querySelector(`.tile[data-focus="tile-${p.id}"]`)),
        tileCover: tileImg ? tileImg.src : '',
      };
    }, { id: installedId, config: pinAdded ? pinRes.config : setBothInstalled.config, library: setBothInstalled.library });
    check('Home screen uses the wide cover as its background while the tile keeps its own 2:3 cover', heroHome.heroUrl === wideB && heroHome.coverUrl === coverB && heroHome.layerOn && heroHome.layerImage && heroHome.tileExists && heroHome.tileCover === coverB, JSON.stringify({ hero: heroHome.heroUrl === wideB, cover: heroHome.coverUrl === coverB, layerOn: heroHome.layerOn, layerImage: heroHome.layerImage, tileExists: heroHome.tileExists, tile: heroHome.tileCover === coverB }));
    const clearHeroInstalled = await ev((id) => window.xbox.library.setHero(id, ''), installedId);
    const afterClearHeroOv = clearHeroInstalled && clearHeroInstalled.config.gameOverrides[installedId];
    const clearedGame = clearHeroInstalled && clearHeroInstalled.library.games.find((g) => g.id === installedId);
    check('clearing the Home cover keeps the tile cover override and falls back to it for heroUrl', Boolean(clearHeroInstalled && clearHeroInstalled.ok) && afterClearHeroOv && afterClearHeroOv.coverDataUrl === coverB && !afterClearHeroOv.heroDataUrl && clearedGame && clearedGame.heroDataUrl === '' && clearedGame.coverDataUrl === coverB);
    const clearBothInstalled = await ev((id) => window.xbox.library.setCover(id, ''), installedId);
    check('clearing the tile cover after the Home cover removes the empty override', Boolean(clearBothInstalled && clearBothInstalled.ok) && !clearBothInstalled.config.gameOverrides[installedId]);
    let finalCfg = clearBothInstalled.config;
    if (pinAdded) {
      const unpin = await ev((id) => window.xbox.profile.togglePin(id), installedId);
      if (unpin && unpin.ok) finalCfg = unpin.config;
    }
    await ev((p) => { XB.App.setConfig(p.config, { force: true }); XB.App.setLibrary(p.library, { force: true }); }, { config: finalCfg, library: clearBothInstalled.library });
    await sleep(350);

    await ev((id) => XB.Actions.openDetails(id), notepadId); await sleep(400);
    const det1 = await ev(() => {
      const root = document.querySelector('.layer-details');
      const coverBtn = root && root.querySelector('[data-focus="det-cover"]');
      const img = root && root.querySelector('.det-cover img');
      return {
        top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        hasCoverBtn: Boolean(coverBtn), coverLabel: coverBtn ? coverBtn.innerText : '',
        hasClear: Boolean(root && root.querySelector('[data-focus="det-clear-cover"]')),
        hasHeroBtn: Boolean(root && root.querySelector('[data-focus="det-hero"]')),
        heroLabel: (root && root.querySelector('[data-focus="det-hero"]') || {}).innerText || '',
        hasStore: Boolean(root && root.querySelector('[data-focus="det-store"],[data-focus="det-refresh"]')),
        img: img ? img.src.slice(0, 23) : '', text: root ? root.innerText : '',
      };
    });
    check('Details shows Play, tile/Home cover buttons and no store actions', det1.top === 'details' && det1.key === 'det-play' && det1.hasCoverBtn && /Сменить обложку/i.test(det1.coverLabel) && det1.hasClear && det1.hasHeroBtn && /обложка главного экрана/i.test(det1.heroLabel) && !det1.hasStore && det1.img === 'data:image/jpeg;base64,' && !/Game Pass|Открыть магазин/i.test(det1.text), JSON.stringify({ top: det1.top, key: det1.key, label: det1.coverLabel, hero: det1.heroLabel, hasStore: det1.hasStore }));
    await ev((id) => XB.Actions.detClearCover(id), notepadId); await sleep(500);
    const cleared = await ev((id) => {
      const g = XB.App.S.library.games.find((x) => x.id === id);
      const entry = XB.App.S.config.localGames.find((x) => x.id === id);
      const root = document.querySelector('.layer-details');
      const btn = root && root.querySelector('[data-focus="det-cover"]');
      return {
        cover: g && g.coverDataUrl, cfgCover: entry && entry.coverDataUrl,
        top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        hasClear: Boolean(root && root.querySelector('[data-focus="det-clear-cover"]')),
        coverLabel: btn ? btn.innerText : '', hasImg: Boolean(root && root.querySelector('.det-cover img')),
      };
    }, notepadId);
    check('removing a cover from Details clears it and updates the open Details screen', cleared.cover === '' && cleared.cfgCover === '' && cleared.top === 'details' && cleared.key === 'det-cover' && !cleared.hasClear && /Добавить обложку/i.test(cleared.coverLabel) && !cleared.hasImg, JSON.stringify(cleared));
    const restoreCover = await ev((p) => window.xbox.library.setCover(p.id, p.cover), { id: notepadId, cover: coverA });
    check('restoring the local game cover works', Boolean(restoreCover && restoreCover.ok) && restoreCover.library.games.find((g) => g.id === notepadId).coverDataUrl === coverA);
    await sleep(350);
    await ev(() => XB.Actions.detClose()); await sleep(250);

    // ---- Appearance dialog from Home hero: both covers + independent clearing ----
    await ev((id) => { XB.App.S.heroId = id; XB.Actions.heroAppearance(id); }, notepadId); await sleep(400);
    const ap1 = await ev(() => {
      const root = document.querySelector('.layer-appearance');
      const btn = (k) => root && root.querySelector(`[data-focus="${k}"]`);
      return {
        top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        hasCover: Boolean(btn('ap-cover')), hasHero: Boolean(btn('ap-hero')), hasClearCover: Boolean(btn('ap-clear-cover')), hasClearHero: Boolean(btn('ap-clear-hero')),
        coverImg: Boolean(root && root.querySelector('.ap-cover img')), wideEmpty: Boolean(root && root.querySelector('.ap-empty')),
        text: root ? root.innerText : '',
      };
    });
    check('Appearance dialog opens from Home and shows tile and Home cover slots', ap1.top === 'appearance' && ap1.key === 'ap-cover' && ap1.hasCover && ap1.hasHero && ap1.hasClearCover && !ap1.hasClearHero && ap1.coverImg && ap1.wideEmpty && /Обложка плитки/.test(ap1.text) && /Обложка главного экрана/.test(ap1.text), JSON.stringify({ top: ap1.top, key: ap1.key, hasHero: ap1.hasHero, wideEmpty: ap1.wideEmpty }));
    const setLocalHero = await ev((p) => window.xbox.library.setHero(p.id, p.hero), { id: notepadId, hero: wideA });
    check('library.setHero saves a wide Home cover for a local game', Boolean(setLocalHero && setLocalHero.ok) && setLocalHero.config.localGames.find((g) => g.id === notepadId).heroDataUrl === wideA && setLocalHero.library.games.find((g) => g.id === notepadId).heroDataUrl === wideA && setLocalHero.config.localGames.find((g) => g.id === notepadId).coverDataUrl === coverA);
    await ev((p) => { XB.App.setConfig(p.config, { force: true }); XB.App.setLibrary(p.library, { force: true }); if (XB.Overlays.has('appearance')) XB.Overlays.rerender('appearance', 'ap-hero'); }, { config: setLocalHero.config, library: setLocalHero.library }); await sleep(400);
    const ap2 = await ev(() => {
      const root = document.querySelector('.layer-appearance');
      const img = root && root.querySelector('.ap-wide img');
      return { hasClearHero: Boolean(root && root.querySelector('[data-focus="ap-clear-hero"]')), wideImg: img ? img.src.slice(0, 23) : '', hasClearCover: Boolean(root && root.querySelector('[data-focus="ap-clear-cover"]')), coverImg: Boolean(root && root.querySelector('.ap-cover img')) };
    });
    check('Appearance dialog previews both the tile cover and the wide Home cover', ap2.hasClearHero && ap2.wideImg === 'data:image/jpeg;base64,' && ap2.hasClearCover && ap2.coverImg, JSON.stringify(ap2));
    await ev(() => XB.Actions._refreshCoverLayers('hero', 'ap')); await sleep(300);
    const bgHero = await ev(() => { const l = document.getElementById('bg-game'); return { on: Boolean(l && l.classList.contains('on')), src: l ? l.style.backgroundImage.slice(0, 28) : '' }; });
    check('Home background switches to the chosen wide Home cover', bgHero.on && bgHero.src === 'url("data:image/jpeg;base64,', JSON.stringify(bgHero));
    await ev((id) => XB.Actions.apClearHero(id), notepadId); await sleep(450);
    const ap3 = await ev((id) => {
      const root = document.querySelector('.layer-appearance');
      return {
        top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        hasClearHero: Boolean(root && root.querySelector('[data-focus="ap-clear-hero"]')), wideEmpty: Boolean(root && root.querySelector('.ap-empty')),
        hero: XB.App.game(id).heroDataUrl, cover: XB.App.game(id).coverDataUrl,
      };
    }, notepadId);
    check('removing the Home cover from the dialog keeps the tile cover and updates the dialog', ap3.top === 'appearance' && ap3.key === 'ap-hero' && !ap3.hasClearHero && ap3.wideEmpty && ap3.hero === '' && ap3.cover === coverA, JSON.stringify(ap3));
    await ev(() => XB.Actions.appearanceClose()); await sleep(250);
    check('Appearance dialog closes back to the base layer', (await state()).top === 'base');

    await ev((id) => XB.Actions.openDetails(id), installedId); await sleep(350);
    const detInstalled = await ev(() => {
      const root = document.querySelector('.layer-details');
      return { hasCover: Boolean(root && root.querySelector('[data-focus="det-cover"]')), hasStore: Boolean(root && root.querySelector('[data-focus="det-store"]')), coverLabel: (root && root.querySelector('[data-focus="det-cover"]') || {}).innerText || '' };
    });
    check('installed games also offer the cover button in Details', detInstalled.hasCover && /Добавить обложку/i.test(detInstalled.coverLabel) && !detInstalled.hasStore, JSON.stringify(detInstalled));
    await ev(() => XB.Actions.detClose()); await sleep(250);

    // ---- Local game + real launch session (Notepad) ----
    const cfgRes = await ev(() => window.xbox.settings.update('gameMode', {
      cleanupBeforeLaunch: false, cleanupOnStart: false, closeLaunchersBeforeLaunch: false, aggressiveness: 'off',
    }));
    check('test configuration saved (cleanup disabled)', cfgRes && cfgRes.ok === true);
    await sleep(300);
    await ev((id) => { XB.App.S.heroId = id; XB.Actions.goTab('home'); }, notepadId); await sleep(350);
    const homeCoverNow = await ev((id) => (document.querySelector(`.tile[data-focus="tile-${id}"] .tile-cover`) || {}).src || '', notepadId);
    check('restored cover is rendered on the Home tile', homeCoverNow === coverA);

    await ev((id) => { XB.Actions.launchGame(id); }, notepadId);
    let running = false;
    let seenActive = false;
    for (let i = 0; i < 60; i++) {
      s = await state();
      const phase = s.session && s.session.phase;
      if (phase && phase !== 'idle') seenActive = true;
      if (phase === 'running') { running = true; break; }
      if (phase === 'idle' && seenActive) break; // failed and rolled back
      await sleep(250);
    }
    check('game session reaches running state', running, JSON.stringify(s.session));
    await sleep(700);
    const winInfo = await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      return { minimized: w.isMinimized(), visible: w.isVisible() };
    });
    check('launcher window is minimized while the game runs', winInfo.minimized && !winInfo.visible, JSON.stringify(winInfo));

    // Restore the window for the remaining UI checks, then stop the game from Guide → confirm.
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.restore(); w.show(); w.center(); });
    await sleep(700);
    await press('g', 400);
    const guideKeys = await ev(() => Array.from(document.querySelectorAll('.layer-guide [data-focus]')).map((e) => e.dataset.focus));
    check('Guide offers "close game" while running', guideKeys.includes('guide-stop'));
    await press('g', 300);
    await ev(() => { XB.Actions.stopGame(); }); await sleep(450);
    s = await state();
    check('stopping a game asks for confirmation', s.top === 'confirm' && s.session.phase === 'running', `${s.top}/${s.session.phase}`);
    await ev(() => { XB.Actions.confirmOk(); });
    let idle = false;
    for (let i = 0; i < 40; i++) {
      s = await state();
      if (s.session && s.session.phase === 'idle') { idle = true; break; }
      await sleep(300);
    }
    check('session finishes and returns to idle', idle, JSON.stringify(s.session));
    await sleep(900);
    const after = await ev((id) => {
      const g = XB.App.S.library.games.find((x) => x.id === id);
      const p = XB.App.activeProfile();
      return { playCount: g && g.playCount, recent0: p.recent[0], installed: g && g.installed, hasCover: Boolean(g && /^data:image\/jpeg;base64,/.test(g.coverDataUrl || '') && g.coverDataUrl.length > 5000) };
    }, notepadId);
    check('play count and recent list updated after session', after.playCount === 1 && after.recent0 === notepadId && after.installed && after.hasCover, JSON.stringify(after));

    // Remove the Notepad test entry again.
    const rm = await ev((id) => window.xbox.library.removeLocal(id), notepadId);
    check('local game removed cleanly', Boolean(rm && rm.ok === true));
    await sleep(350);

    // ---- Launch failure overlay (local entry whose executable disappeared) ----
    const dummyPath = path.join(dataDir, 'disappeared-game-test.exe');
    fs.writeFileSync(dummyPath, 'placeholder for the launch failure test');
    const addDummy = await ev((p) => window.xbox.library.addLocal({ path: p, title: 'Пропавшая игра (тест)', processName: '' }), dummyPath);
    dummyId = addDummy && addDummy.id;
    check('temporary local entry for the failure test is added', Boolean(addDummy && addDummy.ok && dummyId));
    fs.unlinkSync(dummyPath);
    await sleep(350);
    await ev((id) => { XB.Actions.launchGame(id); }, dummyId); await sleep(1000);
    s = await state();
    const failInfo = await ev(() => {
      const inst = XB.Overlays.instance('launch');
      const root = document.querySelector('.layer-launch');
      return { top: XB.Focus.top() && XB.Focus.top().id, failed: Boolean(inst && inst.params.failed), error: inst && inst.params.failed, focus: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus, text: root ? root.innerText : '' };
    });
    check('missing executable shows failure overlay with close button', failInfo.top === 'launch' && failInfo.failed && failInfo.focus === 'launch-close' && /Не удалось запустить игру|не найден/i.test(failInfo.text), JSON.stringify({ top: failInfo.top, failed: failInfo.failed, focus: failInfo.focus, error: failInfo.error }));
    await ev(() => { XB.Actions.launchClose(); }); await sleep(250);
    s = await state();
    check('failure overlay closes', s.top === 'base', s.top);

    // Remove the remaining temporary local entries.
    const rmDummy = await ev((id) => window.xbox.library.removeLocal(id), dummyId);
    const rmCmd = await ev((id) => window.xbox.library.removeLocal(id), cmdId);
    await sleep(500);
    const cleanupState = await ev((ids) => {
      const cfg = XB.App.S.config;
      const lib = XB.App.S.library;
      const p = XB.App.activeProfile();
      return {
        localGames: cfg.localGames.map((g) => g.id), libraryLocal: lib.games.filter((g) => g.isLocal).map((g) => g.id),
        pinned: p.pinned.slice(), favorites: p.favorites.slice(), recent: p.recent.slice(),
        overrides: Object.keys(cfg.gameOverrides || {}), ids: lib.games.map((g) => g.id),
        gone: ![ids.notepadId, ids.cmdId, ids.dummyId].some((id) => lib.games.some((g) => g.id === id)),
        dummyOverrideGone: !(ids.dummyId in (cfg.gameOverrides || {})),
      };
    }, { notepadId, cmdId, dummyId });
    check('all temporary local games are removed from the library and profile lists', Boolean(rmDummy && rmDummy.ok && rmCmd && rmCmd.ok) && cleanupState.gone && cleanupState.dummyOverrideGone && cleanupState.localGames.length === 0 && cleanupState.libraryLocal.length === 0 && cleanupState.pinned.length === 0 && cleanupState.favorites.length === 0 && cleanupState.recent.length === 0 && cleanupState.overrides.length === 0, JSON.stringify(cleanupState));

    await ev(() => { XB.Actions.showLogs(); }); await sleep(450);
    const logInfo = await ev(() => {
      const pre = document.querySelector('.layer-logs .logs-pre');
      const text = pre ? pre.textContent : '';
      return { top: XB.Focus.top() && XB.Focus.top().id, lines: text ? text.split('\n').length : 0, hasSession: /session-finished/.test(text), hasFailure: /launch-failed/.test(text) };
    });
    check('session log shows recorded session and launch failure entries', logInfo.top === 'logs' && logInfo.lines > 0 && logInfo.hasSession && logInfo.hasFailure, JSON.stringify(logInfo));
    await ev(() => { XB.Actions.logsClose(); }); await sleep(200);

    // ---- Own Wi-Fi / Bluetooth menus (real read-only state, simulated mutations in test mode) ----
    await ev(() => { XB.Actions.goTab('home'); }); await sleep(350);

    await ev(() => { XB.Actions.topNet(); });
    const wifiReady = await waitFor(() => ev(() => {
      const inst = XB.Overlays.instance('wifi');
      if (!inst) return null;
      const p = inst.params;
      if (p.loading || p.refreshing || !p.data) return null;
      return { ok: Boolean(p.data.ok), top: XB.Focus.top() && XB.Focus.top().id };
    }), 45000, 300);
    check('top-net opens the own Wi-Fi menu and reads the real adapter state', Boolean(wifiReady && wifiReady.ok && wifiReady.top === 'wifi'), JSON.stringify(wifiReady));
    await sleep(350);
    const wifiInfo = await ev(() => {
      const inst = XB.Overlays.instance('wifi');
      const p = inst ? inst.params : {};
      const d = p.data || {};
      const root = document.querySelector('.layer-wifi');
      const rows = Array.from(root ? root.querySelectorAll('.net-row') : []);
      const radioBtn = root ? root.querySelector('[data-focus="wifi-radio"]') : null;
      return {
        top: XB.Focus.top() && XB.Focus.top().id,
        key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        keys: Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus),
        names: rows.map((r) => (r.querySelector('.net-name') || {}).textContent || ''),
        actions: rows.map((r) => r.dataset.action),
        available: d.available, radio: d.radio, connected: Boolean(d.connected), ssid: d.ssid || '',
        dataNets: (d.networks || []).map((n) => ({ ssid: n.ssid, security: n.security, known: Boolean(n.known), connected: Boolean(n.connected) })),
        text: root ? root.innerText : '',
        hasTestBanner: Boolean(root && root.querySelector('.net-banner.info')),
        radioAction: radioBtn ? radioBtn.dataset.action : '',
        hasDisconnect: Boolean(root && root.querySelector('[data-focus="wifi-disconnect"]')),
        testModeFlag: Boolean(XB.App.S.app && XB.App.S.app.tweaksOff),
      };
    });
    // Note: the real adapter currently sees exactly one network (a phone hotspot), so only assert generic texts.
    // (.net-current-label is uppercased by CSS, so innerText is matched case-insensitively.)
    check('Wi-Fi menu lists real scanned networks with security, signal and current connection', wifiInfo.top === 'wifi' && wifiInfo.available === true && wifiInfo.dataNets.length >= 1 && wifiInfo.names.length === wifiInfo.dataNets.length && wifiInfo.actions.every((a) => a === 'wifiPick') && wifiInfo.keys.includes('wifi-radio') && wifiInfo.keys.includes('wifi-refresh') && wifiInfo.keys.includes('wifi-close') && wifiInfo.radioAction === 'wifiToggleRadio' && wifiInfo.testModeFlag && wifiInfo.hasTestBanner && /Текущее подключение/i.test(wifiInfo.text) && /Доступные сети/.test(wifiInfo.text) && /%/.test(wifiInfo.text), JSON.stringify({ n: wifiInfo.dataNets.length, names: wifiInfo.names, ssid: wifiInfo.ssid, radio: wifiInfo.radio, banner: wifiInfo.hasTestBanner, flag: wifiInfo.testModeFlag }));
    check('Wi-Fi menu shows the real current connection and starts focus on the first real network', wifiInfo.connected === true && Boolean(wifiInfo.ssid) && wifiInfo.hasDisconnect && wifiInfo.key === 'wifi-net-0' && wifiInfo.names[0] === wifiInfo.dataNets[0].ssid, `${wifiInfo.key} / ${wifiInfo.ssid} / ${wifiInfo.names[0]}`);

    const wifiCurrent = wifiInfo.dataNets.find((n) => n.connected);
    if (wifiCurrent) {
      await ev((ssid) => { XB.Actions.wifiPick(ssid); }, wifiCurrent.ssid); await sleep(350);
      const already = await ev(() => ({
        top: XB.Focus.top() && XB.Focus.top().id,
        key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
      }));
      check('picking the already connected network only shows an info toast', already.top === 'wifi' && already.key === 'wifi-net-0' && /уже подключены/i.test(already.toasts), JSON.stringify({ top: already.top, key: already.key }));
    } else {
      check('picking the already connected network only shows an info toast', false, 'no connected network in real state');
    }

    const wifiDisc = await ev(async () => {
      const res = await XB.Overlays.disconnectWifi();
      const inst = XB.Overlays.instance('wifi');
      const p = inst ? inst.params : {};
      const d = p.data || {};
      const root = document.querySelector('.layer-wifi');
      return {
        res, connected: Boolean(d.connected), ssid: d.ssid || '', simulated: Boolean(p.simulated || d.simulated),
        notice: (p.notice && p.notice.text) || '', text: root ? root.innerText : '',
        keys: Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus),
        key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus, top: XB.Focus.top() && XB.Focus.top().id,
        toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
      };
    });
    check('Wi-Fi disconnect is simulated in test mode and updates the menu', Boolean(wifiDisc.res && wifiDisc.res.ok && wifiDisc.res.simulated) && wifiDisc.connected === false && wifiDisc.simulated && /Тестовый режим/.test(wifiDisc.notice) && wifiDisc.text.includes('Тестовый режим') && wifiDisc.keys.includes('wifi-net-0') && wifiDisc.top === 'wifi' && wifiDisc.key === 'wifi-net-0' && /имитировано/.test(wifiDisc.toasts), JSON.stringify({ ok: wifiDisc.res && wifiDisc.res.ok, connected: wifiDisc.connected, notice: wifiDisc.notice, key: wifiDisc.key }));

    const wifiRe = await ev(async (ssid) => {
      const res = await XB.Overlays.wifiConnectTo(ssid, '');
      const inst = XB.Overlays.instance('wifi');
      const p = inst ? inst.params : {};
      const d = p.data || {};
      const root = document.querySelector('.layer-wifi');
      const firstRow = root && root.querySelector('.net-row');
      return {
        res, connected: Boolean(d.connected), ssid: d.ssid || '', simulated: Boolean(p.simulated || d.simulated),
        netConnected: Boolean(d.networks && d.networks.find((n) => n.ssid === ssid && n.connected)),
        notice: (p.notice && p.notice.text) || '', key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        firstRow: firstRow ? firstRow.innerText : '', text: root ? root.innerText : '',
      };
    }, wifiInfo.dataNets[0].ssid);
    check('Wi-Fi connect to a real known network is simulated and updates the menu', Boolean(wifiRe.res && wifiRe.res.ok && wifiRe.res.simulated) && wifiRe.connected && wifiRe.ssid === wifiInfo.dataNets[0].ssid && wifiRe.netConnected && wifiRe.simulated && /Тестовый режим/.test(wifiRe.notice) && wifiRe.text.includes('Тестовый режим') && wifiRe.key === 'wifi-net-0' && /Подключено/.test(wifiRe.firstRow), JSON.stringify({ ok: wifiRe.res && wifiRe.res.ok, ssid: wifiRe.ssid, connected: wifiRe.connected, key: wifiRe.key }));

    const wifiRadioOff = await ev(async () => {
      const res = await XB.Overlays.toggleWifiRadio();
      const inst = XB.Overlays.instance('wifi'); const p = inst ? inst.params : {}; const d = p.data || {};
      const root = document.querySelector('.layer-wifi');
      return { res, radio: d.radio, text: root ? root.innerText : '', key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus, simulated: Boolean(p.simulated || d.simulated) };
    });
    check('Wi-Fi radio toggle off is simulated and shows the radio-off state', Boolean(wifiRadioOff.res && wifiRadioOff.res.ok && wifiRadioOff.res.simulated && wifiRadioOff.res.radio === 'off') && wifiRadioOff.radio === 'off' && wifiRadioOff.simulated && /Wi-Fi выключен/.test(wifiRadioOff.text) && /Тестовый режим/.test(wifiRadioOff.text) && wifiRadioOff.key === 'wifi-radio', JSON.stringify({ radio: wifiRadioOff.radio, key: wifiRadioOff.key, res: wifiRadioOff.res && { ok: wifiRadioOff.res.ok, radio: wifiRadioOff.res.radio, simulated: wifiRadioOff.res.simulated } }));

    await ev((ssid) => { XB.Actions.wifiPick(ssid); }, wifiInfo.dataNets[0].ssid); await sleep(300);
    const wifiPickOff = await ev(() => ({
      top: XB.Focus.top() && XB.Focus.top().id,
      hasKeyboard: XB.Overlays.has('keyboard'),
      toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
    }));
    check('picking a network while Wi-Fi is off is refused with a hint', wifiPickOff.top === 'wifi' && !wifiPickOff.hasKeyboard && /Wi-Fi выключен/.test(wifiPickOff.toasts), JSON.stringify(wifiPickOff));

    const wifiRadioOn = await ev(async () => {
      const res = await XB.Overlays.toggleWifiRadio();
      const inst = XB.Overlays.instance('wifi'); const p = inst ? inst.params : {}; const d = p.data || {};
      const root = document.querySelector('.layer-wifi');
      return { res, radio: d.radio, text: root ? root.innerText : '', key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
    });
    check('Wi-Fi radio toggle on is simulated and shows the enabled state', Boolean(wifiRadioOn.res && wifiRadioOn.res.ok && wifiRadioOn.res.simulated && wifiRadioOn.res.radio === 'on') && wifiRadioOn.radio === 'on' && /Wi-Fi включён/.test(wifiRadioOn.text) && wifiRadioOn.key === 'wifi-radio', JSON.stringify({ radio: wifiRadioOn.radio, key: wifiRadioOn.key }));

    // Password entry: synthetic secured network -> masked virtual keyboard, nothing leaked in DOM after cancel.
    await ev(() => {
      const inst = XB.Overlays.instance('wifi');
      if (!inst || !inst.params.data) return false;
      inst.params.data.networks.push({ ssid: 'XboxLauncher-Test-Secure', signal: 48, band: '5 GHz', security: 'personal', known: false, connected: false });
      XB.Overlays.rerender('wifi', 'wifi-net-0');
      return true;
    });
    await ev(() => { XB.Actions.wifiPick('XboxLauncher-Test-Secure'); }); await sleep(400);
    const vkOpen = await ev(() => {
      const top = XB.Focus.top() && XB.Focus.top().id;
      const inst = XB.Overlays.instance('keyboard');
      return { top, mask: Boolean(inst && inst.params && inst.params.mask === true), key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
    });
    check('picking an unknown secured network opens the masked virtual keyboard', vkOpen.top === 'keyboard' && vkOpen.mask && vkOpen.key === 'vk-done', JSON.stringify(vkOpen));
    const secret = 'Secret-Pass-42';
    await page.keyboard.type(secret, { delay: 35 }); await sleep(250);
    const maskInfo = await ev((plain) => {
      const display = document.querySelector('.layer-keyboard .vk-display');
      const root = document.querySelector('.layer-keyboard');
      return {
        top: XB.Focus.top() && XB.Focus.top().id,
        display: display ? display.textContent : '',
        bullets: display ? (display.textContent.match(/•/g) || []).length : 0,
        plainInKeyboard: Boolean(root && root.innerHTML.includes(plain)),
        plainInDocument: document.documentElement.innerHTML.includes(plain),
      };
    }, secret);
    check('masked virtual keyboard hides the Wi-Fi password as bullets in the DOM', maskInfo.top === 'keyboard' && maskInfo.bullets === secret.length && !maskInfo.display.includes('Secret-Pass') && !maskInfo.plainInKeyboard && !maskInfo.plainInDocument, JSON.stringify({ bullets: maskInfo.bullets, display: maskInfo.display }));
    await press('Escape', 350);
    const afterVkCancel = await ev((plain) => {
      const root = document.querySelector('.layer-wifi');
      return {
        top: XB.Focus.top() && XB.Focus.top().id, hasKb: XB.Overlays.has('keyboard'), topExists: Boolean(root),
        plainInDocument: document.documentElement.innerHTML.includes(plain),
        key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
      };
    }, secret);
    check('cancelling the password keyboard leaves no password in the DOM and keeps the Wi-Fi menu open', afterVkCancel.top === 'wifi' && !afterVkCancel.hasKb && afterVkCancel.topExists && !afterVkCancel.plainInDocument && Boolean(afterVkCancel.key) && afterVkCancel.key.startsWith('wifi-'), JSON.stringify({ top: afterVkCancel.top, key: afterVkCancel.key }));

    await ev(() => { XB.Actions.wifiClose(); }); await sleep(300);
    check('Wi-Fi menu closes back to the base layer', (await state()).top === 'base' && !(await ev(() => XB.Overlays.has('wifi'))));

    // Control Center tiles -> own Wi-Fi / Bluetooth menus.
    await ev(() => { XB.Actions.topPad(); }); await sleep(350);
    const ccInfo = await ev(() => {
      const root = document.querySelector('.layer-cc');
      const keys = Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus);
      const act = (k) => { const e = root ? root.querySelector(`[data-focus="${k}"]`) : null; return e ? e.dataset.action : ''; };
      const row = root ? root.querySelector('.cc-actions-row') : null;
      return { top: XB.Focus.top() && XB.Focus.top().id, keys, netAct: act('cc-net'), btAct: act('cc-bt'), rowClass: row ? row.className : '', title: root ? root.innerText : '' };
    });
    check('Control Center tiles point to the own Wi-Fi and Bluetooth menus', ccInfo.top === 'cc' && ccInfo.netAct === 'ccNet' && ccInfo.btAct === 'ccBluetooth' && ccInfo.keys.includes('cc-minimize') && !/cc-actions-five/.test(ccInfo.rowClass) && ccInfo.keys.includes('cc-net') && ccInfo.keys.includes('cc-bt'), JSON.stringify({ top: ccInfo.top, netAct: ccInfo.netAct, btAct: ccInfo.btAct, rowClass: ccInfo.rowClass }));
    await ev(() => { XB.Actions.ccNet(); });
    const ccNetReady = await waitFor(() => ev(() => {
      const inst = XB.Overlays.instance('wifi');
      if (!inst || inst.params.refreshing || inst.params.loading || !inst.params.data) return null;
      return { top: XB.Focus.top() && XB.Focus.top().id, cc: XB.Overlays.has('cc'), key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
    }), 30000, 250);
    check('Control Center Wi-Fi tile closes CC and opens the own Wi-Fi menu', Boolean(ccNetReady && ccNetReady.top === 'wifi' && !ccNetReady.cc && Boolean(ccNetReady.key) && ccNetReady.key.startsWith('wifi-')), JSON.stringify(ccNetReady));
    await ev(() => { XB.Actions.wifiClose(); }); await sleep(250);

    await ev(() => { XB.Actions.topPad(); }); await sleep(300);
    await ev(() => { XB.Actions.ccBluetooth(); });
    const btReady = await waitFor(() => ev(() => {
      const inst = XB.Overlays.instance('bluetooth');
      if (!inst) return null;
      const p = inst.params;
      if (p.loading || p.refreshing || !p.data) return null;
      return { ok: Boolean(p.data.ok), top: XB.Focus.top() && XB.Focus.top().id, cc: XB.Overlays.has('cc') };
    }), 45000, 300);
    check('Control Center Bluetooth tile closes CC and opens the own Bluetooth menu', Boolean(btReady && btReady.ok && btReady.top === 'bluetooth' && !btReady.cc), JSON.stringify(btReady));
    await sleep(350);
    const readBt = () => ev(() => {
      const inst = XB.Overlays.instance('bluetooth');
      const p = inst ? inst.params : {};
      const d = p.data || {};
      const root = document.querySelector('.layer-bluetooth');
      const rows = Array.from(root ? root.querySelectorAll('.net-row') : []);
      const radioBtn = root ? root.querySelector('[data-focus="bt-radio"]') : null;
      return {
        top: XB.Focus.top() && XB.Focus.top().id,
        key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        keys: Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus),
        names: rows.map((r) => (r.querySelector('.net-name') || {}).textContent || ''),
        actions: rows.map((r) => r.dataset.action),
        icons: rows.map((r) => Boolean(r.querySelector('.net-ic .ic'))),
        available: d.available, radio: d.radio,
        devices: (d.devices || []).map((x) => ({ id: x.id, name: x.name, kind: x.kind, connected: Boolean(x.connected), transport: x.transport, paired: Boolean(x.paired) })),
        text: root ? root.innerText : '',
        hasTestBanner: Boolean(root && root.querySelector('.net-banner.info')),
        radioAction: radioBtn ? radioBtn.dataset.action : '',
      };
    });
    // The physical Bluetooth adapter may be off or have no paired devices: the read-only checks below
    // adapt to the real state, then the interaction checks use synthetic paired devices injected into
    // the menu state (mutations stay simulated in the test mode).
    const btInfo = await readBt();
    const btRadioOffReal = btInfo.radio === 'off' || btInfo.radio === 'disabled';
    const btCommonOk = btInfo.top === 'bluetooth' && btInfo.available === true && btInfo.names.length === btInfo.devices.length && btInfo.actions.every((a) => a === 'btPick') && btInfo.icons.every(Boolean) && btInfo.keys.includes('bt-radio') && btInfo.keys.includes('bt-refresh') && btInfo.keys.includes('bt-close') && btInfo.radioAction === 'btToggleRadio' && btInfo.hasTestBanner && btInfo.text.includes('Тестовый режим') && /новые устройства не сопрягаются/i.test(btInfo.text);
    const btListOk = btRadioOffReal
      ? (btInfo.devices.length === 0 && /Bluetooth выключен/.test(btInfo.text))
      : (btInfo.devices.length >= 1 && /Не подключено|Подключено/.test(btInfo.text));
    check('Bluetooth menu reads the real adapter state and lists paired devices with kind icons and statuses', btCommonOk && btListOk, JSON.stringify({ n: btInfo.devices.length, names: btInfo.names, kinds: btInfo.devices.map((d) => d.kind), radio: btInfo.radio }));
    const btStartKeyOk = btRadioOffReal
      ? btInfo.key === 'bt-radio'
      : (btInfo.devices.length ? (btInfo.key === 'bt-dev-0' && btInfo.names[0] === btInfo.devices[0].name) : btInfo.key === 'bt-refresh');
    check('Bluetooth menu starts focus on the first real device (or on the radio toggle when it is off)', btStartKeyOk, `${btInfo.key} / ${btInfo.names[0] || btInfo.radio}`);

    // Inject synthetic paired devices so the remaining checks do not depend on the physical adapter.
    await ev(() => {
      const inst = XB.Overlays.instance('bluetooth');
      if (!inst || !inst.params.data) return false;
      const d = inst.params.data;
      d.radio = 'on';
      if (!Array.isArray(d.devices)) d.devices = [];
      const pad = { id: 'bt-test-pad', name: 'Synthetic Controller', kind: 'gamepad', connected: true, paired: true, transport: 'classic' };
      const buds = { id: 'bt-test-buds', name: 'Synthetic Buds', kind: 'audio', connected: false, paired: true, transport: 'classic' };
      if (!d.devices.some((x) => x.id === pad.id)) d.devices.push(pad);
      if (!d.devices.some((x) => x.id === buds.id)) d.devices.push(buds);
      if (!d.devices.some((x) => x.connected)) d.devices.find((x) => x.id === pad.id).connected = true;
      if (!d.devices.some((x) => !x.connected)) d.devices.find((x) => x.id === buds.id).connected = false;
      const connectedIdx = d.devices.findIndex((x) => x.connected);
      XB.Overlays.rerender('bluetooth', `bt-dev-${connectedIdx}`);
      return true;
    });
    await sleep(350);
    const btWork = await readBt();

    const btConnectedIdx = btWork.devices.findIndex((d) => d.connected);
    const devConnected = btWork.devices[btConnectedIdx];
    await ev((id) => { XB.Actions.btPick(id); }, devConnected.id); await sleep(350);
    const btAlready = await ev(() => ({
      top: XB.Focus.top() && XB.Focus.top().id,
      key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
      toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
    }));
    check('picking an already connected Bluetooth device only shows an info toast', btAlready.top === 'bluetooth' && btAlready.key === `bt-dev-${btConnectedIdx}` && /уже подключено/i.test(btAlready.toasts), JSON.stringify({ key: btAlready.key }));

    const btOffIdx = btWork.devices.findIndex((d) => !d.connected);
    const devOff = btWork.devices[btOffIdx];
    await ev((id) => { XB.Actions.btPick(id); }, devOff.id);
    const btConn = await waitFor(() => ev((idx) => {
      const inst = XB.Overlays.instance('bluetooth');
      const p = inst ? inst.params : {};
      if (!p.data || p.busy) return null;
      const d = p.data.devices && p.data.devices[idx];
      if (!d || !d.connected) return null;
      const root = document.querySelector('.layer-bluetooth');
      const row = root && root.querySelector(`[data-focus="bt-dev-${idx}"]`);
      return {
        top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        connected: Boolean(d.connected), simulated: Boolean(p.simulated || (p.data && p.data.simulated)),
        notice: (p.notice && p.notice.text) || '', row: row ? row.innerText : '',
        toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
      };
    }, btOffIdx), 8000, 200);
    check('Bluetooth connect is simulated in test mode and updates the device row', Boolean(btConn && btConn.connected && btConn.simulated && btConn.top === 'bluetooth' && btConn.key === `bt-dev-${btOffIdx}` && /Тестовый режим/.test(btConn.notice) && /Подключено/.test(btConn.row) && /имитировано/.test(btConn.toasts)), JSON.stringify(btConn));

    const btRadioOff = await ev(async () => {
      const res = await XB.Overlays.toggleBluetoothRadio();
      const inst = XB.Overlays.instance('bluetooth'); const p = inst ? inst.params : {}; const d = p.data || {};
      const root = document.querySelector('.layer-bluetooth');
      return { res, radio: d.radio, text: root ? root.innerText : '', key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus, simulated: Boolean(p.simulated || d.simulated) };
    });
    check('Bluetooth radio toggle off is simulated and shows the radio-off state', Boolean(btRadioOff.res && btRadioOff.res.ok && btRadioOff.res.simulated && btRadioOff.res.radio === 'off') && btRadioOff.radio === 'off' && btRadioOff.simulated && /Bluetooth выключен/.test(btRadioOff.text) && /Тестовый режим/.test(btRadioOff.text) && btRadioOff.key === 'bt-radio', JSON.stringify({ radio: btRadioOff.radio, key: btRadioOff.key }));
    await ev(() => { XB.Actions.btPick('any-id'); }); await sleep(300);
    const btPickOff = await ev(() => ({
      top: XB.Focus.top() && XB.Focus.top().id,
      toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
    }));
    check('picking a Bluetooth device while the radio is off is refused with a hint', btPickOff.top === 'bluetooth' && /Bluetooth выключен/.test(btPickOff.toasts), JSON.stringify(btPickOff));
    const btRadioOn = await ev(async () => {
      const res = await XB.Overlays.toggleBluetoothRadio();
      const inst = XB.Overlays.instance('bluetooth'); const p = inst ? inst.params : {}; const d = p.data || {};
      const root = document.querySelector('.layer-bluetooth');
      return { res, radio: d.radio, text: root ? root.innerText : '', key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
    });
    check('Bluetooth radio toggle on is simulated and shows the enabled state', Boolean(btRadioOn.res && btRadioOn.res.ok && btRadioOn.res.simulated && btRadioOn.res.radio === 'on') && btRadioOn.radio === 'on' && /Bluetooth включён/.test(btRadioOn.text) && btRadioOn.key === 'bt-radio', JSON.stringify({ radio: btRadioOn.radio, key: btRadioOn.key }));

    await ev(() => { XB.Actions.btClose(); }); await sleep(300);
    check('Bluetooth menu closes back to the base layer', (await state()).top === 'base' && !(await ev(() => XB.Overlays.has('bluetooth'))));

    await ev(() => { XB.Actions.topBt(); });
    const btTopReady = await waitFor(() => ev(() => {
      const inst = XB.Overlays.instance('bluetooth');
      if (!inst || inst.params.refreshing || inst.params.loading || !inst.params.data) return null;
      return { top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus, n: (inst.params.data.devices || []).length };
    }), 45000, 250);
    check('top-bt opens the own Bluetooth menu directly', Boolean(btTopReady && btTopReady.top === 'bluetooth' && Boolean(btTopReady.key) && btTopReady.key.startsWith('bt-')), JSON.stringify(btTopReady));
    await ev(() => { XB.Actions.btClose(); }); await sleep(250);

    // ---- Shell mode (simulated via XBOX_SYSTEM_TWEAKS_OFF=1: no registry / explorer / window changes) ----
    await ev(() => { XB.Actions.goTab('settings'); }); await sleep(400);
    await ev(() => { XB.Actions.settingsCat('system'); }); await sleep(350);
    const sysBefore = await ev(() => {
      const root = document.getElementById('view');
      const keys = Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus);
      return {
        tab: XB.App.S.tab, settingsTab: XB.App.S.settingsTab, keys,
        shell: XB.App.S.shell, hasWifiBtn: keys.includes('set-sys-own-wifi'), hasBtBtn: keys.includes('set-sys-own-bt'),
        hasDesktopPower: keys.includes('set-sys-power-desktop'), hasOpenData: keys.includes('set-sys-open-data'),
        text: root ? root.innerText : '',
      };
    });
    check('Settings → System has own Wi-Fi/Bluetooth buttons and shell-mode controls', sysBefore.tab === 'settings' && sysBefore.settingsTab === 'system' && sysBefore.hasWifiBtn && sysBefore.hasBtBtn && sysBefore.keys.includes('set-sys-shell') && sysBefore.keys.includes('set-sys-restore') && sysBefore.hasDesktopPower && sysBefore.hasOpenData && sysBefore.shell && sysBefore.shell.active === false && sysBefore.shell.simulated === true, JSON.stringify({ keys: sysBefore.keys, shell: sysBefore.shell }));

    await ev(() => { XB.Actions.toggleShell().catch(() => {}); });
    const shellConfirm = await waitFor(async () => { const s = await state(); return s.top === 'confirm' ? s : null; }, 5000, 100);
    const shellConfirmText = await ev(() => { const r = document.querySelector('.layer-confirm'); return r ? r.innerText : ''; });
    check('enabling shell mode asks for confirmation with an immediate-switch warning', Boolean(shellConfirm) && /Включить режим оболочки/.test(shellConfirmText) && /немедленно/.test(shellConfirmText) && /Восстановить рабочий стол/.test(shellConfirmText), JSON.stringify({ top: shellConfirm && shellConfirm.top }));
    await ev(() => { XB.Actions.confirmOk(); });
    const shellOn = await waitFor(() => ev(() => {
      const sh = XB.App.S.shell || {};
      if (!sh.active) return null;
      return { active: Boolean(sh.active), simulated: Boolean(sh.simulated), top: XB.Focus.top() && XB.Focus.top().id };
    }), 8000, 150);
    await sleep(450);
    const shellOnUi = await ev(() => {
      const root = document.getElementById('view');
      const keys = Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus);
      const sh = XB.App.S.shell || {};
      return {
        active: Boolean(sh.active), simulated: Boolean(sh.simulated), top: XB.Focus.top() && XB.Focus.top().id,
        key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus, keys,
        toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
        text: root ? root.innerText : '',
        hasDesktopPower: keys.includes('set-sys-power-desktop'), hasOpenData: keys.includes('set-sys-open-data'),
        hasWifiBtn: keys.includes('set-sys-own-wifi'), hasBtBtn: keys.includes('set-sys-own-bt'), hasLogs: keys.includes('set-sys-logs'),
        guideOpen: XB.Overlays.has('guide'),
      };
    });
    check('shell mode turns on in simulation and persists in app state', Boolean(shellOn && shellOn.active && shellOn.simulated) && shellOnUi.active && shellOnUi.simulated && /Тестовый режим: режим оболочки включён/.test(shellOnUi.toasts), JSON.stringify({ shellOn, toasts: shellOnUi.toasts }));
    check('shell mode hides desktop / Explorer actions in Settings and shows Restore desktop', shellOnUi.hasDesktopPower === false && shellOnUi.hasOpenData === false && shellOnUi.keys.includes('set-sys-restore') && shellOnUi.hasWifiBtn && shellOnUi.hasBtBtn && shellOnUi.hasLogs && /Режим оболочки активен|режим оболочки активен|рабочий стол, панель задач/i.test(shellOnUi.text) && /Восстановить рабочий стол/.test(shellOnUi.text), JSON.stringify({ keys: shellOnUi.keys }));
    check('after enabling shell mode focus stays on the shell toggle in Settings', shellOnUi.top === 'base' && shellOnUi.key === 'set-sys-shell', `${shellOnUi.top}/${shellOnUi.key}`);

    const guards = await ev(async () => {
      const out = {};
      out.powerDesktop = await window.xbox.system.power('desktop');
      out.quit = await window.xbox.window.quit();
      out.minimize = await window.xbox.window.minimize();
      out.openPath = await window.xbox.system.openPath('data');
      out.openSettings = await window.xbox.system.openSettings('wifi');
      out.openUrl = await window.xbox.system.openUrl('https://store.steampowered.com/');
      return out;
    });
    const guardKeys = ['powerDesktop', 'quit', 'minimize', 'openPath', 'openSettings', 'openUrl'];
    check('main process blocks desktop, quit, minimize, Explorer, Windows Settings and browser while shell mode is active', guardKeys.every((k) => guards[k] && guards[k].ok === false && guards[k].code === 'SHELL_MODE' && typeof guards[k].error === 'string' && guards[k].error.length > 0), JSON.stringify(Object.fromEntries(guardKeys.map((k) => [k, guards[k] && { ok: guards[k].ok, code: guards[k].code, simulated: guards[k].simulated }]))));

    const beforeGuards = await ev(() => ({ tab: XB.App.S.tab, top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus }));
    await ev(() => { XB.Actions.quitLauncher(); }); await sleep(150);
    await ev(() => { XB.Actions.ccMinimize(); }); await sleep(150);
    await ev(() => { XB.Actions.goDesktop(); }); await sleep(150);
    await ev(() => { XB.Actions.openPath('data'); }); await sleep(150);
    await ev(() => { XB.Actions.openWinSettings('sound'); }); await sleep(150);
    await ev(() => { XB.Actions.openUrl('https://store.steampowered.com/'); }); await sleep(250);
    const afterGuards = await ev(() => ({
      tab: XB.App.S.tab, top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
      toasts: Array.from(document.querySelectorAll('#toasts .toast')).map((t) => t.innerText).join(' | '),
      active: Boolean(XB.App.S.shell && XB.App.S.shell.active),
    }));
    check('renderer blocks quit, minimize, desktop, Explorer, Windows Settings and browser actions in shell mode', afterGuards.active && afterGuards.tab === beforeGuards.tab && afterGuards.top === beforeGuards.top && afterGuards.key === beforeGuards.key && /Режим оболочки активен/.test(afterGuards.toasts) && /Рабочий стол заменён лаунчером/.test(afterGuards.toasts), JSON.stringify({ tab: afterGuards.tab, top: afterGuards.top, key: afterGuards.key, active: afterGuards.active }));

    // Guide in shell mode: no Desktop / Quit, only Restore desktop.
    await ev(() => { XB.App.handlePs(); }); await sleep(350);
    const guideShell = await ev(() => {
      const root = document.querySelector('.layer-guide');
      const keys = Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus);
      const restore = root ? root.querySelector('[data-focus="guide-restore"]') : null;
      return {
        top: XB.Focus.top() && XB.Focus.top().id, keys,
        restoreAction: restore ? restore.dataset.action : '', text: root ? root.innerText : '',
      };
    });
    check('Guide in shell mode replaces Desktop and Quit with Restore desktop', guideShell.top === 'guide' && guideShell.keys.includes('guide-restore') && guideShell.restoreAction === 'shellRestore' && !guideShell.keys.includes('guide-desktop') && !guideShell.keys.includes('guide-quit') && guideShell.keys.includes('guide-home') && guideShell.keys.includes('guide-sleep') && guideShell.keys.includes('guide-shutdown') && /Режим оболочки · тест/.test(guideShell.text) && /Восстановить рабочий стол/.test(guideShell.text) && !/Выйти из лаунчера/.test(guideShell.text), JSON.stringify({ keys: guideShell.keys, action: guideShell.restoreAction }));

    await ev(() => { XB.Actions.shellRestore().catch(() => {}); });
    const restoreConfirm = await waitFor(async () => { const s = await state(); return s.top === 'confirm' ? s : null; }, 5000, 100);
    const restoreText = await ev(() => { const r = document.querySelector('.layer-confirm'); return r ? r.innerText : ''; });
    check('Restore desktop from Guide asks for confirmation', Boolean(restoreConfirm) && /Восстановить рабочий стол/.test(restoreText) && /explorer\.exe/.test(restoreText), JSON.stringify({ top: restoreConfirm && restoreConfirm.top }));
    await ev(() => { XB.Actions.confirmOk(); });
    const shellOff = await waitFor(() => ev(() => {
      const sh = XB.App.S.shell || {};
      if (sh.active) return null;
      return { active: Boolean(sh.active), simulated: Boolean(sh.simulated), top: XB.Focus.top() && XB.Focus.top().id, guide: XB.Overlays.has('guide'), key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus };
    }), 8000, 150);
    await sleep(400);
    const shellOffUi = await ev(() => {
      const root = document.getElementById('view');
      const keys = Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus);
      const guide = document.querySelector('.layer-guide');
      const lastToast = Array.from(document.querySelectorAll('#toasts .toast')).slice(-1)[0];
      return {
        top: XB.Focus.top() && XB.Focus.top().id, key: XB.Focus.currentEl && XB.Focus.currentEl.dataset.focus,
        keys, guideOpen: XB.Overlays.has('guide'), guideText: guide ? guide.innerText : '',
        lastToast: lastToast ? lastToast.innerText : '',
        hasDesktopPower: keys.includes('set-sys-power-desktop'), hasOpenData: keys.includes('set-sys-open-data'),
        active: Boolean(XB.App.S.shell && XB.App.S.shell.active),
      };
    });
    check('Restore desktop turns shell mode off in simulation and returns to Settings', Boolean(shellOff && shellOff.active === false && shellOff.simulated === true) && shellOffUi.active === false && shellOffUi.guideOpen === false && shellOffUi.top === 'base' && /Тестовый режим: рабочий стол восстановлен \(симуляция\)/.test(shellOffUi.lastToast) && shellOffUi.hasDesktopPower && shellOffUi.hasOpenData, JSON.stringify({ shellOff, top: shellOffUi.top, key: shellOffUi.key, lastToast: shellOffUi.lastToast }));
    check('after restoring desktop focus returns to Restore desktop and desktop actions are back', shellOffUi.key === 'set-sys-restore' && shellOffUi.hasDesktopPower && shellOffUi.hasOpenData, `${shellOffUi.key}`);

    // Guide is back to normal after the restore.
    await ev(() => { XB.App.handlePs(); }); await sleep(350);
    const guideNormal = await ev(() => {
      const root = document.querySelector('.layer-guide');
      const keys = Array.from(root ? root.querySelectorAll('[data-focus]') : []).map((e) => e.dataset.focus);
      return { top: XB.Focus.top() && XB.Focus.top().id, keys, text: root ? root.innerText : '' };
    });
    check('Guide returns to normal after desktop restore (Desktop and Quit are back)', guideNormal.top === 'guide' && guideNormal.keys.includes('guide-desktop') && guideNormal.keys.includes('guide-quit') && !guideNormal.keys.includes('guide-restore') && !/Режим оболочки/.test(guideNormal.text), JSON.stringify({ keys: guideNormal.keys }));
    await ev(() => { XB.App.handlePs(); }); await sleep(300);
    check('Guide closes with PS and focus returns to the base layer', (await state()).top === 'base');

    check('no renderer errors during the whole run', errors.length === 0, errors.slice(0, 4).join(' | '));
  } catch (err) {
    failed += 1;
    console.error('SMOKE TEST CRASHED:', err);
  } finally {
    try { require('child_process').execSync('taskkill /F /IM notepad.exe', { stdio: 'ignore' }); } catch { /* ignore */ }
    await app.close().catch(() => {});
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} checks passed${failed ? `, ${failed} failed` : ''}.`);
  process.exit(failed ? 1 : 0);
})();
