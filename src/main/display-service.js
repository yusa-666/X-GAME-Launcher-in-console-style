'use strict';

/*
 * Screen resolution / refresh rate of the primary display through ChangeDisplaySettingsEx.
 * A new mode is applied for the session only (not saved in the registry), so it never shows the Windows
 * "Keep these display settings?" prompt. The caller confirms it within CONFIRM_MS, otherwise the previous mode
 * comes back automatically. Only a confirmed mode is written to the registry.
 */const { T } = require("./i18n");

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const CONFIRM_MS = 10000;

const SCRIPT = String.raw`
param([string]$Cmd = 'list', [int]$W = 0, [int]$H = 0, [int]$Hz = 0, [int]$Save = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class XpcDisplay {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra;
    public int dmFields; public int dmPositionX; public int dmPositionY; public int dmDisplayOrientation;
    public int dmDisplayFixedOutput; public short dmColor; public short dmDuplex; public short dmYResolution;
    public short dmTTOption; public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
    public int dmDisplayFlags; public int dmDisplayFrequency; public int dmICMMethod; public int dmICMIntent;
    public int dmMediaType; public int dmDitherType; public int dmReserved1; public int dmReserved2;
    public int dmPanningWidth; public int dmPanningHeight;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern bool EnumDisplaySettings(string dev, int mode, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int ChangeDisplaySettingsEx(string dev, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
  public static bool Enum(int mode, ref DEVMODE dm) { return EnumDisplaySettings(null, mode, ref dm); }
  public static int Change(ref DEVMODE dm, int flags) { return ChangeDisplaySettingsEx(null, ref dm, IntPtr.Zero, flags, IntPtr.Zero); }
  public static DEVMODE Make() { DEVMODE d = new DEVMODE(); d.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE)); return d; }
}
'@
$cur = [XpcDisplay]::Make()
[void][XpcDisplay]::Enum(-1, [ref]$cur)
if ($Cmd -eq 'list') {
  $seen = @{}; $modes = @(); $i = 0
  while ($true) {
    $d = [XpcDisplay]::Make()
    if (-not [XpcDisplay]::Enum($i, [ref]$d)) { break }
    $i++
    if ($d.dmBitsPerPel -lt 32 -or $d.dmPelsWidth -lt 800) { continue }
    $k = "$($d.dmPelsWidth)x$($d.dmPelsHeight)@$($d.dmDisplayFrequency)"
    if ($seen.ContainsKey($k)) { continue }
    $seen[$k] = 1
    $modes += [pscustomobject]@{ w = $d.dmPelsWidth; h = $d.dmPelsHeight; hz = $d.dmDisplayFrequency }
  }
  [pscustomobject]@{ ok = $true; current = [pscustomobject]@{ w = $cur.dmPelsWidth; h = $cur.dmPelsHeight; hz = $cur.dmDisplayFrequency }; modes = $modes } | ConvertTo-Json -Depth 4 -Compress
  exit 0
}
$dm = $cur
$dm.dmPelsWidth = $W; $dm.dmPelsHeight = $H; $dm.dmDisplayFrequency = $Hz
$dm.dmFields = 0x80000 -bor 0x100000 -bor 0x400000
# CDS_TEST first, then apply: 0 = session only (no Windows prompt), 1 = CDS_UPDATEREGISTRY (confirmed mode).
$r = [XpcDisplay]::Change([ref]$dm, 2)
if ($r -eq 0) { $r = [XpcDisplay]::Change([ref]$dm, $(if ($Save) { 1 } else { 0 })) }
[pscustomobject]@{ ok = ($r -eq 0); code = $r } | ConvertTo-Json -Compress
`;

class DisplayService {
  constructor({ log = () => {}, onReverted = () => {} } = {}) {
    this.log = log;
    this.onReverted = onReverted;
    this.pending = null;
    this.file = '';
  }

  scriptFile() {
    if (this.file && fs.existsSync(this.file)) return this.file;
    this.file = path.join(os.tmpdir(), `xpc-display-${process.pid}.ps1`);
    fs.writeFileSync(this.file, '\ufeff' + SCRIPT, 'utf8');
    return this.file;
  }

