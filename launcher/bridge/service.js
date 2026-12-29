/* ============================================================
   bridge/service.js — private bridge between the launcher and Vetro.

   Vetro (http://127.0.0.1:8099, or the port it was built with) does not let the screen's apps read
   its answers (CORS). This service (same package as the launcher, started
   by it when needed and when the screen starts) makes the request on its behalf
   and sends the answer back. At start-up, it also opens the launcher.

   Security: the launcher and this service talk through trusted Tizen "message ports": only apps
   signed with the same certificate as this package can use them. The one port opened is for Apple's
   Aerial videos and, since 2.1, the paintings of the Museum, the Family Album and My Video (below), on this screen only (127.0.0.1).
   Only the paths the launcher needs are relayed. The service
   stops on its own after 15 minutes without a request.

   Tizen 9: services go through a router (service_runner.js) that
   crashes if the app attaches a trusted reply port to its message.
   So the launcher sends its request with no port attached, and this service answers
   through its own trusted port to APL_BRIDGE_REPLY. Large
   answers are sent in several pieces (message port limit).

   Wake-up: some screens (The Frame 2025) come back on the TV input
   after sleep, even when the launcher was in front at power-off, and
   have no "Autorun Last App" setting. The launcher says when it is in
   front; the service then stays started and brings it back.
   ============================================================ */
"use strict";

var http = require("http");
var https = require("https");
var fs = require("fs");
var os = require("os");
var net = require("net");
var dns = require("dns");
var zlib = require("zlib");
var crypto = require("crypto");
var parseUrl = require("url").parse, joinUrl = require("url").resolve;

var PORT_NAME = "APL_BRIDGE";
var APP_ID = "APLauncher.Home", REPLY_PORT = "APL_BRIDGE_REPLY";
/* Tizen 9 refuses 127.0.0.1 to services (EHOSTUNREACH), but not the same local address written in IPv6.
   Some screens (The Frame 2025) silently drop both: the connection hangs ~2 min, then ETIMEDOUT.
   The screen's own LAN address works there (Vetro listens on every interface). */
var HOSTS = ["::ffff:127.0.0.1", "127.0.0.1"].concat(lanAddresses()), hostIndex = 0;
/* req.setTimeout never fires on these screens: own timers, one to connect, one for the answer. */
var CONNECT_MS = 5000;
// remap: the launcher repairs the Home rule without APL Overlay (overlay.js); quick: Alexa's microphone (services.js);
// (2.0) input: the remote's last keys, read only (buttons.js, the button to change)
var ALLOWED = /^\/(status|screen|tv-settings|tv-menu|exec|components\/action|control|apps|remap|quick|input)(\/|\?|$)/;
var IDLE_MS = 15 * 60 * 1000;
var CHUNK = 4000;                       // characters per message (at most 12 KB once encoded)
var BOOT_WINDOW_S = 240, LAUNCH_TRIES = 5;
/* Going to sleep, the screen hides the launcher and sets memory/pm/state (1 = on); about 17 s
   later it freezes the apps, and the timer then misses its ticks (the fallback signal). */
var SLEEP_CHECKS = 4, POLL_MS = 3000, TICK_MS = 5000, ASLEEP_MS = 20000, HIDDEN_GRACE_MS = 45000;
var WAKE_WATCH_MS = 90000, SETTLE_MS = 15000;
/* Right after a wake the first readings are not reliable yet (no app in front, or a short-lived one), and
   Vetro's agent drops ~1.5 s later for ~15 s: read back to back for a while, and only take another app
   for the user's choice once it has stayed in front. */
var WAKE_FAST_MS = 6000, OTHER_APP_STAYS_MS = 4000;
/* The Frame: Art Mode hides the launcher but the screen stays on (memory/pm/state 1). Leaving it with the
   power key shows the TV input: watched while Art Mode is in front. */
var ART_APP = /^org\.tizen\.art-app$/, ART_POLL_MS = 1500;
/* APL Overlay shows over the app in front and is never the one the user chose: read as no app, like FrontApp in
   overlay/bridge/Program.cs. In the launcher's package on Tizen 7 and newer, a package of its own on Tizen 6. */
var OVERLAY_APP = /^(APLauncher\.Overlay|apl\.launcher\.overlay)$/;
var STATE = "vconftool get memory/pm/state; vconftool get memory/appfw/current_fullscreen_appid; vconftool get memory/system/source_type";

var port = null, idle = null, openedAtBoot = false;
var launcherFront = false, hiddenAt = 0, lastTick = Date.now(), ticking = null, sleeping = false, waking = false, inArt = false;

/* The bridge's own log, in the package's data folder (bridge.log, like the .NET bridge's). Screens can have
   app logs turned off (dlogutil: enable_apps 0), and on The Frame 2022 (Tizen 6.5, #21) the launcher never
   got an answer with nothing to say why. Read it through Vetro: cat <that folder>/bridge.log.
   No request bodies, only paths: an /exec command can carry anything. */
var LOG_FILES = [(process.env.HOME || "/home/owner") + "/apps_rw/APLauncher/data/bridge.log",
                 "/opt/usr/home/owner/apps_rw/APLauncher/data/bridge.log", "/tmp/apl-bridge-web.log"];
var LOG_MAX = 32768, logged = {}, requestsSeen = 0;
function note(msg) {
    var line = new Date().toISOString().slice(11, 23) + " " + msg + "\n";
    for (var i = 0; i < LOG_FILES.length; i++) {
        try {
            try { if (fs.statSync(LOG_FILES[i]).size > LOG_MAX) fs.unlinkSync(LOG_FILES[i]); } catch (e) {}
            fs.appendFileSync(LOG_FILES[i], line);
            return;
        } catch (e) {}
    }
}
/* The same failure over and over: written the first 3 times only. */
function noteOnce(key, msg) {
    logged[key] = (logged[key] || 0) + 1;
    if (logged[key] <= 3) note(msg + (logged[key] === 3 ? " (not written again)" : ""));
}

/* ---------- Vetro's port ----------
   8099, unless Vetro was built with another one (VETRO_PORT=… node build.cjs), which some people do because
   another app holds 8099 (tizen-youtube; Reddit, 1.0.22): then nothing answers on 8099, or another app does.
   Checked once per run with /status. When the port is not Vetro's, 8099 is tried, then every port open on
   the screen at once, and the one that answers like Vetro is kept in the data folder (vetro-port), where the
   .NET bridge and APL Overlay of the hybrid package read it too (overlay/VetroPort.cs). */
var DEFAULT_PORT = 8099, NOT_VETRO = [8001, 8002];          // 8001/8002: the screen's own remote API
var PORT_FILES = [(process.env.HOME || "/home/owner") + "/apps_rw/APLauncher/data/vetro-port",
                  "/opt/usr/home/owner/apps_rw/APLauncher/data/vetro-port"];
/* Tried when the open ports cannot be read. */
var USUAL_PORTS = [8098, 8100, 8097, 9000, 9099, 8090, 8088, 8080, 8888, 9090, 8199, 18099,
                   8000, 8008, 8081, 8800, 8899, 9001, 9098, 10099];   // the same as APL Launcher Setup (installer/Vetro.cs); 8000: #75
var PROBE_CONNECT_MS = 1500, PROBE_ANSWER_MS = 3000, PORT_RETRY_MS = 30000, MAX_PROBES = 64;
/* (1.3.16) "8000 fixed" in the file: the port chosen in the launcher's Settings (Vetro Port), used without a search
   (#75). portHint: the one APL Launcher Setup found from the PC, tried right after the usual port. */
var portFixed = false, portHint = 0;
var savedPort = rememberedPort() || DEFAULT_PORT, vetroPort = savedPort;
var portHow = portFixed ? "chosen in Settings" : vetroPort === DEFAULT_PORT ? "default" : "remembered", portProblem = "";
var portChecked = portFixed, portWaiting = null, nextPortCheck = 0;

