'use strict';

const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const { runPowerShell, runFile, parseJsonSafe, psLiteral } = require('./ps');

/** Processes that must never be touched by Game Mode, even in aggressive mode. */
const PROTECTED_NAMES = new Set([
  'system', 'system idle process', 'registry', 'memory compression', 'secure system',
  'smss.exe', 'csrss.exe', 'wininit.exe', 'services.exe', 'lsass.exe', 'winlogon.exe',
  'svchost.exe', 'dwm.exe', 'explorer.exe', 'fontdrvhost.exe', 'sihost.exe', 'ctfmon.exe',
  'taskhostw.exe', 'runtimebroker.exe', 'shellexperiencehost.exe', 'startmenuexperiencehost.exe',
  'searchhost.exe', 'searchapp.exe', 'textinputhost.exe', 'applicationframehost.exe',
  'lockapp.exe', 'spoolsv.exe', 'audiodg.exe', 'msmpeng.exe', 'nissrv.exe',
  'securityhealthservice.exe', 'securityhealthsystray.exe', 'mpdefendercoreservice.exe',
  'wmiprvse.exe', 'dllhost.exe', 'conhost.exe', 'openconsole.exe', 'taskmgr.exe',
  'backgroundtaskhost.exe', 'systemsettings.exe', 'comppkgsrv.exe', 'shellhost.exe',
  'powershell.exe', 'pwsh.exe', 'ds4bridge.exe', 'registry', 'winlogon.exe',
  'audiosrv.exe', 'audioendpointbuilder.exe', 'wlansvc.exe', 'bthserv.exe',
  'windowsterminal.exe', 'wt.exe',
]);

/** Known non-essential desktop apps closed in "safe" mode. */
const SAFE_KILL_LIST = new Set([
  // browsers
  'chrome.exe', 'msedge.exe', 'firefox.exe', 'opera.exe', 'opera_gx.exe', 'brave.exe',
  'yandex.exe', 'browser.exe', 'vivaldi.exe', 'arc.exe',
  // messengers & calls
  'telegram.exe', 'discord.exe', 'discordptb.exe', 'discordcanary.exe', 'slack.exe',
  'whatsapp.exe', 'viber.exe', 'skype.exe', 'teams.exe', 'ms-teams.exe', 'zoom.exe',
  'element.exe', 'signal.exe', 'messenger.exe',
  // media
  'spotify.exe', 'itunes.exe', 'vlc.exe', 'potplayermini.exe', 'potplayermini64.exe',
  'aimp.exe', 'music.ui.exe', 'video.ui.exe', 'applemusic.exe', 'deezer.exe',
  // third-party game launchers
  'steam.exe', 'steamwebhelper.exe', 'epicgameslauncher.exe', 'epicwebhelper.exe',
  'epiccefsubprocess.exe', 'galaxyclient.exe', 'galaxyclienthelper.exe', 'galaxycefsubprocess.exe',
  'battle.net.exe', 'agent.exe', 'ubisoftconnect.exe', 'upc.exe', 'origin.exe', 'eadesktop.exe',
  'ea.exe', 'rockstargameslauncher.exe', 'socialclubhelper.exe', 'riotclientux.exe',
  // overlays and background bloat
  'onedrive.exe', 'dropbox.exe', 'googledrivefs.exe', 'megasync.exe', 'adobearm.exe',
  'creative cloud.exe', 'ccxprocess.exe', 'ccxstarter.exe', 'razerappengine.exe',
  'icue.exe', 'lghub.exe', 'logioptionsplus.exe', 'overwolf.exe', 'overwolfwebhelper.exe',
  'gamebar.exe', 'gamebarftserver.exe', 'xboxgamebar.exe', 'xboxgamebarwidgets.exe',
  'widgetservice.exe', 'widgets.exe', 'copilot.exe', 'phoneexperiencehost.exe',
  'yourphone.exe', 'cortana.exe', 'wallpaper32.exe', 'wallpaper64.exe', 'rainmeter.exe',
  'translucenttb.exe', 'anydesk.exe', 'teamviewer.exe', 'rustdesk.exe', 'qbittorrent.exe',
  // NVIDIA Overlay / NVIDIA Share are kept: Quick Resume records the game through them.
  'utorrent.exe', 'obs64.exe', 'obs32.exe',
]);

