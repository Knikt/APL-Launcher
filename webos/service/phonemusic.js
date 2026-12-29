/* ============================================================
   phonemusic.js: the phone's music on LG TVs (2.0), in APL Launcher's service. The phone's side is APL Remote.

   Off until Settings › Remote and Devices › Phone Music turns it on: then a WebSocket server on port 8770, on the
   home network only, the same as Samsung's APL Overlay (overlay/PhoneMusic.cs) and Android TV (PhoneMusic.kt):
     /phone  a phone. The TV sends a challenge, the phone proves it has its key (HMAC-SHA256, the key never travels),
             then says what plays: "art", "now", "stop". The TV sends it "cmd" (play, pause, next...).
     /info   this TV's name, for APL Remote looking for TVs on the Wi-Fi
   Each phone has its own key, so one can be forgotten alone. A phone gets one only while the launcher shows "Add a
   Phone" (5 minutes at most): from the QR code, or with the 4 digits shown there. 8 phones at most.
   Nothing runs between two messages: no poll, one ping every 25 s for a phone that is connected.
   ============================================================ */
"use strict";

var http = require("http");
var crypto = require("crypto");
var os = require("os");
var ws = require("./ws.js");

var MAX_PHONES = 8, MAX_CONNS = 12, PER_ADDRESS = 4, PAIR_MS = 5 * 60000, CODE_MS = 2 * 60000, CODE_TRIES = 6;
var HELLO_MS = 10000, GRACE_MS = 6000, ART_MAX = 400000, ARTS_KEPT = 20, SMALL = 4096, BIG = ART_MAX + 4096;
var COMMANDS = ["play", "pause", "playpause", "next", "prev", "seek", "vol+", "vol-"];

function isPrivate(a) {
    a = String(a || "").replace(/^::ffff:/, "");
    return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(a) || a === "::1";
}
/* APL Remote is not a web page and names no site. A page of any site open on the same network could try this address:
   its browser says which site it comes from, and only this TV's own address, by its numbers, is let in. */
