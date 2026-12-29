/* ============================================================
   wallposters.js: one's own films and series as the wallpaper (2.1, Supporter).

   The wide pictures of what is in the person's Jellyfin or Emby (the whole library, or the favorites) or in Up Next,
   with the title's logo, else its name, small at the bottom left. They take turns at the pace of Change the Wallpaper,
   every one once before any comes back.

   Jellyfin and Emby: mediaserver.js, already connected for Up Next, by profile; pictures are asked without its token.
   Up Next: the titles in progress (upnext.js), their picture on TMDB as for What's Popular (liveshelf.js).
   A kids profile only sees what is rated for its age.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t, W = APL.wallFeeds, A = APL.account;
    if (!W || !A) return;
    var AGAIN = 12 * 3600000, RETRY = 5 * 60000, WAIT = 15000;

    function name() { return T("My Films and Series"); }
    function server() { return !!(APL.mediaServer && APL.mediaServer.connected()); }
    function from() {
        var f = sys.pref("filmsFrom");
        return f === "next" || !server() ? "next" : f === "favorites" ? f : "library";
    }
    function kid() { var p = (sys.profiles && sys.profiles.current()) || {}, k = +p.kid; return k === 7 || k === 12 || k === 15 ? k : 0; }
    function key() { var p = (sys.profiles && sys.profiles.current()) || {}; return from() + "|" + (p.id || "") + "|" + kid(); }
    function ready() { return A.supporter() && (from() !== "next" || !!APL.upNext); }

    /* ---------- the titles, in the order they will show ---------- */
    var deck = null, up = { url: "", key: "", title: "", logo: "", old: [], asked: false, bad: false };
    function shuffled(l) {
        for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = l[i]; l[i] = l[j]; l[j] = x; }
        return l;
    }
    function titles() {
        if (from() === "next") {
            return Promise.resolve(APL.upNext.refresh && APL.upNext.refresh()).catch(function () {}).then(function () {
                return APL.upNext.cards().filter(function (c) { return c.section === "next" && c.title; }).map(function (c) { return { title: c.title, year: "", spare: c.media ? String(c.image || "").replace("maxWidth=780", "maxWidth=1920") : "" }; });
            });
        }
        var age = kid();
        return APL.mediaServer.wide(from() === "favorites").then(function (l) {
            return l.filter(function (x) { return !age || (x.age >= 0 && x.age <= age); });
        });
    }
    function deckOf() {
        var k = key(), t = Date.now();
        // Up Next moves on every day: its titles are read again at each change
        if (deck && deck.key === k && deck.left.length && k.indexOf("next") !== 0 && t - deck.at < AGAIN && t >= deck.at) return Promise.resolve(deck);
        return titles().then(function (l) {
            var was = deck && deck.key === k ? deck.seen : [];
            var left = l.filter(function (x) { return was.indexOf(x.title + x.year) === -1; });
            if (!left.length) { left = l; was = []; }
            left = shuffled(left);
            if (left.length > 1 && left[0].title === up.title) left.push(left.shift());
            return (deck = { key: k, at: t, left: left, seen: was });
        }, function (e) { if (deck && deck.key === k && deck.left.length) return deck; throw e; });
    }
    function saveDeck() { W.keep.put("kv", "films", { key: deck.key, at: deck.at, left: deck.left, seen: deck.seen }).catch(function () {}); }

    /* ---------- the picture ---------- */
    function picture(url) {
        var stop = global.AbortController ? new global.AbortController() : null, timer = global.setTimeout(function () { if (stop) stop.abort(); }, WAIT);
        return global.fetch(url, { credentials: "omit", signal: stop ? stop.signal : undefined }).then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.blob();
        }).then(function (b) {
            global.clearTimeout(timer);
            if (!/^image\//.test(b.type)) throw new Error("not a picture");
            return b;
        }, function (e) { global.clearTimeout(timer); throw e; });
    }
    /* A server that doesn't let its pictures be read: shown from its address then, and read again at the next start */
    function shown(url) {
        return new Promise(function (ok, no) {
            var im = new global.Image(), timer = global.setTimeout(function () { im.src = ""; no(new Error("timeout")); }, WAIT);
            im.onload = function () { global.clearTimeout(timer); ok(url); };
            im.onerror = function () { global.clearTimeout(timer); no(new Error("not a picture")); };
            im.src = url;
        });
    }
    function next(tries) {
        tries = tries || 0;
        return deckOf().then(function (d) {
            var one = d.left.shift();
            if (!one) { var e = new Error("empty"); e.empty = true; throw e; }
            d.seen.push(one.title + one.year);
            var art = one.image ? Promise.resolve(one) : APL.live && APL.live.wallOf ? APL.live.wallOf(one.title, one.year) : Promise.resolve(null);
            return art.then(function (a) {
                var url = (a && a.image) || one.spare;
                if (!url) throw new Error("no picture");
                return picture(url).catch(function () { return shown(url); }).then(function (b) {
                    var logo = (a && a.logo) || "";
                    put(d.key, b, one.title, logo);
                    saveDeck();
                    W.keep.put("kv", "film", { key: d.key, blob: b, title: one.title, logo: logo }).catch(function () {});
                });
            }).catch(function (e) { if (tries < 4 && d.left.length) return next(tries + 1); throw e; });
        });
    }
    function put(k, blob, title, logo) {
        if (up.url) up.old.push(up.url);
        up.url = typeof blob === "string" ? blob : global.URL.createObjectURL(blob);
        up.key = k; up.title = title; up.logo = logo; up.bad = false;
    }
    function draws() { return sys.pref("shelfWall") === "posters" && sys.pref("shelfArt") === "wall"; }
    function repaint() { if (draws()) APL.wallChange.repaint(); }
    /* The picture kept from last time first: it is there with the Home Screen */
    function start() {
        var k = key();
        up.asked = true;
        Promise.all([W.keep.get("kv", "film"), W.keep.get("kv", "films")]).catch(function () { return []; }).then(function (r) {
            var f = r[0], d = r[1];
            if (!deck && d && d.key === k && Array.isArray(d.left) && Array.isArray(d.seen)) deck = d;
            if (up.key === k && up.url) return null;
            if (f && f.key === k && f.blob) { put(k, f.blob, f.title, f.logo); return null; }
            return next();
        }).then(repaint, function () {
            up.bad = true;
            repaint();
            global.setTimeout(function () { up.asked = false; repaint(); }, RETRY);
        });
    }

    W.add("posters", {
        name: name, ready: ready,
        url: function () {
            if (up.key && up.key !== key()) {                         // another profile: nothing of the last one stays
                if (up.url) up.old.push(up.url);
                up.url = up.key = ""; up.asked = false; up.bad = false;
            }
            if (!up.url && !up.asked && ready()) start();
            return up.url || (up.bad ? "images/backdrops/dusk.jpg" : "");
        },
        next: function () { return next(); },
        settled: function () {
            var old = up.old.splice(0);
            if (old.length) global.setTimeout(function () { old.forEach(function (u) { global.URL.revokeObjectURL(u); }); }, 4000);
        },
        caption: function () { return up.url && up.key === key() ? { title: true, text: up.title, logo: up.logo } : null; },
        ask: function (then) {
            A.need(name(), function () { if (ready()) then(); }, function () { if (ready()) then(); });
        },
        instead: function () { return "pic:dusk"; }
    });
    function changed() {
        deck = null; up.asked = false; up.bad = false;
        if (!draws() || !ready()) return;
        next().then(repaint, function (e) { if (e.empty) APL.toast(from() === "next" ? T("Nothing in Up Next yet: start a film or a series in one of your apps.") : T("Nothing to show there yet.")); });
    }
    if (sys.profiles && sys.profiles.onChange) sys.profiles.onChange(function () { deck = null; up.asked = false; W.look(); });

    APL.wallFilms = {
        /* Settings › Appearance › Top Shelf: where they come from. Choosing one shows it */
        row: function () {
            var s = server() ? APL.mediaServer.name() : "", l = [];
            if (s) l.push(["library", T("{server}: Everything", { server: s })], ["favorites", T("{server}: Favorites", { server: s })]);
            l.push(["next", T("Up Next")]);
            return l.length < 2 ? null : { type: "pick", label: name(), options: l, get: from,
                shown: function () { var f = from(); return A.supporter() ? l.filter(function (o) { return o[0] === f; })[0][1] : T("Supporter"); }, set: function (v, done) {
                sys.setPref("filmsFrom", v);
                done();
                if (sys.pref("shelfWall") === "posters") changed(); else APL.wallChange.choose("posters");
            }, desc: T("What the wallpaper My Films and Series shows: the films and series of your own server, or the ones in Up Next, each with its title.") };
        },
        deck: function () { return deck; }
    };
})(window);
