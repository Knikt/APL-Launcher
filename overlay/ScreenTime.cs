using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using Tizen.NUI;

namespace APL
{
    /// <summary>
    /// (2.0) A kids profile's screen time (launcher/js/screentime.js): the launcher's page is stopped while an app or
    /// an input is in front, so this app counts for it. The launcher gives the seconds left today and the seconds
    /// until the bedtime (apl_screen_time, "id;left;bed;warn;text", -1: no such limit, "off": nobody to count for).
    /// Counted here: the time something else than the launcher or Samsung's home is in front with the screen on, on a
    /// clock that a new date doesn't move. Five minutes before the end, a line over the app; at the end the launcher
    /// comes back over it ("timeup"), and again if an app is opened by a button of the remote. The seconds seen go
    /// back with the next request to the launcher (apl_spent, "id:seconds").
    /// Kept in the data folder every minute, so closed and started again by the screen it goes on from there.
    /// </summary>
    internal sealed class ScreenTime
    {
        private const uint TickMs = 5000;
        private const string ArtMode = "org.tizen.art-app";                      // The Frame's pictures: nobody watches an app

        private readonly string file;
        private readonly Action<string> say;
        private readonly Func<string, bool> isHome;
        private readonly Stopwatch clock = new Stopwatch();                      // stands still while the screen's processor sleeps
        private Timer timer;
        private string id = "", front = "", warning = "";
        private string pending = "";                                              // counted for the limits given before, not told yet
        private double left = -1, spent, savedAt;
        private int warnS;
        private DateTime bed = DateTime.MaxValue;
        private bool warned, told = true;

        public ScreenTime(string dataFolder, Func<string, bool> isHome, Action<string> say)
        {
            file = System.IO.Path.Combine(dataFolder, "screen-time");
            this.isHome = isHome;
            this.say = say;
            try
            {
                if (!File.Exists(file)) return;
                string[] f = File.ReadAllText(file).Split(new[] { '\n' }, 6);
                id = f[0];
                left = double.Parse(f[1], CultureInfo.InvariantCulture);
                bed = new DateTime(long.Parse(f[2], CultureInfo.InvariantCulture), DateTimeKind.Utc);
                spent = savedAt = double.Parse(f[3], CultureInfo.InvariantCulture);
                warnS = int.Parse(f[4], CultureInfo.InvariantCulture);
                warning = f[5];
                told = spent <= 0;
            }
            catch (Exception) { id = ""; }
        }

        public void Configure(string value)
        {
            if (Untold) pending = Take();
            string[] f = (value ?? "").Split(new[] { ';' }, 5);
            int bedS;
            if (f.Length < 5 || !double.TryParse(f[1], NumberStyles.Float, CultureInfo.InvariantCulture, out left) ||
                !int.TryParse(f[2], out bedS) || !int.TryParse(f[3], out warnS))
            {
                id = "";
                told = true;
                timer?.Stop();
                try { File.Delete(file); } catch (Exception) { }
                return;
            }
            id = f[0];
            warning = f[4];
            bed = bedS < 0 ? DateTime.MaxValue : DateTime.UtcNow.AddSeconds(bedS);
            spent = savedAt = 0;
            warned = false;
            told = true;
            Save();
            Watch();
        }

        /// <summary>The app now in front.</summary>
        public void Front(string app)
        {
            Count();
            front = app ?? "";
            Watch();
        }

        private bool Counts { get { return id.Length > 0 && front.Length > 0 && front != Program.LauncherId && front != ArtMode && !isHome(front); } }

        private void Watch()
        {
            if (!Counts) { timer?.Stop(); clock.Reset(); return; }
            if (timer == null)
            {
                timer = new Timer(TickMs);
                timer.Tick += delegate { Tick(); return true; };
            }
            clock.Restart();
            timer.Start();
            Tick();
        }

        /// <summary>The time since the last count, if the screen was on.</summary>
        private void Count()
        {
            if (!clock.IsRunning) return;
            double s = clock.Elapsed.TotalSeconds;
            clock.Restart();
            // A gap of minutes: this app was frozen by a standby
            if (!Autorun.ScreenOn() || s > 120) return;
            spent += s;
            told = false;
            if (spent - savedAt >= 60) Save();
        }

        private void Tick()
        {
            Count();
            if (!Counts || !Autorun.ScreenOn()) return;
            double rest = Math.Min(left < 0 ? double.MaxValue : left - spent, bed == DateTime.MaxValue ? double.MaxValue : (bed - DateTime.UtcNow).TotalSeconds);
            if (rest <= 0)
            {
                Program.Note("screen time over, " + front + " in front: launcher");
                Program.OpenLauncher("timeup");
                return;
            }
            if (rest > warnS || warned) return;
            warned = true;
            // Opened with less than that left: the launcher has just said so on its own screen, or it is a matter of seconds
            if (rest > warnS - 30) say(warning);
        }

        /// <summary>What was counted and not told yet, "id:seconds"; "" when there is nothing to tell.</summary>
        public string Take()
        {
            if (pending.Length > 0) { string old = pending; pending = ""; return old; }
            if (told || id.Length == 0) return "";
            Count();
            told = true;
            Save();
            return id + ":" + Math.Round(spent).ToString(CultureInfo.InvariantCulture);
        }
        public bool Untold { get { return pending.Length > 0 || (!told && id.Length > 0); } }

        private void Save()
        {
            savedAt = spent;
            try
            {
                File.WriteAllText(file, id + "\n" + left.ToString(CultureInfo.InvariantCulture) + "\n" + bed.Ticks.ToString(CultureInfo.InvariantCulture) + "\n" +
                                        spent.ToString(CultureInfo.InvariantCulture) + "\n" + warnS + "\n" + warning);
            }
            catch (Exception ex) { Program.Note("screen time: " + ex.Message); }
        }
    }
}
