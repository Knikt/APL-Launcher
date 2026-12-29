/* ============================================================
   upnext.js: Up Next (2.0): one row for everything in progress,
   whatever app it is in, like the TV app's on Apple TV.

   What it mixes, all of it read on the screen (or on the user's own server):
     the apps widgets.js reads     APL TV, Stremio, Nuvio, AquaPlay, Hot Player
     Android TV's Watch Next       every app that writes there (android.js allCards)
     Samsung's Smart Hub rows      the "Continue Watching" some apps share (Plex…, liveshelf.js hubContinue)
     Jellyfin or Emby              the user's server, once connected (mediaserver.js)
   Sorted by last watched. The same film or episode in two apps is one card, the latest one; an
   episode already passed in another app goes too. Then the last channels, then Tonight: a few
   popular titles of the streaming apps on this screen (liveshelf.js), a different choice each day.

   Where: turned on in Settings › Appearance › Top Shelf (or by connecting a server), in the place of
   the first app's Top Shelf once two things are in progress. ▲ goes into it, and Back on the first
   app opens it at any time, below two as well. Turned off, as it comes: the Home Screen is the one
   of always, and nothing here is read.

   Nothing waits: the row is made from what was read last, then the apps are read again one after
   the other, 0.9 s later. The cards are drawn by widgets.js; this file gives the list, the look of
   a card (item), what OK does (run) and the menu of a held OK (menu).

   A kids profile only sees titles whose age rating is known and fits; anything else is left out.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, W = APL.widgets;
    var ID = "apl.upnext", STORE = "apl.wdg.next";
    var MAX = 12, MAX_CHANNELS = 2, MAX_TONIGHT = 6, MIN_HOME = 2, TONIGHT_APPS = 4, MAX_HIDDEN = 80;
    var FRESH_MS = 10 * 60000;                           // as the cards of each app (widgets.js)
    var NOT_INTERESTED_MS = 30 * 24 * 3600000;
    var STEP = 580, FIT = 3;                             // a card and its gap (css/upnext.css), how many are whole on screen

    /* What this file adds to the cards widgets.js keeps: { seen: when a card without a date last changed,
       read: the sources already read once, hub: Smart Hub's cards by app, own: APL TV's list by profile } */
    var store = {};
    try { store = JSON.parse(global.localStorage.getItem(STORE) || "{}") || {}; } catch (e) {}
    ["seen", "read", "hub", "own"].forEach(function (k) { if (!store[k] || typeof store[k] !== "object") store[k] = {}; });
    function keep() { try { global.localStorage.setItem(STORE, JSON.stringify(store)); } catch (e) {} }

    /* ---------- the apps, the person ---------- */
    function allApps() { return (APL.allApps && APL.allApps()) || []; }
    function apps() {
        var hidden = sys.pref("hiddenApps") || [];
        return allApps().filter(function (a) { return !a.virtual && !a.folder && hidden.indexOf(a.id) === -1; });
    }
    function person() { return (sys.profiles && sys.profiles.current()) || {}; }
    function kidAge() { var k = +person().kid; return k === 7 || k === 12 || k === 15 ? k : 0; }
    function family() { return sys.profiles ? sys.profiles.list().length : 1; }

    /* ---------- one title, whatever the app calls it ---------- */
    function fold(s) {
        s = String(s || "").toLowerCase();
        try { s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
        return s.replace(/&/g, "and").replace(/[^a-z0-9\u0080-\uffff]+/g, "") || s.trim();
    }
    function has(v) { return typeof v === "number" && isFinite(v); }
    function epKey(n) { return has(n.e) ? "s" + (has(n.s) ? n.s : 0) + "e" + n.e : ""; }
    /* The mark of a title taken out of Up Next: a number, not its name, in the settings */
    function mark(text) {
        var h = 5381, i;
        for (i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
        return (text.indexOf("channel|") === 0 ? "c" : "h") + h.toString(36);
    }

    /* A card as an app gives it, with what is needed to sort and compare it */
    function entry(app, c) {
        var n = c.n || {}, name = fold(n.title || c.title);
        var e = { app: app, c: c, n: n, name: name, key: name + "|" + epKey(n), at: n.at || 0 };
        if (!e.at) { var s = store.seen[app.id + "|" + e.key]; if (s) e.at = s[1]; }
        return e;
    }
    function same(a, b) {
        if (a.n.imdb && b.n.imdb) return a.n.imdb === b.n.imdb;
        if (!a.name || a.name !== b.name) return false;
        if (a.n.type && b.n.type && a.n.type !== b.n.type) return false;
        return !(a.n.year && b.n.year && Math.abs(a.n.year - b.n.year) > 1);
    }
    /* Which episode comes first: 0 the same one (or one of the two is not told), else less or more than 0 */
    function order(a, b) {
        if (!has(a.n.e) || !has(b.n.e)) return 0;
        return ((a.n.s || 0) - (b.n.s || 0)) * 10000 + (a.n.e - b.n.e);
    }
    function direct(e) { return !!(e.c.launch || e.c.link || e.c.media); }

    /* ---------- the list ---------- */
    /* Everything known, in no order. anyone: every profile's (what is kept), else only what this profile may see. */
    function gather(anyone) {
        var out = [], me = person().id, several = family() > 1;
        apps().forEach(function (app) {
            var mine = W.known(app.id).filter(function (c) {
                // APL TV's list is the one of whoever used it last: not shown to another profile
                return anyone || !several || !c.n || !c.n.who || c.n.who === me;
            });
            if (!anyone && several && !mine.length && store.own[me] && store.own[me].app === app.id) mine = store.own[me].cards;
            mine.concat(store.hub[app.id] || []).forEach(function (c) { out.push(entry(app, c)); });
        });
        if (APL.mediaServer) APL.mediaServer.cards().forEach(function (c) { out.push(entry(APL.mediaServer.app(), c)); });
        return out;
    }
    function fits(e, age) {
        if (!age) return true;
        if (e.c.kind === "channel") return false;                 // nobody knows what is on it
        var v = has(e.n.age) ? e.n.age : APL.live && APL.live.ageKnown ? APL.live.ageKnown(e.n.title || e.c.title, e.n.year, e.n.type) : undefined;
        return has(v) && v >= 0 && v <= age;
    }
    function hiddenAt(key) { var h = (sys.pref("upNextHidden") || {})[mark(key)]; return has(h) ? h : -1; }

    /* The latest first, one card per film or episode. keys: every name it goes by, for Remove. */
    function merge(list) {
        var kept = [];
        list.map(function (e, i) { return { e: e, i: i }; })
            .sort(function (a, b) { return b.e.at - a.e.at || a.i - b.i; })
            .forEach(function (w) {
                var e = w.e, i, k;
                for (i = 0; i < kept.length; i++) {
                    k = kept[i];
                    if (!same(k, e)) continue;
                    var o = order(e, k);
                    if (o > 0) continue;                          // further on in the series, but watched before: somebody else's
                    k.keys.push(e.key);
                    // Seen at the same moment in two places (Nuvio and its own row in Watch Next): the one that resumes it
                    if (o === 0 && !direct(k) && direct(e) && k.at - e.at < 10 * 60000) { k.c = e.c; k.app = e.app; k.n = e.n; }
                    return;
                }
                kept.push({ app: e.app, c: e.c, n: e.n, name: e.name, at: e.at, keys: [e.key] });
            });
        return kept;
    }

    function subOf(e) {
        var n = e.n, ep = has(n.e) ? (has(n.s) ? "S" + n.s + " " : "") + "E" + n.e : "";
        var out = [n.next ? APL.t("Next Episode") : "", ep, n.left > 0 ? APL.t("{n} min left", { n: n.left }) : "", n.ep || ""].filter(Boolean).join(" · ");
        return out || (e.c.appArt ? e.app.name : e.c.sub) || "";
    }
    function card(e, section) {
        var c = e.c, out = { section: section, kind: c.kind, title: e.n.title || c.title, sub: section === "channel" ? c.sub || "" : subOf(e), image: c.image || "", images: c.images, logo: section === "channel" ? c.logo || "" : "",
                 progress: c.progress > 0 ? c.progress : undefined, app: e.app.id, launch: c.launch, link: c.link, media: c.media, at: e.at, keys: e.keys };
        // (2.1) What the app says of it (minutes left, year, film or series), for tonight.js: apart, a card is compared by its text
        Object.defineProperty(out, "n", { value: e.n });
        Object.defineProperty(out, "titled", { value: !!c.titled });
        return out;
    }

    /* Tonight: popular titles of the streaming apps on this screen, in turn, others every day */
    function streaming() {
        return APL.live && APL.live.isService ? apps().filter(APL.live.isService) : [];
    }
    function tonight(taken) {
        var day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000), age = kidAge(), names = {}, out = [], lists = [], k, i;
        taken.forEach(function (c) { names[fold(c.title)] = true; });
        streaming().forEach(function (a) {
            var items = APL.live.popularNow(a);
            if (items && items.length) lists.push({ app: a, items: items });
        });
        for (k = 0; k < 8 && out.length < MAX_TONIGHT; k++) {
            for (i = 0; i < lists.length && out.length < MAX_TONIGHT; i++) {
                var L = lists[i], it = L.items[(day + k) % L.items.length], name = fold(it.title);
                if (k >= L.items.length || !name || names[name] || !(it.card || it.bg)) continue;
                if (Date.now() - hiddenAt("tonight|" + name) < NOT_INTERESTED_MS) continue;
                if (age) { var v = APL.live.tidAge(it); if (!has(v) || v < 0 || v > age) continue; }
                names[name] = true;
                out.push({ section: "tonight", kind: "video", title: it.title, sub: APL.live.metaOf(it), image: it.card || it.bg, app: L.app.id, at: day, keys: ["tonight|" + name] });
            }
        }
        return out;
    }

    /* Made once for a few seconds: a move on the first app asks for it twice */
    var memo = null, memoAt = 0, memoApps = null;
    function changed() { memo = null; }
    function cards() {
        var now = Date.now();
        if (memo && now - memoAt < 3000 && memoApps === allApps()) return memo;
        var age = kidAge(), all = gather(false).filter(function (e) { return e.c.title && fits(e, age); });
        var next = merge(all.filter(function (e) { return e.c.kind !== "channel"; })).filter(function (e) {
            return !e.keys.some(function (k) { return hiddenAt(k) >= e.at; });
        }).slice(0, MAX).map(function (e) { return card(e, "next"); });
        var channels = all.filter(function (e) { return e.c.kind === "channel"; }).map(function (e) {
            e.keys = ["channel|" + e.name];
            return e;
        }).filter(function (e) { return hiddenAt(e.keys[0]) === -1; }).slice(0, MAX_CHANNELS).map(function (e) { return card(e, "channel"); });
        memo = next.concat(channels);
        memo = memo.concat(tonight(memo));
        memoAt = now;
        memoApps = allApps();
        return memo;
    }
    function count() { return cards().filter(function (c) { return c.section === "next"; }).length; }

    /* ---------- reading again ---------- */
    var busy = null, readAt = 0;
    function chain(steps) {
        return steps.reduce(function (p, step) {
            return p.then(function () { if (!document.hidden) return step(); }).catch(function () {});      // one that fails keeps what it had
        }, Promise.resolve());
    }
    function hubCard(r) {
        var ep = /S\s?([0-9]{1,3})\s*[^A-Za-z0-9]?\s*E\s?([0-9]{1,4})/i.exec(r.type || "");
        var wide = String(r.bg || "").replace(/width=1920/, "width=780").replace(/height=1080/, "height=439");
        return { kind: "video", title: String(r.title), sub: String(r.type || "").split(" · ")[0], image: wide, link: r.link || undefined,
                 n: { s: ep ? +ep[1] : undefined, e: ep ? +ep[2] : undefined, type: ep ? "tv" : "" } };
    }
    function sources() {
        var steps = [], P = APL.platform, list = apps();
        if (P && P.allCards) steps.push(function () {
            var all = P.allCards();
            list.forEach(function (a) { if (!W.reads(a.id)) { if (all[a.id]) W.put(a.id, all[a.id]); else W.drop(a.id); } });
        });
        list.forEach(function (a) {
            if (W.reads(a.id)) steps.push(function () {
                return W.read(a.id).then(function (got) {
                    var c = got && got.filter(function (x) { return x.n && x.n.who; })[0];
                    if (c) store.own[c.n.who] = { app: a.id, cards: got.slice(0, 8) };        // for when that person is back
                });
            });
            if (APL.live && APL.live.hubContinue) steps.push(function () {
                return APL.live.hubContinue(a).then(function (rows) {
                    if (!rows) return;                                                       // not known yet: what was there stays
                    if (rows.length) store.hub[a.id] = rows.slice(0, 6).map(hubCard); else delete store.hub[a.id];
                });
            });
        });
        if (APL.mediaServer) steps.push(function () { return APL.mediaServer.refresh(); });
        return steps;
    }
    /* A card without a date (Smart Hub, a server's next episodes): the moment the launcher saw it move is its date. The
       first reading of a source tells nothing of the sort: those come after the dated ones, in their own order. */
    function notice() {
        var seen = {}, read = {}, now = Date.now(), ids = {}, channels = {};
        gather(true).forEach(function (e) {
            ids[e.app.id] = 1;
            if (e.c.kind === "channel") channels[mark("channel|" + e.name)] = 1;
            if (e.n.at || e.c.kind === "channel") return;
            var id = e.app.id + "|" + e.key, at = Math.round((e.c.progress || 0) * 100), was = store.seen[id];
            seen[id] = was && was[0] === at ? was : [at, was || store.read[e.app.id] ? now : 0];
        });
        apps().forEach(function (a) { if (ids[a.id] || store.read[a.id]) read[a.id] = 1; });
        if (ids["apl.media"] || store.read["apl.media"]) read["apl.media"] = 1;
        store.seen = seen;
        store.read = read;
        var here = {};
        if (sys.profiles) sys.profiles.list().forEach(function (p) { if (store.own[p.id]) here[p.id] = store.own[p.id]; });
        store.own = here;
        keep();
        // A channel taken out comes back once another one was watched
        var out = sys.pref("upNextHidden") || {}, back = Object.keys(out).filter(function (k) { return k.charAt(0) === "c" && !channels[k]; });
        if (!back.length) return;
        var copy = {};
        Object.keys(out).forEach(function (k) { if (back.indexOf(k) === -1) copy[k] = out[k]; });
        sys.setPref("upNextHidden", copy);
    }
    /* A kids profile: the age rating of what is in progress, asked once per title (kept 30 days by liveshelf.js) */
    function ages() {
        if (!kidAge() || !APL.live || !APL.live.learnAge) return Promise.resolve();
        return chain(gather(false).filter(function (e) {
            return e.c.kind !== "channel" && !has(e.n.age) && APL.live.ageKnown(e.n.title || e.c.title, e.n.year, e.n.type) === undefined;
        }).slice(0, MAX).map(function (e) { return function () { return APL.live.learnAge(e.n.title || e.c.title, e.n.year, e.n.type); }; }));
    }
    function popular() {
        var steps = streaming().slice(0, TONIGHT_APPS).map(function (a) {
            return function () {
                return APL.live.popular(a).then(function (items) {
                    if (!kidAge() || !items) return;
                    return chain(items.filter(function (it) { return it.tid && APL.live.tidAge(it) === undefined; })
                        .map(function (it) { return function () { return APL.live.learnTid(it); }; }));
                });
            };
        });
        return chain(steps);
    }
    function show() {
        changed();
        var now = cards();
        // Under the focus, only cards added after the ones there: nothing moves under a thumb
        var row = shownCards(), grown = row.length > 0 && row.length < now.length && row.every(function (c, i) { return JSON.stringify(c) === JSON.stringify(now[i]); });
        W.updateNext(now, grown);
    }
    /* Called by widgets.js once the row is up, and now and then when it is not (start-up, back from an app).
       tonightToo: the popular lists as well, asked only when the row is really looked at. */
    function refresh(tonightToo) {
        if (busy) return busy;
        var due = !sys.PREVIEW && Date.now() - readAt >= FRESH_MS, looked = tonightToo === true || W.showingNext();
        busy = (due ? chain(sources()) : Promise.resolve()).then(function () {
            if (!due || document.hidden) return;
            readAt = Date.now();
            notice();
            return ages();
        }).then(function () {
            if (due) show();
            return looked && !document.hidden ? popular().then(show) : null;
        }).then(function () { busy = null; }, function () { busy = null; });
        return busy;
    }

    /* ---------- on the Home Screen ---------- */
    function on() { return sys.pref("upNext") === true; }
    var moves = 0;               /* counts the moves of the focus: an answer that comes later knows it is late */
    function stand(app) { return { id: ID, name: APL.t("Up Next"), bg: app && app.bg, tile: app && app.tile }; }
    function forHome(i, app) {
        moves++;
        if (i !== 0 || !app || !on() || sys.pref("continueStyle") === "off") return null;
        return count() >= MIN_HOME ? stand(app) : null;
    }
    function open(app) {
        if (W.showingNext()) return W.focusCards();
        var list = cards();
        if (list.length) {
            if (W.openNext(app, stand(app), list)) global.setTimeout(refresh, 900);
            return true;
        }
        // Nothing known yet: read first, and open if the focus has not moved meanwhile
        var asked = moves;
        refresh(true).then(function () {
            if (moves === asked && !document.hidden && !/(^| )has-/.test(document.body.className) && cards().length) W.openNext(app, stand(app), cards());
        });
        return false;
    }

    /* ---------- a card ---------- */
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }
    function css(url) { return "url('" + String(url).replace(/'/g, "%27").replace(/[\r\n\\]/g, "") + "')"; }
    function appOf(id) {
        if (id === "apl.media") return APL.mediaServer.app();
        return allApps().filter(function (a) { return a.id === id; })[0] || null;
    }
    function badge(app) {
        var b = el("div", "upn__app"), tile = app && (APL.tileOf ? APL.tileOf(app) : app.tile);
        if (tile) b.style.backgroundImage = css(tile);
        else if (app && app.icon) { b.style.backgroundImage = css(app.icon); b.classList.add("upn__app--icon"); }
        else { b.style.backgroundColor = (app && app.accent) || "#2a2a2e"; b.textContent = String((app && app.name) || "?").charAt(0).toUpperCase(); }
        return b;
    }
    var HEADS = { next: APL.t("Up Next"), channel: APL.t("Last Channel"), tonight: APL.t("Tonight") };
    var made = {}, before = {};
    /* The row is drawn again when something changed: the cards that did not are the same elements, with their picture */
    function item(c, i) {
        if (i === 0) { before = made; made = {}; }
        var id = JSON.stringify(c), it = before[id];
        if (it) { made[id] = it; it.querySelector(".wdg__card").classList.remove("is-focused"); return it; }
        it = made[id] = el("div", "wdg__item upn");
        var logoOnly = c.kind === "channel" && !c.image, box = el("div", "wdg__card" + (c.kind === "channel" ? " wdg__card--channel" : ""));
        var pic = el("div", "wdg__pic"), txt = el("div", "upn__txt"), lines = el("div", "upn__lines");
        it.appendChild(el("div", "wdg__heading", HEADS[c.section]));
        pic.appendChild(el("div", "upn__name", c.title));               // until the picture comes, or if none does
        box.appendChild(pic);
        if (c.progress !== undefined) {
            var bar = el("div", "wdg__bar"), fill = el("i", "");
            fill.style.width = Math.max(2, Math.round(c.progress * 100)) + "%";
            bar.appendChild(fill);
            box.appendChild(el("div", "upn__shade"));
            box.appendChild(bar);
        }
        lines.appendChild(el("div", "upn__title", c.title));
        lines.appendChild(el("div", "upn__sub", c.sub));
        txt.appendChild(badge(appOf(c.app)));
        txt.appendChild(lines);
        it.appendChild(box);
        it.appendChild(txt);
        it._section = c.section;
        var images = (c.images || []).concat(c.images ? [] : [c.image]).concat(logoOnly ? [c.logo] : []).filter(Boolean);
        it._load = function () {
            it._load = null;
            (function next(n) {
                if (n >= images.length) return;
                var src = APL.artSize ? APL.artSize(images[n], "w780") : images[n], probe = new global.Image();
                probe.onload = function () {
                    pic.innerHTML = "";
                    pic.style.backgroundImage = css(src);
                    if (c.kind === "channel" && !logoOnly && images[n] === c.image && !c.images) box.classList.add("is-art");
                };
                probe.onerror = function () { next(n + 1); };
                probe.src = src;
            })(0);
        };
        return it;
    }
    /* The row slides by whole cards: the first one on screen is always at the same place */
    function slide(row, it, shift) {
        var i = Array.prototype.indexOf.call(row.children, it), first = Math.round(shift / STEP);
        if (i < first) first = i; else if (i > first + FIT - 1) first = i - FIT + 1;
        row.style.transform = first ? "translateX(" + (-first * STEP) + "px)" : "";
        return first * STEP;
    }
    /* What is on screen and next to it gets its picture; a heading over the first card and over each new kind */
    function seen(row, shift) {
        var first = Math.round(shift / STEP), was = "";
        [].forEach.call(row.children, function (it, i) {
            it.classList.toggle("is-head", i === first || it._section !== was);
            was = it._section;
            if (it._load && i <= first + FIT + 1) it._load();
        });
    }
    function shownCards() { var row = document.querySelector(".wdg--next .wdg__row"); return (row && row._cards) || []; }

    /* ---------- OK, and OK held ---------- */
    function run(c) {
        var app = c && appOf(c.app);
        if (!app) return;
        if (c.media) { APL.mediaServer.play(c.media); return; }
        if (c.launch) { W.launchWith(app, c.launch); return; }
        if (c.link) {
            if (sys.profiles) sys.profiles.noteLaunch(app.id);
            APL.toast(APL.t("Opening {name}…", { name: app.name }), true);          // it starts again to go there: a second or two
            APL.launchDeepLink(app.id, c.link).catch(function () { APL.openApp(app); });
            return;
        }
        APL.openApp(app);
    }
    function hide(c) {
        var all = sys.pref("upNextHidden") || {}, copy = {}, names = Object.keys(all);
        names.slice(Math.max(0, names.length - MAX_HIDDEN)).forEach(function (k) { copy[k] = all[k]; });
        c.keys.slice(0, 8).forEach(function (k) { copy[mark(k)] = c.section === "tonight" ? Date.now() : c.at || 0; });
        sys.setPref("upNextHidden", copy);
        gone();
    }
    function gone() { changed(); W.updateNext(cards(), true); }
    function menu(c, anchor) {
        var app = appOf(c.app), items = [];
        if (!app) return;
        items.push({ label: APL.t("Go to {app}", { app: app.name }), icon: "external", run: function () {
            W.leaveCards();
            if (c.media) APL.mediaServer.play(null); else APL.openApp(app);
        } });
        if (c.media) items.push({ label: APL.t("Mark as Watched"), icon: "check", run: function () {
            APL.mediaServer.played(c.media).then(gone,
                function () { APL.toast(APL.t("{server} did not answer.", { server: APL.mediaServer.name() })); });
        } });
        if (c.section === "tonight") items.push({ label: APL.t("Not Interested"), icon: "eyeOff", run: function () { hide(c); } });
        else items.push({ label: APL.t("Remove from Up Next"), icon: "eyeOff", run: function () {
            hide(c);
            APL.toast(c.section === "channel" ? APL.t("Removed from Up Next.") : APL.t("Removed from Up Next. It comes back when you watch it again."), true);
        } });
        APL.contextMenu.open(anchor.parentNode, items);              // under the title, which stays readable
    }

    /* ---------- when ---------- */
    function soon(ms) { global.setTimeout(function () { if (!document.hidden && on()) refresh(); }, ms); }
    if (sys.profiles) sys.profiles.onChange(function () { changed(); if (kidAge()) readAt = 0; soon(4000); });
    ["hiddenApps", "hubShelf", "liveShelf", "upNextHidden"].forEach(function (k) { sys.onPref(k, changed); });
    sys.onPref("upNext", function () { changed(); soon(300); });       // just turned on: the row is there on the way back to the Home Screen
    document.addEventListener("visibilitychange", function () {
        if (document.hidden) return;
        readAt = 0;                                                   // an app was used: read again, after the screen has settled
        changed();
        soon(4000);
    });
    // Once at start-up, Vetro up and the Home Screen drawn, so the row is there the next time
    soon(8000);

    APL.upNext = {
        ID: ID, cards: cards, count: count, refresh: refresh, changed: function () { readAt = 0; changed(); }, on: on, appOf: appOf, forHome: forHome, open: open,
        item: item, slide: slide, seen: seen, run: run, menu: menu, fold: fold, mark: mark, apps: apps, kidAge: kidAge
    };
})(window);
