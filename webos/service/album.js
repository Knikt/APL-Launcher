/* ============================================================
   album.js: Family Album (2.1), the photo server of the home, relayed on this screen only (127.0.0.1).

   The page asks the person's own Immich server for its pictures, and that server doesn't say that another page
   may read them (CORS): the TV's browser then keeps the answers for itself. Asked here instead. The page gives
   the address and the key once (open), and gets a random word back: only /album/<that word>/... answers.
   Read-only by construction: the five questions below and nothing else, sent to that address and no other, the
   key added here. No redirection is followed with the key. Certificates are checked: one made at home is refused
   and said so. Nothing is written in a log.
   The same code is in launcher/bridge/service.js (Samsung's web bridge, one file) and, in C#, in
   overlay/bridge/AlbumRelay.cs (Samsung's .NET bridge). Android's page asks by itself.
   ============================================================ */
"use strict";

var http = require("http"), https = require("https"), crypto = require("crypto"), parseUrl = require("url").parse;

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

module.exports = { start: albumStart, relay: albumRelay };