  run(args, timeout = 20000) {
    return new Promise((resolve) => {
      if (process.platform !== 'win32') {resolve({ ok: false, error: T("Только для Windows") });return;}
      let file;
      try {file = this.scriptFile();} catch (err) {resolve({ ok: false, error: err.message });return;}
      execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...args],
      { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
        const text = String(stdout || '').trim().split(/\r?\n/).pop() || '';
        try {resolve(JSON.parse(text));} catch {resolve({ ok: false, error: err ? err.message : T("Нет ответа от Windows") });}
      });
    });
  }

  async list() {
    const res = await this.run(['-Cmd', 'list']);
    if (!res || !res.ok) return { ok: false, error: res && res.error || T("Не удалось получить режимы экрана") };
    const modes = (Array.isArray(res.modes) ? res.modes : [res.modes]).filter(Boolean).
    map((m) => ({ w: Number(m.w), h: Number(m.h), hz: Number(m.hz) })).
    sort((a, b) => b.w * b.h - a.w * a.h || b.hz - a.hz);
    return { ok: true, current: res.current, modes, pending: this.pendingInfo() };
  }

  set(mode, save) {
    return this.run(['-Cmd', 'set', '-W', String(mode.w), '-H', String(mode.h), '-Hz', String(mode.hz), '-Save', save ? '1' : '0']);
  }

  pendingInfo() {
    return this.pending ? { mode: this.pending.mode, previous: this.pending.previous, deadline: this.pending.deadline } : null;
  }

  async apply(mode) {
    const m = { w: Math.round(Number(mode && mode.w)), h: Math.round(Number(mode && mode.h)), hz: Math.round(Number(mode && mode.hz)) };
    if (!(m.w > 0 && m.h > 0 && m.hz > 0)) return { ok: false, error: T("Неверный режим экрана") };
    if (this.pending) await this.revert('replaced');
    const info = await this.list();
    if (!info.ok) return info;
    const previous = info.current;
    if (!info.modes.some((x) => x.w === m.w && x.h === m.h && x.hz === m.hz)) return { ok: false, error: T("Монитор не поддерживает этот режим") };
    if (previous.w === m.w && previous.h === m.h && previous.hz === m.hz) return { ok: true, unchanged: true };
    const res = await this.set(m, false);
    this.log({ event: 'display-apply', mode: m, previous, code: res && res.code });
    if (!res || !res.ok) return { ok: false, error: T`Windows отклонил режим (код ${res && res.code != null ? res.code : '?'})` };
    const deadline = Date.now() + CONFIRM_MS;
    const timer = setTimeout(() => {this.revert('timeout');}, CONFIRM_MS);
    this.pending = { mode: m, previous, deadline, timer };
    return { ok: true, mode: m, previous, deadline, confirmMs: CONFIRM_MS };
  }

  async confirm() {
    const p = this.pending;
    if (!p) return { ok: false, error: T("Нет изменений для подтверждения") };
    clearTimeout(p.timer);
    this.pending = null;
    const res = await this.set(p.mode, true);
    this.log({ event: 'display-confirm', mode: p.mode, ok: Boolean(res && res.ok) });
    return { ok: true, mode: p.mode };
  }

  async revert(reason = 'user') {
    const p = this.pending;
    if (!p) return { ok: true, none: true };
    clearTimeout(p.timer);
    this.pending = null;
    const res = await this.set(p.previous, true);
    this.log({ event: 'display-revert', reason, mode: p.previous, ok: Boolean(res && res.ok) });
    try {this.onReverted({ reason, mode: p.previous });} catch {/* ignore */}
    return { ok: Boolean(res && res.ok), mode: p.previous };
  }

  /** On exit an unconfirmed mode is rolled back. */
  async dispose() {
    if (this.pending) await this.revert('exit');
    try {if (this.file) fs.unlinkSync(this.file);} catch {/* ignore */}
  }
}

module.exports = { DisplayService, CONFIRM_MS };