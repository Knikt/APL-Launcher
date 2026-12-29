using System;
using System.Collections.Generic;
using System.Globalization;
using Tizen.NUI;
using Tizen.NUI.BaseComponents;

namespace APL
{
    /// <summary>
    /// The launcher's bubble (launcher/js/bubble.js), drawn natively over the app in front, in its two looks: like
    /// Apple's Dynamic Island at the top centre for a new song or a pause on the phone (PhoneMusic.cs), and a card at
    /// the top right for an alert of the house (HomeAlerts.cs), as tvOS shows a HomeKit doorbell. It opens for a few
    /// seconds and goes: a film is never covered for long, and an alert takes the place of the music. In the same
    /// window as the Control Center and Alexa's glow, without taking the remote.
    /// </summary>
    internal partial class Panel
    {
        internal sealed class Notice
        {
            public string Eyebrow = "", Title = "", Text = "", Picture = "", Icon = "music", Tint = "";
            public bool Alert, Wide;                                         // Alert: the card. Wide: a camera's 16:9 picture
            public int Ms = 5000;
            public PhoneMusic.Song Song;                                     // its progress bar
            public LiveDoor.Ring Live;                                       // (2.1) a doorbell shown live (LiveCard.cs)
        }

        private const int BubbleW = 860, BubbleH = 196, MiniW = 330, MiniH = 74, WordsEnd = 34;
        private View bubble, bubblePicture, bubbleWords, bubbleTrack, bubbleFill;
        private ImageView bubbleImage, bubbleIcon;
        private TextLabel bubbleEyebrow, bubbleTitle, bubbleText, bubblePos, bubbleDur;
        private Timer bubbleTimer, bubbleTick, bubbleRaise;
        private Animation bubbleAnim;
        private Notice bubbleShown;
        private readonly Queue<Notice> bubbleQueue = new Queue<Notice>();
        private int wordsW, trackW;

        private bool VoiceShown { get { return voice != null && voice.Visibility; } }
        private bool BubbleShown { get { return (bubble != null && bubble.Visibility) || (card != null && card.Visibility) || LiveShown; } }

        // The card of an alert
        private const int CardW = 560, ShotH = 299;
        private View card, cardBadge;
        private ImageView cardShot, cardIcon;
        private TextLabel cardTitle, cardText;

