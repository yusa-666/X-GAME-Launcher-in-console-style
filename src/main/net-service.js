'use strict';

/*
 * Wi-Fi and Bluetooth service for the launcher's own menus (they must work even when
 * explorer.exe / the Windows desktop is replaced by the shell mode).
 *
 * Wi-Fi uses netsh (OEM-coded output is decoded as cp866) and WinRT Radio for the radio switch.
 * Bluetooth uses WinRT Radio + BluetoothDevice / DeviceInformation and, when RFCOMM alone does not
 * bring a classic device up, BluetoothSetServiceState from bthprops.cpl (same API Windows uses
 * for audio services).
 *
 * With XBOX_SYSTEM_TWEAKS_OFF=1 every mutating call is simulated and never touches the real
 * Wi-Fi/Bluetooth state; read-only functions are still safe to call in tests.
 */const { T } = require("./i18n");

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runPowerShell } = require('./ps');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tweaksOff = () => process.env.XBOX_SYSTEM_TWEAKS_OFF === '1';

// ---------- OEM decoding & netsh helpers ----------

function decodeOem(buffer) {
  try {
    return new TextDecoder('ibm866').decode(buffer);
  } catch {
    return Buffer.from(buffer).toString('utf8');
  }
}

function runNetsh(args, timeout = 12000) {
  return new Promise((resolve) => {
    execFile('netsh.exe', args, { encoding: 'buffer', timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = stdout ? decodeOem(stdout) : '';
      const errText = stderr ? decodeOem(stderr) : '';
      resolve({
        ok: !err,
        code: err && typeof err.code === 'number' ? err.code : 0,
        text: `${out}\n${errText}`.trim(),
        stdout: out,
        stderr: errText,
        error: err ? err.killed ? 'timeout' : err.message : null
      });
    });
  });
}

function firstUsefulLine(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
}

function netshError(res, fallback) {
  if (!res) return fallback;
  let detail = '';
  if (res.killed || res.error === 'timeout') detail = T("netsh не ответил вовремя");else
  {
    const lines = String(res.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // Prefer explanatory lines, skip plain echo of the command.
    detail = lines.find((l) => /error|failed|not|cannot|unable|ошибк|не удалось|не найден|отказ/i.test(l)) || lines[0] || '';
  }
  return detail ? `${fallback}: ${detail}` : fallback;
}

// ---------- Pure parsers / builders (exported for tests) ----------

function parseWlanInterfaces(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/g, '');
    let m = /^\s*(?:Name|Имя)\s*:\s*(.+?)\s*$/i.exec(line);
    if (m) {
      if (cur) out.push(cur);
      cur = { name: m[1], description: '', state: '', connected: false, ssid: '', signal: null, guid: '', mac: '', band: '', radioType: '', channel: null };
      continue;
    }
    if (!cur) continue;
    if (m = /^\s*(?:Description|Описание)\s*:\s*(.+)$/i.exec(line)) cur.description = m[1].trim();else
    if (m = /^\s*(?:State|Состояние)\s*:\s*(.+)$/i.exec(line)) {
      cur.state = m[1].trim();
      cur.connected = /connected|подключ/i.test(cur.state) && !/disconnected|отключ/i.test(cur.state);
    } else if (m = /^\s*SSID\s*:\s*(.+)$/i.exec(line)) cur.ssid = m[1].trim();else
    if (m = /^\s*(?:Signal|Сигнал)\s*:\s*(\d+)\s*%/i.exec(line)) cur.signal = Number(m[1]);else
    if (m = /^\s*GUID\s*:\s*(.+)$/i.exec(line)) cur.guid = m[1].trim();else
    if (m = /^\s*(?:Physical address|Физический адрес)\s*:\s*(.+)$/i.exec(line)) cur.mac = m[1].trim();else
    if (m = /^\s*(?:Band|Диапазон)\s*:\s*(.+)$/i.exec(line)) cur.band = m[1].trim();else
    if (m = /^\s*(?:Radio type|Тип радиомодуля)\s*:\s*(.+)$/i.exec(line)) cur.radioType = m[1].trim();else
    if (m = /^\s*(?:Channel|Канал)\s*:\s*(\d+)/i.exec(line)) cur.channel = Number(m[1]);
  }
  if (cur) out.push(cur);
  return out.filter((x) => x.name);
}

function classifyWifiSecurity(auth, encryption) {
  const a = String(auth || '').trim();
  const e = String(encryption || '').trim();
  const both = `${a} ${e}`.toLowerCase();
  if (/enterprise|802\.1x|eap|корпоратив/i.test(both)) return 'enterprise';
  if (/wep/i.test(both)) return 'wep';
  if (/open|открыт/i.test(a)) {
    if (!e || /none|нет|без|отсутств/i.test(e)) return 'open';
  }
  return 'personal';
}

