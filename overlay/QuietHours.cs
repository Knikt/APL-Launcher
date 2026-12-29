using System;
using System.Globalization;
using System.IO;
using System.Text.Json;
using Tizen.Multimedia;
using Tizen.NUI;

namespace APL
{
    /// <summary>
    /// Quiet Hours over the app in front (2.1): between two hours the volume stays under a limit. The launcher's page
    /// (launcher/js/quiethours.js) does it while it is on screen, and is stopped when an app opens: it gives this app the
    /// hours, the limit, what was already allowed and the sentences to show ("apl_quiet"). The rules are in QuietRules.cs.
    /// The volume is Tizen's own (AudioManager.VolumeController, the media volume). A screen may keep its real volume
    /// somewhere else: the page says the volume it reads too, and as long as the two differ nothing is done here. The
    /// file "quiet" in the data folder says so, with what was allowed, for the launcher that comes back.
    /// </summary>
    internal static class QuietHours
    {
        private const string FileName = "quiet", KeptName = "quiet.json";
        private const uint PollMs = 30000;

        private static string folder = "", start = "", over = "", allowed = "", title = "";
        private static Func<bool> inFront;                        // the screen is on with something else than the launcher in front
        private static Action<string, string> show;
        private static QuietRules.Conf conf;
        private static QuietRules.State st = new QuietRules.State();
        private static bool same, watching;
        private static Timer timer, glide;
        private static long dead;

        public static void Init(string dataFolder, Func<bool> appInFront, Action<string, string> say)
        {
            folder = dataFolder;
            inFront = appInFront;
            show = say;
            try
            {
                string kept = System.IO.Path.Combine(folder, KeptName);
                if (File.Exists(kept)) Read(File.ReadAllText(kept), false);
                string[] f = File.Exists(System.IO.Path.Combine(folder, FileName)) ? File.ReadAllText(System.IO.Path.Combine(folder, FileName)).Trim().Split(';') : new string[0];
                if (f.Length > 3)
                {
                    same = f[0] == "1";
                    long.TryParse(f[1], out st.Win); long.TryParse(f[2], out st.Allowed); long.TryParse(f[3], out st.At);
                }
            }
            catch (Exception ex) { Program.Note("quiet hours: " + ex.GetType().Name); }
            Follow();
        }

        /// <summary>What the launcher says: "0" (off), or { conf: { from, until, max, shift, words }, state: { win, allowed, at }, vol }.</summary>
        public static void Configure(string json)
        {
            if (json.Length > 4000) return;
            Read(json, true);
            try
            {
                string kept = System.IO.Path.Combine(folder, KeptName);
                if (conf != null) File.WriteAllText(kept, json); else if (File.Exists(kept)) File.Delete(kept);
            }
            catch (Exception ex) { Program.Note("quiet hours: " + ex.GetType().Name); }
            dead = 0;
            Keep();
            Follow();
        }

        private static void Read(string json, bool now)
        {
            conf = null;
            if (json == "0") return;
            try
            {
                using (JsonDocument d = JsonDocument.Parse(json))
                {
                    JsonElement c = d.RootElement.GetProperty("conf"), s = d.RootElement.GetProperty("state");
                    QuietRules.Conf n = new QuietRules.Conf { From = (int)Num(c, "from", -1), Until = (int)Num(c, "until", -1), Max = (int)Num(c, "max", -1), Shift = (int)Num(c, "shift", 0) };
                    if (n.From < 0 || n.From > 1439 || n.Until < 0 || n.Until > 1439 || n.Max < 0 || n.Max > 100 || Math.Abs(n.Shift) > 840) return;
                    conf = n;
                    if (c.TryGetProperty("words", out JsonElement w)) { title = Str(w, "title"); start = Str(w, "start"); over = Str(w, "over"); allowed = Str(w, "allowed"); }
                    if (!now) return;
                    if (Num(s, "at", 0) >= st.At) st = new QuietRules.State { Win = Num(s, "win", 0), Allowed = Num(s, "allowed", 0), At = Num(s, "at", 0) };
                    // The volume the page reads (Samsung's own API) and Tizen's: the same one?
                    int most = Most(), mine = Level(), page = (int)Num(d.RootElement, "vol", -1);
                    same = most > 0 && mine >= 0 && page >= 0 && Math.Abs(mine * 100 - page * most) <= most;
                    Program.Note("quiet hours: volume " + mine + " of " + most + ", the launcher reads " + page + (same ? "" : ": not the same, left to the launcher"));
                }
            }
            catch (Exception ex) { conf = null; Program.Note("quiet hours: not read: " + ex.GetType().Name); }
        }

