using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// An owned pane of the transparent guide. Only fixed transport commands cross the pipe.
class XpcMusic : Form {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint affinity);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    class OwnerHandle : IWin32Window { public IntPtr Handle { get; set; } }
    readonly WebView2 player = new WebView2 { Dock = DockStyle.Fill };
    readonly Label status = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter };
    readonly Label hint = new Label {
        Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Visible = false,
        BackColor = Color.FromArgb(16, 18, 21), ForeColor = Color.FromArgb(185, 190, 196), Font = new Font("Segoe UI", 9),
        Text = "✕ Enter   ○ Exit   ▲ Space   □ Back   ← → Tab   ↑ ↓ Scroll   L1 R1 Page   L2 R2 Top/Bottom"
    };
    readonly Timer poll = new Timer { Interval = 1500 };
    readonly Timer cursorRetry = new Timer { Interval = 800 };
    readonly TableLayoutPanel layout;
    readonly string site, folder;
    WebView2 popup;
    IntPtr inputHost;
    bool polling, exiting, wantCursor, cursorReady;
    float curX, curY, curMaxX = 800, curMaxY = 600, curScale = 1;
    static readonly System.Globalization.CultureInfo INV = System.Globalization.CultureInfo.InvariantCulture;
    string last;

    // ---------- run with the user's normal privileges ----------
    // WebView2 cannot start its browser process from an elevated host when explorer.exe is absent
    // (shell mode replaces the Windows shell): it normally drops privileges through the shell.
    // When the shell is gone, this helper is relaunched with the ordinary user token of an already
    // running non-elevated process, so WebView2 can call CreateProcess directly and keeps working.

    [StructLayout(LayoutKind.Sequential)] struct TOKEN_ELEVATION { public int TokenIsElevated; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO {
        public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr token, int cls, out TOKEN_ELEVATION info, int len, out int ret);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr token, int cls, IntPtr info, int len, out int ret);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool ConvertSidToStringSid(IntPtr sid, out string str);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool DuplicateTokenEx(IntPtr token, uint access, IntPtr attrs, int impersonation, int type, out IntPtr dup);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessWithTokenW(IntPtr token, uint logonFlags, string app, string cmd, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    static void Log(string folder, string s) {
        try {
            System.IO.Directory.CreateDirectory(folder);
            System.IO.File.AppendAllText(System.IO.Path.Combine(folder, "pane.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + s + "\r\n");
        } catch { }
    }
    void Log(string s) { Log(folder, s); }

    static bool TokenElevated(IntPtr token) {
        int size;
        TOKEN_ELEVATION elev;
        return GetTokenInformation(token, 20 /* TokenElevation */, out elev, Marshal.SizeOf(typeof(TOKEN_ELEVATION)), out size) && elev.TokenIsElevated != 0;
    }

    /** Primary token of the same user at normal (non-elevated) integrity, borrowed from a running process. */
    static IntPtr UserToken() {
        var me = System.Security.Principal.WindowsIdentity.GetCurrent();
        int session = System.Diagnostics.Process.GetCurrentProcess().SessionId;
        var order = new[] { "sihost", "taskhostw", "ctfmon", "dwm", "explorer", "TextInputHost", "RuntimeBroker" };
        var procs = new System.Collections.Generic.List<System.Diagnostics.Process>(System.Diagnostics.Process.GetProcesses());
        procs.Sort((a, b) => {
            int ia = Array.IndexOf(order, a.ProcessName), ib = Array.IndexOf(order, b.ProcessName);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
        });
        foreach (var p in procs) {
            try {
                if (p.SessionId != session) continue;
                IntPtr proc = OpenProcess(0x1000 /* query limited */, false, p.Id);
                if (proc == IntPtr.Zero) continue;
                try {
                    IntPtr token;
                    if (!OpenProcessToken(proc, 0x0002 /* duplicate */ | 0x0008 /* query */, out token)) continue;
                    try {
                        if (TokenElevated(token)) continue;
                        int size;
                        IntPtr buf = Marshal.AllocHGlobal(256);
                        try {
                            if (!GetTokenInformation(token, 1 /* TokenUser */, buf, 256, out size)) continue;
                            string sid;
                            if (!ConvertSidToStringSid(Marshal.ReadIntPtr(buf), out sid) || sid != me.User.Value) continue;
                        } finally { Marshal.FreeHGlobal(buf); }
                        IntPtr primary;
                        if (DuplicateTokenEx(token, 0x02000000 /* maximum allowed */, IntPtr.Zero, 2 /* impersonation */, 1 /* primary */, out primary)) return primary;
                    } finally { CloseHandle(token); }
                } finally { CloseHandle(proc); }
            } catch { }
        }
        return IntPtr.Zero;
    }

    static string LinkPort(string[] args) {
        foreach (var a in args) if (a.StartsWith("--music-link=")) return a.Substring(13);
        return "";
    }

    /** De-elevated copy: stdin/stdout are bridged over a loopback socket opened by the elevated stub. */
    static bool AttachLink(string port, string folder) {
        try {
            var client = new System.Net.Sockets.TcpClient();
            var connect = client.ConnectAsync("127.0.0.1", int.Parse(port));
            if (!connect.Wait(5000)) { Log(folder, "attach timeout"); return false; }
            var stream = client.GetStream();
            Console.SetIn(new System.IO.StreamReader(stream));
            Console.SetOut(new System.IO.StreamWriter(stream) { AutoFlush = true });
            return true;
        } catch (Exception e) { Log(folder, "attach failed " + e.GetType().Name + " " + e.Message); return false; }
    }

    /** Elevated without a shell (shell mode): starts a normal-privilege copy bridged over loopback and waits for it. */
    static bool RunAsUser(string[] args) {
        IntPtr token;
        if (!OpenProcessToken(GetCurrentProcess(), 0x0008 /* query */, out token)) return false;
        try {
            if (!TokenElevated(token)) return false;
        } finally { CloseHandle(token); }
        IntPtr primary = UserToken();
        if (primary == IntPtr.Zero) { Log(args[1], "elevated: no user token"); return false; }
        Log(args[1], "elevated: delegating");
        var listener = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        try {
            listener.Start();
            int port = ((System.Net.IPEndPoint)listener.LocalEndpoint).Port;
            var si = new STARTUPINFO();
            si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
            string exe = Application.ExecutablePath;
            var cmd = new System.Text.StringBuilder("\"").Append(exe).Append("\"");
            foreach (var a in args) cmd.Append(" \"").Append(a.Replace("\"", "")).Append("\"");
            cmd.Append(" \"--music-link=").Append(port).Append("\"");
            PROCESS_INFORMATION pi;
            // Handles are not inherited by CreateProcessWithTokenW: the child talks to us over loopback instead.
            if (!CreateProcessWithTokenW(primary, 0, exe, cmd.ToString(), 0x08000000 /* no console */, IntPtr.Zero, null, ref si, out pi)) { Log(args[1], "elevated: create failed " + Marshal.GetLastWin32Error()); return false; }
            CloseHandle(pi.hThread);
            try {
                var accept = listener.AcceptTcpClientAsync();
                if (!accept.Wait(15000)) { Log(args[1], "elevated: child did not connect"); return true; }
                using (var client = accept.Result)
                using (var stream = client.GetStream()) {
                    var toChild = new System.IO.StreamWriter(stream) { AutoFlush = true };
                    var fromChild = new System.IO.StreamReader(stream);
                    var pump = new System.Threading.Thread(() => {
                        try { string line; while ((line = Console.In.ReadLine()) != null) toChild.WriteLine(line); } catch { }
                        try { stream.Close(); } catch { }
                    });
                    pump.IsBackground = true;
                    pump.Start();
                    try { string line; while ((line = fromChild.ReadLine()) != null) Console.Out.WriteLine(line); } catch { }
                }
            } finally {
                WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
                CloseHandle(pi.hProcess);
            }
            return true;
        } finally { listener.Stop(); CloseHandle(primary); }
    }

    [STAThread] static void Main(string[] args) {
        string link = LinkPort(args);
        Log(args[1], "start pid=" + System.Diagnostics.Process.GetCurrentProcess().Id + " link=" + link);
        if (link != "") {
            if (!AttachLink(link, args[1])) return;
        } else {
            try { if (RunAsUser(args)) return; } catch (Exception e) { Log(args[1], "delegate crashed " + e); }
            Console.SetOut(new System.IO.StreamWriter(Console.OpenStandardOutput(), new System.Text.UTF8Encoding(false)) { AutoFlush = true });
            Console.SetIn(new System.IO.StreamReader(Console.OpenStandardInput(), System.Text.Encoding.UTF8));
        }
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        using (var pane = new XpcMusic(args)) {
            pane.FormClosed += delegate { Application.ExitThread(); };
            if (link != "") {
                // A normal-privilege window cannot own the elevated guide window (UIPI): stay unowned, TopMost.
                pane.Show();
            } else {
                try { pane.Show(new OwnerHandle { Handle = new IntPtr(long.Parse(args[2])) }); }
                catch { pane.Show(); }
            }
            Application.Run();
        }
    }
    XpcMusic(string[] args) {
        site = args[0] == "spotify" ? "https://open.spotify.com/" : "https://soundcloud.com/";
        folder = args[1];
        Text = "X-GAME Music";
        StartPosition = FormStartPosition.Manual;
        FormBorderStyle = FormBorderStyle.None;
        TopMost = true;
        ShowInTaskbar = false;
        BackColor = Color.FromArgb(24, 26, 29);
        ForeColor = Color.White;
        Font = new Font("Segoe UI", 13);
        status.Text = "X-GAME Music   ·   …";
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2 };
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 0));
        this.layout = layout;
        layout.Controls.Add(player, 0, 0);
        layout.Controls.Add(hint, 0, 1);
        Controls.Add(layout);
        Controls.Add(status);
        status.BringToFront();
        Bounds = new Rectangle(int.Parse(args[3]), int.Parse(args[4]), int.Parse(args[5]), int.Parse(args[6]));
        cursorRetry.Tick += async (s, e) => {
            if (!wantCursor) { cursorRetry.Stop(); return; }
            if (cursorReady) { cursorRetry.Stop(); return; }
            await CursorStart();
        };
        Shown += async delegate {
            Raise();
            SetWindowDisplayAffinity(Handle, 0x11);
            ReadCommands();
            try {
                Log("shown, creating WebView2 environment");
                var env = await CoreWebView2Environment.CreateAsync(null, folder);
                Log("environment ok");
                await Init(player, env);
                Log("controller ok");
                player.CoreWebView2.NewWindowRequested += async (s, e) => {
                    using (var hold = e.GetDeferral()) {
                        e.Handled = true;
                        if (popup != null || (!Allowed(e.Uri) && e.Uri != "about:blank")) return;
                        try {
                            popup = new WebView2 { Dock = DockStyle.Fill };
                            Controls.Add(popup);
                            popup.BringToFront();
                            inputHost = IntPtr.Zero;
                            await Init(popup, env);
                            popup.CoreWebView2.NewWindowRequested += (o, a) => a.Handled = true;
                            popup.CoreWebView2.WindowCloseRequested += delegate { ClosePopup(); };
                            e.NewWindow = popup.CoreWebView2;
                            cursorReady = false;
                            if (wantCursor) cursorRetry.Start();
                        } catch { ClosePopup(); Console.WriteLine("error"); }
                    }
                };
                player.NavigationCompleted += (s, e) => {
                    status.Visible = !e.IsSuccess;
                    Log("navigation " + (e.IsSuccess ? "ready" : e.WebErrorStatus.ToString()));
                    // The injected cursor is gone after a navigation: re-create it if pad control is on.
                    cursorReady = false;
                    if (wantCursor) cursorRetry.Start();
                    if (!e.IsSuccess) { status.Text = e.WebErrorStatus.ToString(); Console.WriteLine("error"); }
                    else Console.WriteLine("ready");
                };
                player.CoreWebView2.Navigate(site);
                poll.Tick += async delegate { await Report(); };
                poll.Start();
                if (wantCursor) await CursorStart();
            } catch (Exception e) { Log("runtime: " + e.GetType().Name + ": " + e.Message); Console.WriteLine("runtime"); Exit(); }
        };
        FormClosing += (s, e) => { if (!exiting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); Console.WriteLine("hidden"); } };
    }
    static bool Allowed(string url) {
        Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u) || u.Scheme != "https" || !u.IsDefaultPort) return false;
        foreach (var domain in new [] { "spotify.com", "soundcloud.com", "accounts.google.com", "appleid.apple.com", "account.apple.com", "facebook.com" })
            if (u.Host == domain || u.Host.EndsWith("." + domain, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }
    async Task Init(WebView2 view, CoreWebView2Environment env) {
        await view.EnsureCoreWebView2Async(env);
        var core = view.CoreWebView2;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.NavigationStarting += (s, e) => { if (!Allowed(e.Uri) && e.Uri != "about:blank") e.Cancel = true; };
        core.DownloadStarting += (s, e) => e.Cancel = true;
        core.LaunchingExternalUriScheme += (s, e) => e.Cancel = true;
        core.PermissionRequested += (s, e) => { if (e.PermissionKind != CoreWebView2PermissionKind.Autoplay) e.State = CoreWebView2PermissionState.Deny; };
        view.ZoomFactor = Math.Max(.45, Math.Min(1, ClientSize.Width * 96.0 / view.DeviceDpi / 1080));
    }
    void ClosePopup() {
        if (popup == null) return;
        popup.Dispose(); popup = null;
        inputHost = IntPtr.Zero;
        player.Focus();
    }
    async Task Report() {
        if (polling || player.CoreWebView2 == null) return;
        polling = true;
        try {
            var data = await player.ExecuteScriptAsync(@"(()=>{const m=navigator.mediaSession, t=m?.metadata;
                const label=s=>document.querySelector(s)?.textContent?.trim()||'';
                return {title:(t?.title||label('[data-testid=context-item-link],.playbackSoundBadge__titleLink span[aria-hidden=true]')).slice(0,120),
                    artist:(t?.artist||label('[data-testid=context-item-info-artist],.playbackSoundBadge__lightLink')).slice(0,100),
                    playing:m?.playbackState==='playing'||!!document.querySelector('.playControl.playing')};})()");
            if (data != last) { last = data; Console.WriteLine(data); }
        } catch { } finally { polling = false; }
    }
    void Exit() { exiting = true; poll.Stop(); Close(); }
    /** Keeps the pane at the top of the topmost band (the guide lowers its own band while the pane is open). */
    void Raise() { try { SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0003 | 0x0010); } catch { } }

    // ---------- virtual cursor (pad -> mouse) ----------

    static int MouseParam(int x, int y) { return (y << 16) | (x & 0xFFFF); }

    WebView2 Active() { return popup ?? player; }

    void Page(string js) {
        var view = Active();
        if (view.CoreWebView2 == null) return;
        view.ExecuteScriptAsync(js);
    }

    /** Injects the on-page cursor and reads the viewport size, DPI scale and zoom of the page. */
    async Task CursorStart() {
        wantCursor = true;
        hint.Text = "◉ Move   ✕ Click   ○ Exit   ▲ Play   □ Keyboard   L1/R1 Track   L2/R2 Scroll";
        hint.Visible = true;
        layout.RowStyles[1].Height = 34;
        var view = Active();
        if (view.CoreWebView2 == null) { cursorRetry.Start(); return; }
        try {
            var res = await view.ExecuteScriptAsync(
                "(()=>{let el=document.getElementById('__xpc_cursor');" +
                "if(!el){el=document.createElement('div');el.id='__xpc_cursor';" +
                "el.style.cssText='position:fixed;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border:2px solid #fff;border-radius:50%;background:rgba(0,0,0,.35);box-shadow:0 0 0 2px rgba(0,0,0,.6),0 2px 10px rgba(0,0,0,.7);z-index:2147483647;pointer-events:none;will-change:transform';" +
                "document.documentElement.appendChild(el);}" +
                "el.style.display='block';window.__xpcCur=(x,y)=>{el.style.transform='translate('+x+'px,'+y+'px)'};" +
                "return innerWidth+','+innerHeight+','+devicePixelRatio;})()");
            var parts = res.Trim('"').Split(',');
            try {
                curMaxX = Math.Max(0, float.Parse(parts[0], INV) - 20);
                curMaxY = Math.Max(0, float.Parse(parts[1], INV) - 20);
                curScale = float.Parse(parts[2], INV);
            } catch { curMaxX = 800; curMaxY = 600; curScale = 1; }
            cursorReady = true;
            cursorRetry.Stop();
            curX = curMaxX / 2;
            curY = curMaxY / 2;
            Log("cursor start " + curX.ToString(INV) + "," + curY.ToString(INV) + " scale=" + curScale.ToString(INV));
            CursorApply();
        } catch (Exception e) {
            // The page is still navigating: retry shortly.
            Log("cursor retry: " + e.GetType().Name + " " + e.Message);
            cursorRetry.Start();
        }
    }

    /** Moves the visual cursor and reports the same position to the page as a real mouse move. */
    void CursorApply() {
        Page("window.__xpcCur && __xpcCur(" + curX.ToString(INV) + "," + curY.ToString(INV) + ")");
        PostMessage(InputHost(), 0x0200 /* WM_MOUSEMOVE */, IntPtr.Zero, (IntPtr)MouseParam((int)Math.Round(curX * curScale), (int)Math.Round(curY * curScale)));
    }

    void CursorMove(float dx, float dy) {
        curX = Math.Max(0, Math.Min(curMaxX, curX + dx));
        curY = Math.Max(0, Math.Min(curMaxY, curY + dy));
        CursorApply();
    }

    void CursorClick() {
        int x = (int)Math.Round(curX * curScale), y = (int)Math.Round(curY * curScale);
        Log("click " + x + "," + y);
        var h = InputHost();
        PostMessage(h, 0x0200, IntPtr.Zero, (IntPtr)MouseParam(x, y));
        PostMessage(h, 0x0201 /* WM_LBUTTONDOWN */, (IntPtr)1, (IntPtr)MouseParam(x, y));
        PostMessage(h, 0x0202 /* WM_LBUTTONUP */, IntPtr.Zero, (IntPtr)MouseParam(x, y));
    }

    void CursorHide() {
        wantCursor = false;
        cursorReady = false;
        cursorRetry.Stop();
        hint.Visible = false;
        layout.RowStyles[1].Height = 0;
        Page("var e=document.getElementById('__xpc_cursor');if(e)e.style.display='none'");
    }

    // ---------- pad input forwarded by the guide ----------
    // Real key messages are posted to WebView2's Chromium widget, so Tab traversal, Enter,
    // scrolling and the sites' own shortcuts behave exactly like keyboard input.

    IntPtr InputHost() {
        if (inputHost != IntPtr.Zero) return inputHost;
        var root = popup != null ? popup.Handle : player.Handle;
        var w0 = FindWindowEx(root, IntPtr.Zero, "Chrome_WidgetWin_0", null);
        var w1 = w0 != IntPtr.Zero ? FindWindowEx(w0, IntPtr.Zero, "Chrome_WidgetWin_1", null) : IntPtr.Zero;
        inputHost = w1 != IntPtr.Zero ? w1 : w0 != IntPtr.Zero ? w0 : root;
        return inputHost;
    }
    void Key(int vk) {
        var h = InputHost();
        bool a = PostMessage(h, 0x100, (IntPtr)vk, (IntPtr)1);
        bool b = PostMessage(h, 0x101, (IntPtr)vk, unchecked((IntPtr)(int)0xC0000001));
        Log("key vk=" + vk + " hwnd=" + h + " posted=" + a + "/" + b);
    }
    void ShiftTab() {
        var h = InputHost();
        PostMessage(h, 0x100, (IntPtr)0x10, (IntPtr)1);
        PostMessage(h, 0x100, (IntPtr)0x09, (IntPtr)1);
        PostMessage(h, 0x101, (IntPtr)0x09, unchecked((IntPtr)(int)0xC0000001));
        PostMessage(h, 0x101, (IntPtr)0x10, unchecked((IntPtr)(int)0xC0000001));
    }
    void KeyByName(string name) {
        if (player.CoreWebView2 == null) return;
        (popup ?? player).Focus();
        switch (name) {
            case "tab": Key(0x09); break;
            case "shift-tab": ShiftTab(); break;
            case "enter": Key(0x0D); break;
            case "space": Key(0x20); break;
            case "backspace": Key(0x08); break;
            case "escape": Key(0x1B); break;
            case "up": Key(0x26); break;
            case "down": Key(0x28); break;
            case "left": Key(0x25); break;
            case "right": Key(0x27); break;
            case "pageup": Key(0x21); break;
            case "pagedown": Key(0x22); break;
            case "home": Key(0x24); break;
            case "end": Key(0x23); break;
        }
    }

    async void ReadCommands() {
        try {
            for (;;) {
                string cmd = await Task.Run(() => Console.ReadLine());
                if (cmd == null || cmd == "quit") break;
                Log("cmd " + cmd);
                if (cmd.StartsWith("show ")) {
                    var rect = Array.ConvertAll(cmd.Substring(5).Split(' '), int.Parse);
                    Bounds = new Rectangle(rect[0], rect[1], rect[2], rect[3]);
                    if (!Visible) Show();
                    Raise();
                    Activate(); (popup ?? player).Focus();
                } else if (cmd == "hide") Hide();
                else if (cmd == "pad cursor") await CursorStart();
                else if (cmd == "pad on" || cmd == "pad keys") {
                    wantCursor = false;
                    hint.Text = "✕ Enter   ○ Exit   ▲ Space   □ Back   ← → Tab   ↑ ↓ Scroll   L1 R1 Page   L2 R2 Top/Bottom";
                    hint.Visible = true;
                    layout.RowStyles[1].Height = 34;
                } else if (cmd == "pad off") CursorHide();
                else if (cmd.StartsWith("move ")) {
                    var d = cmd.Substring(5).Split(' ');
                    CursorMove(float.Parse(d[0], INV), float.Parse(d[1], INV));
                } else if (cmd.StartsWith("scroll ")) Page("window.scrollBy(0," + int.Parse(cmd.Substring(7), INV) + ")");
                else if (cmd.StartsWith("char ")) PostMessage(InputHost(), 0x0102 /* WM_CHAR */, (IntPtr)int.Parse(cmd.Substring(5), INV), (IntPtr)1);
                else if (cmd == "click") CursorClick();
                else if (cmd.StartsWith("key ")) KeyByName(cmd.Substring(4));
                else if (player.CoreWebView2 != null) {
                    if (cmd == "back") { if (popup != null) ClosePopup(); else if (player.CanGoBack) player.GoBack(); }
                    else if (cmd == "reload") { ClosePopup(); player.CoreWebView2.Navigate(site); }
                    else {
                        string selector = cmd == "toggle" ? "[data-testid=control-button-playpause],.playControl" :
                            cmd == "prev" ? "[data-testid=control-button-skip-back],.skipControl__previous" :
                            cmd == "next" ? "[data-testid=control-button-skip-forward],.skipControl__next" : null;
                        if (selector != null && await player.ExecuteScriptAsync("(()=>{const b=document.querySelector('" + selector + "');if(!b||b.disabled)return false;b.click();return true})()") != "true") Console.WriteLine("unavailable");
                    }
                }
            }
        } catch { }
        Exit();
    }
}