function validPort(p) { return p >= 1024 && p <= 65535 && NOT_VETRO.indexOf(p) < 0; }
function rememberedPort() {
    for (var i = 0; i < PORT_FILES.length; i++) {
        try {
            var text = String(fs.readFileSync(PORT_FILES[i], "utf8")), p = parseInt(text, 10);
            if (validPort(p)) { portFixed = /\bfixed\b/.test(text); return p; }
        } catch (e) {}
    }
    return 0;
}
/* The usual port leaves no file behind, unless it was chosen. */
function rememberPort(p, fixed) {
    if (p === savedPort && !!fixed === portFixed) return;
    savedPort = p;
    portFixed = !!fixed;
    for (var i = 0; i < PORT_FILES.length; i++) {
        try {
            if (p === DEFAULT_PORT && !fixed) { try { fs.unlinkSync(PORT_FILES[i]); } catch (e) {} continue; }
            fs.writeFileSync(PORT_FILES[i], String(p) + (fixed ? " fixed" : ""));
            return;
        } catch (e) {}
    }
}

/* Vetro's /status: its build ("app") or its root agent ("agent"), as APL Launcher Setup reads it
   (installer/Vetro.cs). (1.3.16) "app" without a version counts too: Setup found Vetro on 8000 where this service
   did not (#75). With pairing on, Vetro answers 401 and says so. */
function isVetro(text, status) {
    if (status === 401) return /vetro|pair/i.test(String(text || ""));
    try {
        var j = JSON.parse(text);
        return !!j && typeof j === "object" &&
               ((!!j.app && typeof j.app === "object") || (!!j.agent && typeof j.agent === "object"));
    } catch (e) { return false; }
}

/* (2.1) The address as Vetro 0.5 and later knows the screen by: asked for on "[::ffff:127.0.0.1]", which Node writes for
   the first of HOSTS, it did not take the launcher for the screen itself and wanted a pairing code for every order. The
   .NET bridge and APL Overlay always said 127.0.0.1. */
function hostName(host, port) { return host.replace(/^::ffff:/i, "") + ":" + port; }

/* GET /status on one address and port: done("vetro"), done("other") when something else answers,
   done("refused") when nothing listens there, done("blocked") when the address itself is not reachable. */
function probe(host, port, done) {
    var finished = false, timer = null, req = null;
    function finish(kind) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        try { req.abort(); } catch (e) {}
        done(kind);
    }
    try {
        req = http.request({ host: host, port: port, path: "/status", method: "GET", headers: { Host: hostName(host, port) } }, function (res) {
            var chunks = [], size = 0;
            res.on("data", function (c) { size += c.length; if (size > 262144) finish("other"); else chunks.push(c); });
            res.on("end", function () { finish(isVetro(Buffer.concat(chunks).toString("utf8"), res.statusCode) ? "vetro" : "other"); });
        });
    } catch (e) { done("blocked"); return; }
    req.on("error", function (e) { finish(e && e.code === "ECONNREFUSED" ? "refused" : "blocked"); });
    timer = setTimeout(function () { finish("blocked"); }, PROBE_CONNECT_MS);
    req.on("socket", function (sock) {
        function connected() { clearTimeout(timer); timer = setTimeout(function () { finish("other"); }, PROBE_ANSWER_MS); }
        if (sock.connecting) sock.once("connect", connected); else connected();
    });
    req.end();
}

/* The ports open on the screen (LISTEN in /proc/net/tcp and tcp6), smallest first. */
function listeningPorts() {
    var ports = [];
    ["/proc/net/tcp", "/proc/net/tcp6"].forEach(function (file) {
        var lines = [];
        try { lines = fs.readFileSync(file, "utf8").split("\n").slice(1); } catch (e) {}
        lines.forEach(function (line) {
            var f = line.trim().split(/\s+/);
            if (f.length < 4 || f[3] !== "0A") return;
            var p = parseInt(f[1].split(":").pop(), 16);
            if (validPort(p) && ports.indexOf(p) < 0) ports.push(p);
        });
    });
    return ports.sort(function (a, b) { return a - b; });
}

/* Probes ports at once on one address: done(the ports that answered like Vetro, how many were tried, where they came from).
   (1.3.16) The ports where another web server answered are kept for the log and About (portOthers): the next
   report says whether Vetro's port was among them (#75). */
var portOthers = [];
function probeAll(host, exclude, done, list) {
    var ports = list || listeningPorts(), from = list ? "usual ports" : "open ports";
    if (!ports.length) { ports = USUAL_PORTS; from = "usual ports"; }
    ports = ports.filter(function (p) { return exclude.indexOf(p) < 0; }).slice(0, MAX_PROBES);
    var left = ports.length, vetros = [];
    if (!left) { done(vetros, 0, from); return; }
    ports.forEach(function (p) {
        probe(host, p, function (kind) {
            if (kind === "vetro") vetros.push(p);
            else if (kind === "other" && portOthers.indexOf(p) < 0 && portOthers.length < 12) portOthers.push(p);
            if (--left === 0) done(vetros.sort(function (a, b) { return a - b; }), ports.length, from);
        });
    });
}

/* Is vetroPort Vetro's? If not: 8099, then the open ports. done() once decided; vetroPort only changes for a port
   that answered like Vetro. */
function checkPort(done) {
    var t0 = Date.now(), tried = [vetroPort];
    function found(p, how) {
        if (portFixed) { done(); return; }                  // chosen in Settings meanwhile: that one stays
        if (p !== vetroPort || how.indexOf("found") === 0) note("Vetro on port " + p + " (" + how + ", " + (Date.now() - t0) + " ms)");
        vetroPort = p; portHow = how; portProblem = ""; portChecked = true;
        rememberPort(p, false);
        done();
    }
    function gaveUp(why) {
        if (portOthers.length) why += " (a web server, not Vetro, on " + portOthers.slice(0, 6).join(", ") + ")";
        portProblem = why;
        noteOnce("port", "Vetro's port: " + why);
        nextPortCheck = Date.now() + PORT_RETRY_MS;
        done();
    }
    function scan(host, why) {
        probeAll(host, tried, function (vetros, count, from) {
            if (vetros.length) { found(vetros[0], "found among " + count + " " + from); return; }
            if (from === "usual ports") { gaveUp(why + ", not among " + count + " " + from); return; }
            /* (1.3.14) the open ports this service can read may not show Vetro's (Vetro on 8000 not found, #75):
               the usual ones too, those not tried yet */
            probeAll(host, tried, function (v2, count2) {
                if (v2.length) found(v2[0], "found among " + count2 + " usual ports");
                else gaveUp(why + ", not among " + count + " open ports nor " + count2 + " usual ports");
            }, USUAL_PORTS.filter(function (p) { return tried.indexOf(p) < 0; }));
        });
    }
    // The first address that is not blocked (Tizen 9 refuses 127.0.0.1 to services, The Frame 2025 both loopback forms)
    (function onHost(i) {
        if (i >= HOSTS.length) { gaveUp("no address reached"); return; }
        var host = HOSTS[(hostIndex + i) % HOSTS.length];
        probe(host, vetroPort, function (kind) {
            if (kind === "blocked") { onHost(i + 1); return; }
            if (kind === "vetro") { found(vetroPort, portHow); return; }
            var why = (kind === "refused" ? "nothing on " : "another app on ") + vetroPort;
            portOthers = [];
            // (1.3.16) the port APL Launcher Setup found, before the search
            function hinted() {
                if (!portHint || tried.indexOf(portHint) >= 0) { scan(host, why); return; }
                tried.push(portHint);
                probe(host, portHint, function (k) { if (k === "vetro") found(portHint, "found by APL Launcher Setup"); else scan(host, why); });
            }
            if (vetroPort === DEFAULT_PORT) { hinted(); return; }
            tried.push(DEFAULT_PORT);
            probe(host, DEFAULT_PORT, function (k) { if (k === "vetro") found(DEFAULT_PORT, "default"); else hinted(); });
        });
    })(0);
}