const LAUNCHER_POLICIES = {
  epic: {
    title: 'Epic Games Launcher',
    main: ['EpicGamesLauncher.exe'],
    helpers: ['EpicWebHelper.exe', 'EpicCEFSubprocess.exe'],
    pathHints: ['epic games\\launcher'],
  },
  steam: {
    title: 'Steam',
    main: ['steam.exe'],
    helpers: ['steamwebhelper.exe'],
    pathHints: ['\\steam\\'],
  },
  gog: {
    title: 'GOG Galaxy',
    main: ['GalaxyClient.exe'],
    helpers: ['GalaxyClientHelper.exe', 'GalaxyCEFSubprocess.exe'],
    pathHints: ['gog galaxy', 'gog.com'],
  },
};

const VENDOR_KEEP_PREFIXES = [
  'rtk', 'realtek', 'nahimic', 'waves', 'dolby', 'dts', 'audeze', 'steelseries',
  'wlan', 'wifi', 'wireless', 'bluetooth', 'bt', 'bth', 'intel', 'killer', 'smartbyte',
  'airbattery', 'dualsense', 'vigem', 'hid', 'audio', 'sound', 'synaptics', 'elan',
  // NVIDIA App / GeForce Experience overlay: screen recording from Quick Resume.
  'nvidia', 'nvcontainer',
  // VPN / proxy clients are kept so that the internet connection never drops in Game Mode.
  'happ', 'clash', 'v2ray', 'wireguard', 'openvpn', 'nordvpn', 'protonvpn', 'expressvpn',
  'surfshark', 'tailscale', 'zerotier', 'cloudflare', 'warp', 'outline', 'adguard',
  'mullvad', 'shadowsocks', 'nekoray', 'hidemy', 'amnezia', 'planeta', 'windscribe',
];

function normName(name) {
  const n = String(name || '').trim().toLowerCase();
  return n.endsWith('.exe') ? n : `${n}.exe`;
}

function withExe(name) {
  const n = String(name || '').trim().toLowerCase();
  return n.endsWith('.exe') ? n : `${n}.exe`;
}

function toProcess(raw) {
  if (!raw) return null;
  const pid = Number(raw.ProcessId);
  if (!Number.isFinite(pid)) return null;
  return {
    pid,
    ppid: Number(raw.ParentProcessId) || 0,
    name: String(raw.Name || ''),
    exePath: raw.ExecutablePath ? String(raw.ExecutablePath) : '',
    cmd: raw.CommandLine ? String(raw.CommandLine) : '',
    memoryBytes: Number(raw.WorkingSetSize) || 0,
    sessionId: Number(raw.SessionId) || 0,
  };
}

async function listProcesses({ timeout = 20000 } = {}) {
  const script = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine,WorkingSetSize,SessionId | ConvertTo-Json -Compress -Depth 1';
  const res = await runPowerShell(script, { timeout });
  if (!res.ok) return [];
  const parsed = parseJsonSafe(res.stdout, []);
  const arr = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  return arr.map(toProcess).filter(Boolean);
}

/** Faster name/pid/session listing via tasklist. */
async function listProcessNames() {
  const res = await runFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 10000, encoding: 'latin1' });
  if (!res.ok) return [];
  const out = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    const m = /^"([^"]+)","(\d+)","([^"]*)","(\d+)","([^"]*)"/.exec(line.trim());
    if (!m) continue;
    out.push({ name: m[1], pid: Number(m[2]), session: m[3], sessionId: Number(m[4]) || 0, memory: m[5] });
  }
  return out;
}

async function getPidsByNames(names) {
  const wanted = new Set(names.map(normName));
  const list = await listProcessNames();
  return list.filter((p) => wanted.has(normName(p.name)) && p.sessionId > 0).map((p) => p.pid);
}

async function isProcessRunning(name) {
  const pids = await getPidsByNames([name]);
  return pids.length > 0;
}

