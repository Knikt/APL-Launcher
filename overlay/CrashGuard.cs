using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace APL
{
    /// <summary>
    /// (2.0) A crash of this app must never cost the remote its buttons. Vetro takes a chosen button from the screen and
    /// launches this app, which is started again when it is gone: one crash is mended by the next press. An app that
    /// keeps crashing would leave these buttons without any function: after the third crash in a quarter of an hour, the
    /// ones chosen in the launcher are given back to the screen (their rules leave Vetro), until the launcher's Remote
    /// Buttons page is opened, or Set Up the Remote Buttons, which put them back. Counted: an error nobody caught, and a start or a button's action that never came to its end (a crash of
    /// the platform itself). Being closed by the screen, for memory or for standby, is neither.
    /// Home, and the buttons APL Launcher Setup already set before 2.0, keep their rules.
    /// </summary>
    internal static class CrashGuard
    {
        private const string BusyFile = "busy", CrashesFile = "crashes";
        public const int Limit = 3;
        private static readonly TimeSpan Window = TimeSpan.FromMinutes(15);
        private static readonly HashSet<int> BuiltIn = new HashSet<int> { RemoteKeys.TvPlus, RemoteKeys.Prime, RemoteKeys.MultiView };
        private static string folder;

        /// <summary>At the very start, before anything of this app that could crash. True: it crashed too many times.</summary>
        public static bool Start(string data, DateTime now)
        {
            folder = data;
            string left = Read(BusyFile);
            if (left.Length > 0) Count(left, now);
            bool tooMany = Recent(Read(CrashesFile), now).Count >= Limit;
            Busy("start");
            return tooMany;
        }

        /// <summary>What is being done now, "" once it is done: found again at the next start, it is what crashed.</summary>
        public static void Busy(string what)
        {
            if (folder == null) return;
            try
            {
                string file = Path.Combine(folder, BusyFile);
                if (what.Length > 0) File.WriteAllText(file, what);
                else if (File.Exists(file)) File.Delete(file);
            }
            catch (Exception) { }
        }

        /// <summary>An error nobody caught: this app is about to stop.</summary>
        public static void Crashed(DateTime now) { Count("error", now); Busy(""); }

        public static void Forget() { Write(CrashesFile, ""); }

        private static void Count(string what, DateTime now)
        {
            List<DateTime> list = Recent(Read(CrashesFile), now);
            list.Add(now);
            var text = new StringBuilder();
            foreach (DateTime t in list) text.Append(t.Ticks.ToString(CultureInfo.InvariantCulture)).Append('\n');
            Write(CrashesFile, text.ToString());
            Program.Note("stopped during: " + what + " (" + list.Count + " in 15 min)");
        }

        /// <summary>The crashes of the last quarter of an hour. A clock set back since: those "later" than now don't count.</summary>
        public static List<DateTime> Recent(string text, DateTime now)
        {
            var list = new List<DateTime>();
            foreach (string line in (text ?? "").Split('\n'))
            {
                long ticks;
                if (!long.TryParse(line.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out ticks) || ticks > DateTime.MaxValue.Ticks) continue;
                var t = new DateTime(ticks, DateTimeKind.Utc);
                if (t <= now && now - t < Window) list.Add(t);
            }
            return list;
        }

        /// <summary>
        /// Vetro's rules (its own answer to GET /remap) without the ones of these buttons that launch this app, ready to be
        /// sent back. null: there is none, nothing to send. A rule of the user's own, which does something else, stays.
        /// </summary>
        public static string Without(string answer, ICollection<int> codes, string app)
        {
            using (JsonDocument doc = JsonDocument.Parse(answer))
            {
                JsonElement rules;
                if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("rules", out rules) || rules.ValueKind != JsonValueKind.Array) return null;
                var gone = new HashSet<string>();
                foreach (JsonElement rule in rules.EnumerateArray())
                {
                    int code = Code(rule);
                    if (codes.Contains(code) && !BuiltIn.Contains(code) && !ButtonMap.IsKept(code) && Launches(rule, app)) gone.Add(Value(rule));
                }
                if (gone.Count == 0) return null;
                var kept = new List<string>();
                // The rules for a double or a held press of the same button go too: Vetro refuses them without the first one
                foreach (JsonElement rule in rules.EnumerateArray()) if (Code(rule) < 0 || !gone.Contains(Value(rule))) kept.Add(rule.GetRawText());
                return "{\"rules\":[" + string.Join(",", kept) + "]}";
            }
        }

        private static string Value(JsonElement rule)
        {
            JsonElement trigger, value;
            if (rule.ValueKind != JsonValueKind.Object || !rule.TryGetProperty("trigger", out trigger) || trigger.ValueKind != JsonValueKind.Object || !trigger.TryGetProperty("value", out value)) return "";
            return value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : value.GetRawText();
        }
        private static int Code(JsonElement rule)
        {
            JsonElement type;
            int code;
            string value = Value(rule);
            if (value.Length == 0 || !rule.GetProperty("trigger").TryGetProperty("type", out type) || type.ValueKind != JsonValueKind.String) return -1;
            string kind = type.GetString();
            return (kind == "physical" || kind == "double" || kind == "hold") && int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out code) ? code : -1;
        }
        private static bool Launches(JsonElement rule, string app)
        {
            JsonElement actions, id;
            if (!rule.TryGetProperty("actions", out actions) || actions.ValueKind != JsonValueKind.Array) return false;
            foreach (JsonElement a in actions.EnumerateArray())
                if (a.ValueKind == JsonValueKind.Object && a.TryGetProperty("appId", out id) && id.ValueKind == JsonValueKind.String && id.GetString() == app) return true;
            return false;
        }

        private static string Read(string name)
        {
            try { string file = Path.Combine(folder, name); return File.Exists(file) ? File.ReadAllText(file) : ""; }
            catch (Exception) { return ""; }
        }
        private static void Write(string name, string text)
        {
            try { File.WriteAllText(Path.Combine(folder, name), text); }
            catch (Exception) { }
        }
    }
}