        private void BuildBubble()
        {
            if (bubble != null) return;
            bubble = new View();
            bubble.PositionUsesPivotPoint = true;
            bubble.ParentOrigin = ParentOrigin.TopCenter;
            bubble.PivotPoint = PivotPoint.TopCenter;
            bubble.Position2D = new Position2D(0, 34);
            bubble.Size2D = new Size2D(BubbleW, BubbleH);
            bubble.BackgroundColor = new Color(0f, 0f, 0f, 1f);
            bubble.CornerRadius = 58f;
            bubble.ClippingMode = ClippingModeType.ClipChildren;
            win.Add(bubble);

            bubblePicture = new View();
            bubblePicture.Position2D = new Position2D(26, 26);
            bubblePicture.CornerRadius = 32f;
            bubble.Add(bubblePicture);
            bubbleIcon = new ImageView();
            bubbleIcon.Size2D = new Size2D(84, 84);
            bubbleIcon.Position2D = new Position2D(30, 30);
            bubblePicture.Add(bubbleIcon);
            bubbleImage = new ImageView();
            bubbleImage.Position2D = new Position2D(26, 26);
            bubbleImage.CornerRadius = 32f;
            bubble.Add(bubbleImage);

            bubbleWords = new View();
            bubble.Add(bubbleWords);
            // Each label is given about 1.5 times its font size: tighter, the screen shows "..." instead of the text
            bubbleEyebrow = BubbleLabel(22, "bold", 1f);
            bubbleTitle = BubbleLabel(38, "bold", 1f);
            bubbleText = BubbleLabel(27, "regular", 0.66f);
            bubblePos = BubbleLabel(20, "regular", 0.6f);
            bubbleDur = BubbleLabel(20, "regular", 0.6f);
            bubbleDur.HorizontalAlignment = HorizontalAlignment.End;
            bubbleTrack = new View();
            bubbleTrack.CornerRadius = 4f;
            bubbleTrack.BackgroundColor = new Color(1f, 1f, 1f, 0.18f);
            bubbleTrack.ClippingMode = ClippingModeType.ClipChildren;
            bubbleWords.Add(bubbleTrack);
            bubbleFill = new View();
            bubbleFill.CornerRadius = 4f;
            bubbleFill.BackgroundColor = new Color(1f, 1f, 1f, 1f);
            bubbleTrack.Add(bubbleFill);

            card = new View();
            card.PositionUsesPivotPoint = true;
            card.ParentOrigin = ParentOrigin.TopRight;
            card.PivotPoint = PivotPoint.TopRight;
            card.CornerRadius = 46f;
            win.Add(card);
            cardShot = new ImageView();
            cardShot.CornerRadius = 33f;
            card.Add(cardShot);
            Place(cardShot, 14, 14, CardW - 28, ShotH);
            cardBadge = new View();
            cardBadge.CornerRadius = 38f;
            card.Add(cardBadge);
            cardIcon = new ImageView();
            cardBadge.Add(cardIcon);
            Place(cardIcon, 17, 17, 42, 42);
            cardTitle = Label(30, "bold");
            card.Add(cardTitle);
            cardText = Label(25, "regular");
            cardText.LineWrapMode = LineWrapMode.Word;
            card.Add(cardText);
            card.Hide();

            bubbleTimer = new Timer(5000);
            bubbleTimer.Tick += delegate { HideBubble(); return false; };
            bubbleTick = new Timer(1000);
            bubbleTick.Tick += delegate { BubbleProgress(); return BubbleShown; };
            // An app that opens comes over this window: the bubble goes back on top
            bubbleRaise = new Timer(1300);
            bubbleRaise.Tick += delegate { if (BubbleShown) win.Raise(); return false; };
            bubble.Hide();
        }
        private TextLabel BubbleLabel(float pixels, string weight, float opacity)
        {
            TextLabel l = Label(pixels, weight);
            l.TextColor = new Color(0.92f, 0.92f, 0.96f, opacity);
            bubbleWords.Add(l);
            return l;
        }
        private static void Place(View v, int x, int y, int w, int h) { v.Position2D = new Position2D(x, y); v.Size2D = new Size2D(w, h); }

        /// <summary>A new song or a pause on the phone, or null: nothing plays there any more.</summary>
        public void ShowMusic(PhoneMusic.Song s, bool overApps)
        {
            MusicChanged();                                                  // the Control Center's tile
            if (s == null) { if (BubbleShown && bubbleShown != null && !bubbleShown.Alert) HideBubble(); return; }
            if (!overApps) return;
            ShowBubble(new Notice { Eyebrow = s.AppName, Title = s.Title, Text = s.Artist, Tint = s.Tint, Picture = PhoneMusic.CoverFor(s.Art), Song = s, Ms = s.Playing ? 5000 : 3000 });
        }

