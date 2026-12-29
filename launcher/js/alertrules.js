/* ============================================================
   alertrules.js: what in Home Assistant is worth an alert on the screen (2.0), and the words of its WebSocket.

   No page and no storage in here: the launcher uses it (homealerts.js), and so does its LG service when an app is in
   front (webos/service/homealerts.js). APL Overlay has the same rules in C# (overlay/HomeAlerts.cs).

   Three kinds of alert, each on entities the user chose, and one on an event:
     bell    a binary sensor or a helper goes from off to on; an event, a button has a new time
     done    a machine that was busy for a minute at least is idle again (off, idle, finished, docked...)
     open    a door, a window, a garage stays open for the number of minutes chosen: told once each time
     text    an automation fires the event apl_launcher_notify (docs/home-alerts.md)
   Everything that comes from the server is checked and cut to size here.
   ============================================================ */
(function (global) {
    "use strict";

    var EVENT = "apl_launcher_notify", ITEMS = 40, BUSY_MS = 60000, FRESH_MS = 60000;
    var ID = /^[a-z0-9_]{1,60}\.[a-z0-9_]{1,120}$/, CAMERA = /^(camera|image)\.[a-z0-9_]{1,120}$/;
    var IDLE = /^(off|idle|ready|standby|stop|stopped|finish|finished|complete|completed|done|end|ended|program_ended|none|inactive|not_running|docked|returning|power_off|powered_off|closed|0)$/i;
    var UNKNOWN = /^(unknown|unavailable|)$/i;
    var OPEN = /^(on|open|opening)$/i;
    var LOOK = { bell: ["bell", "#0a84ff", 12000], done: ["washer", "#30d158", 8000], open: ["door", "#ff9f0a", 8000], text: ["home", "#64d2ff", 8000] };
    var ICONS = { bell: 1, door: 1, washer: 1, home: 1, info: 1, music: 1, lock: 1, leaf: 1, sun: 1, rain: 1, storm: 1, timer: 1, person: 1, phone: 1, shield: 1 };

    function str(v, n) { return typeof v === "string" || typeof v === "number" ? String(v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/^ +| +$/g, "").slice(0, n) : ""; }

    /* What the user chose: { url, token, text, minutes, camera, items: [{ id, kind, name }], words: { bell, done, open, long } } */
    function clean(c) {
        c = c && typeof c === "object" ? c : {};
        var w = c.words && typeof c.words === "object" ? c.words : {}, seen = {};
        return {
            text: c.text === true,
            minutes: Math.min(240, Math.max(1, Math.round(+c.minutes) || 10)),
            camera: CAMERA.test(c.camera) ? String(c.camera) : "",
            items: (Array.isArray(c.items) ? c.items : []).filter(function (i) {
                if (!i || !ID.test(i.id) || !LOOK[i.kind] || i.kind === "text" || seen[i.kind + i.id]) return false;
                return (seen[i.kind + i.id] = true);
            }).slice(0, ITEMS).map(function (i) { return { id: String(i.id), kind: String(i.kind), name: str(i.name, 80) || String(i.id) }; }),
            words: { bell: str(w.bell, 120), done: str(w.done, 120), open: str(w.open, 120), long: str(w.long, 120) }
        };
    }

    /* tell(alert) is given what APL.bubble.show takes, and the camera's entity.
       skip(ms): true when someone else has already told what happened at that time (the service, while an app was in front). */
    function create(config, tell, skip) {
        var conf = clean(config), was = {}, timer = 0;

        function alert(kind, o) {
            var look = LOOK[kind];
            tell({ level: 2, key: "ha:" + (o.key || kind), ms: o.ms || look[2], color: o.color || look[1], icon: o.icon || look[0],
                   title: o.title, text: o.text || "", camera: o.camera || "" });
        }
        function openText(ms) {
            var n = Math.round(ms / 60000);
            return n > 60 ? conf.words.long : conf.words.open.replace("{n}", String(Math.max(1, n)));
        }
        /* One state of one entity. first: how it is when the link opens, not something that has just happened. */
        function state(item, s, changed, first) {
            var key = item.kind + item.id, w = was[key], now = Date.now(), at;
            if (UNKNOWN.test(s)) return;                          // the device has gone for a moment: what it said last still holds
            if (!w) w = was[key] = { s: null, busy: 0, since: 0, told: 0 };
            var before = w.s;
            w.s = s;
            if (item.kind === "bell") {
                if (before === s || (first && (now - changed > 30000 || (skip && skip(changed))))) return;
                if (/^(event|button|input_button)\./.test(item.id)) {
                    at = Date.parse(s);                           // its state is the time of the last ring
                    if (!at || changed - at > FRESH_MS) return;   // an old one, given again after a restart of Home Assistant
                } else if (!/^on$/i.test(s)) return;
                alert("bell", { key: item.id, title: item.name, text: conf.words.bell, camera: conf.camera });
            } else if (item.kind === "done") {
                if (!IDLE.test(s)) { if (!w.busy) w.busy = changed; return; }
                at = w.busy;
                w.busy = 0;
                if (!at || changed - at < BUSY_MS || (first && skip && skip(changed))) return;
                alert("done", { key: item.id, title: item.name, text: conf.words.done });
            } else {
                if (!OPEN.test(s)) { w.since = 0; return; }
                if (w.since && before !== null && OPEN.test(before) && !first) return;
                w.since = changed;
                // Left open before the link: someone else has told it already if its time came while they were watching
                if (first && skip && w.told !== changed && skip(changed + conf.minutes * 60000)) w.told = changed;
            }
        }
        /* The doors: one timer, for the first of them whose time comes */
        function doors() {
            clearTimeout(timer);
            var now = Date.now(), next = 0;
            conf.items.forEach(function (item) {
                var w = item.kind === "open" && was["open" + item.id];
                if (!w || !w.since || w.told === w.since) return;
                var due = w.since + conf.minutes * 60000;
                if (due > now) { next = next ? Math.min(next, due) : due; return; }
                w.told = w.since;
                alert("open", { key: item.id, title: item.name, text: openText(now - w.since) });
            });
            if (next) timer = setTimeout(doors, Math.min(next - now + 50, 3600000));
        }
        return {
            conf: conf,
            /* A message of subscribe_entities: { a: { id: { s, lc } } } what there is, { c: { id: { "+": { s, lc } } } } what changed */
            entities: function (ev) {
                [["a", true], ["c", false]].forEach(function (part) {
                    var map = ev && ev[part[0]];
                    if (!map || typeof map !== "object") return;
                    conf.items.forEach(function (item) {
                        var x = Object.prototype.hasOwnProperty.call(map, item.id) ? map[item.id] : null;
                        if (x && !part[1]) x = x["+"];
                        if (!x || (typeof x.s !== "string" && typeof x.s !== "number")) return;
                        state(item, String(x.s).slice(0, 120), x.lc > 0 ? x.lc * 1000 : Date.now(), part[1]);
                    });
                });
                doors();
            },
            /* An automation's own words */
            text: function (d) {
                if (!conf.text || !d || typeof d !== "object") return;
                var title = str(d.title, 80), words = str(d.message, 240), sec = +d.seconds;
                if (!title && !words) return;
                alert("text", { key: "text:" + (str(d.tag, 60) || title || words), title: title || words, text: title ? words : "",
                                icon: Object.prototype.hasOwnProperty.call(ICONS, d.icon) ? d.icon : "", color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : "",
                                ms: sec > 0 ? Math.min(30, Math.max(3, sec)) * 1000 : 0, camera: CAMERA.test(d.camera) ? d.camera : "" });
            },
            stop: function () { clearTimeout(timer); timer = 0; }
        };
    }

    /* Home Assistant's side of the talk, whatever carries it: o { token, rules, send(object), on(what, detail) }.
       on: "ready", "refused" (the token), "admin" (this token may not hear the automations' event), "old" (before 2022.4). */
    function session(o) {
        var seq = 0, waits = {}, entities = 0, texts = 0, conf = o.rules && o.rules.conf;
        function call(msg, done) { msg.id = ++seq; if (done) waits[msg.id] = done; o.send(msg); return msg.id; }
        return {
            call: call,
            receive: function (m) {
                if (typeof m === "string") { try { m = JSON.parse(m); } catch (e) { return; } }
                if (Array.isArray(m)) { m.forEach(this.receive, this); return; }
                if (!m || typeof m !== "object") return;
                if (m.type === "auth_required") o.send({ type: "auth", access_token: o.token });
                else if (m.type === "auth_invalid") o.on("refused");
                else if (m.type === "auth_ok") {
                    if (conf && conf.items.length) entities = call({ type: "subscribe_entities", entity_ids: conf.items.map(function (i) { return i.id; }).filter(function (id, n, all) { return all.indexOf(id) === n; }) },
                                                                   function (ok) { if (!ok) o.on("old"); });
                    if (conf && conf.text) texts = call({ type: "subscribe_events", event_type: EVENT }, function (ok) { o.on(ok ? "admin-ok" : "admin"); });
                    o.on("ready");
                }
                else if (m.type === "event" && m.event && entities && m.id === entities) o.rules.entities(m.event);
                else if (m.type === "event" && m.event && texts && m.id === texts) o.rules.text(m.event.data);
                else if ((m.type === "result" || m.type === "pong") && waits[m.id]) { var f = waits[m.id]; delete waits[m.id]; f(m.type === "pong" || m.success === true, m.result); }
            }
        };
    }

    var RULES = { EVENT: EVENT, CAMERA: CAMERA, IDLE: IDLE, clean: clean, create: create, session: session, text: str };
    if (typeof module !== "undefined" && module.exports) module.exports = RULES;
    else (global.APL = global.APL || {}).alertRules = RULES;
})(typeof window !== "undefined" ? window : this);
