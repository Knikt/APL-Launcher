/* ============================================================
   wallchange.js - the wallpaper that changes on its own (2.0).

   Settings › Appearance › Top Shelf › Change the Wallpaper: never, each time
   the Home Screen shows, every hour or every day. My Photos go round among the
   photos, the launcher's pictures among its pictures, its gradients among its
   gradients (someone who chose a plain gradient doesn't get a forest). Each one
   is seen once before any comes back.

   Which one is up now is kept apart from the settings ("apl.wallNow"): it
   changes on its own and is nobody's choice. Nothing is timed while the
   launcher is hidden; the change waits until nothing covers the Home Screen.

   APL.wallChange.photo()       the photo of the moment, for My Photos
   APL.wallChange.own(id)       the wallpaper shown for one of the launcher's own
   APL.wallChange.choose(id)    a wallpaper chosen by hand
   APL.wallChange.repaint()     the picture behind the Home Screen has changed
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var STORE = "apl.wallNow", state = null;

    function now() {
        if (!state) { try { state = JSON.parse(global.localStorage.getItem(STORE) || "null"); } catch (e) {} }
        if (!state || typeof state !== "object") state = {};
        return state;
    }
    function keep(s) { state = s; try { global.localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {} }
    function walled() { return sys.pref("shelfArt") === "wall"; }
    /* 2.1: a wallpaper that comes from somewhere (wallfeed.js), when it can show; without Supporter the free one in its place */
    function wanted() { var w = sys.pref("shelfWall"); return APL.wallFeeds ? APL.wallFeeds.real(w) : w; }
    function feed(id) { return APL.wallFeeds ? APL.wallFeeds.get(id) : null; }
    function family(id) { var m = /^(pic|grad):/.exec(String(id || "")); return m ? m[1] : ""; }

    /* The wallpapers that take turns with the one chosen */
    function turnOf(want) {
        if (feed(want)) return [];                                                  // 2.1: it knows what comes next (wallfeed.js)
        if (want === "photos") return APL.photos ? APL.photos.list().map(function (p) { return p.id; }) : [];
        var f = family(want);
        return f && APL.wallpapers ? APL.wallpapers.own().filter(function (id) { return family(id) === f; }) : [];
    }
    /* Every hour, every day: by the clock on the wall, so the day's picture is there in the morning */
    function period(mode) {
        var d = new Date();
        return mode === "hour" ? d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate() + " " + d.getHours() : mode === "day" ? d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate() : "";
    }
    function shuffled(l) {
        l = l.slice();
        for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = l[i]; l[i] = l[j]; l[j] = x; }
        return l;
    }
    /* The next one: { want, id, left: those not seen yet, at } */
    function following(want) {
        var all = turnOf(want), s = now(), up = s.want === want ? s.id : want;
        var left = (s.want === want && s.left || []).filter(function (id) { return all.indexOf(id) !== -1 && id !== up; });
        if (!all.length) return null;
        if (!left.length) { left = shuffled(all); if (left.length > 1) left = left.filter(function (id) { return id !== up; }); }
        var id = left.shift();
        return { want: want, id: id, left: left, at: period(sys.pref("wallChange")) };
    }

    function photo() {
        var s = now(), all = turnOf("photos");
        if (s.want === "photos" && all.indexOf(s.id) !== -1) return s.id;
        s = following("photos");
        if (!s) return "";
        keep(s);
        return s.id;
    }
    function own(id) {
        var s = now();
        return sys.pref("wallChange") !== "off" && s.want === id && turnOf(id).indexOf(s.id) !== -1 ? s.id : id;
    }

    /* Something else to show: only the picture changes (launcher.js repaintWall), and not under anything that covers it */
    var owed = false;
    function repaint() {
        if (!walled()) { owed = false; return; }
        owed = !(APL.repaintWall && APL.repaintWall());                          // under the screen saver too: the new one is there when it goes
        var fed = feed(wanted());
        if (fed) { if (!owed) { if (fed.settled) fed.settled(); APL.wallFeeds.look(); } if (APL.styles) APL.styles.wallChanged(); return; }
        if (!owed && APL.photos) APL.photos.keepOnly(photo());
        if (APL.styles) APL.styles.wallChanged();                                 // (2.1) icons in the wallpaper's color
    }

    function change() {
        var want = wanted(), fed = feed(want), next = following(want);
        if (fed) {
            if (!fed.next) return;
            fed.next().then(function () {
                if (wanted() !== want) return;
                keep({ want: want, id: "", left: [], at: period(sys.pref("wallChange")) });
                repaint();
            }, function () {});                                                     // its server is off: asked again at the next look, the picture stays
            return;
        }
        if (!next || next.id === now().id) { if (next) keep(next); return; }
        // A photo is read from the database first: the old one stays until the new one can take its place
        (want === "photos" ? APL.photos.loadWall(next.id) : Promise.resolve()).then(function () {
            if (wanted() !== want) return;
            keep(next);
            repaint();
        }, function () { keep(next); });
    }

    /* The gradients and pictures have no state until they first change: the one chosen counts as seen now */
    function due() {
        var mode = sys.pref("wallChange"), want = wanted(), s = now(), fed = feed(want);
        if (!walled() || (mode !== "hour" && mode !== "day") || (fed ? !fed.next : turnOf(want).length < 2)) return false;
        if (s.want !== want) { keep({ want: want, id: want === "photos" ? photo() : want, left: want === "photos" ? now().left : [], at: period(mode) }); return false; }
        return s.at !== period(mode);
    }
    function shown() {
        var want = wanted(), fed = feed(want);
        if (walled() && sys.pref("wallChange") === "show" && (fed ? fed.next : turnOf(want).length > 1)) change(); else tick();
    }
    function tick() {
        if (document.hidden) return;
        if (due()) change(); else if (owed) repaint();
        if (APL.sky && APL.sky.tick) APL.sky.tick();
    }

    /* From Settings or the page of photos */
    function choose(id) {
        var mode = sys.pref("wallChange"), photoId = /^user:(.+)$/.exec(id), fed = feed(id);
        if (fed && !fed.ready()) { fed.ask(function () { choose(id); }); return false; }
        if (fed) {
            if (fed.next && mode === "off") sys.setPref("wallChange", "day");       // a lot of pictures and never another one: as My Photos below
            keep({ want: id, id: "", left: [], at: period(sys.pref("wallChange")) });
        } else if (id === "photos") {
            if (!APL.photos || !APL.photos.list().length) { if (APL.photos) APL.photos.askForSome(); return false; }
            // My Photos and never: there would be only one, and nobody to say which
            if (mode === "off") sys.setPref("wallChange", "day");
            keep(following("photos"));
        } else if (photoId) {
            if (mode !== "off") sys.setPref("wallChange", "off");           // this one, and it stays
        } else keep({ want: id, id: id, left: [], at: period(mode) });
        sys.setPref("shelfWall", id);
        sys.setPref("shelfArt", "wall");
        if (id === "sky" && APL.sky && APL.sky.chosen) APL.sky.chosen();
        if (APL.restyleArt) APL.restyleArt();
        if (fed) APL.wallFeeds.look();
        else if (APL.photos) APL.photos.keepOnly(photoId ? photoId[1] : photo());
        if (APL.styles) APL.styles.wallChanged();
        return true;
    }
    /* Change the Wallpaper was set: one photo alone becomes My Photos, starting with that one */
    function moded() {
        var mode = sys.pref("wallChange"), one = /^user:(.+)$/.exec(sys.pref("shelfWall") || "");
        if (mode !== "off" && one) { keep({ want: "photos", id: one[1], left: [], at: period(mode) }); sys.setPref("shelfWall", "photos"); }
        else if (mode === "off" && sys.pref("shelfWall") === "photos" && photo()) sys.setPref("shelfWall", "user:" + photo());
        else { var s = now(); s.at = period(mode); keep(s); }
        if (walled() && APL.restyleArt) APL.restyleArt();
    }
    /* Photos were deleted: the wallpaper doesn't stay on one of them */
    function gone(ids) {
        var want = sys.pref("shelfWall") || "", one = /^user:(.+)$/.exec(want);
        if (one ? ids.indexOf(one[1]) !== -1 : want === "photos" && (ids.indexOf(now().id) !== -1 || !APL.photos.list().length)) {
            if (one || !APL.photos.list().length) sys.setPref("shelfWall", "pic:dusk");
            if (walled() && APL.restyleArt) APL.restyleArt();
        }
    }

    if (!APL.ccOverlay) {
        // Once a minute is enough for an hour's or a day's change, and for the sky's
        global.setInterval(tick, 60000);
        document.addEventListener("visibilitychange", function () { if (!document.hidden) global.setTimeout(shown, 600); });
    }

    APL.wallChange = { photo: photo, own: own, choose: choose, moded: moded, gone: gone, repaint: repaint, tick: tick };
})(window);
