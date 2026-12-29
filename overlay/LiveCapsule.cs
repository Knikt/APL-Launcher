using System;
using System.Collections.Generic;
using Tizen.NUI;
using Tizen.NUI.BaseComponents;

namespace APL
{
    /// <summary>
    /// The capsule of the Live Activities over the app in front (2.1), drawn like the launcher's (launcher/js/activities.js):
    /// small, black, silent, at the top centre. Activities.cs says what is in it. It has a small window of its own, which
    /// never takes the focus: the app in front keeps every key, and the full-screen window of the Control Center is not
    /// kept open for the length of a match. It gives its place to the Control Center, the alerts and the live doorbell
    /// (CapsuleOff, CapsuleOn), and moves by a few pixels each minute for OLED screens.
    /// </summary>
    internal partial class Panel
    {
        private const int CapW = 760, CapH = 76, PillH = 52;
        private static readonly int[] DriftX = { 0, 7, -6, 3, -9, 10, -3, 5 }, DriftY = { 2, 5, 7, 10, 4, 8, 11, 3 };
        private Window cap;
        private View capPill, capDot;
        private TextLabel capClock;
        private long capEnd;
        private int capWidth;
        private bool capFailed, capAside;
        private List<Activities.Item> capItems = new List<Activities.Item>();
        private Timer capTick, capRaise;

        /// <summary>What it shows: two at most, none to take it away.</summary>
        public void ShowCapsule(List<Activities.Item> items)
        {
            capItems = items;
            if (items.Count == 0 || capAside || IsOpen || BubbleShown) { CapsuleHide(); return; }
            CapsuleDraw();
        }
        /// <summary>Something else comes at the top of the screen, then has gone.</summary>
        private void CapsuleOff() { capAside = true; CapsuleHide(); }
        private void CapsuleOn() { capAside = false; if (capItems.Count > 0) ShowCapsule(capItems); }
        /// <summary>Another app came in front: over this window.</summary>
        public void CapsuleRaise() { if (cap != null && capPill != null) { capRaise.Stop(); capRaise.Start(); } }

        private void CapsuleHide()
        {
            capTick?.Stop();
            if (cap == null || capPill == null) return;
            CapsuleClear();
            cap.Hide();
        }
        private void CapsuleClear()
        {
            capClock = null;
            capEnd = 0;
            foreach (View v in new[] { capPill, capDot }) if (v != null) { cap.Remove(v); v.Dispose(); }
            capPill = capDot = null;
        }

        private bool CapsuleBuild()
        {
            if (cap != null) return true;
            if (capFailed) return false;
            try
            {
                cap = new Window(new Rectangle((1920 - CapW) / 2, 18, CapW, CapH), true);
                cap.BackgroundColor = new Color(0f, 0f, 0f, 0f);
#if TIZEN6
                // As the main window (Program.cs): above the app, without sending it to the background
                cap.SetTransparency(true);
                cap.SetOpaqueState(false);
                cap.Type = WindowType.Notification;
                cap.SetNotificationLevel(NotificationLevel.Top);
#endif
                cap.SetAcceptFocus(false);
                capTick = new Timer(1000);
                capTick.Tick += delegate { if (capClock == null) return false; capClock.Text = CapsuleTime(capEnd); return true; };
                capRaise = new Timer(1300);
                capRaise.Tick += delegate { if (capPill != null) cap.Raise(); return false; };
                return true;
            }
            catch (Exception ex)
            {
                capFailed = true;                                              // this screen has one window for an app: no capsule over the apps
                cap = null;
                Program.Note("capsule: " + ex.GetType().Name);
                return false;
            }
        }

