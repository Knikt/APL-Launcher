using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace APL.Bridge
{
    /// <summary>
    /// (2.1) Family Album. The person's own photo server (Immich) doesn't say that another page may read it (CORS):
    /// asked here, on this screen only (127.0.0.1, the Aerial relay's port), with the random word given to the launcher
    /// through its trusted port. Read-only: five questions and nothing else, sent to that address and no other, the key
    /// added here, no redirection followed with it, certificates checked, nothing written in the log. Same as
    /// launcher/bridge/service.js (Samsung's web bridge) and webos/service/album.js (LG).
    /// </summary>
    internal static class AlbumRelay
    {
        private static readonly Regex MayGet = new Regex(@"^/api/(server/ping|api-keys/me|albums|assets/[0-9a-fA-F-]{36}|assets/[0-9a-fA-F-]{36}/thumbnail\?size=(preview|thumbnail))$");
        private static readonly Regex Target = new Regex(@"^/album/([0-9a-f]{32})(/.*)$");
        private const string MayPost = "/api/search/metadata";
        private const int AskMax = 65536, AnswerMax = 24 * 1024 * 1024;
        private static readonly TimeSpan Silence = TimeSpan.FromSeconds(20);

        private sealed class Home { public string Base, Key, Word; }
        private static volatile Home open;
        private static HttpClient client;

        /// <summary>{ url, key } gives the word to ask with, "" for an address that can't be one.</summary>
        internal static string Start(string body)
        {
            string url = "", key = "";
            try
            {
                using (var doc = JsonDocument.Parse(string.IsNullOrEmpty(body) ? "{}" : body))
                {
                    JsonElement v;
                    if (doc.RootElement.TryGetProperty("url", out v) && v.ValueKind == JsonValueKind.String) url = v.GetString();
                    if (doc.RootElement.TryGetProperty("key", out v) && v.ValueKind == JsonValueKind.String) key = v.GetString();
                }
            }
            catch (Exception) { }
            Uri to;
            if (!Uri.TryCreate(url, UriKind.Absolute, out to) || (to.Scheme != Uri.UriSchemeHttps && to.Scheme != Uri.UriSchemeHttp) ||
                to.UserInfo.Length > 0 || !Regex.IsMatch(key, @"^[\x21-\x7e]{1,300}$")) return "";
            string at = to.GetLeftPart(UriPartial.Path).TrimEnd('/');
            var now = open;
            if (now != null && now.Base == at && now.Key == key) return now.Word;
            now = new Home { Base = at, Key = key, Word = Word() };
            open = now;
            return now.Word;
        }

        private static string Word()
        {
            var b = new byte[16];
            using (var r = RandomNumberGenerator.Create()) r.GetBytes(b);
            return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
        }

        private static HttpClient Client()
        {
            if (client != null) return client;
            var handler = new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false };
            return client = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        }

        /// <summary>One question of the page. rest: what already came of its body.</summary>
        internal static async Task Serve(NetworkStream stream, string method, string target, long length, MemoryStream rest)
        {
            var m = Target.Match(target);
            var to = open;
            // 410: this bridge was started again since, the page gives the address once more
            if (!m.Success || to == null || m.Groups[1].Value != to.Word) { await Say(stream, 410, "{\"error\":\"closed\"}"); return; }
            string ask = m.Groups[2].Value;
            bool post = method == "POST";
            if (post ? ask != MayPost : method != "GET" || !MayGet.IsMatch(ask)) { await Say(stream, 403, "{\"error\":\"not relayed\"}"); return; }
            if (post && (length < 0 || length > AskMax)) { await Say(stream, 413, "{\"error\":\"big\"}"); return; }
            bool begun = false;
            using (var wait = new CancellationTokenSource())
            using (var req = new HttpRequestMessage(post ? HttpMethod.Post : HttpMethod.Get, to.Base + ask))
            {
                try
                {
                    wait.CancelAfter(Silence);
                    if (post)
                    {
                        var part = new byte[8192];
                        while (rest.Length < length)
                        {
                            int n = await stream.ReadAsync(part, 0, (int)Math.Min(part.Length, length - rest.Length), wait.Token);
                            if (n <= 0) return;
                            rest.Write(part, 0, n);
                        }
                        req.Content = new ByteArrayContent(rest.ToArray(), 0, (int)length);
                        req.Content.Headers.TryAddWithoutValidation("Content-Type", "application/json");
                    }
                    req.Headers.TryAddWithoutValidation("x-api-key", to.Key);
                    req.Headers.TryAddWithoutValidation("Accept", ask.IndexOf("/thumbnail", StringComparison.Ordinal) > 0 ? "image/*" : "application/json");
                    using (var resp = await Client().SendAsync(req, HttpCompletionOption.ResponseHeadersRead, wait.Token))
                    {
                        int code = (int)resp.StatusCode;
                        if (code >= 300 && code < 400)
                        {
                            string where = resp.Headers.Location == null ? "" : resp.Headers.Location.ToString();
                            await Say(stream, 502, "{\"error\":\"moved\",\"to\":" + JsonSerializer.Serialize(where.Length > 300 ? where.Substring(0, 300) : where) + "}");
                            return;
                        }
                        var c = resp.Content.Headers;
                        var h = new StringBuilder("HTTP/1.1 " + code + " " + (code == 200 ? "OK" : "Answer") + "\r\n");
                        if (c.ContentType != null) h.Append("Content-Type: ").Append(c.ContentType).Append("\r\n");
                        if (c.ContentLength.HasValue) h.Append("Content-Length: ").Append(c.ContentLength.Value).Append("\r\n");
                        h.Append("Access-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n");
                        begun = true;
                        await Write(stream, h.ToString());
                        using (var from = await resp.Content.ReadAsStreamAsync())
                        {
                            var buf = new byte[65536];
                            long all = 0;
                            while (true)
                            {
                                wait.CancelAfter(Silence);
                                int n = await from.ReadAsync(buf, 0, buf.Length, wait.Token);
                                if (n <= 0 || (all += n) > AnswerMax) break;
                                await stream.WriteAsync(buf, 0, n, wait.Token);
                            }
                        }
                    }
                }
                catch (OperationCanceledException) { if (!begun) await Say(stream, 504, "{\"error\":\"timeout\"}"); }
                catch (HttpRequestException e) { if (!begun) await Say(stream, 502, "{\"error\":\"" + Why(e) + "\"}"); }
            }
        }

        /// <summary>A certificate made at home, a server without https asked over https, or nobody there.</summary>
        private static string Why(Exception e)
        {
            for (Exception x = e; x != null; x = x.InnerException)
                if (x is AuthenticationException) return x.Message.IndexOf("certificate", StringComparison.OrdinalIgnoreCase) >= 0 ? "certificate" : "plain";
            return "offline";
        }

        private static Task Say(NetworkStream stream, int status, string json)
        {
            return Write(stream, "HTTP/1.1 " + status + " Answer\r\nContent-Type: application/json\r\nContent-Length: " + Encoding.UTF8.GetByteCount(json) +
                                 "\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n" + json);
        }

        private static Task Write(NetworkStream stream, string text)
        {
            var bytes = Encoding.UTF8.GetBytes(text);
            return stream.WriteAsync(bytes, 0, bytes.Length);
        }

        // ---------- My Video (2.1) ----------
        // A video of a USB stick as the wallpaper. This bridge may not read the stick: it makes an empty file in the
        // package's data folder, so the file is the launcher's own, and Vetro copies the video into it (js/wallmotion.js).
        // It is then played from here, on this screen only, the player's range requests answered.
        private static readonly Regex Film = new Regex(@"^/wallvideo/([0-9a-f]{32})$");
        private static readonly string filmWord = Word();

        /// <summary>what: new (an empty file, the last video gone), look, gone. Answers { path, size, word, port }.</summary>
        internal static string Video(string what, string folder, int port)
        {
            string file = Path.Combine(folder, "wallvideo.mp4");
            if (what != "look") try { File.Delete(file); } catch (Exception) { }
            if (what == "new") try { File.WriteAllBytes(file, new byte[0]); } catch (Exception) { }
            bool there = File.Exists(file);
            return "{\"path\":" + JsonSerializer.Serialize(there ? file : "") + ",\"size\":" + (there ? new FileInfo(file).Length : 0) +
                   ",\"word\":\"" + filmWord + "\",\"port\":" + port + "}";
        }

        internal static async Task ServeVideo(NetworkStream stream, string method, string target, string range, string folder)
        {
            var m = Film.Match(target);
            string file = Path.Combine(folder, "wallvideo.mp4");
            bool mine = m.Success && m.Groups[1].Value == filmWord && (method == "GET" || method == "HEAD");
            long size = mine && File.Exists(file) ? new FileInfo(file).Length : 0;
            if (size == 0) { await Write(stream, "HTTP/1.1 " + (mine ? "404 Not Found" : "403 Forbidden") + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return; }
            long from = 0, to = size - 1, n;
            var r = Regex.Match(range ?? "", @"^bytes=(\d*)-(\d*)$");
            bool part = r.Success && (r.Groups[1].Length > 0 || r.Groups[2].Length > 0);
            if (part)
            {
                if (r.Groups[1].Length > 0) { long.TryParse(r.Groups[1].Value, out from); if (long.TryParse(r.Groups[2].Value, out n)) to = Math.Min(to, n); }
                else { long.TryParse(r.Groups[2].Value, out n); from = Math.Max(0, size - n); }
                if (from > to) { await Write(stream, "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */" + size + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); return; }
            }
            await Write(stream, "HTTP/1.1 " + (part ? "206 Partial Content" : "200 OK") + "\r\nContent-Type: video/mp4\r\nContent-Length: " + (to - from + 1) +
                (part ? "\r\nContent-Range: bytes " + from + "-" + to + "/" + size : "") +
                "\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
            if (method == "HEAD") return;
            using (var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                f.Seek(from, SeekOrigin.Begin);
                var buf = new byte[65536];
                long left = to - from + 1;
                int got;
                while (left > 0 && (got = await f.ReadAsync(buf, 0, (int)Math.Min(buf.Length, left))) > 0) { await stream.WriteAsync(buf, 0, got); left -= got; }
            }
        }
    }
}
