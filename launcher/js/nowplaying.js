/* ============================================================
   nowplaying.js: Phone Music (2.0). What plays on your phone, on the TV.

   APL Remote on the phone reads what plays there (Spotify, Apple Music, YouTube Music, any app) and says it to this
   screen over the home network. Here:
     - the bubble (bubble.js) opens for each new song and each pause, stays small for a moment, then goes;
     - the Control Center has a Now Playing tile, and behind it the buttons for the phone (controlcenter.js);
     - Settings > Remote and Devices > Phone Music turns it on, adds a phone and forgets one.
   Off until it is turned on there. Each phone has its own key, given once, by a QR code or a code of 4 digits.

   The link with the phone is held outside the page, by what stays there when an app is in front:
     Samsung   APL Overlay (overlay/PhoneMusic.cs), reached on this screen at ws://127.0.0.1:8770/ui with a secret this
               page makes at each start and hands to it when it launches it (overlay.js): no other page can use it
     LG        the launcher's service (webos/service/phonemusic.js), through luna
     Android   the app itself (PhoneMusic.kt), through its bridge (android.js)
   Each one gives the same messages: status, art, now, stop, code, paired; and takes cmd, pairing, forget.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL = global.APL || {}, sys = APL.sys;
    var ALONE = !!global.APL_ISLAND_PAGE;              // island.html (Android): the bubble over another app, nothing else
    var OPEN_MS = 6000, PAUSE_MS = 3000, MINI_MS = 20000, STALE_MS = 15 * 60000;
    var link = null, status = null, now = null, cover = { id: "", src: "" }, seen = "", nowAt = 0, listeners = [], panel = null;

    function t(s, v) { return APL.t ? APL.t(s, v) : s; }
    function changed() { listeners.forEach(function (fn) { try { fn(); } catch (e) {} }); }
    function on() { return !!(sys && sys.pref("phoneMusic")); }

    if (sys && sys.setDefault) {
        sys.setDefault("phoneMusic", false);           // Settings > Remote and Devices > Phone Music
        sys.setDefault("phoneMusicOver", true);        // its bubble over the apps too
    }

    /* ---------- what the phone says ---------- */
    function receive(m) {
        if (!m || typeof m !== "object") return;
        if (m.t === "status") gotStatus(m);
        else if (m.t === "art") {
            // Only a JPEG in base64 becomes a picture's address
            if (/^[0-9a-f]{6,40}$/.test(String(m.id)) && typeof m.jpg === "string" && m.jpg.length <= 400000 && /^\/9j\/[A-Za-z0-9+\/]+={0,2}$/.test(m.jpg)) {
                cover = { id: m.id, src: "data:image/jpeg;base64," + m.jpg };
                if (now && now.art === m.id) { bubble(false); changed(); }
            }
        }
        else if (m.t === "now" && m.now && typeof m.now === "object") play(m.now);
        else if (m.t === "stop") { now = null; seen = ""; if (APL.bubble) APL.bubble.hide("music"); changed(); }
        else if (m.t === "code") showCode(String(m.code || ""), text(m.phone, 60));
        else if (m.t === "paired") {
            if (panel) { panel.done = true; APL.alert.close(); }
            if (APL.toast) APL.toast(t("{phone} is paired with this screen", { phone: text(m.phone, 60) }));
        }
    }
    function text(v, n) { return typeof v === "string" ? v.slice(0, n) : ""; }
    function num(v) { v = +v; return v > 0 && v < 1e15 ? v : 0; }
    function play(m) {
        var was = now;
        now = { title: text(m.title, 200), artist: text(m.artist, 200), app: text(m.app, 100), appName: text(m.appName, 60), art: text(m.art, 40),
                color: text(m.color, 7), dur: num(m.dur), pos: num(m.pos), at: num(m.at), speed: num(m.speed) || 1, playing: m.playing === true };
        nowAt = Date.now();
        var key = now.app + "|" + now.title + "|" + now.artist;
        // A song that starts, or a pause: the bubble opens. Anything else (a jump in the song): it only follows
        if (key !== seen) { seen = key; bubble(true, OPEN_MS); }
        else if (!was || was.playing !== now.playing) bubble(true, PAUSE_MS);
        else bubble(false);
        changed();
    }
    function art() { return now && now.art && now.art === cover.id ? cover.src : ""; }
    function bubble(open, ms) {
        if (!APL.bubble || !now || global.APL_NP_NO_BUBBLE || (APL.ccOverlay && !ALONE)) return;
        var b = { key: "music", level: 1, ms: ms, mini: !ALONE && now.playing ? MINI_MS : 0, color: now.color, eyebrow: now.appName, title: now.title, text: now.artist,
                  picture: art(), icon: "music", bar: { pos: now.pos, dur: now.dur, at: now.at, playing: now.playing, speed: now.speed } };
        if (open) APL.bubble.show(b); else APL.bubble.update(b);
    }

    /* ---------- Settings > Remote and Devices > Phone Music ---------- */
    function gotStatus(m) {
        status = m;
        if (panel) drawPanel();
        if (APL.settings && APL.settings.reload) APL.settings.reload("phoneMusic");
        if (m.error && on()) {
            sys.setPref("phoneMusic", false);
            APL.toast(t("Phone Music could not start: another app uses its port on this screen."));
        }
    }
    function send(m) { if (link) link.send(m); }

    /* The panel that adds a phone: a QR code for the phone's camera, or the 4 digits APL Remote asks for once this
       screen is chosen in it. A key and a code only exist while it is open. */
    function addPhone() {
        var box = document.createElement("div"), pic = document.createElement("div"), url = document.createElement("div"), line = document.createElement("div");
        box.className = "aplalert__qr phone";
        url.className = "aplalert__qrurl";
        line.className = "phone__status";
        box.appendChild(pic); box.appendChild(url); box.appendChild(line);
        var mine = panel = { pic: pic, url: url, line: line, key: "", code: "", done: false };
        line.textContent = t("Starting…");
        APL.alert({ title: t("Add a Phone"),
                    message: t("Open APL Remote on your phone, on the same Wi-Fi as this screen. Scan this code with the phone's camera, or choose this screen in the app."),
                    node: box, buttons: [{ label: t("Close") }],
                    onClose: function () { if (panel === mine) panel = null; if (!mine.done) send({ t: "pairing", on: false }); } });
        send({ t: "pairing", on: true });
    }
    function drawPanel() {
        var p = status && status.pairing;
        if (!p) { if (panel.key && !panel.done) { panel.done = true; APL.alert.close(); } return; }     // its 5 minutes are over
        if (panel.key === p.key || panel.code) { panel.key = p.key; return; }
        panel.key = p.key;
        panel.pic.innerHTML = "";
        if (!status.host) { panel.line.textContent = t("Connect this screen to the network first."); return; }
        var qr = "aplremote://pair?h=" + status.host + "&p=" + status.port + "&k=" + p.key + "&n=" + encodeURIComponent(text(status.name, 60) || "TV");
        if (APL.qr) panel.pic.appendChild(APL.qr.canvas(qr, 360));
        panel.url.textContent = status.host + " · " + p.key;                    // for a phone without a camera: typed in the app
        panel.line.textContent = t("Waiting for your phone…");
    }
    function showCode(code, phone) {
        if (!panel) return;
        if (!/^[0-9]{4}$/.test(code)) { panel.code = ""; panel.key = ""; drawPanel(); return; }        // the phone gave up: the QR code again
        panel.code = code;
        var big = document.createElement("div");
        big.className = "phone__code";
        big.textContent = code.split("").join(" ");
        panel.pic.innerHTML = "";
        panel.pic.appendChild(big);
        panel.url.textContent = "";
        panel.line.textContent = phone ? t("Type this code in APL Remote on {phone}", { phone: phone }) : t("Type this code in APL Remote");
    }

    function forget(p) {
        APL.alert({ title: t("Forget “{name}”?", { name: p.name }), message: t("This phone can't show its music here any more, until it is added again."),
                    focus: 0, buttons: [{ label: t("Cancel") }, { label: t("Forget"), destructive: true, run: function () { send({ t: "forget", id: p.id }); } }] });
    }
    function lastSeen(p) {
        if (p.connected) return t("Connected");
        try { return p.at ? new Date(p.at).toLocaleDateString(APL.locale, { day: "numeric", month: "long" }) : ""; } catch (e) { return ""; }
    }
    /* The rows of the page, read when it opens and again when a phone comes or goes (settings.js, "dynamic") */
    function page(dynamic) {
        var p = dynamic(t("Phone Music"), rows, t("What plays on your phone (Spotify, Apple Music, YouTube Music, any app) at the top of the screen, and its buttons in the Control Center. With the APL Remote app, over your home network only."));
        p.id = "phoneMusic";
        return p;
    }
    function rows() {
        var out = [{ type: "toggle", label: t("Phone Music"), key: "phoneMusic", desc: t("Shows what plays on your phone, and gives the Control Center its buttons. Nothing leaves your home network, and nothing runs while this is off.") }];
        if (!on()) return Promise.resolve(out);
        out.push({ type: "action", label: t("Add a Phone"), icon: "phone", run: addPhone,
                   desc: t("Shows a code for APL Remote, the phone app. It works for 5 minutes at most, only while it is on screen.") });
        if (link && link.over && !link.over()) out.push({ type: "action", label: t("Allow Over Other Apps"), icon: "sliders", run: link.askOver, desc: t("A new song also shows for a few seconds over the app in front.") });
        else out.push({ type: "toggle", label: t("Show Over Apps"), key: "phoneMusicOver", desc: t("A new song also shows for a few seconds over the app in front.") });
        var phones = (status && status.phones) || [];
        if (phones.length) out.push({ type: "section", label: t("Phones") });
        phones.forEach(function (p) {
            p = { id: String(p.id), name: text(p.name, 60) || "?", at: num(p.at), connected: !!p.connected };
            out.push({ type: "info", label: p.name, get: function () { return lastSeen(p); }, run: function () { forget(p); }, desc: t("Press OK to forget this phone.") });
        });
        return Promise.resolve(out);
    }

    /* The Control Center (controlcenter.js): its tile while something plays, and what the tile opens */
    function subtitle() { return now ? now.artist || now.appName : ""; }
    function ccTile(open) {
        if (!APL.phoneMusic.playing()) return null;
        return { cls: "music", icon: now.playing ? "pause" : "play", title: now.title || t("Now Playing"), sub: subtitle, art: art, select: open };
    }
    var card = null, barTimer = 0;
    function drawCard() {
        var src = art(), pic;
        if (card.__src !== src || !card.firstChild) {
            card.__src = src;
            card.innerHTML = "";
            pic = document.createElement(src ? "img" : "div");
            if (src) { pic.alt = ""; pic.src = src; } else { pic.className = "cc__npart"; pic.innerHTML = APL.icon("music", 120, 1.4); }
            card.appendChild(pic);
            card.appendChild(document.createElement("b"));
            card.appendChild(document.createElement("span"));
            // The song's line, as in the Apple TV's Music: the time played on the left, what is left on the right
            pic = document.createElement("div");
            pic.className = "cc__npbar";
            pic.appendChild(document.createElement("em"));
            pic.appendChild(document.createElement("div")).appendChild(document.createElement("i"));
            pic.appendChild(document.createElement("em"));
            card.appendChild(pic);
        }
        card.children[1].textContent = now ? now.title : "";
        card.children[2].textContent = now ? now.artist : "";
        drawBar();
        clearInterval(barTimer);
        barTimer = setInterval(function () { if (document.body.contains(card) && !document.hidden && APL.controlCenter && APL.controlCenter.isOpen()) drawBar(); else clearInterval(barTimer); }, 1000);
    }
    function drawBar() {
        var bar = card.children[3], p = now && now.dur > 0 && APL.bubble ? APL.bubble.position(now) : -1;
        bar.style.visibility = p < 0 ? "hidden" : "";                       // the phone's app does not say how long it is
        if (p < 0) return;
        bar.children[0].textContent = APL.bubble.clock(p);
        bar.children[1].firstChild.style.transform = "scaleX(" + Math.round(1000 * p / now.dur) / 1000 + ")";
        bar.children[2].textContent = "-" + APL.bubble.clock(now.dur - p);
    }
    function ccItems() {
        function key(icon, title, what) { return { cls: "round", icon: icon, title: title, what: what, select: function () { APL.phoneMusic.command(what); } }; }
        card = document.createElement("div");
        card.className = "cc__np";
        var list = [{ cls: "head", title: t("Now Playing") }, { cls: "node", node: card },
                    key("prev", t("Previous Song"), "prev"), key("pause", t("Pause"), "playpause"), key("next", t("Next Song"), "next"),
                    { cls: "section", title: t("Phone Volume") },
                    key("volumeDown", t("Volume Down"), "vol-"), key("volumeUp", t("Volume Up"), "vol+")];
        ccUpdate(list);
        return list;
    }
    function ccUpdate(list) {
        if (!now) return;
        list.forEach(function (it) {
            if (it.cls === "music") { it.title = now.title || t("Now Playing"); it.icon = now.playing ? "pause" : "play"; }
            else if (it.what === "playpause") { it.icon = now.playing ? "pause" : "play"; it.title = now.playing ? t("Pause") : t("Play"); }
            else if (it.cls === "node") drawCard();
        });
    }

    /* ---------- Samsung: APL Overlay, over a WebSocket on this screen ----------
       It is told to start (overlay.js), then tried a few times, then no more: never a poll. Turned on by hand with an
       overlay from before this version, which does not answer: that is said, and it goes back off. */
    function samsung(address) {
        var secret = "", ws = null, tries = 0, timer = 0, asked = false, WAITS = [400, 900, 1500, 3000, 6000, 15000, 30000];
        var chars = "abcdefghijkmnpqrstuvwxyz23456789", bytes = [], i;
        try { bytes = global.crypto.getRandomValues(new Uint8Array(24)); } catch (e) {}
        for (i = 0; i < 24; i++) secret += chars.charAt((bytes[i] !== undefined ? bytes[i] : Math.floor(Math.random() * 256)) & 31);
        function tellOverlay() { if (APL.overlay && APL.overlay.refresh) APL.overlay.refresh(); }
        function close() { clearTimeout(timer); var w = ws; ws = null; if (w) try { w.close(); } catch (e) {} }
        function later() {
            clearTimeout(timer);
            if (!on() || document.hidden) return;
            if (tries < (asked ? 5 : WAITS.length)) { timer = setTimeout(connect, WAITS[tries++]); return; }
            if (!asked) return;                                      // again when the launcher comes back on screen
            asked = false;
            sys.setPref("phoneMusic", false);
            APL.toast(t("APL Overlay on this screen is too old for this. Run APL Launcher Setup again."));
        }
        function connect() {
            var w;
            if (tries === 2) tellOverlay();                          // it may have started again since: the secret, once more
            try { w = new global.WebSocket((address || "ws://127.0.0.1:8770/ui") + "?k=" + secret); } catch (e) { later(); return; }
            ws = w;
            w.onmessage = function (e) {
                if (ws !== w) return;
                var m;
                try { m = JSON.parse(e.data); } catch (x) { return; }
                asked = false; tries = 0;
                receive(m);
            };
            w.onclose = function () { if (ws !== w) return; ws = null; later(); };
            w.onerror = function () {};
        }
        function follow() { close(); tries = 0; later(); }
        sys.onPref("phoneMusic", function () { asked = on(); tellOverlay(); follow(); });
        ["phoneMusicOver", "dnd"].forEach(function (k) { sys.onPref(k, function () { if (on()) tellOverlay(); }); });
        document.addEventListener("visibilitychange", function () { if (document.hidden) close(); else follow(); });
        return {
            send: function (m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); },
            start: follow,
            extra: function () { return (on() ? "1" : "0") + "|" + (sys.pref("phoneMusicOver") && !sys.pref("dnd") ? "1" : "0") + "|" + (on() ? secret : ""); }
        };
    }

    /* ---------- LG: the launcher's service ----------
       It loses the phones' keys when the TV restarts (/tmp): this page keeps them, under a name that stays out of
       the settings copy (system.js COPY_SKIP). */
    function lg(P) {
        var KEPT = "apl.webos.phones", sub = null, SVC = "luna://com.knikt.apllauncher.service/phoneMusic";
        function kept() { try { return JSON.parse(global.localStorage.getItem(KEPT) || "[]"); } catch (e) { return []; } }
        function listen() {
            P.endSub(sub);
            sub = null;
            if (!on() || document.hidden) return;
            var q = { subscribe: true };
            // The Control Center over the apps only listens: the launcher's own page has the settings
            if (!P.ccOverlay) { q.on = true; q.over = !!sys.pref("phoneMusicOver") && !sys.pref("dnd"); q.phones = kept(); q.name = ("LG " + (P.model || "")).trim(); }
            sub = P.luna(SVC, q, function (m) {
                var e = m && m.event;
                if (!e) return;
                if (e.t === "keep") { try { global.localStorage.setItem(KEPT, JSON.stringify(e.phones || [])); } catch (x) {} return; }
                receive(e);
            });
        }
        if (!P.ccOverlay) {
            sys.onPref("phoneMusic", function () { if (!on()) P.service("phoneMusic", { on: false }).catch(function () {}); listen(); });
            ["phoneMusicOver", "dnd"].forEach(function (k) {
                sys.onPref(k, function () { if (on()) P.service("phoneMusic", { over: !!sys.pref("phoneMusicOver") && !sys.pref("dnd") }).catch(function () {}); });
            });
        }
        document.addEventListener("visibilitychange", listen);
        return { send: function (m) { P.service("phoneMusic", { msg: m }).catch(function () {}); }, start: listen };
    }

    /* A platform's own link (android.js): { send(m), start() }, and its messages come through receive() */
    function attach(l) { link = l; if (l.start) l.start(); }

    APL.phoneMusic = {
        attach: attach, receive: receive, on: on, page: page, addPhone: addPhone,
        ccTile: ccTile, ccItems: ccItems, ccUpdate: ccUpdate,
        /* Can this screen have it? Samsung: only with APL Overlay */
        available: function () { return !!link && (!link.needs || link.needs()); },
        command: function (action, pos) { send({ t: "cmd", "do": action, pos: pos || 0 }); },
        /* What plays, for the Control Center. A song paused for a quarter of an hour is over. */
        playing: function () { return now && (now.playing || Date.now() - nowAt < STALE_MS) ? now : null; },
        art: art,
        onChange: function (fn) { if (listeners.indexOf(fn) === -1) listeners.push(fn); },
        /* overlay.js: APL Overlay is there; and what it is told each time the launcher speaks to it */
        overlayReady: function () { if (link && link.start) link.start(); },
        overlayExtra: function () { return link && link.extra ? link.extra() : ""; }
    };
    if (sys && sys.onPref) sys.onPref("phoneMusic", function () {
        if (!on()) { status = null; receive({ t: "stop" }); }
        if (APL.settings && APL.settings.reload) APL.settings.reload("phoneMusic");
    });

    /* The PC preview: a pretend phone, or a real server (docs/phone-music.md) when the page is given its address */
    function preview() {
        if (global.APL_PHONE_MUSIC_URL) return samsung(global.APL_PHONE_MUSIC_URL);
        var songs = [["Midnight City", "M83", "#bf5af2"], ["Redbone", "Childish Gambino", "#ff9f0a"], ["Nightcall", "Kavinsky", "#ff375f"]], at = 0, playing = true;
        function say() {
            var x = songs[at % songs.length];
            receive({ t: "now", now: { title: x[0], artist: x[1] + " (preview)", app: "preview", appName: "Spotify", color: x[2], dur: 243000, pos: 42000, at: Date.now(), playing: playing } });
        }
        function state(key) { receive({ t: "status", on: on(), host: "192.168.1.20", port: 8770, name: "Preview", phones: [{ id: "demo", name: "iPhone (preview)", connected: true, at: Date.now() }], pairing: key ? { key: "previewpreview", left: 300000 } : null }); }
        function start() { if (on()) { state(false); setTimeout(function () { if (on()) say(); }, 1500); } }
        sys.onPref("phoneMusic", start);
        return { start: start, send: function (m) {
            if (m.t === "pairing") state(m.on);
            else if (m["do"] === "playpause") { playing = !playing; say(); }
            else if (m["do"] === "next" || m["do"] === "prev") { at += m["do"] === "next" ? 1 : songs.length - 1; playing = true; say(); }
        } };
    }

    if (ALONE || global.APLAndroid || !sys) return;                       // Android: android.js attaches itself
    var P = APL.platform;
    if (P && P.name === "webos") attach(lg(P));
    else if (sys.PREVIEW) attach(preview());
    else if (!P) { link = samsung(); link.needs = function () { return !!(APL.overlay && APL.overlay.isInstalled()); }; }
})(window);