async function killPids(pids, { tree = true, timeout = 8000 } = {}) {
  const unique = [...new Set(pids.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== process.pid))];
  const results = [];
  const chunkSize = 6;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const settled = await Promise.allSettled(
      chunk.map((pid) => {
        const args = ['/F', ...(tree ? ['/T'] : []), '/PID', String(pid)];
        return new Promise((resolve) => {
          execFile('taskkill.exe', args, { timeout, windowsHide: true }, (err) => resolve(!err));
        });
      })
    );
    results.push(...settled.map((s) => s.status === 'fulfilled' && s.value));
  }
  return results.filter(Boolean).length;
}

function isVendorProtected(name) {
  const n = normName(name);
  return VENDOR_KEEP_PREFIXES.some((prefix) => n.startsWith(prefix));
}

function buildAncestorSet(ownPids, snapshot) {
  const byPid = new Map(snapshot.map((p) => [p.pid, p]));
  const protect = new Set();
  const stack = ownPids.map(Number).filter(Boolean);
  while (stack.length) {
    const pid = stack.pop();
    if (!pid || protect.has(pid)) continue;
    protect.add(pid);
    const proc = byPid.get(pid);
    if (proc && proc.ppid) stack.push(proc.ppid);
  }
  return protect;
}

/**
 * Closes unnecessary user applications according to the selected mode.
 * Never touches session 0 services, protected OS processes, launcher ancestors,
 * own Electron processes or audio/network/Bluetooth related helpers.
 */
async function runCleanup(options = {}) {
  const {
    mode = 'safe',
    extraKillList = [],
    reason = 'manual',
    ownPids = [],
    extraProtectedNames = [],
    dryRun = false,
    timeout = 20000,
  } = options;
  if (mode === 'off') {
    return { mode, reason, closed: [], attempted: [], failed: 0, freedMb: 0, tookMs: 0, at: Date.now() };
  }
  const startedAt = Date.now();
  const snapshot = await listProcesses({ timeout });
  if (!snapshot.length) {
    return { mode, reason, closed: [], attempted: [], failed: 0, freedMb: 0, tookMs: Date.now() - startedAt, at: Date.now(), error: 'process-list-unavailable' };
  }
  const ancestors = buildAncestorSet([process.pid, process.ppid, ...ownPids], snapshot);
  const ownExe = process.execPath ? path.resolve(process.execPath).toLowerCase() : '';
  const extraProtected = new Set(extraProtectedNames.map(normName));
  const extraKill = new Set(extraKillList.map(withExe));

  const candidates = [];
  for (const p of snapshot) {
    if (!p.sessionId || p.sessionId === 0) continue;
    if (ancestors.has(p.pid)) continue;
    if (p.pid === process.pid) continue;
    const n = normName(p.name);
    if (!n || PROTECTED_NAMES.has(n) || extraProtected.has(n)) continue;
    if (ownExe && p.exePath && path.resolve(p.exePath).toLowerCase() === ownExe) continue;
    if (p.exePath && ownExe && p.exePath.toLowerCase().startsWith(path.dirname(ownExe) + path.sep) && /x-game|xgame|xboxlauncher|xpclauncher/i.test(path.basename(ownExe))) continue;
    if (p.cmd && /--type=(renderer|gpu-process|utility|zygote)/.test(p.cmd) && p.exePath && path.resolve(p.exePath).toLowerCase() === ownExe) continue;

    if (mode === 'safe') {
      if (!SAFE_KILL_LIST.has(n) && !extraKill.has(n)) continue;
    } else if (mode === 'aggressive') {
      if (isVendorProtected(n)) continue;
      // In aggressive mode keep Windows shell/input UI and audio/network helpers.
      if (n.startsWith('startmenu') || n.startsWith('shellexperience') || n.startsWith('search')) continue;
    }
    candidates.push(p);
  }

  if (dryRun) {
    return {
      mode, reason, dryRun: true,
      closed: candidates.map((c) => ({ pid: c.pid, name: c.name, memoryMb: Math.round(c.memoryBytes / 1048576) })),
      attempted: candidates.length, failed: 0,
      freedMb: Math.round(candidates.reduce((s, c) => s + c.memoryBytes, 0) / 1048576),
      tookMs: Date.now() - startedAt, at: Date.now(),
    };
  }

  const results = await Promise.allSettled(candidates.map((c) => new Promise((resolve) => {
    execFile('taskkill.exe', ['/F', '/T', '/PID', String(c.pid)], { timeout: 8000, windowsHide: true }, (err) => resolve(!err));
  })));
  const closed = [];
  let failed = 0;
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value) {
      const c = candidates[i];
      closed.push({ pid: c.pid, name: c.name, memoryMb: Math.round(c.memoryBytes / 1048576) });
    } else {
      failed += 1;
    }
  });
  return {
    mode, reason, closed, attempted: candidates.length, failed,
    freedMb: closed.reduce((s, c) => s + c.memoryMb, 0),
    tookMs: Date.now() - startedAt, at: Date.now(),
  };
}

