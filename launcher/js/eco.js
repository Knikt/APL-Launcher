/* ============================================================
   eco.js: APL Launcher and APL TV on the same screen, each one better
   with the other (2.0). The contract is docs/apl-tv-link.md.

   What APL TV writes for the launcher is read here: what plays, the
   alerts to come (alerts.js shows them), the profiles once they are
   shared, and the names of its channels, movies and series. What the
   launcher says goes with each opening of APL TV ("launcher").

   Used by  search.js         results()      channels and titles
            widgets.js        cards()        favorite channels on now
            launcher.js       homeTiles()    channels pinned to the Home Screen
            controlcenter.js  ccTile()       what plays in APL TV
            settings-tree.js  settings()     its page, or the one row that presents APL TV

   Everything waits for an APL TV that knows the contract (eco: 2 in its
   shelf). With an older one, or none, nothing here shows and nothing is
   asked of the screen but one small file at start-up.
   Every name comes from elsewhere: always set as text, never as HTML.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, P = sys.profiles, T = APL.t;
    var SAMSUNG = "APLTVMedia.TV", OTHER = "com.knikt.apltv", PAGE = global.APL_STORE ? "https://play.google.com/store/apps/details?id=com.aplsuite.apltv" : "https://aplsuite.com";     // (2.1) from a store: APL TV in that store
    var CC = !!APL.ccOverlay || !!(document.body && document.body.classList.contains("android-cc"));     // the Control Center alone, over an app (LG, Android's cc.html)
    var ANDROID = !!global.APLAndroid;
    var KEY = "apl.eco", CACHE = "apl.wdg.eco";             // who is who (kept) / what was read last (made again by itself)
    var LINK_MAX = 90000, ID = /^[A-Za-z0-9_.:|-]{1,80}$/, HOUR = 3600000;

    function read(k) { try { return JSON.parse(global.localStorage.getItem(k) || "null") || {}; } catch (e) { return {}; } }
    // who: { tv: { "p3": "p2" } this profile there, made: { "p2": 1 } made here from there once, sleepSet }
    var st = read(KEY), kept = read(CACHE), link = null, linkAt = 0;
    st.tv = st.tv || {}; st.made = st.made || {};
    function save() { try { global.localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
    function keep() { try { global.localStorage.setItem(CACHE, JSON.stringify(kept)); } catch (e) {} }

    /* ---------- is it there? ---------- */
    function app(list) {
        var l = list || (APL.allApps && APL.allApps()) || [], i;
        for (i = 0; i < l.length; i++) if (l[i].id === SAMSUNG || l[i].id === OTHER) return l[i];
        return null;
    }
    function on() { return !!kept.known && (CC || !!app()); }
    // what the shelf says of the APL TV that wrote it: an older one put back takes everything away again
    function note(shelf) {
        var knows = +(shelf && shelf.eco) >= 2;
        if (knows === !!kept.known) return;
        kept = knows ? { known: 1 } : {};
        keep();
        if (knows) setTimeout(function () { refresh(true); }, 0);
        else { link = null; homeAgain(); }
    }
    function homeAgain() { if (APL.refreshHome && pins().length) APL.refreshHome(); }

    /* ---------- words and pictures from outside ---------- */
    function txt(v, n) { return String(v === undefined || v === null ? "" : v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, n || 120); }
    /* A picture's address, or the small picture itself. Nothing that carries a login: APL TV never writes one, and one
       that would is not asked for here either. */
    function picture(u) {
        u = String(u || "");
        if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+\/=]{16,20000}$/.test(u)) return u;
        return /^https?:\/\/[^\s'"<>()]+$/i.test(u) && u.length < 600 && !/\/\/[^\/]*@|[?&](user(name)?|pass(word)?|mac|token|auth|api_?key)=/i.test(u) ? u : "";
    }
    function okId(v) { v = String(v === undefined || v === null ? "" : v); return ID.test(v) ? v : ""; }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
    function two(n) { return (n < 10 ? "0" : "") + n; }
    function clock(ms) {
        var d = new Date(ms), h = d.getHours();
        return sys.pref("clock24") ? two(h) + ":" + two(d.getMinutes()) : ((h % 12) || 12) + ":" + two(d.getMinutes());
    }
    function age(p) { var k = p && +p.kid; return k === 7 || k === 12 || k === 15 ? k : 0; }

    /* ---------- whose lists are these? ----------
       APL TV writes them for the profile it was opened on. On a kids profile, only what it wrote for a child of that age
       or younger; with several people here, only their own. */
    function mine(who) {
        var p = P.current() || {}, a = age(p);
        if (a && !(who && age(who) && age(who) <= a)) return false;
        if (P.list().length < 2) return true;
        if (!who) return false;
        if (who.launcher) return who.launcher === p.id;
        return st.tv[p.id] ? st.tv[p.id] === who.id : txt(who.name, 40).toLowerCase() === txt(p.name, 40).toLowerCase();
    }
    // the same answer for Up Next (upnext.js), from what the shelf itself says
    var shelfOf = P.shelfOf;
    P.shelfOf = function (s) { return s && s.who && s.who.launcher ? String(s.who.launcher) : shelfOf ? shelfOf(s) : ""; };

    /* ---------- reading the link ---------- */
    function readLink() {
        if (sys.PREVIEW && !sys.appLink) return Promise.reject(new Error("preview"));
        return Promise.resolve(sys.appLink ? sys.appLink() : sys.platform ? "" : sys.exec("head -c " + LINK_MAX + " /tmp/apltv-link.json 2>/dev/null").then(function (r) { return String(r.output || ""); })).then(function (v) {
            var o = typeof v === "string" ? JSON.parse(v) : v;
            if (!o || !(o.v >= 2)) throw new Error("no link");
            return o;
        });
    }
    var busy = null, fns = [];
    function onChange(fn) { fns.push(fn); }
    function tell() { fns.forEach(function (fn) { try { fn(link); } catch (e) { if (global.console) global.console.warn("eco: " + e.message); } }); }
    /* Read again, at most every 3 s. Failing (no file, APL TV never opened since the TV started): what was known stays,
       except what plays. */
    function refresh(now) {
        if (busy) return busy;
        if (!now && Date.now() - linkAt < 3000) return Promise.resolve(link);
        linkAt = Date.now();
        busy = readLink().then(function (o) {
            link = o;
            if (!kept.known) { kept.known = 1; homeAgain(); }
            var list = JSON.stringify([o.alerts || [], o.who || null]);
            if (list !== kept.list) { kept.list = list; kept.alerts = (o.alerts || []).slice(0, 12); kept.who = o.who || null; }
            keep();
            sleepSaid(o);
            if (shares() && Array.isArray(o.people)) take(o.people);
            return o;
        }, function () { link = null; return null; }).then(function (o) { busy = null; tell(); return o; });
        return busy;
    }

    /* ---------- opening APL TV on something ----------
       data: { channel | title | resume | match | party | tab | search | do, alert }. The profile and "launcher" go with it. */
    function open(data) {
        var a = app();
        if (!a) return;
        if (APL.pin && APL.pin.app && APL.pin.app(a, function () { open(data); })) return;      // (pin.js) locked: its PIN first
        var keys = Object.keys(data || {}), first = keys[0], more = {};
        if (!first) { APL.openApp(a); return; }
        keys.slice(1).forEach(function (k) { more[k] = String(data[k]).slice(0, 120); });
        APL.widgets.launch(a, { key: first, value: String(data[first]).slice(0, 120), more: more });
    }
    /* What the launcher says of itself with each opening. Letters outside ASCII are written \uXXXX: the text goes
       through each system's own launch data. */
    var sayTo = P.appData;
    P.appData = function (id) {
        var o = sayTo(id);
        // an APL TV from before the link is opened exactly as before; an older Android app refuses a long text
        if (!o || !kept.known || (sys.platform === "android" && !sys.appLink)) return o;
        try { o.launcher = said(); } catch (e) {}
        return o;
    };
    function said() {
        var at = +sys.pref("sleepAt") || 0, o = {
            v: 2, id: sys.platform ? "com.knikt.apllauncher" : "APLauncher.Home", at: Date.now(), alerts: sys.pref("ecoAlerts") ? 1 : 0,
            look: { lang: APL.langKey || APL.lang, clock24: !!sys.pref("clock24"), reduceMotion: !!sys.pref("reduceMotion"), appearance: document.body && document.body.classList.contains("theme-light") ? "light" : "dark" },
            sleepAt: at > Date.now() ? at : 0, sleepSet: st.sleepSet || 0
        };
        if (sys.pref("ecoAsked")) o.share = shares() ? 1 : 0;
        if (shares()) { o.picked = picked() ? 1 : 0; o.people = P.list().slice(0, 12).map(person); }
        return JSON.stringify(o).replace(/[^\u0020-\u007e]/g, function (c) { return "\\u" + ("000" + c.charCodeAt(0).toString(16)).slice(-4); }).slice(0, 8000);
    }

    /* ---------- one household ---------- */
    function shares() { return !!sys.pref("ecoShare"); }
    // somebody said who they are here: a profile chosen in the last half hour, or Who's Watching asks by itself
    var chosenAt = 0;
    P.onChange(function () { chosenAt = Date.now(); });
    function picked() { return Date.now() - chosenAt < HOUR / 2 || +sys.pref("whoWatching") > 0; }
    var FACES = { "fox": "\ud83e\udd8a", "panda": "\ud83d\udc3c", "lion": "\ud83e\udd81", "tiger-face": "\ud83d\udc2f", "koala": "\ud83d\udc28", "frog": "\ud83d\udc38", "monkey-face": "\ud83d\udc35", "unicorn": "\ud83e\udd84",
                  "dog-face": "\ud83d\udc36", "cat-face": "\ud83d\udc31", "rabbit-face": "\ud83d\udc30", "robot": "\ud83e\udd16", "ghost": "\ud83d\udc7b", "alien": "\ud83d\udc7d", "woman-medium": "\ud83d\udc69",
                  "man-medium-light": "\ud83d\udc68", "girl-medium": "\ud83d\udc67", "boy-light": "\ud83d\udc66", "old-woman-medium-light": "\ud83d\udc75", "old-man-medium": "\ud83d\udc74" };
    function faceOf(avatar) {
        var a = String(avatar || ""), m;
        if (!a || a.indexOf("/") !== -1) return "";                                    // a Memoji of yours stays on this screen
        if (FACES[a]) return "e:" + FACES[a];
        m = /^(woman|man|girl|boy|old-woman|old-man)-/.exec(a);
        return m ? "e:" + FACES[{ "woman": "woman-medium", "man": "man-medium-light", "girl": "girl-medium", "boy": "boy-light", "old-woman": "old-woman-medium-light", "old-man": "old-man-medium" }[m[1]]] : "";
    }
    function avatarOf(pic) { for (var k in FACES) if ("e:" + FACES[k] === pic) return k; return ""; }
    function person(p) { return { id: p.id, name: txt(p.name, 40), color: /^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : "", kid: age(p), pic: faceOf(p.avatar), tv: st.tv[p.id] || "", t: +p.t || 0 }; }
    // every change made here says when it was: the latest one wins over there too
    var update = P.update, remove = P.remove;
    P.update = function (id, f) {
        var o = {}, k;
        for (k in f) o[k] = f[k];
        if (o.t === undefined) o.t = Date.now();
        return update(id, o);
    };
    P.remove = function (id) { var r = remove(id); if (r && st.tv[id]) { delete st.tv[id]; save(); } return r; };
    /* APL TV's people. Found by the number they share, then by the same name; its first profile is the first one here.
       One made there is made here once: deleted here, it stays deleted. A kids age only gets stricter from there. */
    function take(people) {
        var changed = false;
        people.slice(0, 12).forEach(function (x) {
            var id = okId(x && x.id), name = txt(x && x.name, 40), list = P.list(), p = null, f = {}, n = 0;
            if (!id) return;
            function find(fn) { for (var i = 0; !p && i < list.length; i++) if (fn(list[i], i)) p = list[i]; }
            find(function (y) { return y.id === x.launcher; });
            find(function (y) { return st.tv[y.id] === id; });
            find(function (y) { return name && !st.tv[y.id] && txt(y.name, 40).toLowerCase() === name.toLowerCase(); });
            find(function (y, i) { return i === 0 && id === "main" && !st.tv[y.id]; });
            var face = avatarOf(x.pic), color = /^#[0-9a-f]{6}$/i.test(x.color || "") ? x.color : "";
            if (!p) {
                if (st.made[id] || !name || list.length >= 12) return;
                p = P.add(name);
                f = { t: +x.t || Date.now() };
                if (color) f.color = color;
                if (face) f.avatar = face;
                if (age(x)) f.kid = age(x);
                n = 1;
            } else if (+x.t > (+p.t || 0)) {
                if (name && name !== txt(p.name, 40)) { f.name = name; n = 1; }
                if (color && color !== p.color) { f.color = color; n = 1; }
                if (face && faceOf(p.avatar) !== x.pic && String(p.avatar || "").indexOf("/") === -1) { f.avatar = face; n = 1; }
                f.t = +x.t;
            }
            if (age(x) && (!age(p) || age(x) < age(p))) { f.kid = age(x); n = 1; }
            if (st.tv[p.id] !== id || !st.made[id]) { st.tv[p.id] = id; st.made[id] = 1; changed = true; }
            if (n) { if (f.t === undefined) f.t = +p.t || 0; var was = chosenAt; P.update(p.id, f); chosenAt = was; }
        });
        if (changed) save();
    }
    /* Asked once, on the Home Screen at rest, when there is more than one person in one of the two */
    var askLater = 0;
    function ask() {
        clearTimeout(askLater);
        if (CC || sys.pref("ecoAsked") || !on() || !link || age(P.current()) || (P.list().length < 2 && !(link.profiles > 1))) return;
        if (!calm()) { askLater = setTimeout(ask, 20000); return; }
        APL.alert({
            title: T("Same Profiles in APL TV?"),
            message: T("The people of the Home Screen and those of APL TV become the same: names, pictures, colors and kids ages. PINs, history and favorites stay where they are. You can change this in Settings › Apps › APL TV."),
            buttons: [{ label: T("Share Profiles"), run: function () { sys.setPref("ecoShare", true); } }, { label: T("Not Now"), run: function () {} }],
            onClose: function () { sys.setPref("ecoAsked", true); }
        });
    }
    sys.onPref("ecoShare", function () {
        if (!sys.pref("ecoAsked")) sys.setPref("ecoAsked", true);
        if (shares()) APL.toast(T("Profiles are shared the next time APL TV opens"), true);
    });
    // the Home Screen, nothing over it, the remote left alone for a few seconds
    var keyAt = Date.now();
    global.addEventListener("keydown", function () { keyAt = Date.now(); }, true);
    function calm() {
        if (document.hidden || !global.APL_HOME_UP || Date.now() - keyAt < 4000 || (APL.pin && APL.pin.busy && APL.pin.busy()) || (APL.alert.isOpen && APL.alert.isOpen()) || (APL.who && APL.who.isOpen())) return false;
        if (APL.screensaver && APL.screensaver.isActive && APL.screensaver.isActive()) return false;
        return !/(^| )(has-(cc|sources|search|settings|profiles|today|alert)|wdg-focus|mode-full)( |$)/.test(document.body.className);
    }

    /* ---------- one sleep timer ----------
       The last choice, here or there, is the one of both. */
    var arm = function () {};
    function timers() {
        var own = sys.armSleepTimer, readTimer = sys.readSleepTimer;
        arm = function (min) { own(min); };
        sys.armSleepTimer = function (min) {
            st.sleepSet = Date.now(); save();
            own(min);
            // Android: APL TV may be playing behind the Control Center, it hears of it at once
            if (sys.appDo && on()) sys.appDo("sleep:" + (min ? Date.now() + min * 60000 : 0));
        };
        if (readTimer) sys.readSleepTimer = function () {
            var was = +sys.pref("sleepAt") || 0;
            return Promise.resolve(readTimer()).then(function (r) {
                // set in APL Overlay's Control Center, over an app
                var at = +sys.pref("sleepAt") || 0;
                if (at && Math.abs(at - was) > 2000) { st.sleepSet = Date.now(); save(); }
                return r;
            });
        };
    }
    if (!ANDROID) timers();                     // Android: called by android.js once its own are in place
    function sleepSaid(o) {
        var set = +o.sleepSet || 0, at = +o.sleepAt || 0;
        if (set <= (st.sleepSet || 0) || set > Date.now() + 60000) return;
        st.sleepSet = set; save();
        if (at > Date.now()) arm(Math.max(1, Math.round((at - Date.now()) / 60000)));
        else if (sys.pref("sleepAt")) arm(0);
    }
    /* Samsung: the end of the shell's own countdown (system.js). Something chosen in APL TV since then: that one counts. */
    function sleepShell() {
        return " && [ \"0$(grep -o '\"sleepSet\":[0-9]*' /tmp/apltv-link.json 2>/dev/null | cut -d: -f2 | cut -c1-10)\" -le " + Math.ceil(Date.now() / 1000 + 1) + " ]";
    }

    /* ---------- the Top Shelf: favorite channels on now, next to Continue Watching ---------- */
    function nowOf(prog, now) {
        var l = Array.isArray(prog) ? prog : [], i, p;
        now = now || Date.now();
        for (i = 0; i < l.length; i++) {
            p = l[i];
            if (p && +p[0] <= now && +p[1] > now && p[2]) return { start: +p[0], end: +p[1], title: txt(p[2], 120), part: Math.min(1, Math.max(0, (now - p[0]) / Math.max(1, p[1] - p[0]))) };
        }
        return null;
    }
    function timesOf(n) { return clock(n.start) + " - " + clock(n.end); }
    // a logo that came as a picture is not in Search's file (too heavy there): the shelf's one
    var logos = {};
    function logoOf(id) {
        var k = kept.own || {}, found = logos[id] || "", p;
        for (p in k) (k[p].cards || []).forEach(function (c) { if (!found && c.live && c.launch && c.launch.value === id) found = c.logo; });
        pins().forEach(function (c) { if (!found && c.id === id) found = picture(c.logo); });
        return found;
    }
    var LIVE = 4;
    // list: the cards widgets.js made from the same shelf (Continue Watching first, then the last channel)
    function cards(list, shelf) {
        note(shelf);
        if (!(+shelf.eco >= 2)) return list;                         // an APL TV from before the link: its cards, as always
        var p = P.current() || {};
        kept.own = kept.own || {};
        if (!mine(shelf.who)) return (kept.own[p.id] || {}).cards || [];
        var cont = shelf.continueWatching || [], favs = shelf.favorites ? shelf.channels || [] : [], out = [], live = [], last = null;
        list.forEach(function (c) {
            if (c.image) c.image = picture(c.image);
            if (c.images) c.images = c.images.map(picture).filter(Boolean);
            if (c.logo) c.logo = picture(c.logo);
            if (c.kind === "channel") { last = c; return; }
            /* Handoff: last watched on another screen of the same APL account */
            cont.forEach(function (x) {
                if (!x || !x.from || !c.launch || !x.data || x.data.resume !== c.launch.value) return;
                c.from = txt(x.from, 30);
                c.label = T("Continue From {device}", { device: c.from });
                if (c.n) c.n.ep = T("From {device}", { device: c.from });          // Up Next's line of text (upnext.js)
            });
            out.push(c);
        });
        // Continue Watching and the last channel stay as they always were; the favorites follow, one heading for them all
        favs.slice(0, 16).forEach(function (x) {
            var id = okId(x && x.data && x.data.channel), name = txt(x && x.name, 80), c, n;
            if (!id || !name || live.length >= LIVE || (last && last.launch && last.launch.value === id)) return;
            c = { kind: "channel", live: 1, label: live.length ? "" : T("Live"), title: name, name: name, image: picture(x.image), imageOf: +x.start || 0, logo: picture(x.logo), launch: { key: "channel", value: id }, prog: (x.prog || []).slice(0, 6), n: { title: name, who: p.id } };
            n = nowOf(c.prog);
            c.sub = n ? n.title : ""; if (n) c.progress = n.part;
            live.push(c);
        });
        var first = out.shift(), all = (first ? [first] : []).concat(last ? [last] : [], live).slice(0, 6).concat(out);
        kept.own[p.id] = { at: Date.now(), cards: all.slice(0, 6) };
        Object.keys(kept.own).sort(function (a, b) { return kept.own[b].at - kept.own[a].at; }).slice(3).forEach(function (k) { delete kept.own[k]; });
        keep();
        logos = {};
        (shelf.channels || []).slice(0, 16).forEach(function (x) { if (x && x.data) logos[x.data.channel] = picture(x.logo); });
        pinsFrom(shelf.channels || []);
        return all;
    }
    /* A favorite channel's card, as the Live row of the Apple TV app: the picture of the program (or the channel's logo in
       the middle), LIVE and the channel's name, the program and how far it is. Drawn again every minute while shown. */
    function cardEl(c) {
        var card = el("div", "wdg__card wdg__card--channel eco-live"), logo = el("div", "eco-live__logo"), words = el("div", "wdg__txt"), on = el("div", "eco-live__on"), bar = el("div", "wdg__bar");
        card._live = c;
        card.appendChild(el("div", "eco-live__pic"));
        logoIn(logo, c.logo, c.name, "eco-live__name");
        card.appendChild(logo);
        on.appendChild(el("b", "eco-live__badge", T("Live")));
        on.appendChild(el("span", "", c.name));
        words.appendChild(on);
        words.appendChild(el("div", "wdg__title"));
        words.appendChild(el("div", "wdg__sub"));
        card.appendChild(words);
        bar.appendChild(el("i"));
        card.appendChild(bar);
        words2(card);
        return card;
    }
    function words2(card) {
        var c = card._live, n = nowOf(c.prog), left = n ? Math.max(1, Math.round((n.end - Date.now()) / 60000)) : 0, pic = card.querySelector(".eco-live__pic"), src = n && c.image && n.start === c.imageOf ? c.image : "";
        card.querySelector(".wdg__title").textContent = n ? n.title : c.name;
        card.querySelector(".wdg__sub").textContent = n ? timesOf(n) + " · " + T("{n} min left", { n: left }) : "";
        card.querySelector(".wdg__bar").style.display = n ? "" : "none";
        card.querySelector(".wdg__bar i").style.width = n ? Math.round(n.part * 100) + "%" : "0";
        if (pic._src === src) return;
        // the picture is the one of a program: over, the logo comes back in the middle
        pic._src = src;
        card.classList.remove("is-pic");
        pic.style.backgroundImage = "";
        if (!src) return;
        var img = new global.Image();
        img.onload = function () { if (pic._src === src) { pic.style.backgroundImage = 'url("' + src + '")'; card.classList.add("is-pic"); } };
        img.src = src;
    }
    function logoIn(box, src, name, cls) {
        var word = el("div", cls, name), img;
        box.appendChild(word);
        if (!src) return;
        img = new global.Image();
        img.alt = "";
        img.onload = function () { if (word.parentNode) box.replaceChild(img, word); };
        img.src = src;
    }
    // OK held on one of these cards (widgets.js): its menu
    function holdable(nav, list) {
        var can = nav.canHold, hold = nav.onLongPress;
        function live(i) { var c = (list() || [])[i]; return c && c.live && c.launch ? c : null; }
        nav.canHold = function (i) { return !!live(i) || !!(can && can(i)); };
        nav.onLongPress = function (i, t) { var c = live(i); if (c) menuOf({ id: c.launch.value, name: c.name, logo: c.logo }, t); else if (hold) hold(i, t); };
    }

    /* ---------- a channel on the Home Screen, a tile of its own ---------- */
    function pins() { return (sys.pref("ecoPins") || []).filter(function (c) { return c && okId(c.id); }); }
    function isPinned(id) { return pins().some(function (c) { return c.id === id; }); }
    function togglePin(ch) {
        var l = pins(), had = isPinned(ch.id);
        l = had ? l.filter(function (c) { return c.id !== ch.id; }) : l.concat([{ id: ch.id, name: txt(ch.name, 60), logo: picture(ch.logo) }]).slice(-12);
        sys.setPref("ecoPins", l);
        if (APL.refreshHome) APL.refreshHome();
        APL.toast(had ? T("{name} is no longer on the Home Screen.", { name: ch.name }) : T("{name} is on the Home Screen: hold OK on it to move it.", { name: ch.name }), true);
    }
    // a channel renamed, or with another logo, in APL TV
    function pinsFrom(list) {
        var l = pins(), n = 0;
        l.forEach(function (c) {
            list.forEach(function (x) {
                var name, logo;
                if (!x || !x.data || String(x.data.channel) !== c.id) return;
                name = txt(x.name, 60); logo = picture(x.logo);
                if (name && name !== c.name) { c.name = name; n = 1; }
                if (logo && logo !== c.logo) { c.logo = logo; n = 1; }
            });
        });
        if (n) { sys.setPref("ecoPins", l); if (APL.refreshHome) APL.refreshHome(); }
    }
    function html(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
    function homeTiles(list) {          // the apps being put on the Home Screen: allApps() is still the list from before
        if (!kept.known || CC || !app(list)) return [];
        return pins().map(function (c) {
            // brandcard__icon: a logo, not a backdrop (the glass takes its color from a backdrop)
            var img = c.logo ? '<img class="brandcard__icon" alt="" src="' + html(c.logo) + '">' : "";
            return { id: "apl.tv." + c.id, name: txt(c.name, 60), virtual: true, accent: "#23262f", eyebrow: "LIVE",
                     tileHtml: '<div class="vtile vtile--channel">' + (img || "<b>" + html(txt(c.name, 24)) + "</b>") + "</div>",
                     shelfHtml: '<div class="brandcard__glyph eco-shelf">' + (img || APL.icon("tv", 180, 1.3)) + "</div>",
                     unpin: function () { togglePin(c); },
                     run: function () { open({ channel: c.id }); } };
        });
    }
    function menuOf(ch, anchor) {
        APL.contextMenu.open(anchor, [
            { label: T("Watch Live"), icon: "play", run: function () { open({ channel: ch.id }); } },
            { label: isPinned(ch.id) ? T("Remove from Home Screen") : T("Add to Home Screen"), icon: "grid", run: function () { togglePin(ch); } }
        ]);
    }

    /* ---------- Search: APL TV's channels, movies and series ----------
       The file of names never enters this page: grep looks in it on Samsung, the launcher's service on LG, APL TV itself on
       Android. Every word asked must begin a word of the name. */
    var FIND = "/opt/usr/home/owner/apps_rw/APLTVMedia/data/apltv-find.txt", MOST = 120, CHANNELS = 6, TITLES = 12;
    var asked = "", got = { q: "", list: [] }, findTimer = 0;
    function words(q) {
        var s = String(q || "").toLowerCase();
        if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        s = s.replace(/\u00df/g, "ss").replace(/\u0153/g, "oe").replace(/\u00e6/g, "ae").replace(/\u0142/g, "l").replace(/\u0131/g, "i").replace(/\u00f8/g, "o");
        // letters and digits of any script, nothing else: this goes into a command on Samsung
        s = s.replace(/[^0-9a-z\u0370-\u05ff\u0620-\u064a\u0660-\u0669\u0900-\u0dff\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, " ").trim();
        return s ? s.split(" ").slice(0, 5) : [];
    }
    function grep(w) {
        // the longest word first; the number of lines is only bounded once every word was asked
        var l = w.slice().sort(function (a, b) { return b.length - a.length; }), cmd = "head -n 1 " + FIND + " 2>/dev/null; LC_ALL=C grep -a" + (l.length === 1 ? " -m " + MOST : "") + " -E '^([^|]* )?" + l[0] + "' " + FIND + " 2>/dev/null", i;
        for (i = 1; i < l.length; i++) cmd += " | LC_ALL=C grep -a" + (i === l.length - 1 ? " -m " + MOST : "") + " -E '^([^|]* )?" + l[i] + "'";
        return sys.exec(cmd + " | head -c 90000").then(function (r) { return String(r.output || "").split("\n"); });
    }
    function find(q) {
        var w = words(q), first = w.join(" ");
        if (!on() || first.length < 2) return Promise.resolve([]);
        return Promise.resolve(sys.appFind ? sys.appFind(first) : sys.PREVIEW || sys.platform ? [] : grep(w)).then(function (lines) {
            var out = [], head = null, i, bar, o, name;
            for (i = 0; i < lines.length; i++) {
                bar = lines[i].indexOf("|");
                if (bar < 0) continue;
                try { o = JSON.parse(lines[i].slice(bar + 1)); } catch (e) { continue; }          // the last line, cut
                name = lines[i].slice(0, bar);
                if (name === "#") { head = o; continue; }
                if (!o || !okId(o.i) || !o.n) continue;
                out.push({ k: o.k, id: String(o.i), name: txt(o.n, 100), x: txt(o.x, 6), p: o.p, g: o.g, at: i, score: scoreOf(" " + name + " ", first, w) });
            }
            if (!head || !(head.v >= 2) || !mine(head.who)) return [];
            return out.sort(function (a, b) { return a.score - b.score || a.at - b.at; });
        });
    }
    function scoreOf(name, first, w) {
        if (name === " " + first + " ") return 0;
        if (name.indexOf(" " + first + " ") === 0) return 1;
        if (name.indexOf(" " + first) === 0) return 2;
        if (name.indexOf(" " + first + " ") !== -1) return 3;
        return name.indexOf(" " + first) !== -1 ? 4 : name.indexOf(" " + w[0]) === 0 ? 5 : 6;
    }
    function poster(p) {
        var m = /^t:(\/[A-Za-z0-9_-]+\.(?:jpg|png))$/.exec(String(p || ""));
        return m ? "https://image.tmdb.org/t/p/w342" + m[1] : picture(p);
    }
    /* The rows under the apps. What is known for these words comes at once, the rest when it is found (again: search.js draws
       once more). null: nothing of APL TV in this search. */
    function results(q, again) {
        q = String(q || "").trim();
        if (!on() || !words(q).length) return null;
        if (asked !== q) {
            asked = q;
            clearTimeout(findTimer);
            // (two letters at least, and not while the letters still come in)
            if (words(q).join(" ").length > 1) findTimer = setTimeout(function () {
                find(q).then(function (l) { return l; }, function () { return []; }).then(function (l) {
                    if (asked !== q) return;
                    got = { q: q, list: l };
                    again();
                });
            }, 280);
        }
        var list = got.q && q.indexOf(got.q) === 0 ? got.list : [], nodes = [], tiles = [];
        // more letters than the last answer: the ones that still fit, until the new answer
        if (list.length && got.q !== q) list = list.filter(function (x) { var n = " " + words(x.name).join(" "); return words(q).every(function (w) { return n.indexOf(" " + w) !== -1; }); });
        function add(node, focusable) { nodes.push(node); if (focusable) tiles.push(node); }
        var ch = list.filter(function (x) { return x.k === "c"; }).slice(0, CHANNELS), ti = list.filter(function (x) { return x.k === "m" || x.k === "s"; }).slice(0, TITLES);
        if (ch.length) { add(el("div", "eco-head", T("Channels"))); ch.forEach(function (x) { add(channelTile(x), true); }); }
        if (ti.length) { add(el("div", "eco-head", T("Movies and Series"))); ti.forEach(function (x) { add(titleTile(x), true); }); }
        var more = el("div", "eco-more");
        more.innerHTML = APL.icon("search", 34, 2.2);
        more.appendChild(el("span", "", T("Search in APL TV")));
        more._run = function () { open({ search: q }); };
        more._last = true;
        add(more, true);
        return { nodes: nodes, tiles: tiles, found: ch.length + ti.length };
    }
    function channelTile(x) {
        var t = el("div", "tile eco-chan"), card = el("div", "tile__card"), n = nowOf(x.g), logo = picture(x.p) || logoOf(x.id), bar;
        logoIn(card, logo, x.name, "eco-chan__name");
        if (n) { bar = el("div", "eco-chan__bar"); bar.appendChild(el("i")).style.width = Math.round(n.part * 100) + "%"; card.appendChild(bar); }
        t.appendChild(card);
        t.appendChild(el("div", "tile__label", x.name));
        t.appendChild(el("div", "eco-sub", n ? n.title : ""));
        t._run = function () { open({ channel: x.id }); };
        t._hold = function () { menuOf({ id: x.id, name: x.name, logo: logo }, card); };
        return t;
    }
    function titleTile(x) {
        var t = el("div", "tile eco-title"), card = el("div", "tile__card"), src = poster(x.p);
        logoIn(card, src, x.name, "eco-title__name");
        t.appendChild(card);
        t.appendChild(el("div", "tile__label", x.name));
        t.appendChild(el("div", "eco-sub", [x.k === "s" ? T("TV Show") : T("content|Movie"), x.x].filter(Boolean).join(" · ")));
        t._run = function () { open({ title: x.id }); };
        return t;
    }

    /* ---------- Control Center: what plays in APL TV ----------
       Behind the launcher APL TV is held by the TV: the tile goes back to it, playing. Over APL TV (Android and LG, where
       this same Control Center opens over the apps), it plays and pauses. */
    var alive = 0;               // -1: APL TV is not among the open apps
    function playing() {
        var p = link && link.playing;
        if (!on() || !p || !p.title || alive < 0 || Date.now() - (+link.at || 0) > 12 * HOUR || !mine(link.who)) return null;
        // the TV started again since, or the clock moved: nothing sure
        return +link.at > Date.now() + 5 * 60000 ? null : p;
    }
    function ccTile() {
        var p = playing(), over = CC && !!(link && link.front);          // APL TV itself under this Control Center, or something else
        if (!p) return null;
        return { cls: "np", icon: p.state === "playing" && over ? "pause" : "play", title: txt(p.title, 80), sub: txt(p.sub, 60), over: function () { return "APL TV · " + (p.state === "playing" ? T("Playing") : T("Paused")); },
                 draw: function (t, fill, plain) {
                     var src = picture(p.logo) || picture(p.image);
                     t.classList.toggle("is-wide", !picture(p.logo) && !!src);
                     fill(t, (src ? '<img class="cc__ecoart" alt="" src="' + html(src) + '">' : '<span class="cc__ico">' + APL.icon("play", 38, 2) + "</span>") +
                         '<span class="cc__txt"><span class="cc__npover">' + plain(this.over()) + '</span><span class="cc__title">' + plain(this.title) + "</span>" + (this.sub ? '<span class="cc__sub">' + plain(this.sub) + "</span>" : "") + "</span>" +
                         '<span class="cc__check">' + APL.icon(this.icon, 34, 2) + "</span>");
                 },
                 select: function () {
                     if (over && sys.appDo) {
                         sys.appDo("playpause");
                         p.state = p.state === "playing" ? "paused" : "playing"; this.icon = p.state === "playing" ? "pause" : "play";
                         return;
                     }
                     var o = { "do": over ? "playpause" : "back" }, d = p.data || {}, extra;
                     // closed meanwhile by the TV: the same channel or title all the same
                     if (!over && okId(d.channel)) o.channel = d.channel; else if (!over && okId(d.resume)) o.resume = d.resume;
                     APL.controlCenter.close();
                     if (!CC) { open(o); return; }
                     extra = P.appData(OTHER) || {};
                     Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
                     APL.platform.launch(OTHER, o).catch(function () {});
                 } };
    }
    /* As the Control Center opens: read again, and drawn again only if the tile comes or goes */
    function ccOpen(draw) {
        // (LG over an app: this page has a storage of its own, it doesn't know yet)
        if (!on() && !(CC && !ANDROID)) return;
        var had = sig();
        function sig() { var p = playing(); return p ? p.title + p.state : ""; }
        Promise.all([refresh(), sys.runningApps ? sys.runningApps().then(function (l) {
            // Samsung lists every open app; LG without root and Android only some of them, or none
            alive = !sys.platform && l && l.length && l.indexOf(SAMSUNG) === -1 ? -1 : 0;
        }, function () { alive = 0; }) : null]).then(function () { if (sig() !== had) draw(); });
    }

    /* ---------- Settings › Apps ---------- */
    function settings() {
        var a = app();
        if (a && !on()) return null;                              // an APL TV from before the link: nothing of this works with it
        if (!a) return !((APL.allApps && APL.allApps()) || []).length ? null : {
            type: "action", label: "APL TV", icon: "display", desc: T("The TV app by the makers of APL Launcher: your channels, movies and series, with their programs on this Home Screen."), run: present };
        return { type: "menu", label: "APL TV", icon: "display", desc: T("What APL TV and this Home Screen do together."), children: [
            { type: "toggle", label: T("Same Profiles"), key: "ecoShare",
              desc: T("The people of the Home Screen and those of APL TV are the same: names, pictures, colors and kids ages. PINs, history and favorites stay where they are.") },
            { type: "toggle", label: T("Alerts From APL TV"), key: "ecoAlerts",
              desc: T("On the Home Screen and over the other apps: a program you asked to be reminded of, a match of your teams about to start, an invitation to watch together. A few a day at most, none with Do Not Disturb.") }
        ] };
    }
    function present() {
        var box = el("div", "aplalert__qr");
        if (APL.qr) box.appendChild(APL.qr.canvas(PAGE, 360));
        box.appendChild(el("div", "aplalert__qrurl", PAGE.replace("https://", "")));
        APL.alert({ title: "APL TV", node: box,
            message: T("Scan this code with your phone to see what APL TV does and how to install it. With it, Search finds your channels and movies, and the Home Screen shows what is on now."),
            buttons: [{ label: T("Close") }] });
    }

    /* ---------- when ----------
       At start-up, on coming back to the launcher, and every 5 minutes while it is shown, only with an APL TV that knows the
       link: its shelf says so (note), read when it is focused in the dock. */
    function look() { if (!document.hidden && on()) refresh(); }
    if (!CC) {
        setTimeout(look, 6000);
        // (Android may have to start APL TV's process for the answer: less often)
        setInterval(look, (ANDROID ? 20 : 5) * 60000);
        setInterval(function () { if (!document.hidden) [].forEach.call(document.querySelectorAll(".eco-live"), words2); }, 60000);
        onChange(function () { clearTimeout(askLater); askLater = setTimeout(ask, 6000); });
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden && on()) setTimeout(function () { refresh(); }, 400); });
    P.onChange(function () { got = { q: "", list: [] }; asked = ""; tell(); });

    APL.eco = {
        app: app, on: on, open: open, refresh: refresh, onChange: onChange, link: function () { return link; }, mine: mine, picture: picture, calm: calm, keyAt: function () { return keyAt; }, clock: clock,
        alerts: function () { return on() && mine(kept.who) ? kept.alerts || [] : []; },
        cards: cards, cardEl: cardEl, holdable: holdable, homeTiles: homeTiles, results: results, find: find,
        signsIn: function () { return on() && !!link && +link.signin === 1; },      // (2.1) it can sign this launcher in (account.js)
        playing: playing, ccTile: ccTile, ccOpen: ccOpen, sleepShell: sleepShell, timers: timers, settings: settings
    };
})(window);
