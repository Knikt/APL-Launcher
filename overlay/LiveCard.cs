using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Tizen.Applications;
using Tizen.Multimedia;
using Tizen.NUI;
using Tizen.NUI.BaseComponents;
using Timer = Tizen.NUI.Timer;

namespace APL
{
    /// <summary>
    /// The live doorbell's card over the app in front (2.1), drawn like the launcher's (launcher/js/livecard.js): the
    /// camera, then Continue, Full Screen and, when a door was chosen for that doorbell, Open the Door, always asked a
    /// second time with Cancel selected. It takes the remote for as long as it is there (a minute), as the Control
    /// Center does, and its turn in the bubble's queue (PanelBubble.cs): one thing at a time on the screen.
    /// </summary>
    internal partial class Panel
    {
        private const int LiveW = 640, LiveShotW = 612, LiveShotH = 344, LiveMs = 60000, LiveFreshMs = 700, LiveSureMs = 900, LiveAskMs = 12000;
        private LiveDoor.Ring liveRing;
        private View live, liveShot, liveShade, liveTag, liveDot, liveBadge;
        private ImageView liveFront, liveBack, liveIcon;
        private TextLabel liveTagText, liveTitle, liveText;
        private readonly List<View> liveButtons = new List<View>();
        private readonly List<string> liveActs = new List<string>();
        private int liveAt, livePw, livePh;
        private bool liveFull, liveAsking, liveOpening, liveOn;
        private string liveSays = "", liveApp = "";
        private DateTime liveFrom, liveAsked, liveLoading;
        private Timer liveTimer, liveAskTimer;
        private CancellationTokenSource liveStop;
        private Animation liveAnim;

        private bool LiveShown { get { return liveRing != null; } }

        private void BuildLive()
        {
            if (live != null) return;
            live = new View();
            live.PositionUsesPivotPoint = true;
            live.ParentOrigin = ParentOrigin.TopRight;
            live.PivotPoint = PivotPoint.TopRight;
            live.ClippingMode = ClippingModeType.ClipChildren;
            win.Add(live);
            liveShot = new View();
            liveShot.BackgroundColor = new Color(0f, 0f, 0f, 1f);
            liveShot.ClippingMode = ClippingModeType.ClipChildren;
            live.Add(liveShot);
            liveFront = LivePicture();
            liveBack = LivePicture();
            liveShade = new View();
            liveShade.BackgroundColor = new Color(0f, 0f, 0f, 0.5f);
            live.Add(liveShade);
            liveTag = new View();
            liveTag.BackgroundColor = new Color(0f, 0f, 0f, 0.62f);
            liveTag.CornerRadius = 18f;
            live.Add(liveTag);
            liveDot = new View();
            liveDot.BackgroundColor = new Color(1f, 0.27f, 0.23f, 1f);
            liveDot.CornerRadius = 5.5f;
            liveTag.Add(liveDot);
            Place(liveDot, 13, 13, 11, 11);
            liveTagText = Label(20, "bold");
            liveTagText.TextColor = new Color(1f, 1f, 1f, 1f);
            liveTag.Add(liveTagText);
            liveBadge = new View();
            liveBadge.CornerRadius = 34f;
            live.Add(liveBadge);
            liveIcon = new ImageView();
            liveIcon.ResourceUrl = IconFile("bell");
            liveBadge.Add(liveIcon);
            Place(liveIcon, 14, 14, 40, 40);
            liveTitle = Label(30, "bold");
            live.Add(liveTitle);
            liveText = Label(24, "regular");
            live.Add(liveText);
            live.Hide();
            liveTimer = new Timer(LiveMs);
            liveTimer.Tick += delegate { LiveEnd("late"); return false; };
            liveAskTimer = new Timer(LiveAskMs);
            liveAskTimer.Tick += delegate { if (liveAsking) { liveAsking = false; LiveButtons(0); } return false; };
        }
        private ImageView LivePicture()
        {
            ImageView v = new ImageView();
            v.ResourceReady += delegate
            {
                if (v != liveBack || !LiveShown) return;
                v.RaiseToTop();                                                // loaded: over the one before, which never leaves a hole
                liveBack = liveFront;
                liveFront = v;
                liveLoading = DateTime.MinValue;
            };
            liveShot.Add(v);
            return v;
        }

