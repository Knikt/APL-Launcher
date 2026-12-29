using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Tizen.Applications;

namespace APL.Boot
{
    /// <summary>
    /// APLauncher.Boot: after a full start-up (power cut, restart), the screen comes back on its last
    /// input (the aerial page, an HDMI input) or on Samsung's home, never on the launcher. The bridge
    /// (launcher/bridge/service.js) was meant to open it, but a web service's on-boot is dropped when
    /// the package is a hybrid one: the screen registers it with Onboot 0. A .NET service's is kept.
    ///
    /// Every second and a half during the first minutes, while Samsung's own screen is in front (the TV
    /// input, Samsung TV Plus, Samsung's home), this asks the system to show the launcher (an app-control
    /// launch: no Vetro needed, it may not be up yet). It stops once the launcher has stayed in front for
    /// half a minute (TV Plus can come up late), once another app is in front (the screen's "Autorun
    /// last app" opened it: that is the user's choice), or after a time limit.
    /// The launcher starts it as soon as it loads (launcher.js, startBootKeeper): with Start on APL
    /// Launcher it loads about a second after power-on, in the background, Autorun Smart Hub being off
    /// so that a wake goes back to the last app instead of Samsung's home. The on-boot start (~1 min)
    /// stays as a fallback. Started later than the boot window (by hand, a crash restart), it does nothing.
    ///
    /// At Power-On = APL TV (the launcher's setting, kept by APL Overlay in the data folder: start-app): once the
    /// launcher is there (loaded, so Home finds it warm), APL TV is opened over it, once. It is done when APL TV is in
    /// front; the launcher coming back after that is the user's choice (Home), never pushed away again.
    /// (2.0) The same for any app, an input, or the last app shown before the screen was turned off (last-app, kept by APL
    /// Overlay, overlay/Buttons.cs). Whatever goes wrong, the launcher is what stays: it is always opened first.
    /// </summary>
    internal class Program : ServiceApplication
    {
        private const string Launcher = "APLauncher.Home";
        private const string Apltv = "APLTVMedia.TV", SourceViewer = "org.tizen.tv-viewer";
        private const int TargetWaitTicks = 8;    // the launcher back 12 s after the app was asked: left as it is
        private const string FullscreenKey = "memory/appfw/current_fullscreen_appid";
        private const double BootWindowS = 300;   // older than this: not a start-up
        private const int EveryMs = 1500;
        private const int LimitS = 240;           // give up after this long
        private const int StableTicks = 20;       // the launcher counts as there after 30 s in front
        private const int OtherTicks = 3;         // another app 4.5 s in front: the user's choice
        private const int MaxLaunches = 30;

        [DllImport("libvconf.so.0")] private static extern IntPtr vconf_get_str(string key);
        [DllImport("libc.so.6")] private static extern void free(IntPtr pointer);

        private Timer timer;
        private DateTime started;
        private int launches, inFront, elsewhere;
        private string lastSeen = null;
        private int done;
        private const int StuckMs = 20000;        // a beat still not over after this: the next one goes on without it
        private readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();
        private long ticking;                     // when the beat at work began, 0 when there is none
        private string target = "", targetApp = "";           // At Power-On: what to open over the launcher, "" for the launcher alone
        private bool targetAsked;
        private int sinceAsked;

        protected override void OnCreate()
        {
            base.OnCreate();
            double up = Uptime();
            Note("start, uptime " + up.ToString("F0") + " s");
            if (up > BootWindowS) { Finish("not a start-up"); return; }
            started = DateTime.UtcNow;
            target = ReadStartApp();
            targetApp = target == "apltv" ? Apltv : target.StartsWith("app:", StringComparison.Ordinal) ? target.Substring(4) :
                        target.StartsWith("source:", StringComparison.Ordinal) ? SourceViewer : "";
            if (targetApp.Length > 0) Note("at power-on: " + target);
            timer = new Timer(Tick, null, 0, EveryMs);
        }

