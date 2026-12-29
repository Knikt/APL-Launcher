using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace APL
{
    /// <summary>
    /// Live Activities over the app in front (2.1, Supporter): what the small capsule tells (LiveCapsule.cs draws it).
    /// On Samsung the launcher's page is stopped behind an app, so this app follows by itself what the page listed with
    /// its last request ("apl_activities", launcher/js/activities.js; "0": nothing): a timer's end, the city for the
    /// rain, the matches of today, the machines of Home Assistant. Only what the person turned on is in it.
    ///
    /// It works only with an app in front and the screen on, once a minute for a match that plays or a machine, every ten
    /// minutes for the rain, and stops with its last activity. Nothing is kept on the disk; Home Assistant's address and
    /// token are never written in the log.
    /// </summary>
    internal static class Activities
    {
        internal sealed class Side { public string Logo = "", Short = "", Score = ""; }
        /// <summary>One activity. End: a timer, counted by the capsule; otherwise Text. Match: two sides and the state between them.</summary>
        internal sealed class Item { public string Kind = "", Icon = "", Color = "", Text = "", Mid = ""; public long End; public bool Live; public Side Home, Away; }
        private sealed class Match { public string Id, League; public long Start, Ended; public bool Seen; public Item Now = new Item { Kind = "match", Home = new Side(), Away = new Side() }; }
        private sealed class Machine { public string Id, Name; public Item Now; }

        private const long Min = 60000;
        internal static int BeatMs = 20000, HotMs = 55000, RainMs = 600000;            // the tests shorten them
        internal static string Scores = "https://site.api.espn.com/apis/site/v2/sports/", Sky = "https://api.open-meteo.com/v1/forecast", Badges = "https://a.espncdn.com/";
        private static readonly Regex LeagueId = new Regex(@"^[a-z]{2,20}/[a-z0-9.]{1,40}\z"), EntityId = new Regex(@"^(timer|sensor|binary_sensor|switch|input_boolean|vacuum)\.[a-z0-9_]{1,120}\z"),
            Idle = new Regex(@"^(off|idle|ready|standby|stop|stopped|finish|finished|complete|completed|done|end|ended|program_ended|none|inactive|not_running|docked|returning|power_off|powered_off|closed|0)\z", RegexOptions.IgnoreCase),
            Unknown = new Regex(@"^(unknown|unavailable|)\z", RegexOptions.IgnoreCase), Left = new Regex(@"^(\d{1,2}):(\d\d)(:\d\d)?\z");

        private static readonly object sync = new object();
        private static readonly List<Match> matches = new List<Match>();
        private static readonly List<Machine> machines = new List<Machine>();
        private static readonly Dictionary<string, string> words = new Dictionary<string, string>();
        private static readonly Dictionary<string, string> logos = new Dictionary<string, string>();
        private static string given = "", url = "", token = "", folder;
        private static long timerEnd, timerTotal, rainAt, hotAt;
        private static double lat, lon;
        private static bool rain;
        private static Item sky;
        private static CancellationTokenSource run;
        private static Func<bool> listening;
        private static Action<List<Item>> show;
        private static Action<string, string> ring;
        private static SynchronizationContext main;
        private static HttpClient http;

        /// <summary>From the main thread, once. appInFront: the screen is on, with an app in front. onShow: what the capsule shows, two at most, none to take it away. onRing: a timer has finished.</summary>
        public static void Init(string pictures, Func<bool> appInFront, Action<List<Item>> onShow, Action<string, string> onRing)
        {
            main = SynchronizationContext.Current;
            folder = pictures;
            listening = appInFront;
            show = onShow;
            ring = onRing;
        }

        public static void Configure(string json)
        {
            lock (sync)
            {
                if (json == given) return;
                given = json;
                matches.Clear(); machines.Clear(); words.Clear();
                timerEnd = 0; rain = false; sky = null; rainAt = hotAt = 0; url = token = quarters = "";
                if (json != "0" && json.Length < 60000) Read(json);
            }
            Stop();
            Follow();
        }

        private static void Read(string json)
        {
            try
            {
                using (JsonDocument d = JsonDocument.Parse(json))
                {
                    JsonElement e = d.RootElement;
                    if (e.TryGetProperty("words", out JsonElement w) && w.ValueKind == JsonValueKind.Object)
                        foreach (JsonProperty x in w.EnumerateObject()) if (words.Count < 40) words[x.Name] = Str(w, x.Name, 80);
                    if (e.TryGetProperty("timer", out JsonElement t)) { timerEnd = (long)Num(t, "end"); timerTotal = (long)Num(t, "total"); }
                    if (e.TryGetProperty("rain", out JsonElement r)) { lat = Num(r, "lat"); lon = Num(r, "lon"); rain = Math.Abs(lat) <= 90 && Math.Abs(lon) <= 180; }
                    if (e.TryGetProperty("match", out JsonElement m) && m.ValueKind == JsonValueKind.Array)
                        foreach (JsonElement i in m.EnumerateArray())
                        {
                            Match x = new Match { Id = Str(i, "id", 30), League = Str(i, "lg", 60), Start = (long)Num(i, "t") };
                            if (matches.Count >= 8 || !LeagueId.IsMatch(x.League) || x.Id.Length == 0) continue;
                            x.Now.Live = x.Seen = i.TryGetProperty("live", out JsonElement l) && l.ValueKind == JsonValueKind.True;
                            x.Now.Mid = Str(i, "mid", 24);
                            Team(i, "h", x.Now.Home); Team(i, "a", x.Now.Away);
                            matches.Add(x);
                        }
                    if (e.TryGetProperty("home", out JsonElement h) && h.ValueKind == JsonValueKind.Array)
                    {
                        url = Str(e, "url", 300).TrimEnd('/'); token = Str(e, "token", 2000);
                        if (!Regex.IsMatch(url, @"^https?://[^\s/?#@]+\z") || token.Length == 0) { url = token = ""; return; }
                        foreach (JsonElement i in h.EnumerateArray())
                        {
                            Machine x = new Machine { Id = Str(i, "id", 180), Name = Str(i, "name", 60) };
                            if (machines.Count < 6 && EntityId.IsMatch(x.Id)) machines.Add(x);
                        }
                    }
                }
            }
            catch (Exception ex) { matches.Clear(); machines.Clear(); rain = false; Program.Note("activities: not read: " + ex.GetType().Name); }
        }
        private static void Team(JsonElement i, string name, Side s)
        {
            if (!i.TryGetProperty(name, out JsonElement t)) return;
            s.Logo = Str(t, "p", 300); s.Short = Str(t, "b", 5); s.Score = Str(t, "s", 6);
            if (!s.Logo.StartsWith(Badges, StringComparison.Ordinal)) s.Logo = "";
        }

        /// <summary>Another app is in front, the launcher is back, the screen sleeps or wakes, there is a new list.</summary>
        public static void Follow()
        {
            bool want = false;
            try { want = listening != null && listening(); } catch (Exception) { }
            lock (sync) want = want && (timerEnd > 0 || rain || matches.Count > 0 || machines.Count > 0);
            if (!want) { Stop(); return; }
            if (run != null) return;
            run = new CancellationTokenSource();
            Beat(run.Token);
        }
        private static void Stop()
        {
            if (run == null) return;
            run.Cancel();
            run = null;
            show(new List<Item>());
        }

        /// <summary>The main thread's loop: what is due is asked elsewhere, then the capsule is told.</summary>
        private static async void Beat(CancellationToken stop)
        {
            try
            {
                await Task.Delay(1500, stop);                                   // the app opens first
                while (!stop.IsCancellationRequested)
                {
                    if (!listening()) { Stop(); return; }                       // the screen went to sleep: Follow starts it again
                    await Task.Run(() => Ask(stop), stop);
                    if (stop.IsCancellationRequested) return;
                    long now = Now(), end;
                    lock (sync) end = timerEnd;
                    if (end > 0 && end <= now)
                    {
                        lock (sync) timerEnd = 0;
                        if (now - end < 10 * Min) ring(Word("up"), Word("upText").Replace("{n}", Math.Round(timerTotal / (double)Min).ToString(CultureInfo.InvariantCulture)));
                    }
                    List<Item> l = List();
                    show(l.GetRange(0, Math.Min(2, l.Count)));
                    if (l.Count == 0 && Nothing()) { Stop(); return; }
                    await Task.Delay(end > now ? (int)Math.Min(BeatMs, end - now + 20) : BeatMs, stop);
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { Program.Note("activities: " + ex.GetType().Name); if (!stop.IsCancellationRequested) Stop(); }
        }
        /// <summary>Nothing left to follow: the matches are over, there is no timer, no rain asked, no machine.</summary>
        private static bool Nothing()
        {
            lock (sync) return timerEnd <= 0 && !rain && machines.Count == 0 && !matches.Exists(m => m.Ended == 0 && Now() - m.Start < 4 * 60 * Min);
        }

        internal static List<Item> List()
        {
            List<Item> l = new List<Item>();
            long now = Now();
            lock (sync)
            {
                foreach (Match m in matches) if (m.Now.Live || (m.Ended > 0 && now - m.Ended < 5 * Min)) l.Add(m.Now);
                if (timerEnd > now)
                {
                    Item t = new Item { Kind = "timer", Icon = "timer", Color = "#ff9f0a", End = timerEnd };
                    if (timerEnd - now < Min) l.Insert(0, t); else l.Add(t);
                }
                if (sky != null && now - rainAt < 40 * Min) l.Add(sky);
                foreach (Machine m in machines) if (m.Now != null) l.Add(m.Now);
            }
            return l;
        }

        // ---------- what is asked, outside of the main thread ----------
        private static async Task Ask(CancellationToken stop)
        {
            long now = Now();
            List<string> leagues = new List<string>();
            List<Machine> house;
            Match[] all;
            bool wet;
            lock (sync)
            {
                all = matches.ToArray();
                bool due = now - hotAt >= HotMs;
                if (due) hotAt = now;
                if (due) foreach (Match m in matches) if (m.Ended == 0 && now > m.Start - 3 * Min && now < m.Start + 5 * 60 * Min && !leagues.Contains(m.League)) leagues.Add(m.League);
                house = due ? new List<Machine>(machines) : new List<Machine>();
                wet = rain && now - rainAt >= RainMs;
                if (wet) rainAt = now;
            }
            foreach (string l in leagues) await Try("scores", async () => Board(l, await Text(Scores + l + "/scoreboard", "", stop).ConfigureAwait(false))).ConfigureAwait(false);
            if (wet) await Try("rain", async () =>
            {
                string t = await Text(Sky + "?latitude=" + lat.ToString("0.00", CultureInfo.InvariantCulture) + "&longitude=" + lon.ToString("0.00", CultureInfo.InvariantCulture) +
                    "&minutely_15=precipitation,snowfall&forecast_minutely_15=6&timeformat=unixtime", "", stop).ConfigureAwait(false);
                lock (sync) quarters = t;
            }).ConfigureAwait(false);
            lock (sync) sky = rain && quarters.Length > 0 ? Rain(quarters, now) : null;
            foreach (Machine m in house) await Try("house", async () =>
            {
                Item i = House(m.Id, m.Name, await Text(url + "/api/states/" + m.Id, token, stop).ConfigureAwait(false), Now());
                lock (sync) m.Now = i;
            }).ConfigureAwait(false);
            foreach (Match m in all) if (m.Now.Live) { await Badge(m.Now.Home, stop).ConfigureAwait(false); await Badge(m.Now.Away, stop).ConfigureAwait(false); }
        }
        private static string quarters = "";
        private static async Task Try(string what, Func<Task> f)
        {
            try { await f().ConfigureAwait(false); }
            catch (OperationCanceledException) { }
            catch (Exception ex) { Program.Note("activities: " + what + ": " + ex.GetType().Name); }
        }

        private static void Board(string league, string json)
        {
            using (JsonDocument d = JsonDocument.Parse(json))
            {
                if (!d.RootElement.TryGetProperty("events", out JsonElement events)) return;
                foreach (JsonElement e in events.EnumerateArray())
                {
                    string id = Str(e, "id", 30);
                    lock (sync)
                    {
                        Match m = matches.Find(x => x.Id == id && x.League == league);
                        if (m == null || !e.TryGetProperty("competitions", out JsonElement cs) || cs.GetArrayLength() == 0) continue;
                        JsonElement c = cs[0], st, ty;
                        if (!c.TryGetProperty("status", out st) && !e.TryGetProperty("status", out st)) continue;
                        if (!st.TryGetProperty("type", out ty)) continue;
                        string state = Str(ty, "state", 8);
                        if (c.TryGetProperty("competitors", out JsonElement sides))
                            foreach (JsonElement s in sides.EnumerateArray())
                            {
                                string score = s.TryGetProperty("score", out JsonElement v) && v.ValueKind == JsonValueKind.Object ? Str(v, "displayValue", 6) : Str(s, "score", 6);
                                (Str(s, "homeAway", 5) == "away" ? m.Now.Away : m.Now.Home).Score = score;
                            }
                        m.Now.Live = state == "in";
                        if (state == "in") m.Seen = true;
                        if (state == "post" && m.Ended == 0) m.Ended = m.Seen ? Now() : 1;                     // 1: over before we saw it play, nothing to show
                        m.Now.Mid = State(league.Split('/')[0], state, Str(ty, "name", 60), Str(st, "displayClock", 10), (int)Num(st, "period"), Str(ty, "shortDetail", 24));
                    }
                }
            }
        }
        /// <summary>The words between the two scores, as in Today View (today.js, matchState).</summary>
        internal static string State(string sport, string state, string name, string clock, int period, string detail)
        {
            if (state == "post") return Word("final");
            if (name.Contains("HALFTIME")) return Word("half");
            if (name.Contains("SHOOTOUT") || name.Contains("PENALTY")) return Word("pens");
            if (name.Contains("DELAY") || name.Contains("SUSPENDED")) return Word("delayed");
            string n = Math.Max(1, period).ToString(CultureInfo.InvariantCulture);
            if (sport == "baseball")
            {
                System.Text.RegularExpressions.Match q = Regex.Match(detail, @"^(Top|Bot|Mid|End)\w*\s+(\d+)", RegexOptions.IgnoreCase);
                return q.Success ? (q.Groups[1].Value.StartsWith("B", StringComparison.OrdinalIgnoreCase) ? "\u25bc " : "\u25b2 ") + q.Groups[2].Value : Word("live");
            }
            if (sport == "basketball" || sport == "football") return (period > 4 ? Word("extra") : Word("q").Replace("{n}", n)) + (clock.Length > 0 && clock != "0.0" ? " \u00b7 " + clock : "");
            if (sport == "hockey") return (period > 3 ? Word("extra") : Word("p").Replace("{n}", n)) + (clock.Length > 0 ? " \u00b7 " + clock : "");
            return clock.Length > 0 && clock[0] != '0' ? clock : Word("live");
        }

        /// <summary>The rain that comes within the hour, or its end; null otherwise. Each value is what falls in the quarter of an hour before its time.</summary>
        internal static Item Rain(string json, long now)
        {
            using (JsonDocument d = JsonDocument.Parse(json))
            {
                JsonElement q = d.RootElement.GetProperty("minutely_15"), time = q.GetProperty("time"), mm = q.GetProperty("precipitation");
                bool flakes = q.TryGetProperty("snowfall", out JsonElement snow);
                long first = 0, dry = 0;
                int n = 0, from = -1;
                bool white = false;
                for (int i = 0; i < time.GetArrayLength() && i < 8; i++)
                {
                    long to = time[i].GetInt64() * 1000;
                    if (to <= now) continue;
                    double v = mm[i].ValueKind == JsonValueKind.Number ? mm[i].GetDouble() : 0;
                    if (v >= 0.1) { if (from < 0) { from = n; first = to - 15 * Min; white = flakes && snow[i].ValueKind == JsonValueKind.Number && snow[i].GetDouble() > 0; } }
                    else if (from >= 0 && dry == 0) dry = to - 15 * Min;
                    n++;
                }
                if (from < 0 || n < 3) return null;
                bool comes = first > now;
                long ms = comes ? first - now : from > 0 || dry == 0 ? -1 : dry - now;
                if (ms <= 0 || ms > 60 * Min) return null;
                string words = Word(comes ? (white ? "snow" : "rain") : white ? "snowEnd" : "rainEnd");
                return new Item { Kind = "rain", Icon = white ? "snow" : "rain", Color = "#64d2ff", Text = words.Replace("{n}", Math.Max(1, Math.Round(ms / (double)Min)).ToString(CultureInfo.InvariantCulture)) };
            }
        }

        /// <summary>What a machine says: the time left when it knows it, its name while it works, null when it does not (activities.js, machine).</summary>
        internal static Item House(string id, string name, string json, long now)
        {
            using (JsonDocument d = JsonDocument.Parse(json))
            {
                JsonElement e = d.RootElement;
                string s = Str(e, "state", 60), kind = id.Split('.')[0];
                e.TryGetProperty("attributes", out JsonElement a);
                Item i = new Item { Kind = "home", Icon = kind == "timer" ? "timer" : id.Contains("vacuum") || id.Contains("robot") ? "home" : "washer", Color = "#30d158", Text = name };
                if (Unknown.IsMatch(s)) return null;
                long end = 0, said = When(Str(e, "last_changed", 40));
                Func<double, long> rest = ms => { long since = said > 0 ? Math.Max(0, now - said) : 0; return ms > 0 && ms < 24 * 60 * Min ? now + (long)ms - (since < 10 * Min && since < ms ? since : 0) : 0; };
                if (kind == "timer") { if (s == "active") end = When(Str(a, "finishes_at", 40)); }
                else if (kind == "sensor")
                {
                    string unit = Str(a, "unit_of_measurement", 10);
                    double u = unit == "s" ? 1000 : unit == "min" ? Min : unit == "h" ? 60 * Min : 0;
                    System.Text.RegularExpressions.Match m = Left.Match(s);
                    bool number = double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double v);
                    if (Str(a, "device_class", 30) == "timestamp") end = When(s);
                    else if (u > 0) end = number ? rest(v * u) : 0;
                    else if (m.Success) end = rest((int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture) * 60 + int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture)) * (double)Min);
                    else return number || Idle.IsMatch(s) ? null : i;
                }
                else return Idle.IsMatch(s) ? null : i;
                if (end <= now || end > now + 24 * 60 * Min) return null;
                long left = Math.Max(1, (long)Math.Round((end - now) / (double)Min));
                i.Text = left < 60 ? Word("min").Replace("{n}", left.ToString(CultureInfo.InvariantCulture))
                                   : Word("hours").Replace("{h}", (left / 60).ToString(CultureInfo.InvariantCulture)).Replace("{m}", (left % 60).ToString(CultureInfo.InvariantCulture));
                return i;
            }
        }
        private static long When(string s) { return DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out DateTimeOffset t) ? t.ToUnixTimeMilliseconds() : 0; }

        /// <summary>A team's badge, as a file: asked once, from the one site the results come from.</summary>
        private static async Task Badge(Side s, CancellationToken stop)
        {
            if (s.Logo.Length == 0 || !s.Logo.StartsWith(Badges, StringComparison.Ordinal)) return;
            string from = s.Logo;
            lock (sync) if (logos.TryGetValue(from, out string kept)) { s.Logo = kept; return; }
            string path = "";
            await Try("badge", async () =>
            {
                using (CancellationTokenSource late = CancellationTokenSource.CreateLinkedTokenSource(stop))
                {
                    late.CancelAfter(8000);
                    using (HttpResponseMessage r = await Client().GetAsync(from, late.Token).ConfigureAwait(false))
                    {
                        byte[] b = r.IsSuccessStatusCode ? await r.Content.ReadAsByteArrayAsync().ConfigureAwait(false) : new byte[0];
                        if (b.Length < 100 || b.Length > 400000 || b[0] != 0x89 || b[1] != 0x50) return;
                        string p = Path.Combine(folder, "apl-badge-" + logos.Count.ToString(CultureInfo.InvariantCulture) + ".png");
                        File.WriteAllBytes(p, b);
                        path = p;
                    }
                }
            }).ConfigureAwait(false);
            if (stop.IsCancellationRequested) return;
            lock (sync) if (logos.Count < 40) logos[from] = path;
            s.Logo = path;                                                      // "": its letters
        }

        private static async Task<string> Text(string address, string bearer, CancellationToken stop)
        {
            using (CancellationTokenSource late = CancellationTokenSource.CreateLinkedTokenSource(stop))
            using (HttpRequestMessage q = new HttpRequestMessage(HttpMethod.Get, address))
            {
                late.CancelAfter(12000);
                if (bearer.Length > 0) q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
                using (HttpResponseMessage r = await Client().SendAsync(q, late.Token).ConfigureAwait(false))
                {
                    r.EnsureSuccessStatusCode();
                    return await r.Content.ReadAsStringAsync().ConfigureAwait(false);
                }
            }
        }
        private static HttpClient Client()
        {
            lock (sync) return http ?? (http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = 8 * 1024 * 1024 });
        }

        internal static string Word(string name) { lock (sync) return words.TryGetValue(name, out string w) ? w : ""; }
        private static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }
        private static double Num(JsonElement e, string name) { return e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out double n) ? n : 0; }
        private static string Str(JsonElement e, string name, int max)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out JsonElement v) || v.ValueKind != JsonValueKind.String) return "";
            StringBuilder b = new StringBuilder();
            foreach (char c in v.GetString()) { if (b.Length >= max) break; b.Append(c < ' ' || c == '\u007f' || c == '\u2028' || c == '\u2029' ? ' ' : c); }
            return b.ToString().Trim();
        }
    }
}
