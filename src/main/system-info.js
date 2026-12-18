'use strict';const { T } = require("./i18n");

const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { runPowerShell, runFile, parseJsonSafe } = require('./ps');

// ---------- Wi-Fi / network ----------

function decodeOem(buffer) {
  try {
    return new TextDecoder('ibm866').decode(buffer);
  } catch {
    return Buffer.from(buffer).toString('utf8');
  }
}

function getNetshWifi() {
  return new Promise((resolve) => {
    execFile('netsh.exe', ['wlan', 'show', 'interfaces'], { encoding: 'buffer', timeout: 8000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const text = decodeOem(stdout);
      const ssidMatch = /^\s*SSID\s*:\s*(.+?)\s*$/mi.exec(text);
      const signalMatch = /^\s*(?:Signal|Сигнал)\s*:\s*(\d+)\s*%/mi.exec(text);
      const stateLine = /^\s*(?:State|Состояние)\s*:\s*(.+?)\s*$/mi.exec(text);
      const isConnected = Boolean(ssidMatch) && (!stateLine || /connected|подключ/i.test(stateLine[1]));
      if (!isConnected) return resolve({ wifiAvailable: Boolean(stateLine), connected: false, ssid: '' });
      resolve({
        wifiAvailable: true,
        connected: true,
        ssid: ssidMatch[1],
        signal: signalMatch ? Number(signalMatch[1]) : null
      });
    });
  });
}

function hasEthernet() {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const e of entries || []) {
      if (e.family === 'IPv4' && !e.internal && !e.address.startsWith('169.254.')) return true;
    }
  }
  return false;
}

async function getNetworkStatus() {
  const wifi = await getNetshWifi();
  if (wifi && wifi.connected) {
    return {
      type: 'wifi', connected: true, ssid: wifi.ssid, signal: wifi.signal,
      wifiAvailable: true, label: wifi.ssid || 'Wi-Fi'
    };
  }
  if (hasEthernet()) {
    return {
      type: 'ethernet', connected: true, ssid: '', signal: 100,
      wifiAvailable: Boolean(wifi && wifi.wifiAvailable), label: 'Ethernet'
    };
  }
  return {
    type: 'offline', connected: false, ssid: '', signal: 0,
    wifiAvailable: Boolean(wifi && wifi.wifiAvailable), label: T("Нет сети")
  };
}

// ---------- Bluetooth / audio ----------

async function getBluetoothStatus() {
  const script = `
$d = Get-PnpDevice -Class Bluetooth -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'OK' } | Select-Object -First 1 -ExpandProperty FriendlyName
if($d) { $d } else { '' }
`;
  const res = await runPowerShell(script, { timeout: 12000 });
  const name = res.ok ? res.stdout.trim().split(/\r?\n/)[0] : '';
  return { available: Boolean(name), name: name || '' };
}

async function getAudioStatus() {
  const script = `
$d = Get-CimInstance Win32_SoundDevice -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'OK' } | Select-Object -First 1 -ExpandProperty Name
if($d) { $d } else { '' }
`;
  const res = await runPowerShell(script, { timeout: 10000 });
  const name = res.ok ? res.stdout.trim().split(/\r?\n/)[0] : '';
  return { available: Boolean(name), name: name || '' };
}

class SystemMonitor {
  constructor() {
    this.status = {
      network: { type: 'offline', connected: false, ssid: '', signal: 0, wifiAvailable: false, label: '…' },
      bluetooth: { available: false, name: '' },
      audio: { available: true, name: '' },
      platform: process.platform === 'win32' ? 'Windows 11' : process.platform,
      hostname: os.hostname(),
      updatedAt: 0
    };
    this.refreshing = null;
    this.timer = null;
  }

