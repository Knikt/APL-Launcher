/* ============================================================
   text.js: a calendar or a news feed for Today (2.0), on LG.

   The launcher's page may not read every site itself (CORS): a private calendar's address and most newspapers'
   feeds don't allow it. The page tries first, then asks here with "text" { url, since }, answered with { text } or
   { error, status }. http and https only, five redirections, certificates checked, never an address of the home or of
   the TV, 25 s and 8 MB at most, and never written in the log: a calendar's address is its key. The same as
   launcher/bridge/service.js (Samsung's web bridge, one file) and overlay/bridge/WebText.cs (Samsung's .NET bridge). Android's page needs none.
   ============================================================ */
"use strict";

var http = require("http");
var https = require("https");
var os = require("os");
var net = require("net");
var dns = require("dns");
var zlib = require("zlib");
var parseUrl = require("url").parse, joinUrl = require("url").resolve;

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

/* One request of the page: respond({ returnValue, text } or { returnValue, error, status }) */
function handle(p, respond) {
    fetchText(String(p.url || ""), String(p.since || ""), function (error, code, text) {
        respond(error ? { returnValue: true, error: error, status: code } : { returnValue: true, text: text });
    });
}

exports.handle = handle;
