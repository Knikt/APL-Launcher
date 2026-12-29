using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace APL.Bridge
{
    /// <summary>
    /// (2.0) Today's calendar and news feed. The page may only read what another site allows it to (CORS), and a
    /// private calendar's address or a newspaper's feed doesn't. Asked with /fetch-text { url, since }, read here
    /// and given back as text. http and https only, five redirections, certificates checked, never an address of
    /// the home or of the TV, 25 s and 8 MB at most, and never written in the log: a calendar's address is its key. Same as launcher/bridge/service.js
    /// (Samsung's web bridge) and webos/service/text.js (LG).
    /// </summary>
    internal static class WebText
    {
        private const int MaxIn = 8 * 1024 * 1024, MaxOut = 1536 * 1024;
        private static readonly TimeSpan Limit = TimeSpan.FromSeconds(25);
        private static HttpClient client;

        private static HttpClient Client()
        {
            if (client != null) return client;
            // Redirections are followed below, each address checked like the first
            var handler = new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false,
                                                  AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate };
            var c = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
            c.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "APL-Launcher/2.0");
            c.DefaultRequestHeaders.TryAddWithoutValidation("Accept", "text/calendar, application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5");
            return client = c;
        }

        /// <summary>The address is on the home's network, or the TV itself.</summary>
        private sealed class HomeAddress : Exception { }

        private static bool Public4(byte[] p, int at)
        {
            int a = p[at], b = p[at + 1], c = p[at + 2];
            return !(a == 0 || a == 10 || a == 127 || a >= 224 || (a == 100 && b >= 64 && b < 128) || (a == 169 && b == 254) || (a == 172 && b >= 16 && b < 32) ||
                     (a == 192 && (b == 168 || (b == 0 && c < 3))) || (a == 198 && (b == 18 || b == 19)));
        }

        /// <summary>Only the internet: a page must never read the TV itself, the router or a device of the home through
        /// this helper. The same as onInternet() in webos/service/text.js.</summary>
        internal static bool OnInternet(IPAddress ip)
        {
            var p = ip.GetAddressBytes();
            bool v4 = ip.AddressFamily == AddressFamily.InterNetwork;
            if (v4) { if (!Public4(p, 0)) return false; }
            else if (ip.AddressFamily == AddressFamily.InterNetworkV6)
            {
                // An IPv4 address behind the provider's translator (NAT64), then the public range, without its tunnels (6to4, Teredo)
                if (p[0] == 0 && p[1] == 0x64 && p[2] == 0xff && p[3] == 0x9b && p.Skip(4).Take(8).All(x => x == 0)) return Public4(p, 12);
                if ((p[0] & 0xe0) != 0x20 || (p[0] == 0x20 && p[1] == 2) || (p[0] == 0x20 && p[1] == 1 && p[2] == 0 && p[3] == 0)) return false;
            }
            else return false;
            // The TV's own public address, and in IPv6 every device of the home has one that begins like it
            try
            {
                foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
                    foreach (var own in nic.GetIPProperties().UnicastAddresses)
                        if (own.Address.AddressFamily == ip.AddressFamily && (v4 ? own.Address.Equals(ip) : own.Address.GetAddressBytes().Take(8).SequenceEqual(p.Take(8)))) return false;
            }
            catch (Exception) { }
            return true;
        }

        /// <summary>One request, to an address checked first and then asked by that very address (the name stays in Host,
        /// where .NET takes the certificate's name too): a name can't lead elsewhere between the two.</summary>
        private static async Task<HttpResponseMessage> Ask(Uri to, CancellationToken stop)
        {
            IPAddress one;
            var all = IPAddress.TryParse(to.DnsSafeHost, out one) ? new[] { one } : await Dns.GetHostAddressesAsync(to.IdnHost).ConfigureAwait(false);
            var ok = all.Where(OnInternet).OrderBy(a => a.AddressFamily == AddressFamily.InterNetwork ? 0 : 1).Take(3).ToArray();
            if (ok.Length == 0) throw new HomeAddress();
            for (int i = 0; ; i++)
            {
                bool last = i == ok.Length - 1;
                using (var part = CancellationTokenSource.CreateLinkedTokenSource(stop))
                using (var req = new HttpRequestMessage(HttpMethod.Get, new UriBuilder(to) { Host = ok[i].ToString(), UserName = "", Password = "" }.Uri))
                {
                    if (!last) part.CancelAfter(7000);
                    if (one == null) req.Headers.Host = to.IsDefaultPort ? to.IdnHost : to.IdnHost + ":" + to.Port;
                    if (to.UserInfo.Length > 0) req.Headers.TryAddWithoutValidation("Authorization", "Basic " + Convert.ToBase64String(Encoding.UTF8.GetBytes(Uri.UnescapeDataString(to.UserInfo))));
                    try { return await Client().SendAsync(req, HttpCompletionOption.ResponseHeadersRead, part.Token).ConfigureAwait(false); }
                    catch (Exception) when (!last && !stop.IsCancellationRequested) { }
                }
            }
        }

        /// <summary>The page at the end of the redirections, five at most, never from https down to http: the address of a
        /// private calendar would be readable on the way.</summary>
        private static async Task<HttpResponseMessage> Follow(Uri to, CancellationToken stop)
        {
            for (int hops = 5; ; hops--)
            {
                var resp = await Ask(to, stop).ConfigureAwait(false);
                int code = (int)resp.StatusCode;
                if (code < 300 || code >= 400 || resp.Headers.Location == null) return resp;
                var next = new Uri(to, resp.Headers.Location);
                resp.Dispose();
                if (hops <= 0 || (next.Scheme != Uri.UriSchemeHttps && (to.Scheme == Uri.UriSchemeHttps || next.Scheme != Uri.UriSchemeHttp))) throw new HttpRequestException();
                to = next;
            }
        }

        /// <summary>200 and the text, or 502 and { error: one word, status }.</summary>
        internal static async Task<(int, string)> Fetch(string body)
        {
            string url = "", since = "";
            try
            {
                using (var doc = JsonDocument.Parse(string.IsNullOrEmpty(body) ? "{}" : body))
                {
                    JsonElement v;
                    if (doc.RootElement.TryGetProperty("url", out v) && v.ValueKind == JsonValueKind.String) url = v.GetString();
                    if (doc.RootElement.TryGetProperty("since", out v) && v.ValueKind == JsonValueKind.String) since = v.GetString();
                }
            }
            catch (Exception) { }
            Uri to;
            if (!Uri.TryCreate(url, UriKind.Absolute, out to) || (to.Scheme != Uri.UriSchemeHttps && to.Scheme != Uri.UriSchemeHttp)) return Failed("address", 0);
            using (var limit = new CancellationTokenSource(Limit))
            {
                try
                {
                    using (var resp = await Follow(to, limit.Token).ConfigureAwait(false))
                    {
                        if (resp.StatusCode != HttpStatusCode.OK) return Failed("http", (int)resp.StatusCode);
                        using (var stream = await resp.Content.ReadAsStreamAsync().ConfigureAwait(false))
                        using (var all = new MemoryStream())
                        {
                            var part = new byte[32768];
                            int n;
                            while ((n = await stream.ReadAsync(part, 0, part.Length, limit.Token).ConfigureAwait(false)) > 0)
                            {
                                all.Write(part, 0, n);
                                if (all.Length > MaxIn) return Failed("big", 0);
                            }
                            string type = resp.Content.Headers.ContentType == null ? "" : resp.Content.Headers.ContentType.CharSet ?? "";
                            string text = Decode(all.ToArray(), type);
                            if (Regex.IsMatch(since, @"^\d{8}$") && text.Contains("BEGIN:VCALENDAR")) text = Trim(text, since);
                            // The whole articles some feeds carry: only titles and summaries are shown
                            else text = Regex.Replace(text, @"<(content:encoded|content)\b[^>]*>[\s\S]*?</\1>", "");
                            return text.Length > MaxOut ? Failed("big", 0) : (200, text);
                        }
                    }
                }
                catch (HomeAddress) { return Failed("home", 0); }
                catch (OperationCanceledException) { return Failed("timeout", 0); }
                catch (Exception) { return Failed("offline", 0); }
            }
        }

        private static (int, string) Failed(string error, int status) { return (502, "{\"error\":\"" + error + "\",\"status\":" + status + "}"); }

        private static string Decode(byte[] bytes, string set)
        {
            if (set.Length == 0)
            {
                var m = Regex.Match(Encoding.ASCII.GetString(bytes, 0, Math.Min(200, bytes.Length)), "encoding=[\"']([\\w-]+)[\"']", RegexOptions.IgnoreCase);
                if (m.Success) set = m.Groups[1].Value;
            }
            bool latin = Regex.IsMatch(set.Trim('"', '\''), "^(iso-8859|windows-125|latin)", RegexOptions.IgnoreCase);
            return (latin ? Encoding.GetEncoding("iso-8859-1") : Encoding.UTF8).GetString(bytes).TrimStart('\uFEFF');
        }

        /// <summary>A calendar without the events that are over and what is not shown (descriptions, guests): the same as
        /// trim() in launcher/js/today-data.js.</summary>
        internal static string Trim(string t, string since)
        {
            var parts = Regex.Replace(t, @"\r?\n[ \t]", "").Split(new[] { "BEGIN:VEVENT" }, StringSplitOptions.None);
            var o = new StringBuilder(parts[0]);
            for (int i = 1; i < parts.Length; i++)
            {
                int end = parts[i].IndexOf("END:VEVENT", StringComparison.Ordinal);
                if (end < 0) continue;
                string head = parts[i].Substring(0, end), last = "";
                foreach (Match m in Regex.Matches(head, @"\n(?:DTSTART|DTEND|RECURRENCE-ID)[^:\n]*:(\d{8})"))
                    if (string.CompareOrdinal(m.Groups[1].Value, last) > 0) last = m.Groups[1].Value;
                var rule = Regex.Match(head, @"\nRRULE[^:\n]*:([^\r\n]*)");
                var until = Regex.Match(rule.Success ? rule.Groups[1].Value : "", @"UNTIL=(\d{8})");
                if (string.CompareOrdinal(last, since) >= 0 || (rule.Success && !(until.Success && string.CompareOrdinal(until.Groups[1].Value, since) < 0)) ||
                    Regex.IsMatch(head, @"\n(?:RDATE|DURATION:P\d+[DW])"))
                {
                    o.Append("BEGIN:VEVENT").Append(Regex.Replace(head,
                        @"\r?\n(?:DESCRIPTION|ATTENDEE|ORGANIZER|ATTACH|COMMENT|URL|CREATED|DTSTAMP|LAST-MODIFIED|CATEGORIES|X-[A-Z0-9-]+)[;:][^\r\n]*", "")).Append("END:VEVENT");
                }
                o.Append(parts[i], end + 10, parts[i].Length - end - 10);
            }
            return o.ToString();
        }
    }
}
