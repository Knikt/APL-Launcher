/* ============================================================
   quiethours.js: Quiet Hours (2.1), free. Between two hours the volume stays under a limit (Settings > Sound).

   What it does with the volume, and when it leaves it alone, is in quietrules.js. Who watches it:
     the launcher in front   this page: a card says "Quiet Hours", and OK allows more until the end of the night
     Android                 the app itself, always (QuietHours.kt), and this page shows its card (android.js)
     LG, an app in front     the launcher's service (webos/service/quiet.js), told through luna, as for Home Alerts
     Samsung, an app in front   APL Overlay when it is there and hears the TV's volume (overlay/QuietHours.cs); it says
                             so in its data folder. Without it nobody can: the row in Settings says so.
   What was allowed, and the night already begun, is one small state { win, allowed, at }: the newest one counts, so an
   app opened or closed never brings the volume down a second time.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, RULES = APL.quietRules;
    if (APL.ccOverlay) return;                          // LG's Control Center over the apps: the service watches there
    var STORE = "apl.quiet", KEY = "quiet", CARD_MS = 8000;
    var link = null, st = RULES.state(), here = null, card = null, cardAt = 0, takes = false, fixed = false, turn = 0;
    try { st = RULES.state(JSON.parse(global.localStorage.getItem(STORE) || "null")); } catch (e) {}

    function t(s, v) { return APL.t(s, v); }
    sys.setDefault("quietHours", false);
    sys.setDefault("quietFrom", 22 * 60);
    sys.setDefault("quietUntil", 7 * 60);
    sys.setDefault("quietMax", 15);

    function on() { return !!sys.pref("quietHours"); }
    /* shift: for those who read the TV's own clock (clock.js); this page's dates are right already */
    function config(shift) { return { on: on(), from: +sys.pref("quietFrom"), until: +sys.pref("quietUntil"), max: +sys.pref("quietMax"), shift: shift || 0 }; }
    /* For those who watch with an app in front, with the sentences they show there */
    function abroad() {
        var c = on() ? config(APL.clock ? APL.clock.shift() : 0) : null;
        // Do Not Disturb: the volume comes down all the same, without a word
        if (c) {
            c.words = {};
            if (!sys.pref("dnd")) {
                c.words = { title: t("Quiet Hours"), start: limited(moment(c.until), t("Volume Up again: louder for tonight.")), allowed: t("Allowed for tonight.") };
                c.words.over = c.words.start;
            }
        }
        return { conf: c, state: st };
    }
    function keep(s) { st = s; sys.save(STORE, s); }
    function newer(s) { s = RULES.state(s); if (s.at > st.at) keep(s); }
    function clock(ts) { return APL.pin ? APL.pin.when(ts) : new Date(ts).toTimeString().slice(0, 5); }
    function moment(min) { var d = new Date(); d.setHours(0, min, 0, 0); return d.getTime(); }
    function hour(min) { return clock(moment(min)); }
    /* The quiet hours of now, or null */
    function now() { var c = RULES.clean(config()); return c && RULES.known(Date.now()) ? RULES.span(c, Date.now()) : null; }
    /* Android: the app itself is the one who knows */
    function sync() { var s = link && link.now && link.now(); if (s) newer(s); }
    function isAllowed() { sync(); var w = now(); return !!w && RULES.allowed(st, w, Date.now()); }

    /* ---------- the words ---------- */
    function limited(end, how) { return t("Volume limited to {n} until {time}.", { n: sys.pref("quietMax"), time: clock(end) }) + " " + how; }
    function text(what, end, ok) {
        return what === "allowed" ? t("Allowed for tonight.") : what === "fixed" ? t("The sound system has its own volume: the TV can't lower it.") :
               limited(end, ok ? t("OK: louder for tonight.") : t("Volume Up again: louder for tonight."));
    }
    function say(what, end) {
        if (what === "fixed") fixed = true;
        else if (what !== "allowed") fixed = false;
        // OK is the card's only when nobody was using the remote for something else
        takes = (what === "start" || what === "over") && (!APL.eco || !APL.eco.keyAt || Date.now() - APL.eco.keyAt() > 1500);
        card = { level: 2, key: KEY, ms: what === "allowed" ? 3500 : CARD_MS, color: "#5e5ce6", icon: "moon", title: t("Quiet Hours"), text: text(what, end, takes), ok: takes };
        cardAt = Date.now();
        if (!document.hidden && APL.bubble && !(APL.bubble.shown() === KEY && change())) APL.bubble.show(card);
        if (APL.settings && APL.settings.isOpen()) { APL.settings.refresh(); APL.settings.reload("quietHours"); }
    }
    /* The card is already there with other words: a new one, for its whole time */
    function change() { APL.bubble.hide(KEY); setTimeout(function () { if (card) APL.bubble.show(card); }, 560); return true; }
    if (APL.addHotkey) APL.addHotkey(function (code) {
        if (!takes || !APL.bubble || APL.bubble.shown() !== KEY || Date.now() - cardAt < 400) return false;
        if (code === APL.KEY.ENTER) { takes = false; allow(true); return true; }
        // An arrow: the remote is the Home Screen's again
        takes = card.ok = false;
        card.text = card.text.replace(t("OK: louder for tonight."), t("Volume Up again: louder for tonight."));
        APL.bubble.update(card);
        return false;
    });

    /* ---------- watching, while the launcher is in front ---------- */
    var engine = RULES.create({
        set: function (v) { sys.audio.setVolume(v); },
        say: function (what, end) { say(what, end); },
        save: function (s) { keep(s); tell(); }
    });
    function read() { engine.volume(sys.audio.getVolume(), sys.audio.isMute()); }
    function tell() { if (link && link.tell) link.tell(); }
    function mine() { return on() && !document.hidden && !(link && link.always); }
    function follow() {
        var me = ++turn;
        engine.stop();
        if (!mine()) return;
        // What was allowed over an app first, or the volume would come down again for nothing
        Promise.resolve(link && link.state ? link.state() : null).then(function (s) { if (s) newer(s); }, function () {}).then(function () {
            if (me !== turn || !mine()) return;
            if (!here) { here = true; if (sys.audio.watch) sys.audio.watch(function () { if (mine()) read(); }); }
            engine.volume(sys.audio.getVolume(), sys.audio.isMute());
            engine.configure(config(), st);
        });
    }
    function allow(yes) {
        var w = now();
        if (link && link.always) {
            sync();
            keep({ win: st.win, allowed: yes && w ? w[1] : 0, at: Date.now() });
            tell();
            if (yes) say("allowed", 0);
            return;
        }
        if (!mine()) return;
        engine.allow(yes);
        if (yes) say("allowed", 0); else if (APL.settings.isOpen()) APL.settings.reload("quietHours");
    }
    /* Another hour or another limit: a new start */
    function changed() {
        fixed = false;
        keep({ win: 0, allowed: 0, at: Date.now() });
        tell();
        follow();
        if (APL.settings) APL.settings.reload("quietHours");
    }
    ["quietHours", "quietFrom", "quietUntil", "quietMax"].forEach(function (k) { sys.onPref(k, changed); });
    sys.onPref("dnd", function () { if (on()) tell(); });
    document.addEventListener("visibilitychange", function () {
        if (link && link.seen) link.seen();
        follow();
    });

    /* ---------- Settings > Sound > Quiet Hours ---------- */
    function where() {
        if (link && link.always) return Promise.resolve([t("In every app"), t("The limit also holds while an app is open.")]);
        if (!link || !link.over) return Promise.resolve([t("In APL Launcher"), ""]);
        return link.over().then(function (yes) {
            return yes ? [t("In every app"), t("The limit also holds while an app is open.")]
                       : [t("In APL Launcher"), t("While an app is open, this TV stops APL Launcher: the limit waits until you come back to it. With APL Overlay it can hold in every app.")];
        }, function () { return [t("In APL Launcher"), ""]; });
    }
    function rows() {
        var out = [{ type: "toggle", label: t("Quiet Hours"), key: "quietHours",
                     desc: t("Between two hours, the volume comes down softly to a limit and stays there. Volume Up again, just after, allows more for the night.") }], times = [], i;
        if (!on()) return Promise.resolve(out);
        for (i = 0; i < 1440; i += 30) times.push([i, hour(i)]);
        out.push({ type: "choice", label: t("From"), key: "quietFrom", options: times, desc: t("When the quiet hours start.") });
        out.push({ type: "choice", label: t("Until"), key: "quietUntil", options: times, desc: t("When they end. Earlier than the start: the next morning.") });
        out.push({ type: "choice", label: t("Volume Limit"), key: "quietMax", options: [5, 8, 10, 12, 15, 20, 25, 30, 35, 40, 50].map(function (n) { return [n, String(n)]; }),
                   desc: t("The loudest it gets during the quiet hours.") });
        if (now()) out.push({ type: "pick", label: t("Allow for Tonight"), options: [[false, t("Off")], [true, t("On")]], get: isAllowed,
                              set: function (v, done) { allow(v); setTimeout(done, 60); }, desc: t("No limit until the end of these quiet hours. It comes back by itself the next time.") });
        return where().then(function (w) {
            var own = fixed || (link && link.fixed && link.fixed());
            out.push({ type: "info", label: t("Where It Works"), get: function () { return own ? t("Unavailable") : w[0]; },
                       desc: own ? t("The sound system has its own volume: the TV can't lower it.")
                                 : (w[1] ? w[1] + " " : "") + t("A sound system with its own volume is not changed.") });
            return out;
        });
    }

    APL.quietHours = {
        page: function (dynamic) {
            var p = dynamic(t("Quiet Hours"), rows, t("A limit for the volume between two hours, the night for example."));
            p.id = "quietHours"; p.icon = "moon";
            p.get = function () { return on() ? hour(+sys.pref("quietFrom")) + " - " + hour(+sys.pref("quietUntil")) : t("Off"); };
            return p;
        },
        /* What watches with an app in front: { always (it does it in front of the launcher too), tell(), seen(), state(): a promise,
           over(): a promise of "it can", now(): the state, at once, fixed() } */
        attach: function (l) { link = l; tell(); follow(); },
        abroad: abroad,
        cap: function (v) { return on() && now() && !isAllowed() ? Math.min(v, +sys.pref("quietMax")) : v; },      // a scene does not go over it (scenes.js)
        heard: function (what, end, s) { if (s) newer(s); say(what, end); },                 // android.js: said by the app
        /* APL Overlay: "0", or the same with the volume read here, for it to compare with its own */
        overlayExtra: function () {
            var a = abroad();
            if (!a.conf) return "0";
            a.vol = sys.audio.getVolume();
            return JSON.stringify(a);
        }
    };

    /* LG: as for Home Alerts, the page holds the subscription while it is on screen and the service stays out of it */
    function lg(P) {
        var sub = null, told = false;
        function tellIt() {
            var a = abroad();
            P.endSub(sub);
            sub = null;
            if (!a.conf) { if (told) P.service("quiet", { conf: null }).catch(function () {}); told = false; return; }
            told = true;
            if (document.hidden) P.service("quiet", a).catch(function () {});
            else sub = P.luna("luna://com.knikt.apllauncher.service/quiet", { subscribe: true, conf: a.conf, state: a.state }, function () {});
        }
        return {
            tell: tellIt,
            seen: function () { if (document.hidden) { P.endSub(sub); sub = null; } },          // back on screen: state() comes first, then tell()
            state: function () { return P.service("quiet", {}).then(function (r) { if (r && r.state) newer(r.state); if (!sub) tellIt(); return null; }, function () { if (!sub) tellIt(); return null; }); },
            over: function () { return Promise.resolve(true); },
            fixed: function () { return !!(sys.audio.isFixed && sys.audio.isFixed()); }
        };
    }
    /* Samsung: APL Overlay, when the one on this screen can and has found the TV's volume (its "quiet" file) */
    function samsung() {
        function file() { return APL.overlay.can("quiet").then(function (yes) { return yes ? APL.overlay.data("quiet") : ""; }).then(function (s) { return String(s || "").trim().split(";"); }); }
        return {
            tell: function () { if (APL.overlay.quiet) APL.overlay.quiet(APL.quietHours.overlayExtra()); },
            state: function () { return file().then(function (f) { return f.length > 3 ? { win: f[1], allowed: f[2], at: f[3] } : null; }); },
            over: function () { return file().then(function (f) { return f[0] === "1"; }); }
        };
    }
    var P = APL.platform;
    setTimeout(function () {                                                                  // the Home Screen first
        if (P && P.name === "webos") APL.quietHours.attach(lg(P));
        else if (!P && !global.APLAndroid && !sys.PREVIEW) APL.quietHours.attach(samsung());
        else if (!global.APLAndroid) follow();
    }, 4000);
})(window);
