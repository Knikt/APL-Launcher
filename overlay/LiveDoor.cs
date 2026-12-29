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
    /// The live doorbell over the app in front (2.1, Supporter): who may ring live, the camera's pictures, the door and
    /// what plays. The drawing is in LiveCard.cs. The launcher's page (launcher/js/doorbell.js) decides everything and
    /// gives it with each request ("apl_doorbell", "0": nothing): the doorbells chosen with their camera, and the lock
    /// or script chosen for each, left out with a kids profile. It starts from HomeAlerts.cs, whose address and token it
    /// uses; neither is ever written in the log.
    ///
    /// The picture is Home Assistant's MJPEG stream (/api/camera_proxy_stream), read here and shown picture by picture:
    /// a TV has one video decoder, and it belongs to the film. No stream: its still picture, twice a second. All of it
    /// stops with the card.
    ///
    /// What plays is paused only when we know that it plays: APL TV says it (docs/apl-tv-link.md), and Tizen says it for
    /// the apps whose sound goes through its audio manager. Otherwise no key is pressed. It goes on again only when it did
    /// stop after we asked.
    /// </summary>
    internal static class LiveDoor
    {
        internal sealed class Door { public string Id = "", How = "", Name = ""; }
        internal sealed class Bell { public string Id = "", Camera = ""; public Door Door; }
        /// <summary>Somebody rings: what the card shows.</summary>
        internal sealed class Ring { public string Title = "", Text = "", Tint = ""; public Bell Bell; public bool Paused; }

        private const int FrameMax = 3 * 1024 * 1024, Most = 12;
        internal static int EveryMs = 220, FirstMs = 6000, StillMs = 500, DoorMs = 15000, PauseMs = 3000;       // the tests shorten them
        private const string TvLink = "/tmp/apltv-link.json";
        private static readonly Regex Entity = new Regex(@"^[a-z0-9_]{1,60}\.[a-z0-9_]{1,120}\z"), CameraId = new Regex(@"^camera\.[a-z0-9_]{1,120}\z"),
            LockId = new Regex(@"^lock\.[a-z0-9_]{1,120}\z"), ScriptId = new Regex(@"^script\.[a-z0-9_]{1,120}\z");

        private static readonly object sync = new object();
        private static readonly List<Bell> bells = new List<Bell>();
        private static readonly Dictionary<string, string> words = new Dictionary<string, string>();
        private static bool pause;
        private static string told = "", file, folder;
        private static HttpClient http;
        /// <summary>"playing", "paused" or "" (not known): what the app in front says of its film. Set by Init; the tests replace it.</summary>
        internal static Func<string, Task<string>> Playing;
        internal static Func<string, bool, Task> Press;                      // (app, go on): the pause, or the play

        /// <summary>From the main thread, once. pictures: a folder in memory.</summary>
        public static void Init(string dataFolder, string pictures, Func<string, Task<string>> playing, Func<string, bool, Task> press)
        {
            folder = pictures;
            Playing = playing;
            Press = press;
            file = Path.Combine(dataFolder, "doorbell.json");
            Forget(0);
            try { if (File.Exists(file)) Read(File.ReadAllText(file)); } catch (Exception ex) { Program.Note("doorbell: " + ex.GetType().Name); }
        }

        public static void Configure(string json)
        {
            lock (sync)
            {
                if (json == told) return;
                Read(json);
                try { if (bells.Count == 0) File.Delete(file); else File.WriteAllText(file, json); }
                catch (Exception ex) { Program.Note("doorbell: " + ex.GetType().Name); }
            }
        }
        private static void Read(string json)
        {
            lock (sync)
            {
                told = json;
                bells.Clear();
                words.Clear();
                pause = false;
                if (json == "0" || json.Length > 60000) return;
                try
                {
                    using (JsonDocument d = JsonDocument.Parse(json))
                    {
                        JsonElement e = d.RootElement;
                        pause = e.TryGetProperty("pause", out JsonElement p) && p.ValueKind == JsonValueKind.True;
                        if (e.TryGetProperty("words", out JsonElement w) && w.ValueKind == JsonValueKind.Object)
                            foreach (JsonProperty x in w.EnumerateObject()) if (x.Value.ValueKind == JsonValueKind.String && words.Count < 40) words[x.Name] = Cut(x.Value.GetString(), 160);
                        if (!e.TryGetProperty("bells", out JsonElement l) || l.ValueKind != JsonValueKind.Array) return;
                        foreach (JsonElement i in l.EnumerateArray())
                        {
                            Bell b = new Bell { Id = Str(i, "id"), Camera = Str(i, "camera") };
                            if (bells.Count >= Most || !Entity.IsMatch(b.Id) || !CameraId.IsMatch(b.Camera)) continue;
                            if (i.TryGetProperty("door", out JsonElement door) && door.ValueKind == JsonValueKind.Object)
                            {
                                Door o = new Door { Id = Str(door, "id"), How = Str(door, "how"), Name = Str(door, "name") };
                                if ((LockId.IsMatch(o.Id) && (o.How == "unlock" || o.How == "open")) || (ScriptId.IsMatch(o.Id) && o.How == "run")) b.Door = o;
                            }
                            bells.Add(b);
                        }
                    }
                }
                catch (Exception ex) { bells.Clear(); Program.Note("doorbell: settings not read: " + ex.GetType().Name); }
            }
        }

        public static string Word(string name) { lock (sync) return words.TryGetValue(name, out string w) ? w : ""; }
        /// <summary>The doorbell chosen to show live, or null.</summary>
        public static Bell Chosen(string entity) { lock (sync) return entity.Length == 0 ? null : bells.Find(b => b.Id == entity); }

        // ---------- what plays ----------
        /// <summary>
        /// Before the card takes the remote: a key goes to the window that has it. Answers once the pause has been asked
        /// (or at once, when nothing says that it plays), then says whether the film did stop.
        /// </summary>
        public static async Task Pause(string app, Action<bool> stopped)
        {
            bool wanted;
            lock (sync) wanted = pause;
            if (!wanted || app.Length == 0) return;
            try
            {
                if (await Playing(app) != "playing") return;
                await Press(app, false);
                Watch(app, stopped);
            }
            catch (Exception ex) { Program.Note("doorbell: pause: " + ex.GetType().Name); }
        }
        private static async void Watch(string app, Action<bool> stopped)
        {
            try
            {
                for (int waited = 0; waited < PauseMs; waited += 300)
                {
                    await Task.Delay(300);
                    if (await Playing(app) == "playing") continue;
                    stopped(true);
                    return;
                }
            }
            catch (Exception) { }
        }
        /// <summary>Continue, once the card has gone: only what stopped because of us, and only if it is still stopped.</summary>
        public static async void GoOn(string app)
        {
            try { if (await Playing(app) != "playing") await Press(app, true); }
            catch (Exception ex) { Program.Note("doorbell: play: " + ex.GetType().Name); }
        }
        /// <summary>What APL TV wrote of what it plays (docs/apl-tv-link.md): "playing", "paused" or "".</summary>
        internal static string TvState(string json)
        {
            try
            {
                using (JsonDocument d = JsonDocument.Parse(json))
                {
                    JsonElement e = d.RootElement;
                    if (!e.TryGetProperty("front", out JsonElement f) || f.ValueKind != JsonValueKind.True || !e.TryGetProperty("playing", out JsonElement p) || p.ValueKind != JsonValueKind.Object) return "";
                    string s = Str(p, "state");
                    return s == "playing" || s == "paused" ? s : "";
                }
            }
            catch (Exception) { return ""; }
        }
        internal const string TvLinkCommand = "head -c 24000 " + TvLink + " 2>/dev/null";

        // ---------- the door ----------
        /// <summary>"opened", "refused" or "unsure" (no answer). Called once the person said yes twice (LiveCard.cs).</summary>
        public static async Task<string> Open(Door d)
        {
            if (d == null || !HomeAlerts.Access(out string url, out string token)) return "refused";
            string service = d.How == "run" ? "script/turn_on" : d.How == "open" ? "lock/open" : "lock/unlock";
            try
            {
                using (CancellationTokenSource late = new CancellationTokenSource(DoorMs))
                using (HttpRequestMessage q = Ask(HttpMethod.Post, url + "/api/services/" + service, token))
                {
                    q.Content = new StringContent("{\"entity_id\":\"" + d.Id + "\"}", Encoding.UTF8, "application/json");       // d.Id: letters, digits, one dot (Read)
                    using (HttpResponseMessage r = await Client().SendAsync(q, late.Token).ConfigureAwait(false)) return r.IsSuccessStatusCode ? "opened" : "refused";
                }
            }
            catch (Exception ex) { Program.Note("doorbell: door: " + ex.GetType().Name); return "unsure"; }
        }

        // ---------- the picture ----------
        /// <summary>The camera's pictures, each one a file, until stop. live: from its stream, otherwise stills.</summary>
        public static async void Look(string camera, CancellationToken stop, Action<Shot, bool> picture)
        {
            if (!HomeAlerts.Access(out string url, out string token)) return;
            try
            {
                await Task.Run(async delegate
                {
                    try { await Watching(url, token, camera, stop, s => picture(s, true)).ConfigureAwait(false); }
                    catch (Exception ex) { if (!stop.IsCancellationRequested) Program.Note("doorbell: stream: " + ex.GetType().Name); }
                    int bad = 0;
                    while (!stop.IsCancellationRequested)
                    {
                        Shot s = null;
                        try { s = await Still(url, token, camera, stop).ConfigureAwait(false); } catch (Exception) { }
                        if (stop.IsCancellationRequested) break;
                        if (s != null) { bad = 0; picture(s, false); }
                        else bad++;
                        await Task.Delay(bad > 0 ? Math.Min(5000, StillMs * (bad + 1)) : StillMs, stop).ConfigureAwait(false);
                    }
                }, stop);
            }
            catch (Exception) { }                                              // the card has gone
            Forget(0);
        }

        private static async Task Watching(string url, string token, string camera, CancellationToken stop, Action<Shot> picture)
        {
            using (CancellationTokenSource quiet = CancellationTokenSource.CreateLinkedTokenSource(stop))
            using (HttpRequestMessage q = Ask(HttpMethod.Get, url + "/api/camera_proxy_stream/" + camera, token))
            {
                quiet.CancelAfter(FirstMs);                                    // and again after each picture: a stream that stops gives its place to the stills
                using (HttpResponseMessage r = await Client().SendAsync(q, HttpCompletionOption.ResponseHeadersRead, quiet.Token).ConfigureAwait(false))
                {
                    if (!r.IsSuccessStatusCode || r.Content.Headers.ContentType == null || !r.Content.Headers.ContentType.MediaType.StartsWith("multipart/", StringComparison.OrdinalIgnoreCase)) return;
                    using (Stream s = await r.Content.ReadAsStreamAsync().ConfigureAwait(false))
                    using (quiet.Token.Register(delegate { try { s.Dispose(); } catch (Exception) { } }))
                    {
                        Frames frames = new Frames();
                        byte[] buffer = new byte[32768];
                        DateTime last = DateTime.MinValue;
                        int n;
                        while ((n = await s.ReadAsync(buffer, 0, buffer.Length, quiet.Token).ConfigureAwait(false)) > 0)
                        {
                            byte[] shot = frames.Add(buffer, n);
                            if (shot == null) continue;
                            quiet.CancelAfter(FirstMs);
                            if ((DateTime.UtcNow - last).TotalMilliseconds < EveryMs) continue;      // four or five a second are enough, and all this screen should draw
                            last = DateTime.UtcNow;
                            picture(Keep(shot));
                        }
                    }
                }
            }
        }
        private static async Task<Shot> Still(string url, string token, string camera, CancellationToken stop)
        {
            using (CancellationTokenSource late = CancellationTokenSource.CreateLinkedTokenSource(stop))
            using (HttpRequestMessage q = Ask(HttpMethod.Get, url + "/api/camera_proxy/" + camera + "?width=1280&height=720", token))
            {
                late.CancelAfter(4000);
                using (HttpResponseMessage r = await Client().SendAsync(q, late.Token).ConfigureAwait(false))
                {
                    if (!r.IsSuccessStatusCode) return null;
                    byte[] b = await r.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                    return b.Length > 4 && b.Length <= FrameMax && ((b[0] == 0xff && b[1] == 0xd8) || (b[0] == 0x89 && b[1] == 0x50)) ? Keep(b) : null;
                }
            }
        }

        /// <summary>The JPEG pictures of a stream: from their first bytes (FF D8 FF) to their last ones (FF D9), whatever the parts around them say.</summary>
        internal sealed class Frames
        {
            private readonly MemoryStream shot = new MemoryStream();
            private bool inside;
            private int length = -1;                                           // what the part's own header says, when it does
            private readonly StringBuilder head = new StringBuilder();
            private byte before, before2;

            /// <summary>The last whole picture in these bytes, or null.</summary>
            public byte[] Add(byte[] b, int n)
            {
                byte[] last = null;
                for (int i = 0; i < n; i++)
                {
                    byte c = b[i];
                    if (!inside)
                    {
                        if (before2 == 0xff && before == 0xd8 && c == 0xff)
                        {
                            inside = true;
                            Match m = Regex.Match(head.ToString(), @"content-length:\s*(\d{2,8})", RegexOptions.IgnoreCase | RegexOptions.RightToLeft);
                            length = m.Success ? int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture) : -1;
                            if (length > FrameMax) length = -1;
                            shot.SetLength(0);
                            shot.WriteByte(0xff); shot.WriteByte(0xd8);
                            head.Clear();
                        }
                        else if (c < 128) { if (head.Length > 2000) head.Remove(0, 1000); head.Append((char)c); }
                    }
                    if (inside)
                    {
                        // A thumbnail inside a picture ends with FF D9 too: the length says where the picture really ends
                        if (length > 0 && shot.Length < length)
                        {
                            int take = (int)Math.Min(length - shot.Length, n - i);
                            shot.Write(b, i, take);
                            i += take - 1;
                            c = b[i];
                        }
                        else shot.WriteByte(c);
                        bool end = length > 0 ? shot.Length >= length : before == 0xff && c == 0xd9;
                        if (end) { last = shot.ToArray(); inside = false; c = 0; before = 0; }
                        else if (shot.Length > FrameMax) { inside = false; c = 0; before = 0; }
                    }
                    before2 = before;
                    before = c;
                }
                return last;
            }
        }

        internal sealed class Shot { public string Path = ""; public int W, H; }         // W and H: 0 when the file does not say

        /// <summary>The picture's own width and height, from its header: a doorbell can be 4:3, or taller than wide.</summary>
        internal static int[] Size(byte[] b)
        {
            if (b.Length > 24 && b[0] == 0x89) return new[] { (b[18] << 8) | b[19], (b[22] << 8) | b[23] };
            for (int i = 2; i + 9 < b.Length && b[i] == 0xff;)
            {
                int m = b[i + 1];
                if (m == 0xff) { i++; continue; }
                if (m >= 0xc0 && m <= 0xcf && m != 0xc4 && m != 0xc8 && m != 0xcc) return new[] { (b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6] };
                i += 2 + ((b[i + 2] << 8) | b[i + 3]);
            }
            return new[] { 0, 0 };
        }

        // Each picture under a new name: NUI keeps a picture by its address. Only the last three stay.
        private static long number;
        private static Shot Keep(byte[] b)
        {
            string path = Path.Combine(folder, "apl-live-" + Interlocked.Increment(ref number).ToString("D10", CultureInfo.InvariantCulture) + ".jpg");
            File.WriteAllBytes(path, b);
            Forget(3);
            int[] size = Size(b);
            return new Shot { Path = path, W = size[0], H = size[1] };
        }
        private static void Forget(int but)
        {
            try
            {
                string[] f = Directory.GetFiles(folder, "apl-live-*.jpg");
                Array.Sort(f, StringComparer.Ordinal);
                for (int i = 0; i < f.Length - but; i++) File.Delete(f[i]);
            }
            catch (Exception) { }
        }

        private static HttpClient Client()
        {
            // No redirection: the token goes to Home Assistant and nowhere else
            lock (sync) return http ?? (http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { Timeout = Timeout.InfiniteTimeSpan });
        }
        private static HttpRequestMessage Ask(HttpMethod how, string address, string token)
        {
            HttpRequestMessage q = new HttpRequestMessage(how, address);
            q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            return q;
        }
        private static string Cut(string s, int max)
        {
            StringBuilder b = new StringBuilder();
            foreach (char c in s) { if (b.Length >= max) break; b.Append(c < ' ' || c == '\u007f' || c == '\u2028' || c == '\u2029' ? ' ' : c); }
            return b.ToString().Trim();
        }
        private static string Str(JsonElement e, string name) { return e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.String ? Cut(v.GetString(), 200) : ""; }
    }
}