        /// <summary>Another app is in front, the launcher is back, the screen sleeps or wakes, the settings changed.</summary>
        public static void Follow()
        {
            bool want = false;
            try { want = conf != null && same && inFront != null && inFront(); } catch (Exception) { }
            timer?.Stop();
            glide?.Stop();
            glide = null;
            Watch(want);
            if (want) Look();
        }

        /* Everything that touches the screen's volume is in these four: a screen without that library only loses Quiet Hours over the apps */
        private static int Level() { try { return AudioManager.VolumeController.Level[AudioVolumeType.Media]; } catch (Exception ex) { Program.Note("volume: " + ex.GetType().Name); return -1; } }
        private static int Most() { try { return AudioManager.VolumeController.MaxLevel[AudioVolumeType.Media]; } catch (Exception) { return 0; } }
        private static void Set(int v) { try { AudioManager.VolumeController.Level[AudioVolumeType.Media] = v; } catch (Exception ex) { Program.Note("volume: " + ex.GetType().Name); } }
        private static void Watch(bool on)
        {
            if (on == watching) return;
            watching = on;
            try { if (on) AudioManager.VolumeController.Changed += OnVolume; else AudioManager.VolumeController.Changed -= OnVolume; }
            catch (Exception ex) { Program.Note("volume: " + ex.GetType().Name); }
        }
        private static void OnVolume(object sender, VolumeChangedEventArgs e) { if (e.Type == AudioVolumeType.Media && glide == null) Look(); }

        private static void Look()
        {
            if (conf == null || glide != null || !watching) return;
            long t = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            long[] w = QuietRules.IsKnown(t) ? QuietRules.Span(conf, t) : null;
            if (dead != 0 && w != null && w[0] == dead) { Wait(w[1] - t + 50); return; }
            dead = 0;
            int most = Most(), vol = Level();
            if (most <= 0) return;
            // The limit is a part of a hundred, as the volume the launcher shows
            QuietRules.Conf c = new QuietRules.Conf { From = conf.From, Until = conf.Until, Max = conf.Max * most / 100, Shift = conf.Shift };
            QuietRules.Step r = QuietRules.Look(c, st, t, vol, false);
            if (r.Keep) Keep();
            if (r.To >= 0) { Down(vol, r.To, w); st.Said = t; }
            if (r.Say == "start") Say(start); else if (r.Say == "over") Say(over); else if (r.Say == "allowed") Say(allowed);
            if (glide == null) Wait(w == null ? r.Wait + 20 : Math.Min(PollMs, r.Wait + 20));
        }
        private static void Wait(long ms)
        {
            timer?.Stop();
            timer = new Timer((uint)Math.Max(50, Math.Min(QuietRules.LookMs, ms)));
            timer.Tick += delegate { Look(); return false; };
            timer.Start();
        }

        /* Softly: ten steps at most, in about a second. Turned up meanwhile, it stops there. */
        private static void Down(int from, int to, long[] w)
        {
            int n = Math.Min(10, from - to), i = 0, last = from;
            Timer mine = new Timer(120);
            glide = mine;
            mine.Tick += delegate
            {
                if (glide != mine) return false;
                int now = Level();
                if (now > last) { glide = null; Look(); return false; }
                if (++i > n)
                {
                    if (i < n + 5) return true;                      // the screen takes a moment to say its last volume
                    glide = null;
                    if (now >= from) { dead = w[0]; Program.Note("quiet hours: this sound can't be lowered from here"); }
                    Look();
                    return false;
                }
                last = (int)Math.Round(from - (from - to) * (double)i / n);
                Set(last);
                return true;
            };
            mine.Start();
        }

        private static void Say(string text) { if (text.Length > 0) show(title, text); }     // no words: Do Not Disturb
        private static void Keep()
        {
            try { File.WriteAllText(System.IO.Path.Combine(folder, FileName), string.Join(";", same ? "1" : "0", st.Win.ToString(CultureInfo.InvariantCulture), st.Allowed.ToString(CultureInfo.InvariantCulture), st.At.ToString(CultureInfo.InvariantCulture)) + "\n"); }
            catch (Exception ex) { Program.Note("quiet hours: " + ex.GetType().Name); }
        }
        private static long Num(JsonElement e, string key, long none)
        {
            return e.ValueKind == JsonValueKind.Object && e.TryGetProperty(key, out JsonElement v) && v.ValueKind == JsonValueKind.Number ? (long)v.GetDouble() : none;
        }
        private static string Str(JsonElement e, string key)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(key, out JsonElement v) || v.ValueKind != JsonValueKind.String) return "";
            string s = v.GetString().Replace('\n', ' ');
            return s.Length > 200 ? s.Substring(0, 200) : s;
        }
    }
}
