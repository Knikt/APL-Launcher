using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;

namespace APL
{
    /// <summary>
    /// Phone Music (2.0): what plays on a paired phone (the APL Remote app), for the launcher's page and for the
    /// bubble over the apps (PanelBubble.cs). The same server as LG's (webos/service/phonemusic.js) and Android's
    /// (PhoneMusic.kt), on port 8770, on the home network only:
    ///   /phone  a phone: a challenge, the HMAC-SHA256 proof that it has its key (never sent), then "art", "now",
    ///           "stop". The TV sends it "cmd" (play, pause, next...).
    ///   /ui     the launcher's page (launcher/js/nowplaying.js), from this screen only and with the secret it gave
    ///           when it launched this app: state, song, pairing. It sends "cmd", "pairing", "forget".
    ///   /info   this TV's name, for APL Remote looking for TVs on the Wi-Fi
    /// Off until the launcher turns it on (Settings, Remote and Devices, Phone Music): no server, no thread. On, it
    /// waits for a connection and pings a connected phone every 25 s, nothing else.
    /// Each phone has its own key, given only while the launcher shows "Add a Phone" (5 minutes at most), so one can
    /// be forgotten alone. Everything that comes in is bounded: sizes, times, number of connections and messages.
    /// </summary>
    internal static class PhoneMusic
    {
        internal static int Port = 8770;
        internal static IPAddress Address = IPAddress.Any;          // both changed by the tests only
        private const int MaxPhones = 8, MaxConns = 12, MaxPages = 3, PerAddress = 4, CodeTries = 6;
        private const int PairMs = 5 * 60000, CodeMs = 2 * 60000, HelloMs = 10000, GraceMs = 6000, PingMs = 25000;
        private const int ArtMax = 400000, ArtsKept = 20, Small = 4096, Big = ArtMax + 4096;
        private static readonly string[] Commands = { "play", "pause", "playpause", "next", "prev", "seek", "vol+", "vol-" };

        [DllImport("libvconf.so.0")] private static extern IntPtr vconf_get_str(string key);
        [DllImport("libc.so.6")] private static extern void free(IntPtr pointer);

        /// <summary>What plays, rebuilt from the fields the launcher knows, each one bounded.</summary>
        internal sealed class Song
        {
            public string Title, Artist, Album, App, AppName, Art, Tint;
            public long Dur, Pos, At;
            public double Speed;
            public bool Playing;
            public string Json()
            {
                return "{\"title\":" + Q(Title) + ",\"artist\":" + Q(Artist) + ",\"album\":" + Q(Album) + ",\"app\":" + Q(App) + ",\"appName\":" + Q(AppName) +
                       ",\"art\":" + Q(Art) + ",\"color\":" + Q(Tint) + ",\"dur\":" + Dur + ",\"pos\":" + Pos + ",\"at\":" + At +
                       ",\"speed\":" + Speed.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture) + ",\"playing\":" + (Playing ? "true" : "false") + "}";
            }
        }
        private sealed class Phone { public string Id, Name, Key; public long At; }
        private sealed class Pairing { public string Key, Code = "", Name = ""; public DateTime Until, CodeAt; public int Tries; public Conn From; public Timer End; }

        private static readonly object sync = new object();        // everything below; sending is inside too, with a short timeout
        private static readonly List<Conn> conns = new List<Conn>(), pages = new List<Conn>();
        private static readonly List<Phone> phones = new List<Phone>();
        private static readonly List<string> arts = new List<string>();     // ids of the covers in the folder, oldest first
        private static TcpListener listener;
        private static Timer pings;
        private static Pairing pair;
        private static Song shown;
        private static string lastSong = "", secret = "", problem = "", file, folder;
        private static bool on;
        private static int sockets;
        private static SynchronizationContext main;
        private static Action<Song> onSong;

        /// <summary>Show Over Apps, and not Do Not Disturb: a new song may show over the app in front.</summary>
        public static bool Over { get; private set; } = true;
        /// <summary>What plays now, or null (the Control Center's tile).</summary>
        public static Song Now { get { lock (sync) return shown; } }

