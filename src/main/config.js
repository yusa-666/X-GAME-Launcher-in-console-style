'use strict';const { T } = require("./i18n");

const fs = require('fs');
const path = require('path');

const CONFIG_VERSION = 1;
// First-run setup (creating the player, choosing the look, scanning the installed games).
// Fresh configs start with `done: false`; configs saved before onboarding existed are treated as done.
const ONBOARDING_VERSION = 1;
// 2:3 game tile covers are stored as 480×720 JPEG; wide 16:9 images (game Home cover / profile wallpaper)
// are stored as 1600×900 JPEG. Both limits are on the data URL length in characters.
const MAX_COVER_DATA_URL = 600000;
const MAX_WIDE_DATA_URL = 1200000;
const IMAGE_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,/i;
// Background music for Home: copied into the data directory, only the safe file name is stored.
const MUSIC_FILE_RE = /^[A-Za-z0-9_-]{1,100}\.(mp3|wav|ogg|flac|m4a|aac|opus|weba)$/i;

function isImageDataUrl(value, maxLength) {
  return typeof value === 'string' && IMAGE_DATA_URL_RE.test(value) && value.length <= maxLength;
}

function validMusicFile(value) {
  return typeof value === 'string' && MUSIC_FILE_RE.test(value) ? value : '';
}

function validMusicName(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120) : '';
}

function nowIso() {
  return new Date().toISOString();
}

// Per-player game statistics: { [gameId]: { ms: played time, count: launches, last: last session end } }.
function sanitizeStats(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value).slice(0, 1000)) {
    if (!v || typeof v !== 'object') continue;
    const n = (x) => Math.max(0, Number(x) || 0);
    out[String(k).slice(0, 120)] = { ms: n(v.ms), count: Math.round(n(v.count)), last: n(v.last) };
  }
  return out;
}

// Extra environment variables for a local game (e.g. a compatibility layer's LARP_* options).
function sanitizeEnv(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value).slice(0, 60)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k)) continue;
    if (v === null || v === undefined || typeof v === 'object') continue;
    out[k] = String(v).slice(0, 1000);
  }
  return out;
}

function defaultProfiles() {
  return [
  {
    id: 'p1',
    name: 'Player One',
    tag: 'XGAME',
    gamerscore: 12480,
    avatar: 'orb',
    accent: '#9bf00b',
    background: 'emerald',
    backgroundDataUrl: '',
    pinned: [],
    favorites: [],
    recent: [],
    autoSignIn: true,
    createdAt: nowIso()
  },
  {
    id: 'p2',
    name: 'Player Two',
    tag: 'PLAYER',
    gamerscore: 3420,
    avatar: 'fox',
    accent: '#4cc9f0',
    background: 'midnight',
    backgroundDataUrl: '',
    pinned: [],
    favorites: [],
    recent: [],
    autoSignIn: false,
    createdAt: nowIso()
  },
  {
    id: 'p3',
    name: T("Гость"),
    tag: 'GUEST',
    gamerscore: 0,
    avatar: 'ghost',
    accent: '#c77dff',
    background: 'violet',
    backgroundDataUrl: '',
    pinned: [],
    favorites: [],
    recent: [],
    autoSignIn: false,
    createdAt: nowIso()
  }];

}

function defaultSettings() {
  return {
    gameMode: {
      cleanupOnStart: true,
      cleanupBeforeLaunch: true,
      aggressiveness: 'safe', // safe | aggressive | off
      extraKillList: [],
      closeLaunchersBeforeLaunch: true,
      restrictLaunchersInGame: true,
      suspendHelpers: true,
      closeEpicAfterExit: true,
      closeSteamAfterExit: false,
      minimizeOnGameLaunch: true
    },
    ds4: {
      launchForFortnite: true,
      launchForAllGames: false,
      path: '',
      waitMs: 2800
    },
    interface: {
      language: 'en',
      sounds: true,
      hints: true,
      fullscreen: true,
      alwaysOnTop: true,
      showClockSeconds: false,
      askProfileOnStart: true,
      animatedBackground: 'off',
      reduceMotion: false
    },
    system: {
      autostart: false,
      shellMode: false,
      blockGameBar: true
    }
  };
}