/* Runs fn once Vetro's port is known: checked once per run, and again after Vetro could not be reached
   (at most every 30 s while it is not found). */
function withPort(fn) {
    if (portFixed || portChecked || Date.now() < nextPortCheck) { fn(); return; }
    if (portWaiting) { portWaiting.push(fn); return; }
    portWaiting = [fn];
    checkPort(function () {
        var waiting = portWaiting;
        portWaiting = null;
        waiting.forEach(function (f) { f(); });
    });
}

function stopLater() {
    clearTimeout(idle);
    // Stays while the launcher is in front or the screen sleeps on it, to bring it back at wake-up
    if (launcherFront || sleeping || waking || inArt) return;
    idle = setTimeout(function () {
        try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
    }, IDLE_MS);
}

function field(data, key) {
    for (var i = 0; i < data.length; i++) if (data[i].key === key) return String(data[i].value);
    return "";
}

/* The answer goes back through the launcher's trusted port (Tizen 9 refuses a port attached to the request).
   If that fails, through the port the launcher attached to its request (older screens), then through its
   plain port (APL_BRIDGE_REPLY_PLAIN, only opened on screens before Tizen 7). The way that worked is tried
   first next time, and every change of way is written in the log. */
var PLAIN_REPLY_PORT = "APL_BRIDGE_REPLY_PLAIN", route = "";
function replyRoutes(attached) {
    var all = [
        ["trusted", function () { return tizen.messageport.requestTrustedRemoteMessagePort(APP_ID, REPLY_PORT); }],
        ["attached", function () { if (!attached) throw new Error("no port attached"); return attached; }],
        ["plain", function () { return tizen.messageport.requestRemoteMessagePort(APP_ID, PLAIN_REPLY_PORT); }]
    ];
    return all.filter(function (r) { return r[0] === route; }).concat(all.filter(function (r) { return r[0] !== route; }));
}
/* An emoji (a folder's name in a settings copy) is two characters: never cut in half, both ends would be lost */
function pieces(text) {
    var list = [], from = 0;
    do {
        var to = Math.min(text.length, from + CHUNK), last = text.charCodeAt(to - 1);
        if (to < text.length && last >= 0xD800 && last < 0xDC00) to--;
        list.push(text.slice(from, to));
        from = to;
    } while (from < text.length);
    return list;
}
function answer(id, status, body, attached) {
    var list = pieces(String(body || "")), parts = list.length, routes = replyRoutes(attached), errors = [];
    for (var r = 0; r < routes.length; r++) {
        try {
            var back = routes[r][1]();
            for (var i = 0; i < parts; i++) {
                back.sendMessage([{ key: "id", value: id }, { key: "status", value: String(status) },
                                  { key: "part", value: String(i) }, { key: "parts", value: String(parts) },
                                  { key: "body", value: list[i] }]);
            }
            if (route !== routes[r][0]) {
                note("answers go through the " + routes[r][0] + " port" + (errors.length ? " (" + errors.join("; ") + ")" : ""));
                route = routes[r][0];
            }
            return;
        } catch (e) {
            errors.push(routes[r][0] + ": " + ((e && (e.name + " " + e.message)) || e));
        }
    }
    noteOnce("answer", "could not answer request " + id + ": " + errors.join("; "));
}

function onMessage(data, attached) {
    var front = field(data, "front");
    if (front) {                        // the launcher came in front ("1") or left it ("0")
        launcherFront = front === "1";
        if (!launcherFront) { hiddenAt = Date.now(); checkSleep(SLEEP_CHECKS); }
        stopLater();
        return;
    }
    stopLater();
    var id = field(data, "id"), method = field(data, "method") || "GET", path = field(data, "path"), body = field(data, "body");
    if (++requestsSeen <= 20) note("request " + id + ": " + method + " " + path.split("?")[0] + (attached ? " (port attached)" : ""));
    // Settings › Support › Link to Vetro: answered here, without Vetro, so the launcher can tell a bridge that
    // gets nothing (or cannot answer) from one that cannot reach Vetro, and which addresses failed how (#21)
    if (/^\/bridge-info(\?|$)/.test(path)) {
        var info = { bridge: "web", hosts: HOSTS, using: HOSTS[hostIndex], reached: reached, errors: hostErrors, route: route,
                     port: vetroPort, portHow: portChecked ? portHow : "not checked yet", portProblem: portProblem,
                     portFixed: portFixed, portHint: portHint };
        // ?scan=1: every open port tried as Vetro would be, to check the search on a screen (nothing is changed)
        if (!/[?&]scan=1/.test(path)) { answer(id, 200, JSON.stringify(info), attached); return; }
        var t0 = Date.now();
        probeAll(reached || HOSTS[hostIndex], [], function (vetros, count, from) {
            info.scan = { vetro: vetros, tried: count, from: from, ms: Date.now() - t0 };
            answer(id, 200, JSON.stringify(info), attached);
        });
        return;
    }
    // (1.3.16) Settings › Vetro Port: { port: the chosen one, or 0 to look for it again, hint: APL Launcher Setup's } (#75)
    if (/^\/vetro-port(\?|$)/.test(path)) {
        var asked = {};
        try { asked = JSON.parse(body || "{}") || {}; } catch (e) {}
        var chosen = parseInt(asked.port, 10), hint = parseInt(asked.hint, 10);
        portHint = validPort(hint) ? hint : 0;
        if (validPort(chosen)) {
            if (!portFixed || chosen !== vetroPort) note("Vetro's port chosen in Settings: " + chosen);
            vetroPort = chosen; portHow = "chosen in Settings"; portProblem = ""; portChecked = true;
            rememberPort(chosen, true);
        } else if (portFixed) {
            note("Vetro's port: automatic again");
            rememberPort(DEFAULT_PORT, false);
            vetroPort = DEFAULT_PORT; portHow = "default"; portChecked = false; nextPortCheck = 0;
        }
        answer(id, 200, JSON.stringify({ port: vetroPort, fixed: portFixed }), attached);
        return;
    }
    // (1.3.16) From Your Phone: the page for the phone (phoneRequest above)
    if (/^\/phone-(start|page|poll|stop)(\?|$)/.test(path)) { phoneRequest(id, path, body, attached); return; }
    // (2.0) Today: a calendar or a news feed the page may not read itself (fetchText below)
    if (/^\/fetch-text(\?|$)/.test(path)) {
        var want = {};
        try { want = JSON.parse(body || "{}") || {}; } catch (e) {}
        fetchText(String(want.url || ""), String(want.since || ""), function (error, code, text) {
            answer(id, error ? 502 : 200, error ? JSON.stringify({ error: error, status: code }) : text, attached);
        });
        return;
    }
    // (2.1) Family Album: the photo server's address and key, a word to ask it with given back (albumRelay below)
    if (/^\/album-open(\?|$)/.test(path)) {
        var home = {};
        try { home = JSON.parse(body || "{}") || {}; } catch (e) {}
        var word = albumStart(home);
        if (!word) { answer(id, 400, '{"error":"address"}', attached); return; }
        startAerial(function (ok) { answer(id, ok ? 200 : 503, JSON.stringify({ port: ok ? AERIAL_PORT : 0, word: word }), attached); });
        return;
    }
    // (2.1) My Video: the file its copy goes in, its address, or no more of it (wallVideo below)
    var film = /^\/wall-video\?do=(new|look|gone)$/.exec(path);
    if (film) {
        var is = wallVideo(film[1]);
        startAerial(function (ok) { is.port = ok ? AERIAL_PORT : 0; answer(id, 200, JSON.stringify(is), attached); });
        return;
    }
    // Apple's Aerial videos: the relay below is opened, and its port given back
    if (/^\/aerial-relay(\?|$)/.test(path)) {
        startAerial(function (ok) { answer(id, ok ? 200 : 503, JSON.stringify({ port: ok ? AERIAL_PORT : 0 }), attached); });
        return;
    }
    if (!ALLOWED.test(path) || (method !== "GET" && (method !== "POST" || path.indexOf("/input") === 0))) {
        answer(id, 404, '{"error":"not relayed"}', attached);
        return;
    }
    withPort(function () {
        vetro(method, path, Buffer.from(body || "", "utf8"), 150000, function (status, text) { answer(id, status, text, attached); });
    });
}