        private async void ShowLive(LiveDoor.Ring r)
        {
            liveRing = r;                                                      // from here on, the rest waits
            liveApp = Program.FullscreenApp();
            liveFull = liveAsking = liveOpening = liveOn = false;
            liveSays = r.Text;
            // The pause first: a key goes to the window that has the remote, which this one takes just after
            try { await LiveDoor.Pause(liveApp, yes => { if (liveRing != r) return; r.Paused = yes; if (!liveAsking) LiveButtons(liveAt); }); }
            catch (Exception ex) { Program.Note("doorbell: " + ex.GetType().Name); }
            if (liveRing != r) return;
            try
            {
                BuildLive();
                bubbleTimer.Stop(); bubbleTick.Stop();
                bubble.Hide(); card.Hide();                                    // the music gives its place
                bubbleShown = null;
                livePw = 16; livePh = 9;
                liveBadge.BackgroundColor = Tinted(r.Tint);
                LiveLayout();
                LiveTag(LiveDoor.Word("connecting"), false);
                LiveButtons(0);
                if (!VoiceShown) { root.Opacity = 0f; dim.Opacity = 0f; }
                win.SetAcceptFocus(true);
                win.Show();
                win.Raise();
                live.Opacity = 0f;
                live.Show();
                liveAnim?.Stop();
                liveAnim = new Animation(320);
                liveAnim.AnimateTo(live, "Opacity", 1f);
                liveAnim.Play();
                liveFrom = DateTime.UtcNow;
                liveTimer.Stop(); liveTimer.Interval = LiveMs; liveTimer.Start();
                bubbleRaise.Stop(); bubbleRaise.Start();
                liveStop = new CancellationTokenSource();
                CancellationToken stop = liveStop.Token;
                SynchronizationContext ui = SynchronizationContext.Current;
                LiveDoor.Look(r.Bell.Camera, stop, (shot, isLive) => ui.Post(delegate { if (!stop.IsCancellationRequested && liveRing == r) LiveShot(shot, isLive); }, null));
            }
            catch (Exception ex) { Program.Note("doorbell: card: " + ex.Message); LiveEnd("gone"); }
        }

