using System;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Tizen.NUI;

namespace APL
{
    /// <summary>
    /// (2.0) The picture off, the sound on: Samsung's own Picture Off, a state of the screen's display service (deviced).
    /// Asked as root through Vetro first (the line Vetro's own "Turn off screen" sends, known to work on a Q80A), then by
    /// the platform call the screens have in libdeviced (device_power_set_state, as github.com/chris-ritsen/samsung-tv-root
    /// does; Unlicense). That library or its functions may be missing and the call refused: said on the screen, nothing else.
    ///
    /// The way back does not rest on one thing. The screen lights its panel again at a press; every press that reaches
    /// this app does it too (Program.KeyPressed) and does nothing else; a check every second, in this process, sees that the
    /// state changed and asks for the picture once more (an older Vetro passes a key on in a way that wakes the state and
    /// not the panel); after 12 hours it comes back on its own.
    /// </summary>
    internal sealed class ScreenOff
    {
        [DllImport("libvconf.so.0")] private static extern int vconf_get_int(string key, out int value);
        [DllImport("libdeviced.so.1")] private static extern int device_power_set_wakeup_reason(int reason);
        [DllImport("libdeviced.so.1")] private static extern int device_power_set_state(int state);

        private const string Order = "busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display org.tizen.system.deviced.display ChangeState s ";
        private const string StateKey = "memory/pm/state";          // 1 on, 2 dimmed, 3 picture off, 4 and 5 standby
        private const int Dark = 3, LimitMs = 7000, SettleMs = 3500;
        private static readonly TimeSpan Longest = TimeSpan.FromHours(12), Late = TimeSpan.FromSeconds(1);

        private Timer watch;
        private bool busy;
        private DateTime since = DateTime.MinValue, backAt = DateTime.MinValue;
        private long sinceTicks;

        /// <summary>The picture is off by this app, or by the launcher, which said so.</summary>
        public bool IsOff { get; private set; }

        /// <summary>The screen's own state, whoever turned the picture off. -1 when it can't be read.</summary>
        private static int State()
        {
            int value;
            try { return vconf_get_int(StateKey, out value) == 0 ? value : -1; }
            catch (Exception) { return -1; }
        }
        public static bool IsDark { get { return State() == Dark; } }

        /// <summary>Turns the picture off. False: the screen refused, and its picture was asked for again to be sure.</summary>
        public async Task<bool> Start()
        {
            if (IsOff || busy) return true;
            busy = true;
            try
            {
                since = DateTime.UtcNow;
                bool ok = await ByVetro() || await ByLibrary();
                if (!ok) { await Light(); Program.Note("picture off: refused by the screen"); return false; }
                Watch("picture off, the sound goes on");
                return true;
            }
            finally { busy = false; }
        }

        /// <summary>The launcher turned the picture off itself: only the way back is looked after here.</summary>
        public void Follow()
        {
            if (IsOff || busy) return;
            since = DateTime.UtcNow;
            Watch("picture off by the launcher: watched here too");
        }

        private void Watch(string why)
        {
            IsOff = true;
            sinceTicks = Environment.TickCount;
            Program.Note(why);
            if (watch == null)
            {
                watch = new Timer(1000);
                watch.Tick += delegate { return Tick(); };
            }
            watch.Start();
        }

        private bool Tick()
        {
            if (!IsOff) return false;
            int state = State();
            long ms = unchecked((int)(Environment.TickCount - (int)sinceTicks));
            // Lit again by the screen (a press it kept for itself), or gone to standby: nothing left to look after. The
            // first moments don't count, the state may come after the order.
            if (state > 0 && state != Dark && ms > SettleMs) { _ = Back(state >= 4 ? "standby" : "lit by the screen", state < 4); return false; }
            if (DateTime.UtcNow - since > Longest) { _ = Back("12 hours", true); return false; }
            return true;
        }

        /// <summary>The picture again. Asked even when the screen says it is on: see the note about the older Vetro.</summary>
        public async Task Back(string why, bool order = true)
        {
            if (!IsOff) return;
            IsOff = false;
            backAt = DateTime.UtcNow;
            watch?.Stop();
            Program.Note("picture back: " + why);
            if (order) await Light();
        }

        /// <summary>A press made while the picture was off, or the one that brought it back: it does nothing else.</summary>
        public bool Swallows(DateTime press)
        {
            return press >= since && (IsOff || press <= backAt + Late);
        }

        private static async Task<bool> ByVetro()
        {
            try
            {
                string answer = await Vetro.ExecWhenReady(Vetro.InTime(Order + "lcdoff 2>&1", LimitMs), LimitMs);
                if (answer.Trim() != "i 0") { Program.Note("picture off through Vetro: " + Short(answer)); return false; }
            }
            catch (Exception ex) { Program.Note("picture off through Vetro: " + ex.Message); return false; }
            return await WentDark();
        }

        private static async Task<bool> ByLibrary()
        {
            try
            {
                device_power_set_wakeup_reason(1);
                int answer = device_power_set_state(1);
                if (answer < 0) { Program.Note("picture off by libdeviced: " + answer); return false; }
            }
            catch (Exception ex) { Program.Note("picture off by libdeviced: " + ex.GetType().Name); return false; }     // no such library or function
            return await WentDark();
        }

        /// <summary>The state follows the order within a second or two. Not readable: the order was accepted, taken as done.</summary>
        private static async Task<bool> WentDark()
        {
            for (int i = 0; i < 12; i++)
            {
                await Task.Delay(250);
                int state = State();
                if (state == Dark || state < 0) return true;
            }
            Program.Note("picture off: accepted, but the state stayed at " + State());
            return false;
        }

        private static async Task Light()
        {
            // By the platform call first: it needs nobody. Then through Vetro, and each may fail without the other.
            try { device_power_set_wakeup_reason(1); device_power_set_state(0); }
            catch (Exception) { }
            for (int i = 0; i < 3; i++)
            {
                try { await Vetro.ExecWhenReady(Order + "lcdon >/dev/null 2>&1", LimitMs); return; }
                catch (Exception ex) { Program.Note("picture back through Vetro: " + ex.Message); }
                await Task.Delay(1500);
            }
        }

        private static string Short(string text) { text = (text ?? "").Trim(); return text.Length > 120 ? text.Substring(0, 120) : text; }
    }
}