/* ---------- (2.0) Today's calendar and news feed ----------
   The page may only read what another site allows it to (CORS), and a private calendar's address or a newspaper's
   feed doesn't. Asked with /fetch-text { url, since }, read here and given back as text. http and https only, five
   redirections, certificates checked, never an address of the home or of the TV, 25 s and 8 MB at most, and never
   written in the log: a calendar's address is its key. Same code as webos/service/text.js and, in C#, overlay/bridge/WebText.cs. */
var TEXT_MAX = 8 * 1024 * 1024, TEXT_OUT = 1536 * 1024, TEXT_MS = 25000;
/* A calendar without the events that are over and what is not shown (descriptions, guests): the same as trim() in
   launcher/js/today-data.js */
function trimCalendar(t, since) {
    var parts = t.replace(/\r?\n[ \t]/g, "").split("BEGIN:VEVENT"), out = [parts[0]], i, end, head, last, m, re, rule, until;
    for (i = 1; i < parts.length; i++) {
        end = parts[i].indexOf("END:VEVENT");
        if (end === -1) continue;
        head = parts[i].slice(0, end); last = ""; re = /\n(?:DTSTART|DTEND|RECURRENCE-ID)[^:\n]*:(\d{8})/g;
        while ((m = re.exec(head))) if (m[1] > last) last = m[1];
        rule = /\nRRULE[^:\n]*:([^\r\n]*)/.exec(head);
        until = rule && /UNTIL=(\d{8})/.exec(rule[1]);
        if (last >= since || (rule && !(until && until[1] < since)) || /\n(?:RDATE|DURATION:P\d+[DW])/.test(head)) {
            out.push("BEGIN:VEVENT" + head.replace(/\r?\n(?:DESCRIPTION|ATTENDEE|ORGANIZER|ATTACH|COMMENT|URL|CREATED|DTSTAMP|LAST-MODIFIED|CATEGORIES|X-[A-Z0-9-]+)[;:][^\r\n]*/g, "") + "END:VEVENT");
        }
        out.push(parts[i].slice(end + 10));
    }
    return out.join("");
}
/* Only the internet: a page must never read the TV itself, the router or a device of the home through this helper, not
   even by a name that leads there or by a redirection. The address a name gives is checked where the connection is
   made (webLookup), so it can't change between the two. */
function parts6(ip) {                   // the eight 16-bit parts of an IPv6 address
    var v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip), halves, a, b;
    if (v4) ip = ip.slice(0, v4.index) + (+v4[1] * 256 + +v4[2]).toString(16) + ":" + (+v4[3] * 256 + +v4[4]).toString(16);
    halves = ip.split("%")[0].split("::");
    a = halves[0] ? halves[0].split(":") : []; b = halves[1] ? halves[1].split(":") : [];
    while (halves.length > 1 && a.length + b.length < 8) a.push("0");
    return a.concat(b).map(function (x) { return parseInt(x, 16) || 0; });
}
function public4(p) {
    var a = p[0], b = p[1];
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) ||
             (a === 192 && (b === 168 || (b === 0 && p[2] < 3))) || (a === 198 && (b === 18 || b === 19)));
}
function onInternet(ip) {
    var kind = net.isIP(ip), p, near = false;
    if (kind === 4) { p = ip.split(".").map(Number); if (!public4(p)) return false; }
    else if (kind === 6) {
        p = parts6(ip);
        // An IPv4 address behind the provider's translator (NAT64), then the public range, without its tunnels (6to4, Teredo)
        if (p[0] === 0x64 && p[1] === 0xff9b && !(p[2] || p[3] || p[4] || p[5])) return public4([p[6] >> 8, p[6] & 255, p[7] >> 8, p[7] & 255]);
        if (p[0] < 0x2000 || p[0] > 0x3fff || p[0] === 0x2002 || (p[0] === 0x2001 && p[1] === 0)) return false;
    } else return false;
    // The TV's own public address, and in IPv6 every device of the home has one that begins like it
    try {
        var nets = os.networkInterfaces();
        Object.keys(nets).forEach(function (n) { (nets[n] || []).forEach(function (a) {
            if (kind === 4 ? a.address === ip : net.isIP(a.address) === 6 && parts6(a.address).slice(0, 4).join() === p.slice(0, 4).join()) near = true;
        }); });
    } catch (e) {}
    return !near;
}
function webLookup(host, opts, done) {
    dns.lookup(host, { all: true, family: opts && opts.family || 0 }, function (e, list) {
        if (e) { done(e); return; }
        list = list.filter(function (a) { return onInternet(a.address); }).sort(function (a, b) { return a.family - b.family; });      // IPv4 first: some TVs have an IPv6 that leads nowhere
        if (!list.length) { e = new Error("home"); e.code = "EHOME"; done(e); return; }
        if (opts && opts.all) done(null, list); else done(null, list[0].address, list[0].family);
    });
}
/* done(error, status, text): error is "" or one word ("http" with its status, "timeout", "offline", "big", "address", "home") */
function fetchText(url, since, done) {
    var over = false, req = null, timer = setTimeout(function () { finish("timeout"); }, TEXT_MS);
    function finish(error, status, text) {
        if (over) return;
        over = true;
        clearTimeout(timer);
        try { if (error && req) req.abort(); } catch (e) {}
        done(error, status || 0, text || "");
    }
    (function go(address, hops) {
        var to = parseUrl(address || "");
        if (!/^https?:$/.test(to.protocol || "") || !to.hostname) { finish("address"); return; }
        if (net.isIP(to.hostname) && !onInternet(to.hostname)) { finish("home"); return; }
        try {
            req = (to.protocol === "https:" ? https : http).request({ hostname: to.hostname, port: to.port || undefined, path: to.path || "/", method: "GET", auth: to.auth || undefined, lookup: webLookup,
                headers: { "User-Agent": "APL-Launcher/2.0", "Accept": "text/calendar, application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5", "Accept-Encoding": "gzip" } },
            function (res) {
                var code = res.statusCode, next = res.headers.location, chunks = [], size = 0, body = res;
                if (code >= 300 && code < 400 && next) {
                    res.resume();
                    // Never from https down to http: a private calendar's address would be readable on the way
                    next = joinUrl(address, next);
                    if (hops <= 0 || (to.protocol === "https:" && !/^https:/i.test(next))) finish("offline"); else go(next, hops - 1);
                    return;
                }
                if (code !== 200) { res.resume(); finish("http", code); return; }
                if (/gzip/i.test(res.headers["content-encoding"] || "")) { body = zlib.createGunzip(); res.pipe(body); }
                body.on("error", function () { finish("offline"); });
                body.on("data", function (c) { size += c.length; if (size > TEXT_MAX) finish("big"); else if (!over) chunks.push(c); });
                body.on("end", function () {
                    if (over) return;
                    var all = Buffer.concat(chunks), head = all.slice(0, 200).toString("binary"), text;
                    var set = /charset=["']?([\w-]+)/i.exec(res.headers["content-type"] || "") || /encoding=["']([\w-]+)["']/i.exec(head);
                    text = all.toString(set && /^(iso-8859|windows-125|latin)/i.test(set[1]) ? "binary" : "utf8").replace(/^\uFEFF/, "");
                    if (/^\d{8}$/.test(since || "") && text.indexOf("BEGIN:VCALENDAR") !== -1) text = trimCalendar(text, since);
                    // The whole articles some feeds carry: only titles and summaries are shown
                    else text = text.replace(/<(content:encoded|content)\b[^>]*>[\s\S]*?<\/\1>/g, "");
                    if (text.length > TEXT_OUT) finish("big"); else finish("", 200, text);
                });
            });
        } catch (e) { finish("address"); return; }
        req.on("error", function (e) { finish(e && e.code === "EHOME" ? "home" : "offline"); });
        req.end();
    })(url, 5);
}

