using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Tizen.NUI;

namespace APL
{
    /// <summary>
    /// (2.0) The remote's buttons chosen in the launcher (js/buttons.js), done here: Vetro launches this app for each of
    /// them, as for Home, and what the button does is read from the choices the launcher sent (ButtonMap.cs), kept in the
    /// data folder so that they work before the launcher says anything. The keys that were already handled (Samsung TV
    /// Plus, Prime Video, Multi View) do as before when nothing was chosen for them.
    /// </summary>
    internal partial class Program
    {
        /// <summary>What this version of APL Overlay can do, for the launcher (which updates on its own, this app does not).</summary>
        private const string Features = "buttons screenoff inputs startapp usedapps quiet";
        private const string ButtonsFile = "buttons.json", InputsFile = "inputs.json", HomeFile = "ha.json", FeaturesFile = "features", LastFile = "last-app";

        private Dictionary<int, ButtonMap.Choice> buttons = new Dictionary<int, ButtonMap.Choice>();
        private List<ButtonMap.Input> inputs = new List<ButtonMap.Input>();
        private readonly ScreenOff screenOff = new ScreenOff();
        private static UsedApps used;                                                    // (2.1) UsedApps.cs
        private Timer lastWatch, startDone;
        private DateTime learnUntil = DateTime.MinValue;
        private string lastSaved = "", lastFront = "";

        /// <summary>
        /// Before anything else of the start: when this app keeps crashing, the buttons that go through it are given back
        /// to the screen (CrashGuard.cs). Waited for a few seconds at most, since what comes next may be what crashes.
        /// </summary>
        private static bool StartGuarded()
        {
            try
            {
                if (!CrashGuard.Start(Current.DirectoryInfo.Data, DateTime.UtcNow)) return false;
                ICollection<int> codes = ButtonMap.Buttons(ReadData(ButtonsFile)).Keys;
                if (codes.Count == 0) return false;
                string app = Current.ApplicationInfo.ApplicationId;
                Task<bool> asked = Task.Run(() => Vetro.GiveBack(codes, app));
                if (!asked.Wait(5000)) { Note("buttons: Vetro did not take them back in time"); return false; }
                CrashGuard.Forget();
                Note("buttons: given back to the screen after " + CrashGuard.Limit + " crashes: " + asked.Result);
                return asked.Result;
            }
            catch (Exception ex) { Note("buttons: not given back: " + ex.GetBaseException().Message); return false; }
        }

        private void StartButtons(bool givenBack)
        {
            buttons = ButtonMap.Buttons(ReadData(ButtonsFile));
            inputs = ButtonMap.Inputs(ReadData(InputsFile));
            RemoteKeys.Chosen = buttons.Keys;
            panel.Inputs = inputs;
            panel.TurnScreenOff = delegate { PictureOff(); };
            WriteData(FeaturesFile, Features);
            // Started again while the picture is off (closed or crashed meanwhile): the next press is still only for the picture
            if (ScreenOff.IsDark) screenOff.Follow();
            if (givenBack) panel.ShowNote(Text.T("APL Overlay stopped three times: the remote's buttons are back to their own functions."));
            startDone = new Timer(4000);
            startDone.Tick += delegate { CrashGuard.Busy(""); return false; };
            startDone.Start();
        }

        /// <summary>What the launcher says with each launch: the buttons, the inputs, and Home Assistant while a button uses it.</summary>
        private void ButtonSettings(string map, string list, string home)
        {
            if (!string.IsNullOrEmpty(map))
            {
                buttons = ButtonMap.Buttons(map);
                RemoteKeys.Chosen = buttons.Keys;
                WriteData(ButtonsFile, map);
            }
            if (!string.IsNullOrEmpty(list))
            {
                inputs = ButtonMap.Inputs(list);
                panel.Inputs = inputs;
                WriteData(InputsFile, list);
            }
            // An access token: only here while a button needs it, and never in the log
            if (home == "0") DeleteData(HomeFile);
            else if (!string.IsNullOrEmpty(home)) WriteData(HomeFile, home);
        }

