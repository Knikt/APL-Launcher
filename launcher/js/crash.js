/* ============================================================
   crash.js: "Oops! APL Launcher stopped", and Send a Report.

   While it runs, the launcher keeps its last lines (APL.log, its own
   errors and warnings) and what it was doing in a small note on the
   screen, the black box. Leaving the screen, an update or the TV turned
   off are written in it too. At the next start, the note says whether
   the launcher stopped while it was on screen. On Android the app also
   says why (Crash.kt): the error, its page stopped, or Android's reason.

   Then a box asks: Send, Always Send, Show the Report, Don't Send
   (Settings > Support > Crash Reports: Ask, Always Send, Never). It asks
   once a day at most, and only on the Home Screen with nothing open: a
   home screen is on all day, and must not get in the way.

   Also from here: Settings > Support > Send a Report, a start that
   never reached the Home Screen (diag.js), and an update that did not
   start (boot.js went back to the version before it).

   A report goes to APL TV's relay, which opens an issue in the
   developer's private repository: no GitHub key in the launcher.
   Passwords, addresses and the names given to profiles are cut out here,
   before anything is shown or sent, and once more by the relay.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL = global.APL || {};
    var RELAY = "https://apl-tv-crash.apl-tv.workers.dev";
    // Not "apl.": these are not settings, they stay out of the settings copy and of the phone's file
    var BOX = "aplbox", TICK = "aplbox.t", STOPS = "aplstops", ASKED = "aplasked", DB = "aplbox";
    var DAY = 86400000, MIN = 60000;
    var N = global.APLAndroid || null;

    /* Only the Home Screen's page: LG's Control Center over the apps is a page of its own, with another life */
    var ALONE = !!APL.ccOverlay || (function () { try { return !!(N && N.overlay && N.overlay()); } catch (e) { return false; } })();

    function t(text, vars) { return APL.t ? APL.t(text, vars) : String(text).replace(/\{(\w+)\}/g, function (m, k) { return vars && k in vars ? vars[k] : m; }); }
    function read(k) { try { return JSON.parse(global.localStorage.getItem(k) || "null"); } catch (e) { return null; } }
    function write(k, v) { try { global.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); return true; } catch (e) { return false; } }
    function drop(k) { try { global.localStorage.removeItem(k); } catch (e) {} }

    /* ---------- the log: the last 200 lines, in memory ---------- */
    var logs = [], changed = false, errors = 0;
    function redact(s) {
        return String(s)
            .replace(/((?:user(?:name)?|pass(?:word)?|token|key|api_?key|secret|sig(?:nature)?|auth|access_token)["']?\s*[=:]\s*["']?)([^&\s"',;}]+)/gi, "$1***")
            .replace(/\bBearer\s+\S+/gi, "Bearer ***")
            .replace(/\beyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, "***")
            .replace(/\/\/[^\/\s"@]+@/g, "//***@")
            .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "***")
            .replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, "***");
    }
    function log(m) {
        logs.push(new Date().toTimeString().slice(0, 8) + " " + redact(m).replace(/\s*[\r\n]+\s*/g, " | ").slice(0, 300));
        if (logs.length > 200) logs.splice(0, logs.length - 200);
        changed = true;
    }
    APL.log = log;

    function said(x) {
        if (x && x.message) return x.message + (x.stack ? " | " + String(x.stack).split("\n").slice(1, 3).join(" | ").trim() : "");
        return String(x);
    }
    ["warn", "error"].forEach(function (k) {
        var c = global.console, f = c && c[k];
        if (!f || ALONE) return;
        c[k] = function () {
            try { if (errors++ < 60) log(k + ": " + Array.prototype.map.call(arguments, said).join(" ")); } catch (e) {}
            return f.apply(c, arguments);
        };
    });
    function file(u) { return String(u || "").replace(/[?#].*$/, "").replace(/^.*\//, ""); }
    global.addEventListener("error", function (e) {
        var el = e && e.target;
        if (el && el !== global && el.tagName) {                    // a script or a style that did not load
            if (/^(SCRIPT|LINK)$/.test(el.tagName)) log("not loaded: " + file(el.src || el.href));
            return;
        }
        if (!e || !e.message || /^(Uncaught )?ResizeObserver loop/i.test(e.message) || errors++ > 60) return;
        log("script error: " + e.message + " (" + file(e.filename) + ":" + (e.lineno || 0) + ")");
    }, true);
    global.addEventListener("unhandledrejection", function (e) {
        if (errors++ > 60) return;
        log("promise: " + said(e && e.reason));
    });

    /* ---------- what is on screen ---------- */
    var PANELS = [["controlCenter", "Control Center"], ["pin", "PIN"], ["who", "Who's Watching"], ["switcher", "App Switcher"], ["contextMenu", "an app's menu"],
                  ["settings", "Settings"], ["search", "Search"], ["sources", "Sources"], ["today", "Today"], ["tonight", "Tonight"],
                  ["profilesUI", "Profiles"], ["folders", "a folder"]];
    function isOpen(o) { try { return !!(o && ((o.isOpen && o.isOpen()) || (o.busy && o.busy()))); } catch (e) { return false; } }
    function saver() { try { return !!(APL.screensaver && APL.screensaver.isActive && APL.screensaver.isActive()); } catch (e) { return false; } }
    function screen() {
        if (!global.APL_HOME_UP) return "starting";
        if (saver()) return "Screen Saver";
        try { if (APL.trailer && APL.trailer.playing && APL.trailer.playing()) return "a trailer"; } catch (e) {}
        for (var i = 0; i < PANELS.length; i++) if (isOpen(APL[PANELS[i][0]])) return PANELS[i][1];
        if (isOpen(global.CleanFrameHomeApp)) return "Home";
        return "Home Screen";
    }
    function memory() {
        var out = [], m;
        try { m = global.tizen.systeminfo.getAvailableMemory(); if (m) out.push("free " + Math.round(m / 1048576) + " MB"); } catch (e) {}
        try { m = global.performance.memory; if (m.usedJSHeapSize) out.push("page " + Math.round(m.usedJSHeapSize / 1048576) + " of " + Math.round(m.jsHeapSizeLimit / 1048576) + " MB"); } catch (e) {}
        return out.join(", ");
    }
    // The remote: when it was last used, and which key for the few that say something. Never what is typed
    var KEYS = { 37: "Left", 38: "Up", 39: "Right", 40: "Down", 13: "OK", 10009: "Back", 461: "Back", 27: "Back", 10182: "Exit", 10252: "Play/Pause" };
    var EXIT = 10182, keyAt = 0, key = 0;
    global.addEventListener("keydown", function (e) { keyAt = Date.now(); key = KEYS[e.keyCode] ? e.keyCode : 1; }, true);

    function running() { return String((global.APL_UPDATE && global.APL_UPDATE.running) || (global.APL_BUILD && global.APL_BUILD.version) || ""); }
    function installed() { return String((global.APL_UPDATE && global.APL_UPDATE.installed) || (global.APL_BUILD && global.APL_BUILD.version) || ""); }

    /* ---------- the black box ----------
       In local storage, and shorter in a small database: the TVs' browser writes local storage to the disk about once a
       minute, so a launcher closed soon after it left the screen would still read "on screen"; what the database has is
       there at once. The newer of the two is read. With nothing new, only the time is written, once a minute. */
    var started = Date.now(), end = "", expect = null, backAt = 0, wrote = 0, at = "";
    var prev = null, db = null, waiting = [];

    function newest(o, tick) {
        if (o && o.v === 1 && (!prev || o.at > prev.at)) {
            if (prev && prev.started === o.started && prev.lines && o.lines) {        // the database's lines are the last ones only
                var k = prev.lines.indexOf(o.lines[0]);
                o.lines = (k >= 0 ? prev.lines.slice(0, k) : []).concat(o.lines);
            }
            prev = o;
        }
        if (tick && prev && tick.started === prev.started && tick.at > prev.at) { prev.at = tick.at; prev.idle = tick.idle; prev.saver = tick.saver; }
    }
    function readyNow() { var l = waiting; waiting = null; if (l) l.forEach(function (fn) { fn(); }); }
    function ready(fn) { if (waiting) waiting.push(fn); else fn(); }

    if (ALONE) readyNow();
    else {
        newest(read(BOX), read(TICK));
        // Read once: the same stop must not be told again at the next start
        drop(BOX); drop(TICK);
        setTimeout(readyNow, 1500);
        try {
            var rq = global.indexedDB.open(DB, 1);
            rq.onupgradeneeded = function () { rq.result.createObjectStore("box"); };
            rq.onerror = readyNow;
            rq.onsuccess = function () {
                try {
                    var st = rq.result.transaction("box", "readwrite").objectStore("box"), g = st.get("last"), k = st.get("tick");
                    k.onsuccess = function () {
                        try {
                            var o = g.result, was = prev && prev.started;
                            // local storage may still hold a session already looked at: its removal had not reached the disk
                            if (o && o.seen && was && was <= o.seen) prev = null;
                            if (waiting) newest(o, k.result);
                            st.put({ seen: Math.max((prev && prev.started) || 0, (o && o.seen) || 0) }, "last");
                            st.delete("tick");
                        } catch (e) {}
                        db = rq.result;
                        readyNow();
                    };
                    k.onerror = readyNow;
                } catch (e) { readyNow(); }
            };
        } catch (e) { readyNow(); }
    }
    function keep(name, o) {
        if (!db) return;
        try { var tx = db.transaction("box", "readwrite"); tx.objectStore("box").put(o, name); if (tx.commit) tx.commit(); } catch (e) {}
    }
    function idle() { return Date.now() - Math.max(keyAt, started); }
    function save() {
        if (ALONE) return;
        changed = false; wrote = Date.now();
        var o = { v: 1, started: started, at: wrote, shown: !document.hidden, end: end, up: !!global.APL_HOME_UP, version: running(), shell: installed(),
                  idle: idle(), saver: saver(), key: key, back: backAt, expect: expect, mem: memory(), screen: screen(), lines: logs.slice(-150) };
        if (!write(BOX, o)) { o.lines = o.lines.slice(-40); write(BOX, o); }
        o.lines = o.lines.slice(-40);
        keep("last", o);
    }
    function tick() {
        wrote = Date.now();
        var o = { started: started, at: wrote, idle: idle(), saver: saver() };
        write(TICK, o);
        keep("tick", o);
    }
    if (!ALONE) {
        setInterval(function () {
            var s = screen();
            if (s !== at) { if (at) log("on screen: " + s); at = s; }
            if (changed) save();
            else if (!document.hidden && Date.now() - wrote > MIN) tick();
        }, 5000);
        document.addEventListener("visibilitychange", function () {
            log(document.hidden ? "left the screen" : "back on screen");
            if (!document.hidden) { backAt = Date.now(); expect = null; }
            save();
        });
        global.addEventListener("online", function () { log("network: on"); });
        global.addEventListener("offline", function () { log("network: off"); });
        // The page loads again (an update, another language) or the screen closes it: no stop without warning
        global.addEventListener("pagehide", function () { if (!end) end = "unload"; save(); });
        // A page the browser kept and shows again lives on
        global.addEventListener("pageshow", function (e) { if (e && e.persisted) { end = ""; save(); } });
    }

    /* ---------- what a report must not say ---------- */
    var KNOWN = /(^|\.)(github\.com|githubusercontent\.com|themoviedb\.org|tmdb\.org|youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|googleapis\.com|fanart\.tv|apple\.com|mzstatic\.com|open-meteo\.com|espn\.com|wikipedia\.org|wikimedia\.org|playstation\.com|xbox\.com|nintendo\.com|aplsuite\.com|apl-tv\.workers\.dev)$/i;
    /* The names given to the profiles and folders, and what connects to the services of the home */
    function privateWords() {
        var words = [];
        function take(v) { v = String(v == null ? "" : v); var h = /^[a-z][a-z0-9+.-]*:\/\/([^\/:?#]+)/i.exec(v); if (h) words.push(h[1]); if (v.length > 2 && !/^(true|false|null)$/.test(v)) words.push(v); }
        // The name of a person or of a folder, however short ("Jo"): but a lone sign would cut the report to pieces
        function name(v) { v = String(v == null ? "" : v).trim(); if (/[a-z0-9]|[^\x00-\x7f]/i.test(v)) words.push(v); }
        function leaves(o) { if (o && typeof o === "object") Object.keys(o).forEach(function (k) { leaves(o[k]); }); else if (typeof o === "string" && o.length > 4) take(o); }
        try {
            ((read("apl.profiles") || {}).list || []).forEach(function (p) { if (p) name(p.name); });
            for (var i = 0; i < global.localStorage.length; i++) {
                var k = global.localStorage.key(i);
                if (/^apl\.(ha\.conn|media\.conn|album\.conn|account|plan|keysTyped|remoteToken|today\.secret)/.test(k)) leaves(read(k));
                if (/^apl\.prefs(\.|$)/.test(k)) ((read(k) || {}).folders || []).forEach(function (f) { if (f) name(f.name); });
            }
        } catch (e) {}
        return words.sort(function (a, b) { return b.length - a.length; });        // the longest first: an address before its server
    }
    function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    function masker() {
        var words = privateWords().map(function (w) { return new RegExp((/^\w/.test(w) ? "\\b" : "") + esc(w) + (/\w$/.test(w) ? "\\b" : ""), "g"); });
        return function (s) {
            s = redact(s).replace(/(\b[a-z][a-z0-9+.-]*:\/\/)([^\/\s"'?#<>|)]+)([^\s"'<>|)]*)/gi, function (all, scheme, host, path) {
                if (/^(file|blob|data)/i.test(scheme)) return scheme + "../" + file(path);
                host = host.replace(/:\d+$/, "");
                // A picture's address or a video's tells what is watched: the service alone. Whole for the launcher's own places
                return !KNOWN.test(host) ? scheme + "***" : scheme + host + (/(^|\.)(github\.com|githubusercontent\.com|aplsuite\.com|apl-tv\.workers\.dev)$/.test(host) ? path.replace(/[?#].*$/, "") : path.length > 1 ? "/..." : "");
            });
            words.forEach(function (re) { s = s.replace(re, "***"); });
            return s.replace(/(^|[^\d.])(?!127\.)\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/g, "$1***")
                    .replace(/\b(?:[a-z0-9-]+\.)+(?:local|lan|home|internal)(?::\d{2,5})|\b(?:[a-z0-9-]+\.)+(?:local|lan|duckdns\.org)\b/gi, "***");
        };
    }

    /* ---------- the screen it runs on ---------- */
    function platform() { return N ? "android" : APL.platform && APL.platform.name === "webos" || global.webOSSystem || global.PalmSystem ? "webos" : global.tizen ? "tizen" : "preview"; }
    function info() { try { return JSON.parse(N.info() || "{}") || {}; } catch (e) { return {}; } }
    function model() {
        try {
            if (N) { var o = info(); return (String(o.model).toLowerCase().indexOf(String(o.manufacturer).toLowerCase()) === 0 ? "" : o.manufacturer + " ") + o.model; }
            var s = global.webOSSystem || global.PalmSystem;
            if (s) return JSON.parse(s.deviceInfo || "{}").modelName || "";
            var p = global.webapis.productinfo;
            try { return p.getRealModel(); } catch (e) { return p.getModel(); }
        } catch (e) { return ""; }
    }
    function os() {
        var more = "";
        try { more = global.webapis.productinfo.getFirmware(); } catch (e) {}
        return ((more ? more + ", " : "") + String(global.navigator.userAgent || "")).slice(0, 160);
    }
    function apk() { return N ? String(info().version || "") + (global.APL_STORE ? " store" : "") : ""; }
    function native() { try { return N && N.crashReport ? JSON.parse(N.crashReport() || "{}") || {} : {}; } catch (e) { return {}; } }
    // The app's own last lines, the run before included: only when a report is made (Crash.kt log)
    function nativeLog() { try { return N && N.crashLog ? JSON.parse(N.crashLog() || "[]") || [] : []; } catch (e) { return []; } }
    function done() { try { if (N && N.crashDone) N.crashDone(); } catch (e) {} }

    function span(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 120 ? s + " s" : Math.round(s / 60) + " min"; }
    function newId() { var s = ""; while (s.length < 16) s += Math.random().toString(36).slice(2); return s.slice(0, 16); }
    /* Six letters and numbers to give with the problem, or to have the report erased. (2.1.3) Every report has one, written in it */
    function newCode() { var c = ""; while (c.length < 6) c += "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".charAt(Math.floor(Math.random() * 32)); return c; }
    function report(p, mask, more) {
        var r = { app: "APL Launcher", id: newId(), version: (p && p.version) || running(), installed: (p && p.shell) || installed(), apk: apk(),
                  platform: platform(), model: model(), os: os(), lang: String(APL.lang || APL.locale || "").slice(0, 8),
                  kind: "closed", why: "", reason: "", memory: "", upFor: p ? Math.max(0, Math.round((p.at - p.started) / 1000)) : 0,
                  when: p ? new Date(p.at).toISOString() : "", screen: p ? p.screen || "" : "", playing: "",
                  lines: ((p && p.lines) || []).map(mask), serviceLines: [] };
        Object.keys(more).forEach(function (k) { r[k] = more[k]; });
        r.code = r.code || newCode();
        r.reason = mask(r.reason).slice(0, 6000);
        r.memory = ("code " + r.code + (r.memory ? " · " + mask(r.memory) : "")).slice(0, 300);        // the relay shows it whole
        return r;
    }

    /* ---------- what happened last time ----------
       A report, or null when the launcher left the screen normally. A home screen is there whenever the TV is turned off:
       with no reason given, only a stop soon after the remote was used, and soon opened again, is told. */
    var IMPORTANCE = { 100: "on screen", 125: "foreground service", 200: "visible", 230: "perceptible", 300: "service", 400: "in the background" };
    function last() {
        var p = prev, a = native(), java = a.crash || null, page = a.page || null, exit = a.exit || null;
        function not(why) { log("the last session: " + why + ", nothing to report"); return null; }
        // Android keeps the ends of the app from before too: only the one of the session in the note
        if (exit && (!p || exit.at < p.started)) exit = null;
        if (!p && !java && !page) return null;

        // The downloaded version did not start: boot.js went back to the one before it
        var cmp = global.APL_UPDATE && global.APL_UPDATE.cmp;
        if (p && !p.up && p.end === "unload" && cmp && cmp(p.version, running()) > 0)
            return report(p, masker(), { kind: "start", cause: "update", why: "the update " + p.version + " did not start, back to " + running(), reason: lastErrors(p) || "Nothing was displayed" });

        var shown = !!(p && p.shown && !p.end), bad = !!exit && /^(crash|native crash|not responding)$/.test(exit.reason);
        var said = !!(java || page || bad), gap = p ? Date.now() - p.at : 0;
        if (!said) {
            if (exit && exit.normal) return not("ended normally (Android: " + exit.normal + ")");
            if (!shown) return not(p && p.end ? "ended by itself" : "not on screen when it ended");
            if (exit && exit.reason === "stopped by the system" && /^(SwipeUpClean|OneKeyClean)\b|permission/i.test(String(exit.desc || ""))) return not("closed by the person");
            if (exit && exit.importance >= 300) return not("closed in the background (Android: " + exit.reason + ")");
            if (a.left && !(p.at > a.left + 5000)) return not("it had left the screen");
            if (p.shell && p.shell !== installed()) return not("installed again");
            if (p.expect && p.at - p.expect.at < 2 * MIN) return not("the TV was turned off from the launcher");
            if (p.key === EXIT && p.idle < 5000) return not("closed with the Exit key");
        }
        if (!said && !(exit && exit.reason)) {
            var net = (p.lines || []).filter(function (l) { return / network: \w+$/.test(l); }).pop() || "";
            if (gap < -MIN) return not("the clock changed");
            if (a.boot > p.at + 5000) return not("the device started again");
            if (/ off$/.test(net)) return not("the network was gone, the TV's standby");
            if (gap > 10 * MIN) return not("opened again " + span(gap) + " later, the TV was turned off");
            if (p.saver || p.idle > 10 * MIN) return not(p.saver ? "under the screen saver, the TV's standby" : "no remote for " + span(p.idle) + ", the TV's standby");
        }

        var more = { kind: "closed", cause: "", why: "", reason: "", serviceLines: [] };
        if (java) {
            more.kind = "crash";
            more.reason = String(java.error || "");
            more.cause = /OutOfMemoryError/.test(more.reason) ? "memory" : "error";
            more.why = more.cause === "memory" ? "it ran out of memory" : "an error in the app";
        } else if (page) {
            more.kind = "page";
            more.cause = page.crashed ? "page" : "freed";
            more.why = page.crashed ? "its page crashed" : "the TV closed its page to free memory";
            more.reason = "The page's process " + (page.crashed ? "crashed" : "was stopped by Android") + " (the app opened a new page)";
        } else if (exit) {
            more.kind = /memory/.test(exit.reason) ? "memory" : /crash/.test(exit.reason) ? "crash" : "closed";
            more.cause = more.kind === "memory" ? "freed" : exit.reason === "not responding" ? "frozen" : more.kind === "crash" ? "error" : "";
            more.why = { freed: "the TV closed it to free memory", frozen: "it stopped answering", error: "an error in the app" }[more.cause] || "";
            more.reason = "Android: " + exit.reason + (exit.desc ? " (" + exit.desc + ")" : "") + (exit.importance ? ", " + (IMPORTANCE[exit.importance] || "importance " + exit.importance) : "") +
                          (exit.trace ? "\n\n" + exit.trace : "");
        } else if (!p.up) more.reason = lastErrors(p) || "Stopped before the Home Screen was there";
        if (!more.why) more.why = "opened again " + span(gap) + " later";

        var mem = [];
        if (java && java.memory) mem.push(java.memory); else if (a.memory) mem.push("now: " + a.memory);
        if (p && p.mem) mem.push("before: " + p.mem);
        if (p) {
            if (p.key) mem.push("last key " + (KEYS[p.key] || "another one") + " " + span(p.idle) + " before");
            if (p.back) mem.push("back on screen " + span(p.at - p.back) + " before");
            var stops = (read(STOPS) || []).filter(function (x) { return Date.now() - x < DAY && x !== p.at; });
            stops.push(p.at);
            write(STOPS, stops.slice(-20));
            if (stops.length > 1) mem.push(stops.length + " stops in a day");
        }
        more.memory = mem.join(" · ");
        var mask = masker();
        more.serviceLines = nativeLog().map(mask);
        return report(shown || !p ? p : { version: p.version, shell: p.shell, at: p.at, started: p.started, screen: "not on screen", lines: p.lines }, mask, more);
    }
    function lastErrors(p) { return ((p && p.lines) || []).filter(function (l) { return / (script error|promise|not loaded|error): /.test(l); }).slice(-8).join("\n"); }

    /* ---------- sending ---------- */
    function post(r) {
        return new Promise(function (resolve, reject) {
            var x = new global.XMLHttpRequest();
            x.open("POST", APL.crash.relay + "/report");
            x.setRequestHeader("Content-Type", "text/plain");           // a plain request: no question from the browser first
            x.timeout = 20000;
            x.onload = function () {
                if (x.status >= 200 && x.status < 300) { resolve(); return; }
                var m = "";
                try { m = JSON.parse(x.responseText).error || ""; } catch (e) {}
                var er = new Error(m || "HTTP " + x.status);
                er.told = true;                                         // the relay answered: trying again says the same
                reject(er);
            };
            x.onerror = x.ontimeout = function () { reject(new Error(t("no network"))); };
            x.send(JSON.stringify(r));
        });
    }
    /* At start-up the network is often not there yet: again half a minute later, then five minutes later */
    /* (2.1.3) A kids profile is asked nothing and sends nothing: a grown-up decides, from a profile of their own */
    function kid() {
        var p = null;
        try { p = APL.sys.profiles.current(); } catch (e) {}
        if (!p) { var o = read("apl.profiles") || {}; p = (o.list || []).filter(function (x) { return x && x.id === o.current; })[0]; }
        return !!(p && +p.kid);
    }
    function send(r, tries) {
        if (kid()) return Promise.reject(new Error("a kids profile"));
        return post(r).then(function () { log("report " + (r.code || r.id) + " sent"); }, function (e) {
            if (e.told || !tries) { log("report not sent: " + e.message); throw e; }
            return new Promise(function (k) { setTimeout(k, tries > 1 ? 30000 : 5 * MIN); }).then(function () { return send(r, tries - 1); });
        });
    }
    function toast(m) { if (APL.toast) APL.toast(m); }
    function sendAsked(r) {
        var t0 = Date.now();
        return send(r, r.kind === "report" ? 0 : 2).then(function () {
            // Sent at a second or third try, minutes later: the code waits for a quiet Home Screen
            if (r.kind === "report" || Date.now() - t0 < 25000) thanks(r); else whenQuiet(function () { thanks(r); }, 40);
        }, function (e) { toast(t("The report couldn't be sent: {error}", { error: e.message })); });
    }
    function thanks(r) {
        var box = document.createElement("div"), code = document.createElement("div");
        box.className = "aplalert__qr";
        code.className = "aplalert__code";
        code.textContent = r.code;
        box.appendChild(code);
        APL.alert({ title: t("Report sent. Thank you!"), message: t("Give this code when you tell the developer about the problem."), node: box, buttons: [{ label: t("OK") }] });
    }

    /* ---------- the boxes ---------- */
    var CAUSES = { memory: "It ran out of memory.", error: "An error in the launcher.", page: "Its page crashed.", freed: "The TV closed it to free memory.", frozen: "It stopped answering." };
    // What the box shows is what is sent: the end of the log, the lines that count
    /* Every field of the report that means something to a person: the number that keeps two copies apart is the only one left out */
    function whole(r) {
        return [r.app + " " + r.version + (r.installed && r.installed !== r.version ? " (installed " + r.installed + ")" : "") + (r.apk ? ", package " + r.apk : "") + " · " + r.platform +
                    (r.model ? " · " + r.model : "") + (r.os ? " · " + r.os : "") + (r.lang ? " · " + r.lang : ""),
                r.kind + (r.why ? ": " + r.why : ""),
                (r.when || "?") + ", " + Math.round(r.upFor / 60) + " min after its start" + (r.screen ? ", on screen: " + r.screen : ""),
                r.memory].join("\n") +
            (r.reason ? "\n\n" + r.reason : "") + "\n\n" + (r.lines.join("\n") || "(empty log)") +
            (r.serviceLines.length ? "\n\nAndroid:\n" + r.serviceLines.join("\n") : "");
    }
    function show(r) {
        // (2.1.3) All of it, as it leaves: Left and Right turn its pages
        var box = document.createElement("div"), pre = document.createElement("pre"), at = document.createElement("div"), page = 0;
        box.className = "aplalert__report"; at.className = "aplalert__page";
        pre.textContent = whole(r);
        box.appendChild(pre); box.appendChild(at);
        function pages() { return Math.max(1, Math.ceil(pre.scrollHeight / (pre.clientHeight || 1) - 0.02)); }
        function turn(d) {
            page = Math.max(0, Math.min(pages() - 1, page + d));
            pre.scrollTop = page * pre.clientHeight;
            at.textContent = pages() > 1 ? (page ? "\u2039  " : "   ") + (page + 1) + " / " + pages() + (page < pages() - 1 ? "  \u203a" : "   ") : "";
        }
        function keys(e) {
            if (e.keyCode !== 37 && e.keyCode !== 39) return;
            e.preventDefault(); e.stopImmediatePropagation();
            keyAt = Date.now();
            turn(e.keyCode === 39 ? 1 : -1);
        }
        global.addEventListener("keydown", keys, true);
        setTimeout(function () { turn(0); }, 0);
        APL.alert({ title: t("The Report"), node: box, cls: "is-report", onClose: function () { global.removeEventListener("keydown", keys, true); },
                    buttons: [{ label: t("Send"), run: function () { sendAsked(r); } }, { label: t("Don't Send") }] });
    }
    function ask(r) {
        write(ASKED, Date.now());
        done();
        log("asked about the last stop (" + r.kind + ", " + r.why + ")");
        var what = r.cause === "update" ? t("The last update didn't start, so the version before it is back.")
                                        : t("APL Launcher stopped unexpectedly last time.") + (CAUSES[r.cause] ? " " + t(CAUSES[r.cause]) : "");
        APL.alert({
            title: t("Oops! APL Launcher stopped"),
            message: what + "\n\n" + t("Send a report to the developer so it can be fixed? It holds the last lines of the launcher's log, your TV's model and the launcher's version. No passwords, none of your addresses."),
            buttons: [
                { label: t("Send"), run: function () { sendAsked(r); } },
                { label: t("Always Send"), run: function () { APL.sys.setPref("crashReports", "always"); sendAsked(r); } },
                { label: t("Show the Report"), run: function () { show(r); } },
                { label: t("Don't Send") }
            ]
        });
    }
    /* The Home Screen at rest, nothing open, and nobody pressing keys */
    function quiet() {
        return !document.hidden && !kid() && screen() === "Home Screen" && Date.now() - keyAt > 2500 && !(APL.alert.isOpen && APL.alert.isOpen()) &&
               !(APL.screenTime && APL.screenTime.isOver && APL.screenTime.isOver()) && !document.body.classList.contains("is-editing");
    }
    function whenQuiet(fn, tries) {
        if (quiet()) { fn(); return; }
        if (tries > 0) setTimeout(function () { whenQuiet(fn, tries - 1); }, 3000);
    }

    /* Once the Home Screen is up (launcher.js) */
    /* A TV unplugged and plugged in again within ten minutes looks like a stop: how long it has been on tells them apart.
       Samsung through Vetro, which needs up to 90 s after a start: asked again until it answers; LG through the launcher's
       service. No answer (no Vetro): the stop stands. Android says it by itself (Crash.kt) */
    function upSince() {
        var pf = APL.platform;
        if (pf && pf.name === "webos") return pf.service("time", { action: "uptime" }).then(function (u) { return u && u.sec > 0 ? Date.now() - u.sec * 1000 : 0; });
        return APL.sys.exec("cat /proc/uptime").then(function (u) {
            if (!u || u.ok === false) throw new Error("not ready");
            var sec = parseFloat(String(u.output || "").trim());
            return sec > 0 ? Date.now() - sec * 1000 : 0;
        });
    }
    function unlessRestarted(r, at, then) {
        if (r.kind !== "closed" || platform() === "android" || platform() === "preview") { then(); return; }
        var tries = 0;
        (function ask() {
            var over = false;
            function next(since) {
                if (over) return;
                over = true;
                if (since > at + 5000) { log("the last session: the TV itself started again, nothing to report"); done(); return; }
                if (since > 0 || ++tries > (platform() === "webos" ? 0 : 6)) { then(); return; }
                setTimeout(ask, APL.crash.test.again);
            }
            setTimeout(function () { next(0); }, 5000);
            try { upSince().then(next, function () { next(0); }); } catch (e) { next(0); }
        })();
    }

    function check() {
        if (ALONE) return;
        log("the Home Screen is up, " + span(Date.now() - started) + " after the page");
        var off = APL.sys.sleepNow;                       // the TV turned off from here is no stop
        if (off) APL.sys.sleepNow = function () { APL.crash.leaving("Sleep Now"); return off.apply(this, arguments); };
        ready(function () {
            var r = null;
            var at = prev ? prev.at : 0;
            try { r = last(); } catch (e) { log("crash check: " + e.message); }
            prev = null;
            if (!r) { done(); return; }
            unlessRestarted(r, at, function () { tell(r); });
        });
    }
    function tell(r) {
        log("the last session stopped (" + r.kind + ", " + r.why + ", " + Math.round(r.upFor / 60) + " min after its start)");
        var how = APL.sys.pref("crashReports");
        if (how === "never") { done(); return; }
        if (kid()) { log("a kids profile: nothing asked, nothing sent"); done(); return; }
        if (how === "always") {
            done();
            send(r, 2).then(function () { whenQuiet(function () { toast(t("A report about the last stop was sent to the developer.")); }, 20); }, function () {});
            return;
        }
        if (Date.now() - (read(ASKED) || 0) < DAY) { log("already asked today"); done(); return; }
        setTimeout(function () { whenQuiet(function () { ask(r); }, 200); }, 4000);
    }

    /* Settings > Support > Send a Report: something does not work. A short code comes back, to give with the problem */
    function now(kind) {
        var code = newCode(), mask = masker();
        var a = native();
        return report({ version: running(), shell: installed(), at: Date.now(), started: started, screen: screen(), lines: logs }, mask,
            { kind: kind || "report", code: code, reason: kind ? "" : "Report sent from Settings, code " + code, memory: [a.memory || "", memory()].filter(Boolean).join(" · "), serviceLines: nativeLog().map(mask) });
    }
    function manual() {
        if (kid()) return;
        var r = now();
        APL.alert({
            title: t("Send a Report"),
            message: t("Something doesn't work? This sends the developer what the launcher did just now: the last lines of its log, your TV's model and the launcher's version. No passwords, none of your addresses.") + "\n\n" +
                     t("Send it right after the problem. You then get a code to give when you tell the developer about it."),
            buttons: [{ label: t("Send"), run: function () { sendAsked(r); } }, { label: t("Show the Report"), run: function () { show(r); } }, { label: t("Cancel") }]
        });
    }
    /* The Home Screen never came (diag.js): OK on its box sends what is known, with the errors it noted */
    function noStart(found) {
        var r = now("start");
        r.why = "the Home Screen never came";
        r.reason = masker()((found || []).join("\n") || "No error was reported: the list of apps never came back").slice(0, 6000);
        return send(r, 0).then(function () { return r.code; });
    }

    APL.crash = {
        relay: RELAY, log: log, check: check, manual: manual, noStart: noStart, kid: kid,
        /* The TV goes off on purpose (Sleep Now, a restart): the end that follows is no stop */
        leaving: function (why) { if (ALONE) return; expect = { why: String(why || ""), at: Date.now() }; log("leaving: " + why); save(); },
        lines: function () { return logs.slice(); },
        test: { again: 15000, last: last, now: now, mask: function (s) { return masker()(s); }, ready: ready, save: save }
    };
    log("APL Launcher " + running() + (installed() !== running() ? " (installed " + installed() + ")" : "") + " starting, " + platform());
})(window);