/* ---------- Apple's Aerial videos (#72, #77) ----------
   Apple's server (sylvan.apple.com) only answers over https since December 2026, with a certificate from
   Apple's own authority that the screen's browser doesn't know: no Aerial video started any more. Fetched
   here over https with Apple's root certificate checked (the official one, apple.com/appleca, SHA-256
   B0:B1:73:0E:CB:C7:FF:45:05:14:2C:49:F1:29:5E:6E:DA:6B:CA:ED:7E:2C:68:C5:BE:91:B5:A1:10:01:F0:24), and served
   on this screen only (127.0.0.1), the player's range requests passed on. Only Apple's Aerial videos go
   through. The server is opened when the launcher first asks (/aerial-relay). Same code as
   webos/service/aerial.js and, in C#, overlay/bridge/Program.cs. */
var APPLE_ROOT_CA = "-----BEGIN CERTIFICATE-----\n" +
    "MIIEuzCCA6OgAwIBAgIBAjANBgkqhkiG9w0BAQUFADBiMQswCQYDVQQGEwJVUzET\n" +
    "MBEGA1UEChMKQXBwbGUgSW5jLjEmMCQGA1UECxMdQXBwbGUgQ2VydGlmaWNhdGlv\n" +
    "biBBdXRob3JpdHkxFjAUBgNVBAMTDUFwcGxlIFJvb3QgQ0EwHhcNMDYwNDI1MjE0\n" +
    "MDM2WhcNMzUwMjA5MjE0MDM2WjBiMQswCQYDVQQGEwJVUzETMBEGA1UEChMKQXBw\n" +
    "bGUgSW5jLjEmMCQGA1UECxMdQXBwbGUgQ2VydGlmaWNhdGlvbiBBdXRob3JpdHkx\n" +
    "FjAUBgNVBAMTDUFwcGxlIFJvb3QgQ0EwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAw\n" +
    "ggEKAoIBAQDkkakJH5HbHkdQ6wXtXnmELes2oldMVeyLGYne+Uts9QerIjAC6Bg+\n" +
    "+FAJ039BqJj50cpmnCRrEdCju+QbKsMflZ56DKRHi1vUFjczy8QPTc4UadHJGXL1\n" +
    "XQ7Vf1+b8iUDulWPTV0N8WQ1IxVLFVkds5T39pyez1C6wVhQZ48ItCD3y6wsIG9w\n" +
    "tj8BMIy3Q88PnT3zK0koGsj+zrW5DtleHNbLPbU6rfQPDgCSC7EhFi501TwN22IW\n" +
    "q6NxkkdTVcGvL0Gz+PvjcM3mo0xFfh9Ma1CWQYnEdGILEINBhzOKgbEwWOxaBDKM\n" +
    "aLOPHd5lc/9nXmW8Sdh2nzMUZaF3lMktAgMBAAGjggF6MIIBdjAOBgNVHQ8BAf8E\n" +
    "BAMCAQYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQUK9BpR5R2Cf70a40uQKb3\n" +
    "R01/CF4wHwYDVR0jBBgwFoAUK9BpR5R2Cf70a40uQKb3R01/CF4wggERBgNVHSAE\n" +
    "ggEIMIIBBDCCAQAGCSqGSIb3Y2QFATCB8jAqBggrBgEFBQcCARYeaHR0cHM6Ly93\n" +
    "d3cuYXBwbGUuY29tL2FwcGxlY2EvMIHDBggrBgEFBQcCAjCBthqBs1JlbGlhbmNl\n" +
    "IG9uIHRoaXMgY2VydGlmaWNhdGUgYnkgYW55IHBhcnR5IGFzc3VtZXMgYWNjZXB0\n" +
    "YW5jZSBvZiB0aGUgdGhlbiBhcHBsaWNhYmxlIHN0YW5kYXJkIHRlcm1zIGFuZCBj\n" +
    "b25kaXRpb25zIG9mIHVzZSwgY2VydGlmaWNhdGUgcG9saWN5IGFuZCBjZXJ0aWZp\n" +
    "Y2F0aW9uIHByYWN0aWNlIHN0YXRlbWVudHMuMA0GCSqGSIb3DQEBBQUAA4IBAQBc\n" +
    "NplMLXi37Yyb3PN3m/J20ncwT8EfhYOFG5k9RzfyqZtAjizUsZAS2L70c5vu0mQP\n" +
    "y3lPNNiiPvl4/2vIB+x9OYOLUyDTOMSxv5pPCmv/K/xZpwUJfBdAVhEedNO3iyM7\n" +
    "R6PVbyTi69G3cN8PReEnyvFteO3ntRcXqNx+IjXKJdXZD9Zr1KIkIxH3oayPc4Fg\n" +
    "xhtbCS+SsvhESPBgOJ4V9T0mZyCKM2r3DYLP3uujL/lTaltkwGMzd/c6ByxW69oP\n" +
    "IQ7aunMZT7XZNn/Bh1XZp5m5MkL72NVxnn6hUrcbvZNCJBIqxw8dtk2cXmPIS4AX\n" +
    "UKqK1drk/NAJBzewdXUh\n" +
    "-----END CERTIFICATE-----\n";
var AERIAL_RE = /^\/aerial\/((?:Aerials\/2x\/)?Videos\/[A-Za-z0-9_.-]+\.mov)$/;
/* (2.1) /museum/<number>/<number>_web.jpg or _print.jpg: a painting of the Cleveland Museum of Art, free of rights, for the
   Museum screen saver (js/museumsaver.js). Its picture server lets a page show them, not keep them (CORS). */