        /// <summary>From the main thread, once. covers: a folder in memory for the covers. song: a new song, a pause or null (nothing any more), on the main thread.</summary>
        public static void Init(string dataFolder, string covers, Action<Song> song)
        {
            main = SynchronizationContext.Current;
            onSong = song;
            folder = covers;
            file = Path.Combine(dataFolder, "phone-music.json");
            // Covers of a run that was cut short
            try { foreach (string old in Directory.GetFiles(folder, "apl-music-*.jpg")) File.Delete(old); } catch (Exception) { }
            lock (sync)
            {
                Load();
                if (on) StartServer();
            }
        }

        /// <summary>From the launcher at each of its launches: "on|over|secret of its page" (launcher/js/overlay.js).</summary>
        public static void Configure(string text)
        {
            string[] p = text.Split('|');
            if (p.Length < 3) return;
            lock (sync)
            {
                bool want = p[0] == "1", over = p[1] == "1", save = want != on || over != Over;
                on = want;
                Over = over;
                secret = p[2].Length >= 20 ? p[2] : "";
                if (save) Save();
                if (on) StartServer(); else StopServer();
            }
        }

        // ---------- kept in the app's data folder ----------
        private static void Load()
        {
            try
            {
                if (!File.Exists(file)) return;
                using (JsonDocument doc = JsonDocument.Parse(File.ReadAllText(file)))
                {
                    JsonElement r = doc.RootElement;
                    on = Bool(r, "on");
                    Over = Bool(r, "over");
                    if (r.TryGetProperty("phones", out JsonElement list) && list.ValueKind == JsonValueKind.Array)
                        foreach (JsonElement x in list.EnumerateArray())
                            if (phones.Count < MaxPhones && Str(x, "key").Length >= 12)
                                phones.Add(new Phone { Id = Str(x, "id"), Name = Str(x, "name"), Key = Str(x, "key"), At = Num(x, "at", long.MaxValue / 2) });
                }
            }
            catch (Exception ex) { Program.Note("phone music: " + ex.Message); }
        }
        private static void Save()
        {
            try
            {
                StringBuilder s = new StringBuilder("{\"on\":" + (on ? "true" : "false") + ",\"over\":" + (Over ? "true" : "false") + ",\"phones\":[");
                for (int i = 0; i < phones.Count; i++)
                    s.Append(i > 0 ? "," : "").Append("{\"id\":" + Q(phones[i].Id) + ",\"name\":" + Q(phones[i].Name) + ",\"key\":" + Q(phones[i].Key) + ",\"at\":" + phones[i].At + "}");
                File.WriteAllText(file, s.Append("]}").ToString());
            }
            catch (Exception ex) { Program.Note("phone music: " + ex.Message); }
        }

        // ---------- on and off (inside the lock) ----------
        private static void StartServer()
        {
            if (listener != null) return;
            problem = "";
            try
            {
                TcpListener l = new TcpListener(Address, Port);
                l.Start(8);
                listener = l;
                new Thread(() => Accept(l)) { IsBackground = true, Name = "phone-music" }.Start();
                Program.Note("phone music: listening on " + Port);
            }
            catch (Exception ex) { problem = "port"; Program.Note("phone music: " + ex.Message); }
        }
        private static void StopServer()
        {
            if (listener == null) return;
            EndPairing();
            try { listener.Stop(); } catch (Exception) { }
            listener = null;
            pings?.Dispose();
            pings = null;
            foreach (Conn c in new List<Conn>(conns)) { c.Song = null; c.Close(); }
            Show();
            foreach (Conn p in new List<Conn>(pages)) { p.Send(Status()); p.Close(); }
            foreach (string id in arts) try { File.Delete(CoverFile(id)); } catch (Exception) { }
            arts.Clear();
            Program.Note("phone music: stopped");
        }

        // ---------- the launcher's page ----------
        private static string Status()
        {
            StringBuilder s = new StringBuilder("{\"t\":\"status\",\"on\":" + (listener != null ? "true" : "false") + (problem.Length > 0 ? ",\"error\":" + Q(problem) : "") +
                                                ",\"host\":" + Q(LanAddress()) + ",\"port\":" + Port + ",\"name\":" + Q(TvName()) + ",\"phones\":[");
            for (int i = 0; i < phones.Count; i++)
            {
                Phone p = phones[i];
                s.Append(i > 0 ? "," : "").Append("{\"id\":" + Q(p.Id) + ",\"name\":" + Q(p.Name) + ",\"at\":" + p.At + ",\"connected\":" + (conns.Exists(c => c.Phone == p) ? "true" : "false") + "}");
            }
            s.Append("],\"pairing\":" + (pair == null ? "null" : "{\"key\":" + Q(pair.Key) + ",\"left\":" + (long)Math.Max(0, (pair.Until - DateTime.UtcNow).TotalMilliseconds) + "}") + "}");
            return s.ToString();
        }
        private static void ToPages(string json) { foreach (Conn c in new List<Conn>(pages)) c.Send(json); }