function ownOrigin(headers) {
    var o = headers.origin, m = /^(?:https?|wss?):\/\/([0-9.]+(?::\d+)?)\/?$/.exec(String(o));
    return o === undefined || !!(m && m[1].replace(/:\d+$/, "") === String(headers.host).replace(/:\d+$/, ""));
}
function lanAddress() {
    var nets = {}, out = "";
    try { nets = os.networkInterfaces(); } catch (e) {}
    Object.keys(nets).forEach(function (n) {
        (nets[n] || []).forEach(function (a) {
            if (!out && (a.family === "IPv4" || a.family === 4) && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out = a.address;
        });
    });
    return out;
}
function newKey(n) {
    var letters = "abcdefghijkmnpqrstuvwxyz23456789", b = crypto.randomBytes(n), s = "";
    for (var i = 0; i < n; i++) s += letters[b[i] & 31];
    return s;
}
/* A text from the phone: one line, no control character, never longer than the bubble can use */
function clean(v, n) { return typeof v === "string" ? v.slice(0, n * 2).replace(/[\u0000-\u0020\u007f\u2028\u2029]+/g, " ").trim().slice(0, n) : ""; }
function number(v, most) { v = Number(v); return v > 0 && v < Infinity ? Math.min(Math.round(v), most) : 0; }

/* What plays, rebuilt from the fields the launcher knows, each one bounded. "at" is the phone's clock: one that
   disagrees with the TV's by more than the song itself is replaced, or the progress bar would sit at its end. */
function song(m, clock) {
    var n = { title: clean(m.title, 200), artist: clean(m.artist, 200), album: clean(m.album, 200), app: clean(m.app, 100), appName: clean(m.appName, 60),
              dur: number(m.dur, 86400000), pos: number(m.pos, 86400000), at: number(m.at, 1e14), playing: m.playing === true,
              speed: Number(m.speed) > 0 ? Math.min(Number(m.speed), 4) : 1,
              art: /^[0-9a-f]{6,40}$/.test(String(m.art)) ? m.art : "", color: /^#[0-9a-f]{6}$/i.test(String(m.color)) ? m.color : "", seek: m.seek === true };
    if (n.at > clock + 2000 || clock - n.at > Math.max(n.dur, 600000)) n.at = clock;
    return n;
}

/* o: { port, platform, log(text), phones: [{id, name, key, at}], keep(phones), song(now, jpg) } */
function create(o) {
    var note = o.log || function () {}, PORT = o.port || 8770, name = o.name || "TV";
    var server = null, problem = "", phones = [], conns = [], pages = [], arts = {}, order = [], pair = null, pinger = null, shown = null, lastSong = "";
    setPhones(o.phones);

    function setPhones(list) {
        phones = (Array.isArray(list) ? list : []).filter(function (p) {
            return p && /^[a-z0-9]{12,40}$/.test(String(p.key)) && /^[a-z0-9]{4,16}$/.test(String(p.id));
        }).slice(0, MAX_PHONES).map(function (p) { return { id: p.id, name: clean(p.name, 60) || "?", key: p.key, at: number(p.at, 1e14) }; });
    }
    function keep() { if (o.keep) o.keep(phones); }

    /* ---------- the launcher's pages ---------- */
    function status() {
        return { t: "status", on: !!server, error: problem || undefined, host: lanAddress(), port: PORT, name: name,
                 phones: phones.map(function (p) { return { id: p.id, name: p.name, at: p.at, connected: conns.some(function (c) { return c.phone === p; }) }; }),
                 pairing: pair ? { key: pair.key, left: Math.max(0, pair.until - Date.now()) } : null };
    }
    function tell(m) { pages.forEach(function (p) { p.send(m); }); }
    function tellStatus() { tell(status()); }
    /* The cover goes to a page once, just before the first song that has it */
    function tellSong(p) {
        if (!shown) { p.send({ t: "stop" }); return; }
        if (shown.art && p.art !== shown.art && arts[shown.art]) { p.art = shown.art; p.send({ t: "art", id: shown.art, jpg: arts[shown.art] }); }
        p.send({ t: "now", now: shown });
    }
    /* A page of the launcher is on screen: it gets the state, then every change. Returns what ends it. */
    function attach(send) {
        var p = { send: send, art: "" };
        pages.push(p);
        send(status());
        if (shown) tellSong(p);
        return function () {
            pages = pages.filter(function (x) { return x !== p; });
            if (!pages.length) endPairing();                      // the panel with the code went with it
        };
    }

    /* ---------- what plays: the phone that plays, else the last one that did ---------- */
    function pick() {
        var best = null;
        conns.forEach(function (c) {
            if (c.now && (!best || (c.now.playing && !best.now.playing) || (c.now.playing === best.now.playing && c.nowAt > best.nowAt))) best = c;
        });
        return best;
    }
    function show() {
        var c = pick(), was = shown;
        shown = c ? c.now : null;
        if (!shown && !was) return;
        pages.forEach(tellSong);
        var key = shown ? shown.app + "|" + shown.title + "|" + shown.artist + "|" + shown.playing : "";
        if (key === lastSong) return;
        lastSong = key;
        if (shown && !pages.length && o.song) o.song(shown, arts[shown.art] || "");      // over the app in front
    }
    function command(what, pos) {
        var c = pick();
        if (c && COMMANDS.indexOf(what) !== -1) c.ws.send(JSON.stringify({ t: "cmd", "do": what, pos: number(pos, 86400000) }));
    }

    /* ---------- pairing ---------- */
    function startPairing() {
        endPairing(true);
        if (!server) return;
        pair = { key: newKey(20), until: Date.now() + PAIR_MS, tries: 0, code: "", conn: null, timer: setTimeout(function () { endPairing(); }, PAIR_MS) };
        tellStatus();
    }
    function endPairing(quiet) {
        if (!pair) return;
        clearTimeout(pair.timer);
        pair = null;
        if (!quiet) tellStatus();
    }
    function addPhone(title, key) {
        if (phones.length >= MAX_PHONES) {                        // the one not seen for the longest time makes room
            var old = phones.filter(function (p) { return !conns.some(function (c) { return c.phone === p; }); }).sort(function (a, b) { return a.at - b.at; })[0];
            if (!old) return null;
            phones.splice(phones.indexOf(old), 1);
        }
        var p = { id: newKey(8), name: title || "?", key: key, at: Date.now() };
        phones.push(p);
        note("phone music: a phone was added");
        clearTimeout(pair.timer);
        pair = null;
        keep();
        tell({ t: "paired", phone: p.name });
        tellStatus();
        return p;
    }
    function askCode(c, m) {
        var title = clean(m.name, 60), typed = typeof m.code === "string" || typeof m.code === "number" ? String(m.code) : "";
        if (!pair) { c.ws.send('{"t":"denied","why":"Add a Phone is not open on the TV"}'); c.ws.close(); return; }
        if (!typed) {
            // One code at a time: a second phone waits for the first one to finish
            if (pair.conn && pair.conn !== c && pair.conn.ws.open && Date.now() - pair.codeAt < CODE_MS) { c.ws.send('{"t":"denied"}'); c.ws.close(); return; }
            pair.code = String(1000 + crypto.randomBytes(4).readUInt32BE(0) % 9000);
            pair.codeAt = Date.now();
            pair.conn = c;
            pair.name = title;
            c.wait(CODE_MS);
            c.ws.send('{"t":"code"}');
            tell({ t: "code", code: pair.code, phone: title });
            return;
        }
        var fresh = pair.conn === c && pair.code && Date.now() - pair.codeAt < CODE_MS;
        if (fresh && same(typed, pair.code)) {
            var p = addPhone(pair.name, newKey(20));
            if (p) c.ws.send(JSON.stringify({ t: "key", key: p.key, tv: name })); else c.ws.send('{"t":"denied"}');
            c.wait(HELLO_MS);
            return;
        }
        c.ws.send('{"t":"badcode"}');
        if (++pair.tries >= CODE_TRIES) { c.ws.close(); endPairing(); }           // somebody is guessing: a new code has to be asked for on the TV
        else if (!fresh) c.ws.close();
    }
    function same(a, b) {
        a = Buffer.from(String(a)); b = Buffer.from(String(b));
        return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    function proof(key, challenge) { return crypto.createHmac("sha256", key).update(challenge).digest("hex"); }

    function socketIdle(conn, ms) { try { conn.socket.setTimeout(ms); } catch (e) {} }

    /* ---------- a phone ---------- */
    function onPhone(c, text) {
        var clock = Date.now(), m = JSON.parse(text);
        if (!m || typeof m !== "object") throw new Error("not a message");
        // A song says a few words when it changes: more than 80 messages in 10 s is not a song
        if (clock - c.since > 10000) { c.since = clock; c.count = 0; }
        if (++c.count > 80) { c.ws.kill(); return; }
        if (!c.phone) {
            if (m.t === "pair") { askCode(c, m); return; }
            var given = String(m.proof || "").toLowerCase(), found = null;
            if (m.t === "hello") {
                phones.forEach(function (p) { if (same(proof(p.key, c.challenge), given)) found = p; });
                if (!found && pair && same(proof(pair.key, c.challenge), given)) found = addPhone(clean(m.name, 60), pair.key);
            }
            if (!found) { note("phone music: a phone without a valid key was refused"); c.ws.send('{"t":"denied"}'); c.ws.close(); return; }
            c.phone = found;
            c.wait(0);
            c.ws.max = BIG;
            socketIdle(c.ws, 70000);                              // it answers a ping every 25 s
            found.at = clock;
            found.name = clean(m.name, 60) || found.name;
            keep();
            c.ws.send(JSON.stringify({ t: "welcome", tv: name }));
            if (!pinger) pinger = setInterval(function () { conns.forEach(function (x) { if (x.phone) x.ws.ping(); }); }, 25000);
            tellStatus();
            return;
        }
        if (m.t === "art") {
            // A JPEG in base64, or nothing: it goes in a page as a picture's address
            var id = String(m.id), jpg = m.jpg;
            if (!/^[0-9a-f]{6,40}$/.test(id) || typeof jpg !== "string" || jpg.length > ART_MAX || !/^\/9j\/[A-Za-z0-9+\/]+={0,2}$/.test(jpg)) return;
            if (!arts[id]) order.push(id);
            arts[id] = jpg;
            while (order.length > ARTS_KEPT) delete arts[order.shift()];
            if (shown && shown.art === id) pages.forEach(tellSong);          // it came after its song
        } else if (m.t === "now") { c.now = song(m, clock); c.nowAt = clock; show(); }
        else if (m.t === "stop") { c.now = null; show(); }
    }

    function onUpgrade(req, socket, head) {
        var from = socket.remoteAddress, path = String(req.url).split("?")[0];
        socket.on("error", function () {});
        if (path !== "/phone" || !isPrivate(from) || !ownOrigin(req.headers) || conns.filter(function (c) { return c.ws.open; }).length >= MAX_CONNS ||
            conns.filter(function (c) { return c.ws.open && c.from === from; }).length >= PER_ADDRESS) { socket.destroy(); return; }
        var c = { from: from, challenge: crypto.randomBytes(16).toString("hex"), phone: null, now: null, nowAt: 0, since: 0, count: 0, timer: null };
        // How long it may stay without having proved who it is
        c.wait = function (ms) { clearTimeout(c.timer); if (ms) c.timer = setTimeout(function () { if (!c.phone) c.ws.kill(); }, ms); };
        c.ws = ws.accept(req, socket, head, {
            max: SMALL, idle: CODE_MS + 10000,                    // a code being typed is a silence; wait() cuts the rest
            text: function (x, text) { onPhone(c, text); },
            closed: function () { gone(c); }
        });
        if (!c.ws) return;
        conns.push(c);
        c.wait(HELLO_MS);
        c.ws.send(JSON.stringify({ t: "challenge", n: c.challenge }));
    }
    function gone(c) {
        clearTimeout(c.timer);
        if (pair && pair.conn === c && pair.code) { pair.conn = null; pair.code = ""; tellStatus(); tell({ t: "code", code: "" }); }
        function drop() {
            conns = conns.filter(function (x) { return x !== c; });
            if (!conns.some(function (x) { return x.phone; })) { clearInterval(pinger); pinger = null; }
            if (c.phone) { c.phone = null; tellStatus(); }
            if (c.now) { c.now = null; show(); }
        }
        // A phone that changes room loses the Wi-Fi for a moment: its song stays a few seconds
        if (c.now && server) setTimeout(drop, GRACE_MS); else drop();
    }

    /* ---------- on and off ---------- */
    function start(tvName) {
        if (tvName) name = clean(tvName, 60) || name;
        if (server) return;
        problem = "";
        var s = server = http.createServer(function (req, res) {
            var ok = req.url === "/info" && req.method === "GET" && isPrivate(req.socket.remoteAddress);
            res.writeHead(ok ? 200 : 404, { "Content-Type": "application/json", Connection: "close" });
            res.end(ok ? JSON.stringify({ app: "apl-launcher", v: 1, platform: o.platform || "webos", name: name }) : "");
        });
        s.maxConnections = 24;
        s.headersTimeout = 6000;
        s.on("connection", function (k) { k.setTimeout(8000, function () { k.destroy(); }); });
        s.on("clientError", function (e, k) { try { k.destroy(); } catch (x) {} });
        s.on("upgrade", onUpgrade);
        s.on("error", function (e) {
            note("phone music: " + (e.code || e.message));
            if (server === s) { server = null; problem = String(e.code || "error"); tellStatus(); }
        });
        s.listen(PORT, o.address || "0.0.0.0", function () { note("phone music: listening on " + PORT); tellStatus(); });
    }
    function stop() {
        endPairing(true);
        var s = server;
        server = null;
        clearInterval(pinger);
        pinger = null;
        if (s) { try { s.close(); } catch (e) {} note("phone music: stopped"); }
        conns.slice().forEach(function (c) { c.now = null; c.ws.close(); });
        arts = {}; order = [];
        show();
        tellStatus();
    }

    /* id "*": every phone */
    function forget(id) {
        var out = phones.filter(function (p) { return id === "*" || p.id === id; });
        if (!out.length) return;
        phones = phones.filter(function (p) { return out.indexOf(p) === -1; });
        conns.slice().forEach(function (c) { if (out.indexOf(c.phone) !== -1) { c.now = null; c.phone = null; c.ws.close(); } });
        keep();
        show();
        tellStatus();
    }
    /* A message from the launcher's page */
    function fromPage(m) {
        if (!m || typeof m !== "object") return;
        if (m.t === "cmd") command(m["do"], m.pos);
        else if (m.t === "pairing") { if (m.on) startPairing(); else endPairing(); }
        else if (m.t === "forget") forget(String(m.id || ""));
    }

    return { start: start, stop: stop, attach: attach, fromPage: fromPage, status: status, setPhones: setPhones,
             phones: function () { return phones; }, on: function () { return !!server; } };
}

module.exports = { create: create, song: song };