var MUSEUM_RE = /^\/museum\/([A-Za-z0-9][A-Za-z0-9_.-]{0,59}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,79}_(?:web|print)\.jpg)$/;
var KEEP = ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"];
var AERIAL_PORT = 8771, aerialServer = null, aerialReady = false, aerialWaiting = [];
function relay(req, res, path) {
    var m = AERIAL_RE.exec(path || ""), from = "sylvan.apple.com", ca = APPLE_ROOT_CA;
    if (!m) { m = MUSEUM_RE.exec(path || ""); from = "openaccess-cdn.clevelandart.org"; ca = undefined; }
    if (!m || (req.method !== "GET" && req.method !== "HEAD")) { res.writeHead(403); res.end(); return; }
    var headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    var done = false;
    var up = https.request({ host: from, port: 443, path: "/" + m[1], method: req.method,
                             headers: headers, ca: ca, servername: from }, function (r) {
        var out = { "Access-Control-Allow-Origin": "*" };
        KEEP.forEach(function (h) { if (r.headers[h]) out[h] = r.headers[h]; });
        if (!out["accept-ranges"]) out["accept-ranges"] = "bytes";
        res.writeHead(r.statusCode || 502, out);
        r.pipe(res);
        r.on("end", function () { done = true; });
        // Cut in the middle: the player is told, and asks for the rest again. Left open, it waited for it for good
        r.on("aborted", function () { done = true; res.destroy(); });
        r.on("error", function () {});
    });
    up.on("error", function () {
        if (!res.headersSent) res.writeHead(502);
        res.end();
    });
    // The player let go (a seek, another video): Apple's answer is dropped too
    res.on("close", function () { if (!done) { try { up.abort(); } catch (e) {} } });
    up.end();
}
function startAerial(done) {
    if (aerialReady) { done(true); return; }
    aerialWaiting.push(done);
    if (aerialServer) return;
    function flush(ok) { var w = aerialWaiting; aerialWaiting = []; w.forEach(function (f) { f(ok); }); }
    aerialServer = http.createServer(function (req, res) {
        stopLater();
        if (/^\/album\//.test(req.url)) albumRelay(req, res);
        else if (/^\/wallvideo\//.test(req.url)) wallVideoServe(req, res);
        else relay(req, res, req.url.split("?")[0]);
    });
    aerialServer.on("error", function (e) { note("aerial relay: " + ((e && (e.code || e.message)) || e)); aerialServer = null; aerialReady = false; flush(false); });
    aerialServer.listen(AERIAL_PORT, "127.0.0.1", function () { aerialReady = true; note("aerial relay on 127.0.0.1:" + AERIAL_PORT); flush(true); });
}

/* ---------- From Your Phone (1.3.16, #85, #71) ----------
   A page for the phone, open only while the launcher shows its code (Settings › General & Privacy › From Your
   Phone), 15 minutes at most: Home Assistant's address and token, the API keys, a copy of the settings to keep or
   to send back. The launcher gives the page (js/phone.js, in pieces: a message is small) and a random code; the
   phone opens http://<screen>:8773/<code> and posts what was typed to /<code>/send, which the launcher reads with
   /phone-poll. Nothing else is served, and nothing without the code. Same as webos/service/phone.js,
   android/.../PhoneServer.kt and overlay/bridge/Program.cs. */
var PHONE_PORT = 8773, PHONE_MAX = 1048576, PHONE_INBOX = 20;
/* 2.0, photos: 4 MB waiting for the launcher at most, and half a megabyte handed over at a time ("more": the rest at
   once after), so an answer to the page never gets huge */
var PHONE_HELD = 4194304, PHONE_TAKE = 524288;
var phone = { server: null, port: 0, code: "", page: "", parts: [], inbox: [], held: 0, timer: null };
function phoneStop() {
    clearTimeout(phone.timer);
    if (phone.server) { try { phone.server.close(); } catch (e) {} }
    phone = { server: null, port: 0, code: "", page: "", parts: [], inbox: [], held: 0, timer: null };
}
function phoneStart(code, minutes, done) {
    phoneStop();
    if (!/^[a-z0-9]{8,32}$/.test(code)) { done(false); return; }
    phone.code = code;
    phone.timer = setTimeout(phoneStop, Math.min(30, Math.max(1, parseInt(minutes, 10) || 15)) * 60000);
    var server = http.createServer(phoneServe), mine = phone;
    (function listen(port) {
        server.once("error", function (e) {
            if (port) { listen(0); return; }                // 8773 taken: any free port
            note("phone page: " + ((e && (e.code || e.message)) || e));
            if (phone === mine) phoneStop();
            done(false);
        });
        server.listen(port, "0.0.0.0", function () {
            // Closed, or opened again, before this one was ready: it would stay open on the network with nobody to close it
            if (phone !== mine) { try { server.close(); } catch (e) {} done(false); return; }
            phone.server = server;
            phone.port = server.address().port;
            note("phone page on port " + phone.port);
            done(true);
        });
    })(PHONE_PORT);
}
function phoneServe(req, res) {
    stopLater();
    var m = /^\/([a-z0-9]{8,32})(\/send)?\/?$/.exec(String(req.url || "").split("?")[0]);
    function end(status, type, body) {
        res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                                "Referrer-Policy": "no-referrer", "Connection": "close" });
        res.end(body);
    }
    if (!m || !phone.code || m[1] !== phone.code) { end(404, "text/plain", "Not found"); return; }
    if (!m[2]) {
        if (req.method !== "GET") { end(405, "text/plain", "Not allowed"); return; }
        end(200, "text/html; charset=utf-8", phone.page || "<!DOCTYPE html><meta http-equiv=\"refresh\" content=\"2\">");
        return;
    }
    if (req.method !== "POST") { end(405, "text/plain", "Not allowed"); return; }
    var chunks = [], size = 0, over = false, mine = phone;
    req.on("data", function (c) {
        if (over) return;
        size += c.length;
        if (size > PHONE_MAX) { over = true; end(413, "application/json", '{"ok":false}'); req.destroy(); } else chunks.push(c);
    });
    // 20 s for one message: a phone that stops halfway doesn't keep the connection (an own timer: the socket's never fires on these screens)
    var late = setTimeout(function () { over = true; try { req.destroy(); } catch (e) {} }, 20000);
    req.on("close", function () { clearTimeout(late); });
    req.on("end", function () {
        clearTimeout(late);
        if (over) return;
        var text = Buffer.concat(chunks).toString("utf8");
        try { JSON.parse(text); } catch (e) { end(400, "application/json", '{"ok":false}'); return; }
        if (phone !== mine || phone.inbox.length >= PHONE_INBOX || (phone.held && phone.held + text.length > PHONE_HELD)) { end(429, "application/json", '{"ok":false}'); return; }
        phone.inbox.push(text);
        phone.held += text.length;
        end(200, "application/json", '{"ok":true}');
    });
}
/* The launcher's side: /phone-start { code, minutes }, /phone-page?part=&parts= (a piece of the page),
   /phone-poll (what the phone sent since), /phone-stop */
function phoneRequest(id, path, body, attached) {
    var what = /^\/phone-(\w+)/.exec(path)[1], q = {};
    path.replace(/[?&](\w+)=(\d+)/g, function (all, k, v) { q[k] = parseInt(v, 10); });
    if (what === "start") {
        var a = {};
        try { a = JSON.parse(body || "{}") || {}; } catch (e) {}
        phoneStart(String(a.code || ""), a.minutes, function (ok) {
            answer(id, ok ? 200 : 503, JSON.stringify({ port: ok ? phone.port : 0, ips: lanAddresses() }), attached);
        });
    } else if (what === "page") {
        if (!phone.server || !(q.parts > 0) || !(q.part >= 0) || q.part >= q.parts || q.parts > 2000) { answer(id, 409, '{"ok":false}', attached); return; }
        phone.parts[q.part] = body || "";
        var all = true;
        for (var i = 0; i < q.parts; i++) if (phone.parts[i] === undefined) all = false;
        if (all) phone.page = phone.parts.slice(0, q.parts).join("");
        answer(id, 200, JSON.stringify({ ok: true, ready: all }), attached);
    } else if (what === "poll") {
        var msgs = [], taken = 0;
        while (phone.inbox.length && (!msgs.length || taken + phone.inbox[0].length <= PHONE_TAKE)) { taken += phone.inbox[0].length; msgs.push(phone.inbox.shift()); }
        phone.held -= taken;
        answer(id, 200, JSON.stringify({ open: !!phone.server, msgs: msgs, more: phone.inbox.length > 0 }), attached);
    } else {
        phoneStop();
        answer(id, 200, '{"ok":true}', attached);
    }
}

/* The screen's IPv4 addresses on the network, tried after the two loopback forms. */
function lanAddresses() {
    var out = [];
    try {
        var nets = os.networkInterfaces();
        Object.keys(nets).forEach(function (name) {
            nets[name].forEach(function (a) { if (a.family === "IPv4" && !a.internal) out.push(a.address); });
        });
    } catch (e) {}
    return out;
}

/* For /bridge-info: the address Vetro last answered on, and the last error on each address tried. */
var reached = "", hostErrors = {};

