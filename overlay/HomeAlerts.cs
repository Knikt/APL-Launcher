using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace APL
{
    /// <summary>
    /// Home Alerts over the app in front (2.0): Home Assistant's doorbell, a machine that has finished, a door left
    /// open, an automation's text, as a card at the top right (PanelBubble.cs). The launcher's page
    /// (launcher/js/homealerts.js) shows them itself while it is on screen, and gives this app what to listen to each
    /// time it speaks to it (overlay.js, "apl_home_alerts"). The rules are those of launcher/js/alertrules.js.
    /// Off until the launcher turns it on: no link, no thread. On, one WebSocket to Home Assistant, only while the
    /// screen is on with another app in front, with the entities the user chose and nothing else. It connects out:
    /// nothing here waits for a connection. The address and the token are kept in this app's own folder, and go
    /// with the setting.
    /// </summary>
    internal static class HomeAlerts
    {
        internal sealed class Alert { public string Title = "", Text = "", Icon = "home", Tint = "", Picture = "", Camera = "", Bell = ""; public int Ms = 8000; }
        private sealed class Item { public string Id, Kind, Name, State; public double Busy, Since, Told; }
        private sealed class Settings
        {
            public string Url, Token, Camera = "", Bell = "", Done = "", Open = "", Long = "";
            public bool Text;
            public int Minutes = 10;
            public List<Item> Items = new List<Item>();
        }

        private const string Event = "apl_launcher_notify";
        private const int MostItems = 40, MessageMax = 4 * 1024 * 1024, PictureMax = 3 * 1024 * 1024, PingMs = 60000, SilentMs = 150000;
        private const double BusyMs = 60000, FreshMs = 60000;
        internal static int[] Waits = { 2000, 5000, 15000, 60000, 300000 };                       // the tests shorten them
        private static readonly Regex Entity = new Regex(@"^[a-z0-9_]{1,60}\.[a-z0-9_]{1,120}\z"), CameraId = new Regex(@"^(camera|image)\.[a-z0-9_]{1,120}\z"),
            Tint = new Regex(@"^#[0-9a-fA-F]{6}\z"), Button = new Regex(@"^(event|button|input_button)\."),
            Idle = new Regex(@"^(off|idle|ready|standby|stop|stopped|finish|finished|complete|completed|done|end|ended|program_ended|none|inactive|not_running|docked|returning|power_off|powered_off|closed|0)\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant),
            Unknown = new Regex(@"^(unknown|unavailable|)\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant), Opened = new Regex(@"^(on|open|opening)\z", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly HashSet<string> Icons = new HashSet<string> { "bell", "door", "washer", "home", "info", "music", "lock", "leaf", "sun", "rain", "storm", "timer", "person", "phone", "shield" };

        private static readonly object sync = new object();
        private static HttpClient http;
        private static Settings conf;
        private static string told = "", file, folder;
        private static CancellationTokenSource link;                       // the link that is open, or being opened
        private static Timer doors;
        private static double from;                                        // what happened before this moment, the launcher has told
        private static Func<bool> listening;
        private static Action<Alert> onAlert;
        private static SynchronizationContext main;

        /// <summary>From the main thread, once. pictures: a folder in memory. appInFront: the screen is on, and it is not the launcher that shows.</summary>
        public static void Init(string dataFolder, string pictures, Func<bool> appInFront, Action<Alert> show)
        {
            main = SynchronizationContext.Current;
            folder = pictures;
            listening = appInFront;
            onAlert = show;
            file = Path.Combine(dataFolder, "home-alerts.json");
            ForgetPictures();
            try { if (File.Exists(file)) Take(File.ReadAllText(file)); } catch (Exception ex) { Program.Note("home alerts: " + ex.Message); }
            Follow();
        }

        /// <summary>(2.1) Home Assistant's address and token, for the live doorbell (LiveDoor.cs). They stay in this app.</summary>
        internal static bool Access(out string url, out string token)
        {
            lock (sync) { url = conf?.Url ?? ""; token = conf?.Token ?? ""; }
            return url.Length > 0;
        }

        /// <summary>What the launcher says: "0" (off), or { url, token, text, minutes, camera, items, words }.</summary>
        public static void Configure(string json)
        {
            if (json == told) return;
            Take(json);
            try { if (conf == null) File.Delete(file); else File.WriteAllText(file, json); }
            catch (Exception ex) { Program.Note("home alerts: " + ex.Message); }
            Follow();
        }

        private static void Take(string json)
        {
            Close();
            lock (sync) { told = json; conf = json == "0" ? null : Read(json); }
        }

        private static Settings Read(string json)
        {
            try
            {
                using (JsonDocument d = JsonDocument.Parse(json))
                {
                    JsonElement e = d.RootElement;
                    Settings s = new Settings { Url = Str(e, "url", 300), Token = Str(e, "token", 2000), Text = Yes(e, "text") };
                    if (!Uri.TryCreate(s.Url, UriKind.Absolute, out Uri u) || (u.Scheme != "http" && u.Scheme != "https") || u.UserInfo.Length > 0 || u.PathAndQuery != "/" || s.Token.Length == 0) return null;
                    s.Url = u.GetLeftPart(UriPartial.Authority);
                    foreach (char c in s.Token) if (c <= ' ' || c > '~') return null;                 // it goes into a header
                    if (e.TryGetProperty("minutes", out JsonElement m) && m.ValueKind == JsonValueKind.Number) s.Minutes = (int)Math.Max(1, Math.Min(240, m.GetDouble()));
                    string camera = Str(e, "camera", 200);
                    if (CameraId.IsMatch(camera)) s.Camera = camera;
                    if (e.TryGetProperty("words", out JsonElement w)) { s.Bell = Str(w, "bell", 120); s.Done = Str(w, "done", 120); s.Open = Str(w, "open", 120); s.Long = Str(w, "long", 120); }
                    if (e.TryGetProperty("items", out JsonElement items) && items.ValueKind == JsonValueKind.Array)
                        foreach (JsonElement i in items.EnumerateArray())
                        {
                            Item it = new Item { Id = Str(i, "id", 200), Kind = Str(i, "kind", 10), Name = Str(i, "name", 80) };
                            if (s.Items.Count >= MostItems) break;
                            if (Entity.IsMatch(it.Id) && (it.Kind == "bell" || it.Kind == "done" || it.Kind == "open")) s.Items.Add(it);
                        }
                    return s.Items.Count > 0 || s.Text ? s : null;
                }
            }
            catch (Exception ex) { Program.Note("home alerts: settings not read: " + ex.GetType().Name); return null; }      // never its text: the token is in it
        }

        /// <summary>Another app is in front, the launcher is back, the screen sleeps or wakes: the link follows.</summary>
        public static void Follow()
        {
            bool want = false;
            try { want = conf != null && listening(); } catch (Exception) { }
            if (!want) { Close(); return; }
            lock (sync)
            {
                if (link != null) return;
                from = Now();
                link = new CancellationTokenSource();
                Settings s = conf;
                CancellationToken stop = link.Token;
                Task.Run(() => Stay(s, stop));
            }
        }
        private static void Close()
        {
            lock (sync)
            {
                CancellationTokenSource l = link;
                link = null;
                doors?.Dispose();
                doors = null;
                if (l != null) l.Cancel();
            }
        }

        // ---------- the link ----------
        private static async Task Stay(Settings s, CancellationToken stop)
        {
            int tries = 0;
            while (!stop.IsCancellationRequested)
            {
                string end = "";
                try { end = await Talk(s, stop, delegate { tries = 0; }); }
                catch (OperationCanceledException) { }
                catch (Exception ex) { end = ex.GetType().Name; }
                if (stop.IsCancellationRequested) return;
                // Home Assistant bans who insists with a wrong token: asked again rarely
                if (end == "refused") tries = Waits.Length - 1;
                if (tries == 0 || end == "refused") Program.Note("home alerts: link lost (" + end + ")");
                try { await Task.Delay(Waits[Math.Min(tries++, Waits.Length - 1)], stop); } catch (OperationCanceledException) { return; }
            }
        }

        private static async Task<string> Talk(Settings s, CancellationToken stop, Action ready)
        {
            using (ClientWebSocket ws = new ClientWebSocket())
            using (CancellationTokenSource over = CancellationTokenSource.CreateLinkedTokenSource(stop))
            {
                over.CancelAfter(10000);                                            // connected and let in within 10 seconds
                await ws.ConnectAsync(new Uri("ws" + s.Url.Substring(4) + "/api/websocket"), over.Token).ConfigureAwait(false);
                int id = 0, entities = 0, texts = 0;
                byte[] buffer = new byte[16384];
                MemoryStream message = new MemoryStream();
                double heard = Now();
                Func<string, Task> send = text => ws.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(text)), WebSocketMessageType.Text, true, over.Token);
                Task<WebSocketReceiveResult> next = ws.ReceiveAsync(new ArraySegment<byte>(buffer), over.Token);
                while (true)
                {
                    if (await Task.WhenAny(next, Task.Delay(PingMs, over.Token)).ConfigureAwait(false) != next)
                    {
                        over.Token.ThrowIfCancellationRequested();
                        if (Now() - heard > SilentMs) return "silent";              // the router restarted: nothing says it otherwise
                        if (entities + texts > 0) await send("{\"id\":" + ++id + ",\"type\":\"ping\"}").ConfigureAwait(false);
                        continue;
                    }
                    WebSocketReceiveResult r = await next.ConfigureAwait(false);
                    if (r.MessageType != WebSocketMessageType.Text) return "closed";
                    if (message.Length + r.Count > MessageMax) return "too long";
                    message.Write(buffer, 0, r.Count);
                    if (r.EndOfMessage)
                    {
                        heard = Now();
                        using (JsonDocument d = JsonDocument.Parse(message.ToArray()))
                        {
                            JsonElement m = d.RootElement;
                            string type = Str(m, "type", 40);
                            if (type == "auth_required") await send("{\"type\":\"auth\",\"access_token\":" + Q(s.Token) + "}").ConfigureAwait(false);
                            else if (type == "auth_invalid") return "refused";
                            else if (type == "auth_ok")
                            {
                                over.CancelAfter(Timeout.Infinite);
                                ready();
                                if (s.Items.Count > 0)
                                {
                                    HashSet<string> ids = new HashSet<string>();
                                    foreach (Item i in s.Items) ids.Add(Q(i.Id));
                                    await send("{\"id\":" + (entities = ++id) + ",\"type\":\"subscribe_entities\",\"entity_ids\":[" + string.Join(",", ids) + "]}").ConfigureAwait(false);
                                }
                                if (s.Text) await send("{\"id\":" + (texts = ++id) + ",\"type\":\"subscribe_events\",\"event_type\":\"" + Event + "\"}").ConfigureAwait(false);
                            }
                            else if (type == "event" && m.TryGetProperty("event", out JsonElement ev) && ev.ValueKind == JsonValueKind.Object && m.TryGetProperty("id", out JsonElement n) && n.TryGetInt32(out int of))
                            {
                                if (of == entities && entities > 0) States(s, ev, stop);
                                else if (of == texts && texts > 0 && ev.TryGetProperty("data", out JsonElement data)) Text(s, data, stop);
                            }
                        }
                        message.SetLength(0);
                    }
                    next = ws.ReceiveAsync(new ArraySegment<byte>(buffer), over.Token);
                }
            }
        }

        // ---------- the rules (launcher/js/alertrules.js) ----------
        private static void States(Settings s, JsonElement ev, CancellationToken stop)
        {
            lock (sync)
            {
                foreach (string part in new[] { "a", "c" })
                {
                    if (!ev.TryGetProperty(part, out JsonElement map) || map.ValueKind != JsonValueKind.Object) continue;
                    foreach (Item i in s.Items)
                    {
                        if (!map.TryGetProperty(i.Id, out JsonElement x) || x.ValueKind != JsonValueKind.Object) continue;
                        if (part == "c" && (!x.TryGetProperty("+", out x) || x.ValueKind != JsonValueKind.Object)) continue;
                        if (!x.TryGetProperty("s", out JsonElement st) || st.ValueKind != JsonValueKind.String) continue;
                        double at = x.TryGetProperty("lc", out JsonElement lc) && lc.ValueKind == JsonValueKind.Number ? lc.GetDouble() * 1000 : Now();
                        One(s, i, st.GetString(), at, part == "a", stop);
                    }
                }
            }
            Doors(s, stop);
        }
        private static void One(Settings s, Item i, string state, double changed, bool first, CancellationToken stop)
        {
            if (state.Length > 120) state = state.Substring(0, 120);
            if (Unknown.IsMatch(state)) return;                                    // gone for a moment: what it said last still holds
            string before = i.State;
            i.State = state;
            if (i.Kind == "bell")
            {
                if (before == state || (first && (Now() - changed > 30000 || changed < from))) return;
                if (Button.IsMatch(i.Id))
                {
                    // Its state is the time of the last ring; an old one is given again after a restart of Home Assistant
                    if (!DateTimeOffset.TryParse(state, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out DateTimeOffset ring) || changed - ring.ToUnixTimeMilliseconds() > FreshMs) return;
                }
                else if (!state.Equals("on", StringComparison.OrdinalIgnoreCase)) return;
                Tell(s, new Alert { Title = i.Name, Text = s.Bell, Icon = "bell", Tint = "#0a84ff", Ms = 12000, Camera = s.Camera, Bell = i.Id }, stop);
            }
            else if (i.Kind == "done")
            {
                if (!Idle.IsMatch(state)) { if (i.Busy == 0) i.Busy = changed; return; }
                double since = i.Busy;
                i.Busy = 0;
                if (since == 0 || changed - since < BusyMs || (first && changed < from)) return;
                Tell(s, new Alert { Title = i.Name, Text = s.Done, Icon = "washer", Tint = "#30d158" }, stop);
            }
            else
            {
                if (!Opened.IsMatch(state)) { i.Since = 0; return; }
                if (i.Since > 0 && before != null && Opened.IsMatch(before) && !first) return;
                i.Since = changed;
                if (first && i.Told != changed && changed + s.Minutes * 60000.0 < from) i.Told = changed;       // the launcher has told it
            }
        }
        /// <summary>One timer, for the first of the doors whose time comes.</summary>
        private static void Doors(Settings s, CancellationToken stop)
        {
            lock (sync)
            {
                if (stop.IsCancellationRequested) return;
                double now = Now(), next = 0;
                foreach (Item i in s.Items)
                {
                    if (i.Kind != "open" || i.Since == 0 || i.Told == i.Since) continue;
                    double due = i.Since + s.Minutes * 60000.0;
                    if (due > now) { next = next == 0 ? due : Math.Min(next, due); continue; }
                    i.Told = i.Since;
                    int n = (int)Math.Max(1, Math.Round((now - i.Since) / 60000));
                    Tell(s, new Alert { Title = i.Name, Text = n > 60 ? s.Long : s.Open.Replace("{n}", n.ToString(CultureInfo.InvariantCulture)), Icon = "door", Tint = "#ff9f0a" }, stop);
                }
                doors?.Dispose();
                doors = next == 0 ? null : new Timer(delegate { Doors(s, stop); }, null, (int)Math.Min(next - now + 50, 3600000), Timeout.Infinite);
            }
        }
        private static void Text(Settings s, JsonElement d, CancellationToken stop)
        {
            if (d.ValueKind != JsonValueKind.Object) return;
            string title = Str(d, "title", 80), words = Str(d, "message", 240), icon = Str(d, "icon", 20), tint = Str(d, "color", 7), camera = Str(d, "camera", 200);
            if (title.Length == 0 && words.Length == 0) return;
            Alert a = new Alert { Title = title.Length > 0 ? title : words, Text = title.Length > 0 ? words : "", Icon = Icons.Contains(icon) ? icon : "home", Tint = Tint.IsMatch(tint) ? tint : "#64d2ff", Camera = CameraId.IsMatch(camera) ? camera : "" };
            if (d.TryGetProperty("seconds", out JsonElement sec) && sec.ValueKind == JsonValueKind.Number && sec.GetDouble() > 0) a.Ms = (int)(Math.Max(3, Math.Min(30, sec.GetDouble())) * 1000);
            Tell(s, a, stop);
        }

        private static async void Tell(Settings s, Alert a, CancellationToken stop)
        {
            try
            {
                if (a.Camera.Length > 0 && LiveDoor.Chosen(a.Bell) == null) a.Picture = await Picture(s, a.Camera, stop).ConfigureAwait(false);
                if (stop.IsCancellationRequested) return;                           // the launcher is back: it shows it
                if (main != null) main.Post(delegate { onAlert(a); }, null); else onAlert(a);
            }
            catch (Exception ex) { Program.Note("home alerts: " + ex.GetType().Name); }
        }
        /// <summary>The camera's picture as it is now, in a file. "": not within 3 seconds, or not a picture.</summary>
        private static async Task<string> Picture(Settings s, string camera, CancellationToken stop)
        {
            try
            {
                // No redirection: the token goes to Home Assistant and nowhere else
                if (http == null) http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { MaxResponseContentBufferSize = PictureMax };
                using (CancellationTokenSource late = CancellationTokenSource.CreateLinkedTokenSource(stop))
                using (HttpRequestMessage q = new HttpRequestMessage(HttpMethod.Get, s.Url + "/api/camera_proxy/" + camera + "?width=512&height=288"))
                {
                    late.CancelAfter(3000);
                    q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", s.Token);
                    using (HttpResponseMessage r = await http.SendAsync(q, late.Token).ConfigureAwait(false))
                    {
                        if (!r.IsSuccessStatusCode) return "";
                        byte[] b = await r.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                        if (b.Length < 4 || b.Length > PictureMax || !((b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff) || (b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4e))) return "";
                        ForgetPictures();
                        string path = Path.Combine(folder, "apl-camera-" + DateTime.UtcNow.Ticks.ToString(CultureInfo.InvariantCulture) + ".jpg");       // a new name: NUI keeps a picture by its address
                        File.WriteAllBytes(path, b);
                        return path;
                    }
                }
            }
            catch (Exception ex) { Program.Note("home alerts: camera: " + ex.GetType().Name); return ""; }
        }
        private static void ForgetPictures()
        {
            try { foreach (string f in Directory.GetFiles(folder, "apl-camera-*.jpg")) File.Delete(f); } catch (Exception) { }
        }

        private static double Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }
        private static string Q(string s) { return "\"" + JsonEncodedText.Encode(s ?? "").ToString() + "\""; }
        private static bool Yes(JsonElement e, string name) { return e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.True; }
        private static string Str(JsonElement e, string name, int max)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out JsonElement v)) return "";
            string s = v.ValueKind == JsonValueKind.String ? v.GetString() : v.ValueKind == JsonValueKind.Number ? v.GetRawText() : "";
            StringBuilder b = new StringBuilder(Math.Min(s.Length, max));
            foreach (char c in s) { if (b.Length >= max) break; b.Append(c < ' ' || c == '\u007f' || c == '\u2028' || c == '\u2029' ? ' ' : c); }
            return b.ToString().Trim();
        }
    }
}
