/* ============================================================
   homealerts.js: Home Alerts (2.0). The doorbell, the washing machine, a door left open, an automation's words.

   Home Assistant says it, the bubble (bubble.js) shows it for a few seconds, over anything the launcher shows.
   Settings > Apps > Home Alerts turns it on and chooses which entities may speak: off, and nothing chosen, until
   then. The address and the token are the Home app's own (ha.js); the link goes from this screen to Home Assistant,
   nothing on the screen waits for a call. How an automation sends a text: docs/home-alerts.md.

   With an app in front, someone else has to listen (Show Over Apps):
     Samsung   APL Overlay (overlay/HomeAlerts.cs), told what to listen to by overlayExtra() (overlay.js)
     LG        the launcher's service (webos/service/homealerts.js), through luna (webos.js)
     Android   this page itself, which goes on behind the app: the bubble is drawn by Island.kt (android.js)
   The rules (what is worth an alert) are in alertrules.js.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, RULES = APL.alertRules;
    if (APL.ccOverlay) return;                        // LG's Control Center over the apps: the service speaks there
    var WAITS = [2000, 5000, 15000, 60000, 300000], PICTURE_MS = 2500, PING_MS = 60000;
    var link = null, ws = null, talk = null, rules = null, rulesFor = "", tries = 0, timer = 0, pings = 0;
    var hiddenAt = 0, shownAt = 0, refused = false, settle = 0;

    function t(s, v) { return APL.t(s, v); }

    sys.setDefault("homeAlerts", false);
    sys.setDefault("homeAlertsOver", true);
    sys.setDefault("homeAlertsText", true);           // the event of an automation: it says nothing by itself
    sys.setDefault("homeAlertsList", []);             // [{ id, kind, name }]: nothing until the user chooses it
    sys.setDefault("homeAlertsCamera", "");
    sys.setDefault("homeAlertsMinutes", 10);

    function access() { return global.CleanFrameHA && global.CleanFrameHA.access ? global.CleanFrameHA.access() : null; }
    function list() { var l = sys.pref("homeAlertsList"); return Array.isArray(l) ? l : []; }
    function on() { return !!(sys.pref("homeAlerts") && access() && (list().length || sys.pref("homeAlertsText"))); }
    function over() { return !!(sys.pref("homeAlertsOver") && !sys.pref("dnd")); }
    function config() {
        return { text: !!sys.pref("homeAlertsText"), minutes: sys.pref("homeAlertsMinutes"), camera: sys.pref("homeAlertsCamera"), items: list(),
                 words: { bell: t("Someone is at the door"), done: t("It has finished"), open: t("Open for {n} minutes"), long: t("Open for more than an hour") } };
    }
    /* What the one who listens under the apps is given, or null: nothing to do there */
    function abroad() {
        var a = on() && over() && access();
        if (!a) return null;
        var c = RULES.clean(config());
        c.url = a.url;
        c.token = a.token;
        return c;
    }

    /* ---------- the alert itself ---------- */
    function show(a) {
        if (APL.doorbell && APL.doorbell.take(a, behind())) return;       // (2.1) a doorbell chosen to show live (doorbell.js)
        var camera = a.camera, shown = false, wait = 0;
        delete a.camera;
        function put() {
            if (document.hidden) { if (behind()) link.over(a); return; }
            if (shown) APL.bubble.update(a); else APL.bubble.show(a);
            shown = true;
        }
        if (!camera || !talk) { put(); return; }
        // The picture first, if it comes quickly; otherwise the words, and the picture when it comes
        wait = setTimeout(put, PICTURE_MS);
        talk.call({ type: "auth/sign_path", path: "/api/camera_proxy/" + camera + "?width=512&height=288", expires: 60 }, function (ok, r) {
            var where = access(), path = ok && r && typeof r.path === "string" ? r.path : "";
            if (!where || path.indexOf("/api/camera_proxy/") !== 0) return;             // no such camera: the words alone
            var src = where.url + path;
            if (document.hidden) { clearTimeout(wait); a.picture = src; a.wide = true; put(); return; }
            var img = new Image();
            img.onload = function () { clearTimeout(wait); a.picture = src; a.wide = true; put(); };
            img.src = src;
        });
    }

    /* ---------- the link ---------- */
    /* Android: this page goes on behind the app in front, and the bubble can be drawn over it */
    function behind() { return !!(link && link.over && over() && link.allowed()); }
    function wanted() { return on() && (!document.hidden || behind()); }
    function engine() {
        var c = config(), id = JSON.stringify(c);
        if (rules && rulesFor === id) return rules;
        if (rules) rules.stop();
        rulesFor = id;
        // What happened while an app was in front has been told over it, when something could
        rules = RULES.create(c, show, function (ms) { return !!(link && link.covers && link.covers() && over() && hiddenAt && ms >= hiddenAt && ms <= shownAt); });
        return rules;
    }
    function close() {
        clearTimeout(timer);
        clearInterval(pings);
        var w = ws;
        ws = null; talk = null;
        if (rules) rules.stop();
        if (w) try { w.close(); } catch (e) {}
    }
    function later() {
        clearTimeout(timer);
        if (wanted()) timer = setTimeout(connect, WAITS[Math.min(tries++, WAITS.length - 1)]);
    }
    /* One link, for the alerts (r: their rules) or for a list in Settings: said(what, talk), gone() */
    function open(r, said, gone) {
        var a = access(), w, tk, quiet;
        if (!a) { gone("off"); return null; }
        try { w = new global.WebSocket(a.url.replace(/^http/i, "ws") + "/api/websocket"); } catch (e) { gone("off"); return null; }
        tk = RULES.session({ token: a.token, rules: r, send: function (m) { if (w.readyState === 1) w.send(JSON.stringify(m)); }, on: function (what) { clearTimeout(quiet); said(what, tk); } });
        quiet = setTimeout(function () { try { w.close(); } catch (e) {} }, 8000);
        w.onmessage = function (e) { if (typeof e.data === "string" && e.data.length < 8e6) tk.receive(e.data); };
        w.onclose = function () { clearTimeout(quiet); gone("closed"); };
        w.onerror = function () {};
        return { socket: w, talk: tk };
    }
    function connect() {
        close();
        if (!wanted()) return;
        var mine = open(engine(), function (what) {
            if (!mine || ws !== mine.socket) return;
            if (what === "ready") { tries = 0; talk = mine.talk; }
            else if (what === "admin" || what === "admin-ok") { if (refused !== (what === "admin")) { refused = what === "admin"; APL.settings.reload("homeAlerts"); } }
            else if (what === "refused") { close(); tries = WAITS.length - 1; later(); }      // asked again rarely: Home Assistant bans who insists
        }, function () { if (!mine || ws !== mine.socket) return; close(); later(); });
        if (!mine) return;
        ws = mine.socket;
        // A router that restarted leaves a link that says nothing: asked once a minute, only with the launcher on screen
        pings = setInterval(function () {
            if (document.hidden || !talk || ws !== mine.socket) return;
            var answered = false;
            talk.call({ type: "ping" }, function () { answered = true; });
            setTimeout(function () { if (!answered && ws === mine.socket) { close(); tries = 0; later(); } }, 10000);
        }, PING_MS);
    }
    function follow() { clearTimeout(timer); tries = 0; close(); if (wanted()) timer = setTimeout(connect, 300); }
    function changed() {
        if (link && link.tell) link.tell();
        follow();
    }

    document.addEventListener("visibilitychange", function () {
        if (document.hidden) hiddenAt = Date.now(); else shownAt = Date.now();
        if (ws && talk && behind()) return;                               // the same link goes on
        if (link && link.seen) link.seen();
        follow();
    });
    ["homeAlerts", "homeAlertsOver", "homeAlertsText", "homeAlertsList", "homeAlertsCamera", "homeAlertsMinutes", "dnd"].forEach(function (k) {
        sys.onPref(k, function () {
            if (k !== "homeAlerts" && !on() && !(k === "homeAlertsText" || k === "homeAlertsList")) return;
            clearTimeout(settle);
            settle = setTimeout(changed, 600);                              // several entities chosen in a row: told once
            if (k === "homeAlerts") APL.settings.reload("homeAlerts");
        });
    });

    /* ---------- Settings ---------- */
    var KINDS = {
        bell: { domains: /^(event|binary_sensor|button|input_button|input_boolean)$/, classes: /^(doorbell|occupancy|motion|sound|presence)$/,
                names: /bell|ring|ding|door|visitor|person|sonnette|porte|klingel|t[u\u00fc]r|timbre|puerta|campainha|porta|dzwon|zil|kap[\u0131i]|loceng|pintu/i },
        done: { domains: /^(binary_sensor|sensor|vacuum|input_boolean|switch)$/, classes: /^(running|power|enum|plug)$/,
                names: /wash|dry|dish|oven|vacuum|robot|print|lave|linge|s[e\u00e8]che|four|wasch|trock|sp[u\u00fc]l|ofen|lava|seca|horno|m[a\u00e1]quina|forno|pralk|suszar|zmywar|piek|[c\u00e7]ama|kurut|bula|f[i\u0131]r[i\u0131]n|basuh|pengering|ketuhar|rent|assec/i },
        open: { domains: /^(binary_sensor|cover|input_boolean)$/, classes: /^(door|window|garage_door|garage|gate|opening)$/,
                names: /door|window|garage|gate|porte|fen[e\u00ea]tre|portail|t[u\u00fc]r|fenster|tor|puerta|ventana|porta|janela|drzwi|okno|brama|kap[\u0131i]|pencere|pintu|tingkap|finestra/i }
    };
    function nameOf(s) { return RULES.text(s.attributes && s.attributes.friendly_name, 80) || String(s.entity_id); }
    /* The entities that could be of this kind, the likely ones first. At most 60: a list to read with a remote. */
    function candidates(kind, states) {
        var k = KINDS[kind], out = [];
        states.forEach(function (s) {
            var id = String(s && s.entity_id || ""), a = (s && s.attributes) || {}, d = id.split(".")[0], n = 0;
            if (!k.domains.test(d) || id.length > 180) return;
            if (d === "sensor" && (a.unit_of_measurement || /^-?[\d.]+$/.test(s.state) || !k.names.test(id + " " + nameOf(s)))) return;      // a number is not a state
            if (k.classes.test(a.device_class || "")) n += 4;
            else if (d === "binary_sensor" && a.device_class) return;                                                                             // smoke, a leak: something else
            if (k.names.test(id + " " + nameOf(s))) n += 5;
            if (d === "event" && kind === "bell") n += 2;
            if (d === "vacuum") n += 2;
            if (!n && !/^input_/.test(d)) return;
            out.push({ id: id, name: nameOf(s), rank: n });
        });
        return out.sort(function (a, b) { return b.rank - a.rank || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); }).slice(0, 60);
    }
    function chosen(kind) { return list().filter(function (i) { return i && i.kind === kind; }); }
    function isChosen(kind, id) { return chosen(kind).some(function (i) { return i.id === id; }); }
    function choose(kind, e) {
        var had = isChosen(kind, e.id), l = list().filter(function (i) { return !(i.kind === kind && i.id === e.id); });
        if (!had) { if (l.length >= 40) return; l.push({ id: e.id, kind: kind, name: e.name }); }
        sys.setPref("homeAlertsList", l);
    }
    /* Everything Home Assistant has, asked once when a list opens and kept two minutes for the next one */
    var all = { at: 0, states: null };
    function states() {
        if (all.states && Date.now() - all.at < 120000) return Promise.resolve(all.states);
        return new Promise(function (ok, no) {
            var over = false, mine;
            function end(e, l) { if (over) return; over = true; clearTimeout(late); if (mine) try { mine.socket.close(); } catch (x) {} if (e) no(new Error(e)); else ok(l); }
            var lost = t("Nothing came back. The screen could not reach Home Assistant, or its answer was blocked.");
            var late = setTimeout(function () { end(lost); }, 12000);
            mine = open(null, function (what, talk) {
                if (what === "refused") end(t("Home Assistant refused that token."));
                else if (what === "ready") talk.call({ type: "get_states" }, function (good, l) {
                    if (!good || !Array.isArray(l)) { end(lost); return; }
                    all = { at: Date.now(), states: l };
                    end(null, l);
                });
            }, function () { end(lost); });
        });
    }
    function kindRow(kind, label, desc, extra) {
        return { type: "dynamic", label: label, desc: desc, get: function () { var n = chosen(kind).length; return n ? String(n) : t("Off"); },
            load: function () {
                return states().then(function (all) {
                    var l = candidates(kind, all), known = {}, rows = extra ? extra(all) : [];
                    l.forEach(function (e) { known[e.id] = 1; });
                    l = chosen(kind).filter(function (e) { return !known[e.id]; }).concat(l);             // chosen, but gone or renamed since: it can still be taken off
                    if (!l.length) throw new Error(t("Home Assistant has nothing of this kind."));
                    if (rows.length) rows.push({ type: "section", label: t("Which Ones") });
                    return rows.concat(l.map(function (e) {
                        return { type: "info", label: e.name, desc: e.id, get: function () { return isChosen(kind, e.id) ? t("On") : t("Off"); },
                                 run: function (done) { choose(kind, e); done(); } };
                    }));
                });
            } };
    }
    function cameraRow(all) {
        var cams = all.filter(function (s) { return RULES.CAMERA.test(String(s && s.entity_id)); }).slice(0, 40).map(function (s) { return [s.entity_id, nameOf(s)]; });
        var c = sys.pref("homeAlertsCamera");
        if (c && !cams.some(function (x) { return x[0] === c; })) cams.push([c, c]);
        return cams.length ? [{ type: "choice", label: t("Camera"), key: "homeAlertsCamera", options: [["", t("No Camera")]].concat(cams), desc: t("Its picture shows in the alert, as it was when someone rang.") }] : [];
    }
    function minutesRow() {
        return [{ type: "choice", label: t("After"), key: "homeAlertsMinutes", options: [2, 5, 10, 15, 30, 60].map(function (n) { return [n, n + " min"]; }), desc: t("How long it may stay open before the alert.") }];
    }
    function rows() {
        if (!access()) return Promise.reject(new Error(t("Home Assistant is not set up")));
        var out = [{ type: "toggle", label: t("Home Alerts"), key: "homeAlerts", desc: t("Home Assistant tells you what happens at home, at the top of the screen, for a few seconds. Only what you choose here. Do Not Disturb keeps it quiet.") }];
        if (!sys.pref("homeAlerts")) return Promise.resolve(out);
        out.push(kindRow("bell", t("Doorbell"), t("The doorbell, or a sensor at the door. With a camera, its picture shows too."), cameraRow));
        if (APL.doorbell) out.push(APL.doorbell.row());                   // (2.1)
        out.push(kindRow("done", t("Appliance Finished"), t("The washing machine, the dryer, the dishwasher, the robot vacuum: an alert when it has finished.")));
        out.push(kindRow("open", t("Left Open"), t("A door, a window or the garage that stays open too long."), minutesRow));
        out.push({ type: "toggle", label: t("Texts From Automations"), key: "homeAlertsText",
                   desc: refused && sys.pref("homeAlertsText") ? t("Home Assistant gives this event to administrators only: use the token of an administrator's account.")
                                                              : t("A Home Assistant automation can show its own words here, with the event {event}.", { event: RULES.EVENT }) });
        if (link && link.allowed && !link.allowed()) out.push({ type: "action", label: t("Allow Over Other Apps"), icon: "sliders", run: link.ask, desc: t("The alerts also show for a few seconds over the app in front.") });
        else if (link && (!link.covers || link.covers())) out.push({ type: "toggle", label: t("Show Over Apps"), key: "homeAlertsOver", desc: t("The alerts also show for a few seconds over the app in front.") });
        out.push({ type: "action", label: t("Show an Example"), icon: "bell", desc: t("What an alert looks like, without waiting for one."), run: function () {
            var b = chosen("bell")[0];
            show({ level: 2, key: "ha:example", ms: 6000, color: "#0a84ff", icon: "bell", title: b ? b.name : t("Doorbell"), text: t("Someone is at the door"), camera: sys.pref("homeAlertsCamera") });
        } });
        return Promise.resolve(out);
    }

    APL.homeAlerts = {
        page: function (dynamic) {
            var p = dynamic(t("Home Alerts"), rows, t("The doorbell, the washing machine, a door left open: Home Assistant shows it on the screen, over the apps too."));
            p.id = "homeAlerts";
            return p;
        },
        /* android.js: { over(alert), allowed(): may it draw over the apps?, ask(): Android's own page for that } */
        attach: function (l) { link = l; follow(); },
        changed: function () { all.states = null; refused = false; changed(); },     // Home Assistant's address or token (ha.js)
        bells: function () { return chosen("bell"); }, states: states, machines: function (all) { return candidates("done", all); },      // (2.1) doorbell.js, activities.js
        /* APL Overlay is told what to listen to with an app in front ("0": nothing) */
        overlayExtra: function () { var c = abroad(); return c ? JSON.stringify(c) : "0"; }
    };

    /* LG: the service is told what to listen to, and keeps quiet as long as this page holds the subscription: it opens
       its own link when an app comes in front. It keeps the token in memory only. */
    function lg(P) {
        var sub = null, told = false;
        function tell() {
            var c = abroad();
            P.endSub(sub);
            sub = null;
            if (!c) { if (told) P.service("homeAlerts", { config: null }).catch(function () {}); told = false; return; }
            told = true;
            if (document.hidden) P.service("homeAlerts", { config: c }).catch(function () {});
            else sub = P.luna("luna://com.knikt.apllauncher.service/homeAlerts", { subscribe: true, config: c }, function () {});
        }
        return { tell: tell, covers: function () { return true; }, seen: function () { if (document.hidden) { P.endSub(sub); sub = null; } else tell(); } };
    }
    var P = APL.platform;
    if (P && P.name === "webos") { link = lg(P); setTimeout(link.tell, 5000); }
    else if (!P && !global.APLAndroid && !sys.PREVIEW) link = { tell: function () { APL.overlay.refresh(); }, covers: function () { return APL.overlay.isInstalled(); } };
    setTimeout(follow, 5000);                                            // the Home Screen first
})(window);