/* A request to Vetro; done(status, text) is called once. */
function vetro(method, path, buf, timeoutMs, done, retries) {
    if (retries === undefined) retries = HOSTS.length - 1;
    var host = HOSTS[hostIndex], finished = false, timer = null;
    function finish(status, text) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (status > 0 && status < 500) reached = host;
        done(status, text);
    }
    function fail(e) {
        if (finished) return;
        hostErrors[host] = (e.code || "") + " " + String(e.message || "").slice(0, 60);
        noteOnce("vetro " + host, "Vetro at " + host + ": " + hostErrors[host]);
        // The request did not go out (refused, or no answer to connect): try the next address
        if (retries > 0 && /EHOSTUNREACH|EACCES|ECONNREFUSED|ENETUNREACH|EINVAL|ETIMEDOUT/.test(e.code)) {
            finished = true;
            clearTimeout(timer);
            if (HOSTS[hostIndex] === host) hostIndex = (hostIndex + 1) % HOSTS.length;
            vetro(method, path, buf, timeoutMs, done, retries - 1);
            return;
        }
        portChecked = false;            // Vetro may have moved to another port: looked for again before the next request
        finish(502, JSON.stringify({ ok: false, error: "Vetro unreachable on port " + vetroPort + ": " + e.message }));
    }
    var req = http.request({
        host: host, port: vetroPort, path: path, method: method,
        headers: { Host: hostName(host, vetroPort), "Content-Type": "application/json", "Content-Length": buf.length }
    }, function (res) {
        var chunks = [];
        res.on("data", function (c) { chunks.push(c); });
        res.on("end", function () { finish(res.statusCode || 502, Buffer.concat(chunks).toString("utf8")); });
    });
    req.on("error", fail);
    timer = setTimeout(function () {
        var e = new Error("no answer from " + host); e.code = "ETIMEDOUT";
        fail(e);
        try { req.abort(); } catch (x) {}
    }, CONNECT_MS);
    req.on("socket", function (sock) {
        // Connected: a slow answer is only a timeout, the address is kept
        function connected() {
            clearTimeout(timer);
            timer = setTimeout(function () {
                hostErrors[host] = "connected, no answer in " + Math.round(timeoutMs / 1000) + " s";
                finish(504, JSON.stringify({ ok: false, error: "Vetro did not answer in time" }));
                try { req.abort(); } catch (x) {}
            }, timeoutMs);
        }
        if (sock.connecting) sock.once("connect", connected); else connected();
    });
    req.end(buf);
}

/* ---------- wake-up ----------
   Back from sleep, if the launcher was in front at power-off: when the screen shows the TV input
   (antenna, no device) or Samsung's home, the launcher is opened again. An HDMI input (a console
   that switched the screen on), an app or the launcher itself are left alone. Vetro restarts its
   agent at wake-up: it answers again after about 15 s. */
function shell(command, done) {
    var buf = Buffer.from(JSON.stringify({ cmd: command }), "utf8");
    withPort(function () {
        vetro("POST", "/exec", buf, 20000, function (status, text) {
            var out = "";
            try { out = String(JSON.parse(text).output || ""); } catch (e) {}
            done(out);
        });
    });
}
function vconfValue(out, key) { return (new RegExp(key + ", value = (\\S+)").exec(out) || [])[1]; }

/* Screen state, app in front and source in one read: { pm: "1", app: "appId", source: 0 }. */
function readState(done) {
    shell(STATE, function (out) {
        var app = vconfValue(out, "current_fullscreen_appid");
        done({ pm: vconfValue(out, "memory/pm/state"), app: app && !OVERLAY_APP.test(app) ? app : undefined,
               source: parseInt(vconfValue(out, "source_type"), 10) });
    });
}
/* The screen shows the TV input (antenna, no device) or Samsung's home: the launcher should come back. */
function onTvInput(st) { return !!st.app && ((/tv-viewer/.test(st.app) && st.source === 0) || /csfs|home\.sidebar|coba\.newhome|home\.media/.test(st.app)); }

/* The launcher was just hidden: by another app, by Art Mode, or by the screen going to sleep? */
function checkSleep(tries) {
    if (sleeping || waking || inArt) return;
    readState(function (st) {
        if (st.pm && st.pm !== "1") { sleeping = true; stopLater(); watchWake(); return; }
        if (st.app && ART_APP.test(st.app)) { inArt = true; stopLater(); watchArt(); return; }
        if (tries > 1 && !launcherFront) setTimeout(function () { checkSleep(tries - 1); }, 1000);
    });
}
/* The reading that shows the wake is passed on: Vetro restarts its agent a moment later and only
   answers again after about 15 s, so reading again would keep the TV input on screen meanwhile. */
function watchWake() {
    readState(function (st) {
        if (st.pm === "1") { sleeping = false; wokeUp(true, st); return; }
        setTimeout(watchWake, POLL_MS);
    });
}
/* Art Mode in front: wait until it is left. To the TV input or Samsung's home, the launcher comes back;
   to an HDMI input (a device that switched the screen on) or another app, nothing is done. */
function watchArt() {
    if (launcherFront || !inArt) { inArt = false; stopLater(); return; }
    readState(function (st) {
        if (launcherFront) { inArt = false; stopLater(); return; }
        if (st.pm && st.pm !== "1") { inArt = false; sleeping = true; stopLater(); watchWake(); return; }   // Art Mode, then off
        if (!st.app || ART_APP.test(st.app)) { setTimeout(watchArt, ART_POLL_MS); return; }
        inArt = false;
        if (onTvInput(st)) { try { tizen.application.launch(APP_ID, function () {}, function () {}); } catch (e) {} }
        stopLater();
    });
}

/* Fallback: the apps were frozen during the sleep. */
function tick() {
    var now = Date.now();
    if (now - lastTick > ASLEEP_MS) wokeUp(launcherFront || sleeping || (hiddenAt > 0 && lastTick - hiddenAt < HIDDEN_GRACE_MS));
    lastTick = now;
}

function wokeUp(wasFront, first) {
    if (waking || !wasFront) return;
    waking = true;
    var woke = Date.now(), until = woke + WAKE_WATCH_MS, launcherSince = 0, other = null, otherSince = 0;
    function done() { waking = false; stopLater(); }
    function decided(st) {               // true when nothing more is needed
        if (!st || !st.app) return false;
        if (onTvInput(st)) {
            try { tizen.application.launch(APP_ID, function () {}, function () {}); } catch (e) {}
            return true;
        }
        // Art Mode in front at wake: leaving it later is watched like any other Art Mode
        if (ART_APP.test(st.app)) { inArt = true; watchArt(); return true; }
        if (st.app !== APP_ID) {
            // Another app: the user's choice only if it stays (wake-up screens come and go)
            if (st.app !== other) { other = st.app; otherSince = Date.now(); return false; }
            return Date.now() - otherSince >= OTHER_APP_STAYS_MS;
        }
        other = null;
        if (!launcherSince) launcherSince = Date.now();
        return Date.now() - launcherSince > SETTLE_MS;                          // the screen came back on it
    }
    if (decided(first)) { done(); return; }
    (function look() {
        readState(function (st) {
            if (decided(st) || Date.now() > until) { done(); return; }
            setTimeout(look, Date.now() - woke > WAKE_FAST_MS ? POLL_MS : 100);   // back to back at first
        });
    })();
}

function start() {
    stopLater();
    if (!ticking) ticking = setInterval(tick, TICK_MS);
    if (port) return;
    try {
        port = tizen.messageport.requestTrustedLocalMessagePort(PORT_NAME);
        port.addMessagePortListener(onMessage);
    } catch (e) {
        port = null;
        noteOnce("port", "could not open port " + PORT_NAME + ": " + ((e && (e.name + " " + e.message)) || e));
        throw e;
    }
    var up = "?";
    try { up = Math.round(parseFloat(fs.readFileSync("/proc/uptime", "utf8"))); } catch (e) {}
    note("started (Node " + process.version + ", screen up for " + up + " s), port " + PORT_NAME + " open");
}

/* Full start-up (power cut, restart): the screen comes back on its last input and,
   with no device plugged in, its HDMI page puts it to sleep at about 78 s. This service starts with the screen,
   at about 57 s (on-boot, config.xml): opening the launcher cancels the countdown. Started later
   by the launcher, it does nothing. */
function isBooting() {
    try { return parseFloat(fs.readFileSync("/proc/uptime", "utf8")) < BOOT_WINDOW_S; } catch (e) { return false; }
}
function openLauncher(tries) {
    if (openedAtBoot || tries <= 0 || !isBooting()) return;
    function again() { setTimeout(function () { openLauncher(tries - 1); }, 3000); }
    try {
        tizen.application.getAppsContext(function (running) {
            if (running.some(function (c) { return c.appId === APP_ID; })) { openedAtBoot = true; return; }
            tizen.application.launch(APP_ID, function () { openedAtBoot = true; }, again);
        }, again);
    } catch (e) { again(); }
}

