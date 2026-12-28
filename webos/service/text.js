/* ============================================================
   text.js: a calendar or a news feed for Today (2.0), on LG.

   The launcher's page may not read every site itself (CORS): a private calendar's address and most newspapers'
   feeds don't allow it. The page tries first, then asks here with "text" { url, since }, answered with { text } or
   { error, status }. http and https only, five redirections, certificates checked, 25 s and 8 MB at most, and never
   written in the log: a calendar's address is its key. The same as launcher/bridge/service.js (Samsung's web
   bridge, one file) and overlay/bridge/Program.cs (Samsung's .NET bridge). Android's page needs none.
   ============================================================ */
"use strict";

var http = require("http");
var https = require("https");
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
/* done(error, status, text): error is "" or one word ("http" with its status, "timeout", "offline", "big", "address") */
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
        try {
            req = (to.protocol === "https:" ? https : http).request({ hostname: to.hostname, port: to.port || undefined, path: to.path || "/", method: "GET", auth: to.auth || undefined,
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
        req.on("error", function () { finish("offline"); });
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