        /// <summary>True: the button is one of the user's choices, and it was taken care of here.</summary>
        private async Task<bool> ButtonPressed(Vetro.KeyEvent key)
        {
            ButtonMap.Choice choice;
            if (!buttons.TryGetValue(key.Code, out choice)) return false;
            bool held = false;
            // Nothing for "held": the press acts at once, without waiting to know how long it lasts
            if (!string.IsNullOrEmpty(choice.Long) && choice.Long != choice.Short) held = await Classify(key.Time, key.Code) == Press.Long;
            string action = ButtonMap.Pick(choice, held);
            Note("button " + key.Code + (held ? " held: " : ": ") + action);
            CrashGuard.Busy("button " + key.Code);
            try { await Do(key, action); }
            catch (Exception ex) { Note("button: " + ex.Message); }      // never the launcher over what plays, as for a lost Home
            finally { CrashGuard.Busy(""); }
            return true;
        }

        private async Task Do(Vetro.KeyEvent key, string action)
        {
            bool launcherFront = key.Foreground == Launcher, wasOpen = panel.IsOpen;
            if (wasOpen && action != "sleeptimer" && action != "none") panel.Close();
            switch (action)
            {
                case "none": return;
                case "original": await PressAgain(key); return;
                case "launcher":
                    if (launcherFront) await LauncherKey(Blue);
                    else { await LeaveInput(key); OpenLauncher(); }
                    return;
                case "controlcenter":
                    if (!wasOpen) OpenControlCenter(key);
                    return;
                case "switcher":
                    if (launcherFront) await LauncherKey(Green);
                    else { await LeaveInput(key); OpenLauncher("switcher"); }
                    return;
                case "sources":
                    if (launcherFront) OpenLauncher("sources"); else panel.OpenSources();
                    return;
                case "search":
                case "screensaver":
                    if (!launcherFront) await LeaveInput(key);
                    OpenLauncher(action);
                    return;
                case "screenoff": PictureOff(); return;
                case "sleeptimer": panel.CycleTimer(); return;
            }
            string value = action.Substring(action.IndexOf(':') + 1);
            if (action.StartsWith("app:", StringComparison.Ordinal)) await OpenApp(key, value);
            else if (action.StartsWith("source:", StringComparison.Ordinal))
            {
                foreach (ButtonMap.Input i in inputs) if (i.Id == value) { panel.SwitchSource(i.Type, ButtonMap.Label(i.Port)); return; }
                Note("no input " + value + " on this screen");
                panel.ShowNote(Text.T("This input isn't there any more."));
            }
            else if (action.StartsWith("ha:", StringComparison.Ordinal)) await CallHome(value);
        }

        /// <summary>
        /// The button's own function: Vetro took the key, so the same one is sent as an injected key, which Vetro lets
        /// through (it filters the remote's device only), as ⏯ in an app.
        /// </summary>
        private static async Task PressAgain(Vetro.KeyEvent key)
        {
            if (!ButtonMap.IsKeyName(key.Name)) { Note("no name for the key " + key.Code); return; }
            await Vetro.Exec(Vetro.InTime("/usr/bin/input_keyevent " + key.Name + " >/dev/null 2>&1", KeyLimitMs), KeyLimitMs);
        }

        /// <summary>The launcher's own tiles (apl.…) and TizenTube open through it; the others straight from the platform, as they were left.</summary>
        private static async Task OpenApp(Vetro.KeyEvent key, string app)
        {
            if (app == "apl.tizentube") { await OpenTizenTube(); return; }
            if (app.StartsWith("apl.", StringComparison.Ordinal)) { OpenLauncher("open:" + app); return; }
            if (app == key.Foreground) return;
            try { await ResumeApp(app); }
            catch (Exception ex) { Note(app + ": " + ex.Message + ", through the launcher"); OpenLauncher("open:" + app); }
        }

        private async void PictureOff()
        {
            try
            {
                panel.ShowNote(Text.T("The picture goes off, the sound stays. Any button brings it back."));
                await Task.Delay(1800);
                if (!await screenOff.Start()) panel.ShowNote(Text.T("This screen refused to turn its picture off."));
            }
            catch (Exception ex) { Note("picture off: " + ex.Message); }
        }