        /// <summary>A picture of the camera. One still loading: this one is left out, the next one comes soon.</summary>
        private void LiveShot(LiveDoor.Shot s, bool isLive)
        {
            if ((DateTime.UtcNow - liveLoading).TotalMilliseconds < 1500) return;
            liveLoading = DateTime.UtcNow;
            if (s.W > 0 && s.H > 0 && (s.W != livePw || s.H != livePh)) { livePw = s.W; livePh = s.H; LiveFit(); }
            liveBack.ResourceUrl = s.Path;
            if (!liveOn || isLive != liveDot.Visibility) { liveOn = true; LiveTag(LiveDoor.Word(isLive ? "live" : "pictures"), isLive); }
        }
        private void LiveFit()
        {
            int w = liveFull ? 1920 : LiveShotW, h = liveFull ? 1080 : LiveShotH;
            double scale = liveFull || livePw < 1.2 * livePh ? Math.Min((double)w / livePw, (double)h / livePh) : Math.Max((double)w / livePw, (double)h / livePh);
            int pw = (int)Math.Round(livePw * scale), ph = (int)Math.Round(livePh * scale);
            Place(liveFront, (w - pw) / 2, (h - ph) / 2, pw, ph);
            Place(liveBack, (w - pw) / 2, (h - ph) / 2, pw, ph);
        }
        private void LiveLayout()
        {
            bool bright = light && !liveFull;
            if (liveFull)
            {
                live.Size2D = new Size2D(1920, 1080);
                live.Position2D = new Position2D(0, 0);
                live.CornerRadius = 0f;
                live.BackgroundColor = new Color(0f, 0f, 0f, 1f);
                liveShot.CornerRadius = 0f;
                Place(liveShot, 0, 0, 1920, 1080);
                Place(liveShade, 0, 910, 1920, 170);
                liveShade.Show();
                Place(liveTag, 60, 54, 10, 36);
                Place(liveBadge, 60, 961, 68, 68);
                Place(liveTitle, 150, 948, 800, 46);
                Place(liveText, 150, 992, 800, 40);
            }
            else
            {
                live.Size2D = new Size2D(LiveW, 542);
                live.Position2D = new Position2D(-42, 40);
                live.CornerRadius = 46f;
                live.BackgroundColor = bright ? new Color(0.965f, 0.965f, 0.973f, 0.98f) : new Color(0.18f, 0.18f, 0.196f, 0.98f);
                liveShot.CornerRadius = 33f;
                Place(liveShot, 14, 14, LiveShotW, LiveShotH);
                liveShade.Hide();
                Place(liveTag, 30, 30, 10, 36);
                Place(liveBadge, 22, 376, 68, 68);
                Place(liveTitle, 112, 364, LiveW - 112 - 28, 46);
                Place(liveText, 112, 408, LiveW - 112 - 28, 40);
            }
            liveTitle.TextColor = bright ? new Color(0.11f, 0.11f, 0.12f, 1f) : new Color(1f, 1f, 1f, 1f);
            liveText.TextColor = bright ? new Color(0.43f, 0.43f, 0.45f, 1f) : new Color(1f, 1f, 1f, 0.7f);
            LiveFit();
            LiveTag(liveTagText.Text, liveDot.Visibility);
        }
        private void LiveTag(string text, bool isLive)
        {
            int left = isLive ? 34 : 14, w = left + 14 + (int)(text.Length * 11.5 + 6);
            if (isLive) liveDot.Show(); else liveDot.Hide();
            liveTagText.Text = text;
            Place(liveTagText, left, 1, w - left - 6, 34);
            liveTag.Size2D = new Size2D(w, 36);
        }

        private void LiveButtons(int at)
        {
            if (!LiveShown || live == null) return;
            LiveDoor.Ring r = liveRing;
            foreach (View v in liveButtons) { live.Remove(v); v.Dispose(); }
            liveButtons.Clear();
            liveActs.Clear();
            List<string> words = new List<string>();
            if (liveAsking) { liveActs.Add("no"); words.Add(LiveDoor.Word("cancel")); liveActs.Add("yes"); words.Add(LiveDoor.Word("open")); }
            else
            {
                liveActs.Add("go"); words.Add(LiveDoor.Word(r.Paused ? "go" : "close"));
                liveActs.Add("full"); words.Add(LiveDoor.Word(liveFull ? "small" : "full"));
                if (r.Bell.Door != null) { liveActs.Add("door"); words.Add(LiveDoor.Word("door")); }
            }
            liveTitle.Text = liveAsking ? LiveDoor.Word("ask") : r.Title;
            liveText.Text = liveAsking ? r.Bell.Door.Name : liveSays;
            // As wide as its words, the row filling the card; in full screen, on the right
            double[] want = new double[words.Count];
            double sum = 0;
            for (int i = 0; i < words.Count; i++) sum += want[i] = words[i].Length * 11.5 + 56;
            int room = LiveShotW - 12 * (words.Count - 1), x = liveFull ? 1860 - (int)sum - 12 * (words.Count - 1) : 14, y = liveFull ? 964 : 462;
            for (int i = 0; i < words.Count; i++)
            {
                int w = (int)(liveFull ? want[i] : room * want[i] / sum);
                View b = new View();
                b.CornerRadius = 31f;
                Place(b, x, y, w, 62);
                TextLabel t = Label(23, "bold");
                t.HorizontalAlignment = HorizontalAlignment.Center;
                t.Text = words[i];
                b.Add(t);
                Place(t, 6, 0, w - 12, 62);
                live.Add(b);
                liveButtons.Add(b);
                x += w + 12;
            }
            LiveFocus(Math.Min(Math.Max(0, at), words.Count - 1));
        }
        private void LiveFocus(int at)
        {
            liveAt = at;
            bool bright = light && !liveFull;
            for (int i = 0; i < liveButtons.Count; i++)
            {
                bool on = i == at;
                liveButtons[i].BackgroundColor = on ? (bright ? new Color(0.11f, 0.11f, 0.12f, 1f) : FocusColor) : bright ? new Color(0f, 0f, 0f, 0.08f) : liveFull ? new Color(0.31f, 0.31f, 0.33f, 0.8f) : new Color(1f, 1f, 1f, 0.14f);
                ((TextLabel)liveButtons[i].GetChildAt(0)).TextColor = on != bright ? FocusText : new Color(1f, 1f, 1f, 1f);
            }
        }