        public void ShowBubble(Notice b)
        {
            // The Control Center is open: an alert waits for it to close, the music is in it already
            bool busy = IsOpen || LiveShown || (BubbleShown && bubbleShown != null && bubbleShown.Alert);
            if (LiveAgain(b)) return;
            if (busy) { if (b.Alert && bubbleQueue.Count < 5) bubbleQueue.Enqueue(b); return; }
            try
            {
                BuildBubble();
                CapsuleOff();                                                  // (2.1) the Live Activities give their place
                if (b.Live != null) { ShowLive(b.Live); return; }
                if (b.Alert) { ShowCard(b); return; }
                bubbleShown = b;
                Color tint = Tinted(b.Tint);
#if !TIZEN6
                bubble.BoxShadow = new Shadow(70f, new Color(tint.R, tint.G, tint.B, 0.45f));
#endif
                int pictureW = 144, left = 26 + pictureW + 28;
                bubblePicture.Size2D = new Size2D(pictureW, 144);
                bubbleImage.Size2D = new Size2D(pictureW, 144);
                if (b.Picture.Length > 0)
                {
                    bubblePicture.BackgroundColor = new Color(0.17f, 0.17f, 0.18f, 1f);
                    bubbleIcon.Hide();
                    bubbleImage.ResourceUrl = b.Picture;
                    bubbleImage.Show();
                }
                else
                {
                    bubblePicture.BackgroundColor = tint;
                    bubbleIcon.ResourceUrl = IconFile(b.Icon);
                    bubbleIcon.Show();
                    bubbleImage.Hide();
                }
                wordsW = BubbleW - left - WordsEnd;
                Place(bubbleWords, left, 0, wordsW, BubbleH);
                bubbleEyebrow.Text = b.Eyebrow;
                bubbleEyebrow.TextColor = Lighter(tint);
                bubbleTitle.Text = b.Title;
                bubbleTitle.TextColor = new Color(1f, 1f, 1f, 1f);
                bubbleText.Text = b.Text;
                bool bar = b.Song != null, lines = !bar && b.Text.Length > 44;
                // With the bar: four lines from the top. Without: the words in the middle, the text on one line or two
                int y = bar ? 22 : b.Text.Length == 0 ? 48 : lines ? 22 : 38;
                Place(bubbleEyebrow, 0, y, wordsW, 34);
                Place(bubbleTitle, 0, y + 30, wordsW, 58);
                Place(bubbleText, 0, y + 84, wordsW, lines ? 76 : 42);
                bubbleText.MultiLine = lines;
                bubbleText.LineWrapMode = LineWrapMode.Word;
                bubbleText.VerticalAlignment = lines ? VerticalAlignment.Top : VerticalAlignment.Center;
                if (bar)
                {
                    trackW = wordsW - 72 - 80;
                    Place(bubblePos, 0, 150, 64, 30);
                    Place(bubbleTrack, 72, 161, trackW, 8);
                    Place(bubbleDur, wordsW - 72, 150, 72, 30);
                    bubbleDur.Text = b.Song.Dur > 0 ? Clock(b.Song.Dur) : "";
                    bubblePos.Show(); bubbleTrack.Show(); bubbleDur.Show();
                    BubbleProgress();
                }
                else { bubblePos.Hide(); bubbleTrack.Hide(); bubbleDur.Hide(); }
                RevealBubble(b.Ms);
            }
            catch (Exception ex) { Program.Note("bubble: " + ex.Message); }
        }