function launcherNames(keys = Object.keys(LAUNCHER_POLICIES), includeHelpers = true) {
  const names = [];
  for (const key of keys) {
    const pol = LAUNCHER_POLICIES[key];
    if (!pol) continue;
    names.push(...pol.main);
    if (includeHelpers) names.push(...pol.helpers);
  }
  return [...new Set(names)];
}

async function closeGameLaunchers(keys = Object.keys(LAUNCHER_POLICIES)) {
  const names = launcherNames(keys, true);
  const pids = await getPidsByNames(names);
  const killed = await killPids(pids, { tree: true });
  return { names, found: pids.length, killed };
}

// ----- Native helpers through Windows PowerShell -----

const NATIVE_PROCS_CS = `
using System;
using System.Runtime.InteropServices;
public static class NativeProcs {
  [DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr handle);
  [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
}
`;

async function suspendPids(pids) {
  const ids = [...new Set(pids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return [];
  const script = `
Add-Type -TypeDefinition @'
${NATIVE_PROCS_CS}
'@
$done = @()
foreach($id in @(${ids.join(',')})) {
  $h = [NativeProcs]::OpenProcess(0x0800, $false, [int]$id)
  if($h -ne [IntPtr]::Zero) {
    $r = [NativeProcs]::NtSuspendProcess($h)
    [NativeProcs]::CloseHandle($h) | Out-Null
    if($r -eq 0) { $done += $id }
  }
}
$done -join ','
`;
  const res = await runPowerShell(script, { timeout: 12000 });
  if (!res.ok) return [];
  return res.stdout.trim().split(',').map((s) => Number(s.trim())).filter(Boolean);
}

async function resumePids(pids) {
  const ids = [...new Set(pids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return [];
  const script = `
Add-Type -TypeDefinition @'
${NATIVE_PROCS_CS}
'@
$done = @()
foreach($id in @(${ids.join(',')})) {
  $h = [NativeProcs]::OpenProcess(0x0800, $false, [int]$id)
  if($h -ne [IntPtr]::Zero) {
    $r = [NativeProcs]::NtResumeProcess($h)
    [NativeProcs]::CloseHandle($h) | Out-Null
    if($r -eq 0) { $done += $id }
  }
}
$done -join ','
`;
  const res = await runPowerShell(script, { timeout: 12000 });
  if (!res.ok) return [];
  return res.stdout.trim().split(',').map((s) => Number(s.trim())).filter(Boolean);
}

/** Locates the tiny compiled window minimizer (dev tree or packaged resources/bin). */
function resolveWinHelper() {
  const candidates = [
    process.env.XBOX_WIN_HELPER || '',
    typeof process.resourcesPath === 'string' ? path.join(process.resourcesPath, 'bin', 'WindowMinimizer.exe') : '',
    path.join(__dirname, '..', '..', 'resources', 'bin', 'WindowMinimizer.exe'),
  ].filter(Boolean);
  return candidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  }) || '';
}

async function runWinHelper(args, timeout = 6000) {
  const helper = resolveWinHelper();
  if (!helper) return null;
  const res = await runFile(helper, args, { timeout });
  if (!res.ok) return null;
  const data = parseJsonSafe(res.stdout, null);
  return data && data.ok === true ? data : null;
}

/** Minimizes every top-level window of the listed processes (fast compiled helper, PowerShell fallback). */
async function minimizeProcessWindows(names, { excludePids = [] } = {}) {
  const list = [...new Set((names || []).map(withExe).filter(Boolean))];
  if (!list.length) return false;
  const pids = [...new Set((excludePids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const args = ['minimize', '--names', list.join(';')];
  if (pids.length) args.push('--exclude-pids', pids.join(','));
  const viaHelper = await runWinHelper(args);
  if (viaHelper) return true;

  const listPs = list.map((n) => `'${n.replace(/'/g, '')}'`).join(',');
  const script = `
Add-Type -TypeDefinition @'
${NATIVE_PROCS_CS}
'@
$names = @(${listPs})
Get-Process -ErrorAction SilentlyContinue | Where-Object { $names -contains ($_.ProcessName + '.exe') -and $_.MainWindowHandle -ne 0 } | ForEach-Object {
  [NativeProcs]::ShowWindowAsync($_.MainWindowHandle, 6) | Out-Null
}
`;
  const res = await runPowerShell(script, { timeout: 12000 });
  return res.ok;
}

/**
 * Minimizes every visible titled top-level window except:
 *  - protected Windows services/shell/our own launcher processes and the caller's game,
 *  - excluded process names, PIDs and executable paths (install folders).
 * Used when a game is being launched/running so no launcher/DS4Windows/other aux window covers it.
 */
async function minimizeOtherWindows({ excludeNames = [], excludePids = [], excludePaths = [] } = {}) {
  const names = [...new Set([
    ...PROTECTED_NAMES,
    'x-game.exe', 'xboxlauncher.exe', 'ds4bridge.exe', 'windowminimizer.exe', 'xpcmusic.exe',
    ...excludeNames.map(withExe),
  ])].filter(Boolean);
  const pids = [...new Set([
    process.pid,
    Number(process.ppid) || 0,
    ...excludePids.map(Number),
  ].filter((n) => Number.isInteger(n) && n > 0))];
  const paths = [...new Set([
    process.execPath ? path.dirname(process.execPath) : '',
    ...excludePaths,
  ].filter(Boolean).map((p) => path.resolve(String(p))))];

  const data = await runWinHelper([
    'minimize',
    '--exclude-names', names.join(';'),
    '--exclude-pids', pids.join(','),
    '--exclude-paths', paths.join(';'),
  ], 8000);
  if (data) {
    return { ok: true, minimized: Number(data.minimized) || 0, windows: Array.isArray(data.windows) ? data.windows : [], helper: true };
  }
  // Fallback without the compiled helper: minimize the known game-adjacent windows explicitly.
  const fallbackNames = [
    'DS4Windows.exe', 'EpicGamesLauncher.exe', 'EpicWebHelper.exe', 'EpicCEFSubprocess.exe',
    'steam.exe', 'steamwebhelper.exe', 'GalaxyClient.exe', 'FortniteBootstrapper.exe', 'FortniteLauncher.exe',
  ];
  const ok = await minimizeProcessWindows(fallbackNames, { excludePids: pids });
  return { ok, minimized: 0, windows: [], helper: false };
}

function targetArgs({ pids = [], names = [] } = {}) {
  const args = [];
  const pidList = [...new Set((pids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const nameList = [...new Set((names || []).map(withExe).filter(Boolean))];
  if (pidList.length) args.push('--pids', pidList.join(','));
  if (nameList.length) args.push('--names', nameList.join(';'));
  return args;
}

/**
 * Real top-level windows of the game (visible, not cloaked, at least minSize px; minimized ones included).
 * Returns { ok, count, foregroundPid, windows } or null when the helper is unavailable.
 */
async function probeGameWindows({ pids = [], names = [], minSize = 200 } = {}) {
  const args = targetArgs({ pids, names });
  if (!args.length) return { ok: true, count: 0, foregroundPid: 0, windows: [] };
  const data = await runWinHelper(['probe', ...args, '--min-size', String(minSize)], 5000);
  if (!data) return null;
  return {
    ok: true,
    count: Number(data.count) || 0,
    foregroundPid: Number(data.foregroundPid) || 0,
    windows: Array.isArray(data.windows) ? data.windows : [],
  };
}

/** Minimizes the game's windows (PS button: game -> launcher Home). */
async function hideGameWindows({ pids = [], names = [] } = {}) {
  const args = targetArgs({ pids, names });
  if (!args.length) return { ok: false, hidden: 0 };
  const data = await runWinHelper(['hide', ...args], 5000);
  if (data) return { ok: true, hidden: Number(data.hidden) || 0, count: Number(data.count) || 0 };
  if (names && names.length) {
    const ok = await minimizeProcessWindows(names);
    return { ok, hidden: 0, count: 0, fallback: true };
  }
  return { ok: false, hidden: 0 };
}

/** Restores and activates the game's main window (works around the Windows foreground lock). */
async function focusGameWindow({ pids = [], names = [] } = {}) {
  const args = targetArgs({ pids, names });
  if (!args.length) return { ok: false, focused: false };
  const data = await runWinHelper(['focus', ...args], 6000);
  if (data) return { ok: true, focused: Boolean(data.focused), pid: Number(data.pid) || 0 };
  if (names && names.length) {
    const focused = await focusProcessWindowPs(names);
    return { ok: focused, focused, fallback: true };
  }
  return { ok: false, focused: false };
}

/** { pid, name, title } of the current foreground window, or null. */
async function getForegroundWindow() {
  const data = await runWinHelper(['foreground'], 3000);
  if (!data) return null;
  return { pid: Number(data.pid) || 0, name: String(data.name || ''), title: String(data.title || ''), hwnd: Number(data.hwnd) || 0 };
}

async function focusProcessWindow(names) {
  const res = await focusGameWindow({ names }).catch(() => null);
  if (res && res.ok && !res.fallback) return res.focused;
  if (res && res.fallback) return res.focused;
  return focusProcessWindowPs(names);
}

async function focusProcessWindowPs(names) {
  const list = names.map((n) => `'${withExe(n).replace(/'/g, '')}'`).join(',');
  const script = `
Add-Type -TypeDefinition @'
${NATIVE_PROCS_CS}
'@
$names = @(${list})
$p = Get-Process -ErrorAction SilentlyContinue | Where-Object { $names -contains ($_.ProcessName + '.exe') -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if($p) {
  [NativeProcs]::ShowWindowAsync($p.MainWindowHandle, 9) | Out-Null
  [NativeProcs]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  'focused'
}
`;
  const res = await runPowerShell(script, { timeout: 8000 });
  return res.ok && res.stdout.includes('focused');
}

async function getPidsByPathPrefix(prefix) {
  if (!prefix) return [];
  const esc = psLiteral(prefix);
  const script = `
$prefix = ${esc}
Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase) } | Select-Object -ExpandProperty ProcessId | ConvertTo-Json -Compress
`;
  const res = await runPowerShell(script, { timeout: 12000 });
  if (!res.ok) return [];
  const parsed = parseJsonSafe(res.stdout, []);
  if (Array.isArray(parsed)) return parsed.map(Number).filter(Boolean);
  const n = Number(parsed);
  return Number.isFinite(n) && n > 0 ? [n] : [];
}

module.exports = {
  PROTECTED_NAMES,
  SAFE_KILL_LIST,
  LAUNCHER_POLICIES,
  normName,
  withExe,
  listProcesses,
  listProcessNames,
  getPidsByNames,
  isProcessRunning,
  killPids,
  runCleanup,
  closeGameLaunchers,
  launcherNames,
  suspendPids,
  resumePids,
  minimizeProcessWindows,
  minimizeOtherWindows,
  resolveWinHelper,
  focusProcessWindow,
  probeGameWindows,
  hideGameWindows,
  focusGameWindow,
  getForegroundWindow,
  getPidsByPathPrefix,
};
