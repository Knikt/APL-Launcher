using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace APL
{
    /// <summary>
    /// (2.0) What the remote's buttons do, as chosen in the launcher (js/buttons.js, Settings, Remote and Devices, Remote
    /// Buttons), plus the inputs and their names. Only reading and checking what the launcher sent: nothing here touches
    /// the screen, so it is tried on a computer as it is.
    ///   buttons  {"221":{"s":"app:com.netflix","l":"controlcenter"}}   s: a press, l: held (absent: the same as a press)
    ///   inputs   [{"id":"HDMI1","type":13,"name":"Switch 2","port":"HDMI 1"}]
    /// </summary>
    internal static class ButtonMap
    {
        public struct Choice { public string Short, Long; }
        public struct Input { public string Id, Name, Port; public int Type; }

        /// <summary>
        /// Never given away, whatever is sent (evdev codes): OK and Enter, the arrows, Back and Exit, volume and mute (both
        /// numberings Samsung uses), power, and Home, which has its own rule. Play/Pause has its own setting.
        /// </summary>
        private static readonly HashSet<int> Kept = new HashSet<int>
        {
            28, 96, 353, 103, 105, 106, 108, 1, 158, 174, 66, 67, 68, 113, 114, 115, 116, 142, 143, 63, 102, 172, 244, 164
        };
        private const int MaxButtons = 24, MaxInputs = 12, MaxText = 20000;

        private static readonly HashSet<string> Plain = new HashSet<string>
        {
            "original", "none", "launcher", "controlcenter", "switcher", "sources", "search", "screensaver", "screenoff", "sleeptimer"
        };
        private static readonly Regex AppAction = new Regex("^app:[A-Za-z0-9_.-]{1,120}$", RegexOptions.CultureInvariant);
        private static readonly Regex InputAction = new Regex("^source:[A-Z]{2,6}[0-9]{0,2}$", RegexOptions.CultureInvariant);
        private static readonly Regex HomeAction = new Regex("^ha:[a-z_]{1,40}\\.[a-z0-9_]{1,120}$", RegexOptions.CultureInvariant);

        public static bool IsKept(int code) { return Kept.Contains(code); }

        /// <summary>One of the actions this app knows: they end up in commands, so anything else is refused here.</summary>
        public static bool IsAction(string action)
        {
            // $ also matches before a last line feed: no control character at all
            return !string.IsNullOrEmpty(action) && action.IndexOf('\n') < 0 &&
                   (Plain.Contains(action) || AppAction.IsMatch(action) || InputAction.IsMatch(action) || HomeAction.IsMatch(action));
        }

        /// <summary>The choices, by evdev code. What can't be read is left out; an unreadable text gives an empty list.</summary>
        public static Dictionary<int, Choice> Buttons(string json)
        {
            var map = new Dictionary<int, Choice>();
            if (string.IsNullOrEmpty(json) || json.Length > MaxText) return map;
            try
            {
                using (JsonDocument doc = JsonDocument.Parse(json))
                {
                    if (doc.RootElement.ValueKind != JsonValueKind.Object) return map;
                    foreach (JsonProperty p in doc.RootElement.EnumerateObject())
                    {
                        int code;
                        if (map.Count >= MaxButtons || !int.TryParse(p.Name, out code) || code <= 0 || code > 767 || IsKept(code)) continue;
                        if (p.Value.ValueKind != JsonValueKind.Object) continue;
                        string s = Field(p.Value, "s"), l = Field(p.Value, "l");
                        if (!IsAction(s)) s = "";
                        if (!IsAction(l)) l = "";
                        if (s.Length == 0 && l.Length == 0) continue;
                        map[code] = new Choice { Short = s, Long = l };
                    }
                }
            }
            catch (JsonException) { map.Clear(); }
            return map;
        }

        public static List<Input> Inputs(string json)
        {
            var list = new List<Input>();
            if (string.IsNullOrEmpty(json) || json.Length > MaxText) return list;
            try
            {
                using (JsonDocument doc = JsonDocument.Parse(json))
                {
                    if (doc.RootElement.ValueKind != JsonValueKind.Array) return list;
                    foreach (JsonElement e in doc.RootElement.EnumerateArray())
                    {
                        if (list.Count >= MaxInputs || e.ValueKind != JsonValueKind.Object) continue;
                        JsonElement type;
                        int n;
                        string id = Field(e, "id"), port = Field(e, "port"), name = Field(e, "name");
                        if (!e.TryGetProperty("type", out type) || type.ValueKind != JsonValueKind.Number || !type.TryGetInt32(out n)) continue;
                        if (n != 0 && (n < 13 || n > 16) || !InputAction.IsMatch("source:" + id) || port.Length == 0) continue;
                        list.Add(new Input { Id = id, Type = n, Port = port, Name = name.Length > 0 ? name : port });
                    }
                }
            }
            catch (JsonException) { list.Clear(); }
            return list;
        }

        /// <summary>
        /// What a choice answers to a press. A double press counts as one here. Held without a choice of its own: the same
        /// as a press. A press without one (only "held" was changed): the button's own function.
        /// </summary>
        public static string Pick(Choice choice, bool held)
        {
            string action = held && !string.IsNullOrEmpty(choice.Long) ? choice.Long : choice.Short;
            return string.IsNullOrEmpty(action) ? "original" : action;
        }

        /// <summary>The name the screen gives a key (XF86…), put in a command to press it again: letters and digits only.</summary>
        public static bool IsKeyName(string name) { return name != null && Regex.IsMatch(name, "\\A[A-Za-z0-9_]{1,40}\\z"); }

        /// <summary>A port's label for the source viewer: the same characters as the launcher keeps (js/system.js, switchSource).</summary>
        public static string Label(string port) { return Regex.Replace(port ?? "", "[^A-Za-z0-9 +-]", ""); }

        /// <summary>
        /// At Power-On: "launcher", "apltv", "last", "app:id" or "source:type:label" (the label for the source viewer).
        /// Anything else is the launcher, the screen's safe start. Read again by APL Boot, which checks it on its own.
        /// </summary>
        public static string StartApp(string value)
        {
            if (value == "apltv" || value == "last") return value;
            if (value != null && Regex.IsMatch(value, "\\A(app:[A-Za-z0-9_.-]{1,120}|source:(0|1[3-6]):[A-Za-z0-9 +-]{1,24})\\z")) return value;
            return "launcher";
        }

        private static string Field(JsonElement e, string name)
        {
            JsonElement v;
            if (!e.TryGetProperty(name, out v) || v.ValueKind != JsonValueKind.String) return "";
            string text = (v.GetString() ?? "").Trim();
            return text.Length > 160 ? text.Substring(0, 160) : text;
        }
    }
}