        /// <summary>An alert: its camera's picture on top when there is one, then its icon and its words. It slides in from the right.</summary>
        private void ShowCard(Notice b)
        {
            Animation old = bubbleAnim;
            bubbleAnim = null;
            if (old != null) old.Stop();
            bubble.Hide();                                                    // the music gives its place
            bubbleTick.Stop();
            bubbleShown = b;
            bool shot = b.Wide && b.Picture.Length > 0;
            int lines = b.Text.Length == 0 ? 0 : Math.Min(3, 1 + (b.Text.Length - 1) / 32), wordsH = 44 + (lines == 0 ? 0 : lines * 32 + 8), lineH = Math.Max(120, wordsH + 36), top = shot ? 14 + ShotH : 0;
            card.Size2D = new Size2D(CardW, top + lineH);
            card.Position2D = new Position2D(-42, 40);
            card.BackgroundColor = light ? new Color(0.965f, 0.965f, 0.973f, 0.98f) : new Color(0.18f, 0.18f, 0.196f, 0.98f);
            if (shot) { cardShot.ResourceUrl = b.Picture; cardShot.Show(); } else cardShot.Hide();
            Place(cardBadge, 22, top + (lineH - 76) / 2, 76, 76);
            cardBadge.BackgroundColor = Tinted(b.Tint);
            cardIcon.ResourceUrl = IconFile(b.Icon);
            int y = top + (lineH - wordsH) / 2;
            Place(cardTitle, 120, y, CardW - 120 - 30, 44);
            cardTitle.Text = b.Title;
            cardTitle.TextColor = TextColor;
            Place(cardText, 120, y + 42, CardW - 120 - 30, lines * 32 + 10);
            cardText.MultiLine = lines > 1;
            cardText.VerticalAlignment = lines > 1 ? VerticalAlignment.Top : VerticalAlignment.Center;
            cardText.Text = b.Text;
            cardText.TextColor = SubColor;

            if (!VoiceShown) { root.Opacity = 0f; dim.Opacity = 0f; }
            win.SetAcceptFocus(false);
            win.Show();
            card.Opacity = 0f;
            card.PositionX = 28f;
            card.Show();
            Animation a = new Animation(420);
            a.AnimateTo(card, "Opacity", 1f, 0, 240);
            a.AnimateTo(card, "PositionX", -42f, new AlphaFunction(AlphaFunction.BuiltinFunctions.EaseOut));
            bubbleAnim = a;
            a.Play();
            bubbleTimer.Stop();
            bubbleTimer.Interval = (uint)b.Ms;
            bubbleTimer.Start();
            bubbleRaise.Stop();
            bubbleRaise.Start();
        }

        /// <summary>Out of a small pill, as the Dynamic Island does.</summary>
        private void RevealBubble(int ms)
        {
            Animation old = bubbleAnim;
            bubbleAnim = null;
            if (old != null) old.Stop();
            bool shown = bubble.Visibility && bubble.Opacity > 0.5f;
            if (!VoiceShown) { root.Opacity = 0f; dim.Opacity = 0f; }
            win.SetAcceptFocus(false);
            win.Show();
            bubble.Show();
            if (!shown)
            {
                // The corner radius stays 58: on the small pill the screen rounds it to half its height
                bubble.Opacity = 0f;
                bubble.Size2D = new Size2D(MiniW, MiniH);
                bubbleWords.Opacity = 0f;
                bubblePicture.Opacity = 0f;
                bubbleImage.Opacity = 0f;
                Animation a = new Animation(520);
                a.AnimateTo(bubble, "Opacity", 1f, 0, 160);
                a.AnimateTo(bubble, "Size", new Size(BubbleW, BubbleH, 0), new AlphaFunction(AlphaFunction.BuiltinFunctions.EaseOutBack));
                a.AnimateTo(bubblePicture, "Opacity", 1f, 200, 520);
                a.AnimateTo(bubbleImage, "Opacity", 1f, 200, 520);
                a.AnimateTo(bubbleWords, "Opacity", 1f, 240, 520);
                bubbleAnim = a;
                a.Play();
            }
            else
            {
                // Its opening was cut short by this one: whole at once
                bubble.Opacity = 1f; bubble.Size2D = new Size2D(BubbleW, BubbleH);
                bubbleWords.Opacity = 1f; bubblePicture.Opacity = 1f; bubbleImage.Opacity = 1f;
            }
            bubbleTick.Stop();
            if (bubbleShown.Song != null) bubbleTick.Start();
            bubbleTimer.Stop();
            bubbleTimer.Interval = (uint)ms;
            bubbleTimer.Start();
            bubbleRaise.Stop();
            bubbleRaise.Start();
        }

