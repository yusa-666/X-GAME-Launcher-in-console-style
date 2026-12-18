'use strict';const { T } = require('./i18n');

const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { EventEmitter } = require('events');
const { shell } = require('electron');
const pm = require('./process-manager');
const { psLiteral } = require('./ps');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function slugify(value) {
  return String(value || 'game').
  toLowerCase().
  replace(/[^a-z0-9а-яё]+/gi, '-').
  replace(/^-+|-+$/g, '') || 'game';
}

function accentFor(text) {
  const palette = ['#9bf00b', '#4cc9f0', '#ff7a18', '#c77dff', '#ef476f', '#ffd60a', '#2ec4b6', '#f77f00'];
  let hash = 0;
  for (let i = 0; i < String(text).length; i++) hash = hash * 31 + String(text).charCodeAt(i) >>> 0;
  return palette[hash % palette.length];
}

function parseArgsString(args) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while (m = re.exec(String(args || ''))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

function safeJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function regQueryValue(key, value) {
  try {
    const stdout = execFileSync('reg.exe', ['query', key, '/v', value], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const re = new RegExp(`^\\s*${value}\\s+REG_(?:EXPAND_)?SZ\\s+(.*)$`, 'mi');
    const m = re.exec(stdout);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

// ---------- Install detection ----------

function getEpicManifests() {
  const dirs = [
  path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests'),
  'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests'];

  const dir = [...new Set(dirs)].find((d) => fs.existsSync(d));
  if (!dir) return [];
  const out = [];
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.item'));
  } catch {
    return [];
  }
  for (const file of files) {
    const data = safeJson(path.join(dir, file));
    if (!data || !data.AppName) continue;
    const installLocation = data.InstallLocation ? String(data.InstallLocation) : '';
    if (!installLocation || !fs.existsSync(installLocation)) continue;
    out.push(data);
  }
  return out;
}

function buildEpicUri({ namespace, catalogItemId, appName }) {
  if (!namespace || !catalogItemId || !appName) return '';
  return `com.epicgames.launcher://apps/${encodeURIComponent(namespace)}%3A${encodeURIComponent(catalogItemId)}%3A${encodeURIComponent(appName)}?action=launch&silent=true`;
}

// Process names of the actual game (not the store/bootstrapper) that identify a running session.
// Name matching (tasklist) works even when anti-cheat launches the game elevated, where its executable
// path is not readable and path-prefix detection fails (Fortnite after the EAC_EOS update).
function epicProcessNames(manifest, location) {
  const names = new Set();
  const add = (value) => {
    if (Array.isArray(value)) {value.forEach(add);return;}
    if (typeof value !== 'string') return;
    const v = value.trim().replace(/^"|"$/g, '');
    if (/\.exe$/i.test(v)) names.add(path.basename(v));
  };
  add(manifest.ProcessNames);
  add(manifest.MainWindowProcessName);
  const appName = String(manifest.AppName || '').trim().toLowerCase();
  if (appName === 'fortnite') {
    for (const n of ['FortniteClient-Win64-Shipping.exe', 'FortniteClient-Win64-Shipping_EAC_EOS.exe']) names.add(n);
    const binDir = path.join(location, 'FortniteGame', 'Binaries', 'Win64');
    try {
      for (const f of fs.readdirSync(binDir)) {
        if (/^FortniteClient-Win64-Shipping.*\.exe$/i.test(f)) names.add(f);
      }
    } catch {/* ignore */}
  }
  return [...names];
}

function detectEpic() {
  const manifests = getEpicManifests();
  const out = [];
  const seen = new Set();
  for (const m of manifests) {
    const ns = String(m.CatalogNamespace || '');
    const itemId = String(m.CatalogItemId || '');
    const appName = String(m.AppName || '').trim();
    const displayName = String(m.DisplayName || '').trim();
    const title = displayName || appName || T("Игра Epic Games");
    const id = `epic-${slugify(appName || displayName || 'game')}`;
    if (!appName || seen.has(id)) continue;
    seen.add(id);
    const location = String(m.InstallLocation);
    const launchExe = m.LaunchExecutable ? path.join(location, String(m.LaunchExecutable)) : '';
    const epicUri = buildEpicUri({ namespace: ns, catalogItemId: itemId, appName });
    out.push({
      id,
      source: 'epic',
      title,
      appName,
      isFortnite: appName.toLowerCase() === 'fortnite',
      location,
      executable: launchExe,
      processNames: epicProcessNames(m, location),
      epicUri,
      epic: {
        namespace: ns,
        catalogItemId: itemId,
        appName,
        launchCommand: String(m.LaunchCommand || ''),
        appVersion: String(m.AppVersion || ''),
        manifestFile: String(m.ItemId || m.AppName || '')
      }
    });
  }
  return out;
}

function findSteamRoots() {
  const roots = new Set();
  const regPath = regQueryValue('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  if (regPath) roots.add(path.normalize(regPath));
  roots.add(path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'));
  roots.add(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam'));
  const existing = [...roots].filter((r) => fs.existsSync(r));
  const libraries = new Set(existing);
  for (const root of existing) {
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (!fs.existsSync(vdf)) continue;
    try {
      const text = fs.readFileSync(vdf, 'utf8');
      const re = /"path"\s+"([^"]+)"/g;
      let m;
      while (m = re.exec(text)) {
        const p = m[1].replace(/\\\\/g, '\\');
        if (fs.existsSync(p)) libraries.add(path.normalize(p));
      }
    } catch {/* ignore */}
  }
  return [...libraries];
}

// Steam also registers runtimes, Proton and redistributables as app manifests; they are not games.
const STEAM_NON_GAME_IDS = new Set([228980, 1070560, 1391110, 1628350, 1826330, 1887720, 2348590, 2805730]);
const STEAM_NON_GAME_NAME = /^(steamworks common redistributables|steam linux runtime|proton\b|steamvr\b)/i;

function detectSteam() {
  const out = [];
  const seen = new Set();
  for (const lib of findSteamRoots()) {
    const appsDir = path.join(lib, 'steamapps');
    if (!fs.existsSync(appsDir)) continue;
    let files = [];
    try {
      files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
    } catch {
      continue;
    }
    for (const file of files) {
      let text;
      try {text = fs.readFileSync(path.join(appsDir, file), 'utf8');} catch {continue;}
      const appid = Number((/"appid"\s+"(\d+)"/.exec(text) || [])[1]);
      const name = (/"name"\s+"([^"]*)"/.exec(text) || [])[1] || '';
      const installDir = (/"installdir"\s+"([^"]*)"/.exec(text) || [])[1] || '';
      if (!appid || seen.has(appid)) continue;
      const location = path.join(appsDir, 'common', installDir);
      if (!installDir || !fs.existsSync(location)) continue;
      if (STEAM_NON_GAME_IDS.has(appid) || STEAM_NON_GAME_NAME.test(name.trim())) continue;
      seen.add(appid);
      out.push({
        id: `steam-${appid}`,
        source: 'steam',
        title: name.trim() || `Steam App ${appid}`,
        appId: appid,
        location,
        executable: '',
        steam: { appId: appid, name: name || '', installDir }
      });
    }
  }
  return out;
}

// Resolve a Windows shortcut (.lnk) to its real target, arguments and working directory so the
// launcher can start the actual game instead of handing a .lnk to CreateProcess (which fails with
// EFTYPE) and can track processes by the game's real install folder.
const shortcutCache = new Map();
function resolveShortcut(file) {
  try {
    const stat = fs.statSync(file);
    const key = `${file.toLowerCase()}|${stat.mtimeMs}|${stat.size}`;
    if (shortcutCache.has(key)) return shortcutCache.get(key);
    const ps = `$ErrorActionPreference='Stop';` +
    `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${psLiteral(file)});` +
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8;` +
    `@{TargetPath=[string]$s.TargetPath;Arguments=[string]$s.Arguments;WorkingDirectory=[string]$s.WorkingDirectory}|ConvertTo-Json -Compress`;
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    const out = execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      encoding: 'utf8', windowsHide: true, timeout: 8000, stdio: ['ignore', 'pipe', 'ignore']
    });
    const info = JSON.parse(String(out || '').trim() || '{}');
    const target = String(info.TargetPath || '').trim();
    const res = target ? {
      target: target.replace(/^"|"$/g, ''),
      args: String(info.Arguments || '').trim(),
      cwd: String(info.WorkingDirectory || '').trim()
    } : null;
    shortcutCache.set(key, res);
    return res;
  } catch {
    return null;
  }
}

function quoteCmdArg(arg) {
  const s = String(arg);
  if (!s) return '""';
  return /[\s"&|<>^()%!]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

/**
 * Builds the process launch spec for a manually added local game.
 * Handles .exe/.com directly, .bat/.cmd through cmd.exe, and resolves .lnk shortcuts to their real
 * target (spawning a .lnk directly fails with EFTYPE). Returns { shellOpen } for other shell targets.
 */
function buildLocalLaunch(install) {
  const original = String(install && install.executable || '');
  if (!original) throw new Error(T("Исполняемый файл игры не найден"));
  const extraArgs = parseArgsString(install.args || '');
  const extraEnv = install.env && typeof install.env === 'object' ? install.env : {};
  let target = original;
  let baseArgs = [];
  let cwd = install.cwd && fs.existsSync(install.cwd) ? install.cwd : path.dirname(original);
  let ext = path.extname(target).toLowerCase();
  if (ext === '.lnk') {
    if (!fs.existsSync(target)) throw new Error(T("Исполняемый файл игры не найден"));
    const sc = resolveShortcut(target);
    if (!sc || !sc.target || !fs.existsSync(sc.target)) return { shellOpen: target };
    target = sc.target;
    baseArgs = parseArgsString(sc.args || '');
    if (!install.cwd && sc.cwd && fs.existsSync(sc.cwd)) cwd = sc.cwd;
    ext = path.extname(target).toLowerCase();
  }
  if (!fs.existsSync(target)) throw new Error(T("Исполняемый файл игры не найден"));
  const args = [...baseArgs, ...extraArgs];
  const opts = { cwd: fs.existsSync(cwd) ? cwd : path.dirname(target), detached: true, stdio: 'ignore' };
  if (Object.keys(extraEnv).length) opts.env = { ...process.env, ...extraEnv };
  if (ext === '.bat' || ext === '.cmd') {
    // cmd.exe /d /s /c ""script" args" — /s strips the outer quotes reliably.
    const line = `""${target}"${args.length ? ' ' + args.map(quoteCmdArg).join(' ') : ''}"`;
    return {
      command: process.env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', line],
      options: { ...opts, windowsHide: true, windowsVerbatimArguments: true }
    };
  }
  if (ext === '.exe' || ext === '.com') {
    if (install.hideConsole) opts.windowsHide = true;
    return { command: target, args, options: opts };
  }
  return { shellOpen: target };
}

function detectLocal(config) {
  const out = [];
  for (const g of config.localGames || []) {
    if (!g.path) continue;
    let exePath = g.path;
    let location = path.dirname(g.path);
    let args = g.args || '';
    let cwd = g.cwd || '';
    if (/\.lnk$/i.test(exePath) && fs.existsSync(exePath)) {
      const sc = resolveShortcut(exePath);
      if (sc && sc.target && fs.existsSync(sc.target)) {
        exePath = sc.target;
        location = path.dirname(sc.target);
        if (sc.args) args = [sc.args, args].filter(Boolean).join(' ');
        if (!cwd && sc.cwd && fs.existsSync(sc.cwd)) cwd = sc.cwd;
      }
    }
    out.push({
      id: g.id,
      source: 'local',
      title: g.title,
      location,
      executable: exePath,
      args,
      processName: g.processName || '',
      processNames: g.processName ? [g.processName] : [],
      cwd,
      env: g.env || {},
      hideConsole: g.hideConsole === true,
      coverDataUrl: g.coverDataUrl || '',
      heroDataUrl: g.heroDataUrl || '',
      musicFile: validMusicFile(g.musicFile),
      musicName: validMusicName(g.musicName),
      addedAt: g.addedAt,
      isLocal: true
    });
  }
  return out;
}

function validCover(value) {
  return typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,/i.test(value) && value.length <= 600000 ? value : '';
}

function validMusicFile(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}\.(mp3|wav|ogg|flac|m4a|aac|opus|weba)$/i.test(value) ? value : '';
}

function validMusicName(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120) : '';
}

// Wide 16:9 cover for the Home screen / hero backdrop (1600×900 JPEG, up to 1.2M characters as a data URL).
function validHero(value) {
  return typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,/i.test(value) && value.length <= 1200000 ? value : '';
}

/**
 * The library contains ONLY games actually installed on this PC:
 *  - detected in Epic Games Launcher manifests,
 *  - detected in Steam libraries,
 *  - added manually by the user (with their own cover image if provided).
 * There is no built-in catalog of preloaded/fake games.
 */
function buildLibrary(config) {
  const epic = detectEpic();
  const steam = detectSteam();
  const local = detectLocal(config);
  const descriptors = new Map();
  for (const d of [...epic, ...steam, ...local]) {
    if (!descriptors.has(d.id)) descriptors.set(d.id, d);
  }

  // Every player has their own library: games added by hand belong to the player who added them (games
  // without a living owner are shared), detected Steam/Epic games can be hidden per player, and play
  // statistics (time, launches, last session) are per player. Older global statistics belong to the first player.
  const profiles = Array.isArray(config.profiles) ? config.profiles : [];
  const profile = profiles.find((p) => p.id === config.activeProfileId) || profiles[0] || {};
  const legacyStats = Boolean(profiles[0] && profiles[0].id === profile.id);
  const profileIds = new Set(profiles.map((p) => p.id));
  const owners = new Map((config.localGames || []).map((g) => [g.id, g.ownerId || '']));
  const hiddenSet = new Set(Array.isArray(profile.hiddenGames) ? profile.hiddenGames : []);
  const stats = profile.stats && typeof profile.stats === 'object' ? profile.stats : {};

  const games = [];
  const hidden = [];
  const allIds = [];
  for (const det of descriptors.values()) {
    allIds.push(det.id);
    const owner = det.source === 'local' ? owners.get(det.id) || '' : '';
    if (owner && profileIds.has(owner) && owner !== profile.id) continue;
    const override = config.gameOverrides && config.gameOverrides[det.id] || {};
    const st = stats[det.id] || null;
    const isLocal = det.source === 'local';
    const source = det.source;
    const tagline = isLocal ? T("Локальная игра · Добавлена вручную") : source === 'epic' ? T("Epic Games · Установленная игра") : T("Steam · Установленная игра");
    const description = isLocal ? T
    `Локальный исполняемый файл: ${det.executable}${det.args ? T`\nАргументы запуска: ${det.args}` : ''}` :
    source === 'epic' ? T("Игра найдена в установленном Epic Games Launcher на этом компьютере. Запуск выполняется через Epic Games Launcher.") : T("Игра найдена в библиотеке Steam на этом компьютере. Запуск выполняется через Steam.");


    const coverDataUrl = validCover(override.coverDataUrl) || validCover(det.coverDataUrl);
    const heroDataUrl = validHero(override.heroDataUrl) || validHero(det.heroDataUrl);
    const musicFile = validMusicFile(override.musicFile) || validMusicFile(det.musicFile);
    const musicName = musicFile ? validMusicName(override.musicName) || validMusicName(det.musicName) : '';
    (hiddenSet.has(det.id) && !isLocal ? hidden : games).push({
      id: det.id,
      title: det.title,
      tagline,
      description,
      genres: [],
      rating: '',
      year: null,
      players: '',
      accent: accentFor(det.title),
      source,
      useDs4Windows: override.useDs4Windows === true,
      isFortnite: Boolean(det.isFortnite),
      processNames: det.processNames || [],
      cover: '',
      hero: '',
      logo: '',
      coverDataUrl,
      heroDataUrl,
      musicFile,
      musicName,
      installed: true,
      installedSource: source,
      install: det,
      lastPlayedAt: st ? Number(st.last) || 0 : legacyStats ? Number(override.lastPlayedAt) || 0 : 0,
      playCount: st ? Number(st.count) || 0 : legacyStats ? Number(override.playCount) || 0 : 0,
      playtimeMs: st ? Number(st.ms) || 0 : 0,
      hidden: hiddenSet.has(det.id) && !isLocal,
      isLocal
    });
  }
  const order = (a, b) => (Number(b.lastPlayedAt) || 0) - (Number(a.lastPlayedAt) || 0) || String(a.title).localeCompare(String(b.title), 'ru');
  games.sort(order);
  hidden.sort(order);
  return {
    games,
    hidden,
    allIds,
    profileId: profile.id || '',
    generatedAt: Date.now(),
    counts: {
      total: games.length,
      installed: games.length,
      epic: games.filter((g) => g.source === 'epic').length,
      steam: games.filter((g) => g.source === 'steam').length,
      local: games.filter((g) => g.isLocal).length
    }
  };
}

function findGame(gameId, config) {
  return buildLibrary(config).games.find((g) => g.id === gameId) || null;
}

// ---------- DS4Windows / launcher paths ----------

function resolveDs4Windows(config) {
  const cfgPath = config && config.settings && config.settings.ds4 && config.settings.ds4.path;
  const env = process.env;
  const candidates = [];
  if (cfgPath) candidates.push(cfgPath);
  for (const base of ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\DS4Windows.exe', 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\DS4Windows.exe']) {
    const v = regQueryValue(base, '');
    if (v) candidates.push(v.replace(/^"|"$/g, ''));
  }
  candidates.push(
    path.join(env.LOCALAPPDATA || '', 'Programs', 'DS4Windows', 'DS4Windows.exe'),
    path.join(env.ProgramFiles || 'C:\\Program Files', 'DS4Windows', 'DS4Windows.exe'),
    path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'DS4Windows', 'DS4Windows.exe'),
    path.join(env.USERPROFILE || '', 'DS4Windows', 'DS4Windows.exe'),
    path.join(env.LOCALAPPDATA || '', 'DS4Windows', 'DS4Windows.exe'),
    'C:\\DS4Windows\\DS4Windows.exe',
    path.join(env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin', 'DS4Windows.exe')
  );
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {/* ignore */}
  }
  return null;
}

function findEpicLauncher() {
  const env = process.env;
  const candidates = [
  path.join(env.ProgramFiles || 'C:\\Program Files', 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe'),
  path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Epic Games', 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe')];

  const reg = regQueryValue('HKCU\\Software\\Classes\\com.epicgames.launcher\\shell\\open\\command', '');
  if (reg) {
    const m = /"([^"]+\.exe)"/i.exec(reg);
    if (m) candidates.unshift(m[1]);
  }
  return candidates.find((c) => c && fs.existsSync(c)) || null;
}

function findSteamExe() {
  const regPath = regQueryValue('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  const candidates = [];
  if (regPath) candidates.push(path.join(regPath, 'steam.exe'));
  candidates.push(path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam', 'steam.exe'));
  candidates.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam', 'steam.exe'));
  return candidates.find((c) => c && fs.existsSync(c)) || null;
}

function shouldUseDs4Windows(game, config) {
  const ds4 = config.settings.ds4;
  if (ds4.launchForAllGames) return true;
  if (game && game.isFortnite && ds4.launchForFortnite) return true;
  return Boolean(game && game.useDs4Windows);
}

// ---------- Game session orchestration ----------

/** Directory prefix with a trailing separator, so C:\Games\Foo never matches C:\Games\FooBar. */
function normalizeDirPrefix(dir) {
  if (!dir) return '';
  let p;
  try {p = path.resolve(String(dir));} catch {p = String(dir);}
  if (!p) return '';
  if (!/[\\/]$/.test(p)) p += path.sep;
  return p;
}

/** How a library game's process is identified: explicit exe names, or its install folder as a fallback. */
function gameTracking(game) {
  const names = [];
  for (const n of Array.isArray(game && game.processNames) ? game.processNames : []) {
    if (n) names.push(n);
  }
  if (!names.length && game && game.install && game.install.processName) names.push(game.install.processName);
  const prefix = game && game.install && game.install.location ? normalizeDirPrefix(game.install.location) : '';
  return {
    processNames: [...new Set(names)],
    pathPrefix: prefix,
    usePathTracking: names.length === 0 && Boolean(prefix)
  };
}

function exeName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return '';
  return n.endsWith('.exe') ? n : `${n}.exe`;
}

class SessionManager extends EventEmitter {
  constructor({ store, bridge, getWindow, shouldHideForGame, afterGameRestore }) {
    super();
    this.store = store;
    this.bridge = bridge;
    this.getWindow = getWindow;
    this.shouldHideForGame = typeof shouldHideForGame === 'function' ? shouldHideForGame : null;
    this.afterGameRestore = typeof afterGameRestore === 'function' ? afterGameRestore : null;
    this.active = null;
    this.lastSummary = null;
    this.externalWatch = null;
    this.externalFirstTick = null;
    this.externalScanning = false;
    this.externalIntervalMs = 3000;
    this.externalSpecs = null;
    this.pendingLaunch = false;
  }

  // ---------- Games started outside the launcher ----------
  //
  // A desktop shortcut or Steam/Epic started while the launcher is open must still be seen: the
  // launcher adopts it as a normal running session, so the Home screen shows it as running, Quick
  // Resume starts and PS/Share work (PS minimizes the game and opens launcher Home).
  startExternalWatch({ intervalMs = 3000 } = {}) {
    this.stopExternalWatch();
    this.externalIntervalMs = Math.max(500, Number(intervalMs) || 3000);
    const tick = () => {this.scanExternalGame().catch(() => {});};
    this.externalWatch = setInterval(tick, this.externalIntervalMs);
    if (this.externalWatch.unref) this.externalWatch.unref();
    this.externalFirstTick = setTimeout(tick, Math.min(800, this.externalIntervalMs));
    if (this.externalFirstTick.unref) this.externalFirstTick.unref();
  }

  stopExternalWatch() {
    if (this.externalWatch) {clearInterval(this.externalWatch);this.externalWatch = null;}
    if (this.externalFirstTick) {clearTimeout(this.externalFirstTick);this.externalFirstTick = null;}
    if (this.existingWatch) {clearInterval(this.existingWatch);this.existingWatch = null;}
  }

  dispose() {
    this.stopExternalWatch();
    const a = this.active;
    if (a && Array.isArray(a.timers)) {
      for (const t of a.timers) {try {clearInterval(t);clearTimeout(t);} catch {/* ignore */}}
      a.timers = [];
    }
  }

  /** One poll of the process list: finds a library game running without a launcher session. */
  async scanExternalGame() {
    if (this.active || this.pendingLaunch || this.externalScanning) return null;
    this.externalScanning = true;
    let snapshot;
    let cfg;
    try {
      cfg = this.store.get();
      // Building the library reads Steam/Epic manifests and the registry, so the match list is cached
      // and only rebuilt when the config changes (or once a minute for newly installed games).
      const cacheKey = String(cfg.updatedAt || '') + '|' + JSON.stringify((cfg.localGames || []).map((g) => [g.id, g.path, g.processName]));
      const cached = this.externalSpecs;
      let specs;
      if (cached && cached.key === cacheKey && Date.now() - cached.at < 60000) {
        specs = cached.specs;
      } else {
        const lib = buildLibrary(cfg);
        const games = (lib.games || []).filter((g) => g && g.installed);
        specs = games.map((game) => {
          const track = gameTracking(game);
          return {
            game,
            track,
            names: new Set(track.processNames.map(exeName).filter(Boolean)),
            prefix: track.pathPrefix.toLowerCase()
          };
        });
        this.externalSpecs = { key: cacheKey, at: Date.now(), specs };
      }
      // Cheap pre-check: nothing to match when there are no library games.
      if (!specs.length) return null;
      snapshot = await pm.listProcesses({ timeout: 12000 });
      if (!Array.isArray(snapshot) || !snapshot.length) return null;
      // The user may have launched something through the launcher while the snapshot was loading.
      if (this.active || this.pendingLaunch) return null;
      const selfPids = new Set([process.pid, Number(process.ppid) || 0].filter(Boolean));
      const selfExe = String(process.execPath || '').toLowerCase();
      const procs = snapshot.filter((p) =>
      p && p.pid && !selfPids.has(p.pid) && p.sessionId > 0 &&
      String(p.exePath || '').toLowerCase() !== selfExe
      );
      if (!procs.length) return null;
      let nameHit = null;
      let pathHit = null;
      for (const spec of specs) {
        if (!spec.names.size && !spec.prefix) continue;
        // The install folder is only used when the game has no exe names (same rule as findGamePids):
        // a name-tracked game must not be matched through a shared parent folder such as Steam.
        const usePrefix = !spec.names.size;
        const pids = new Set();
        let anyName = false;
        for (const p of procs) {
          const n = exeName(p.name);
          const nameMatch = Boolean(n && spec.names.has(n));
          const exe = String(p.exePath || '').toLowerCase();
          const pathMatch = Boolean(usePrefix && spec.prefix && exe && exe.startsWith(spec.prefix));
          if (!nameMatch && !pathMatch) continue;
          pids.add(p.pid);
          if (nameMatch) anyName = true;
        }
        if (!pids.size) continue;
        const hit = { game: spec.game, track: spec.track, pids: [...pids] };
        if (anyName && !nameHit) nameHit = hit;
        if (!pathHit) pathHit = hit;
      }
      const found = nameHit || pathHit;
      if (!found) return null;
      // A session for this game just ended: its process is usually still shutting down. Adopting it
      // would start and immediately end another session and hide the launcher again.
      if (this.lastSummary && this.lastSummary.gameId === found.game.id &&
        Date.now() - (Number(this.lastSummary.endedAt) || 0) < 12000) return null;
      // Re-check under the fresh config: a launch may have started in the meantime.
      if (this.active) return null;
      const externalDs4 = procs.some((p) => exeName(p.name) === 'ds4windows.exe');
      return this.adoptExternalGame(found.game, found.track, found.pids, { externalDs4, config: cfg });
    } catch {
      return null;
    } finally {
      this.externalScanning = false;
    }
  }

  /** Turns an already running game process into a regular running session (no launch/cleanup). */
  adoptExternalGame(game, track, pids, { externalDs4 = false, config = null } = {}) {
    if (this.active || !game) return null;
    const cfg = config || this.store.get();
    const info = track || gameTracking(game);
    const now = Date.now();
    const gm = cfg.settings.gameMode;
    const session = {
      gameId: game.id,
      game,
      source: game.install && game.install.source || game.source,
      processNames: info.processNames,
      usePathTracking: info.usePathTracking,
      pathPrefix: info.pathPrefix,
      phase: 'running',
      profileId: cfg.activeProfileId || '',
      startedAt: now,
      runningSince: now,
      warnings: [],
      cleanupSummary: null,
      closedLaunchersBefore: false,
      ds4Started: false,
      ds4WasRunning: Boolean(externalDs4),
      externalDs4: Boolean(externalDs4),
      useBuiltinDs4: shouldUseDs4Windows(game, cfg),
      suspendedPids: new Set(),
      suspendedNames: new Map(),
      gamePids: [...new Set((pids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))],
      cancelled: false,
      finishing: false,
      hidden: false,
      timers: [],
      policyScheduled: false,
      external: true
    };
    this.active = session;
    this.lastSummary = null;
    this.log({ event: 'external-game-detected', gameId: game.id, title: game.title, source: session.source, pids: session.gamePids });
    this.log({ event: 'launch-start', gameId: game.id, title: game.title, source: session.source, useDs4Windows: session.useBuiltinDs4, external: true });
    this.emitState();

    const shellHides = Boolean(this.shouldHideForGame && this.shouldHideForGame());
    const minimizeOthers = gm.minimizeOnGameLaunch !== false || shellHides;
    session.minimizeOthers = minimizeOthers;
    // Same in-game housekeeping as a launcher-started session: step aside (shell or normal mode)
    // when the user asked for it, minimize other windows and apply the in-game restrictions.
    if (minimizeOthers) {
      session.hidden = true;
      this.hideForGame();
    }
    if (minimizeOthers) this.minimizeOtherWindows(session).catch(() => {});
    this.applyInGameRestrictions(session, gm, true).catch(() => {});
    setTimeout(() => {
      if (this.active === session) pm.focusGameWindow({ pids: session.gamePids, names: session.processNames }).catch(() => {});
    }, 450).unref?.();

    const monitorTimer = setInterval(() => {this.monitor(session).catch(() => {});}, 1000);
    const policyTimer = setInterval(() => {
      if (this.active === session && session.phase === 'running') {
        this.applyInGameRestrictions(session, gm, false).catch(() => {});
        if (session.minimizeOthers) this.minimizeOtherWindows(session).catch(() => {});
      }
    }, 4000);
    session.timers.push(monitorTimer, policyTimer);
    [monitorTimer, policyTimer].forEach((t) => t.unref && t.unref());
    this.log({ event: 'running', gameId: game.id, title: game.title, pids: session.gamePids, warnings: [], external: true });
    return session;
  }

  log(entry) {
    try {
      const file = path.join(this.store.dataDir, 'logs', 'sessions.log');
      fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', 'utf8');
    } catch {/* ignore */}
  }

  emitState() {
    this.emit('state', this.getPublicState());
  }

  emitProgress(payload) {
    this.emit('progress', { gameId: this.active ? this.active.gameId : null, ...payload });
  }

  getPublicState() {
    if (!this.active) return { phase: 'idle', summary: this.lastSummary };
    const a = this.active;
    return {
      phase: a.phase,
      gameId: a.gameId,
      title: a.game ? a.game.title : '',
      startedAt: a.startedAt,
      runningSince: a.runningSince || null,
      warnings: a.warnings.slice()
    };
  }

  win() {
    try {
      const w = this.getWindow();
      return w && !w.isDestroyed() ? w : null;
    } catch {
      return null;
    }
  }

  hideForGame() {
    const w = this.win();
    if (!w) return;
    const shellAside = Boolean(this.shouldHideForGame && this.shouldHideForGame());
    try {
      w.setAlwaysOnTop(false);
      w.setSkipTaskbar(true);
      if (shellAside) {
        // Shell mode: the launcher is fullscreen and always-on-top. Mark it as intentionally stepped
        // aside for the whole game session (the shell-mode window guards and the explorer guard must
        // not bring it back over the game), remove topmost and simply minimize it so it stays in the
        // background while the game and its bootstrapper (Epic Games Launcher / Steam) are in front.
        // No hide(): the window must stay a normal background window that can be restored reliably.
        w.__shellGameAside = true;
        w.minimize();
      } else {
        // Intentional minimization while the game runs; the shell-mode guard must not undo it.
        w.__allowShellMinimize = true;
        w.minimize();
        setTimeout(() => {
          try {w.__allowShellMinimize = false;} catch {/* ignore */}
        }, 1200).unref?.();
      }
      if (typeof w.blur === 'function') w.blur();
    } catch {/* ignore */}
    this.log({ event: 'launcher-minimized', mode: shellAside ? 'shell-background' : 'normal' });
  }

  restoreAfterGame() {
    const w = this.win();
    if (!w) return;
    try {
      w.__shellGameAside = false;
      const shellAside = Boolean(this.shouldHideForGame && this.shouldHideForGame());
      if (!shellAside) {
        // Normal mode: restore the ordinary window (shell mode is restored by afterGameRestore).
        const settings = this.store.get().settings;
        w.setSkipTaskbar(false);
        if (w.isMinimized()) w.restore();
        w.show();
        w.setAlwaysOnTop(Boolean(settings.interface.alwaysOnTop));
        w.focus();
      }
      this.log({ event: 'launcher-restored', mode: shellAside ? 'shell' : 'normal', gameId: this.lastSummary ? this.lastSummary.gameId : null });
      if (this.afterGameRestore) this.afterGameRestore(w, { shell: shellAside });
    } catch {/* ignore */}
  }

  // Minimizes every other top-level window (DS4Windows, Epic Games Launcher, Steam, popups, other apps)
  // while the game is being launched/running. The game itself (its process names, PIDs and install folder),
  // the Windows shell, Task Manager and the launcher are never touched.
  async minimizeOtherWindows(session) {
    try {
      const game = session.game || {};
      const install = game.install || {};
      const excludeNames = new Set([...(session.processNames || [])].filter(Boolean));
      if (install.processName) excludeNames.add(install.processName);
      if (install.executable) excludeNames.add(path.basename(install.executable));
      const excludePaths = [session.pathPrefix, install.location].filter(Boolean);
      const excludePids = [...(session.gamePids || [])];
      const res = await pm.minimizeOtherWindows({ excludeNames: [...excludeNames], excludePaths, excludePids });
      if (res && res.ok && res.minimized > 0) {
        const names = [...new Set((res.windows || []).map((w) => w.name))].slice(0, 16);
        this.log({ event: 'windows-minimized', gameId: session.gameId, count: res.minimized, names });
      }
      return res;
    } catch {
      return null;
    }
  }

  // An already running game was launched outside the launcher. In shell mode the fullscreen launcher
  // steps aside while the game is in front and comes back automatically when the game process exits.
  stepAsideForExistingGame(processNames, usePathTracking, pathPrefix) {
    const shellAside = Boolean(this.shouldHideForGame && this.shouldHideForGame());
    this.hideForGame();
    if (!shellAside) return;
    if (this.existingWatch) clearInterval(this.existingWatch);
    const probe = { processNames, usePathTracking, pathPrefix, preexistingPids: null };
    this.existingWatch = setInterval(async () => {
      try {
        const pids = await this.findGamePids(probe);
        if (pids.length) return;
        clearInterval(this.existingWatch);
        this.existingWatch = null;
        if (!this.active) this.restoreAfterGame();
      } catch {/* ignore */}
    }, 3000);
    if (this.existingWatch.unref) this.existingWatch.unref();
  }

  // Shell mode launch: stay visible (launch screen instead of a bare desktop) but stop being topmost so
  // bootstrapper windows can appear above. __shellGameAside keeps the shell window guards from re-asserting.
  stepBackForLaunch() {
    const w = this.win();
    if (!w) return;
    try {
      w.__shellGameAside = true;
      w.setAlwaysOnTop(false);
    } catch {/* ignore */}
    this.log({ event: 'launcher-step-back' });
  }

  // Waits until the game process owns a real top-level window. Returns { found, reason, window }.
  async waitForGameWindow(session, { timeoutMs = 90000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let missingSince = 0;
    let lastMinimizeAt = Date.now();
    while (Date.now() < deadline) {
      if (session.cancelled) throw new Error(T("Запуск отменён"));
      const pids = await this.findGamePids(session).catch(() => session.gamePids || []);
      if (pids.length) {
        session.gamePids = pids;
        missingSince = 0;
      } else if (!missingSince) {
        missingSince = Date.now();
      } else if (Date.now() - missingSince > 8000) {
        return { found: false, reason: 'exited' };
      }
      const probe = await pm.probeGameWindows({ pids: session.gamePids, names: session.processNames, minSize: 320 }).catch(() => null);
      if (probe === null) {
        // Window helper unavailable: give the game a moment to draw its window, then continue.
        await delay(2500);
        return { found: false, reason: 'no-helper' };
      }
      if (probe.count > 0) {
        await delay(350);
        return { found: true, window: probe.windows[0] };
      }
      if (session.minimizeOthers && Date.now() - lastMinimizeAt >= 2000) {
        lastMinimizeAt = Date.now();
        await this.minimizeOtherWindows(session);
      }
      await delay(500);
    }
    return { found: false, reason: 'timeout' };
  }

  async findGamePids(session) {
    let pids = [];
    if (session.usePathTracking) {
      pids = await pm.getPidsByPathPrefix(session.pathPrefix);
    } else {
      pids = await pm.getPidsByNames(session.processNames);
    }
    if (session.preexistingPids && session.preexistingPids.size) {
      pids = pids.filter((pid) => !session.preexistingPids.has(pid));
    }
    return pids;
  }

  async launch(gameId) {
    const config = this.store.get();
    const game = findGame(gameId, config);
    if (!game) return { ok: false, code: 'NOT_FOUND', message: T("Игра не найдена") };
    if (!game.installed) return { ok: false, code: 'NOT_INSTALLED', message: T("Игра не установлена"), gameId };

    const source = game.install && game.install.source || game.source;
    const processNames = (game.processNames || []).filter(Boolean);
    if (!processNames.length && game.install && game.install.processName) processNames.push(game.install.processName);
    const usePathTracking = processNames.length === 0 && Boolean(game.install && game.install.location);

    if (this.active) {
      if (this.active.gameId === gameId && this.active.phase === 'running') {
        return { ok: true, alreadyRunning: true, message: T`${game.title} уже запущена` };
      }
      return { ok: false, code: 'BUSY', message: T("Дождитесь завершения текущего запуска или закройте запущенную игру") };
    }

    // If the game is already running outside the launcher, just bring it to the front.
    // pendingLaunch keeps the external-game watcher from adopting the same game while we resolve this.
    this.pendingLaunch = true;
    let pre;
    try {
      pre = usePathTracking ?
      await pm.getPidsByPathPrefix(game.install.location) :
      await pm.getPidsByNames(processNames);
    } finally {
      this.pendingLaunch = false;
    }
    if (pre.length) {
      if (processNames.length) {
        await pm.focusProcessWindow(processNames);
        this.stepAsideForExistingGame(processNames, usePathTracking, game.install && game.install.location || '');
      }
      return { ok: true, alreadyRunning: true, message: T`${game.title} уже запущена` };
    }

    if (this.existingWatch) {clearInterval(this.existingWatch);this.existingWatch = null;}
    const gm = config.settings.gameMode;
    const session = {
      gameId,
      game,
      source,
      processNames,
      usePathTracking,
      pathPrefix: game.install && game.install.location || '',
      phase: 'preparing',
      profileId: config.activeProfileId || '',
      startedAt: Date.now(),
      runningSince: null,
      warnings: [],
      cleanupSummary: null,
      closedLaunchersBefore: Boolean(gm.closeLaunchersBeforeLaunch),
      ds4Started: false,
      ds4WasRunning: false,
      suspendedPids: new Set(),
      suspendedNames: new Map(),
      gamePids: [],
      cancelled: false,
      finishing: false,
      hidden: false,
      timers: [],
      policyScheduled: false
    };
    this.active = session;
    this.lastSummary = null;
    this.emitState();
    this.log({ event: 'launch-start', gameId, title: game.title, source, useDs4Windows: shouldUseDs4Windows(game, config) });
    // Minimize all other windows (DS4Windows, Epic/Steam windows, popups, remaining apps) while the game
    // is launched and runs. In shell mode this is always done; in normal mode it follows "minimize on launch".
    const minimizeOthers = gm.minimizeOnGameLaunch !== false || Boolean(this.shouldHideForGame && this.shouldHideForGame());
    session.minimizeOthers = minimizeOthers;

    try {
      // 1) Background cleanup
      this.emitProgress({ phase: 'preparing', step: 'cleanup', status: 'active', detail: T("Закрываем лишние фоновые процессы…") });
      if (gm.cleanupBeforeLaunch !== false && gm.aggressiveness !== 'off') {
        const summary = await pm.runCleanup({
          mode: gm.aggressiveness,
          extraKillList: gm.extraKillList,
          reason: 'launch',
          extraProtectedNames: ['DS4Windows.exe']
        });
        session.cleanupSummary = summary;
        this.emitProgress({
          phase: 'preparing', step: 'cleanup', status: 'done',
          detail: summary.closed.length ? T
          `Закрыто процессов: ${summary.closed.length} · освобождено ≈ ${summary.freedMb} МБ` : T("Лишних фоновых процессов не найдено"),

          summary
        });
      } else {
        this.emitProgress({ phase: 'preparing', step: 'cleanup', status: 'skipped', detail: T("Очистка отключена в настройках") });
      }

      // 2) Close game launchers so only the minimal launch chain runs
      if (gm.closeLaunchersBeforeLaunch) {
        this.emitProgress({ phase: 'preparing', step: 'launchers', status: 'active', detail: T("Подготавливаем минимальный запуск лаунчера…") });
        const closed = await pm.closeGameLaunchers();
        await delay(350);
        this.emitProgress({
          phase: 'preparing', step: 'launchers', status: 'done',
          detail: closed.killed ? T`Закрыто процессов лаунчеров: ${closed.killed}` : T("Лишние лаунчеры не запущены")
        });
      } else {
        this.emitProgress({ phase: 'preparing', step: 'launchers', status: 'skipped', detail: T("Фоновые лаунчеры не затрагиваются") });
      }
      if (session.cancelled) throw new Error(T("Запуск отменён"));

      // 3) Built-in DS4 (Ds4Bridge + virtual XInput pad from resources\bin) for games that only understand XInput.
      // The input guard plugs the virtual pad in when the game starts and restarts the bridge after it ends.
      const useDs4 = shouldUseDs4Windows(game, config);
      session.useBuiltinDs4 = useDs4;
      session.ds4Started = false;
      session.externalDs4 = await pm.isProcessRunning('DS4Windows.exe');
      session.ds4WasRunning = session.externalDs4;
      if (session.externalDs4) {
        this.emitProgress({ phase: 'preparing', step: 'ds4', status: 'done', detail: T("Запущен сторонний DS4Windows — встроенный DS4 не используется") });
      } else if (useDs4) {
        this.emitProgress({ phase: 'preparing', step: 'ds4', status: 'done', detail: T("Встроенный DS4: игра получит виртуальный XInput-геймпад") });
      } else {
        this.emitProgress({ phase: 'preparing', step: 'ds4', status: 'skipped', detail: T("Встроенный DS4 не требуется · защита ввода включена") });
      }
      if (session.cancelled) throw new Error(T("Запуск отменён"));

      // 4) Start the game
      session.phase = 'launching';
      this.emitState();
      this.emitProgress({ phase: 'launching', step: 'launch', status: 'active', detail: T`Запускаем ${game.title}…` });
      const shellHides = Boolean(this.shouldHideForGame && this.shouldHideForGame());
      if (shellHides && !session.hidden) {
        // Shell mode: explorer.exe is not running, so minimizing now would leave a bare grey desktop
        // until the game window appears. Only drop "always on top": the launch screen stays behind the
        // bootstrapper (Epic/Steam login, updates) and the launcher steps aside once the game window exists.
        this.stepBackForLaunch();
      }
      // Minimize DS4Windows and every other app window BEFORE the launcher/bootstrapper opens, so no
      // auxiliary window is visible over the game's loading screen or login prompt.
      if (minimizeOthers) await this.minimizeOtherWindows(session);
      if (source === 'epic') await this.launchEpic(game);else
      if (source === 'steam') await this.launchSteam(game);else
      if (source === 'local') await this.launchLocal(game);else
      throw new Error(T`Неизвестный источник запуска: ${source}`);
      this.log({ event: 'launch-command-sent', gameId, source });

      // 5) Wait for the game process (the bootstrapper may take a while, especially for Epic/Fortnite)
      const timeoutMs = source === 'epic' ? 180000 : source === 'steam' ? 90000 : 25000;
      const deadline = Date.now() + timeoutMs;
      let pids = [];
      let waitedNotice = false;
      let lastMinimizeAt = Date.now();
      while (Date.now() < deadline) {
        if (session.cancelled) throw new Error(T("Запуск отменён"));
        pids = await this.findGamePids(session);
        if (pids.length) break;
        if (minimizeOthers && Date.now() - lastMinimizeAt >= 2000) {
          // Popups/windows of the bootstrapper may appear while the game is starting; minimize them again.
          lastMinimizeAt = Date.now();
          await this.minimizeOtherWindows(session);
        }
        if (!waitedNotice && Date.now() - session.startedAt > 5000) {
          waitedNotice = true;
          this.emitProgress({ phase: 'launching', step: 'launch', status: 'active', detail: T("Ожидаем появления процесса игры…") });
        }
        await delay(850);
      }
      if (!pids.length) throw new Error(T("Игра не запустилась за отведённое время. Проверьте лаунчер и установку игры."));
      if (session.cancelled) throw new Error(T("Запуск отменён"));
      session.gamePids = pids;

      // 5b) The process exists, but the launcher keeps showing the launch screen until the game has a
      // real window, so the user never lands on an empty desktop (explorer.exe is not running in shell mode).
      const wantHide = gm.minimizeOnGameLaunch !== false || shellHides;
      if (wantHide) {
        this.emitProgress({ phase: 'launching', step: 'launch', status: 'active', detail: T("Ожидаем окно игры…") });
        const res = await this.waitForGameWindow(session, { timeoutMs: source === 'epic' ? 120000 : 90000 });
        this.log({ event: 'game-window', gameId, found: res.found, reason: res.reason || null, title: res.window ? res.window.title : null });
        if (session.cancelled) throw new Error(T("Запуск отменён"));
        const fresh = await this.findGamePids(session).catch(() => []);
        if (fresh.length) pids = fresh;
      }

      // 6) Running
      session.phase = 'running';
      session.runningSince = Date.now();
      session.gamePids = pids;
      this.emitProgress({ phase: 'running', step: 'launch', status: 'done', detail: T`${game.title} запущена` });
      this.emitState();

      if (!session.hidden && wantHide) {
        session.hidden = true;
        this.hideForGame();
      }
      if (minimizeOthers) await this.minimizeOtherWindows(session);
      await this.applyInGameRestrictions(session, gm, true).catch(() => {});
      setTimeout(() => {
        if (this.active === session) pm.focusGameWindow({ pids: session.gamePids, names: processNames }).catch(() => {});
      }, 450).unref?.();

      const monitorTimer = setInterval(() => {this.monitor(session).catch(() => {});}, 1000);
      const policyTimer = setInterval(() => {
        if (this.active === session && session.phase === 'running') {
          this.applyInGameRestrictions(session, gm, false).catch(() => {});
          if (session.minimizeOthers) this.minimizeOtherWindows(session).catch(() => {});
        }
      }, 4000);
      session.timers.push(monitorTimer, policyTimer);
      [monitorTimer, policyTimer].forEach((t) => t.unref && t.unref());

      this.log({ event: 'running', gameId, title: game.title, pids, warnings: session.warnings });
      return { ok: true, running: true, warnings: session.warnings.slice() };
    } catch (err) {
      return this.abortLaunch(session, err);
    }
  }

  async launchEpic(game) {
    let uri = game.install && game.install.epicUri;
    if (!uri && game.install && game.install.epic) uri = buildEpicUri(game.install.epic);
    if (!uri) uri = game.epicUri;
    if (!uri) throw new Error(T("Не удалось определить ссылку запуска Epic Games"));
    try {
      await shell.openExternal(uri);
    } catch (err) {
      const exe = findEpicLauncher();
      if (!exe) throw new Error(T("Epic Games Launcher не найден. Установите его или переустановите игру."));
      const child = spawn(exe, [`-${uri}`], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
      child.unref();
    }
  }

  async launchSteam(game) {
    const appId = game.install && game.install.steam && game.install.steam.appId;
    if (!appId) throw new Error(T("Не удалось определить App ID Steam"));
    try {
      await shell.openExternal(`steam://rungameid/${appId}`);
    } catch (err) {
      const exe = findSteamExe();
      if (!exe) throw new Error(T("Steam не найден"));
      const child = spawn(exe, ['-applaunch', String(appId)], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
      child.unref();
    }
  }

  async launchLocal(game) {
    const install = game.install || {};
    const spec = buildLocalLaunch(install);
    if (spec.shellOpen) {
      const err = await shell.openPath(spec.shellOpen);
      if (err) throw new Error(err);
      return;
    }
    const child = spawn(spec.command, spec.args, spec.options);
    // Wait for the OS spawn result so a bad executable is reported instead of timing out later.
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', resolve);
    });
    child.unref();
    if (spec.command.toLowerCase() !== String(install.executable || '').toLowerCase()) {
      this.log({ event: 'local-launch-resolved', gameId: game.id, from: install.executable, target: spec.command });
    }
  }

  async applyInGameRestrictions(session, gm, initial) {
    if (!gm.restrictLaunchersInGame) return;
    const policyKeys = ['epic', 'steam', 'gog'];
    const mainNames = [...new Set(policyKeys.flatMap((k) => pm.LAUNCHER_POLICIES[k].main))];
    const helperNames = [...new Set(policyKeys.flatMap((k) => pm.LAUNCHER_POLICIES[k].helpers))];
    if (initial) {
      await pm.minimizeProcessWindows(mainNames);
      // Launcher windows often appear slightly after the game process; minimize them once more.
      if (!session.policyScheduled) {
        session.policyScheduled = true;
        const t = setTimeout(() => {
          if (this.active === session && session.phase === 'running') pm.minimizeProcessWindows(mainNames).catch(() => {});
        }, 6000);
        t.unref && t.unref();
        session.timers.push(t);
      }
    }
    if (gm.suspendHelpers === false) return;
    const helperPids = await pm.getPidsByNames(helperNames);
    const fresh = helperPids.filter((pid) => !session.suspendedPids.has(pid) && !session.gamePids.includes(pid));
    if (!fresh.length) return;
    const okPids = await pm.suspendPids(fresh);
    for (const pid of okPids) {
      session.suspendedPids.add(pid);
    }
    this.log({ event: 'helpers-suspended', gameId: session.gameId, pids: okPids });
  }

  async monitor(session) {
    if (!this.active || this.active !== session || session.phase !== 'running' || session.finishing) return;
    if (session.monitoring) return;
    session.monitoring = true;
    try {
      const pids = await this.findGamePids(session);
      if (!pids.length) {
        await this.finish(session, session.cancelled ? 'stopped' : 'exited');
      } else {
        session.gamePids = pids;
      }
    } finally {
      session.monitoring = false;
    }
  }

  async finish(session, reason = 'exited') {
    if (!this.active || this.active !== session || session.finishing) return;
    session.finishing = true;
    for (const t of session.timers) {try {clearInterval(t);clearTimeout(t);} catch {/* ignore */}}
    session.timers = [];
    session.phase = 'restoring';
    this.emitState();

    const config = this.store.get();
    const gm = config.settings.gameMode;
    const source = session.source;

    // Never leave suspended helper processes behind.
    if (session.suspendedPids.size) {
      try {await pm.resumePids([...session.suspendedPids]);} catch {/* ignore */}
      this.log({ event: 'helpers-resumed', gameId: session.gameId, pids: [...session.suspendedPids] });
    }

    // Close the launchers we started if the user wants a clean console after the game.
    try {
      if (session.closedLaunchersBefore) {
        if (source === 'epic' && gm.closeEpicAfterExit !== false) await pm.closeGameLaunchers(['epic']);
        if (source === 'steam' && gm.closeSteamAfterExit) await pm.closeGameLaunchers(['steam']);
      }
    } catch {/* ignore */}

    // The built-in DS4 (virtual pad) is switched off by the input guard on "restoring":
    // it unplugs the virtual pad, unhides the DS4 and restarts the bridge, so the pad reconnects without it.

    // Update recent games and statistics for the active profile.
    if (reason !== 'cancelled-before-start') {
      const playedMs = session.runningSince ? Math.max(0, Date.now() - session.runningSince) : 0;
      try {
        this.store.mutate((cfg) => {
          // The player who started the game (switching players is blocked while a game runs).
          const profile = cfg.profiles.find((p) => p.id === session.profileId) ||
          cfg.profiles.find((p) => p.id === cfg.activeProfileId) || cfg.profiles[0];
          profile.recent = [session.gameId, ...profile.recent.filter((id) => id !== session.gameId)].slice(0, 12);
          if (!profile.stats || typeof profile.stats !== 'object') profile.stats = {};
          const legacy = cfg.profiles[0] === profile ? cfg.gameOverrides[session.gameId] || {} : {};
          const st = profile.stats[session.gameId] || { ms: 0, count: Number(legacy.playCount) || 0, last: 0 };
          st.ms = (Number(st.ms) || 0) + playedMs;
          st.count = (Number(st.count) || 0) + 1;
          st.last = Date.now();
          profile.stats[session.gameId] = st;
          const ov = cfg.gameOverrides[session.gameId] || {};
          ov.lastPlayedAt = Date.now();
          ov.playCount = (Number(ov.playCount) || 0) + 1;
          cfg.gameOverrides[session.gameId] = ov;
        });
      } catch {/* ignore */}
    }

    const summary = {
      gameId: session.gameId,
      title: session.game ? session.game.title : '',
      durationMs: session.runningSince ? Date.now() - session.runningSince : 0,
      totalMs: Date.now() - session.startedAt,
      reason,
      cleanupClosed: session.cleanupSummary ? session.cleanupSummary.closed.length : 0,
      freedMb: session.cleanupSummary ? session.cleanupSummary.freedMb : 0,
      suspendedCount: session.suspendedPids.size,
      ds4Started: session.ds4Started,
      warnings: session.warnings.slice(),
      endedAt: Date.now()
    };
    this.lastSummary = summary;
    this.log({ event: 'session-finished', ...summary });
    this.active = null;
    if (session.hidden) this.restoreAfterGame();
    this.emitState();
  }

  async abortLaunch(session, err) {
    if (!this.active || this.active !== session) {
      return { ok: false, code: 'LAUNCH_FAILED', message: err.message };
    }
    for (const t of session.timers) {try {clearInterval(t);clearTimeout(t);} catch {/* ignore */}}
    session.timers = [];
    const message = err && err.message ? err.message : String(err);
    session.finishing = true;
    try {
      if (session.suspendedPids.size) await pm.resumePids([...session.suspendedPids]);
    } catch {/* ignore */}
    try {
      if (session.closedLaunchersBefore) {
        if (session.source === 'epic') await pm.closeGameLaunchers(['epic']);
        if (session.source === 'steam') await pm.closeGameLaunchers(['steam']);
      }
    } catch {/* ignore */}
    const summary = {
      gameId: session.gameId,
      title: session.game ? session.game.title : '',
      durationMs: 0,
      totalMs: Date.now() - session.startedAt,
      reason: 'failed',
      error: message,
      cleanupClosed: session.cleanupSummary ? session.cleanupSummary.closed.length : 0,
      freedMb: session.cleanupSummary ? session.cleanupSummary.freedMb : 0,
      warnings: session.warnings.slice(),
      endedAt: Date.now()
    };
    this.lastSummary = summary;
    this.log({ event: 'launch-failed', ...summary });
    this.active = null;
    if (session.hidden) this.restoreAfterGame();
    this.emitState();
    return { ok: false, code: 'LAUNCH_FAILED', message, warnings: session.warnings.slice() };
  }

  async stop() {
    const session = this.active;
    if (!session) return { ok: false, code: 'NO_SESSION' };
    session.cancelled = true;
    if (session.phase === 'running') {
      try {
        const pids = await this.findGamePids(session);
        if (pids.length) await pm.killPids(pids, { tree: true });
      } catch {/* ignore */}
      await delay(500);
      await this.finish(session, 'stopped');
      return { ok: true };
    }
    return { ok: true, cancelling: true };
  }

  async emergencyResume() {
    const session = this.active;
    if (!session) return;
    if (session.suspendedPids.size) {
      try {await pm.resumePids([...session.suspendedPids]);} catch {/* ignore */}
    }
  }
}

module.exports = {
  SessionManager,
  buildLibrary,
  findGame,
  detectEpic,
  detectSteam,
  detectLocal,
  resolveDs4Windows,
  resolveShortcut,
  buildLocalLaunch,
  parseArgsString,
  findEpicLauncher,
  findSteamExe,
  shouldUseDs4Windows,
  accentFor,
  validCover,
  validHero,
  validMusicFile,
  validMusicName
};