  async refresh() {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const [network, bluetooth, audio] = await Promise.allSettled([
      getNetworkStatus(), getBluetoothStatus(), getAudioStatus()]
      );
      if (network.status === 'fulfilled') this.status.network = network.value;
      if (bluetooth.status === 'fulfilled') this.status.bluetooth = bluetooth.value;
      if (audio.status === 'fulfilled') this.status.audio = audio.value;
      this.status.updatedAt = Date.now();
      this.refreshing = null;
      return this.status;
    })();
    return this.refreshing;
  }

  get() {
    return this.status;
  }

  start(intervalMs = 15000) {
    this.stop();
    this.refresh().catch(() => {});
    this.timer = setInterval(() => {this.refresh().catch(() => {});}, intervalMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

// ---------- Power / desktop ----------

function openWindowsSettings(target) {
  const allowed = {
    wifi: 'ms-settings:network-wifi',
    network: 'ms-settings:network-status',
    bluetooth: 'ms-settings:bluetooth',
    sound: 'ms-settings:sound',
    volume: 'ms-settings:apps-volume',
    display: 'ms-settings:display',
    apps: 'ms-settings:appsfeatures',
    about: 'ms-settings:about',
    gamebar: 'ms-settings:gaming-gamebar',
    startup: 'ms-settings:startupapps',
    power: 'ms-settings:powersleep'
  };
  const uri = allowed[target];
  if (!uri) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile('cmd.exe', ['/d', '/s', '/c', 'start', '', uri], { windowsHide: true, timeout: 8000 }, (err) => resolve(!err));
  });
}

