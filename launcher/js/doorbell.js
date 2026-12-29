/* ============================================================
   doorbell.js: Live Doorbell (2.1, Supporter). When someone rings, the camera shows live in the corner, with Continue,
   Full Screen and, only if a lock or a script was chosen for that doorbell, Open the Door.

   It starts from Home Alerts (homealerts.js), which stays free and as it was: the card with a still picture. This file
   takes the alert of a doorbell chosen in Settings > Apps > Home Alerts > Live Doorbell, when it can show it live;
   anything else (another doorbell, no Supporter, nothing to draw it with) goes back to the free card.

   The card itself is livecard.js. Over the other apps:
     Android   the same card in a window of the launcher (LiveCard.kt, android/web/live.html), which pauses what plays
     Samsung   APL Overlay draws it (overlay/LiveCard.cs), told what to do by overlayExtra() (overlay.js)
     LG        the launcher's service keeps showing its words over the apps: live only in the launcher

   Opening the door: the lock or script chosen for that doorbell and nothing else, asked twice on the screen
   (livecard.js), never offered with a kids profile or with a PIN on the screen.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, H = APL.homeAlerts, C = APL.liveCard;
    if (!H || !C || APL.ccOverlay) return;
    var ENTITY = /^[a-z0-9_]{1,60}\.[a-z0-9_]{1,120}$/, HOW = { unlock: 1, open: 1, run: 1 };
    var over = null, cur = null;                       // over: what draws the card over the apps (android.js)

    function T(s, v) { return APL.t(s, v); }
    sys.setDefault("doorbellLive", false);
    sys.setDefault("doorbellList", []);                // [{ id: the doorbell, camera, cameraName, door: { id, how, name } }]: nothing until it is chosen
    sys.setDefault("doorbellPause", true);

    function supporter() { return !!(APL.account && APL.account.supporter()); }
    function list() { var l = sys.pref("doorbellList"); return Array.isArray(l) ? l.filter(function (x) { return x && ENTITY.test(x.id); }) : []; }
    function of(id) { return list().filter(function (x) { return x.id === id; })[0] || null; }
    function set(id, fields) {
        var x = of(id) || { id: id, camera: "", cameraName: "", door: null };
        Object.keys(fields).forEach(function (k) { x[k] = fields[k]; });
        sys.setPref("doorbellList", list().filter(function (y) { return y.id !== id; }).concat(x).slice(-12));
    }
    function on() { return !!(sys.pref("homeAlerts") && sys.pref("doorbellLive") && supporter()); }
    function access() { return global.CleanFrameHA && global.CleanFrameHA.access ? global.CleanFrameHA.access() : null; }

    /* Who holds the remote: a child, or nobody yet (a PIN is being asked) */
    function kid() { var p = sys.profiles.current(); return !!(p && +p.kid); }
    function locked() { return !!((APL.pin && APL.pin.busy()) || (APL.who && APL.who.isOpen())); }
    function door(x) {
        var d = x && x.door;
        return d && C.DOOR.test(d.id) && HOW[d.how] && (d.how === "run") === (d.id.indexOf("script.") === 0) && !kid() ? { id: d.id, how: d.how, name: String(d.name || d.id).slice(0, 80) } : null;
    }
    function words() {
        return { go: T("Continue"), close: T("Close"), full: T("Full Screen"), small: T("Smaller"), door: T("Open the Door"), ask: T("Open the door?"), cancel: T("Cancel"), open: T("Open"),
                 opening: T("Opening…"), opened: T("It is unlocked."), asked: T("Done."), unsure: T("No answer: check the door yourself."), refused: T("Home Assistant refused. The door was not opened."),
                 connecting: T("Connecting…"), live: T("Live"), pictures: T("Pictures"), nothing: T("The camera does not answer.") };
    }

    /* ---------- somebody rings ----------
       a: the alert of homealerts.js. behind: an app is in front, and the launcher may draw over it.
       false: not for here, the free card shows. */
    function take(a, behind) {
        var x = on() && a && typeof a.key === "string" ? of(a.key.replace(/^ha:/, "")) : null, who = access();
        if (!x || !C.CAMERA.test(x.camera) || !who) return false;
        return show({ key: a.key, title: a.title, text: a.text, icon: a.icon, color: a.color, camera: x.camera, door: door(x) }, who, behind);
    }
    function show(o, who, behind) {
        o.url = who.url; o.token = who.token; o.words = words(); o.ms = 60000;
        if (document.hidden) {
            if (!behind || !over || !over.allowed()) return false;
            o.pause = !!sys.pref("doorbellPause");
            o.light = document.body.classList.contains("theme-light");
            return over.show(o) !== false;
        }
        if (cur && cur.alive() && cur.key === o.key) { cur.again(); return true; }
        var shut = locked();
        o.buttons = !shut;
        if (shut) { o.door = null; o.ms = 20000; }                         // the pad keeps the remote: only the picture
        o.quiet = function () { return APL.eco && APL.eco.keyAt ? Math.max(0, 1200 - (Date.now() - APL.eco.keyAt())) : 0; };
        o.may = function () { return supporter() && !kid() && !locked(); };
        o.gone = function () { return !shut && locked(); };
        o.begin = function () { if (APL.trailer && APL.trailer.stop) APL.trailer.stop(); };     // one video at a time on a TV
        var card = C.show(o);
        if (card) cur = card;
        return !!card;
    }
    /* Home, the Control Center, the App Switcher: the card gives them the screen, and the key does what it does */
    APL.addHotkey(function (code) {
        var K = APL.KEY;
        if (cur && cur.alive() && APL.bubble.shown() === cur.key && (code === K.RED || code === K.GREEN || code === K.BLUE || code === K.MEDIA_PLAY_PAUSE)) cur.close();
        return false;
    });

    /* ---------- Settings > Apps > Home Alerts > Live Doorbell ---------- */
    function reach() {
        if (over) return over.allowed();
        return !APL.platform && !global.APLAndroid && !!(APL.overlay && APL.overlay.isInstalled && APL.overlay.isInstalled());
    }
    function nameOf(s) { return APL.alertRules.text(s.attributes && s.attributes.friendly_name, 80) || String(s.entity_id); }
    function sorted(l) { return l.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; }); }
    function bellPage(b) {
        return { type: "dynamic", label: b.name, icon: "bell", desc: T("Which camera shows when it rings, and what may open the door."),
            get: function () { var x = of(b.id); return x && x.camera ? x.cameraName || x.camera : T("No Camera"); },
            load: function () {
                return H.states().then(function (all) {
                    var x = of(b.id), cams = [], doors = [], rows;
                    all.forEach(function (s) {
                        var id = String(s && s.entity_id);
                        if (C.CAMERA.test(id) && cams.length < 60) cams.push([id, nameOf(s)]);
                        else if (/^lock\./.test(id) && C.DOOR.test(id)) {
                            doors.push([id + "|unlock", nameOf(s)]);
                            if ((s.attributes && +s.attributes.supported_features) & 1) doors.push([id + "|open", T("{name}, latch too", { name: nameOf(s) })]);
                        }
                        else if (C.DOOR.test(id) && doors.length < 80) doors.push([id + "|run", nameOf(s)]);
                    });
                    cams = sorted(cams);
                    doors.sort(function (a, c) { return (/^lock/.test(c[0]) ? 1 : 0) - (/^lock/.test(a[0]) ? 1 : 0) || (a[1] < c[1] ? -1 : 1); });      // the locks first
                    if (!cams.length) throw new Error(T("Home Assistant has nothing of this kind."));
                    if (x && x.camera && !cams.some(function (c) { return c[0] === x.camera; })) cams.push([x.camera, x.cameraName || x.camera]);
                    rows = [{ type: "pick", label: T("Camera"), options: [["", T("No Camera")]].concat(cams), desc: T("It shows live when this doorbell rings."),
                              shown: function () { var y = of(b.id); return y && y.camera ? y.cameraName || y.camera : T("No Camera"); },
                              get: function () { var y = of(b.id); return y ? y.camera : ""; },
                              set: function (v, done) { set(b.id, { camera: v, cameraName: (cams.filter(function (c) { return c[0] === v; })[0] || [])[1] || "" }); done(); } }];
                    if (!kid() && (doors.length || (x && x.door))) rows.push({ type: "pick", label: T("Open the Door"), options: [["", T("Not Offered")]].concat(doors),
                              desc: T("A lock, or a script of Home Assistant. The screen always asks a second time, and never offers it with a kids profile."),
                              shown: function () { var y = of(b.id); return y && y.door ? y.door.name : T("Not Offered"); },
                              get: function () { var y = of(b.id); return y && y.door ? y.door.id + "|" + y.door.how : ""; },
                              set: function (v, done) {
                                  var d = doors.filter(function (z) { return z[0] === v; })[0];
                                  set(b.id, { door: d ? { id: v.split("|")[0], how: v.split("|")[1], name: d[1] } : null });
                                  done();
                              } });
                    return rows;
                });
            } };
    }
    function rows() {
        var out = [{ type: "toggle", label: T("Live Doorbell"), key: "doorbellLive", desc: T("When someone rings, the camera shows live in the corner of the screen for a minute, instead of a still picture.") }];
        if (!sys.pref("doorbellLive")) return Promise.resolve(out);
        var bells = H.bells();
        out.push({ type: "section", label: T("Doorbells") });
        bells.forEach(function (b) { out.push(bellPage(b)); });
        out.push({ type: "section", label: T("When Someone Rings") });
        if (reach()) out.push({ type: "toggle", label: T("Pause What Plays"), key: "doorbellPause",
            desc: over ? T("The film stops when the doorbell rings, and goes on with Continue. If nobody answers, it stays paused.")
                       : T("The film stops when the doorbell rings, and goes on with Continue. If nobody answers, it stays paused. Only in the apps that say they are playing: APL TV does.") });
        out.push({ type: "action", label: T("Show an Example"), icon: "bell", desc: T("The camera of the first doorbell, live, as when someone rings."), run: example });
        return Promise.resolve(out);
    }
    function example() {
        var b = H.bells().filter(function (z) { var x = of(z.id); return x && x.camera; })[0], who = access();
        if (!b || !who) { APL.toast(T("Choose a camera first.")); return; }
        // Without the door: an example must open nothing
        if (!show({ key: "ha:example", title: b.name, text: T("Someone is at the door"), icon: "bell", color: "#0a84ff", camera: of(b.id).camera, door: null }, who)) APL.toast(T("Do Not Disturb is on."));
    }
    function row() {
        return { type: "action", label: T("Live Doorbell"), icon: "bell", next: true, desc: T("When someone rings, the camera shows live in the corner of the screen for a minute, instead of a still picture."),
            get: function () { return !supporter() ? T("Supporter") : sys.pref("doorbellLive") ? T("On") : T("Off"); },
            run: function () {
                APL.account.need(T("Live Doorbell"), function () {
                    if (!H.bells().length) { APL.toast(T("Choose your doorbell first, in the row above.")); return; }
                    rows().then(function (l) { APL.settings.push({ label: T("Live Doorbell"), icon: "bell", id: "doorbell", children: l, load: rows }); });
                });
            } };
    }

    /* ---------- APL Overlay, on Samsung: what to show live with an app in front ("0": nothing) ---------- */
    function overlayExtra() {
        if (!on() || !sys.pref("homeAlertsOver")) return "0";
        var bells = list().filter(function (x) { return C.CAMERA.test(x.camera); }).map(function (x) { return { id: x.id, camera: x.camera, door: door(x) }; });
        return bells.length ? JSON.stringify({ bells: bells, pause: !!sys.pref("doorbellPause"), words: words() }) : "0";
    }
    var wait = 0;
    function changed() {
        clearTimeout(wait);
        wait = setTimeout(function () { if (!APL.platform && !global.APLAndroid && !sys.PREVIEW && APL.overlay && APL.overlay.refresh) APL.overlay.refresh(); }, 800);
    }
    ["doorbellLive", "doorbellList", "doorbellPause"].forEach(function (k) {
        sys.onPref(k, function () { changed(); if (k === "doorbellLive") setTimeout(function () { APL.settings.reload("doorbell"); }, 0); });
    });
    sys.profiles.onChange(changed);                                       // a kids profile: no door
    if (APL.account) APL.account.onChange(function () { changed(); if (!supporter() && cur && cur.alive()) cur.close(); });

    APL.doorbell = {
        take: take, row: row, overlayExtra: overlayExtra,
        /* android.js: { show(card), allowed() } */
        attach: function (l) { over = l; }
    };
})(window);