        /// <summary>The cover goes to a page once, just before the first song that has it.</summary>
        private static void SendSong(Conn page)
        {
            if (shown == null) { page.Send("{\"t\":\"stop\"}"); return; }
            if (shown.Art.Length > 0 && shown.Art != page.Art && arts.Contains(shown.Art))
            {
                try
                {
                    page.Send("{\"t\":\"art\",\"id\":" + Q(shown.Art) + ",\"jpg\":\"" + Convert.ToBase64String(File.ReadAllBytes(CoverFile(shown.Art))) + "\"}");
                    page.Art = shown.Art;
                }
                catch (IOException) { }
            }
            page.Send("{\"t\":\"now\",\"now\":" + shown.Json() + "}");
        }

        private static void ServePage(Conn c)
        {
            lock (sync)
            {
                if (pages.Count >= MaxPages) { pages[0].Close(); pages.RemoveAt(0); }
                pages.Add(c);
                c.Send(Status());
                if (shown != null) SendSong(c);
            }
            try
            {
                while (true)
                {
                    string text = c.Read();
                    if (text == null) break;
                    using (JsonDocument doc = JsonDocument.Parse(text))
                    {
                        JsonElement m = doc.RootElement;
                        string t = Str(m, "t");
                        if (t == "cmd") Command(Str(m, "do"), Num(m, "pos", 86400000));
                        else if (t == "pairing") lock (sync) { if (Bool(m, "on")) StartPairing(); else if (pair != null) { EndPairing(); ToPages(Status()); } }
                        else if (t == "forget") Forget(Str(m, "id"));
                    }
                }
            }
            catch (Exception) { }
            finally
            {
                lock (sync)
                {
                    pages.Remove(c);
                    if (pages.Count == 0) EndPairing();              // the panel with the code went with it
                }
            }
        }

        // ---------- what plays: the phone that plays, else the last one that did (inside the lock) ----------
        private static Conn Pick()
        {
            Conn best = null;
            foreach (Conn c in conns)
                if (c.Song != null && (best == null || (c.Song.Playing && !best.Song.Playing) || (c.Song.Playing == best.Song.Playing && c.SongAt > best.SongAt))) best = c;
            return best;
        }
        private static void Show()
        {
            Conn c = Pick();
            bool was = shown != null;
            shown = c?.Song;
            if (shown == null && !was) return;
            foreach (Conn p in new List<Conn>(pages)) SendSong(p);
            string key = shown == null ? "" : shown.App + "|" + shown.Title + "|" + shown.Artist + "|" + shown.Playing;
            if (key == lastSong) return;
            lastSong = key;
            Song now = shown;
            if (onSong == null) return;
            if (main != null) main.Post(delegate { onSong(now); }, null); else onSong(now);
        }

        /// <summary>A button of the TV: to the phone whose song is shown.</summary>
        public static void Command(string action, long position)
        {
            if (Array.IndexOf(Commands, action) < 0) return;
            lock (sync) Pick()?.Send("{\"t\":\"cmd\",\"do\":\"" + action + "\",\"pos\":" + position + "}");
        }

        /// <summary>One phone, or "*" for all: its key is gone and it is cut.</summary>
        private static void Forget(string id)
        {
            lock (sync)
            {
                List<Phone> gone = phones.FindAll(p => id == "*" || p.Id == id);
                if (gone.Count == 0) return;
                phones.RemoveAll(p => gone.Contains(p));
                foreach (Conn c in new List<Conn>(conns)) if (gone.Contains(c.Phone)) { c.Song = null; c.Phone = null; c.Close(); }
                Save();
                Show();
                ToPages(Status());
            }
        }