        private static double Since(DateTime t) { return (DateTime.UtcNow - t).TotalMilliseconds; }
        /// <summary>The remote, while the card has it. A key held down counts once (Program.Counts).</summary>
        private void LiveKey(string name)
        {
            if (live == null || !live.Visibility) return;
            if (name == "Left" || name == "Right") { LiveFocus(Math.Min(Math.Max(0, liveAt + (name == "Left" ? -1 : 1)), liveButtons.Count - 1)); return; }
            if (Since(liveFrom) < LiveFreshMs) return;                         // pressed for the film, as the card came
            if (name == "XF86AudioPlay" || name == "XF86PlayBack") { LiveEnd("go"); return; }
            if (name == "XF86Back" || name == "Escape" || name == "XF86Exit")
            {
                if (liveAsking) { liveAsking = false; LiveButtons(2); }
                else if (liveFull) LiveSize(false);
                else LiveEnd("go");
                return;
            }
            if (name != "Return" && name != "KP_Enter" && name != "Select") return;
            LiveMore();
            switch (liveAt < liveActs.Count ? liveActs[liveAt] : "")
            {
                case "go": LiveEnd("go"); break;
                case "full": LiveSize(!liveFull); break;
                case "door":
                    if (liveOpening) return;
                    liveAsking = true;
                    liveAsked = DateTime.UtcNow;
                    liveAskTimer.Stop(); liveAskTimer.Start();
                    LiveButtons(0);                                            // on Cancel: the door is never one press away
                    break;
                case "no": liveAsking = false; LiveButtons(2); break;
                case "yes":
                    if (Since(liveAsked) < LiveSureMs) return;
                    liveAsking = false;
                    LiveOpenDoor();
                    break;
            }
        }
        /// <summary>The same doorbell rings again while its card is there: a minute more, not a second card after it.</summary>
        private bool LiveAgain(Notice b)
        {
            if (!LiveShown || b.Live == null || b.Live.Bell.Id != liveRing.Bell.Id) return false;
            liveSays = b.Text;
            if (liveTimer != null) { LiveMore(); if (!liveAsking) LiveButtons(liveAt); }
            return true;
        }
        private void LiveMore() { liveTimer.Stop(); liveTimer.Interval = LiveMs; liveTimer.Start(); }
        private void LiveSize(bool full) { liveFull = full; LiveLayout(); LiveButtons(1); }
        private async void LiveOpenDoor()
        {
            LiveDoor.Ring r = liveRing;
            // The doorbell as it is set now: the launcher may have taken the door off (a kids profile)
            LiveDoor.Bell now = LiveDoor.Chosen(r.Bell.Id);
            if (now?.Door == null || r.Bell.Door == null || now.Door.Id != r.Bell.Door.Id || now.Door.How != r.Bell.Door.How) { r.Bell = new LiveDoor.Bell { Id = r.Bell.Id, Camera = r.Bell.Camera }; LiveButtons(0); return; }
            liveOpening = true;
            liveSays = LiveDoor.Word("opening");
            LiveButtons(0);
            string said = await LiveDoor.Open(now.Door);
            if (liveRing != r) return;
            liveOpening = false;
            liveSays = LiveDoor.Word(said == "opened" ? (now.Door.How == "run" ? "asked" : "opened") : said);
            LiveMore();
            if (!liveAsking) LiveButtons(liveAt);
        }

