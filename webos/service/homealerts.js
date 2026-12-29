/* ============================================================
   homealerts.js: Home Alerts over the app in front, on LG (2.0).

   The launcher's page (launcher/js/homealerts.js) shows the alerts of Home Assistant while it is on screen. With an
   app in front, this service listens instead: one WebSocket to Home Assistant, with the entities the user chose and
   nothing else, the same rules (alertrules.js, copied here from launcher/js by tools/make-webos.py), and each alert
   as one of the TV's own notifications, with the camera's picture when there is one.
   It connects out; nothing here waits for a connection. The token is kept in memory only.
   ============================================================ */
"use strict";

var http = require("http");
var https = require("https");
var ws = require("./ws.js");
var RULES = require("./alertrules.js");

var WAITS = [2000, 5000, 15000, 60000, 300000], PICTURE_MAX = 300000, PING_MS = 60000;

/* o: { log(text), toast(text, picture in base64 or "") } */
function create(o) {
    var conf = null, told = "", rules = null, conn = null, ear = false, tries = 0, timer = 0, pings = 0, from = 0, turn = 0;

    /* The camera's picture as it is now: "" when it does not come within 4 seconds or is not a small JPEG */
    function picture(camera, done) {
        var over = false, parts = [], size = 0, req, timeout;
        function end(b64) { if (over) return; over = true; clearTimeout(timeout); try { req.abort(); } catch (e) {} done(b64); }
        timeout = setTimeout(function () { end(""); }, 4000);
        try {
            var u = new URL(conf.url + "/api/camera_proxy/" + camera + "?width=512&height=288");
            req = (u.protocol === "https:" ? https : http).get({ hostname: u.hostname, port: u.port || (u.protocol === "https:" ? 443 : 80), path: u.pathname + u.search,
                                                                headers: { Authorization: "Bearer " + conf.token }, agent: false }, function (r) {
                if (r.statusCode !== 200) { r.resume(); end(""); return; }
                r.on("data", function (d) { size += d.length; if (size > PICTURE_MAX) end(""); else if (!over) parts.push(d); });
                r.on("end", function () { var b = Buffer.concat(parts); end(b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? b.toString("base64") : ""); });
            });
            req.on("error", function () { end(""); });
        } catch (e) { end(""); }
    }
    function tell(a) {
        var words = a.title + (a.text ? " \u00b7 " + a.text : "");
        if (!ear) return;
        if (!a.camera) { o.toast(words, ""); return; }
        picture(a.camera, function (jpg) { if (ear) o.toast(words, jpg); });
    }

    function drop() {
        turn++;
        clearTimeout(timer);
        clearInterval(pings);
        if (conn) conn.close();
        conn = null;
        if (rules) rules.stop();
    }
    function later() { clearTimeout(timer); if (ear && conf) timer = setTimeout(open, WAITS[Math.min(tries++, WAITS.length - 1)]); }
    function open() {
        drop();
        if (!ear || !conf) return;
        var mine = turn, talk = null;
        ws.connect(conf.url + "/api/websocket", {
            max: 4194304, idle: 200000,
            text: function (c, text) { if (mine === turn) talk.receive(text); },
            closed: function () { if (mine === turn) { drop(); later(); } }
        }, function (err, c) {
            if (mine !== turn) { if (c) c.close(); return; }
            if (err) { o.log("home alerts: " + err.message); later(); return; }
            conn = c;
            talk = RULES.session({ token: conf.token, rules: rules, send: function (m) { c.send(JSON.stringify(m)); }, on: function (what) {
                if (mine !== turn) return;
                if (what === "ready") tries = 0;
                else if (what === "refused") { o.log("home alerts: Home Assistant refused the token"); drop(); tries = WAITS.length - 1; later(); }   // asked again rarely: Home Assistant bans who insists
            } });
            // Home Assistant's own pings keep the link: one of ours tells when it is gone (ws.js "idle")
            pings = setInterval(function () { c.ping(); }, PING_MS);
        });
    }
    return {
        on: function () { return !!conf; },
        /* What the page gives: { url, token, ... } (alertrules.js clean), or null: off */
        configure: function (c) {
            var url = c && String(c.url || ""), key = c && String(c.token || ""), id = JSON.stringify(c || null);
            if (id === told) return;
            told = id;
            drop();
            conf = null; rules = null;
            if (!c || !/^https?:\/\/[^\s\/?#@]{1,250}$/i.test(url) || !/^[\x21-\x7e]{1,2000}$/.test(key)) return;
            // What happened while the page was there has been told by it
            rules = RULES.create(c, tell, function (ms) { return ms < from; });
            conf = { url: url, token: key };
            if (ear) open();
        },
        /* Is an app in front? The page says no as long as it is on screen. */
        listen: function (yes) {
            if (yes === ear) return;
            ear = yes;
            tries = 0;
            if (!yes) { drop(); return; }
            from = Date.now();
            open();
        }
    };
}

module.exports = { create: create };