        // ---------- pairing (inside the lock) ----------
        private static void StartPairing()
        {
            EndPairing();
            if (listener == null) return;
            Pairing p = pair = new Pairing { Key = NewKey(20), Until = DateTime.UtcNow.AddMilliseconds(PairMs) };
            p.End = new Timer(delegate { lock (sync) if (pair == p) { EndPairing(); ToPages(Status()); } }, null, PairMs, Timeout.Infinite);
            ToPages(Status());
        }
        private static void EndPairing()
        {
            pair?.End.Dispose();
            pair = null;
        }
        private static Phone AddPhone(string name, string key)
        {
            if (phones.Count >= MaxPhones)
            {
                // The one not seen for the longest time makes room
                Phone old = null;
                foreach (Phone x in phones) if (!conns.Exists(c => c.Phone == x) && (old == null || x.At < old.At)) old = x;
                if (old == null) return null;
                phones.Remove(old);
            }
            Phone p = new Phone { Id = NewKey(8), Name = name.Length > 0 ? name : "?", Key = key, At = NowMs() };
            phones.Add(p);
            EndPairing();
            Save();
            Program.Note("phone music: a phone was added");
            ToPages("{\"t\":\"paired\",\"phone\":" + Q(p.Name) + "}");
            ToPages(Status());
            return p;
        }
        /// <summary>
        /// A phone with no key: {"t":"pair","name"} shows 4 digits in the launcher's panel, {"t":"pair","code"} sends them
        /// back for a key. False: it is sent away.
        /// </summary>
        private static bool AskCode(Conn c, JsonElement m)
        {
            lock (sync)
            {
                string typed = Str(m, "code");
                if (pair == null) { c.Send("{\"t\":\"denied\",\"why\":\"Add a Phone is not open on the TV\"}"); return false; }
                bool waiting = pair.Code.Length > 0 && (DateTime.UtcNow - pair.CodeAt).TotalMilliseconds < CodeMs;
                if (typed.Length == 0)
                {
                    // One code at a time: a second phone waits for the first one to finish
                    if (pair.From != null && pair.From != c && pair.From.Open && waiting) { c.Send("{\"t\":\"denied\"}"); return false; }
                    pair.Code = RandomNumberGenerator.GetInt32(1000, 10000).ToString();
                    pair.CodeAt = DateTime.UtcNow;
                    pair.From = c;
                    pair.Name = Clean(Str(m, "name"), 60);
                    c.Deadline(CodeMs);
                    c.Send("{\"t\":\"code\"}");
                    ToPages("{\"t\":\"code\",\"code\":\"" + pair.Code + "\",\"phone\":" + Q(pair.Name) + "}");
                    return true;
                }
                if (pair.From == c && waiting && Same(typed, pair.Code))
                {
                    Phone p = AddPhone(pair.Name, NewKey(20));
                    c.Deadline(HelloMs);
                    c.Send(p == null ? "{\"t\":\"denied\"}" : "{\"t\":\"key\",\"key\":" + Q(p.Key) + ",\"tv\":" + Q(TvName()) + "}");
                    return p != null;
                }
                c.Send("{\"t\":\"badcode\"}");
                // Somebody is guessing: a new code has to be asked for on the TV
                if (++pair.Tries >= CodeTries) { EndPairing(); ToPages(Status()); return false; }
                return pair.From == c && waiting;
            }
        }

        // ---------- the server ----------
        private static void Accept(TcpListener l)
        {
            while (true)
            {
                TcpClient client;
                try { client = l.AcceptTcpClient(); } catch (Exception) { return; }
                IPAddress from;
                try { from = ((IPEndPoint)client.Client.RemoteEndPoint).Address; } catch (Exception) { client.Close(); continue; }
                if (from.IsIPv4MappedToIPv6) from = from.MapToIPv4();
                if (!Private(from) || Volatile.Read(ref sockets) >= MaxConns + MaxPages + 4) { client.Close(); continue; }     // the home network only
                Interlocked.Increment(ref sockets);
                new Thread(() => { try { Serve(client, from); } finally { Interlocked.Decrement(ref sockets); } }, 262144) { IsBackground = true, Name = "phone" }.Start();
            }
        }