        private void CapsuleDraw()
        {
            if (!CapsuleBuild()) return;
            try
            {
                bool shown = capPill != null;
                CapsuleClear();
                Activities.Item i = capItems[0];
                capPill = CapsuleBox();
                capWidth = 14;
                if (i.Kind == "match")
                {
                    CapsuleBadge(capPill, i.Home, capWidth, true);
                    CapsuleWords(i.Home.Score, 25, "bold", new Color(1f, 1f, 1f, 1f), 11);
                    CapsuleWords(i.Mid, 20, "semiBold", i.Live ? Green : new Color(0.92f, 0.92f, 0.96f, 0.66f), 11);
                    CapsuleWords(i.Away.Score, 25, "bold", new Color(1f, 1f, 1f, 1f), 11);
                    capWidth += 11;
                    CapsuleBadge(capPill, i.Away, capWidth, true);
                    capWidth += 14;
                }
                else
                {
                    CapsuleIcon(capPill, i, capWidth, 11, 30);
                    capWidth += 30;
                    TextLabel t = CapsuleWords(i.End > 0 ? CapsuleTime(i.End) : i.Text, 23, "semiBold", i.End > 0 ? Tinted(i.Color) : new Color(1f, 1f, 1f, 1f), 11);
                    capWidth += 20;
                    if (i.End > 0) { capClock = t; capEnd = i.End; }
                }
                int dot = capItems.Count > 1 ? PillH + 9 : 0, n = (int)(DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 60 % DriftX.Length);
                int x = (CapW - capWidth - dot) / 2 + DriftX[n], y = DriftY[n];
                Place(capPill, x, y, capWidth, PillH);
                cap.Add(capPill);
                if (dot > 0)
                {
                    Activities.Item o = capItems[1];
                    capDot = CapsuleBox();
                    if (o.Kind == "match") CapsuleBadge(capDot, o.Home, 9, false); else CapsuleIcon(capDot, o, 11, 11, 30);
                    Place(capDot, x + capWidth + 9, y, PillH, PillH);
                    cap.Add(capDot);
                }
                if (!shown) { cap.Show(); cap.Raise(); capRaise.Stop(); capRaise.Start(); }
                capTick.Stop();
                if (capClock != null) capTick.Start();
            }
            catch (Exception ex) { Program.Note("capsule: " + ex.GetType().Name); }
        }
        private static View CapsuleBox()
        {
            View v = new View();
            v.BackgroundColor = new Color(0f, 0f, 0f, 0.95f);
            v.CornerRadius = PillH / 2f;
            return v;
        }
        /// <summary>One text of the capsule, after what is already in it. As wide as it says it is; else by its length.</summary>
        private TextLabel CapsuleWords(string text, float px, string weight, Color color, int gap)
        {
            TextLabel t = Label(px, weight);
            t.TextColor = color;
            t.Text = text;
            int w = 0;
            try { w = t.NaturalSize2D.Width; } catch (Exception) { }
            if (w < 4) w = (int)(text.Length * px * 0.58f);
            w = Math.Min(w + 4, 520);
            capPill.Add(t);
            Place(t, capWidth + gap, 0, w, PillH);
            capWidth += gap + w;
            return t;
        }
        private void CapsuleIcon(View box, Activities.Item i, int x, int y, int size)
        {
            ImageView v = new ImageView();
            v.ResourceUrl = IconFile(i.Icon);
            v.Color = Tinted(i.Color);                                         // the files are white
            box.Add(v);
            Place(v, x, y, size, size);
        }
        /// <summary>The team's badge, or its letters while there is none. grow: the pill takes its width.</summary>
        private void CapsuleBadge(View box, Activities.Side s, int x, bool grow)
        {
            if (s.Logo.StartsWith("/", StringComparison.Ordinal))
            {
                ImageView v = new ImageView();
                v.ResourceUrl = s.Logo;
                box.Add(v);
                Place(v, x, 9, 34, 34);
                if (grow) capWidth += 34;
                return;
            }
            TextLabel t = Label(18, "bold");
            t.TextColor = new Color(0.92f, 0.92f, 0.96f, 0.85f);
            t.HorizontalAlignment = HorizontalAlignment.Center;
            t.Text = grow ? s.Short : s.Short.Substring(0, Math.Min(3, s.Short.Length));
            box.Add(t);
            Place(t, grow ? x : 2, 0, grow ? 52 : PillH - 4, PillH);
            if (grow) capWidth += 52;
        }
        private static string CapsuleTime(long end)
        {
            long s = Math.Max(0, (end - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 999) / 1000);
            string m = (s / 60 % 60).ToString(s >= 3600 ? "00" : "0");
            return (s >= 3600 ? s / 3600 + ":" : "") + m + ":" + (s % 60).ToString("00");
        }
    }

    internal partial class Program
    {
        private void StartActivities()
        {
            Activities.Init("/tmp", () => { string front = FullscreenApp(); return Autorun.ScreenOn() && front.Length > 0 && front != Launcher && !IsSamsungHome(front); }, panel.ShowCapsule,
                            (title, text) => panel.ShowBubble(new Panel.Notice { Alert = true, Title = title, Text = text, Icon = "timer", Tint = "#ff9f0a", Ms = 12000 }));
        }
    }
}