function openDesktop() {
  try {
    const child = spawn('explorer.exe', [], { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

async function isExplorerRunning() {
  const res = await runFile('tasklist.exe', ['/FI', 'IMAGENAME eq explorer.exe', '/FO', 'CSV', '/NH'], { timeout: 6000, encoding: 'latin1' });
  return /explorer\.exe/i.test(res.stdout);
}

async function terminateExplorer({ attempts = 6, delayMs = 320, run = runFile, running: checkRunning } = {}) {
  const isRunning = typeof checkRunning === 'function' ? checkRunning : isExplorerRunning;
  let killed = 0;
  for (let i = 0; i < attempts; i += 1) {
    const running = await isRunning().catch(() => false);
    if (!running) return { ok: true, running: false, killed };
    // Kill only explorer.exe itself. Never pass /T here: when the launcher was started from the
    // desktop, its main process is a child of explorer.exe, so a tree kill would terminate the
    // launcher together with the desktop and leave the user with a black/gray screen.
    const res = await run('taskkill.exe', ['/F', '/IM', 'explorer.exe'], { timeout: 6000, encoding: 'latin1' });
    if (res && res.ok) killed += 1;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  const still = await isRunning().catch(() => false);
  return { ok: !still, running: still, killed };
}

async function ensureExplorer({ attempts = 24, delayMs = 300 } = {}) {
  if (await isExplorerRunning().catch(() => false)) return { ok: true, running: true, spawned: false };
  openDesktop();
  for (let i = 0; i < attempts; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (await isExplorerRunning().catch(() => false)) return { ok: true, running: true, spawned: true };
  }
  return { ok: false, running: false, spawned: true };
}

async function powerAction(action) {
  if (action === 'desktop') {
    openDesktop();
    return { ok: true };
  }
  if (action === 'lock') {
    const res = await runFile('rundll32.exe', ['user32.dll,LockWorkStation'], { timeout: 5000 });
    return { ok: res.ok };
  }
  if (action === 'shutdown' || action === 'restart') {
    const flag = action === 'shutdown' ? '/s' : '/r';
    execFile('shutdown.exe', [flag, '/t', '0'], { windowsHide: true }, () => {});
    return { ok: true };
  }
  if (action === 'sleep') {
    const script = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)`;
    const res = await runPowerShell(script, { timeout: 8000 });
    return { ok: res.ok };
  }
  return { ok: false, error: 'unknown-action' };
}

// ---------- Autostart / shell mode (Windows registry, current user) ----------

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const WINLOGON_KEY = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon';
const RUN_VALUE = 'XboxLauncher';

function reg(args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile('reg.exe', args, { windowsHide: true, timeout, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err ? err.message : null });
    });
  });
}

function parseRegStringValue(stdout, valueName) {
  const lines = String(stdout || '').split(/\r?\n/);
  for (const line of lines) {
    const re = new RegExp(`^\\s*${valueName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+REG_(?:EXPAND_)?SZ\\s+(.*)$`, 'i');
    const m = re.exec(line);
    if (m) return m[1].trim();
  }
  return null;
}

async function getAutostart() {
  const res = await reg(['query', RUN_KEY, '/v', RUN_VALUE]);
  if (!res.ok) return false;
  const value = parseRegStringValue(res.stdout, RUN_VALUE);
  return Boolean(value && /x-game|xgame|xboxlauncher|xpclauncher|electron/i.test(value));
}

async function setAutostart(enabled, exePath) {
  if (!exePath) return { ok: false, error: 'no-exe-path' };
  if (enabled) {
    const data = `"${exePath}"`;
    const res = await reg(['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', data, '/f']);
    return { ok: res.ok, error: res.error };
  }
  const res = await reg(['delete', RUN_KEY, '/v', RUN_VALUE, '/f']);
  return { ok: res.ok || /unable to find|не удается найти/i.test(res.stdout + res.stderr), error: null };
}

async function getShellSetting() {
  const res = await reg(['query', WINLOGON_KEY, '/v', 'Shell']);
  if (!res.ok) return 'explorer.exe';
  return parseRegStringValue(res.stdout, 'Shell') || 'explorer.exe';
}

async function setShellSetting(value) {
  const res = await reg(['add', WINLOGON_KEY, '/v', 'Shell', '/t', 'REG_SZ', '/d', value, '/f']);
  return { ok: res.ok, error: res.error };
}

function isOwnShellValue(shellValue, exePath) {
  if (!shellValue) return false;
  const lower = shellValue.toLowerCase();
  if (exePath && lower.includes(exePath.toLowerCase())) return true;
  return (lower.includes('x-game') || lower.includes('xboxlauncher') || lower.includes('xpclauncher')) && lower.includes('--shell');
}

async function getShellMode(dataDir, exePath) {
  const current = await getShellSetting();
  let backup = null;
  try {
    const f = path.join(dataDir, 'shell-backup.json');
    if (fs.existsSync(f)) backup = JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {/* ignore */}
  return {
    active: isOwnShellValue(current, exePath),
    currentShell: current,
    backup: backup ? backup.originalShell : null,
    available: true
  };
}

/**
 * Optional "console shell" mode: Winlogon starts the launcher instead of explorer.exe.
 * A backup of the previous shell is stored so the change is always reversible.
 */
async function setShellMode(enabled, { dataDir, exePath }) {
  const backupFile = path.join(dataDir, 'shell-backup.json');
  const current = await getShellSetting();
  if (enabled) {
    let backup = null;
    try {
      if (fs.existsSync(backupFile)) backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
    } catch {/* ignore */}
    if (!backup || isOwnShellValue(backup.originalShell, exePath)) {
      backup = { originalShell: isOwnShellValue(current, exePath) ? 'explorer.exe' : current, savedAt: new Date().toISOString(), exePath };
    } else if (isOwnShellValue(current, exePath)) {
      backup.exePath = exePath;
    }
    fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2), 'utf8');
    const newShell = `"${exePath}" --shell`;
    const res = await setShellSetting(newShell);
    return { ok: res.ok, active: res.ok, shell: newShell, originalShell: backup.originalShell, error: res.error };
  }
  let original = 'explorer.exe';
  try {
    if (fs.existsSync(backupFile)) {
      const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
      if (backup.originalShell && !isOwnShellValue(backup.originalShell, exePath)) original = backup.originalShell;
    }
  } catch {/* ignore */}
  const res = await setShellSetting(original || 'explorer.exe');
  return { ok: res.ok, active: false, shell: original, error: res.error };
}

// ---------- Game Bar guard (ms-gamingoverlay popup) ----------
//
// When the Game Bar app is missing or disabled, Windows may show
// "Get an app to open this 'ms-gamingoverlay' link" as soon as a game starts or the PS button is pressed.
// The launcher temporarily disables the Game Bar / background capture triggers for the current user,
// keeping a backup of the original values so they are always restored when the launcher exits.

const GAME_BAR_VALUES = [
{ key: 'HKCU\\Software\\Microsoft\\GameBar', name: 'UseNexusForGameBarEnabled' },
{ key: 'HKCU\\Software\\Microsoft\\GameBar', name: 'ShowStartupPanel' },
{ key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', name: 'AppCaptureEnabled' },
{ key: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_Enabled' }];


function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseRegDwordValue(stdout, valueName) {
  const re = new RegExp(`^\\s*${escapeRegExp(valueName)}\\s+REG_DWORD\\s+(0x[0-9a-f]+|\\d+)\\s*$`, 'i');
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = re.exec(line);
    if (m) {
      const raw = m[1];
      const n = raw.toLowerCase().startsWith('0x') ? parseInt(raw, 16) : parseInt(raw, 10);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

async function queryRegDword(key, name, regFn = reg) {
  const res = await regFn(['query', key, '/v', name]);
  if (!res.ok) return { exists: false, value: null };
  const value = parseRegDwordValue(res.stdout, name);
  if (value === null) return { exists: false, value: null };
  return { exists: true, value };
}

function gameBarBackupFile(dataDir) {
  return path.join(dataDir, 'gamebar-guard.json');
}

function readGameBarBackup(dataDir) {
  try {
    const file = gameBarBackupFile(dataDir);
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || !Array.isArray(raw.values)) return null;
    const valid = raw.values.every((v) => v && typeof v.key === 'string' && typeof v.name === 'string');
    return valid ? raw : null;
  } catch {
    return null;
  }
}

function regValueMissing(res) {
  return /unable to find|not find|не удается найти|не найден|cannot find/i.test(`${res.stdout || ''} ${res.stderr || ''}`);
}

async function applyGameBarGuard({ dataDir, enabled = true, regFn = reg } = {}) {
  if (!dataDir) return { ok: false, active: false, error: 'no-data-dir', errors: ['no-data-dir'] };
  if (!enabled) return restoreGameBarGuard({ dataDir, regFn });
  const file = gameBarBackupFile(dataDir);
  let backup = readGameBarBackup(dataDir);
  if (!backup) {
    const values = [];
    for (const item of GAME_BAR_VALUES) {
      const cur = await queryRegDword(item.key, item.name, regFn);
      values.push({ key: item.key, name: item.name, exists: cur.exists, value: cur.exists ? cur.value : null });
    }
    backup = { version: 1, savedAt: new Date().toISOString(), values };
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(backup, null, 2), 'utf8');
    } catch (err) {
      return { ok: false, active: false, error: `backup: ${err.message}`, errors: [err.message] };
    }
  }
  const errors = [];
  let applied = 0;
  for (const item of GAME_BAR_VALUES) {
    const res = await regFn(['add', item.key, '/v', item.name, '/t', 'REG_DWORD', '/d', '0', '/f']);
    if (res.ok) applied += 1;else
    errors.push(`${item.name}: ${res.error || (res.stderr || '').trim() || 'reg add failed'}`);
  }
  return { ok: errors.length === 0, active: true, applied, total: GAME_BAR_VALUES.length, backupFile: file, errors, error: errors[0] || null };
}

async function restoreGameBarGuard({ dataDir, regFn = reg } = {}) {
  if (!dataDir) return { ok: false, active: false, error: 'no-data-dir', errors: ['no-data-dir'] };
  const file = gameBarBackupFile(dataDir);
  const backup = readGameBarBackup(dataDir);
  if (!backup) return { ok: true, active: false, restored: 0, errors: [] };
  const errors = [];
  let restored = 0;
  for (const item of backup.values) {
    if (!item.exists) {
      const res = await regFn(['delete', item.key, '/v', item.name, '/f']);
      if (res.ok || regValueMissing(res)) restored += 1;else
      errors.push(`${item.name}: ${res.error || (res.stderr || '').trim() || 'reg delete failed'}`);
      continue;
    }
    if (typeof item.value !== 'number' || !Number.isFinite(item.value)) {
      errors.push(`${item.name}: invalid backup value`);
      continue;
    }
    const res = await regFn(['add', item.key, '/v', item.name, '/t', 'REG_DWORD', '/d', String(Math.trunc(item.value)), '/f']);
    if (res.ok) restored += 1;else
    errors.push(`${item.name}: ${res.error || (res.stderr || '').trim() || 'reg add failed'}`);
  }
  if (!errors.length) {
    try {fs.rmSync(file, { force: true });} catch {/* ignore */}
  }
  return { ok: errors.length === 0, active: errors.length > 0, restored, total: backup.values.length, backupFile: file, errors, error: errors[0] || null };
}

function getGameBarGuard(dataDir) {
  return {
    active: Boolean(dataDir && fs.existsSync(gameBarBackupFile(dataDir))),
    backupFile: dataDir ? gameBarBackupFile(dataDir) : null,
    values: GAME_BAR_VALUES.map((v) => `${v.key}\\${v.name}`)
  };
}

module.exports = {
  SystemMonitor,
  getNetworkStatus,
  getBluetoothStatus,
  getAudioStatus,
  openWindowsSettings,
  openDesktop,
  powerAction,
  isExplorerRunning,
  terminateExplorer,
  ensureExplorer,
  getAutostart,
  setAutostart,
  getShellMode,
  setShellMode,
  getShellSetting,
  applyGameBarGuard,
  restoreGameBarGuard,
  getGameBarGuard,
  parseRegDwordValue,
  GAME_BAR_VALUES
};