        // ---------- Home Assistant, from over an app ----------
        /// <summary>
        /// A scene, a script or a device's switch, asked of Home Assistant itself (its REST API) with the address and the
        /// token the launcher handed over while a button uses them. Said on the screen when it fails, with no detail of either.
        /// </summary>
        private async Task CallHome(string entity)
        {
            string url = "", token = "", name = entity;
            try
            {
                using (JsonDocument doc = JsonDocument.Parse(ReadData(HomeFile)))
                {
                    url = doc.RootElement.GetProperty("url").GetString() ?? "";
                    token = doc.RootElement.GetProperty("token").GetString() ?? "";
                    JsonElement names, n;
                    if (doc.RootElement.TryGetProperty("names", out names) && names.TryGetProperty(entity, out n)) name = n.GetString() ?? entity;
                }
            }
            catch (Exception) { }
            Uri at;
            if (token.Length == 0 || !Uri.TryCreate(url, UriKind.Absolute, out at) || at.Scheme != "http" && at.Scheme != "https")
            {
                panel.ShowNote(Text.T("Home Assistant isn't connected any more."));
                return;
            }
            bool scene = entity.StartsWith("scene.", StringComparison.Ordinal) || entity.StartsWith("script.", StringComparison.Ordinal);
            string service = scene ? entity.Substring(0, entity.IndexOf('.')) + "/turn_on" : "homeassistant/toggle";
            try
            {
                using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(6) })
                using (var body = new StringContent("{\"entity_id\":" + JsonSerializer.Serialize(entity) + "}", Encoding.UTF8, "application/json"))
                using (var request = new HttpRequestMessage(HttpMethod.Post, at.GetLeftPart(UriPartial.Authority) + "/api/services/" + service) { Content = body })
                {
                    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    using (HttpResponseMessage answer = await http.SendAsync(request))
                    {
                        if (!answer.IsSuccessStatusCode) throw new InvalidOperationException("answer " + (int)answer.StatusCode);
                    }
                }
                panel.ShowNote(name);
            }
            catch (Exception ex)
            {
                Note("Home Assistant: " + (ex is InvalidOperationException ? ex.Message : ex.GetType().Name));
                panel.ShowNote(Text.T("Home Assistant did not answer."));
            }
        }

        // ---------- the last app, for At Power-On ----------
        /// <summary>
        /// At Power-On, The Last App (APL Boot reads it at the next start-up). An app counts once it has been in front for
        /// 20 s, and nothing counts in the first minutes after a start: the screen shows its own input then, and the
        /// launcher, neither of which anybody chose. An input is kept with its source's number.
        /// </summary>
        private void LastAppFront(string front)
        {
            lastFront = front ?? "";
            if (lastWatch == null)
            {
                lastWatch = new Timer(20000);
                lastWatch.Tick += delegate { KeepLastApp(); return false; };
            }
            lastWatch.Stop();
            lastWatch.Start();
        }
        private void KeepLastApp()
        {
            string app = FullscreenApp();
            if (app != lastFront || Uptime() < StartWindowS || IsSamsungHome(app) || app.Contains("tvplus") || app.EndsWith("Overlay", StringComparison.OrdinalIgnoreCase)) return;
            string value = app == Launcher ? "launcher" : app == Apltv ? "apltv" : "app:" + app;
            if (app == SourceViewer)
            {
                int type = GameInputs.SourceNow();
                value = "";
                foreach (ButtonMap.Input i in inputs) if (i.Type == type) value = "source:" + type + ":" + ButtonMap.Label(i.Port);
            }
            // Only what the Home Screen has: Samsung's own menus and services can stay in front for a while too
            else if (value.StartsWith("app:", StringComparison.Ordinal) && !idleApps.IsHomeApp(app)) return;
            if (app != Launcher && app != SourceViewer) used?.Note(app);                 // (2.1) My Subscriptions
            if (value.Length == 0 || value == lastSaved || ButtonMap.StartApp(value) != value) return;
            lastSaved = value;
            WriteData(LastFile, value);
        }

        // ---------- small files in the data folder, which only this package can read ----------
        private static string DataFile(string name) { return System.IO.Path.Combine(Current.DirectoryInfo.Data, name); }
        private static string ReadData(string name)
        {
            try { return File.Exists(DataFile(name)) ? File.ReadAllText(DataFile(name)) : ""; }
            catch (Exception) { return ""; }
        }
        private static void WriteData(string name, string text)
        {
            try { if (ReadData(name) != text) File.WriteAllText(DataFile(name), text); }
            catch (Exception ex) { Note(name + ": " + ex.GetType().Name); }
        }
        private static void DeleteData(string name)
        {
            try { if (File.Exists(DataFile(name))) File.Delete(DataFile(name)); }
            catch (Exception ex) { Note(name + ": " + ex.GetType().Name); }
        }
    }
}