function defaultConfig() {
  return {
    version: CONFIG_VERSION,
    onboarding: { done: false, version: ONBOARDING_VERSION },
    activeProfileId: 'p1',
    profiles: defaultProfiles(),
    settings: defaultSettings(),
    localGames: [],
    gameOverrides: {},
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Merge saved values onto defaults without dropping newly added settings keys. */
function mergeDeep(base, extra) {
  if (Array.isArray(base)) {
    return Array.isArray(extra) ? extra : base.slice();
  }
  if (isObject(base)) {
    const out = {};
    for (const key of Object.keys(base)) out[key] = base[key];
    if (isObject(extra)) {
      for (const key of Object.keys(extra)) {
        if (key in base) out[key] = mergeDeep(base[key], extra[key]);else
        out[key] = extra[key];
      }
    }
    return out;
  }
  if (typeof extra === typeof base && extra !== undefined) return extra;
  return base;
}

function sanitizeConfig(raw) {
  const defaults = defaultConfig();
  const merged = mergeDeep(defaults, raw && typeof raw === 'object' ? raw : {});
  merged.version = CONFIG_VERSION;

  // Legacy configs (saved before the setup wizard existed) must not show onboarding again.
  const rawOnboarding = raw && typeof raw === 'object' ? raw.onboarding : null;
  merged.onboarding = {
    done: rawOnboarding && typeof rawOnboarding === 'object' ? rawOnboarding.done === true : true,
    version: ONBOARDING_VERSION
  };

  // Profiles need stable ids and a non-empty list.
  if (!Array.isArray(merged.profiles) || merged.profiles.length === 0) merged.profiles = defaultProfiles();
  const seen = new Set();
  merged.profiles = merged.profiles.
  filter((p) => p && typeof p === 'object').
  map((p, i) => {
    let id = String(p.id || `p${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || `p${i + 1}`;
    while (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);
    // Legacy defaults renamed during the rebrand (kept working for existing configs).
    const legacyTag = String(p.tag || '').trim().toUpperCase();
    const rawTag = legacyTag === 'XBOX' || legacyTag === 'XPC' ? 'XGAME' : p.tag;
    const rawBackground = p.background === 'seriesx' ? 'emerald' : p.background;
    return {
      id,
      name: String(p.name || T("Игрок")).slice(0, 24),
      tag: String(rawTag || 'XGAME').replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 10).toUpperCase() || 'XGAME',
      gamerscore: Math.max(0, Math.min(9999999, Number(p.gamerscore) || 0)),
      avatar: String(p.avatar || 'orb'),
      accent: /^#[0-9a-fA-F]{6}$/.test(String(p.accent)) ? String(p.accent) : '#9bf00b',
      background: ['emerald', 'midnight', 'violet', 'ember', 'arctic', 'aurora', 'dunes', 'orbit', 'city'].includes(rawBackground) ? rawBackground : 'emerald',
      backgroundDataUrl: isImageDataUrl(p.backgroundDataUrl, MAX_WIDE_DATA_URL) ? p.backgroundDataUrl : '',
      animatedBackground: ['off', 'aurora', 'waves', 'particles', 'nebula'].includes(p.animatedBackground) ? p.animatedBackground : '',
      pinned: Array.isArray(p.pinned) ? [...new Set(p.pinned.map(String))].slice(0, 12) : [],
      favorites: Array.isArray(p.favorites) ? [...new Set(p.favorites.map(String))].slice(0, 30) : [],
      recent: Array.isArray(p.recent) ? [...new Set(p.recent.map(String))].slice(0, 12) : [],
      autoSignIn: Boolean(p.autoSignIn),
      hiddenGames: Array.isArray(p.hiddenGames) ? [...new Set(p.hiddenGames.map(String))].slice(0, 500) : [],
      stats: sanitizeStats(p.stats),
      createdAt: p.createdAt || nowIso()
    };
  });
  if (merged.profiles.length === 0) merged.profiles = defaultProfiles();
  if (!merged.profiles.some((p) => p.id === merged.activeProfileId)) merged.activeProfileId = merged.profiles[0].id;

  // Settings constraints.
  const gm = merged.settings.gameMode;
  if (!['safe', 'aggressive', 'off'].includes(gm.aggressiveness)) gm.aggressiveness = 'safe';
  gm.extraKillList = (Array.isArray(gm.extraKillList) ? gm.extraKillList : []).
  map((s) => String(s).trim().toLowerCase()).
  filter((s) => /^[a-z0-9 ._\-()]+$/.test(s)).
  map((s) => s.endsWith('.exe') ? s : `${s}.exe`).
  slice(0, 80);
  merged.settings.ds4.waitMs = Math.max(500, Math.min(10000, Number(merged.settings.ds4.waitMs) || 2800));
  merged.settings.ds4.path = String(merged.settings.ds4.path || '').slice(0, 500);
  if (!merged.settings.system || typeof merged.settings.system !== 'object') merged.settings.system = {};
  merged.settings.system.blockGameBar = merged.settings.system.blockGameBar !== false;
  const ifc = merged.settings.interface;
  if (!['ru', 'en'].includes(ifc.language)) ifc.language = 'en';
  if (!['off', 'aurora', 'waves', 'particles', 'nebula'].includes(ifc.animatedBackground)) ifc.animatedBackground = 'off';
  ifc.askProfileOnStart = ifc.askProfileOnStart !== false;
  ifc.reduceMotion = Boolean(ifc.reduceMotion);
  merged.localGames = (Array.isArray(merged.localGames) ? merged.localGames : []).
  filter((g) => g && typeof g.path === 'string' && g.path.length > 0).
  slice(0, 100).
  map((g) => ({
    id: String(g.id || `local-${Math.random().toString(36).slice(2, 10)}`).replace(/[^a-zA-Z0-9_-]/g, '-'),
    title: String(g.title || path.basename(g.path, path.extname(g.path))).slice(0, 60),
    path: g.path,
    args: String(g.args || '').slice(0, 500),
    processName: g.processName ? String(g.processName) : '',
    cwd: typeof g.cwd === 'string' ? g.cwd.slice(0, 500) : '',
    env: sanitizeEnv(g.env),
    hideConsole: g.hideConsole === true,
    coverDataUrl: isImageDataUrl(g.coverDataUrl, MAX_COVER_DATA_URL) ? g.coverDataUrl : '',
    heroDataUrl: isImageDataUrl(g.heroDataUrl, MAX_WIDE_DATA_URL) ? g.heroDataUrl : '',
    musicFile: validMusicFile(g.musicFile),
    musicName: validMusicName(g.musicName),
    addedAt: g.addedAt || nowIso(),
    ownerId: typeof g.ownerId === 'string' ? g.ownerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) : ''
  }));
  const overrides = {};
  if (isObject(merged.gameOverrides)) {
    for (const [k, v] of Object.entries(merged.gameOverrides)) {
      if (!isObject(v)) continue;
      const o = {};
      if (typeof v.useDs4Windows === 'boolean') o.useDs4Windows = v.useDs4Windows;
      if (typeof v.lastPlayedAt === 'number') o.lastPlayedAt = v.lastPlayedAt;
      if (typeof v.playCount === 'number') o.playCount = v.playCount;
      if (isImageDataUrl(v.coverDataUrl, MAX_COVER_DATA_URL)) o.coverDataUrl = v.coverDataUrl;
      if (isImageDataUrl(v.heroDataUrl, MAX_WIDE_DATA_URL)) o.heroDataUrl = v.heroDataUrl;
      if (validMusicFile(v.musicFile)) {o.musicFile = v.musicFile;o.musicName = validMusicName(v.musicName);}
      overrides[String(k)] = o;
    }
  }
  merged.gameOverrides = overrides;
  merged.updatedAt = nowIso();
  return merged;
}

class ConfigStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'config.json');
    this.backupFile = path.join(dataDir, 'config.backup.json');
    this.config = defaultConfig();
    this.ensureDir();
    this.load();
  }

  ensureDir() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(path.join(this.dataDir, 'logs'), { recursive: true });
  }

  load() {
    try {
      if (fs.existsSync(this.file)) {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        this.config = sanitizeConfig(raw);
        return;
      }
    } catch (err) {
      try {
        if (fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`);
      } catch {/* ignore */}
    }
    this.config = defaultConfig();
    this.save();
  }

  get() {
    return this.config;
  }

  set(next) {
    this.config = sanitizeConfig(next);
    this.save();
    return this.config;
  }

  mutate(fn) {
    const draft = JSON.parse(JSON.stringify(this.config));
    fn(draft);
    return this.set(draft);
  }

  save() {
    this.ensureDir();
    const tmp = `${this.file}.tmp`;
    const data = JSON.stringify(this.config, null, 2);
    fs.writeFileSync(tmp, data, 'utf8');
    try {
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.backupFile);
    } catch {/* ignore */}
    fs.renameSync(tmp, this.file);
  }

  activeProfile() {
    const cfg = this.config;
    return cfg.profiles.find((p) => p.id === cfg.activeProfileId) || cfg.profiles[0];
  }
}

module.exports = {
  ConfigStore, defaultConfig, defaultSettings, defaultProfiles, sanitizeConfig, mergeDeep,
  CONFIG_VERSION, ONBOARDING_VERSION, MAX_COVER_DATA_URL, MAX_WIDE_DATA_URL, isImageDataUrl
};