function parseWlanNetworks(text) {
  const nets = [];
  let cur = null;
  let bssid = null;
  const finish = (n) => {
    if (!n) return;
    const usable = (n.bssids || []).filter((b) => b && b.ssid);
    let best = null;
    for (const b of usable) {
      if (!best || (b.signal || 0) > (best.signal || 0)) best = b;
    }
    const signal = best && typeof best.signal === 'number' ? best.signal : typeof n.signal === 'number' ? n.signal : 0;
    const pick = (key, alt) => best && best[key] || n[key] || alt || '';
    const out = {
      ssid: n.ssid,
      signal: Math.max(0, Math.min(100, Math.round(signal))),
      band: pick('band'),
      radio: pick('radio'),
      channel: best && best.channel ? best.channel : n.channel || null,
      auth: n.auth || '',
      encryption: n.encryption || '',
      security: classifyWifiSecurity(n.auth, n.encryption),
      known: false,
      connected: false
    };
    if (!out.ssid) return;
    const existing = nets.find((x) => x.ssid === out.ssid);
    if (!existing) nets.push(out);else
    if (out.signal > existing.signal) Object.assign(existing, out);
  };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/g, '');
    let m = /^\s*SSID\s+(\d+)\s*:\s*(.*?)\s*$/i.exec(line);
    if (m) {
      finish(cur);
      cur = { ssid: m[2].trim(), signal: null, band: '', radio: '', channel: null, auth: '', encryption: '', bssids: [] };
      bssid = null;
      continue;
    }
    if (!cur) continue;
    if (m = /^\s*BSSID\s+(\d+)\s*:\s*(.+?)\s*$/i.exec(line)) {
      bssid = { ssid: cur.ssid, bssid: m[2].trim(), signal: null, band: '', radio: '', channel: null };
      cur.bssids.push(bssid);
      continue;
    }
    if (m = /^\s*(?:Authentication|Проверка подлинности)\s*:\s*(.+?)\s*$/i.exec(line)) {
      if (!cur.auth) cur.auth = m[1].trim();
      continue;
    }
    if (m = /^\s*(?:Encryption|Шифрование)\s*:\s*(.+?)\s*$/i.exec(line)) {
      if (!cur.encryption) cur.encryption = m[1].trim();
      continue;
    }
    if (m = /^\s*(?:Signal|Сигнал)\s*:\s*(\d+)\s*%/i.exec(line)) {
      const val = Number(m[1]);
      if (bssid) bssid.signal = val;else
      cur.signal = val;
      continue;
    }
    if (m = /^\s*(?:Band|Диапазон)\s*:\s*(.+?)\s*$/i.exec(line)) {
      if (bssid) bssid.band = m[1].trim();else cur.band = m[1].trim();
      continue;
    }
    if (m = /^\s*(?:Radio type|Тип радиомодуля)\s*:\s*(.+?)\s*$/i.exec(line)) {
      if (bssid) bssid.radio = m[1].trim();else cur.radio = m[1].trim();
      continue;
    }
    if (m = /^\s*(?:Channel|Канал)\s*:\s*(\d+)/i.exec(line)) {
      const val = Number(m[1]);
      if (bssid) bssid.channel = val;else cur.channel = val;
    }
  }
  finish(cur);
  nets.sort((a, b) => b.signal - a.signal || a.ssid.localeCompare(b.ssid));
  return nets;
}

function parseWlanProfiles(text) {
  const out = [];
  let inUser = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/g, '');
    if (/^\s*(?:User profiles|Профили пользователя|Профили пользователей)\s*$/i.test(line)) {inUser = true;continue;}
    if (/^\s*(?:Group policy profiles|Профили групповой политики)/i.test(line)) {inUser = false;continue;}
    if (!inUser) continue;
    if (/^\s*-+\s*$/.test(line)) continue;
    const m = /^\s*[^:]+:\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const name = m[1];
    if (!name || /^<none>$/i.test(name)) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

function xmlEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function wifiAuthMode(network) {
  const auth = String(network && network.auth || '').toLowerCase();
  const sec = network && network.security || 'personal';
  if (sec === 'open') return { authentication: 'open', encryption: 'none', key: false };
  if (/wpa3/.test(auth) && !/wpa2/.test(auth)) return { authentication: 'WPA3SAE', encryption: 'AES', key: true };
  if (/wpa2|wpa3/.test(auth)) return { authentication: 'WPA2PSK', encryption: 'AES', key: true };
  if (/wpa/.test(auth)) return { authentication: 'WPAPSK', encryption: 'TKIP', key: true };
  return { authentication: 'WPA2PSK', encryption: 'AES', key: true };
}

/** Builds a Windows WLAN profile XML (the same format netsh wlan add profile accepts). */
function buildWifiProfileXml(network, password = '') {
  const ssid = String(network && network.ssid || '');
  const mode = wifiAuthMode(network);
  const shared = mode.key ?
  `\n          <sharedKey>\n            <keyType>passPhrase</keyType>\n            <protected>false</protected>\n            <keyMaterial>${xmlEsc(password)}</keyMaterial>\n          </sharedKey>` :
  '';
  return `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${xmlEsc(ssid)}</name>
  <SSIDConfig>
    <SSID>
      <name>${xmlEsc(ssid)}</name>
    </SSID>
  </SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM>
    <security>
      <authEncryption>
        <authentication>${mode.authentication}</authentication>
        <encryption>${mode.encryption}</encryption>
        <useOneX>false</useOneX>
      </authEncryption>${shared}
    </security>
  </MSM>
</WLANProfile>
`;
}

