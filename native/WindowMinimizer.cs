/*
 * WindowMinimizer.exe — tiny Win32 window helper used while a game session is active.
 *
 *   WindowMinimizer.exe minimize [--names "a.exe;b.exe"] [--exclude-names "c.exe"] [--exclude-pids "1,2"] [--exclude-paths "C:\\Dir;D:\\Dir2"]
 *       Without --names every visible, titled, non-minimized top-level window is considered (except excluded
 *       processes and system shell windows). With --names only windows of the listed processes are minimized.
 *       Prints JSON: {"ok":true,"minimized":N,"windows":[{"pid":1,"name":"a.exe","title":"..."}]}
 *
 *   WindowMinimizer.exe probe [--pids "1,2"] [--names "a.exe"] [--min-size 200]
 *       Lists real top-level windows (visible, not cloaked, not tool windows, at least min-size px wide and
 *       high) of the given processes, including minimized ones. Used to wait until the game window exists.
 *       Prints JSON: {"ok":true,"count":N,"foregroundPid":P,"windows":[{"hwnd":H,"pid":1,"name":"a.exe",
 *       "title":"...","minimized":false,"foreground":true,"width":1920,"height":1080}]}
 *
 *   WindowMinimizer.exe hide  [--pids "1,2"] [--names "a.exe"]   minimizes the windows (game -> launcher)
 *   WindowMinimizer.exe focus [--pids "1,2"] [--names "a.exe"]   restores and activates the largest window
 *   WindowMinimizer.exe foreground                               prints the foreground window's pid/name
 *
 * Compiled with the .NET Framework 4.x csc.exe bundled with Windows (see tools/build-winhelper.js).
 */
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class WindowMinimizer
{
    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct WPPOINT { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct WINDOWPLACEMENT
    {
        public int length;
        public int flags;
        public int showCmd;
        public WPPOINT ptMinPosition;
        public WPPOINT ptMaxPosition;
        public RECT rcNormalPosition;
    }

    [DllImport("user32.dll")] private static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] private static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int index);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int dwProcessId);
    [DllImport("user32.dll")] private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);

    private const int GWL_EXSTYLE = -20;
    private const long WS_EX_TOOLWINDOW = 0x00000080L;
    private const uint GW_OWNER = 4;
    private const int DWMWA_CLOAKED = 14;
    private const int SW_SHOW = 5;
    private const int SW_MINIMIZE = 6;
    private const int SW_SHOWMINNOACTIVE = 7;
    private const int SW_RESTORE = 9;
    private const byte VK_MENU = 0x12;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const int ASFW_ANY = -1;

    private static readonly HashSet<string> SkipClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
        "ApplicationManager_ImmersiveShellWindow", "MultitaskingViewFrame", "ForegroundStaging",
        "TaskListThumbnailWnd", "XamlExplorerHostIslandWindow", "Windows.UI.Core.CoreWindow",
        "IME", "MSCTFIME UI", "SysShadow", "tooltips_class32", "#32768", "CicLoaderWndClass",
    };

    private sealed class WindowInfo
    {
        public IntPtr Hwnd;
        public uint Pid;
        public string Name;
        public string Title;
        public bool Minimized;
        public int Width;
        public int Height;
        // Sort key: current size, or the restored size for minimized windows.
        public long Area;
        public int Order;
    }

    private sealed class Options
    {
        public HashSet<string> Names;
        public HashSet<uint> Pids;
        public HashSet<string> ExcludeNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        public HashSet<uint> ExcludePids = new HashSet<uint>();
        public List<string> ExcludePaths = new List<string>();
        public int MinSize = 200;
    }

    private static string NormalizeName(string raw)
    {
        string n = (raw ?? "").Trim().ToLowerInvariant();
        if (n.Length == 0) return "";
        if (!n.EndsWith(".exe", StringComparison.Ordinal)) n += ".exe";
        return n;
    }

    private static string NormalizePath(string raw)
    {
        string p = (raw ?? "").Trim().Trim('"');
        if (p.Length == 0) return "";
        try { p = System.IO.Path.GetFullPath(p); } catch { }
        return p.TrimEnd('\\', '/');
    }

    private static HashSet<uint> ParsePids(string v, HashSet<uint> into)
    {
        foreach (string part in v.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries))
        {
            uint pid;
            if (uint.TryParse(part.Trim(), out pid) && pid > 0) into.Add(pid);
        }
        return into;
    }

    private static HashSet<string> ParseNames(string v, HashSet<string> into)
    {
        foreach (string part in v.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
        {
            string n = NormalizeName(part);
            if (n.Length > 0) into.Add(n);
        }
        return into;
    }

    private static Options ParseOptions(string[] args)
    {
        Options opt = new Options();
        for (int i = 1; i < args.Length; i++)
        {
            string a = args[i].ToLowerInvariant();
            string v = i + 1 < args.Length ? args[++i] : "";
            if (a == "--names") opt.Names = ParseNames(v, new HashSet<string>(StringComparer.OrdinalIgnoreCase));
            else if (a == "--pids") opt.Pids = ParsePids(v, new HashSet<uint>());
            else if (a == "--exclude-names") ParseNames(v, opt.ExcludeNames);
            else if (a == "--exclude-pids") ParsePids(v, opt.ExcludePids);
            else if (a == "--min-size")
            {
                int s;
                if (int.TryParse(v.Trim(), out s) && s >= 0) opt.MinSize = s;
            }
            else if (a == "--exclude-paths")
            {
                foreach (string part in v.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    string p = NormalizePath(part);
                    if (p.Length > 0) opt.ExcludePaths.Add(p);
                }
            }
        }
        return opt;
    }

    private static int Main(string[] args)
    {
        try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
        string mode = args.Length > 0 ? args[0].ToLowerInvariant() : "";
        try
        {
            if (mode == "--version") { Console.WriteLine("WindowMinimizer 1.1"); return 0; }
            if (mode == "foreground") return RunForeground();
            Options opt = ParseOptions(args);
            if (mode == "minimize") return RunMinimize(opt);
            if (mode == "probe" || mode == "hide" || mode == "focus")
            {
                bool hasTarget = (opt.Pids != null && opt.Pids.Count > 0) || (opt.Names != null && opt.Names.Count > 0);
                if (!hasTarget) { Console.WriteLine("{\"ok\":false,\"error\":\"no-target\"}"); return 1; }
                if (mode == "probe") return RunProbe(opt);
                if (mode == "hide") return RunHide(opt);
                return RunFocus(opt);
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine("{\"ok\":false,\"error\":\"" + Esc(ex.Message) + "\"}");
            return 1;
        }
        Console.WriteLine("{\"ok\":false,\"error\":\"usage\"}");
        return 1;
    }

    // ---------- shared enumeration ----------

    private static bool IsRealTopLevel(IntPtr hWnd)
    {
        if (!IsWindowVisible(hWnd)) return false;
        if (GetWindow(hWnd, GW_OWNER) != IntPtr.Zero) return false;
        long exStyle = GetWindowLongPtr(hWnd, GWL_EXSTYLE).ToInt64();
        if ((exStyle & WS_EX_TOOLWINDOW) != 0) return false;
        int cloaked = 0;
        try
        {
            if (DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0) return false;
        }
        catch { }
        StringBuilder cls = new StringBuilder(256);
        if (GetClassName(hWnd, cls, cls.Capacity) > 0 && SkipClasses.Contains(cls.ToString())) return false;
        return true;
    }

    private static string TitleOf(IntPtr hWnd)
    {
        int len = GetWindowTextLength(hWnd);
        if (len <= 0) return "";
        StringBuilder title = new StringBuilder(Math.Min(len + 2, 512));
        GetWindowText(hWnd, title, title.Capacity);
        return title.ToString();
    }

    private static readonly Dictionary<uint, string> NameCache = new Dictionary<uint, string>();

    private static string ProcessNameOf(uint pid)
    {
        string name;
        if (NameCache.TryGetValue(pid, out name)) return name;
        try { name = NormalizeName(Process.GetProcessById((int)pid).ProcessName); }
        catch { name = ""; }
        NameCache[pid] = name;
        return name;
    }

    /** Real top-level windows (minimized ones included) of the target pids/names, largest first. */
    private static List<WindowInfo> CollectTargets(Options opt)
    {
        List<WindowInfo> found = new List<WindowInfo>();
        EnumWindowsProc callback = delegate(IntPtr hWnd, IntPtr lParam)
        {
            try
            {
                if (!IsRealTopLevel(hWnd)) return true;
                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (pid == 0) return true;
                bool byPid = opt.Pids != null && opt.Pids.Contains(pid);
                string name = ProcessNameOf(pid);
                bool byName = !byPid && opt.Names != null && name.Length > 0 && opt.Names.Contains(name);
                if (!byPid && !byName) return true;

                bool minimized = IsIconic(hWnd);
                int w = 0, h = 0;
                RECT r;
                if (!minimized && GetWindowRect(hWnd, out r)) { w = r.Right - r.Left; h = r.Bottom - r.Top; }
                // A minimized window has no meaningful rect; it still counts as an existing game window.
                if (!minimized && (w < opt.MinSize || h < opt.MinSize)) return true;

                WindowInfo wi = new WindowInfo();
                wi.Hwnd = hWnd; wi.Pid = pid; wi.Name = name; wi.Title = TitleOf(hWnd);
                wi.Minimized = minimized; wi.Width = w; wi.Height = h;
                wi.Area = (long)w * h;
                if (minimized)
                {
                    // After PS every game window is minimized: rank them by their restored size so focus
                    // goes to the main game window, not a helper window.
                    WINDOWPLACEMENT wp = new WINDOWPLACEMENT();
                    wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                    if (GetWindowPlacement(hWnd, ref wp))
                    {
                        long nw = wp.rcNormalPosition.Right - wp.rcNormalPosition.Left;
                        long nh = wp.rcNormalPosition.Bottom - wp.rcNormalPosition.Top;
                        if (nw > 0 && nh > 0) wi.Area = nw * nh;
                    }
                }
                wi.Order = found.Count;
                found.Add(wi);
            }
            catch { }
            return true;
        };
        EnumWindows(callback, IntPtr.Zero);
        GC.KeepAlive(callback);
        found.Sort(delegate(WindowInfo a, WindowInfo b)
        {
            int byArea = b.Area.CompareTo(a.Area);
            if (byArea != 0) return byArea;
            // List.Sort is unstable: keep the EnumWindows (z-order) order for equal sizes.
            return a.Order.CompareTo(b.Order);
        });
        return found;
    }

    private static uint ForegroundPid(out IntPtr fg)
    {
        fg = GetForegroundWindow();
        uint pid = 0;
        if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out pid);
        return pid;
    }

    private static void AppendWindows(StringBuilder json, List<WindowInfo> list, IntPtr fg)
    {
        json.Append("\"windows\":[");
        for (int i = 0; i < list.Count; i++)
        {
            if (i > 0) json.Append(',');
            WindowInfo w = list[i];
            json.Append("{\"hwnd\":").Append(w.Hwnd.ToInt64())
                .Append(",\"pid\":").Append(w.Pid)
                .Append(",\"name\":\"").Append(Esc(w.Name))
                .Append("\",\"title\":\"").Append(Esc(w.Title))
                .Append("\",\"minimized\":").Append(w.Minimized ? "true" : "false")
                .Append(",\"foreground\":").Append(w.Hwnd == fg ? "true" : "false")
                .Append(",\"width\":").Append(w.Width)
                .Append(",\"height\":").Append(w.Height).Append('}');
        }
        json.Append(']');
    }

    // ---------- modes ----------

    private static int RunForeground()
    {
        IntPtr fg;
        uint pid = ForegroundPid(out fg);
        string name = pid > 0 ? ProcessNameOf(pid) : "";
        Console.WriteLine("{\"ok\":true,\"hwnd\":" + fg.ToInt64() + ",\"pid\":" + pid + ",\"name\":\"" + Esc(name) + "\",\"title\":\"" + Esc(fg != IntPtr.Zero ? TitleOf(fg) : "") + "\"}");
        return 0;
    }

    private static int RunProbe(Options opt)
    {
        List<WindowInfo> list = CollectTargets(opt);
        IntPtr fg;
        uint fgPid = ForegroundPid(out fg);
        StringBuilder json = new StringBuilder();
        json.Append("{\"ok\":true,\"count\":").Append(list.Count).Append(",\"foregroundPid\":").Append(fgPid).Append(',');
        AppendWindows(json, list, fg);
        json.Append('}');
        Console.WriteLine(json.ToString());
        return 0;
    }

    private static int RunHide(Options opt)
    {
        List<WindowInfo> list = CollectTargets(opt);
        int count = 0;
        foreach (WindowInfo w in list)
        {
            if (w.Minimized) continue;
            // SW_MINIMIZE (not MINNOACTIVE) also hands activation to the next window, i.e. the launcher.
            if (ShowWindowAsync(w.Hwnd, SW_MINIMIZE)) count++;
        }
        Console.WriteLine("{\"ok\":true,\"hidden\":" + count + ",\"count\":" + list.Count + "}");
        return 0;
    }

    private static int RunFocus(Options opt)
    {
        List<WindowInfo> list = CollectTargets(opt);
        if (list.Count == 0) { Console.WriteLine("{\"ok\":false,\"error\":\"no-window\",\"count\":0}"); return 0; }
        // Prefer the largest non-minimized window; otherwise the first minimized one (rect unknown).
        WindowInfo target = list[0];
        IntPtr hWnd = target.Hwnd;

        if (IsIconic(hWnd)) ShowWindow(hWnd, SW_RESTORE);
        else ShowWindow(hWnd, SW_SHOW);

        bool ok = ForceForeground(hWnd);
        for (int i = 0; i < 6 && !ok; i++)
        {
            Thread.Sleep(60);
            ok = ForceForeground(hWnd);
        }
        Console.WriteLine("{\"ok\":true,\"focused\":" + (ok ? "true" : "false") + ",\"pid\":" + target.Pid + ",\"count\":" + list.Count + "}");
        return 0;
    }

    /** Works around the foreground lock: synthetic Alt tap + temporary input attachment. */
    private static bool ForceForeground(IntPtr hWnd)
    {
        if (GetForegroundWindow() == hWnd) return true;
        try { AllowSetForegroundWindow(ASFW_ANY); } catch { }
        IntPtr fg = GetForegroundWindow();
        uint fgPid;
        uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
        uint targetPid;
        uint targetThread = GetWindowThreadProcessId(hWnd, out targetPid);
        uint self = GetCurrentThreadId();
        bool attachedFg = false, attachedTarget = false;
        try
        {
            keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
            keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
            if (fgThread != 0 && fgThread != self) attachedFg = AttachThreadInput(self, fgThread, true);
            if (targetThread != 0 && targetThread != self && targetThread != fgThread) attachedTarget = AttachThreadInput(self, targetThread, true);
            BringWindowToTop(hWnd);
            SetForegroundWindow(hWnd);
        }
        catch { }
        finally
        {
            if (attachedFg) AttachThreadInput(self, fgThread, false);
            if (attachedTarget) AttachThreadInput(self, targetThread, false);
        }
        return GetForegroundWindow() == hWnd;
    }

    private static int RunMinimize(Options opt)
    {
        List<WindowInfo> minimized = new List<WindowInfo>();
        EnumWindowsProc callback = delegate(IntPtr hWnd, IntPtr lParam)
        {
            try
            {
                if (IsIconic(hWnd) || !IsRealTopLevel(hWnd)) return true;
                if (GetWindowTextLength(hWnd) <= 0) return true;

                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (pid == 0) return true;

                string name = null;
                string path = null;
                try
                {
                    Process p = Process.GetProcessById((int)pid);
                    name = NormalizeName(p.ProcessName);
                    try { path = p.MainModule.FileName; } catch { path = null; }
                }
                catch { return true; }
                if (name == null || name.Length == 0) return true;

                if (opt.ExcludePids.Contains(pid) || opt.ExcludeNames.Contains(name)) return true;
                if (opt.Names != null && !opt.Names.Contains(name)) return true;

                if (!string.IsNullOrEmpty(path) && opt.ExcludePaths.Count > 0)
                {
                    string full = NormalizePath(path);
                    for (int i = 0; i < opt.ExcludePaths.Count; i++)
                    {
                        string prefix = opt.ExcludePaths[i];
                        if (prefix.Length == 0) continue;
                        if (full.Equals(prefix, StringComparison.OrdinalIgnoreCase) ||
                            full.StartsWith(prefix + "\\", StringComparison.OrdinalIgnoreCase) ||
                            full.StartsWith(prefix + "/", StringComparison.OrdinalIgnoreCase))
                        {
                            return true;
                        }
                    }
                }

                // SW_SHOWMINNOACTIVE keeps the foreground game/window active while minimizing the window.
                if (ShowWindowAsync(hWnd, SW_SHOWMINNOACTIVE))
                {
                    WindowInfo wi = new WindowInfo();
                    wi.Pid = pid;
                    wi.Name = name;
                    wi.Title = TitleOf(hWnd);
                    minimized.Add(wi);
                }
            }
            catch { /* never fail the whole enumeration because of one window */ }
            return true;
        };

        EnumWindows(callback, IntPtr.Zero);
        GC.KeepAlive(callback);

        StringBuilder json = new StringBuilder();
        json.Append("{\"ok\":true,\"minimized\":").Append(minimized.Count).Append(",\"windows\":[");
        for (int i = 0; i < minimized.Count; i++)
        {
            if (i > 0) json.Append(',');
            WindowInfo w = minimized[i];
            json.Append("{\"pid\":").Append(w.Pid)
                .Append(",\"name\":\"").Append(Esc(w.Name))
                .Append("\",\"title\":\"").Append(Esc(w.Title)).Append("\"}");
        }
        json.Append("]}");
        Console.WriteLine(json.ToString());
        return 0;
    }

    private static string Esc(string s)
    {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.Length + 8);
        foreach (char c in s)
        {
            if (c == '\\') sb.Append("\\\\");
            else if (c == '"') sb.Append("\\\"");
            else if (c == '\n') sb.Append("\\n");
            else if (c == '\r') sb.Append("\\r");
            else if (c == '\t') sb.Append("\\t");
            else if (c < 32 || c > 126) sb.Append("\\u").Append(((int)c).ToString("x4"));
            else sb.Append(c);
        }
        return sb.ToString();
    }
}
