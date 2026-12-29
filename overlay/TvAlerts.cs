using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;

namespace APL
{
    /// <summary>
    /// APL TV's alerts over the app in front (2.0): a program to be reminded of, a match about to start, an invitation
    /// to watch together. The launcher's page (launcher/js/alerts.js) chooses them, words them and shows them while it
    /// is on screen; it is stopped when an app opens, so it gives this app the ones of the next hours beforehand
    /// ("apl_tv_alerts"). Each one is shown when its time comes, once, never over APL TV itself, which says its own.
    /// What was told is written in a small file the launcher reads on its return (ids only). Kept in memory, one timer
    /// while an app is in front and something is waiting, nothing otherwise.
    /// </summary>
    internal static class TvAlerts
    {
        internal sealed class Alert { public string Id = "", Title = "", Text = "", Icon = "bell", Tint = ""; public long At, Until; }

        private const int Most = 8, HourMs = 3600000, NextMs = 20000;
        internal static int SettleMs = 4000;                               // the app opens first; the tests shorten it
        private static readonly Regex Name = new Regex(@"^[a-z]{1,20}\z", RegexOptions.IgnoreCase), Color = new Regex(@"^#[0-9a-fA-F]{6}\z");

        private static readonly object sync = new object();
        private static readonly List<Alert> plan = new List<Alert>();
        private static readonly List<string> told = new List<string>();
        private static int left;
        private static string given = "", file;
        private static Timer timer;
        private static Func<bool> listening;
        private static Action<Alert> show;
        private static SynchronizationContext main;

        /// <summary>From the main thread, once. toldFile: where the launcher reads what was said. appInFront: the screen is on, with neither the launcher nor APL TV in front.</summary>
        public static void Init(string toldFile, Func<bool> appInFront, Action<Alert> onAlert)
        {
            main = SynchronizationContext.Current;
            file = toldFile;
            listening = appInFront;
            show = onAlert;
        }

        /// <summary>What the launcher says: "0" (nothing), or { left, items: [{ id, at, until, icon, color, title, text }] }.</summary>
        public static void Configure(string json)
        {
            lock (sync)
            {
                if (json == given) return;
                given = json;
                plan.Clear();
                left = 0;
                if (json != "0") Read(json);
            }
            Follow();
        }

        private static void Read(string json)
        {
            try
            {
                using (JsonDocument d = JsonDocument.Parse(json))
                {
                    JsonElement e = d.RootElement;
                    left = (int)Math.Max(0, Math.Min(5, Num(e, "left")));
                    if (!e.TryGetProperty("items", out JsonElement items) || items.ValueKind != JsonValueKind.Array) return;
                    foreach (JsonElement i in items.EnumerateArray())
                    {
                        if (plan.Count >= Most) break;
                        Alert a = new Alert { Id = Str(i, "id", 120), Title = Str(i, "title", 120), Text = Str(i, "text", 160), Icon = Str(i, "icon", 20), Tint = Str(i, "color", 7), At = Num(i, "at"), Until = Num(i, "until") };
                        if (!Name.IsMatch(a.Icon)) a.Icon = "bell";
                        if (!Color.IsMatch(a.Tint)) a.Tint = "#0a84ff";
                        if (a.Id.Length > 0 && a.Title.Length > 0 && a.At > 0 && !told.Contains(a.Id)) plan.Add(a);
                    }
                }
            }
            catch (Exception ex) { Program.Note("tv alerts: not read: " + ex.GetType().Name); }
        }

        /// <summary>Another app is in front, the launcher is back, the screen sleeps or wakes, there is a new plan.</summary>
        public static void Follow() { Wait(SettleMs); }

        private static void Wait(int least)
        {
            bool want = false;
            try { want = listening != null && listening(); } catch (Exception) { }
            lock (sync)
            {
                timer?.Dispose();
                timer = null;
                long now = Now();
                plan.RemoveAll(a => a.Until <= now);
                if (!want || left < 1 || plan.Count == 0) return;
                plan.Sort((a, b) => a.At.CompareTo(b.At));
                long ms = Math.Min(HourMs, Math.Max(least, plan[0].At - now));
                timer = new Timer(delegate { if (main != null) main.Post(delegate { Look(); }, null); else Look(); }, null, ms, Timeout.Infinite);
            }
        }

        private static void Look()
        {
            Alert a = null;
            bool want = false;
            try { want = listening(); } catch (Exception) { }
            lock (sync)
            {
                if (!want || timer == null) return;                        // the next change of app starts it again
                if (plan.Count > 0 && plan[0].At <= Now() && plan[0].Until > Now())
                {
                    a = plan[0];
                    plan.RemoveAt(0);
                    left--;
                    told.Add(a.Id);
                    if (told.Count > 20) told.RemoveAt(0);
                    try { File.WriteAllText(file, string.Join("\n", told) + "\n"); } catch (Exception ex) { Program.Note("tv alerts: " + ex.GetType().Name); }
                }
            }
            if (a != null) show(a);
            Wait(a != null ? NextMs : 0);                                  // one at a time
        }

        private static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }
        private static long Num(JsonElement e, string key)
        {
            return e.ValueKind == JsonValueKind.Object && e.TryGetProperty(key, out JsonElement v) && v.ValueKind == JsonValueKind.Number ? (long)v.GetDouble() : 0;
        }
        private static string Str(JsonElement e, string key, int most)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(key, out JsonElement v) || v.ValueKind != JsonValueKind.String) return "";
            string s = Regex.Replace(v.GetString(), @"[\u0000-\u001f\u007f\u2028\u2029]+", " ").Trim();
            return s.Length > most ? s.Substring(0, most) : s;
        }
    }
}
