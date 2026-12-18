// Ds4Bridge.exe — lightweight raw-HID reader for DualShock 4 (USB + Bluetooth).
// Part of X-GAME. No DS4Windows required.
// Reads standard HID input reports and prints JSON lines (UTF-8) to stdout.
// With --commands it also drives a virtual XInput pad through ViGEmBus (ViGEmClient.dll next to the exe),
// controlled by stdin lines: vpad on | vpad off | mute on | mute off. Share and PS never reach the virtual pad.
//
// Build (csc from .NET Framework 4.x):
//   csc /nologo /optimize+ /target:winexe /out:resources\bin\Ds4Bridge.exe native\Ds4Bridge.cs
//
// Protocol notes:
//   USB report 0x01: [id][lx ly rx ry b0 b1 b2 l2 r2]... (status at report[30], report[31])
//   BT  report 0x11: [id][0xC0][0x00][lx ly rx ry b0 b1 b2 l2 r2]... (status at [32], [33])
//   BT  report 0x01 (minimal, 10 bytes): same payload layout as USB without motion data.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace XboxLauncher
{
    internal static class Ds4Bridge
    {
        private static readonly object OutputLock = new object();
        private static readonly object StateLock = new object();
        private static readonly List<Reader> Readers = new List<Reader>();
        private static bool _connected;
        private static string _transport = "";
        private static bool _bridgeConnected;
        private static int _battery = -1;
        private static bool _charging;
        private static readonly Regex Ds4Regex = new Regex(
            // USB: hid#vid_054c&pid_09cc ; Bluetooth: hid#{00001124-...}_vid&0002054c_pid&09cc
            @"vid[_&](0002)?054c[_&]pid[_&](05c4|09cc|0ba0)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly string[] ButtonNames = new string[]
        {
            "up", "down", "left", "right",
            "square", "cross", "circle", "triangle",
            "l1", "r1", "l2", "r2",
            "share", "options", "l3", "r3",
            "ps", "touchpad"
        };

        private sealed class Reader
        {
            public string Path;
            public Thread Thread;
            public volatile bool Alive;
            public SafeFileHandle Handle;
        }

        [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr SetupDiGetClassDevs(ref Guid classGuid, IntPtr enumerator, IntPtr hwndParent, uint flags);

        [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetupDiEnumDeviceInterfaces(IntPtr deviceInfoSet, IntPtr deviceInfoData, ref Guid interfaceClassGuid, uint memberIndex, IntPtr deviceInterfaceData);

        [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr deviceInfoSet, IntPtr deviceInterfaceData, IntPtr deviceInterfaceDetailData, int detailSize, out int requiredSize, IntPtr deviceInfoData);

        [DllImport("setupapi.dll", SetLastError = true)]
        private static extern bool SetupDiDestroyDeviceInfoList(IntPtr deviceInfoSet);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern SafeFileHandle CreateFile(string fileName, uint desiredAccess, uint shareMode, IntPtr securityAttributes, uint creationDisposition, uint flagsAndAttributes, IntPtr templateFile);

        [DllImport("hid.dll", SetLastError = true)]
        private static extern bool HidD_GetPreparsedData(SafeFileHandle device, out IntPtr preparsedData);

        [DllImport("hid.dll", SetLastError = true)]
        private static extern bool HidD_FreePreparsedData(IntPtr preparsedData);

        [DllImport("hid.dll", SetLastError = true)]
        private static extern int HidP_GetCaps(IntPtr preparsedData, byte[] capabilities);

        private const int HidpStatusSuccess = 0x00110000;

        // Returns HIDP_CAPS.InputReportByteLength, or 0 when it cannot be queried.
        private static int GetInputReportLength(SafeFileHandle handle)
        {
            IntPtr preparsed;
            if (!HidD_GetPreparsedData(handle, out preparsed)) return 0;
            try
            {
                byte[] caps = new byte[64];
                if (HidP_GetCaps(preparsed, caps) != HidpStatusSuccess) return 0;
                return BitConverter.ToUInt16(caps, 4);
            }
            finally
            {
                HidD_FreePreparsedData(preparsed);
            }
        }

        // ---------- Virtual XInput pad (ViGEmBus) ----------
        // While a game runs the launcher hides the real DS4 with HidHide, so the game reads only this pad.
        // Share and PS are never mapped; mute holds a neutral report while the launcher or Quick Resume is in front.

        [StructLayout(LayoutKind.Sequential)]
        private struct XusbReport
        {
            public ushort Buttons;
            public byte LeftTrigger;
            public byte RightTrigger;
            public short ThumbLX;
            public short ThumbLY;
            public short ThumbRX;
            public short ThumbRY;
        }

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern IntPtr vigem_alloc();

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern void vigem_free(IntPtr client);

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern uint vigem_connect(IntPtr client);

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern void vigem_disconnect(IntPtr client);

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern IntPtr vigem_target_x360_alloc();

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern void vigem_target_free(IntPtr target);

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern uint vigem_target_add(IntPtr client, IntPtr target);

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern uint vigem_target_remove(IntPtr client, IntPtr target);

        [DllImport("ViGEmClient.dll", CallingConvention = CallingConvention.Cdecl)]
        private static extern uint vigem_target_x360_update(IntPtr client, IntPtr target, XusbReport report);

        private const uint VigemSuccess = 0x20000000;
        private static IntPtr _vigem = IntPtr.Zero;
        private static IntPtr _vpad = IntPtr.Zero;
        private static bool _muted;
        private static int _suppress;
        private static ParsedState _lastParsed;
        private static XusbReport _lastSent;
        private static bool _hasSent;

        private static short Axis(float value)
        {
            int v = (int)Math.Round(value * 32767f);
            if (v > 32767) v = 32767;
            if (v < -32768) v = -32768;
            return (short)v;
        }

        // DS4 -> XInput. Touchpad click acts as Back; Share (Quick Resume) and PS (Home) stay with the launcher.
        private static XusbReport MapToXusb(ParsedState s)
        {
            int b = 0;
            if (s.Buttons[0]) b |= 0x0001;  // up
            if (s.Buttons[1]) b |= 0x0002;  // down
            if (s.Buttons[2]) b |= 0x0004;  // left
            if (s.Buttons[3]) b |= 0x0008;  // right
            if (s.Buttons[13]) b |= 0x0010; // options -> Start
            if (s.Buttons[17]) b |= 0x0020; // touchpad -> Back
            if (s.Buttons[14]) b |= 0x0040; // l3
            if (s.Buttons[15]) b |= 0x0080; // r3
            if (s.Buttons[8]) b |= 0x0100;  // l1 -> LB
            if (s.Buttons[9]) b |= 0x0200;  // r1 -> RB
            if (s.Buttons[5]) b |= 0x1000;  // cross -> A
            if (s.Buttons[6]) b |= 0x2000;  // circle -> B
            if (s.Buttons[4]) b |= 0x4000;  // square -> X
            if (s.Buttons[7]) b |= 0x8000;  // triangle -> Y
            XusbReport r = new XusbReport();
            r.Buttons = (ushort)b;
            r.LeftTrigger = s.L2Raw;
            r.RightTrigger = s.R2Raw;
            // DS4 Y axes grow downwards, XInput Y axes grow upwards.
            r.ThumbLX = Axis(s.Lx);
            r.ThumbLY = Axis(-s.Ly);
            r.ThumbRX = Axis(s.Rx);
            r.ThumbRY = Axis(-s.Ry);
            return r;
        }

        private static bool SameReport(XusbReport a, XusbReport b)
        {
            return a.Buttons == b.Buttons && a.LeftTrigger == b.LeftTrigger && a.RightTrigger == b.RightTrigger &&
                   a.ThumbLX == b.ThumbLX && a.ThumbLY == b.ThumbLY && a.ThumbRX == b.ThumbRX && a.ThumbRY == b.ThumbRY;
        }

        // Callers hold StateLock.
        private static void PushVirtualLocked()
        {
            if (_vpad == IntPtr.Zero) return;
            XusbReport r = (_muted || _lastParsed == null) ? new XusbReport() : MapToXusb(_lastParsed);
            // Buttons still held from the launcher UI (e.g. Cross on "Resume") reach the game only after release.
            if (_suppress != 0)
            {
                _suppress &= r.Buttons;
                r.Buttons = (ushort)(r.Buttons & ~_suppress);
            }
            if (_hasSent && SameReport(r, _lastSent)) return;
            try
            {
                if (vigem_target_x360_update(_vigem, _vpad, r) == VigemSuccess)
                {
                    _lastSent = r;
                    _hasSent = true;
                }
            }
            catch
            {
                // Driver gone: keep reading the real pad, the launcher still gets its events.
            }
        }

        private static void EmitVpad(string error)
        {
            StringBuilder sb = new StringBuilder(128);
            sb.Append("{\"t\":\"vpad\",\"active\":").Append(_vpad != IntPtr.Zero ? "true" : "false");
            sb.Append(",\"muted\":").Append(_muted ? "true" : "false");
            if (error != null)
            {
                string safe = error.Replace("\\", "/").Replace("\"", "'").Replace('\r', ' ').Replace('\n', ' ');
                sb.Append(",\"error\":\"").Append(safe).Append('"');
            }
            sb.Append('}');
            EmitLine(sb.ToString());
        }

        private static void StartVirtualLocked()
        {
            if (_vpad != IntPtr.Zero) { EmitVpad(null); return; }
            try
            {
                if (_vigem == IntPtr.Zero)
                {
                    IntPtr client = vigem_alloc();
                    if (client == IntPtr.Zero) { EmitVpad("vigem_alloc failed"); return; }
                    uint err = vigem_connect(client);
                    if (err != VigemSuccess)
                    {
                        vigem_free(client);
                        EmitVpad("ViGEmBus connect error 0x" + err.ToString("X8"));
                        return;
                    }
                    _vigem = client;
                }
                IntPtr target = vigem_target_x360_alloc();
                if (target == IntPtr.Zero) { EmitVpad("vigem_target_x360_alloc failed"); return; }
                uint addErr = vigem_target_add(_vigem, target);
                if (addErr != VigemSuccess)
                {
                    vigem_target_free(target);
                    EmitVpad("ViGEmBus add error 0x" + addErr.ToString("X8"));
                    return;
                }
                _vpad = target;
                _hasSent = false;
                PushVirtualLocked();
                EmitVpad(null);
            }
            catch (DllNotFoundException)
            {
                EmitVpad("ViGEmClient.dll not found");
            }
            catch (Exception ex)
            {
                EmitVpad(ex.GetType().Name + ": " + ex.Message);
            }
        }

        private static void StopVirtualLocked(bool report)
        {
            try
            {
                if (_vpad != IntPtr.Zero)
                {
                    vigem_target_remove(_vigem, _vpad);
                    vigem_target_free(_vpad);
                }
                if (_vigem != IntPtr.Zero)
                {
                    vigem_disconnect(_vigem);
                    vigem_free(_vigem);
                }
            }
            catch
            {
                // ViGEmClient.dll missing or driver already gone.
            }
            _vpad = IntPtr.Zero;
            _vigem = IntPtr.Zero;
            _hasSent = false;
            if (report) EmitVpad(null);
        }

        // stdin commands from the launcher. EOF means the launcher is gone: unplug the virtual pad and exit.
        private static void CommandLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    string cmd = line.Trim().ToLowerInvariant();
                    lock (StateLock)
                    {
                        if (cmd == "vpad on") StartVirtualLocked();
                        else if (cmd == "vpad off") StopVirtualLocked(true);
                        else if (cmd == "mute on" || cmd == "mute off")
                        {
                            bool mute = cmd == "mute on";
                            if (!mute && _muted && _lastParsed != null) _suppress = MapToXusb(_lastParsed).Buttons;
                            _muted = mute;
                            PushVirtualLocked();
                            EmitVpad(null);
                        }
                    }
                }
            }
            catch
            {
                // stdin broken: treat as EOF.
            }
            lock (StateLock)
            {
                StopVirtualLocked(false);
            }
            Environment.Exit(0);
        }

        private static readonly Guid HidInterfaceGuid = new Guid("4D1E55B2-F16F-11CF-88CB-001111000030");
        private const uint DigcfPresent = 0x02;
        private const uint DigcfDeviceInterface = 0x10;
        private const uint GenericRead = 0x80000000;
        private const uint GenericWrite = 0x40000000;
        private const uint FileShareReadWrite = 0x03;
        private const uint OpenExisting = 3;

        private static void EmitLine(string json)
        {
            lock (OutputLock)
            {
                try
                {
                    Console.Out.WriteLine(json);
                    Console.Out.Flush();
                }
                catch
                {
                    // stdout closed (parent exited) — terminate quietly.
                    Environment.Exit(0);
                }
            }
        }

        private static string F(float value)
        {
            return value.ToString("0.###", CultureInfo.InvariantCulture);
        }

        private static float NormStick(byte value)
        {
            float v = (value - 127.5f) / 127.5f;
            if (v > 1f) v = 1f;
            if (v < -1f) v = -1f;
            if (Math.Abs(v) < 0.02f) v = 0f;
            return v;
        }

        private sealed class ParsedState
        {
            public float Lx, Ly, Rx, Ry, L2, R2;
            public byte L2Raw, R2Raw;
            public bool[] Buttons = new bool[18];
            public int Battery = -1;
            public bool Charging;
            public bool HasBattery;
            public bool HasButtons;
        }

        // Parses one HID input report. Returns null when the report is not a DS4 gamepad report.
        private static ParsedState ParseReport(byte[] report, int length, ParsedState previous)
        {
            if (length < 10) return null;
            int id = report[0];
            int payload;
            int transportKind;
            if (id == 0x11)
            {
                if (length < 12) return null;
                payload = 3;
                transportKind = 1;
            }
            else if (id == 0x01)
            {
                payload = 1;
                transportKind = 0;
            }
            else
            {
                return null;
            }

            if (payload + 9 > length) return null;

            ParsedState s = new ParsedState();
            s.Lx = NormStick(report[payload + 0]);
            s.Ly = NormStick(report[payload + 1]);
            s.Rx = NormStick(report[payload + 2]);
            s.Ry = NormStick(report[payload + 3]);

            byte b0 = report[payload + 4];
            byte b1 = report[payload + 5];
            byte b2 = report[payload + 6];
            byte l2 = report[payload + 7];
            byte r2 = report[payload + 8];

            int hat = b0 & 0x0F;
            s.Buttons[0] = hat == 7 || hat == 0 || hat == 1; // up
            s.Buttons[1] = hat == 3 || hat == 4 || hat == 5; // down
            s.Buttons[2] = hat == 5 || hat == 6 || hat == 7; // left
            s.Buttons[3] = hat == 1 || hat == 2 || hat == 3; // right
            s.Buttons[4] = (b0 & 0x10) != 0; // square
            s.Buttons[5] = (b0 & 0x20) != 0; // cross
            s.Buttons[6] = (b0 & 0x40) != 0; // circle
            s.Buttons[7] = (b0 & 0x80) != 0; // triangle
            s.Buttons[8] = (b1 & 0x01) != 0; // l1
            s.Buttons[9] = (b1 & 0x02) != 0; // r1
            s.Buttons[10] = (b1 & 0x04) != 0 || l2 > 32; // l2
            s.Buttons[11] = (b1 & 0x08) != 0 || r2 > 32; // r2
            s.Buttons[12] = (b1 & 0x10) != 0; // share
            s.Buttons[13] = (b1 & 0x20) != 0; // options
            s.Buttons[14] = (b1 & 0x40) != 0; // l3
            s.Buttons[15] = (b1 & 0x80) != 0; // r3
            s.Buttons[16] = (b2 & 0x01) != 0; // ps
            s.Buttons[17] = (b2 & 0x02) != 0; // touchpad click
            s.HasButtons = true;
            s.L2 = l2 / 255f;
            s.R2 = r2 / 255f;
            s.L2Raw = l2;
            s.R2Raw = r2;

            // Battery status is available in full reports only.
            int statusIndex = (transportKind == 1) ? 3 + 29 : 1 + 29;
            // BT minimal 0x01 reports arrive padded to 547 bytes but carry no status data.
            bool minimalBt = transportKind == 0 && length > 64;
            if (!minimalBt && length > statusIndex + 1)
            {
                int level = report[statusIndex] & 0x0F;
                if (level > 10) level = 10;
                s.Battery = level * 10;
                s.Charging = (report[statusIndex + 1] & 0x10) != 0;
                s.HasBattery = true;
            }
            else if (previous != null)
            {
                s.Battery = previous.Battery;
                s.Charging = previous.Charging;
                s.HasBattery = previous.HasBattery;
            }
            return s;
        }

        private static string StateToJson(ParsedState s, string transport)
        {
            StringBuilder sb = new StringBuilder(360);
            sb.Append("{\"t\":\"state\",\"connected\":true,\"transport\":\"");
            sb.Append(transport);
            sb.Append("\",\"lx\":").Append(F(s.Lx));
            sb.Append(",\"ly\":").Append(F(s.Ly));
            sb.Append(",\"rx\":").Append(F(s.Rx));
            sb.Append(",\"ry\":").Append(F(s.Ry));
            sb.Append(",\"l2\":").Append(F(s.L2));
            sb.Append(",\"r2\":").Append(F(s.R2));
            sb.Append(",\"battery\":").Append(s.Battery);
            sb.Append(",\"charging\":").Append(s.Charging ? "true" : "false");
            sb.Append(",\"b\":{");
            for (int i = 0; i < ButtonNames.Length; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append('"').Append(ButtonNames[i]).Append("\":").Append(s.Buttons[i] ? '1' : '0');
            }
            sb.Append("}}");
            return sb.ToString();
        }

        private static ParsedState _lastEmitted;
        private static long _lastEmitTicks;

        private static bool SignificantlyDifferent(ParsedState a, ParsedState b)
        {
            if (a == null || b == null) return true;
            if (a.Battery != b.Battery || a.Charging != b.Charging) return true;
            for (int i = 0; i < a.Buttons.Length; i++)
            {
                if (a.Buttons[i] != b.Buttons[i]) return true;
            }
            if (Math.Abs(a.Lx - b.Lx) > 0.015f) return true;
            if (Math.Abs(a.Ly - b.Ly) > 0.015f) return true;
            if (Math.Abs(a.Rx - b.Rx) > 0.015f) return true;
            if (Math.Abs(a.Ry - b.Ry) > 0.015f) return true;
            if (Math.Abs(a.L2 - b.L2) > 0.02f) return true;
            if (Math.Abs(a.R2 - b.R2) > 0.02f) return true;
            return false;
        }

        private static List<string> FindDevicePaths()
        {
            List<string> result = new List<string>();
            Guid guid = HidInterfaceGuid;
            IntPtr set = SetupDiGetClassDevs(ref guid, IntPtr.Zero, IntPtr.Zero, DigcfPresent | DigcfDeviceInterface);
            if (set == IntPtr.Zero || set == new IntPtr(-1)) return result;
            try
            {
                // SP_DEVICE_INTERFACE_DATA: 32 bytes on x64, 28 on x86.
                int interfaceSize = (IntPtr.Size == 8) ? 32 : 28;
                IntPtr iface = Marshal.AllocHGlobal(interfaceSize);
                try
                {
                    for (uint index = 0; ; index++)
                    {
                        for (int z = 0; z < interfaceSize; z++) Marshal.WriteByte(iface, z, 0);
                        Marshal.WriteInt32(iface, 0, interfaceSize);
                        if (!SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref guid, index, iface)) break;
                        int required = 0;
                        SetupDiGetDeviceInterfaceDetail(set, iface, IntPtr.Zero, 0, out required, IntPtr.Zero);
                        if (required <= 0) continue;
                        IntPtr detail = Marshal.AllocHGlobal(required + 8);
                        try
                        {
                            for (int z = 0; z < required + 8; z++) Marshal.WriteByte(detail, z, 0);
                            int cbSize = (IntPtr.Size == 8) ? 8 : 6;
                            Marshal.WriteInt32(detail, 0, cbSize);
                            int got = 0;
                            if (!SetupDiGetDeviceInterfaceDetail(set, iface, detail, required, out got, IntPtr.Zero)) continue;
                            string path = Marshal.PtrToStringUni(new IntPtr(detail.ToInt64() + 4));
                            if (!string.IsNullOrEmpty(path) && Ds4Regex.IsMatch(path))
                            {
                                result.Add(path);
                            }
                        }
                        finally
                        {
                            Marshal.FreeHGlobal(detail);
                        }
                    }
                }
                finally
                {
                    Marshal.FreeHGlobal(iface);
                }
            }
            finally
            {
                SetupDiDestroyDeviceInfoList(set);
            }
            return result;
        }

        private static void ReaderLoop(object state)
        {
            Reader reader = (Reader)state;
            string transport = reader.Path.IndexOf("bthenum", StringComparison.OrdinalIgnoreCase) >= 0 ||
                               reader.Path.IndexOf("bth", StringComparison.OrdinalIgnoreCase) >= 0 ||
                               reader.Path.IndexOf("00001124-0000-1000-8000-00805f9b34fb", StringComparison.OrdinalIgnoreCase) >= 0 ? "bt" : "usb";
            SafeFileHandle handle = null;
            try
            {
                handle = CreateFile(reader.Path, GenericRead | GenericWrite, FileShareReadWrite, IntPtr.Zero, OpenExisting, 0, IntPtr.Zero);
                if (handle.IsInvalid)
                {
                    return;
                }
                reader.Handle = handle;
                // Bluetooth DS4 declares input reports up to 547 bytes; ReadFile rejects smaller buffers.
                int reportLength = GetInputReportLength(handle);
                if (reportLength < 64) reportLength = 1024;
                byte[] buffer = new byte[reportLength];
                ParsedState localPrevious = null;
                using (FileStream stream = new FileStream(handle, FileAccess.Read, 1, false))
                {
                    while (reader.Alive)
                    {
                        int read;
                        try
                        {
                            read = stream.Read(buffer, 0, buffer.Length);
                        }
                        catch
                        {
                            break;
                        }
                        if (read <= 0) break;
                        ParsedState parsed = ParseReport(buffer, read, localPrevious);
                        if (parsed == null) continue;
                        localPrevious = parsed;
                        lock (StateLock)
                        {
                            _transport = transport;
                            _lastParsed = parsed;
                            PushVirtualLocked();
                            long now = DateTime.UtcNow.Ticks;
                            long minInterval = TimeSpan.FromMilliseconds(12).Ticks;
                            bool first = !_bridgeConnected;
                            if (first)
                            {
                                _bridgeConnected = true;
                                _connected = true;
                                _battery = parsed.Battery;
                                _charging = parsed.Charging;
                            }
                            if (SignificantlyDifferent(_lastEmitted, parsed) && ((now - _lastEmitTicks) >= minInterval || first))
                            {
                                _lastEmitted = parsed;
                                _lastEmitTicks = now;
                                EmitLine(StateToJson(parsed, transport));
                            }
                            if (first)
                            {
                                EmitLine("{\"t\":\"device\",\"connected\":true,\"name\":\"DualShock 4\",\"transport\":\"" + transport + "\"}");
                            }
                        }
                    }
                }
            }
            catch
            {
                // Device unplugged or busy (for example DS4Windows took exclusive access).
            }
            finally
            {
                reader.Alive = false;
                if (reader.Handle != null && !reader.Handle.IsInvalid)
                {
                    try { reader.Handle.Close(); } catch { }
                }
            }
        }

        private static void ManagerLoop()
        {
            while (true)
            {
                lock (StateLock)
                {
                    for (int i = Readers.Count - 1; i >= 0; i--)
                    {
                        if (!Readers[i].Alive) Readers.RemoveAt(i);
                    }
                    if (Readers.Count == 0)
                    {
                        if (_bridgeConnected)
                        {
                            _bridgeConnected = false;
                            _connected = false;
                            _lastEmitted = null;
                            _lastParsed = null;
                            PushVirtualLocked();
                            EmitLine("{\"t\":\"device\",\"connected\":false,\"name\":\"DualShock 4\"}");
                        }
                        List<string> paths = FindDevicePaths();
                        foreach (string path in paths)
                        {
                            Reader r = new Reader();
                            r.Path = path;
                            r.Alive = true;
                            r.Thread = new Thread(ReaderLoop);
                            r.Thread.IsBackground = true;
                            r.Thread.Name = "DS4Reader";
                            Readers.Add(r);
                            r.Thread.Start(r);
                        }
                    }
                }
                Thread.Sleep(900);
            }
        }

        private static int RunSelfTest(string[] args)
        {
            if (args.Length >= 2 && args[0] == "--decode")
            {
                string hex = args[1].Replace(" ", "").Replace("-", "").Replace(",", "");
                if (hex.StartsWith("0x", StringComparison.OrdinalIgnoreCase)) hex = hex.Substring(2);
                if (hex.StartsWith("A1", StringComparison.OrdinalIgnoreCase)) hex = hex.Substring(2);
                byte[] data = new byte[hex.Length / 2];
                for (int i = 0; i < data.Length; i++) data[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
                ParsedState s = ParseReport(data, data.Length, null);
                if (s == null) { Console.WriteLine("null"); return 1; }
                Console.WriteLine(StateToJson(s, "usb"));
                return 0;
            }
            if (args.Length >= 1 && args[0] == "--self-test")
            {
                // USB synthetic report: LX right, LY up, RX center, RY center, Cross + neutral hat, R1, PS, L2 full, R2 half.
                byte[] usb = new byte[64];
                usb[0] = 0x01;
                usb[1] = 0xFF; usb[2] = 0x00; usb[3] = 128; usb[4] = 127;
                usb[5] = 0x28; // cross (0x20) + hat neutral (0x08)
                usb[6] = 0x02; // R1
                usb[7] = 0x01; // PS
                usb[8] = 0xFF; // L2
                usb[9] = 128;  // R2
                usb[30] = 0x08; // battery 80%
                usb[31] = 0x10; // charging
                ParsedState a = ParseReport(usb, usb.Length, null);
                if (a == null) return 2;
                if (Math.Abs(a.Lx - 1f) > 0.01f || Math.Abs(a.Ly + 1f) > 0.01f) return 3;
                if (!a.Buttons[5] || a.Buttons[6] || !a.Buttons[9] || !a.Buttons[16]) return 4;
                if (!a.Buttons[10] || !a.Buttons[11]) return 5;
                if (a.Battery != 80 || !a.Charging) return 6;

                // BT 0x11 report with D-pad down+right (hat 3) and Circle.
                byte[] bt = new byte[78];
                bt[0] = 0x11; bt[1] = 0xC0; bt[2] = 0x00;
                bt[3] = 0; bt[4] = 255; bt[5] = 127; bt[6] = 128;
                bt[7] = 0x43; // circle (0x40) + hat 3 (down-right)
                bt[8] = 0x00; bt[9] = 0x00; bt[10] = 0; bt[11] = 0;
                bt[32] = 0x07; // battery 70%
                bt[33] = 0x10; // charging
                ParsedState b = ParseReport(bt, bt.Length, null);
                if (b == null) return 7;
                if (!b.Buttons[1] || !b.Buttons[3] || b.Buttons[0] || b.Buttons[2]) return 8;
                if (!b.Buttons[6] || b.Buttons[5]) return 9;
                if (b.Battery != 70 || !b.Charging) return 10;
                if (Math.Abs(b.Ly - 1f) > 0.01f || Math.Abs(b.Lx + 1f) > 0.01f) return 11;

                // BT minimal 0x01 report (10 bytes).
                byte[] mini = new byte[10];
                mini[0] = 0x01; mini[1] = 128; mini[2] = 128; mini[3] = 128; mini[4] = 128;
                mini[5] = 0x88; // triangle (0x80) + neutral hat 8
                ParsedState c = ParseReport(mini, mini.Length, null);
                if (c == null || !c.Buttons[7] || c.Buttons[5]) return 12;

                // Virtual pad mapping: Share and PS must never reach the game; Y axes are inverted.
                ParsedState m = new ParsedState();
                m.Buttons[12] = true; // share
                m.Buttons[16] = true; // ps
                m.Buttons[5] = true;  // cross
                m.Ly = -1f;
                m.L2Raw = 200;
                XusbReport x = MapToXusb(m);
                if (x.Buttons != 0x1000) return 13;
                if (x.ThumbLY != 32767 || x.LeftTrigger != 200) return 14;

                Console.WriteLine(StateToJson(a, "usb"));
                Console.WriteLine("SELFTEST_OK");
                return 0;
            }
            return -1;
        }

        public static int Main(string[] args)
        {
            int test = RunSelfTest(args);
            if (test >= 0) return test;
            try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
            EmitLine("{\"t\":\"bridge\",\"ready\":true}");
            Thread manager = new Thread(ManagerLoop);
            manager.IsBackground = true;
            manager.Name = "DS4Manager";
            manager.Start();
            if (Array.IndexOf(args, "--commands") >= 0)
            {
                Thread commands = new Thread(CommandLoop);
                commands.IsBackground = true;
                commands.Name = "DS4Commands";
                commands.Start();
            }
            Thread.Sleep(Timeout.Infinite);
            return 0;
        }
    }
}