function validateSsid(ssid) {
  if (!ssid || typeof ssid !== 'string') return T("Не указано имя сети");
  if (/[\x00-\x1f"]/.test(ssid)) return T("Имя сети содержит недопустимые символы");
  if (Buffer.byteLength(ssid, 'utf8') > 128) return T("Слишком длинное имя сети");
  return '';
}

function validateWifiPassword(password) {
  const p = String(password == null ? '' : password);
  if (!p) return T("Введите пароль сети");
  if (p.length > 128) return T("Слишком длинный пароль");
  if (/[^\x20-\x7e]/.test(p)) return T("Пароль Wi-Fi должен состоять из латинских букв, цифр и символов ASCII");
  if (p.length === 64 && /^[0-9a-fA-F]{64}$/.test(p)) return '';
  if (p.length >= 8 && p.length <= 63) return '';
  return T("Пароль WPA/WPA2/WPA3 должен содержать от 8 до 63 символов (или 64 шестнадцатеричных символа)");
}

// ---------- WinRT helpers ----------

const WINRT_PRELUDE = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Devices.Radios.Radio,Windows.Devices.Radios,ContentType=WindowsRuntime]
$null = [Windows.Devices.Radios.RadioState,Windows.Devices.Radios,ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($WinRtTask, $ResultType) {
  try {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
  } catch { $null }
}
`;

function parsePsJson(stdout) {
  const lines = String(stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (!lines[i].startsWith('{')) continue;
    try {return JSON.parse(lines[i]);} catch {/* try previous line */}
  }
  return null;
}

function normRadio(value) {
  const l = String(value || '').trim().toLowerCase();
  if (l === 'on') return 'on';
  if (l === 'off') return 'off';
  if (l === 'disabled') return 'disabled';
  return 'unknown';
}

const RADIO_GET_PS = `${WINRT_PRELUDE}
$kind = '__KIND__'
$state = 'unknown'
$radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
if ($radios) {
  foreach ($r in $radios) {
    if ($r.Kind.ToString() -eq $kind) { $state = $r.State.ToString(); break }
  }
}
Write-Output $state
`;

const RADIO_SET_PS = T`${WINRT_PRELUDE}
$null = [Windows.Devices.Radios.RadioAccessStatus,Windows.Devices.Radios,ContentType=WindowsRuntime]
$kind = '__KIND__'
$wantOn = __ON__
function Out-R($o) { $o | ConvertTo-Json -Compress }
try {
  $access = Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
  if (-not $access) { $access = 'Denied' }
  $radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
  $target = $null
  if ($radios) {
    foreach ($r in $radios) { if ($r.Kind.ToString() -eq $kind) { $target = $r; break } }
  }
  if (-not $target) { Out-R (@{ ok = $false; error = 'Радиомодуль не найден'; code = 'NOT_FOUND' }); exit 0 }
  if ($access.ToString() -ne 'Allowed') { Out-R (@{ ok = $false; error = ('Нет доступа к радиомодулю: ' + $access); code = 'DENIED' }); exit 0 }
  $want = [Windows.Devices.Radios.RadioState]::Off
  if ($wantOn) { $want = [Windows.Devices.Radios.RadioState]::On }
  # Radio.State is read-only: the radio must be switched through SetStateAsync().
  $setRes = $null
  try { $setRes = Await ($target.SetStateAsync($want)) ([Windows.Devices.Radios.RadioAccessStatus]) } catch { Out-R (@{ ok = $false; error = $_.Exception.Message; code = 'SET_FAILED' }); exit 0 }
  if (-not $setRes) { Out-R (@{ ok = $false; error = 'Windows не ответила на запрос переключения радиомодуля'; code = 'SET_FAILED' }); exit 0 }
  if ($setRes.ToString() -ne 'Allowed') { Out-R (@{ ok = $false; error = ('Windows запретила переключение радиомодуля: ' + $setRes); code = 'DENIED' }); exit 0 }
  $state = 'unknown'
  for ($i = 0; $i -lt 8; $i++) {
    Start-Sleep -Milliseconds 250
    $radios2 = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
    if ($radios2) {
      foreach ($r in $radios2) { if ($r.Kind.ToString() -eq $kind) { $state = $r.State.ToString(); break } }
    }
    if ($state -eq $want.ToString()) { break }
  }
  Out-R (@{ ok = $true; state = $state; error = '' })
} catch { Out-R (@{ ok = $false; error = $_.Exception.Message; code = 'ERROR' }) }
`;

async function getRadioState(kind) {
  if (kind !== 'WiFi' && kind !== 'Bluetooth') return 'unknown';
  const res = await runPowerShell(RADIO_GET_PS.replace(/__KIND__/g, kind), { timeout: 12000 });
  if (!res.ok) return 'unknown';
  return normRadio(firstUsefulLine(res.stdout));
}

async function setRadioState(kind, on) {
  if (kind !== 'WiFi' && kind !== 'Bluetooth') return { ok: false, error: T("Неизвестный радиомодуль") };
  const script = RADIO_SET_PS.replace(/__KIND__/g, kind).replace(/__ON__/g, on ? '$true' : '$false');
  const res = await runPowerShell(script, { timeout: 15000 });
  const data = res.ok ? parsePsJson(res.stdout) : null;
  if (!data) return { ok: false, radio: 'unknown', error: res.error ? T`Не удалось переключить радиомодуль: ${res.error}` : T("Не удалось переключить радиомодуль") };
  if (!data.ok) return { ok: false, radio: await getRadioState(kind), error: data.error || T("Не удалось переключить радиомодуль"), code: data.code || null };
  const radio = normRadio(data.state);
  return { ok: true, radio, error: null };
}

// ---------- Wi-Fi ----------

async function readWifiInterfaces() {
  const res = await runNetsh(['wlan', 'show', 'interfaces']);
  return parseWlanInterfaces(res.text);
}

async function getWifiState() {
  const [ifRes, profRes, netRes] = await Promise.all([
  runNetsh(['wlan', 'show', 'interfaces']),
  runNetsh(['wlan', 'show', 'profiles']),
  runNetsh(['wlan', 'show', 'networks', 'mode=bssid'])]
  );
  const interfaces = parseWlanInterfaces(ifRes.text);
  const profiles = parseWlanProfiles(profRes.text);
  const networks = parseWlanNetworks(netRes.text);
  let radio = 'unknown';
  try {radio = await getRadioState('WiFi');} catch {/* ignore */}
  const current = interfaces.find((i) => i.connected) || null;
  const connected = Boolean(current);
  for (const n of networks) {
    n.known = profiles.includes(n.ssid);
    n.connected = Boolean(connected && current.ssid === n.ssid);
    if (n.connected && typeof current.signal === 'number') n.signal = Math.max(n.signal || 0, Math.min(100, current.signal));
  }
  if (connected && !networks.some((n) => n.ssid === current.ssid)) {
    networks.unshift({
      ssid: current.ssid,
      signal: typeof current.signal === 'number' ? Math.round(current.signal) : 0,
      band: current.band || '',
      radio: current.radioType || '',
      channel: current.channel || null,
      auth: '',
      encryption: '',
      security: 'personal',
      known: profiles.includes(current.ssid),
      connected: true
    });
  }
  networks.sort((a, b) => Number(b.connected) - Number(a.connected) || (b.signal || 0) - (a.signal || 0) || a.ssid.localeCompare(b.ssid));
  return {
    ok: true,
    available: interfaces.length > 0,
    interfaces,
    interfaceName: current ? current.name : interfaces[0] ? interfaces[0].name : '',
    connected,
    ssid: connected ? current.ssid : '',
    signal: connected ? typeof current.signal === 'number' ? Math.round(current.signal) : null : null,
    radio,
    profiles,
    networks,
    updatedAt: Date.now(),
    simulated: false
  };
}

async function waitForWifiConnected(ssid, attempts = 18) {
  for (let i = 0; i < attempts; i += 1) {
    await sleep(i === 0 ? 350 : 500);
    const ifaces = await readWifiInterfaces().catch(() => []);
    const cur = ifaces.find((x) => x.connected && x.ssid === ssid);
    if (cur) return cur;
  }
  return null;
}

async function wifiConnect({ ssid, password } = {}) {
  const rawSsid = ssid == null ? '' : String(ssid);
  const rawPassword = password == null ? '' : String(password);
  const ssidErr = validateSsid(rawSsid);
  if (ssidErr) return { ok: false, error: ssidErr, code: 'BAD_SSID' };
  if (rawPassword.length > 128) return { ok: false, error: T("Слишком длинный пароль"), code: 'BAD_PASSWORD' };

  const state = await getWifiState().catch(() => null);
  if (!state || !state.available) {
    return { ok: false, error: T("Wi-Fi-адаптер не найден или служба WLAN недоступна"), code: 'NO_ADAPTER' };
  }
  if (state.radio === 'off' || state.radio === 'disabled') {
    return { ok: false, error: T("Wi-Fi выключен. Включите его кнопкой «Включить Wi-Fi» и повторите попытку."), code: 'RADIO_OFF' };
  }
  const net = (state.networks || []).find((n) => n.ssid === rawSsid) || null;
  const known = net ? Boolean(net.known) : (state.profiles || []).includes(rawSsid);
  if (net) {
    if (net.security === 'enterprise') {
      return { ok: false, error: T("Корпоративные сети (802.1X/EAP) требуют настройки сертификата в параметрах Windows и здесь не поддерживаются."), code: 'ENTERPRISE' };
    }
    if (net.security === 'wep') {
      return { ok: false, error: T("Сети с устаревшим шифрованием WEP не поддерживаются. Используйте WPA2/WPA3."), code: 'WEP' };
    }
  }
  if (!known && !net) {
    return { ok: false, error: T("Сеть не найдена в радиусе действия. Обновите список и попробуйте снова."), code: 'NOT_FOUND' };
  }
  let passToUse = '';
  if (!known) {
    if (net.security === 'personal') {
      const perr = validateWifiPassword(rawPassword);
      if (perr) return { ok: false, error: perr, code: 'BAD_PASSWORD' };
      passToUse = rawPassword;
    }
  }

  if (tweaksOff()) {
    return { ok: true, simulated: true, connected: true, ssid: rawSsid, message: T`Тестовый режим: подключение к «${rawSsid}» не выполнялось (XBOX_SYSTEM_TWEAKS_OFF=1)` };
  }

  const ifaceName = state.interfaceName || '';
  let tempDir = null;
  try {
    if (!known && net) {
      const xml = buildWifiProfileXml(net, passToUse);
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xbox-wifi-'));
      const tmpFile = path.join(tempDir, 'profile.xml');
      fs.writeFileSync(tmpFile, xml, 'utf8');
      const add = await runNetsh(['wlan', 'add', 'profile', `filename="${tmpFile}"`, 'user=current'], 12000);
      if (!add.ok) {
        return { ok: false, simulated: false, error: netshError(add, T("Не удалось сохранить профиль Wi-Fi")), code: 'PROFILE_FAILED', detail: add.text.slice(0, 600) };
      }
    }
    const connectArgs = ['wlan', 'connect', `name="${rawSsid}"`, `ssid="${rawSsid}"`];
    if (ifaceName) connectArgs.push(`interface="${ifaceName}"`);
    const con = await runNetsh(connectArgs, 10000);
    const cur = await waitForWifiConnected(rawSsid);
    if (cur) {
      return { ok: true, simulated: false, connected: true, ssid: rawSsid, signal: typeof cur.signal === 'number' ? Math.round(cur.signal) : null, message: T`Подключено к сети «${rawSsid}»` };
    }
    return {
      ok: false,
      simulated: false,
      connected: false,
      ssid: rawSsid,
      code: 'CONNECT_FAILED',
      error: con.ok ? T
      `Не удалось подключиться к сети «${rawSsid}». Проверьте пароль и уровень сигнала.` :
      netshError(con, T`Не удалось подключиться к сети «${rawSsid}»`),
      detail: con.text.slice(0, 600)
    };
  } finally {
    if (tempDir) {try {fs.rmSync(tempDir, { recursive: true, force: true });} catch {/* ignore */}}
  }
}

async function wifiDisconnect() {
  if (tweaksOff()) return { ok: true, simulated: true, connected: false, message: T("Тестовый режим: отключение от Wi-Fi не выполнялось (XBOX_SYSTEM_TWEAKS_OFF=1)") };
  const res = await runNetsh(['wlan', 'disconnect'], 10000);
  if (!res.ok) return { ok: false, simulated: false, error: netshError(res, T("Не удалось отключиться от Wi-Fi")) };
  await sleep(350);
  const cur = await readWifiInterfaces().catch(() => []);
  const still = cur.find((i) => i.connected);
  return { ok: true, simulated: false, connected: Boolean(still), ssid: still ? still.ssid : '', message: still ? T`Соединение с «${still.ssid}» ещё завершается` : T("Wi-Fi отключён") };
}

async function setWifiRadio(on) {
  const want = Boolean(on);
  if (tweaksOff()) {
    return { ok: true, simulated: true, radio: want ? 'on' : 'off', error: null, message: T("Тестовый режим: радиомодуль Wi-Fi не переключался (XBOX_SYSTEM_TWEAKS_OFF=1)") };
  }
  const res = await setRadioState('WiFi', want);
  if (!res.ok) return { ok: false, simulated: false, radio: res.radio, error: res.error || T("Не удалось переключить Wi-Fi") };
  return { ok: true, simulated: false, radio: res.radio, error: null };
}

// ---------- Bluetooth ----------

const BT_TYPES = `
$null = [Windows.Devices.Bluetooth.BluetoothDevice,Windows.Devices.Bluetooth,ContentType=WindowsRuntime]
$null = [Windows.Devices.Bluetooth.BluetoothConnectionStatus,Windows.Devices.Bluetooth,ContentType=WindowsRuntime]
$null = [Windows.Devices.Bluetooth.BluetoothLEDevice,Windows.Devices.Bluetooth,ContentType=WindowsRuntime]
$null = [Windows.Devices.Enumeration.DeviceInformation,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
$null = [Windows.Devices.Enumeration.DeviceInformationCollection,Windows.Devices.Enumeration,ContentType=WindowsRuntime]
`;

const BT_STATE_PS = `${WINRT_PRELUDE}${BT_TYPES}
try {
  $radio = 'unknown'
  $radioName = ''
  $radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
  if ($radios) {
    foreach ($r in $radios) {
      if ($r.Kind.ToString() -eq 'Bluetooth') { $radio = $r.State.ToString(); $radioName = [string]$r.Name; break }
    }
  }
  $devices = New-Object System.Collections.ArrayList
  if ($radio -ne 'Off' -and $radio -ne 'Disabled') {
    $sel = [Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelector()
    $info = Await ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($sel)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
    if ($info) {
      foreach ($d in $info) {
        $name = ''
        try { $name = [string]$d.Name } catch {}
        if ([string]::IsNullOrWhiteSpace($name)) { continue }
        $id = [string]$d.Id
        $bt = Await ([Windows.Devices.Bluetooth.BluetoothDevice]::FromIdAsync($id)) ([Windows.Devices.Bluetooth.BluetoothDevice])
        $status = 'Disconnected'
        $connected = $false
        if ($bt) {
          try { $status = $bt.ConnectionStatus.ToString(); if ($status -eq 'Connected') { $connected = $true } } catch {}
        }
        $paired = $false
        try { $paired = [bool]$d.Pairing.IsPaired } catch {}
        $null = $devices.Add(@{ id = $id; name = $name; connected = $connected; status = $status; transport = 'classic'; paired = $paired })
      }
    }
    $selLe = [Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelectorFromPairingState($true)
    $infoLe = Await ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($selLe)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
    if ($infoLe) {
      foreach ($d in $infoLe) {
        $name = ''
        try { $name = [string]$d.Name } catch {}
        if ([string]::IsNullOrWhiteSpace($name)) { continue }
        $id = [string]$d.Id
        $dupe = $false
        foreach ($x in $devices) { if ($x.id -eq $id) { $dupe = $true; break } }
        if ($dupe) { continue }
        $le = Await ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromIdAsync($id)) ([Windows.Devices.Bluetooth.BluetoothLEDevice])
        $connected = $false
        $status = 'Disconnected'
        if ($le) {
          try { $status = $le.ConnectionStatus.ToString(); if ($status -eq 'Connected') { $connected = $true } } catch {}
        }
        $paired = $true
        try { $paired = [bool]$d.Pairing.IsPaired } catch {}
        $null = $devices.Add(@{ id = $id; name = $name; connected = $connected; status = $status; transport = 'le'; paired = $paired })
      }
    }
  }
  @{ ok = $true; radio = $radio; radioName = $radioName; devices = $devices } | ConvertTo-Json -Depth 5 -Compress
} catch {
  @{ ok = $false; error = $_.Exception.Message; radio = 'unknown'; devices = @() } | ConvertTo-Json -Depth 5 -Compress
}
`;

function classifyBluetoothDevice(name, transport) {
  const n = String(name || '').toLowerCase();
  if (/dualsense|dualshock|ds4|controller|gamepad|joy-?con|xbox|8bitdo|геймпад|контроллер/.test(n)) return 'gamepad';
  if (/buds|airpods|headphone|headset|earphone|earbuds|freebuds|speaker|soundbar|audio|наушник|гарнитур|колонк/.test(n)) return 'audio';
  if (/keyboard|клавиатур/.test(n)) return 'keyboard';
  if (/mouse|мышь|мышк/.test(n)) return 'mouse';
  if (/iphone|ipad|galaxy|pixel|redmi|realme|oneplus|huawei|honor|xiaomi|phone|телефон|смартфон/.test(n)) return 'phone';
  return transport === 'le' ? 'device' : 'device';
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

async function getBluetoothState() {
  const res = await runPowerShell(BT_STATE_PS, { timeout: 25000 });
  const data = res.ok ? parsePsJson(res.stdout) : null;
  if (!data || data.ok === false) {
    return {
      ok: false,
      available: false,
      radio: 'unknown',
      radioName: '',
      devices: [],
      error: data && data.error || (res.error ? T`Не удалось прочитать Bluetooth: ${res.error}` : T("Не удалось прочитать список Bluetooth-устройств")),
      updatedAt: Date.now(),
      simulated: false
    };
  }
  const radio = normRadio(data.radio);
  const byId = new Map();
  for (const d of asArray(data.devices)) {
    if (!d || typeof d !== 'object' || !d.id) continue;
    const name = String(d.name || '').trim();
    if (!name) continue;
    const transport = d.transport === 'le' ? 'le' : 'classic';
    const id = String(d.id);
    const prev = byId.get(id);
    const connected = Boolean(d.connected);
    const entry = {
      id,
      name,
      connected,
      status: String(d.status || (connected ? 'Connected' : 'Disconnected')),
      transport,
      paired: Boolean(d.paired),
      kind: classifyBluetoothDevice(name, transport)
    };
    // Prefer the connected duplicate if the same id somehow appears twice.
    if (!prev || entry.connected && !prev.connected) byId.set(id, entry);
  }
  const devices = Array.from(byId.values());
  devices.sort((a, b) => Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name, 'ru'));
  return {
    ok: true,
    available: radio !== 'unknown',
    radio,
    radioName: String(data.radioName || ''),
    devices,
    updatedAt: Date.now(),
    simulated: false
  };
}

function buildBtConnectScript(id) {
  const b64 = Buffer.from(String(id), 'utf8').toString('base64');
  return T`${WINRT_PRELUDE}${BT_TYPES}
$null = [Windows.Devices.Bluetooth.BluetoothCacheMode,Windows.Devices.Bluetooth,ContentType=WindowsRuntime]
$null = [Windows.Devices.Bluetooth.Rfcomm.RfcommDeviceServicesResult,Windows.Devices.Bluetooth.Rfcomm,ContentType=WindowsRuntime]
$null = [Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult,Windows.Devices.Bluetooth.GenericAttributeProfile,ContentType=WindowsRuntime]
function Out-Result($o) { $o | ConvertTo-Json -Compress -Depth 5 }
try {
  $id = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))
  $radio = 'unknown'
  $radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
  if ($radios) {
    foreach ($r in $radios) { if ($r.Kind.ToString() -eq 'Bluetooth') { $radio = $r.State.ToString(); break } }
  }
  if ($radio -eq 'Off' -or $radio -eq 'Disabled') {
    Out-Result (@{ ok = $false; error = 'Bluetooth выключен. Включите его кнопкой «Включить Bluetooth» и повторите попытку.'; code = 'RADIO_OFF' })
    exit 0
  }
  if ($id.StartsWith('BluetoothLE#')) {
    $le = Await ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromIdAsync($id)) ([Windows.Devices.Bluetooth.BluetoothLEDevice])
    if (-not $le) { Out-Result (@{ ok = $false; error = 'Устройство Bluetooth не найдено. Обновите список.'; code = 'NOT_FOUND' }); exit 0 }
    $name = [string]$le.Name
    try { $null = Await ($le.GetGattServicesAsync([Windows.Devices.Bluetooth.BluetoothCacheMode]::Uncached)) ([Windows.Devices.Bluetooth.GenericAttributeProfile.GattDeviceServicesResult]) } catch {}
    for ($i = 0; $i -lt 16; $i++) {
      Start-Sleep -Milliseconds 400
      try {
        if ($le.ConnectionStatus.ToString() -eq 'Connected') {
          Out-Result (@{ ok = $true; connected = $true; status = 'Connected'; name = $name })
          exit 0
        }
      } catch {}
    }
    Out-Result (@{ ok = $false; connected = $false; status = 'Disconnected'; name = $name; error = 'Не удалось подключить BLE-устройство. Убедитесь, что оно рядом и включено.'; code = 'CONNECT_FAILED' })
    exit 0
  }
  $bt = Await ([Windows.Devices.Bluetooth.BluetoothDevice]::FromIdAsync($id)) ([Windows.Devices.Bluetooth.BluetoothDevice])
  if (-not $bt) { Out-Result (@{ ok = $false; error = 'Устройство Bluetooth не найдено. Обновите список.'; code = 'NOT_FOUND' }); exit 0 }
  $name = [string]$bt.Name
  $addr = [uint64]0
  try { $addr = [uint64]$bt.BluetoothAddress } catch {}
  if ($addr -eq 0) {
    try {
      $tail = ($id -split '-')[-1]
      $addr = [Convert]::ToUInt64(($tail -replace ':', ''), 16)
    } catch {}
  }
  $isConnected = $false
  try { if ($bt.ConnectionStatus.ToString() -eq 'Connected') { $isConnected = $true } } catch {}
  if (-not $isConnected) {
    try { $null = Await ($bt.GetRfcommServicesAsync([Windows.Devices.Bluetooth.BluetoothCacheMode]::Uncached)) ([Windows.Devices.Bluetooth.Rfcomm.RfcommDeviceServicesResult]) } catch {}
    for ($i = 0; $i -lt 10; $i++) {
      Start-Sleep -Milliseconds 300
      $fresh = Await ([Windows.Devices.Bluetooth.BluetoothDevice]::FromIdAsync($id)) ([Windows.Devices.Bluetooth.BluetoothDevice])
      if ($fresh) { try { if ($fresh.ConnectionStatus.ToString() -eq 'Connected') { $isConnected = $true; break } } catch {} }
    }
  }
  $attempts = ''
  if (-not $isConnected) {
    try {
      Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class BtSvc {
  [StructLayout(LayoutKind.Sequential)]
  public struct SYSTEMTIME { public ushort wYear, wMonth, wDayOfWeek, wDay, wHour, wMinute, wSecond, wMilliseconds; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct BLUETOOTH_DEVICE_INFO {
    public uint dwSize;
    public ulong Address;
    public uint ulClassofDevice;
    [MarshalAs(UnmanagedType.Bool)] public bool fConnected;
    [MarshalAs(UnmanagedType.Bool)] public bool fRemembered;
    [MarshalAs(UnmanagedType.Bool)] public bool fAuthenticated;
    public SYSTEMTIME stLastSeen;
    public SYSTEMTIME stLastUsed;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 248)] public string szName;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct BLUETOOTH_FIND_RADIO_PARAMS { public uint dwSize; }
  [DllImport("bthprops.cpl", SetLastError = true)]
  public static extern IntPtr BluetoothFindFirstRadio(ref BLUETOOTH_FIND_RADIO_PARAMS pbtfrp, out IntPtr phRadio);
  [DllImport("bthprops.cpl", SetLastError = true)]
  public static extern bool BluetoothFindRadioClose(IntPtr hFind);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool CloseHandle(IntPtr h);
  [DllImport("bthprops.cpl", SetLastError = true)]
  public static extern uint BluetoothSetServiceState(IntPtr hRadio, ref BLUETOOTH_DEVICE_INFO pbtdi, ref Guid pguidService, uint dwServiceFlags);
  public static uint Enable(ulong address, string name, string serviceGuid) {
    BLUETOOTH_FIND_RADIO_PARAMS rp = new BLUETOOTH_FIND_RADIO_PARAMS();
    rp.dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_FIND_RADIO_PARAMS));
    IntPtr hRadio = IntPtr.Zero;
    IntPtr hFind = BluetoothFindFirstRadio(ref rp, out hRadio);
    if (hFind == IntPtr.Zero || hRadio == IntPtr.Zero) return 4294967295u;
    try {
      BLUETOOTH_DEVICE_INFO info = new BLUETOOTH_DEVICE_INFO();
      info.dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO));
      info.Address = address;
      info.fRemembered = true;
      info.szName = name ?? "";
      Guid g = new Guid(serviceGuid);
      return BluetoothSetServiceState(hRadio, ref info, ref g, 1);
    } finally {
      BluetoothFindRadioClose(hFind);
      CloseHandle(hRadio);
    }
  }
}
'@
      $guidList = @('0000110b-0000-1000-8000-00805f9b34fb','0000111e-0000-1000-8000-00805f9b34fb','00001108-0000-1000-8000-00805f9b34fb','0000110e-0000-1000-8000-00805f9b34fb','00001124-0000-1000-8000-00805f9b34fb','0000110a-0000-1000-8000-00805f9b34fb')
      foreach ($g in $guidList) {
        if ($addr -eq 0) { $attempts += 'noaddr;'; break }
        $rc = 4294967295
        try { $rc = [BtSvc]::Enable($addr, $name, $g) } catch { $attempts += ('ex;') }
        $attempts += ('rc' + $rc + ';')
        for ($j = 0; $j -lt 8; $j++) {
          Start-Sleep -Milliseconds 300
          $fresh = Await ([Windows.Devices.Bluetooth.BluetoothDevice]::FromIdAsync($id)) ([Windows.Devices.Bluetooth.BluetoothDevice])
          if ($fresh) { try { if ($fresh.ConnectionStatus.ToString() -eq 'Connected') { $isConnected = $true; break } } catch {} }
        }
        if ($isConnected) { break }
      }
    } catch { $attempts += ('err;') }
  }
  if ($isConnected) {
    Out-Result (@{ ok = $true; connected = $true; status = 'Connected'; name = $name; attempts = $attempts })
    exit 0
  }
  Out-Result (@{ ok = $false; connected = $false; status = 'Disconnected'; name = $name; code = 'CONNECT_FAILED'; error = 'Не удалось подключить устройство. Убедитесь, что оно включено и находится рядом (для аудиогарнитуры проверьте сопряжение в Windows).'; attempts = $attempts })
} catch { Out-Result (@{ ok = $false; error = $_.Exception.Message; code = 'ERROR' }) }
`;
}

async function btConnect(id) {
  const rawId = id == null ? '' : String(id);
  if (!rawId || rawId.length > 1024 || /[\x00-\x1f]/.test(rawId)) {
    return { ok: false, error: T("Некорректный идентификатор Bluetooth-устройства"), code: 'BAD_ID' };
  }
  if (tweaksOff()) {
    return { ok: true, simulated: true, connected: true, id: rawId, message: T("Тестовый режим: подключение Bluetooth-устройства не выполнялось (XBOX_SYSTEM_TWEAKS_OFF=1)") };
  }
  const res = await runPowerShell(buildBtConnectScript(rawId), { timeout: 35000 });
  const data = res.ok ? parsePsJson(res.stdout) : null;
  if (!data) {
    return { ok: false, simulated: false, connected: false, id: rawId, error: res.error === 'timeout' ? T("Устройство не ответило вовремя") : T("Не удалось выполнить подключение Bluetooth"), code: 'ERROR' };
  }
  if (!data.ok) {
    return { ok: false, simulated: false, connected: false, id: rawId, error: data.error || T("Не удалось подключить устройство Bluetooth"), code: data.code || 'CONNECT_FAILED', detail: data.attempts || '' };
  }
  return { ok: true, simulated: false, connected: true, id: rawId, name: data.name || '', status: data.status || 'Connected', message: data.name ? T`Устройство «${data.name}» подключено` : T("Bluetooth-устройство подключено") };
}

async function setBluetoothRadio(on) {
  const want = Boolean(on);
  if (tweaksOff()) {
    return { ok: true, simulated: true, radio: want ? 'on' : 'off', error: null, message: T("Тестовый режим: радиомодуль Bluetooth не переключался (XBOX_SYSTEM_TWEAKS_OFF=1)") };
  }
  const res = await setRadioState('Bluetooth', want);
  if (!res.ok) return { ok: false, simulated: false, radio: res.radio, error: res.error || T("Не удалось переключить Bluetooth") };
  return { ok: true, simulated: false, radio: res.radio, error: null };
}

async function wifiForget(ssid) {
  const name = String(ssid || '').trim();
  if (!name) return { ok: false, error: T("Не указана сеть") };
  if (Buffer.byteLength(name, 'utf8') > 32 || /["\x00-\x1f]/.test(name)) return { ok: false, error: T("Некорректное имя сети") };
  if (tweaksOff()) return { ok: true, simulated: true, ssid: name, message: T`Тестовый режим: сеть «${name}» не удалялась (XBOX_SYSTEM_TWEAKS_OFF=1)` };
  const before = await runNetsh(['wlan', 'show', 'profiles']);
  const known = parseWlanProfiles(before.text);
  if (!known.includes(name)) return { ok: false, simulated: false, ssid: name, error: T`Сеть «${name}» не сохранена на этом компьютере` };
  const res = await runNetsh(['wlan', 'delete', 'profile', `name=${name}`], 10000);
  await sleep(250);
  const after = await runNetsh(['wlan', 'show', 'profiles']);
  const stillKnown = parseWlanProfiles(after.text).includes(name);
  if (stillKnown) return { ok: false, simulated: false, ssid: name, error: netshError(res, T`Не удалось забыть сеть «${name}»`) };
  return { ok: true, simulated: false, ssid: name, message: T`Сеть «${name}» забыта` };
}

module.exports = {
  wifiForget,
  // Wi-Fi
  getWifiState,
  wifiConnect,
  wifiDisconnect,
  setWifiRadio,
  // Bluetooth
  getBluetoothState,
  btConnect,
  setBluetoothRadio,
  // Pure helpers (tests / reuse)
  decodeOem,
  parseWlanInterfaces,
  parseWlanNetworks,
  parseWlanProfiles,
  classifyWifiSecurity,
  buildWifiProfileXml,
  validateSsid,
  validateWifiPassword,
  classifyBluetoothDevice,
  parsePsJson,
  normRadio
};