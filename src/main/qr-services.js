'use strict';const { T } = require("./i18n");

const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { CaptureEngine, listMedia } = require('./capture-engine');

const US = String.fromCharCode(31);
const AGENT_READY_MS = 25000;
const MAX_NOTIFS = 50;

/*
 * Backend of the menus inside Quick Resume (launcher main process):
 *   sound          volume / mute of the default output device and of the running game (Windows Core Audio
 *                  through one persistent PowerShell helper, no extra binaries);
 *   notifications  the launcher's own notification centre (sessions, screenshots, controller, recording);
 *   search         installed games of the library;
 *   capture        built-in screenshot and video recording (desktopCapturer + MediaRecorder in hidden window).
 */

const NATIVE_CS = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

namespace Xpc
{
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator
  {
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
  }

  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice
  {
    [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);
  }

  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore
  {
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int GetAt(int index, out PropKey key);
    [PreserveSig] int GetValue(ref PropKey key, out PropVariant value);
  }

  [StructLayout(LayoutKind.Sequential)]
  struct PropKey { public Guid fmt; public int pid; }

  [StructLayout(LayoutKind.Sequential)]
  struct PropVariant { public short vt; public short r1; public short r2; public short r3; public IntPtr p; public IntPtr p2; }

  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume
  {
    [PreserveSig] int RegisterControlChangeNotify(IntPtr p);
    [PreserveSig] int UnregisterControlChangeNotify(IntPtr p);
    [PreserveSig] int GetChannelCount(out uint count);
    [PreserveSig] int SetMasterVolumeLevel(float level, ref Guid ctx);
    [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
    [PreserveSig] int GetMasterVolumeLevel(out float level);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
    [PreserveSig] int SetChannelVolumeLevel(uint ch, float level, ref Guid ctx);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint ch, float level, ref Guid ctx);
    [PreserveSig] int GetChannelVolumeLevel(uint ch, out float level);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint ch, out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }

  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2
  {
    [PreserveSig] int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr control);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr volume);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
  }

  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator
  {
    [PreserveSig] int GetCount(out int count);
    [PreserveSig] int GetSession(int index, out IAudioSessionControl2 session);
  }

  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2
  {
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName(out IntPtr name);
    [PreserveSig] int SetDisplayName(IntPtr name, IntPtr ctx);
    [PreserveSig] int GetIconPath(out IntPtr path);
    [PreserveSig] int SetIconPath(IntPtr path, IntPtr ctx);
    [PreserveSig] int GetGroupingParam(out Guid group);
    [PreserveSig] int SetGroupingParam(IntPtr group, IntPtr ctx);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr n);
    [PreserveSig] int GetSessionIdentifier(out IntPtr id);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr id);
    [PreserveSig] int GetProcessId(out uint pid);
  }

  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume
  {
    [PreserveSig] int SetMasterVolume(float level, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float level);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
  }

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  class MMDeviceEnumeratorCo { }

  public static class Native
  {
    const char US = (char)31;
    const string IID_EP = "5CDF2C82-841E-4546-9722-0CF74078229A";
    const string IID_SESSIONS = "77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F";
    static Guid ctx = Guid.Empty;

    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant v);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);

    public static string Handle(string line)
    {
      try
      {
        string[] a = line.Split(US);
        string op = a.Length > 0 ? a[0] : "";
        string target = a.Length > 3 ? a[3] : "";
        string val = a.Length > 4 ? a[4] : "";
        if (op == "key") return Hotkey(target);
        HashSet<uint> pids = new HashSet<uint>();
        HashSet<string> names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (a.Length > 1) foreach (string p in a[1].Split(',')) { uint v; if (uint.TryParse(p.Trim(), out v) && v > 0) pids.Add(v); }
        if (a.Length > 2) foreach (string p in a[2].Split('|'))
        {
          string t = p.Trim();
          if (t.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) t = t.Substring(0, t.Length - 4);
          if (t.Length > 0) names.Add(t);
        }
        IMMDevice dev = Device();
        IAudioEndpointVolume ep = Activate<IAudioEndpointVolume>(dev, IID_EP);
        if (op == "set" || op == "mute")
        {
          if (target == "app")
          {
            string nm;
            foreach (ISimpleAudioVolume s in Sessions(dev, pids, names, out nm))
            {
              if (op == "set") s.SetMasterVolume(Level(val), ref ctx);
              else s.SetMute(val == "1", ref ctx);
            }
          }
          else if (op == "set") Check(ep.SetMasterVolumeLevelScalar(Level(val), ref ctx));
          else Check(ep.SetMute(val == "1", ref ctx));
        }
        return State(dev, ep, pids, names);
      }
      catch (Exception e)
      {
        return "ERR" + US + Clean(e.Message);
      }
    }

    static string State(IMMDevice dev, IAudioEndpointVolume ep, HashSet<uint> pids, HashSet<string> names)
    {
      float lv;
      Check(ep.GetMasterVolumeLevelScalar(out lv));
      bool mu;
      Check(ep.GetMute(out mu));
      string r = "OK" + US + Pct(lv) + US + (mu ? "1" : "0") + US + Clean(DeviceName(dev));
      if (pids.Count > 0 || names.Count > 0)
      {
        string nm;
        List<ISimpleAudioVolume> ss = Sessions(dev, pids, names, out nm);
        if (ss.Count > 0)
        {
          float av;
          ss[0].GetMasterVolume(out av);
          bool am;
          ss[0].GetMute(out am);
          return r + US + "1" + US + Clean(nm) + US + Pct(av) + US + (am ? "1" : "0");
        }
      }
      return r + US + "0";
    }

    static IMMDevice Device()
    {
      try
      {
        IMMDeviceEnumerator en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo();
        IMMDevice dev;
        int hr = en.GetDefaultAudioEndpoint(0, 0, out dev);
        if (hr < 0) throw new COMException("Cannot get default audio endpoint", hr);
        if (dev == null) throw new InvalidOperationException("Default audio device is null");
        return dev;
      }
      catch (Exception e)
      {
        throw new InvalidOperationException("Windows Core Audio service not available: " + e.Message, e);
      }
    }

    static T Activate<T>(IMMDevice dev, string iid)
    {
      Guid g = new Guid(iid);
      object o;
      Check(dev.Activate(ref g, 23, IntPtr.Zero, out o));
      return (T)o;
    }

    static string DeviceName(IMMDevice dev)
    {
      try
      {
        IPropertyStore st;
        if (dev.OpenPropertyStore(0, out st) != 0 || st == null) return "";
        PropKey k = new PropKey { fmt = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 14 };
        PropVariant v;
        if (st.GetValue(ref k, out v) != 0) return "";
        string s = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "";
        PropVariantClear(ref v);
        return s ?? "";
      }
      catch { return ""; }
    }

    static List<ISimpleAudioVolume> Sessions(IMMDevice dev, HashSet<uint> pids, HashSet<string> names, out string name)
    {
      name = "";
      List<ISimpleAudioVolume> list = new List<ISimpleAudioVolume>();
      IAudioSessionManager2 mgr = Activate<IAudioSessionManager2>(dev, IID_SESSIONS);
      IAudioSessionEnumerator en;
      if (mgr.GetSessionEnumerator(out en) != 0 || en == null) return list;
      int n;
      en.GetCount(out n);
      for (int i = 0; i < n; i++)
      {
        IAudioSessionControl2 s;
        if (en.GetSession(i, out s) != 0 || s == null) continue;
        int st;
        if (s.GetState(out st) == 0 && st == 2) continue;
        uint pid;
        if (s.GetProcessId(out pid) != 0 || pid == 0) continue;
        string pn = "";
        try { pn = Process.GetProcessById((int)pid).ProcessName; } catch { }
        if (!pids.Contains(pid) && !(pn.Length > 0 && names.Contains(pn))) continue;
        if (name.Length == 0) name = pn;
        list.Add((ISimpleAudioVolume)s);
      }
      return list;
    }

    static void Press(byte vk, bool up)
    {
      keybd_event(vk, (byte)MapVirtualKey(vk, 0), up ? 2u : 0u, UIntPtr.Zero);
    }

    static string Hotkey(string spec)
    {
      List<byte> mods = new List<byte>();
      byte main = 0;
      foreach (string raw in (spec ?? "").ToLowerInvariant().Split('+'))
      {
        string k = raw.Trim();
        if (k == "alt") mods.Add(0x12);
        else if (k == "ctrl") mods.Add(0x11);
        else if (k == "shift") mods.Add(0x10);
        else if (k.Length > 1 && k[0] == 'f') { int n; if (int.TryParse(k.Substring(1), out n) && n >= 1 && n <= 12) main = (byte)(0x6F + n); }
        else if (k.Length == 1 && char.IsLetterOrDigit(k[0])) main = (byte)char.ToUpperInvariant(k[0]);
      }
      if (main == 0) return "ERR" + US + "Unknown hotkey";
      foreach (byte m in mods) { Press(m, false); Thread.Sleep(20); }
      Press(main, false);
      Thread.Sleep(50);
      Press(main, true);
      for (int i = mods.Count - 1; i >= 0; i--) { Thread.Sleep(20); Press(mods[i], true); }
      return "OK";
    }

    static int Pct(float f) { return (int)Math.Round(f * 100f); }
    static float Level(string v) { int n; int.TryParse(v, out n); return Math.Max(0, Math.Min(100, n)) / 100f; }
    static void Check(int hr) { if (hr < 0) Marshal.ThrowExceptionForHR(hr); }
    static string Clean(string s) { return (s ?? "").Replace((char)13, ' ').Replace((char)10, ' ').Replace(US, ' '); }
  }
}
`;

/** One persistent PowerShell process with the compiled Core Audio / keyboard helper. */
class NativeAgent {
  constructor(log) {
    this.log = log;
    this.proc = null;
    this.ready = null;
    this.seq = 0;
    this.waiting = new Map();
    this.buf = '';
  }

  script() {
    const b64 = Buffer.from(NATIVE_CS, 'utf8').toString('base64');
    return [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::InputEncoding = [System.Text.Encoding]::UTF8',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    "$src = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64 + "'))",
    'Add-Type -TypeDefinition $src -Language CSharp',
    '$sep = [char]31',
    "[Console]::Out.WriteLine('READY')",
    'while ($true) {',
    '  $line = [Console]::In.ReadLine()',
    '  if ($null -eq $line) { break }',
    '  $i = $line.IndexOf($sep)',
    '  if ($i -lt 0) { continue }',
    '  $res = [Xpc.Native]::Handle($line.Substring($i + 1))',
    '  [Console]::Out.WriteLine($line.Substring(0, $i) + $sep + $res)',
    '}'].
    join('\n');
  }

  /** The script is too long for a command line (ENAMETOOLONG), so it runs from a file. */
  scriptFile() {
    let dir;
    try {dir = path.join(app.getPath('userData'), 'helpers');} catch {dir = path.join(require('os').tmpdir(), 'X-GAME');}
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'audio-agent.ps1');
    fs.writeFileSync(file, '\ufeff' + this.script(), 'utf8');
    return file;
  }

  /** The script is too long for a command line (ENAMETOOLONG), so it runs from a file. */
  scriptFile() {
    let dir;
    try {dir = path.join(app.getPath('userData'), 'helpers');} catch {dir = path.join(require('os').tmpdir(), 'X-GAME');}
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'audio-agent.ps1');
    fs.writeFileSync(file, '\ufeff' + this.script(), 'utf8');
    return file;
  }

  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve) => {
      let child;
      try {
        child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptFile()], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe']
        });
      } catch (err) {
        this.log({ event: 'qr-native-spawn-failed', error: err.message });
        this.ready = null;
        resolve(false);
        return;
      }
      this.proc = child;
      child.stdin.on('error', (err) => this.log({ event: 'qr-native-stdin-error', error: err.message }));
      let settled = false;
      const timer = setTimeout(() => {
        this.log({ event: 'qr-native-timeout' });
        this.kill();
        settle(false);
      }, AGENT_READY_MS);
      const settle = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        this.buf += chunk;
        let nl = this.buf.indexOf('\n');
        while (nl >= 0) {
          const line = this.buf.slice(0, nl).replace(/\r$/, '');
          this.buf = this.buf.slice(nl + 1);
          if (line === 'READY') settle(true);else
          this.onLine(line);
          nl = this.buf.indexOf('\n');
        }
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (text) => {
        const s = String(text || '').trim();
        if (s) this.log({ event: 'qr-native-stderr', text: s.slice(0, 300) });
      });
      child.on('error', (err) => this.log({ event: 'qr-native-error', error: err.message }));
      child.on('exit', (code) => {
        if (this.proc === child) {
          this.proc = null;
          this.ready = null;
        }
        this.buf = '';
        settle(false);
        const pending = [...this.waiting.values()];
        this.waiting.clear();
        for (const done of pending) done(['ERR', T("Служба звука перезапускается, попробуйте ещё раз")]);
        this.log({ event: 'qr-native-exit', code });
      });
    });
    return this.ready;
  }

  onLine(line) {
    const at = line.indexOf(US);
    if (at < 0) return;
    const id = Number(line.slice(0, at));
    const done = this.waiting.get(id);
    if (!done) return;
    this.waiting.delete(id);
    done(line.slice(at + 1).split(US));
  }

  /** Sends one command; resolves to the reply fields, e.g. ['OK', ...] or ['ERR', message]. */
  async call(fields, timeout = 6000) {
    if (!(await this.start()) || !this.proc) return ['ERR', T("Не удалось запустить службу звука Windows")];
    return new Promise((resolve) => {
      this.seq += 1;
      const id = this.seq;
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        resolve(['ERR', T("Служба звука не ответила")]);
      }, timeout);
      this.waiting.set(id, (parts) => {
        clearTimeout(timer);
        resolve(parts);
      });
      const clean = fields.map((f) => String(f == null ? '' : f).split(US).join(' ').replace(/[\r\n]+/g, ' '));
      try {
        this.proc.stdin.write(id + US + clean.join(US) + '\n');
      } catch {
        this.waiting.delete(id);
        clearTimeout(timer);
        resolve(['ERR', T("Служба звука недоступна")]);
      }
    });
  }

  kill() {
    const p = this.proc;
    this.proc = null;
    this.ready = null;
    if (!p) return;
    try {p.stdin.end();} catch {/* ignore */}
    try {p.kill();} catch {/* ignore */}
  }
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
};

function parseAudio(parts) {
  if (!parts || parts[0] !== 'OK') return { ok: false, error: parts && parts[1] || T("Не удалось получить громкость") };
  const res = { ok: true, volume: num(parts[1]), muted: parts[2] === '1', device: parts[3] || '' };
  if (parts[4] === '1') res.app = { name: parts[5] || T("Игра"), volume: num(parts[6]), muted: parts[7] === '1' };
  return res;
}

class QuickResumeServices extends EventEmitter {
  constructor({ appRoot = '', dataDir = '', getSession = () => null, getLibrary = () => null, log = () => {}, getBounds = null, getProfile = () => null, getFirstProfileId = null } = {}) {
    super();
    this.getFirstProfileId = getFirstProfileId;
    this.appRoot = appRoot;
    this.dataDir = dataDir;
    this.getSession = getSession;
    this.getLibrary = getLibrary;
    this.getProfile = getProfile;
    this.log = log;
    this.native = new NativeAgent(log);
    this.capture = new CaptureEngine({ appRoot, dataDir, getBounds, log, profileId: this.currentProfileId() });
    this.notifs = [];
    this.notifSeq = 0;
    this.capture.on('recording', (rec) => this.emit('recording', rec));
    this.capture.on('saved', (item) => {
      this.emit('media', item);
      if (item.type !== 'video') return;
      // A recording stopped by the user is already reported by the panel; the 5-minute limit is not.
      if (item.reason === 'user') return;
      this.notify({ type: 'success', title: item.reason === 'limit' ? T("Запись остановлена: 5 минут") : T("Запись сохранена"), text: item.title });
    });
  }

  currentProfileId() {
    try {return this.getProfile() && this.getProfile().id || '';} catch {return '';}
  }

  setProfileId(profileId) {
    this.capture.profileId = String(profileId || '');
  }

  /** Called when a game starts: warms up the helpers so menus open instantly. */
  warmup() {
    this.native.start().catch(() => {});
  }

  session() {
    try {return this.getSession() || null;} catch {return null;}
  }

  target() {
    const s = this.session();
    if (!s) return { pids: '', names: '' };
    const pids = [...(s.gamePids || [])].map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const names = [...(s.processNames || [])].map((n) => path.basename(String(n || ''))).filter(Boolean);
    return { pids: pids.join(','), names: names.join('|') };
  }

  async handle(op, args = {}) {
    try {
      const t = this.target();
      switch (op) {
        case 'audio:get':
          return parseAudio(await this.native.call(['get', t.pids, t.names]));
        case 'audio:set':{
            const which = args.target === 'app' ? 'app' : 'master';
            return parseAudio(await this.native.call(['set', t.pids, t.names, which, num(args.volume)]));
          }
        case 'audio:mute':{
            const which = args.target === 'app' ? 'app' : 'master';
            return parseAudio(await this.native.call(['mute', t.pids, t.names, which, args.muted ? '1' : '0']));
          }
        case 'notifications:list':
          return { ok: true, items: this.notifs.map((n) => ({ ...n })) };
        case 'notifications:read':
          for (const n of this.notifs) n.read = true;
          return { ok: true, unread: 0 };
        case 'notifications:clear':
          this.notifs = [];
          return { ok: true };
        case 'library:list':
          return this.libraryList();
        case 'capture:screenshot':
          return this.takeScreenshot(args.gameTitle);
        case 'capture:record:start':
          return this.startRecording(args.gameTitle);
        case 'capture:record:stop':
          return this.stopRecording();
        case 'capture:info':
          return { ok: true, ...this.capture.status() };
        case 'capture:list':
          return this.listMediaInfo(args.game);
        default:
          return { ok: false, error: T("Неизвестная операция") };
      }
    } catch (err) {
      this.log({ event: 'qr-service-failed', op, error: err && err.message ? err.message : String(err) });
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  libraryList() {
    let lib = null;
    try {lib = this.getLibrary();} catch {lib = null;}
    const games = (lib && lib.games || []).
    filter((g) => g && g.installed).
    map((g) => ({ id: g.id, title: g.title || '', cover: g.cover || '', hero: g.hero || '', accent: g.accent || '' }));
    return { ok: true, games };
  }

  // ---------- notifications ----------

  notify({ type = 'info', title = '', text = '', silent = false } = {}) {
    if (!title) return null;
    this.notifSeq += 1;
    const item = {
      id: `${Date.now().toString(36)}-${this.notifSeq}`,
      type: ['info', 'success', 'warn', 'error'].includes(type) ? type : 'info',
      title: String(title).slice(0, 120),
      text: String(text || '').slice(0, 300),
      at: Date.now(),
      read: false,
      silent: Boolean(silent)
    };
    this.notifs.unshift(item);
    if (this.notifs.length > MAX_NOTIFS) this.notifs.length = MAX_NOTIFS;
    this.emit('notify', item);
    return item;
  }

  unreadCount() {
    return this.notifs.filter((n) => !n.read).length;
  }

  // ---------- capture (built-in, no NVIDIA) ----------
  // The panel shows its own toasts, so these notifications only go into the list (silent).

  async takeScreenshot(gameTitle = 'Game') {
    this.setProfileId(this.currentProfileId());
    const res = await this.capture.screenshot(gameTitle);
    if (res.ok) this.notify({ type: 'success', title: T("Скриншот сохранён"), text: path.basename(res.path), silent: true });else
    this.notify({ type: 'error', title: T("Ошибка скриншота"), text: res.error, silent: true });
    return res;
  }

  async startRecording(gameTitle = 'Game') {
    this.setProfileId(this.currentProfileId());
    const res = await this.capture.startRecording(gameTitle);
    if (!res.ok) this.notify({ type: 'error', title: T("Ошибка записи"), text: res.error, silent: true });
    return res;
  }

  async stopRecording() {
    const res = await this.capture.stopRecording({ reason: 'user' });
    if (res.ok) this.notify({ type: 'success', title: T("Запись сохранена"), text: path.basename(res.path), silent: true });else
    this.notify({ type: 'error', title: T("Ошибка при остановке записи"), text: res.error, silent: true });
    return res;
  }

  captureInfo() {
    return this.capture.status();
  }

  listMediaInfo(game = '') {
    const cfgFirst = (() => {try {return this.getFirstProfileId ? this.getFirstProfileId() : '';} catch {return '';}})();
    const profileId = this.currentProfileId();
    return { ok: true, items: listMedia(this.appRoot, this.dataDir, { game, profileId, includeLegacy: Boolean(profileId) && profileId === cfgFirst }) };
  }

  /** The game session ended: the recording is saved (the 'saved' event reports it). */
  onSessionEnd() {
    this.capture.stopRecording({ reason: 'exit' }).catch(() => {});
  }

  async dispose() {
    this.native.kill();
    await this.capture.dispose();
  }
}

module.exports = { QuickResumeServices, NativeAgent };