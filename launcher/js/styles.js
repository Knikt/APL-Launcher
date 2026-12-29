/* ============================================================
   styles.js - Styles (2.1): one choice changes the whole look.

   Settings > Appearance > Styles. The Home Screen shows behind a row of small
   previews, as when an iPhone's Home Screen is customized: moving along the
   row dresses the Home Screen, OK keeps it, Back puts back what was there.

   A style: { id, look, tint, glass, wall, saver, accent }
     look    icons: "default" | "dark" | "clear" | "tinted" (iconlook.js)
     tint    of tinted icons: "rrggbb", or "wall": taken from the wallpaper
     glass   color of the glass (glass.js): "", "icons" (that of the icons) or "rrggbb"
     wall    wallpaper (genart.js, waves.js), saver: screen saver, accent: what is on, in the Control Center
   Kept for the whole screen, as the wallpaper is: "style" (the one in use, with what was there before it)
   and "myStyles" (three of one's own).

   With Supporter. Everybody may look; the question comes on OK. When Supporter
   ends, icons, glass and accent are the first ones again, the wallpaper and the
   screen saver stay (a drawn one gives way to a free gradient), and the choice
   is kept for the day it comes back.

   New Style Every Day (2.1.1, asked for on Reddit): "styleDaily". The day of the calendar says which one, so every
   TV of an account wears the same (homesync.js), and the day it was put on stays with the style ("day"): one chosen
   by hand is kept until tomorrow.

   Trying a style writes nothing: its wallpaper and screen saver are answers of
   sys.pref() for a while (sys.tryPrefs), gone with the page.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    if (APL.ccOverlay || !APL.iconLook) return;
    var MINE = 3;
    var T = function (s, o) { return APL.t(s, o); };
    var READY = [
        { id: "default",  name: "Default", look: "default" },
        { id: "midnight", name: "Midnight", look: "dark",   tint: "", glass: "",       wall: "drawn:midnight", saver: "clock",  accent: "5e5ce6" },
        { id: "opensky",  name: "Open Sky", look: "clear",  tint: "", glass: "",       wall: "sky",            saver: "sky",    accent: "0a84ff" },
        { id: "silk",     name: "Silk",     look: "clear",  tint: "", glass: "",       wall: "drawn:silk",     saver: "aerial", accent: "a550dc" },
        { id: "ember",    name: "Ember",    look: "tinted", tint: "ff9f0a", glass: "icons", wall: "drawn:ember",    saver: "clock",  accent: "f58a07" },
        { id: "lagoon",   name: "Lagoon",   look: "tinted", tint: "64d2ff", glass: "icons", wall: "drawn:lagoon",   saver: "aerial", accent: "12a5a5" },
        { id: "forest",   name: "Forest",   look: "tinted", tint: "8fdc8a", glass: "icons", wall: "pic:forest",     saver: "aerial", accent: "2fb350" },
        { id: "orchid",   name: "Orchid",   look: "tinted", tint: "ff8ad0", glass: "icons", wall: "drawn:orchid",   saver: "clock",  accent: "f0386b" },
        { id: "graphite", name: "Graphite", look: "tinted", tint: "e5e5ea", glass: "",      wall: "drawn:graphite", saver: "dark",   accent: "8e8e93" }
    ];
    var LOOKS = [["default", "Default"], ["dark", "Dark"], ["clear", "Clear Glass"], ["tinted", "Tinted"]];
    var TINTS = ["ff9f0a", "ff6b5e", "ff8ad0", "bf8cff", "8fa8ff", "64d2ff", "5ee0c8", "8fdc8a", "ffd84a", "e5e5ea"];
    var ACCENTS = ["0a84ff", "5e5ce6", "a550dc", "f0386b", "e5352b", "f58a07", "2fb350", "12a5a5", "8e8e93"];
    var SAVERS = [["aerial", "Aerial (Apple videos)", "photo"], ["photos", "My Photos", "photo"], ["sky", "Living Sky", "cloud"], ["art", "App artwork", "apps"], ["clock", "Large Clock", "clock"], ["dark", "Clock on black", "moon"]];
    if (global.APL_STORE) {                                        // no Aerial videos in a store's package
        SAVERS.shift();
        READY.forEach(function (s) { if (s.saver === "aerial") s.saver = "sky"; });
    }

    function el(cls, text) { var e = document.createElement("div"); e.className = cls; if (text) e.textContent = text; return e; }
    function copy(s, k, v) { var o = {}; Object.keys(s).forEach(function (n) { o[n] = s[n]; }); if (k) o[k] = v; return o; }
    function supporter() { return !!(APL.account && APL.account.supporter()); }
    function hex(v) { return /^[0-9a-f]{6}$/i.test(String(v || "")) ? String(v).toLowerCase() : ""; }
    /* What was kept, read again as if it came from outside (an imported settings file) */
    function clean(s) {
        if (!s || typeof s !== "object") return null;
        var look = LOOKS.some(function (l) { return l[0] === s.look; }) ? s.look : "default";
        return { id: String(s.id || "").slice(0, 24), name: String(s.name || "").slice(0, 24), look: look, tint: s.tint === "wall" ? "wall" : hex(s.tint) || "64d2ff",
                 glass: s.glass === "icons" ? "icons" : hex(s.glass), wall: String(s.wall || "").slice(0, 80), saver: String(s.saver || "").slice(0, 16), accent: hex(s.accent), before: s.before };
    }
    function kept() { return clean(sys.pref("style")); }
    function mine() { var l = sys.pref("myStyles"); return (Array.isArray(l) ? l : []).map(clean).filter(function (s) { return s && /^my\d+$/.test(s.id); }).slice(0, MINE); }
    function ready(id) { return READY.filter(function (s) { return s.id === id; })[0]; }
    function nameOf(s) { var r = ready(s.id); return r ? T(r.name) : s.name || T("My Style"); }

    /* ---------- the look, put on ---------- */
    var trying = null, accentNow = "", colours = {};
    function put(s) {
        s = s || { look: "default" };
        if (s.look === "clear") wallColour(function (c) { if (same(current(), s)) APL.iconLook.paler(c.pale); });
        if (s.look === "tinted" && s.tint === "wall") { wallColour(function (c) { if (same(current(), s)) dress(s, c.tint); }); return; }
        dress(s, s.tint);
    }
    function current() { return trying || (supporter() ? kept() : null); }
    function same(a, b) { return !!a && !!b && a.look === b.look && a.tint === b.tint && a.glass === b.glass && a.wall === b.wall; }
    function dress(s, tint) {
        APL.iconLook.set(s.look, tint);
        if (APL.glass && APL.glass.tint) APL.glass.tint(s.glass === "icons" ? (s.look === "tinted" ? tint : "") : s.glass || "");
        accentNow = s.accent && s.look ? s.accent : "";
        if (accentNow) document.documentElement.style.setProperty("--accent", "#" + accentNow);
        else document.documentElement.style.removeProperty("--accent");
    }
    function apply() { put(current()); }

    function hueOf(c) {
        var d, h = [], i, q, best = 0, all = 0, col = APL.iconLook.colour, v, l = [];
        try { d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; } catch (e) { return PLAIN; }
        for (i = 0; i < 18; i++) h.push(0);
        for (i = 0; i < d.length; i += 4) {
            q = col.hsl(d[i], d[i + 1], d[i + 2]);
            v = (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])) / 255;
            h[Math.floor(q[0] / 20) % 18] += v * v; all += v;
            l.push(col.luma(d[i], d[i + 1], d[i + 2]));
        }
        for (i = 1; i < 18; i++) if (h[i] > h[best]) best = i;
        l.sort(function (a, b) { return b - a; });
        v = l[Math.floor(l.length * 0.2)] / 255;                       // a fifth of it is at least this light
        return { tint: all / l.length < 0.05 ? "e5e5ea" : col.hex(col.rgb(best * 20 + 10, 0.86, 0.68)), pale: Math.max(0, Math.min(1, (v - 0.62) / 0.14)) };
    }
    /* The same, small enough to be read back in no time */
    function tiny(img) {
        var c = APL.iconLook.canvas(48, 27);
        c.getContext("2d", { willReadFrequently: true }).drawImage(img, 0, 0, 48, 27);
        return c;
    }
    var PLAIN = { tint: "e5e5ea", pale: 0 };
    /* The color of the wallpaper: its strongest hue, as a tint that reads on dark, one in eighteen so that a sky that
       changes with the hour doesn't have every tile drawn again each time */
    function wallColour(then) {
        var w = sys.pref("shelfArt") === "wall" && APL.wallpapers ? APL.wallpapers.current() : null, key = w && (w.url || (w.stops || []).join("|"));
        if (!key) { then(PLAIN); return; }
        if (colours[key]) { then(colours[key]); return; }
        var c = APL.iconLook.canvas(48, 27), x = c.getContext("2d", { willReadFrequently: true });
        function done() { colours[key] = hueOf(c); then(colours[key]); }
        if (!w.url) { fillStops(x, w.stops, 48, 27); done(); return; }
        APL.genArt.loadPicture(w.url).then(function (img) { if (img) x.drawImage(img, 0, 0, 48, 27); done(); }, function () { then(PLAIN); });
    }
    function fillStops(x, stops, w, h) {
        var g = x.createLinearGradient(0, 0, 0, h);
        stops.forEach(function (s, i) { g.addColorStop(stops.length > 1 ? i / (stops.length - 1) : 0, s); });
        x.fillStyle = g;
        x.fillRect(0, 0, w, h);
    }

    /* ---------- trying and keeping ---------- */
    function prefsOf(s) {
        var b;
        if (s.id === "default") { b = (sys.pref("style") || {}).before; return b && typeof b === "object" && !changedSince() ? pick(b) : null; }
        var o = { wallChange: "off" };
        if (s.wall) { o.shelfArt = "wall"; o.shelfWall = s.wall; if (s.wall === "photos") o.wallChange = sys.pref("wallChange"); }
        if (s.saver) o.screensaverStyle = s.saver;
        return o;
    }
    var FOUR = ["shelfArt", "shelfWall", "wallChange", "screensaverStyle"];
    function pick(b) { var o = {}; FOUR.forEach(function (k) { if (typeof b[k] === "string") o[k] = b[k]; }); return o; }
    /* Another wallpaper was chosen by hand since: it is the person's own, it stays */
    function changedSince() { var k = sys.pref("style"); return !k || stored("shelfArt") !== "wall" || stored("shelfWall") !== k.wall; }
    function wallKey() { return sys.pref("shelfArt") + "|" + sys.pref("shelfWall"); }

    function tryOn(s) {
        var was = wallKey();
        sys.tryPrefs(null);
        trying = null;
        var p = s && prefsOf(s);
        if (s) { trying = clean(s); sys.tryPrefs(p); }
        apply();
        walled();
        if (wallKey() !== was && APL.repaintWall) APL.repaintWall();
    }
    function walled() { document.body.classList.toggle("styles-wall", isOpen && sys.pref("shelfArt") === "wall"); }
    /* alone: nobody chose it, it is the day's. Answers false when the wallpaper could not be drawn yet */
    function keep(s, alone) {
        var p, before, k, was = wallKey();
        sys.tryPrefs(null);
        trying = null;
        k = sys.pref("style");
        before = k && k.before && !changedSince() ? pick(k.before) : FOUR.reduce(function (o, n) { o[n] = sys.pref(n); return o; }, {});
        p = prefsOf(s);
        Object.keys(p || {}).forEach(function (n) { sys.setPref(n, p[n]); });
        if (s.id === "default") sys.setPref("style", null);
        else { k = clean(s); k.before = before; k.day = today(); sys.setPref("style", k); }
        if (s.wall === "sky" && APL.sky && (!alone || (APL.weather && APL.weather.place()))) APL.sky.chosen();       // without a city it asks for one: not on its own
        apply();
        return wallKey() === was || !APL.repaintWall || APL.repaintWall();
    }

    /* ---------- a new one every day ---------- */
    var soon = 0;
    function today() { var d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000); }      // by the clock on the wall
    /* Ours and one's own, but not one whose photos are gone */
    function turns() {
        var photos = APL.photos ? APL.photos.list() : [];
        return READY.slice(1).concat(mine()).filter(function (s) {
            return s.wall === "photos" ? photos.length : !/^user:/.test(s.wall) || photos.some(function (p) { return "user:" + p.id === s.wall; });
        });
    }
    function ofToday() {
        var l = turns(), i = today() % l.length, k = sys.pref("style");
        return l[k && l[i].id === k.id ? (i + 1) % l.length : i];              // the one chosen by hand yesterday: the next
    }
    function due() {
        var k = sys.pref("style"), d = today();
        return !!sys.pref("styleDaily") && supporter() && d > 20800 && (!k || k.day !== d);       // 20800: December 2026, a TV whose clock is not set yet
    }
    /* Not under somebody's thumb: on a Home Screen left alone for a few seconds, or under the screen saver */
    function daily() {
        global.clearTimeout(soon);
        if (document.hidden || isOpen || !due()) return;
        if (!(APL.screensaver && APL.screensaver.isActive()) && !(APL.eco && APL.eco.calm())) { soon = global.setTimeout(daily, 5000); return; }
        if (!keep(ofToday(), true) && APL.wallChange) APL.wallChange.repaint();       // something covers it: drawn when it goes
    }
    /* The switch of Settings */
    function everyDay(on) {
        var k = sys.pref("style");
        sys.setPref("styleDaily", on);
        if (!on) return;
        if (k) { k.day = today(); sys.setPref("style", k); return; }           // the one in use has its day
        keep(ofToday(), true);
        if (APL.restyleArt) APL.restyleArt();                                  // Settings covers the Home Screen
    }

    /* ---------- the small previews ---------- */
    var PW = 270, PH = 152, S = 1.5, samples = null, wallPics = {};
    function sampleApps() {
        if (samples) return samples;
        samples = [];
        [].forEach.call(document.querySelectorAll(".home .tile__card"), function (c) { var a = c.__app; if (a && samples.length < 12 && !a.tileHtml && (a.tile || a.icon)) samples.push(a); });
        return samples;
    }
    function round(x, l, t, w, h, r) {
        x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath();
    }
    function cover(x, img, w, h) {
        var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.max(w / iw, h / ih);
        x.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
    }
    /* A wallpaper, small: a canvas, the same one for every card that shows it */
    function wallPic(id, then) {
        if (wallPics[id]) { then(wallPics[id]); return; }
        var c = APL.iconLook.canvas(PW, PH), x = c.getContext("2d"), w = null, art;
        function done(img) { if (img) cover(x, img, PW, PH); wallPics[id] = c; then(c); }
        fillStops(x, ["#2b2d38", "#0b0c12"], PW, PH);
        if (APL.waves && APL.waves.has(id)) { APL.waves.paint(x, PW, PH, id); done(); return; }
        if (id === "sky" && APL.sky) w = APL.sky.wall();
        else if (/^user:/.test(id) || id === "photos") {
            art = id === "photos" ? APL.wallChange.photo() : id.slice(5);
            if (!art || !APL.photos) { done(); return; }
            APL.photos.get(art).then(function (r) {
                if (!r) { done(); return; }
                var u = global.URL.createObjectURL(r.thumb || r.blob);
                APL.genArt.loadPicture(u).then(function (img) { done(img); global.URL.revokeObjectURL(u); }, function () { done(); });
            }, function () { done(); });
            return;
        } else if (id === "app") {                                    // no wallpaper: the first app's own background
            art = document.querySelector(".home .tile__card");
            art = art && art.__app && art.__app.bg;
            w = art ? { url: art } : null;
        } else APL.wallpapers.list().forEach(function (o) { if (o.id === id) w = o; });
        if (w && w.stops) { fillStops(x, w.stops, PW, PH); done(); return; }
        if (w && w.url && !w.video) { APL.genArt.loadPicture(w.url).then(done, function () { done(); }); return; }
        if (w && w.video) { fillStops(x, ["#6d8fb8", "#c79a78", "#2a2430"], PW, PH); c.video = true; }
        done();
    }
    function wallOf(s) {
        if (s.wall) return s.wall;
        var p = prefsOf(ready("default")) || {};
        return (p.shelfArt || stored("shelfArt")) === "wall" ? p.shelfWall || stored("shelfWall") : "app";
    }
    function stored(k) { return sys.prefKept(k); }
    /* The Home Screen in a style: its wallpaper, the dock and three rows of the first apps */
    function drawCard(c, s, then) {
        var x = c.getContext("2d");
        c.width = PW * S; c.height = PH * S;
        wallPic(wallOf(s), function (w) {
            var c1 = w.video ? PLAIN : w.hue || (w.hue = hueOf(tiny(w))), tint = s.look === "tinted" ? s.tint === "wall" ? c1.tint : s.tint : "";
            function go(t) {
                x.setTransform(S, 0, 0, S, 0, 0);
                x.drawImage(w, 0, 0, PW, PH);
                x.fillStyle = "rgba(0, 0, 0, 0.12)";
                x.fillRect(0, 0, PW, PH);
                round(x, 9, 12, PW - 18, 46, 13);
                var g = hex(s.glass) || (s.glass === "icons" && t) || "";
                x.fillStyle = g ? "rgba(" + APL.iconLook.colour.of(g).map(function (v) { return Math.round(v * 0.62); }).join(",") + ", 0.52)" : "rgba(255, 255, 255, 0.24)";
                x.fill();
                x.lineWidth = 0.7; x.strokeStyle = "rgba(255, 255, 255, 0.3)"; x.stroke();
                next(0, t);
            }
            function next(i, t) {
                var a = sampleApps()[i];
                if (!a || i >= 12) { then(); return; }
                APL.iconLook.mini(a, s.look, t, 160, 96).then(function (m) {
                    var l = 17 + (i % 4) * 61.6, y = i < 4 ? 19.5 : i < 8 ? 69 : 110;
                    x.save();
                    round(x, l, y, 51, 31, 5.5);
                    x.clip();
                    if (!m || !m.full) { ground(x, s.look, t, l, y, 51, 31, c1.pale); }
                    if (m) x.drawImage(m.c, l, y, 51, 31);
                    x.restore();
                    if (m && !m.full) { round(x, l + 0.3, y + 0.3, 50.4, 30.4, 5.3); x.lineWidth = 0.6; x.strokeStyle = "rgba(255, 255, 255, " + (s.look === "clear" ? 0.38 : 0.14) + ")"; x.stroke(); }
                    if (i % 4 === 3) global.setTimeout(function () { next(i + 1, t); }, 0); else next(i + 1, t);
                });
            }
            go(tint);
        });
    }
    function ground(x, look, tint, l, t, w, h, pale) {
        var m = APL.iconLook.ground(look, tint || "e5e5ea", pale).match(/(#[0-9a-f]{6}|rgba\([^)]*\))/gi) || ["#333336", "#161618"], g = x.createLinearGradient(0, t, 0, t + h);
        g.addColorStop(0, m[0]); g.addColorStop(1, m[1] || m[0]);
        x.fillStyle = g;
        x.fillRect(l, t, w, h);
    }

    /* ---------- the page ---------- */
    var root = null, titleEl, noteEl, viewEl, rowEl, nav, level = null, levels = [], timer = 0, drawing = 0, back = null;

    function build() {
        root = el("stylep tglass");
        var head = el("stylep__head");
        titleEl = el("stylep__title"); noteEl = el("stylep__note");
        head.appendChild(titleEl); head.appendChild(noteEl);
        viewEl = el("stylep__view"); rowEl = el("stylep__row");
        viewEl.appendChild(rowEl);
        root.appendChild(head); root.appendChild(viewEl);
        document.body.appendChild(root);
        nav = new APL.Nav({
            onFocus: focused,
            onSelect: function (i) { var c = level.cards[i]; if (c && c.run) c.run(c, i); },
            onLongPress: function (i, e) { var c = level.cards[i]; if (c && c.hold) c.hold(e, c); },
            canHold: function (i) { var c = level.cards[i]; return !!(c && c.hold); },
            onBack: function () { level.back(); }
        });
    }
    /* A row of cards: { title, cards: [{ name, note, style, disc, icon, on, run, hold, seen }], at, back } */
    function show(l) {
        var at = l.at || 0;                                         // nav.setTiles focuses a card of its own first
        level = l;
        titleEl.textContent = l.title;
        rowEl.textContent = "";
        rowEl.className = "stylep__row" + (l.discs ? " is-discs" : "");
        drawing++;
        var turn = drawing, todo = [], tiles = l.cards.map(function (c) {
            var card = el("stcard" + (c.on ? " is-on" : "") + (c.dim ? " is-dim" : "") + (c.disc !== undefined ? " stcard--disc" : "")), pic = el("stcard__pic");
            if (c.img) pic.style.background = "url('" + c.img + "') center / cover no-repeat";
            else if (c.style || c.wall) { var cv = document.createElement("canvas"); pic.appendChild(cv); todo.push([cv, c]); }
            else if (c.disc !== undefined) { if (c.disc) pic.style.background = "#" + c.disc; else { pic.classList.add("is-none"); if (c.icon) pic.innerHTML = APL.icon(c.icon, 44, 1.8); } if (c.disc === "wall") { pic.style.background = "conic-gradient(#ff6b5e, #ffd84a, #8fdc8a, #64d2ff, #bf8cff, #ff8ad0, #ff6b5e)"; } }
            else {
                pic.classList.add("is-icon");
                if (c.dot) { var dot = el("stcard__dot"); dot.style.background = "#" + c.dot; pic.appendChild(dot); }
                else pic.innerHTML = APL.icon(c.icon || "sparkle", 58, 1.6);
                if (c.value) pic.appendChild(el("stcard__value", c.value));
            }
            card.appendChild(pic);
            if (c.on) { var k = el("stcard__check"); k.innerHTML = APL.icon("check", 24, 2.8); pic.appendChild(k); }
            card.appendChild(el("stcard__name", c.name));
            rowEl.appendChild(card);
            return card;
        });
        nav.setTiles(tiles, true);
        nav.focus(Math.max(0, Math.min(at, tiles.length - 1)));
        // the previews, those near the one in focus first, one after the other
        var from = nav.index;
        todo = todo.map(function (t, i) { return { t: t, far: Math.abs(i - from) }; }).sort(function (a, b) { return a.far - b.far; }).map(function (o) { return o.t; });
        (function next() {
            if (turn !== drawing || !todo.length) return;
            var j = todo.shift(), c = j[1];
            function done() { j[0].className = "is-in"; global.setTimeout(next, 10); }
            if (c.wall) wallPic(c.wall, function (w) { j[0].width = PW * S; j[0].height = PH * S; j[0].getContext("2d").drawImage(w, 0, 0, PW * S, PH * S); done(); });
            else drawCard(j[0], c.style, done);
        })();
    }
    function focused(i, tile) {
        var c = level && level.cards[i];
        if (!c) return;
        level.at = i;
        noteEl.textContent = c.note || "";
        var card = tile || rowEl.children[i], room = viewEl.clientWidth, x = card.offsetLeft - (room - card.offsetWidth) / 2;
        x = Math.max(0, Math.min(x, rowEl.scrollWidth - room));
        rowEl.style.transform = "translate3d(" + -Math.round(x) + "px, 0, 0)";
        global.clearTimeout(timer);
        if (c.seen !== undefined || c.style) timer = global.setTimeout(function () { tryOn(c.style || c.seen); }, 240);
    }

    var BITS = { look: function (s) { return { dark: T("Dark Icons"), clear: T("Clear Icons"), tinted: T("Tinted Icons") }[s.look] || T("Default Icons"); } };
    function wallName(id) {
        var n = "";
        if (APL.waves && APL.waves.has(id)) return APL.waves.entry(id).name;
        if (/^user:/.test(id)) return T("My Photos");
        APL.wallpapers.list().forEach(function (w) { if (w.id === id) n = w.name; });
        return n || T("Wallpaper");
    }
    function saverName(id) { var n = ""; SAVERS.forEach(function (s) { if (s[0] === id) n = T(s[1]); }); return n; }
    function noteOf(s) {
        if (s.id === "default") return T("The apps' own artwork, and your own wallpaper");
        var colon = APL.lang === "fr" ? " : " : ": ";
        return [BITS.look(s), T("Wallpaper") + colon + wallName(s.wall), T("Screen Saver") + colon + saverName(s.saver)].join("  ·  ");
    }

    /* The row of styles: ours, one's own, and what makes more */
    function styles(at) {
        var on = (supporter() && kept() || { id: "default" }).id, own = mine(), list = [], first = 0;
        READY.concat(own).forEach(function (s, i) {
            if (s.id === on) first = i;
            list.push({ name: nameOf(s), note: noteOf(s), style: s, on: s.id === on, run: choose, hold: /^my/.test(s.id) ? manage : null });
        });
        if (own.length < MINE) list.push({ name: own.length ? T("New Style") : T("My Style"), icon: "plus", note: T("Icons, glass, wallpaper, screen saver: each part as you like it. Three are kept."), seen: null, run: function () { edit(null); } });
        if (APL.iconPack) list = list.concat(APL.iconPack.cards(function () { styles(); }));
        show({ title: T("Styles"), cards: list, at: at === undefined ? first : at, back: function () { close(); } });
    }
    function choose(c) {
        var s = c.style;
        global.clearTimeout(timer);
        tryOn(s);
        if (s.id === "default") { sys.setPref("styleDaily", false); keep(s); close(true); return; }
        APL.account.need(T("Styles"), function () { keep(s); close(true); }, function () { if (supporter()) { keep(s); close(true); } });
    }
    function manage(anchor, c) {
        APL.contextMenu.open(anchor, [
            { label: T("Edit"), icon: "sliders", run: function () { edit(c.style); } },
            { label: T("Rename"), icon: "pencil", run: function () {
                APL.appStyle.ask({ title: T("Name of This Style"), value: nameOf(c.style), max: 24 }, function (v) {
                    if (v) save(copy(c.style, "name", v), true);
                    styles(level.at);
                });
            } },
            { label: T("Delete"), icon: "trash", destructive: true, run: function () {
                var id = c.style.id, k = sys.pref("style");
                sys.setPref("myStyles", mine().filter(function (s) { return s.id !== id; }));
                if (k && k.id === id) keep(ready("default"));
                styles(level.at);
            } }
        ]);
    }
    /* Into My Styles, under its own id */
    function save(s, nameOnly) {
        var l = mine(), i, at = -1, k = sys.pref("style");
        for (i = 0; i < l.length; i++) if (l[i].id === s.id) at = i;
        s = clean(s);
        delete s.before;
        if (at === -1) l.push(s); else l[at] = s;
        sys.setPref("myStyles", l.slice(0, MINE));
        if (nameOnly && k && k.id === s.id) { k.name = s.name; sys.setPref("style", k); }
    }

    /* ---------- My Style: the parts, then the choices of one part ---------- */
    function edit(s) {
        var now = kept(), from = s || (now && supporter() ? now : READY[2]), l = mine(), n = 1, stylesAt = level.at;
        while (l.some(function (x) { return x.id === "my" + n; })) n++;
        var d = clean(from);
        if (!s) { d.id = "my" + n; d.name = T("My Style") + (n > 1 ? " " + n : ""); }
        parts(0);

        function parts(at) {
            tryOn(d);
            var list = [{ name: T("Icons"), icon: "apps", value: T(LOOKS.filter(function (o) { return o[0] === d.look; })[0][1]), run: function () { icons(); } }];
            if (d.look === "tinted") list.push({ name: T("Icon Color"), icon: "drop", value: d.tint === "wall" ? T("From the Wallpaper") : "", dot: hex(d.tint), run: function () { colour("tint"); } });
            list.push({ name: T("Glass"), icon: "bulb", value: d.glass === "icons" ? T("As the Icons") : d.glass ? "" : T("No Color"), dot: hex(d.glass), run: function () { colour("glass"); } },
                      { name: T("Wallpaper"), icon: "photo", value: wallName(d.wall), run: walls },
                      { name: T("Screen Saver"), icon: "moon", value: saverName(d.saver), run: savers },
                      { name: T("Accent Color"), icon: "sliders", value: "", dot: d.accent, run: function () { colour("accent"); } },
                      { name: T("Save"), icon: "check", run: done });
            list.forEach(function (c) { c.note = c.name === T("Accent Color") ? T("What is on, in the Control Center") : c.name === T("Glass") ? T("The color of the dock and of the Control Center") : ""; });
            show({ title: d.name, cards: list, at: at, back: function () { tryOn(null); styles(stylesAt); } });
        }
        function part(title, key, cards, discs) {
            var here = level.at, was = d[key];
            cards.forEach(function (c) {
                c.on = c.v === was;
                c.seen = copy(d, key, c.v);
                c.run = function () { global.clearTimeout(timer); d[key] = c.v; parts(here); };
            });
            show({ title: title, cards: cards, discs: discs, at: Math.max(0, cards.map(function (c) { return c.on; }).indexOf(true)), back: function () { global.clearTimeout(timer); parts(here); } });
        }
        function icons() { part(T("Icons"), "look", LOOKS.map(function (o) { return { name: T(o[1]), v: o[0], style: copy(d, "look", o[0]) }; })); }
        function walls() {
            var l = APL.wallpapers.list(), have = {};
            l = (APL.waves ? APL.waves.list() : []).concat(l).filter(function (w) { if (have[w.id]) return false; have[w.id] = 1; return w.id !== "photos" || (APL.photos && APL.photos.list().length); });
            part(T("Wallpaper"), "wall", l.map(function (w) { return { name: w.name, v: w.id, wall: w.id }; }));
        }
        function savers() {
            part(T("Screen Saver"), "saver", SAVERS.filter(function (o) { return o[0] !== "photos" || (APL.photos && APL.photos.list().length); }).map(function (o) { return { name: T(o[1]), v: o[0], icon: o[2] }; }));
        }
        function colour(key) {
            var list = (key === "accent" ? ACCENTS : TINTS).map(function (c) { return { name: "", v: c, disc: c }; });
            if (key === "tint") list.unshift({ name: T("From the Wallpaper"), v: "wall", disc: "wall" });
            if (key === "glass") list.unshift({ name: T("No Color"), v: "", disc: "", icon: "minus" }, { name: T("As the Icons"), v: "icons", disc: "", icon: "apps" });
            part(key === "accent" ? T("Accent Color") : key === "tint" ? T("Icon Color") : T("Glass"), key, list, true);
        }
        function done() {
            function ok() { save(d); keep(d); close(true); }
            APL.account.need(T("Styles"), ok, function () { if (supporter()) ok(); });
        }
    }

    /* ---------- in and out ---------- */
    var isOpen = false;
    function open(then) {
        if (isOpen) return;
        if (!root) build();
        isOpen = true;
        back = then || null;
        samples = null; wallPics = {};
        if (APL.homeAside) APL.homeAside(true);
        document.body.classList.add("has-styles");
        walled();
        APL.pushNav(nav);
        styles();
        void root.offsetWidth;
        root.classList.add("is-open");
        if (APL.glassAfter) APL.glassAfter(root);
    }
    /* kept: the style chosen stays, and Settings with it */
    function close(done) {
        if (!isOpen) return;
        global.clearTimeout(timer);
        drawing++;
        if (!done) tryOn(null);              // while it is open: the wallpaper of before is drawn even under cards (repaintWall)
        isOpen = false;
        root.classList.remove("is-open");
        document.body.classList.remove("has-styles", "styles-wall");
        APL.popNav(nav);
        if (APL.homeAside) APL.homeAside(false);
        if (APL.glass) APL.glass.paint();
        if (back) back();
        global.setTimeout(function () { if (!isOpen) { rowEl.textContent = ""; wallPics = {}; } }, 400);
    }

    /* The row of Settings > Appearance */
    function value() { var k = kept(); return !supporter() ? T("Supporter") : k ? nameOf(k) : T("Default"); }

    /* Under it: another style each day */
    function dailyRow() {
        return { type: "pick", label: T("New Style Every Day"), options: [[false, T("Off")], [true, T("On")]],
            get: function () { return supporter() && !!sys.pref("styleDaily"); },
            shown: function () { return !supporter() ? T("Supporter") : sys.pref("styleDaily") ? T("On") : T("Off"); },
            set: function (v, done) {
                function end() { done(); APL.settings.refresh(); }
                if (!v) { everyDay(false); end(); return; }
                APL.account.need(T("Styles"), function () { everyDay(true); end(); }, function () { if (supporter()) everyDay(true); end(); });
            },
            desc: T("The Home Screen changes its style each day: ours and yours take turns. One you choose yourself stays until the next day, and Default turns this off.") };
    }

    if (APL.account) APL.account.onChange(function () { if (!isOpen) { apply(); if (/^drawn:/.test(sys.pref("shelfWall")) && APL.repaintWall) APL.repaintWall(); } });
    if (due()) keep(ofToday(), true); else apply();               // a new day since the last start: dressed before the first picture
    global.setInterval(daily, 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) global.setTimeout(daily, 700); });

    APL.styles = { show: show, open: open, close: close, isOpen: function () { return isOpen; }, value: value, apply: apply, dailyRow: dailyRow, daily: daily, allowed: function () { return supporter() || !!trying; },
                   accent: function () { return accentNow ? "#" + accentNow : ""; },
                   // another wallpaper is up (wallchange.js, sky.js): a tint taken from it follows
                   wallChanged: function () { var s = current(); if (s && s.look === "tinted" && s.tint === "wall") put(s); } };
})(window);