        private static bool Private(IPAddress a)
        {
            if (IPAddress.IsLoopback(a)) return true;
            byte[] b = a.GetAddressBytes();
            if (b.Length != 4) return false;
            return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254);
        }

        private static void Serve(TcpClient client, IPAddress from)
        {
            using (Conn c = new Conn(client, from))
            {
                try
                {
                    c.Deadline(HelloMs);
                    if (!c.Handshake()) return;
                    if (c.Path.StartsWith("/ui?k=", StringComparison.Ordinal))
                    {
                        string mine;
                        lock (sync) mine = listener == null ? "" : secret;
                        if (!IPAddress.IsLoopback(from) || mine.Length == 0 || !Same(c.Path.Substring(6), mine)) return;
                        c.Deadline(0);
                        c.Max = 65536;
                        ServePage(c);
                        return;
                    }
                    if (c.Path != "/phone") return;
                    lock (sync)
                    {
                        if (listener == null || conns.FindAll(x => x.Open).Count >= MaxConns || conns.FindAll(x => x.Open && x.From.Equals(from)).Count >= PerAddress) return;
                        conns.Add(c);
                    }
                    c.Send("{\"t\":\"challenge\",\"n\":\"" + c.Challenge + "\"}");
                    while (true)
                    {
                        string text = c.Read();
                        if (text == null) break;
                        using (JsonDocument doc = JsonDocument.Parse(text)) if (!OnPhone(c, doc.RootElement)) break;
                    }
                }
                catch (Exception) { }                                  // cut, too slow, or not the messages expected
                finally { Gone(c); }
            }
        }

        private static bool OnPhone(Conn c, JsonElement m)
        {
            if (m.ValueKind != JsonValueKind.Object || !c.Allowed()) return false;
            string t = Str(m, "t");
            if (c.Phone == null)
            {
                if (t == "pair") return AskCode(c, m);
                string proof = Str(m, "proof").ToLowerInvariant();
                lock (sync)
                {
                    Phone found = null;
                    if (t == "hello")
                    {
                        foreach (Phone p in phones) if (Same(Proof(p.Key, c.Challenge), proof)) found = p;
                        if (found == null && pair != null && Same(Proof(pair.Key, c.Challenge), proof)) found = AddPhone(Clean(Str(m, "name"), 60), pair.Key);
                    }
                    if (found == null)
                    {
                        Program.Note("phone music: a phone without a valid key was refused");
                        c.Send("{\"t\":\"denied\"}");
                        return false;
                    }
                    c.Phone = found;
                    c.Deadline(0);
                    c.Max = Big;
                    c.Silence(70000);                                  // it answers a ping every 25 s
                    string name = Clean(Str(m, "name"), 60);
                    if (name.Length > 0) found.Name = name;
                    found.At = NowMs();
                    Save();
                    c.Send("{\"t\":\"welcome\",\"tv\":" + Q(TvName()) + "}");
                    if (pings == null) pings = new Timer(delegate { lock (sync) foreach (Conn x in new List<Conn>(conns)) if (x.Phone != null) x.Ping(); }, null, PingMs, PingMs);
                    ToPages(Status());
                }
                return true;
            }
            if (t == "art") Cover(Str(m, "id"), Str(m, "jpg"));
            else if (t == "now") { Song s = Read(m); lock (sync) { if (c.Phone == null) return false; c.Song = s; c.SongAt = NowMs(); Show(); } }
            else if (t == "stop") lock (sync) { c.Song = null; Show(); }
            return true;
        }

        private static Song Read(JsonElement m)
        {
            long clock = NowMs();
            string art = Str(m, "art"), tint = Str(m, "color");
            double speed = m.TryGetProperty("speed", out JsonElement v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 1;
            Song s = new Song
            {
                Title = Clean(Str(m, "title"), 200), Artist = Clean(Str(m, "artist"), 200), Album = Clean(Str(m, "album"), 200),
                App = Clean(Str(m, "app"), 100), AppName = Clean(Str(m, "appName"), 60),
                Dur = Num(m, "dur", 86400000), Pos = Num(m, "pos", 86400000), At = Num(m, "at", 100000000000000),
                Playing = Bool(m, "playing"), Speed = speed > 0 ? Math.Min(speed, 4) : 1,
                Art = IsHex(art, 6, 40) ? art : "", Tint = tint.Length == 7 && tint[0] == '#' && IsHex(tint.Substring(1).ToLowerInvariant(), 6, 6) ? tint : ""
            };
            // "at" is the phone's clock: one that disagrees with the TV's by more than the song itself is replaced
            if (s.At > clock + 2000 || clock - s.At > Math.Max(s.Dur, 600000)) s.At = clock;
            return s;
        }

        /// <summary>A phone that changes room loses the Wi-Fi for a moment: its song stays a few seconds.</summary>
        private static void Gone(Conn c)
        {
            lock (sync)
            {
                if (!conns.Contains(c)) return;
                if (pair != null && pair.From == c && pair.Code.Length > 0)
                {
                    pair.From = null;
                    pair.Code = "";
                    ToPages(Status());
                    ToPages("{\"t\":\"code\",\"code\":\"\"}");
                }
                if (c.Song == null || listener == null) { Drop(c); return; }
                c.Grace = new Timer(delegate { lock (sync) { c.Grace?.Dispose(); Drop(c); } }, null, GraceMs, Timeout.Infinite);
            }
        }
        private static void Drop(Conn c)
        {
            conns.Remove(c);
            if (!conns.Exists(x => x.Phone != null)) { pings?.Dispose(); pings = null; }
            c.Song = null;
            bool known = c.Phone != null;
            c.Phone = null;
            Show();
            if (known) ToPages(Status());
        }

        // ---------- the covers: files, for the bubble's picture; the last 20 ----------
        private static string CoverFile(string id) { return Path.Combine(folder, "apl-music-" + id + ".jpg"); }
        public static string CoverFor(string id) { lock (sync) return id.Length > 0 && arts.Contains(id) ? CoverFile(id) : ""; }
        private static void Cover(string id, string base64)
        {
            if (!IsHex(id, 6, 40) || base64.Length > ArtMax || !base64.StartsWith("/9j/", StringComparison.Ordinal)) return;       // a JPEG
            byte[] data;
            try { data = Convert.FromBase64String(base64); } catch (FormatException) { return; }
            lock (sync)
            {
                try
                {
                    if (!arts.Contains(id)) { File.WriteAllBytes(CoverFile(id), data); arts.Add(id); }
                    while (arts.Count > ArtsKept) { File.Delete(CoverFile(arts[0])); arts.RemoveAt(0); }
                }
                catch (Exception ex) { Program.Note("phone music cover: " + ex.Message); }
                if (shown != null && shown.Art == id) foreach (Conn p in new List<Conn>(pages)) SendSong(p);        // it came after its song
            }
        }

        // ---------- helpers ----------
        private static long NowMs() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }
        private static string Q(string s) { return "\"" + JsonEncodedText.Encode(s ?? "").ToString() + "\""; }
        private static string Str(JsonElement m, string name)
        {
            return m.ValueKind == JsonValueKind.Object && m.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.String ? v.GetString() : "";
        }
        private static bool Bool(JsonElement m, string name)
        {
            return m.ValueKind == JsonValueKind.Object && m.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.True;
        }
        private static long Num(JsonElement m, string name, long most)
        {
            double d = m.ValueKind == JsonValueKind.Object && m.TryGetProperty(name, out JsonElement v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
            return d > 0 ? (long)Math.Min(d, most) : 0;
        }
        /// <summary>One line, no control character, never longer than the bubble can use.</summary>
        private static string Clean(string text, int most)
        {
            StringBuilder s = new StringBuilder();
            bool space = true;
            for (int i = 0; i < text.Length && s.Length < most; i++)
            {
                char ch = text[i];
                if (ch <= ' ' || ch == 127 || ch == '\u2028' || ch == '\u2029') { if (!space) s.Append(' '); space = true; continue; }
                space = false;
                if (char.IsHighSurrogate(ch))
                {
                    if (i + 1 >= text.Length || !char.IsLowSurrogate(text[i + 1]) || s.Length + 2 > most) break;       // never half of an emoji
                    s.Append(ch).Append(text[++i]);
                }
                else if (!char.IsLowSurrogate(ch)) s.Append(ch);
            }
            return s.ToString().Trim();
        }
        private static bool IsHex(string s, int least, int most)
        {
            if (s.Length < least || s.Length > most) return false;
            foreach (char ch in s) if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'))) return false;
            return true;
        }
        private static string Hex(byte[] b) { StringBuilder s = new StringBuilder(); foreach (byte x in b) s.Append(x.ToString("x2")); return s.ToString(); }
        private static bool Same(string a, string b) { return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b)); }
        private static string Proof(string key, string challenge)
        {
            using (HMACSHA256 h = new HMACSHA256(Encoding.UTF8.GetBytes(key))) return Hex(h.ComputeHash(Encoding.UTF8.GetBytes(challenge)));
        }
        /// <summary>
        /// APL Remote is not a web page and names no site. A page of any site open on the same network could try this
        /// address: its browser says which site it comes from, and only this TV's own address, by its numbers, is let in.
        /// The launcher's own page (/ui) comes from a file.
        /// </summary>
        private static bool OwnOrigin(string origin, string host, bool ui)
        {
            if (origin == null || (ui && !origin.StartsWith("http", StringComparison.OrdinalIgnoreCase))) return true;
            if (!Uri.TryCreate(origin, UriKind.Absolute, out Uri u) || u.HostNameType != UriHostNameType.IPv4) return false;
            return u.Host == host.Split(':')[0];
        }
        private static byte[] Random(int n)
        {
            byte[] b = new byte[n];
            using (RandomNumberGenerator r = RandomNumberGenerator.Create()) r.GetBytes(b);
            return b;
        }
        private static string NewKey(int n)
        {
            const string letters = "abcdefghijkmnpqrstuvwxyz23456789";       // 32 of them, none that reads like another
            StringBuilder s = new StringBuilder();
            foreach (byte x in Random(n)) s.Append(letters[x & 31]);
            return s.ToString();
        }
        private static string TvName()
        {
            try
            {
                IntPtr p = vconf_get_str("db/menu/network/devicename/tv_name");
                if (p != IntPtr.Zero)
                {
                    string n = Clean(Marshal.PtrToStringUTF8(p), 60);
                    free(p);
                    if (n.Length > 0) return n;
                }
            }
            catch (Exception) { }
            return "Samsung";
        }
        private static string LanAddress()
        {
            try
            {
                using (Socket s = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp))
                {
                    s.Connect("192.0.2.1", 9);                     // nothing is sent: this only picks the network interface
                    return ((IPEndPoint)s.LocalEndPoint).Address.ToString();
                }
            }
            catch (Exception) { return ""; }
        }

        /// <summary>One WebSocket (RFC 6455, server side): text, ping, pong, close.</summary>
        private sealed class Conn : IDisposable
        {
            public readonly IPAddress From;
            public readonly string Challenge = Hex(Random(16));
            public string Path = "", Art = "";
            public Phone Phone;
            public Song Song;
            public long SongAt;
            public Timer Grace;
            public int Max = Small;                                // bytes in one message, fragments together
            public volatile bool Open = true;
            private readonly TcpClient client;
            private readonly NetworkStream stream;
            private readonly object writing = new object();
            private Timer deadline;
            private DateTime since;
            private int count;

            public Conn(TcpClient c, IPAddress from)
            {
                client = c;
                From = from;
                client.NoDelay = true;
                client.SendTimeout = 3000;                         // the other side stopped reading: nothing waits for it
                stream = client.GetStream();
            }

            /// <summary>How long it may stay without having proved who it is (0: it has).</summary>
            public void Deadline(int ms)
            {
                lock (writing)
                {
                    deadline?.Dispose();
                    deadline = ms > 0 && Open ? new Timer(delegate { Close(); }, null, ms, Timeout.Infinite) : null;
                }
            }
            public void Silence(int ms) { client.ReceiveTimeout = ms; }

            /// <summary>A song says a few words when it changes: more than 80 messages in 10 s is not a song.</summary>
            public bool Allowed()
            {
                if ((DateTime.UtcNow - since).TotalSeconds > 10) { since = DateTime.UtcNow; count = 0; }
                return ++count <= 80;
            }

            public bool Handshake()
            {
                int left = 8192;
                string key = null, origin = null, host = "", line = Line(ref left);
                string[] parts = line.Split(' ');
                if (parts.Length > 1) Path = parts[1];
                while ((line = Line(ref left)).Length > 0)
                {
                    if (line.StartsWith("Sec-WebSocket-Key:", StringComparison.OrdinalIgnoreCase)) key = line.Substring(18).Trim();
                    else if (line.StartsWith("Origin:", StringComparison.OrdinalIgnoreCase)) origin = line.Substring(7).Trim();
                    else if (line.StartsWith("Host:", StringComparison.OrdinalIgnoreCase)) host = line.Substring(5).Trim();
                }
                if (key == null || !OwnOrigin(origin, host, Path.StartsWith("/ui", StringComparison.Ordinal)))
                {
                    // APL Remote looking for TVs on the network: this TV's name, nothing else
                    byte[] body = parts[0] == "GET" && Path == "/info" ? Encoding.UTF8.GetBytes("{\"app\":\"apl-launcher\",\"v\":1,\"platform\":\"samsung\",\"name\":" + Q(TvName()) + "}") : new byte[0];
                    Write(Encoding.ASCII.GetBytes((body.Length > 0 ? "HTTP/1.1 200 OK" : "HTTP/1.1 404 Not Found") + "\r\nContent-Type: application/json\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n"));
                    Write(body);
                    return false;
                }
                string accept;
                using (SHA1 sha = SHA1.Create()) accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
                Write(Encoding.ASCII.GetBytes("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n"));
                return true;
            }
            private string Line(ref int left)
            {
                StringBuilder s = new StringBuilder();
                while (true)
                {
                    int ch = Need();
                    if (--left < 0) throw new IOException("header too long");
                    if (ch == '\n') return s.ToString();
                    if (ch != '\r') s.Append((char)ch);
                }
            }
            private int Need() { int c = stream.ReadByte(); if (c < 0) throw new EndOfStreamException(); return c; }
            private void Write(byte[] data) { lock (writing) stream.Write(data, 0, data.Length); }

            public void Send(string text) { Frame(0x1, Encoding.UTF8.GetBytes(text)); }
            public void Ping() { Frame(0x9, new byte[0]); }
            private void Frame(int opcode, byte[] payload)
            {
                if (!Open) return;
                try
                {
                    int n = payload.Length;
                    MemoryStream f = new MemoryStream(n + 10);
                    f.WriteByte((byte)(0x80 | opcode));
                    if (n < 126) f.WriteByte((byte)n);
                    else if (n < 65536) { f.WriteByte(126); f.WriteByte((byte)(n >> 8)); f.WriteByte((byte)n); }
                    else { f.WriteByte(127); for (int s = 56; s >= 0; s -= 8) f.WriteByte((byte)(((long)n >> s) & 0xff)); }
                    f.Write(payload, 0, n);
                    Write(f.ToArray());
                }
                catch (Exception) { Close(); }
            }

            /// <summary>The next text message; null when it closed. Anything outside the protocol or its bounds throws, which cuts it.</summary>
            public string Read()
            {
                MemoryStream message = null;
                while (true)
                {
                    int b0 = stream.ReadByte();
                    if (b0 < 0) return null;
                    int b1 = Need(), opcode = b0 & 0x0f;
                    long n = b1 & 0x7f;
                    if (n == 126) n = (Need() << 8) | Need();
                    else if (n == 127) { n = 0; for (int i = 0; i < 8; i++) n = (n << 8) | (uint)Need(); }
                    bool fin = (b0 & 0x80) != 0;
                    if ((b1 & 0x80) == 0 || (b0 & 0x70) != 0 || (opcode > 7 && (n > 125 || !fin)) || n < 0 || n + (message == null ? 0 : message.Length) > Max) throw new IOException("frame");
                    byte[] mask = { (byte)Need(), (byte)Need(), (byte)Need(), (byte)Need() }, payload = new byte[n];
                    for (int off = 0; off < payload.Length;)
                    {
                        int r = stream.Read(payload, off, payload.Length - off);
                        if (r <= 0) throw new EndOfStreamException();
                        off += r;
                    }
                    for (int i = 0; i < payload.Length; i++) payload[i] ^= mask[i & 3];
                    if (opcode == 8) { Frame(8, new byte[0]); return null; }
                    if (opcode == 9) { Frame(10, payload); continue; }
                    if (opcode == 10) continue;
                    if (opcode > 1 || (opcode == 0) != (message != null)) throw new IOException("opcode");
                    if (message == null) message = new MemoryStream();
                    message.Write(payload, 0, payload.Length);
                    if (fin) return Encoding.UTF8.GetString(message.ToArray());
                }
            }

            /// <summary>What was sent leaves first, then the socket closes.</summary>
            public void Close()
            {
                if (!Open) return;
                Open = false;
                try { client.Client.Shutdown(SocketShutdown.Send); } catch (Exception) { }
                try { client.Close(); } catch (Exception) { }
            }
            public void Dispose() { Deadline(0); Close(); }
        }
    }
}