module.exports.onStart = function () { start(); openLauncher(LAUNCH_TRIES); };
// Some environments run the script without calling onStart
try { start(); openLauncher(LAUNCH_TRIES); } catch (e) {}
module.exports.onRequest = function () { start(); };
module.exports.onExit = function () { clearTimeout(idle); clearInterval(ticking); ticking = null; port = null; phoneStop(); };

/* ---------- Family Album (2.1) ----------
   The person's own photo server (Immich) doesn't say that another page may read it (CORS): asked here, for this screen
   only, with the word given to the launcher through its trusted port. Read-only: five questions and nothing else, sent
   to that address and no other, the key added here, no redirection followed with it, certificates checked, nothing
   written in the log. Same code as webos/service/album.js and, in C#, overlay/bridge/AlbumRelay.cs. */
var ALBUM_GET = /^\/api\/(server\/ping|api-keys\/me|albums|assets\/[0-9a-fA-F-]{36}|assets\/[0-9a-fA-F-]{36}\/thumbnail\?size=(preview|thumbnail))$/;
var ALBUM_POST = /^\/api\/search\/metadata$/;
var ALBUM_ASK = 65536, ALBUM_WAIT = 20000, ALBUM_MAX = 24 * 1024 * 1024;
var albumOpen = null;                    // { word, https, host, port, path, key }

/* { url, key } -> the word to ask with, "" for an address that can't be one */
function albumStart(want) {
    var u = parseUrl(String((want && want.url) || "")), key = String((want && want.key) || "");
    if (!/^https?:$/.test(u.protocol || "") || !u.hostname || u.auth || !/^[\x21-\x7e]{1,300}$/.test(key)) return "";
    var is = { https: u.protocol === "https:", host: u.hostname, port: parseInt(u.port, 10) || (u.protocol === "https:" ? 443 : 80),
               path: String(u.pathname || "").replace(/\/+$/, ""), key: key, word: "" };
    if (albumOpen && ["https", "host", "port", "path", "key"].every(function (k) { return albumOpen[k] === is[k]; })) return albumOpen.word;
    is.word = crypto.randomBytes(16).toString("hex");
    albumOpen = is;
    return is.word;
}
function albumWhy(e) {
    var c = String((e && e.code) || "");
    if (/CERT|SELF_SIGNED|SIGNATURE|ISSUER|ALTNAME/.test(c)) return "certificate";
    return c === "EPROTO" || /SSL|wrong version/i.test(String((e && e.message) || "")) ? "plain" : c === "ETIME" ? "timeout" : "offline";
}
function albumRelay(req, res) {
    var m = /^\/album\/([0-9a-f]{32})(\/.*)$/.exec(req.url || ""), to = albumOpen;
    function say(status, what) {
        if (res.headersSent) { res.destroy(); return; }
        res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
        res.end(JSON.stringify(what));
    }
    // 410: this service was started again since, the page gives the address once more
    if (!m || !to || m[1] !== to.word) { say(410, { error: "closed" }); return; }
    var ask = m[2], post = req.method === "POST";
    if (post ? !ALBUM_POST.test(ask) : req.method !== "GET" || !ALBUM_GET.test(ask)) { say(403, { error: "not relayed" }); return; }
    if (!post) { albumAsk(to, "GET", ask, null, res, say); return; }
    var parts = [], size = 0;
    req.on("data", function (c) { size += c.length; if (size <= ALBUM_ASK) parts.push(c); });
    req.on("end", function () {
        if (size > ALBUM_ASK) { say(413, { error: "big" }); return; }
        albumAsk(to, "POST", ask, Buffer.concat(parts), res, say);
    });
}
function albumAsk(to, method, path, body, res, say) {
    var headers = { "x-api-key": to.key, Accept: /thumbnail/.test(path) ? "image/*" : "application/json" }, over = false, up, timer;
    if (body) { headers["Content-Type"] = "application/json"; headers["Content-Length"] = body.length; }
    function stop() { over = true; clearTimeout(timer); }
    // Silent for 20 s at any time: given up (the screens' own setTimeout never fires)
    function wait() { clearTimeout(timer); timer = setTimeout(function () { if (over) return; stop(); try { up.abort(); } catch (e) {} say(504, { error: "timeout" }); }, ALBUM_WAIT); }
    try {
        up = (to.https ? https : http).request({ host: to.host, port: to.port, path: to.path + path, method: method, headers: headers }, function (r) {
            var size = 0, out = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
            if (over) return;
            if (r.statusCode >= 300 && r.statusCode < 400) {
                stop();
                r.resume();
                say(502, { error: "moved", to: String(r.headers.location || "").slice(0, 300) });
                return;
            }
            ["content-type", "content-length"].forEach(function (h) { if (r.headers[h]) out[h] = r.headers[h]; });
            res.writeHead(r.statusCode || 502, out);
            r.on("data", function (c) { wait(); size += c.length; if (size > ALBUM_MAX) { stop(); up.abort(); res.destroy(); } });
            r.on("end", stop);
            r.on("aborted", function () { stop(); res.destroy(); });
            r.on("error", function () {});
            r.pipe(res);
        });
    } catch (e) { say(502, { error: "offline" }); return; }
    up.on("error", function (e) { if (over) return; stop(); say(502, { error: albumWhy(e) }); });
    // The page let go: the server's answer is dropped too
    res.on("close", function () { if (!over) { stop(); try { up.abort(); } catch (e) {} } });
    wait();
    if (body) up.write(body);
    up.end();
}

/* ---------- My Video (2.1) ----------
   A video of a USB stick as the wallpaper. This service may not read the stick: it makes an empty file in the package's
   data folder, so the file is the launcher's own, and Vetro copies the video into it (js/wallmotion.js). It is then
   played from here, on this screen only, the player's range requests answered. One video, replaced by the next. */
var FILM_FILES = [(process.env.HOME || "/home/owner") + "/apps_rw/APLauncher/data/wallvideo.mp4",
                  "/opt/usr/home/owner/apps_rw/APLauncher/data/wallvideo.mp4"];
var filmWord = crypto.randomBytes(16).toString("hex");
function filmFile() {
    for (var i = 0; i < FILM_FILES.length; i++) { try { return { path: FILM_FILES[i], size: fs.statSync(FILM_FILES[i]).size }; } catch (e) {} }
    return { path: "", size: 0 };
}
function wallVideo(what) {
    var is = filmFile(), i;
    if (what !== "look" && is.path) { try { fs.unlinkSync(is.path); } catch (e) {} is = filmFile(); }
    if (what === "new") for (i = 0; i < FILM_FILES.length && !is.path; i++) { try { fs.writeFileSync(FILM_FILES[i], ""); is = filmFile(); } catch (e) {} }
    return { path: is.path, size: is.size, word: filmWord };
}
function wallVideoServe(req, res) {
    var is = filmFile(), m = /^\/wallvideo\/([0-9a-f]{32})$/.exec((req.url || "").split("?")[0]);
    if (!m || m[1] !== filmWord || (req.method !== "GET" && req.method !== "HEAD") || !is.size) { res.writeHead(!m || m[1] !== filmWord ? 403 : 404); res.end(); return; }
    var r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ""), from = 0, to = is.size - 1;
    if (r && (r[1] || r[2])) {
        if (r[1]) { from = parseInt(r[1], 10); if (r[2]) to = Math.min(to, parseInt(r[2], 10)); }
        else from = Math.max(0, is.size - parseInt(r[2], 10));
        if (from > to) { res.writeHead(416, { "Content-Range": "bytes */" + is.size }); res.end(); return; }
    } else r = null;
    var out = { "Content-Type": "video/mp4", "Content-Length": to - from + 1, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
    if (r) out["Content-Range"] = "bytes " + from + "-" + to + "/" + is.size;
    res.writeHead(r ? 206 : 200, out);
    if (req.method === "HEAD") { res.end(); return; }
    var file = fs.createReadStream(is.path, { start: from, end: to });
    file.on("error", function () { res.destroy(); });
    res.on("close", function () { try { file.destroy(); } catch (e) {} });
    file.pipe(res);
}