        /// <summary>why: "go" (Continue, Back), "late" (nobody answered: what was paused stays paused) or "gone".</summary>
        private void LiveEnd(string why)
        {
            LiveDoor.Ring r = liveRing;
            if (r == null) return;
            string app = liveApp;
            LiveStop();
            if (live == null) { NextBubble(); return; }
            Animation a = new Animation(220);
            liveAnim = a;
            a.AnimateTo(live, "Opacity", 0f);
            a.Finished += delegate { if (liveAnim == a && !LiveShown) LiveGone(); };
            a.Play();
            if (why == "go" && r.Paused)
            {
                Timer t = new Timer(700);                                      // the app has the remote back
                t.Tick += delegate { if (Program.FullscreenApp() == app) LiveDoor.GoOn(app); return false; };
                t.Start();
            }
        }
        private void LiveStop()
        {
            liveRing = null;
            liveStop?.Cancel();                                                // the stream, and the pictures in memory
            liveStop = null;
            liveTimer?.Stop();
            liveAskTimer?.Stop();
        }
        private void LiveGone()
        {
            live.Hide();
            liveFront.ResourceUrl = "";
            liveBack.ResourceUrl = "";
            if (!IsOpen && !VoiceShown && !BubbleShown) win.Hide();
            NextBubble();
        }
        /// <summary>The Control Center opens: at once.</summary>
        private void LiveOff()
        {
            if (!LiveShown) return;
            LiveStop();
            liveAnim?.Stop();
            liveAnim = null;
            if (live != null) { live.Hide(); liveFront.ResourceUrl = ""; liveBack.ResourceUrl = ""; }
        }
        /// <summary>The launcher is in front: it shows its own card, and the film has gone with its app.</summary>
        public void LiveFollow(bool launcher) { if (launcher && LiveShown) LiveEnd("gone"); }
    }

    internal partial class Program
    {
        private void StartLive() { LiveDoor.Init(DirectoryInfo.Data, "/tmp", Playing, PauseOrPlay); }

        /// <summary>The alert of a doorbell chosen to show live, or null: the free card, as before.</summary>
        private static LiveDoor.Ring LiveRing(HomeAlerts.Alert a)
        {
            LiveDoor.Bell b = LiveDoor.Chosen(a.Bell);
            return b == null ? null : new LiveDoor.Ring { Title = a.Title, Text = a.Text, Tint = a.Tint, Bell = b };
        }

        /// <summary>
        /// What the app in front plays, only when something says it: APL TV writes it for the launcher, and Tizen's audio
        /// manager knows the sound that goes through it. "": not known, so nothing is pressed.
        /// </summary>
        private static async Task<string> Playing(string app)
        {
            if (app == Apltv) return LiveDoor.TvState(await Vetro.Exec(Vetro.InTime(LiveDoor.TvLinkCommand, 4000), 4000));
            if (app.Length == 0 || app == Launcher || IsSamsungHome(app)) return "";
            try { return AudioManager.VolumeController.CurrentPlaybackType == AudioVolumeType.Media ? "playing" : ""; }
            catch (Exception) { return ""; }                                   // not on this screen
        }
        /// <summary>APL TV is asked by its own words, the others by the Pause and Play keys: never Play/Pause, which could start a film.</summary>
        private static async Task PauseOrPlay(string app, bool on)
        {
            if (app == Apltv)
            {
                var request = new AppControl { ApplicationId = Apltv, Operation = AppControlOperations.Default };
                request.ExtraData.Add("SkipReload", "Yes");
                request.ExtraData.Add("do", on ? "playpause" : "pause");
                request.ExtraData.Add("at", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString());
                AppControl.SendLaunchRequest(request);
                return;
            }
            await Vetro.Exec(Vetro.InTime("/usr/bin/input_keyevent " + (on ? "XF86AudioPlay" : "XF86AudioPause") + " >/dev/null 2>&1", 4000), 4000);
        }
    }
}