        private void HideBubble()
        {
            if (!BubbleShown) return;
            bubbleTimer.Stop();
            bubbleTick.Stop();
            Animation a = new Animation(300);
            bubbleAnim = a;
            View shown = card.Visibility ? card : bubble;
            a.AnimateTo(shown, "Opacity", 0f);
            a.Finished += delegate
            {
                if (bubbleAnim != a) return;                                  // shown again meanwhile
                bubbleAnim = null;
                bubble.Hide();
                card.Hide();
                bubbleShown = null;
                bubbleImage.ResourceUrl = "";                                 // its picture leaves the memory
                cardShot.ResourceUrl = "";
                if (!IsOpen && !VoiceShown) win.Hide();
                if (!VoiceShown) win.SetAcceptFocus(true);
                NextBubble();
            };
            a.Play();
        }
        private void NextBubble() { if (!IsOpen && bubbleQueue.Count > 0) ShowBubble(bubbleQueue.Dequeue()); else if (!IsOpen) CapsuleOn(); }

        /// <summary>The Control Center opens: the bubble goes at once.</summary>
        private void BubbleOff()
        {
            LiveOff();
            CapsuleOff();
            if (!BubbleShown) return;
            bubbleTimer.Stop();
            bubbleTick.Stop();
            Animation old = bubbleAnim;
            bubbleAnim = null;
            if (old != null) old.Stop();
            bubble.Hide();
            card.Hide();
            bubbleShown = null;
            win.SetAcceptFocus(true);
        }

        private void BubbleProgress()
        {
            PhoneMusic.Song s = bubbleShown?.Song;
            if (s == null) return;
            long p = s.Pos + (s.Playing ? (long)((DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - s.At) * s.Speed) : 0);
            p = Math.Max(0, s.Dur > 0 ? Math.Min(p, s.Dur) : p);
            bubblePos.Text = Clock(p);
            bubbleFill.Size2D = new Size2D(s.Dur > 0 ? (int)(trackW * p / s.Dur) : 0, 8);
        }

        // ---------- the Control Center's tile: OK is play and pause, Left and Right another song ----------
        private Tile musicTile;
        private int AddMusic(int y)
        {
            PhoneMusic.Song s = PhoneMusic.Now;
            musicTile = null;
            if (s == null) return y;
            Tile t = musicTile = Add("row", s.Title, s.Playing ? "pause" : "play", 0, y, PanelWidth, 104, delegate { PhoneMusic.Song n = PhoneMusic.Now; return n == null ? "" : n.Artist.Length > 0 ? n.Artist : n.AppName; });
            t.Select = delegate { PhoneMusic.Command("playpause", 0); };
            t.Adjust = delegate (int way) { PhoneMusic.Command(way > 0 ? "next" : "prev", 0); };
            return y + 120;
        }
        private void MusicChanged()
        {
            if (!IsOpen || view != "main") return;
            PhoneMusic.Song s = PhoneMusic.Now;
            if (s != null && musicTile != null)
            {
                musicTile.Title.Text = s.Title;
                musicTile.Icon.ResourceUrl = IconFile(s.Playing ? "pause" : "play");
                Draw(musicTile, musicTile == focused);
                return;
            }
            if (s == null && musicTile == null) return;
            // It comes or goes: the other tiles keep their order, the same one stays selected
            int at = tiles.IndexOf(focused), row = 5;
            if (at >= row) at += s != null ? 1 : at == row ? 0 : -1;
            Render(at);
        }

        private static string Clock(long ms) { long s = Math.Max(0, ms / 1000); return (s / 60) + ":" + (s % 60).ToString("00", CultureInfo.InvariantCulture); }

        private static Color Tinted(string s)
        {
            if (s.Length == 7 && s[0] == '#' && int.TryParse(s.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int v))
                return new Color(((v >> 16) & 255) / 255f, ((v >> 8) & 255) / 255f, (v & 255) / 255f, 1f);
            return new Color(0.56f, 0.56f, 0.58f, 1f);
        }
        /// <summary>A colour close to black would not read on the bubble: lighter, as in bubble.js.</summary>
        private static Color Lighter(Color c) { return new Color(c.R * 0.55f + 0.45f, c.G * 0.55f + 0.45f, c.B * 0.55f + 0.45f, 1f); }
    }
}