        private void Tick(object state)
        {
            // A launch request can take several seconds while the screen starts, and the timer goes on: one at a time,
            // the launcher was asked for again by each beat meanwhile. A request that never comes back does not end it all.
            long now = clock.ElapsedMilliseconds + 1, busy = Volatile.Read(ref ticking);
            if (done != 0 || busy != 0 && now - busy < StuckMs || Interlocked.CompareExchange(ref ticking, now, busy) != busy) return;
            try
            {
                string fg = Foreground();
                if (fg != lastSeen) { Note("in front: " + (fg.Length > 0 ? fg : "(nothing)")); lastSeen = fg; }

                if (targetApp.Length > 0)
                {
                    // An input: the source viewer is also what the screen starts on by itself, so only once it was asked for
                    if (fg == targetApp && (targetAsked || targetApp != SourceViewer)) { Finish(targetApp + " is in front"); return; }
                    if (targetAsked && ++sinceAsked >= TargetWaitTicks)
                    {
                        if (!IsSamsungScreen(fg)) { Finish(targetApp + " asked, " + fg + " in front: left as it is"); return; }
                        Note(targetApp + " never came, " + (fg.Length > 0 ? fg : "nothing") + " in front: the launcher again");
                        targetApp = "";
                    }
                    // The launcher is there (warm behind it from now on): the app over it, once
                    else if (fg == Launcher && !targetAsked) { targetAsked = true; OpenTarget(); return; }
                    else if (fg == Launcher || targetAsked) return;
                }
                if (fg == Launcher)
                {
                    elsewhere = 0;
                    if (++inFront >= StableTicks) Finish("the launcher is in front");
                    return;
                }
                inFront = 0;

                if ((DateTime.UtcNow - started).TotalSeconds > LimitS) { Finish("time limit, " + launches + " launch(es)"); return; }

                if (IsSamsungScreen(fg))
                {
                    elsewhere = 0;
                    if (launches >= MaxLaunches) { Finish("too many launches"); return; }
                    launches++;
                    Note("opening the launcher (" + launches + ")");
                    // apl_action boot: not a Home press for the launcher (two launches close together
                    // would read as Home twice, the App Switcher)
                    var request = new AppControl { Operation = AppControlOperations.Default, ApplicationId = Launcher };
                    request.ExtraData.Add("apl_action", "boot");
                    AppControl.SendLaunchRequest(request);
                }
                else if (++elsewhere >= OtherTicks)
                {
                    Finish(fg + " stays in front: left as it is");
                }
            }
            catch (Exception ex) { Note("tick: " + ex.Message); }
            finally { Interlocked.CompareExchange(ref ticking, 0, now); }
        }

        private void OpenTarget()
        {
            try
            {
                Note("opening " + targetApp);
                var request = new AppControl { Operation = AppControlOperations.Default, ApplicationId = targetApp };
                if (targetApp == SourceViewer)
                {
                    // An input, as the launcher's Sources asks for it (launcher/js/system.js, switchSource)
                    string[] part = target.Split(':');
                    request.ExtraData.Add("change_source", part[1]);
                    request.ExtraData.Add("sourceType", part[1]);
                    request.ExtraData.Add("sourceName", part[2]);
                    request.ExtraData.Add("mbrIndex", "-2");
                }
                AppControl.SendLaunchRequest(request);
            }
            catch (Exception ex) { Note(targetApp + ": " + ex.Message + ", the launcher stays"); targetApp = ""; }     // not installed any more
        }

        /// <summary>
        /// At Power-On, as APL Overlay last saved it: "launcher" (the default, also without the file), "apltv", "last",
        /// "app:id" or "source:type:label". Checked again here: anything else is the launcher.
        /// </summary>
        private static string ReadStartApp()
        {
            string value = ReadFile("start-app");
            if (value == "last") value = ReadFile("last-app");
            return System.Text.RegularExpressions.Regex.IsMatch(value, "\\A(apltv|app:[A-Za-z0-9_.-]{1,120}|source:(0|1[3-6]):[A-Za-z0-9 +-]{1,24})\\z") ? value : "launcher";
        }
        private static string ReadFile(string name)
        {
            try
            {
                string file = Path.Combine(Current.DirectoryInfo.Data, name);
                return File.Exists(file) ? File.ReadAllText(file).Trim() : "";
            }
            catch (Exception) { return ""; }
        }

        /// <summary>What the screen shows by itself after a start-up, before any app is chosen.</summary>
        private static bool IsSamsungScreen(string app)
        {
            if (string.IsNullOrEmpty(app)) return true;
            return app == "org.tizen.tv-viewer" || app.Contains("csfs") || app.Contains("home.sidebar") ||
                   app.Contains("home.media") || app.Contains("coba.newhome") ||
                   app.Contains("tvplus");   // Samsung TV Plus: the TV input's channel on screens without a tuner (M8)
        }

        private void Finish(string why)
        {
            if (Interlocked.Exchange(ref done, 1) != 0) return;
            Note("done: " + why);
            try { timer?.Dispose(); } catch (Exception) { }
            try { Exit(); } catch (Exception ex) { Note("exit: " + ex.Message); }
        }

        private static string Foreground()
        {
            IntPtr text = vconf_get_str(FullscreenKey);
            if (text == IntPtr.Zero) return "";
            string app = Marshal.PtrToStringUTF8(text);
            free(text);
            return app ?? "";
        }

        private static double Uptime()
        {
            try { return double.Parse(File.ReadAllText("/proc/uptime").Split(' ')[0], System.Globalization.CultureInfo.InvariantCulture); }
            catch (Exception) { return 0; }
        }

        /// <summary>The package's data folder, shared with the Overlay (overlay.log): boot.log.</summary>
        private static void Note(string message)
        {
            try
            {
                string file = Path.Combine(Current.DirectoryInfo.Data, "boot.log");
                if (File.Exists(file) && new FileInfo(file).Length > 32768) File.Delete(file);
                File.AppendAllText(file, DateTime.Now.ToString("HH:mm:ss.fff") + " " + message + "\n");
            }
            catch (Exception) { }
        }

        private static void Main(string[] args)
        {
            new Program().Run(args);
        }
    }
}
