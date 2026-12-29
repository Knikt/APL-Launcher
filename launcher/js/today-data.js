/* ============================================================
   today-data.js: what Today (today.js) shows, read from outside.

   Nothing is drawn here and nothing runs on its own: today.js asks, while the
   board or its screen saver is on the screen. Every answer is kept in
   localStorage (apl.today.c.*: small, thrown away first when the storage is
   full, never in the settings copy), so a card is there at once and a source
   is asked no more often than it needs.

     Weather    Open-Meteo, the city of weather.js. No key.
     Calendar   private iCal addresses (.ics: Google, iCloud, Outlook…), read here.
     Sports     ESPN's public scoreboards (SOURCE below, the only place that knows it). No key.
     News       an RSS or Atom feed, titles and short summaries as text.
     Moon       worked out from the date.

   Most calendars and feeds don't let a page of another origin read them (CORS).
   Android's page reads everything itself; elsewhere the launcher's own helper on
   the screen fetches the text: Samsung's bridge (/fetch-text), LG's service ("text").
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var DAY = 86400000, MIN = 60000, PRE = "apl.today.c.";
    var MAX_TEXT = 8 * 1024 * 1024;

    function two(n) { return (n < 10 ? "0" : "") + n; }
    function ymd(d) { return d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()); }
    function hash(s) {
        var h = 5381, i;
        for (i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
        return h.toString(36);
    }
    function fault(code, extra) { var e = new Error(code); e.code = code; e.extra = extra; return e; }

    /* ---------- what is kept ---------- */
    var memo = {}, busy = {}, failed = {};
    function kept(name) {
        if (memo[name]) return memo[name];
        try { var o = JSON.parse(global.localStorage.getItem(PRE + name) || "null"); if (o && typeof o === "object" && o.d) return (memo[name] = o); } catch (e) {}
        return null;
    }
    function keep(name, data) {
        memo[name] = { at: Date.now(), d: data };
        if (sys.keep) sys.keep(PRE + name, JSON.stringify(memo[name]));
        return data;
    }
    function drop(name) { delete memo[name]; delete failed[name]; try { global.localStorage.removeItem(PRE + name); } catch (e) {} }
    /* The kept answer while it is fresh, else a new one. A source that failed is left alone for two minutes. */
    function fresh(name, ttl, force, ask) {
        var o = kept(name), now = Date.now();
        if (!force && o && Math.abs(now - o.at) < ttl) return Promise.resolve(o.d);
        if (busy[name]) return busy[name];
        if (!force && failed[name] && Math.abs(now - failed[name].at) < 2 * MIN) return Promise.reject(failed[name].e);
        return (busy[name] = ask().then(function (d) {
            delete busy[name]; delete failed[name];
            return keep(name, d);
        }, function (e) {
            delete busy[name];
            failed[name] = { at: Date.now(), e: e };
            throw e;
        }));
    }
    /* Teams no longer followed, a feed changed: what nobody asked for in ten days goes */
    function sweep() {
        try {
            var names = [], i, k, o;
            for (i = 0; i < global.localStorage.length; i++) { k = global.localStorage.key(i); if (k && k.indexOf(PRE) === 0) names.push(k); }
            names.forEach(function (n) {
                try { o = JSON.parse(global.localStorage.getItem(n)); } catch (e) { o = null; }
                if (!o || Math.abs(Date.now() - o.at) > 10 * DAY) global.localStorage.removeItem(n);
            });
        } catch (e) {}
    }

    /* ---------- reading an address ---------- */
    /* The words of a feed that is not in UTF-8 (Folha, some calendars): its own set, said in the header or on its first line */
    function decode(buf, type) {
        var bytes = new Uint8Array(buf), head = "", i, m, name;
        for (i = 0; i < Math.min(200, bytes.length); i++) head += String.fromCharCode(bytes[i]);
        m = /charset=["']?([\w-]+)/i.exec(type || "") || /encoding=["']([\w-]+)["']/i.exec(head);
        name = m ? m[1] : "utf-8";
        try { return new global.TextDecoder(name).decode(bytes); } catch (e) { return new global.TextDecoder("utf-8").decode(bytes); }
    }
    function ask(url, ms, json) {
        return new Promise(function (resolve, reject) {
            var stop = global.AbortController ? new global.AbortController() : null, opts = { credentials: "omit", referrerPolicy: "no-referrer" };
            if (stop) opts.signal = stop.signal;
            var timer = setTimeout(function () { reject(fault("timeout")); if (stop) stop.abort(); }, ms || 15000);
            global.fetch(url, opts).then(function (r) {
                if (!r.ok) throw fault("http", r.status);
                if (Number(r.headers.get("content-length") || 0) > MAX_TEXT) throw fault("big");
                if (json) return r.json();
                return r.arrayBuffer().then(function (b) { return decode(b, r.headers.get("content-type")); });
            }).then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e && e.code ? e : fault("offline")); });
        });
    }
    function json(url, ms) { return ask(url, ms, true); }

    /* The helper of this screen, or null (Android's page needs none; the PC preview has none) */
    function helper() {
        var P = APL.platform;
        if (P && P.name === "android") return null;
        if (P && P.service) return function (o) {                                   // LG (webos/service/text.js)
            return (P.lunaOnce ? P.lunaOnce("luna://com.knikt.apllauncher.service/text", o, 40000) : P.service("text", o)).then(function (r) {
                if (r.error) throw fault(r.error, r.status);
                return String(r.text || "");
            }, function (e) { throw fault(/unknown method/i.test(String(e && e.message)) ? "old" : "offline"); });
        };
        if (sys.bridge && !sys.PREVIEW) return function (o) {                       // Samsung (bridge/service.js, overlay/bridge)
            // The address goes in the body: the bridge writes the paths it is asked in its log
            return sys.bridge("POST", "/fetch-text", JSON.stringify(o), 40000).then(function (r) {
                if (r.status === 200) return String(r.body || "");
                var why = {};
                try { why = JSON.parse(r.body || "{}") || {}; } catch (e) {}
                throw fault(r.status === 404 ? "old" : why.error || "offline", why.status);
            }, function () { throw fault("offline"); });
        };
        return null;
    }
    var closed = {};             // origins this page may not read itself: straight to the helper from then on
    /* since: a calendar's finished events are left out by the helper (years of them would take long to hand over) */
    function text(url, since) {
        var help = helper(), origin = (/^https?:\/\/[^\/?#]+/i.exec(url) || [""])[0].toLowerCase();
        if (!origin) return Promise.reject(fault("address"));
        function viaHelper(e) {
            if (!help || (e && e.code === "http")) throw e || fault("offline");
            return help({ url: url, since: since || "" }).then(function (t) { closed[origin] = true; return t; });
        }
        if (help && closed[origin]) return viaHelper();
        return ask(url, 20000).catch(viaHelper);
    }

    /* ============================================================
       Calendars: iCalendar (RFC 5545), the part people's calendars use
       ============================================================ */
    /* A long line is cut in several, the next ones beginning with a space: put back whole */
    function unfold(t) { return String(t).replace(/\r?\n[ \t]/g, ""); }

    /* Without the events that are over and what is not shown (descriptions, guests): ten years of a calendar are
       a few megabytes. The same in the helpers (service.js, text.js, Program.cs). since: "20261227". */
    function trim(t, since) {
        var parts = unfold(t).split("BEGIN:VEVENT"), out = parts[0], i, end, head, last, m, re, rule, until;
        for (i = 1; i < parts.length; i++) {
            end = parts[i].indexOf("END:VEVENT");
            if (end === -1) continue;
            head = parts[i].slice(0, end); last = ""; re = /\n(?:DTSTART|DTEND|RECURRENCE-ID)[^:\n]*:(\d{8})/g;
            while ((m = re.exec(head))) if (m[1] > last) last = m[1];
            rule = /\nRRULE[^:\n]*:([^\r\n]*)/.exec(head);
            until = rule && /UNTIL=(\d{8})/.exec(rule[1]);
            if (!since || last >= since || (rule && !(until && until[1] < since)) || /\n(?:RDATE|DURATION:P\d+[DW])/.test(head)) {
                out += "BEGIN:VEVENT" + head.replace(/\r?\n(?:DESCRIPTION|ATTENDEE|ORGANIZER|ATTACH|COMMENT|URL|CREATED|DTSTAMP|LAST-MODIFIED|CATEGORIES|X-[A-Z0-9-]+)[;:][^\r\n]*/g, "") + "END:VEVENT";
            }
            out += parts[i].slice(end + 10);
        }
        return out;
    }

    function words(s) { return String(s).replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").replace(/\s+/g, " ").trim(); }
    /* NAME;PARAM=x;PARAM="y:z":value */
    function property(line) {
        var i, q = false, c, at = -1, name, params = {};
        for (i = 0; i < line.length; i++) {
            c = line.charAt(i);
            if (c === "\"") q = !q;
            else if (c === ":" && !q) { at = i; break; }
        }
        if (at === -1) return null;
        name = line.slice(0, at).split(";");
        name.slice(1).forEach(function (p) { var e = p.indexOf("="); if (e > 0) params[p.slice(0, e).toUpperCase()] = p.slice(e + 1).replace(/^"|"$/g, ""); });
        return { name: name[0].toUpperCase(), params: params, value: line.slice(at + 1) };
    }
    /* A date or a time, as written: the clock on the wall of its zone */
    function stamp(value, params) {
        var m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(String(value).trim());
        if (!m) return null;
        return { dn: Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY, sec: m[4] ? +m[4] * 3600 + +m[5] * 60 + (+m[6] || 0) : 0,
                 day: !m[4], utc: !!m[7], tz: params && params.TZID || "" };
    }
    function offset(v) { var m = /^([+-])(\d\d)(\d\d)/.exec(v || ""); return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0; }

    /* ---------- time zones ----------
       By their usual name ("Europe/Paris") from the browser's own table; by any other name (Outlook's "Romance
       Standard Time") from the rules the calendar carries (VTIMEZONE); otherwise this screen's time. */
    var formats = {};
    function format(tz) {
        if (formats[tz] === undefined) {
            try { formats[tz] = new global.Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }); }
            catch (e) { formats[tz] = null; }
        }
        return formats[tz];
    }
    function zoneOffset(f, ms) {            // minutes east of UTC
        var m = f.format(new Date(ms)).match(/\d+/g).map(Number);
        return Math.round((Date.UTC(m[2], m[0] - 1, m[1], m[3] % 24, m[4], m[5]) - ms) / MIN);
    }
    function known(tz) {
        var parts = String(tz).split("/"), i, f = null;
        if (parts.length === 1) return /^(UTC|GMT)$/i.test(tz) ? format(tz) : null;
        for (i = 0; i < parts.length - 1 && !f; i++) f = format(parts.slice(i).join("/"));        // "/freeassociation.sourceforge.net/Europe/Paris"
        return f;
    }
    function weekday(dn) { return (((dn + 4) % 7) + 7) % 7; }                       // 0: Sunday
    var DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
    /* the nth weekday of a month as a day number (n < 0: from its end), or null */
    function nth(y, mo, wd, n) {
        var first = Date.UTC(y, mo, 1) / DAY, len = Date.UTC(y, mo + 1, 1) / DAY - first, d;
        if (n > 0) d = (wd - weekday(first) + 7) % 7 + (n - 1) * 7;
        else { var last = first + len - 1; d = len - 1 - (weekday(last) - wd + 7) % 7 + (n + 1) * 7; }
        return d >= 0 && d < len ? first + d : null;
    }
    /* Which part of the calendar's own zone applies at that moment of the wall clock */
    function ruleOffset(zone, dn, sec) {
        var best = null, at = dn * 86400 + sec, year = new Date(dn * DAY).getUTCFullYear();
        zone.forEach(function (z) {
            [year, year - 1].forEach(function (y) {
                var on = z.at.dn, b;
                if (z.rule) {
                    b = /(-?\d+)?([A-Z]{2})/.exec(z.rule.BYDAY || "");
                    if (z.rule.BYMONTH && b) on = nth(y, +z.rule.BYMONTH - 1, DAYS[b[2]], +(b[1] || 1));
                    else on = Date.UTC(y, new Date(z.at.dn * DAY).getUTCMonth(), new Date(z.at.dn * DAY).getUTCDate()) / DAY;
                    if (on === null || on < z.at.dn) return;
                    if (z.rule.UNTIL && stamp(z.rule.UNTIL) && on > stamp(z.rule.UNTIL).dn) return;
                }
                var t = on * 86400 + z.at.sec;
                if (t <= at && (!best || t > best.t)) best = { t: t, off: z.to };
            });
        });
        return best ? best.off : zone.length ? zone[0].from : 0;
    }
    /* A moment on the wall of its zone, in milliseconds */
    function instant(dn, sec, s, zones) {
        var wall = dn * DAY + sec * 1000, d, f, off;
        if (s.utc) return wall;
        if (!s.day && s.tz) {
            f = known(s.tz);
            if (f) { off = zoneOffset(f, wall); off = zoneOffset(f, wall - off * MIN); return wall - off * MIN; }
            if (zones[s.tz]) return wall - ruleOffset(zones[s.tz], dn, sec) * MIN;
        }
        d = new Date(wall);              // no zone, or a whole day: this screen's own time
        return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime();
    }

    function parseRule(v) {
        var r = {};
        String(v).split(";").forEach(function (p) { var e = p.indexOf("="); if (e > 0) r[p.slice(0, e).toUpperCase()] = p.slice(e + 1).trim().toUpperCase(); });
        return r;
    }
    function parse(t) {
        var out = { name: "", zones: {}, events: [] }, stack = [], ev = null, zone = null, part = null;
        if (!/BEGIN:VCALENDAR/i.test(t)) throw fault("format");
        unfold(t).split(/\r?\n/).forEach(function (line) {
            if (!line) return;
            var p = property(line), top = stack[stack.length - 1];
            if (!p) return;
            if (p.name === "BEGIN") {
                stack.push(p.value.toUpperCase());
                if (/^VEVENT$/i.test(p.value)) ev = { ex: [], add: [] };
                else if (/^VTIMEZONE$/i.test(p.value)) zone = { id: "", parts: [] };
                else if (zone && /^(STANDARD|DAYLIGHT)$/i.test(p.value)) part = { at: null, from: 0, to: 0, rule: null };
                return;
            }
            if (p.name === "END") {
                stack.pop();
                if (/^VEVENT$/i.test(p.value)) { if (ev && ev.start) out.events.push(ev); ev = null; }
                else if (/^VTIMEZONE$/i.test(p.value)) { if (zone && zone.id) out.zones[zone.id] = zone.parts; zone = null; }
                else if (part && /^(STANDARD|DAYLIGHT)$/i.test(p.value)) { if (part.at) zone.parts.push(part); part = null; }
                return;
            }
            if (part) {
                if (p.name === "DTSTART") part.at = stamp(p.value);
                else if (p.name === "TZOFFSETFROM") part.from = offset(p.value);
                else if (p.name === "TZOFFSETTO") part.to = offset(p.value);
                else if (p.name === "RRULE") part.rule = parseRule(p.value);
                return;
            }
            if (zone) { if (p.name === "TZID") zone.id = p.value; return; }
            if (top === "VCALENDAR" && p.name === "X-WR-CALNAME") { out.name = words(p.value).slice(0, 60); return; }
            if (!ev || top !== "VEVENT") return;
            switch (p.name) {
                case "UID": ev.uid = p.value; break;
                case "SUMMARY": ev.title = words(p.value).slice(0, 120); break;
                case "LOCATION": ev.place = words(p.value).slice(0, 120); break;
                case "DTSTART": ev.start = stamp(p.value, p.params); break;
                case "DTEND": ev.end = stamp(p.value, p.params); break;
                case "DURATION":
                    var m = /P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/.exec(p.value) || [];
                    ev.lasts = (+(m[1] || 0) * 7 + +(m[2] || 0)) * 86400 + +(m[3] || 0) * 3600 + +(m[4] || 0) * 60 + +(m[5] || 0);
                    break;
                case "RRULE": ev.rule = parseRule(p.value); break;
                case "EXDATE": p.value.split(",").forEach(function (v) { var s = stamp(v, p.params); if (s) ev.ex.push(s); }); break;
                case "RDATE": p.value.split(",").forEach(function (v) { var s = stamp(v.split("/")[0], p.params); if (s) ev.add.push(s); }); break;
                case "RECURRENCE-ID": ev.instead = stamp(p.value, p.params); break;
                case "STATUS": ev.off = /CANCELLED/i.test(p.value); break;
            }
        });
        return out;
    }

    function numbers(v) { return v ? v.split(",").map(Number).filter(function (n) { return !isNaN(n); }) : null; }
    /* The days (as day numbers) a repeating event falls on, up to the day hi. Days before lo are counted, not given. */
    function repeats(ev, lo, hi, zones) {
        var r = ev.rule, base = ev.start.dn, step = Math.max(1, +(r.INTERVAL || 1)), count = +(r.COUNT || 0), days = [], n = 0, done = false, turns = 0;
        var until = r.UNTIL ? stamp(r.UNTIL) : null, months = numbers(r.BYMONTH), mdays = numbers(r.BYMONTHDAY), pos = numbers(r.BYSETPOS);
        var by = r.BYDAY ? r.BYDAY.split(",").map(function (b) { var m = /^([+-]?\d+)?([A-Z]{2})$/.exec(b.trim()); return m ? { n: +(m[1] || 0), wd: DAYS[m[2]] } : null; }).filter(Boolean) : null;
        var start = new Date(base * DAY), sy = start.getUTCFullYear(), sm = start.getUTCMonth(), sd = start.getUTCDate();
        function past(dn) {
            if (!until || dn < until.dn - 1) return false;
            if (until.day || ev.start.day) return dn > until.dn;
            return until.utc ? instant(dn, ev.start.sec, ev.start, zones) > instant(until.dn, until.sec, until, zones) : dn > until.dn || (dn === until.dn && ev.start.sec > until.sec);
        }
        function put(dn) {
            if (done || dn < base) return;
            if (dn > hi || past(dn) || (count && n >= count)) { done = true; return; }
            n++;
            if (dn >= lo) days.push(dn);
        }
        function inMonths(dn) { return !months || months.indexOf(new Date(dn * DAY).getUTCMonth() + 1) !== -1; }
        /* The days of one month the rule names, in order */
        function month(y, mo) {
            var len = Date.UTC(y, mo + 1, 1) / DAY - Date.UTC(y, mo, 1) / DAY, first = Date.UTC(y, mo, 1) / DAY, set = [], d;
            y = new Date(first * DAY).getUTCFullYear(); mo = new Date(first * DAY).getUTCMonth();
            if (by) {
                by.forEach(function (b) {
                    if (b.n) { d = nth(y, mo, b.wd, b.n); if (d !== null) set.push(d); }
                    else for (d = nth(y, mo, b.wd, 1); d < first + len; d += 7) set.push(d);
                });
                if (mdays) set = set.filter(function (dn) { return mdays.indexOf(dn - first + 1) !== -1 || mdays.indexOf(dn - first - len) !== -1; });
            } else (mdays || [sd]).forEach(function (m) { d = m > 0 ? m : len + 1 + m; if (d >= 1 && d <= len) set.push(first + d - 1); });
            set.sort(function (a, b) { return a - b; });
            return pos ? set.filter(function (x, i) { return pos.indexOf(i + 1) !== -1 || pos.indexOf(i - set.length) !== -1; }) : set;
        }
        var k, week, from;
        if (r.FREQ === "DAILY") {
            for (k = count ? 0 : Math.max(0, Math.floor((lo - base) / step)); !done && turns++ < 5000; k++) {
                week = base + k * step;
                if (week > hi) break;
                if (inMonths(week) && (!by || by.some(function (b) { return b.wd === weekday(week); })) && (!mdays || mdays.indexOf(new Date(week * DAY).getUTCDate()) !== -1)) put(week);
            }
        } else if (r.FREQ === "WEEKLY") {
            var ws = DAYS[r.WKST] === undefined ? 1 : DAYS[r.WKST], first = base - (weekday(base) - ws + 7) % 7;
            var list = (by && by.length ? by.map(function (b) { return b.wd; }) : [weekday(base)]).map(function (wd) { return (wd - ws + 7) % 7; }).sort(function (a, b) { return a - b; });
            for (k = count ? 0 : Math.max(0, Math.floor((lo - first) / 7 / step) - 1); !done && turns++ < 5000; k++) {
                week = first + k * step * 7;
                if (week > hi) break;
                list.forEach(function (d) { if (inMonths(week + d)) put(week + d); });
            }
        } else if (r.FREQ === "MONTHLY") {
            from = new Date(lo * DAY);
            for (k = count ? 0 : Math.max(0, Math.floor(((from.getUTCFullYear() - sy) * 12 + from.getUTCMonth() - sm) / step) - 1); !done && turns++ < 2000; k++) {
                if (Date.UTC(sy, sm + k * step, 1) / DAY > hi) break;
                if (inMonths(Date.UTC(sy, sm + k * step, 1) / DAY)) month(sy, sm + k * step).forEach(put);
            }
        } else if (r.FREQ === "YEARLY") {
            from = new Date(lo * DAY);
            for (k = count ? 0 : Math.max(0, Math.floor((from.getUTCFullYear() - sy) / step) - 1); !done && turns++ < 500; k++) {
                if (Date.UTC(sy + k * step, 0, 1) / DAY > hi) break;
                (months ? months.slice().sort(function (a, b) { return a - b; }) : [sm + 1]).forEach(function (m) { month(sy + k * step, m - 1).forEach(put); });
            }
        } else put(base);
        return days;
    }

    /* What happens between two moments: [{ t, e, all, s: title, l: place }], sorted. A whole day begins at this screen's midnight. */
    function happenings(cal, from, to) {
        var out = [], moved = {}, lo = Math.floor(from / DAY) - 1, hi = Math.ceil(to / DAY) + 1;
        function key(s) { return s.day ? "d" + s.dn : instant(s.dn, s.sec, s, cal.zones); }
        cal.events.forEach(function (ev) { if (ev.instead && ev.uid) (moved[ev.uid] = moved[ev.uid] || {})[key(ev.instead)] = 1; });
        cal.events.forEach(function (ev) {
            if (ev.off) return;
            var s = ev.start, zones = cal.zones, long, days, skip = {}, first = instant(s.dn, s.sec, s, zones);
            if (s.day) long = ev.end ? Math.max(1, ev.end.dn - s.dn) : Math.max(1, Math.round((ev.lasts || 86400) / 86400));
            else long = ev.end ? Math.max(0, instant(ev.end.dn, ev.end.sec, ev.end, zones) - first) : (ev.lasts || 0) * 1000;
            var before = s.day ? long : Math.ceil(long / DAY);
            days = ev.rule && !ev.instead ? repeats(ev, lo - before, hi, zones) : [s.dn];
            ev.ex.forEach(function (x) { skip[key(x)] = 1; if (x.day) skip["d" + x.dn] = 1; });
            function add(t, e) {
                if (e > from && t < to || t >= from && t < to) out.push({ t: t, e: e, all: s.day ? 1 : 0, s: ev.title || "", l: ev.place || "" });
            }
            days.forEach(function (dn) {
                var t = instant(dn, s.sec, s, zones), un = !ev.instead && moved[ev.uid];
                if (skip["d" + dn] || skip[t] || (un && un[s.day ? "d" + dn : t])) return;
                add(t, s.day ? instant(dn + long, 0, s, zones) : t + long);
            });
            if (!ev.instead) ev.add.forEach(function (x) {
                var t = instant(x.dn, x.day ? s.sec : x.sec, x.day ? s : x, zones);
                if (days.indexOf(x.dn) === -1 || !ev.rule) add(t, s.day ? instant(x.dn + long, 0, s, zones) : t + long);
            });
        });
        out.sort(function (a, b) { return a.t - b.t || b.all - a.all || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0); });
        // The same moment twice (an RDATE that is also the first day)
        return out.filter(function (x, i) { var p = out[i - 1]; return !p || p.t !== x.t || p.s !== x.s || p.e !== x.e; });
    }

    /* ---------- the addresses: a secret ----------
       A private iCal address opens the whole calendar to whoever has it. Kept apart from the settings
       (apl.today.secret, per profile), never in the copy the phone page gives, never shown whole. */
    var SECRET = "apl.today.secret", MAX_CALS = 4;
    function secrets() { try { var o = JSON.parse(global.localStorage.getItem(SECRET) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
    function who() { var p = sys.profiles && sys.profiles.current && sys.profiles.current(); return String(p && p.id || "p1"); }
    function mine() { var s = secrets()[who()] || {}; return { cals: Array.isArray(s.cals) ? s.cals : [], feed: s.feed && s.feed.u ? s.feed : null }; }
    function setMine(m) {
        var all = secrets(), out = {}, ids = sys.profiles && sys.profiles.list ? sys.profiles.list().map(function (p) { return p.id; }) : [who()];
        all[who()] = m;
        ids.forEach(function (id) { if (all[id]) out[id] = all[id]; });       // a profile that was removed: its addresses go
        sys.save(SECRET, out);
    }
    function host(u) { return ((/^https?:\/\/([^\/?#:]+)/i.exec(u) || [])[1] || "").replace(/^www\./, ""); }
    function address(u) {
        u = String(u || "").trim().replace(/^webcals?:\/\//i, "https://");
        return /^https?:\/\/[^\s\/?#]+\.?[^\s]*$/i.test(u) && u.length < 1000 ? u : "";
    }

    function readCal(url) {
        var now = Date.now(), midnight = new Date(); midnight.setHours(0, 0, 0, 0);
        var since = ymd(new Date(now - 2 * DAY));
        return text(url, since).then(function (t) {
            var cal = parse(trim(t, since));
            return { n: cal.name, ev: happenings(cal, midnight.getTime(), midnight.getTime() + 45 * DAY).slice(0, 150) };
        });
    }
    var calendar = {
        list: function () { return mine().cals.map(function (c) { return { name: c.n || host(c.u), host: host(c.u) }; }); },
        full: function () { return mine().cals.length >= MAX_CALS; },
        /* From the phone: tried first, kept only once it reads as a calendar. Answers { name, count } */
        add: function (url) {
            url = address(url);
            if (!url) return Promise.reject(fault("address"));
            var m = mine();
            if (!m.cals.some(function (c) { return c.u === url; }) && m.cals.length >= MAX_CALS) return Promise.reject(fault("many"));
            return readCal(url).then(function (d) {
                var now = mine(), found = null;
                now.cals.forEach(function (c) { if (c.u === url) found = c; });
                if (!found) { found = { u: url }; now.cals.push(found); }
                found.n = d.n || host(url);
                setMine(now);
                keep("cal." + hash(url), d);
                return { name: found.n, count: d.ev.length };
            });
        },
        remove: function (i) {
            var m = mine(), c = m.cals[i];
            if (!c) return;
            drop("cal." + hash(c.u));
            m.cals.splice(i, 1);
            setMine(m);
        },
        /* { ev: [ …, c: which calendar ], cals, wrong: how many could not be read } */
        kept: function () { return join(mine().cals.map(function (c) { var o = kept("cal." + hash(c.u)); return o && o.d; }), 0); },
        get: function (force) {
            var cals = mine().cals, wrong = 0, last = null;
            if (!cals.length) return Promise.resolve(null);
            return Promise.all(cals.map(function (c) {
                return fresh("cal." + hash(c.u), 30 * MIN, force, function () { return readCal(c.u); }).catch(function (e) {
                    wrong++; last = e;
                    var o = kept("cal." + hash(c.u));
                    return o && o.d;
                });
            })).then(function (all) {
                if (wrong && !all.some(Boolean)) throw last;
                return join(all, wrong);
            });
        }
    };
    function join(all, wrong) {
        var ev = [], midnight = new Date(), any = false; midnight.setHours(0, 0, 0, 0);
        all.forEach(function (d, i) {
            if (!d) return;
            any = true;
            (d.ev || []).forEach(function (x) { if (x.e > midnight.getTime() || x.t >= midnight.getTime()) ev.push({ t: x.t, e: x.e, all: x.all, s: x.s, l: x.l, c: i }); });
        });
        ev.sort(function (a, b) { return a.t - b.t || b.all - a.all; });
        return any ? { ev: ev, cals: all.length, wrong: wrong } : null;
    }

    /* ============================================================
       Weather
       ============================================================ */
    var weather = {
        place: function () { return APL.weather && APL.weather.place ? APL.weather.place() : null; },
        key: function (p) { return "w." + p.lat.toFixed(2) + "," + p.lon.toFixed(2); },
        kept: function () { var p = weather.place(), o = p && kept(weather.key(p)); return o ? o.d : null; },
        get: function (force) {
            var p = weather.place();
            if (!p) return Promise.resolve(null);
            var f = APL.weather.unit ? APL.weather.unit(p) === "fahrenheit" : p.cc === "US", mph = f || p.cc === "GB";
            return fresh(weather.key(p), 30 * MIN, force, function () {
                return json("https://api.open-meteo.com/v1/forecast?latitude=" + p.lat + "&longitude=" + p.lon +
                    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m" +
                    "&hourly=temperature_2m,weather_code,is_day,precipitation_probability&forecast_hours=25" +
                    "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max&forecast_days=7" +
                    "&temperature_unit=" + (f ? "fahrenheit" : "celsius") + (mph ? "&wind_speed_unit=mph" : "") + "&timezone=auto").then(function (j) {
                    var c = j.current, h = j.hourly, d = j.daily;
                    if (!c || !h || !d || typeof c.temperature_2m !== "number") throw fault("format");
                    return {
                        cur: { t: c.temperature_2m, f: c.apparent_temperature, h: c.relative_humidity_2m, w: c.wind_speed_10m, c: c.weather_code, d: c.is_day !== 0 },
                        mph: mph, off: j.utc_offset_seconds,
                        hours: h.time.map(function (t, i) { return { h: +t.slice(11, 13), t: h.temperature_2m[i], c: h.weather_code[i], d: h.is_day[i] !== 0, p: h.precipitation_probability[i] || 0 }; }).slice(0, 25),
                        days: d.time.map(function (t, i) {
                            return { d: t, c: d.weather_code[i], hi: d.temperature_2m_max[i], lo: d.temperature_2m_min[i], p: d.precipitation_probability_max[i] || 0,
                                     rise: String(d.sunrise[i]).slice(11, 16), set: String(d.sunset[i]).slice(11, 16) };
                        })
                    };
                });
            });
        }
    };

    /* ============================================================
       The moon: where it is between the new moon before now, the full one and the next new one.
       Right within a quarter of an hour: the day of a full moon is its real day.
       ============================================================ */
    /* The k-th new moon since January 2000 (k + 0.5: the full one after it), in ms: Meeus, Astronomical Algorithms,
       chapter 49, its first terms */
    function lunation(k) {
        var r = Math.PI / 180, T = k / 1236.85, full = k % 1 !== 0, E = 1 - 0.002516 * T;
        var M = (2.5534 + 29.1053567 * k) * r, L = (201.5643 + 385.81693528 * k + 0.0107582 * T * T) * r, F = (160.7108 + 390.67050284 * k) * r;
        var jd = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - (full ? 0.40614 : 0.4072) * Math.sin(L) + (full ? 0.17302 : 0.17241) * E * Math.sin(M) +
            0.0161 * Math.sin(2 * L) + 0.0104 * Math.sin(2 * F) + 0.0074 * E * Math.sin(L - M) - 0.00515 * E * Math.sin(L + M) + 0.00208 * E * E * Math.sin(2 * M);
        return (jd - 2440587.5) * DAY - 69000;                                    // 69 s between the astronomers' time and ours
    }
    function moon(ms) {
        var k = Math.floor((ms - Date.UTC(2000, 0, 6)) / (29.530588861 * DAY)) - 1;
        while (lunation(k + 1) <= ms) k++;
        var from = lunation(k), full = lunation(k + 0.5), to = lunation(k + 1);
        var part = ms < full ? 0.5 * (ms - from) / (full - from) : 0.5 + 0.5 * (ms - full) / (to - full);
        return { part: part, lit: Math.round(100 * (1 - Math.cos(2 * Math.PI * part)) / 2),
                 phase: Math.floor(part * 8 + 0.5) % 8,                               // 0 new, 2 first quarter, 4 full, 6 last quarter
                 full: ms < full ? full : lunation(k + 1.5), fresh: to };
    }

    /* ============================================================
       Sports. SOURCE is all that knows where the results come from.

       ESPN's public JSON, the one its own site and many apps read: no key, no account, readable by any
       page, but not documented and never promised. To change it, write another SOURCE with the same calls:
         board(league, day)  the matches of a league around now (or of one day): { events, next }
         teams(league)       [{ i: id, n: name, l: logo }]
         team(league, id)    the next matches of one team, cups included when the source knows them
       A match: { i, lg: league, ln: its name, t: start, st: "pre" | "in" | "post", sh: a short word for the
       state, ck: the match clock, pd: period, h / a: { i, n, l, s: score, w: won } } ; a race: { …, n: name, ss: session }
       ============================================================ */
    /* id at the source, name, sport, the countries it comes first in */
    var LEAGUES = [
        ["soccer/fra.1", "Ligue 1", "soccer", "FR"], ["soccer/eng.1", "Premier League", "soccer", "GB IE"], ["soccer/esp.1", "LaLiga", "soccer", "ES"],
        ["soccer/ger.1", "Bundesliga", "soccer", "DE AT"], ["soccer/ita.1", "Serie A", "soccer", "IT"], ["soccer/por.1", "Primeira Liga", "soccer", "PT"],
        ["soccer/tur.1", "Süper Lig", "soccer", "TR"], ["soccer/ned.1", "Eredivisie", "soccer", "NL"], ["soccer/bel.1", "Pro League", "soccer", "BE"],
        ["soccer/bra.1", "Brasileirão", "soccer", "BR"], ["soccer/mex.1", "Liga MX", "soccer", "MX"], ["soccer/usa.1", "MLS", "soccer", "US CA"],
        ["soccer/uefa.champions", "Champions League", "soccer", ""], ["soccer/uefa.europa", "Europa League", "soccer", ""],
        ["basketball/nba", "NBA", "basketball", "US CA"], ["football/nfl", "NFL", "football", "US"], ["hockey/nhl", "NHL", "hockey", "CA US"],
        ["baseball/mlb", "MLB", "baseball", "US"], ["rugby/270559", "Top 14", "rugby", "FR"], ["rugby/180659", "Six Nations", "rugby", "FR GB IE IT"],
        ["racing/f1", "Formula 1", "racing", ""]
    ];
    function league(id) { for (var i = 0; i < LEAGUES.length; i++) if (LEAGUES[i][0] === id) return LEAGUES[i]; return null; }

    var SOURCE = (function () {
        var API = "https://site.api.espn.com/apis/site/v2/sports/", IMG = "https://a.espncdn.com";
        /* A logo drawn at its size by the source (500 px pictures otherwise), the version for dark backgrounds when there is one */
        function logo(u, dark) {
            var m = /^https?:\/\/a\.espncdn\.com(\/i\/[^?]+\.png)/.exec(String(u || ""));
            if (!m) return "";
            return IMG + "/combiner/i?img=" + (dark === false ? m[1].replace("/500-dark/", "/500/") : m[1].replace(/\/500\/(scoreboard\/)?/, "/500-dark/")) + "&w=96&h=96&transparent=true";
        }
        function side(c) {
            var t = c.team || {}, s = c.score && typeof c.score === "object" ? c.score.displayValue : c.score;
            return { i: String(t.id || c.id || ""), n: String(t.shortDisplayName || t.displayName || t.name || "?").slice(0, 40), b: String(t.abbreviation || "").slice(0, 5),
                     l: String(t.logo || ((t.logos || [])[0] || {}).href || ""), s: s === undefined || s === null ? "" : String(s).slice(0, 6), w: c.winner ? 1 : 0, k: String(t.color || "").slice(0, 6) };
        }
        function match(e, lg, name) {
            var c = (e.competitions || [])[0], st, ty, own;
            if (!c || !e.date) return [];
            own = e.league && e.league.slug ? lg.split("/")[0] + "/" + e.league.slug : lg;
            if (own !== lg && league(own)) name = league(own)[1];
            else if (own !== lg) name = String(e.league.shortName || e.league.name || name).slice(0, 40);
            if (lg === "racing/f1") return e.competitions.map(function (s) {
                st = s.status || {}; ty = st.type || {};
                return { i: String(s.id), lg: lg, ln: name, t: Date.parse(s.date), st: ty.state || "pre", sh: ty.name || "", n: String(e.shortName || e.name || "").slice(0, 60), ss: String((s.type || {}).abbreviation || "") };
            }).filter(function (s) { return !/^FP/.test(s.ss); });              // practice sessions: too many lines
            st = c.status || e.status || {}; ty = st.type || {};
            var h = null, a = null;
            (c.competitors || []).forEach(function (x) { if (x.homeAway === "away") a = side(x); else h = h || side(x); });
            if (!h || !a) return [];
            return [{ i: String(e.id), lg: own, ln: name, t: Date.parse(e.date), st: ty.state || "pre", sh: String(ty.name || ""), ck: String(st.displayClock || "").slice(0, 10),
                      pd: +st.period || 0, sd: String(ty.shortDetail || "").slice(0, 24), h: h, a: a }];
        }
        function events(list, lg) {
            var out = [], name = (league(lg) || [])[1] || "";
            (list || []).forEach(function (e) { try { out = out.concat(match(e, lg, name)); } catch (x) {} });
            return out.filter(function (e) { return !isNaN(e.t); });
        }
        function board(lg, day) {
            return json(API + lg + "/scoreboard" + (day ? "?dates=" + day : "")).then(function (j) {
                var cal = ((j.leagues || [])[0] || {}).calendar || [], next = "", now = Date.now();
                // The league's match days: the first one still to come, asked when the current one is over
                cal.forEach(function (d) { if (!next && typeof d === "string" && Date.parse(d) > now) next = d.slice(0, 10).replace(/-/g, ""); });
                return { events: events(j.events, lg).slice(0, 40), next: next };
            });
        }
        return {
            name: "ESPN", logo: logo, board: board,
            teams: function (lg) {
                return json(API + lg + "/teams?limit=60").then(function (j) {
                    var list = (((((j.sports || [])[0] || {}).leagues || [])[0] || {}).teams) || [];
                    return list.map(function (t) { t = t.team || {}; return { i: String(t.id), n: String(t.displayName || t.name || "?").slice(0, 40), l: String(((t.logos || [])[0] || {}).href || "") }; })
                        .sort(function (a, b) { return a.n.localeCompare(b.n); });
                });
            },
            team: function (lg, id) {
                // Football: every competition of the club; the other sports only say the next match
                if (/^soccer\//.test(lg)) return json(API + "soccer/all/teams/" + id + "/schedule?fixture=true").then(function (j) { return events(j.events, lg).slice(0, 6); });
                return json(API + lg + "/teams/" + id).then(function (j) { return events((j.team || {}).nextEvent, lg).slice(0, 6); });
            }
        };
    })();

    var MAX_LEAGUES = 6, MAX_TEAMS = 12;
    function followed() {
        var f = sys.pref("todayTeams") || {};
        return { leagues: (f.leagues || []).filter(league), teams: (f.teams || []).filter(function (t) { return t && league(t.l); }) };
    }
    /* A match on now, or about to begin, or that should have ended by now */
    function hot(e) { var d = Date.now() - e.t; return e.st === "in" || (e.st === "pre" && d > -3 * MIN && d < 4 * 3600000); }
    function boards(f) {
        var need = {};
        f.leagues.forEach(function (l) { need[l] = 1; });
        f.teams.forEach(function (t) {
            var o = kept("t." + t.l + "." + t.i);
            ((o && o.d) || []).forEach(function (e) { if (hot(e) && league(e.lg)) need[e.lg] = 1; });      // that match's own competition, for its score
        });
        return Object.keys(need);
    }
    function boardOf(lg, force) {
        var o = kept("s." + lg), live = o && o.d.events.some(hot);
        return fresh("s." + lg, live ? 55000 : 30 * MIN, force, function () {
            return SOURCE.board(lg).then(function (b) {
                var now = Date.now();
                if (!b.next || b.events.some(function (e) { return e.st !== "post" && e.t > now - 6 * 3600000; })) return b;
                return SOURCE.board(lg, b.next).then(function (n) { return { events: b.events.filter(function (e) { return e.t > now - 2 * DAY; }).concat(n.events), next: n.next }; }, function () { return b; });
            });
        });
    }
    function matches(f) {
        var seen = {}, out = [], now = Date.now();
        function put(e, wanted) {
            if (!wanted || seen[e.i] || e.t < now - 1.5 * DAY || e.t > now + 40 * DAY || (e.st === "pre" && now - e.t > 6 * 3600000)) return;
            seen[e.i] = 1; out.push(e);
        }
        function ours(e) { return f.leagues.indexOf(e.lg) !== -1 || (e.h && f.teams.some(function (t) { return t.l.split("/")[0] === e.lg.split("/")[0] && (t.i === e.h.i || t.i === e.a.i); })); }
        LEAGUES.forEach(function (l) { var o = kept("s." + l[0]); ((o && o.d.events) || []).forEach(function (e) { put(e, ours(e)); }); });       // the scoreboards first: they have the score
        f.teams.forEach(function (t) { var o = kept("t." + t.l + "." + t.i); ((o && o.d) || []).forEach(function (e) { put(e, true); }); });
        function rank(e) { return e.st === "in" ? 0 : e.st === "pre" ? 1 : 2; }
        out.sort(function (a, b) { return rank(a) - rank(b) || (a.st === "post" ? b.t - a.t : a.t - b.t); });
        return out;
    }
    var sports = {
        LEAGUES: LEAGUES, source: SOURCE.name, logo: SOURCE.logo, followed: followed, max: { leagues: MAX_LEAGUES, teams: MAX_TEAMS },
        any: function () { var f = followed(); return f.leagues.length + f.teams.length > 0; },
        teams: function (lg) { return fresh("l." + lg, 7 * DAY, false, function () { return SOURCE.teams(lg); }); },
        kept: function () { var f = followed(), m = matches(f); return m.length ? m : null; },
        live: function () { return matches(followed()).some(hot); },
        get: function (force) {
            var f = followed(), last = null, bad = 0, asked = 0;
            if (!f.leagues.length && !f.teams.length) return Promise.resolve(null);
            function soft(p) { asked++; return p.catch(function (e) { bad++; last = e; }); }
            return Promise.all(f.teams.map(function (t) {
                return soft(fresh("t." + t.l + "." + t.i, 3 * 3600000, force, function () { return SOURCE.team(t.l, t.i); }));
            })).then(function () {
                return Promise.all(boards(f).map(function (l) { return soft(boardOf(l, force)); }));
            }).then(function () {
                var m = matches(f);
                if (!m.length && bad && bad === asked) throw last;
                return m;
            });
        }
    };

    /* ============================================================
       News: RSS 2.0, RSS 1.0 (RDF) and Atom
       ============================================================ */
    /* Public feeds of general news, three at most for a country, in its language. Any other address: from the phone. */
    var FEEDS = {
        FR: ["France", ["franceinfo", "https://www.franceinfo.fr/titres.rss"], ["Le Monde", "https://www.lemonde.fr/rss/une.xml"], ["L'Équipe", "https://dwh.lequipe.fr/api/edito/rss?path=/"]],
        BE: ["Belgique / België", ["RTBF Info", "https://rss.rtbf.be/article/rss/highlight_rtbf_info.xml?source=internal"], ["VRT NWS", "https://www.vrt.be/vrtnws/nl.rss.articles.xml"]],
        CH: ["Suisse / Schweiz", ["RTS Info", "https://www.rts.ch/info/?format=rss/news"], ["SRF News", "https://www.srf.ch/news/bnf/rss/1646"]],
        CA: ["Canada", ["CBC News", "https://www.cbc.ca/webfeed/rss/rss-topstories"], ["Radio-Canada", "https://ici.radio-canada.ca/rss/4159"]],
        GB: ["United Kingdom", ["BBC News", "https://feeds.bbci.co.uk/news/rss.xml"], ["The Guardian", "https://www.theguardian.com/uk/rss"], ["Sky News", "https://feeds.skynews.com/feeds/rss/home.xml"]],
        US: ["United States", ["NPR", "https://feeds.npr.org/1001/rss.xml"], ["The New York Times", "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml"], ["CBS News", "https://www.cbsnews.com/latest/rss/main"]],
        AU: ["Australia", ["ABC News", "https://www.abc.net.au/news/feed/51120/rss.xml"]],
        IN: ["India", ["The Hindu", "https://www.thehindu.com/news/national/feeder/default.rss"], ["NDTV", "https://feeds.feedburner.com/ndtvnews-top-stories"]],
        DE: ["Deutschland", ["tagesschau", "https://www.tagesschau.de/index~rss2.xml"], ["ZEIT ONLINE", "https://newsfeed.zeit.de/index"], ["DER SPIEGEL", "https://www.spiegel.de/schlagzeilen/tops/index.rss"]],
        AT: ["Österreich", ["ORF News", "https://rss.orf.at/news.xml"]],
        ES: ["España", ["EL PAÍS", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada"], ["El Mundo", "https://e00-elmundo.uecdn.es/elmundo/rss/portada.xml"], ["RTVE", "https://api2.rtve.es/rss/temas_noticias.xml"]],
        MX: ["América Latina", ["BBC Mundo", "https://feeds.bbci.co.uk/mundo/rss.xml"], ["La Jornada", "https://www.jornada.com.mx/rss/edicion.xml"], ["Infobae", "https://www.infobae.com/arc/outboundfeeds/rss/"]],
        PT: ["Portugal", ["RTP Notícias", "https://www.rtp.pt/noticias/rss"], ["Público", "https://feeds.feedburner.com/PublicoRSS"], ["Observador", "https://observador.pt/feed/"]],
        BR: ["Brasil", ["g1", "https://g1.globo.com/rss/g1/"], ["Folha de S.Paulo", "https://feeds.folha.uol.com.br/emcimadahora/rss091.xml"], ["BBC News Brasil", "https://feeds.bbci.co.uk/portuguese/rss.xml"]],
        IT: ["Italia", ["ANSA", "https://www.ansa.it/sito/ansait_rss.xml"]],
        NL: ["Nederland", ["NOS Nieuws", "https://feeds.nos.nl/nosnieuwsalgemeen"]],
        PL: ["Polska", ["TVN24", "https://tvn24.pl/najnowsze.xml"], ["RMF24", "https://www.rmf24.pl/feed"], ["Polsat News", "https://www.polsatnews.pl/rss/wszystkie.xml"]],
        TR: ["Türkiye", ["NTV", "https://www.ntv.com.tr/gundem.rss"], ["TRT Haber", "https://www.trthaber.com/sondakika.rss"], ["BBC News Türkçe", "https://feeds.bbci.co.uk/turkce/rss.xml"]],
        MY: ["Malaysia", ["Berita Harian", "https://www.bharian.com.my/feed"], ["Malaysiakini", "https://www.malaysiakini.com/rss/my/news.rss"], ["FMT", "https://www.freemalaysiatoday.com/feed/"]]
    };
    var SAME = { IE: "GB", NZ: "AU", LU: "FR", AR: "MX", CL: "MX", CO: "MX", PE: "MX" }, BY_LANG = { fr: "FR", de: "DE", es: "ES", pt: "BR", pl: "PL", tr: "TR", ms: "MY", en: "US" };
    function country() {
        var cc = "";
        try { cc = APL.live && APL.live.region ? APL.live.region() : global.localStorage.getItem("apl.region") || ""; } catch (e) {}
        var lang = String(APL.lang || "en"), home = FEEDS[cc] ? cc : SAME[cc];
        // A screen in another language than its country's (an English launcher in Paris stays in France: its news are read, not translated)
        return home || BY_LANG[lang] || "US";
    }
    function feed() {
        var m = mine(), want = sys.pref("todayFeed"), found = null;
        if (want === "own" && m.feed) return { n: m.feed.n || host(m.feed.u), u: m.feed.u, own: true };
        Object.keys(FEEDS).forEach(function (cc) { FEEDS[cc].slice(1).forEach(function (f) { if (f[1] === want) found = f; }); });
        found = found || FEEDS[country()][1];
        return { n: found[0], u: found[1] };
    }
    /* Titles and summaries as plain text, whatever they are written in (&eacute;, <b>, &amp;#039;) */
    function plain(s, max) {
        var t = String(s || "");
        for (var i = 0; i < 2 && /[<&]/.test(t); i++) {
            try { t = new global.DOMParser().parseFromString(t, "text/html").body.textContent || ""; } catch (e) { break; }
        }
        // French signs keep their space, but never begin a line
        t = t.replace(/\s+/g, " ").trim().replace(/ ([?!:;»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
        return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, "") + "…" : t;
    }
    function parseFeed(t) {
        function read(x) { return new global.DOMParser().parseFromString(x.replace(/^[\s\uFEFF]+/, ""), "text/xml"); }
        var doc = read(t), list, out = [], seen = {};
        // An "&" left alone or "&nbsp;" stops an XML reader: written as text, and read again
        if (doc.getElementsByTagName("parsererror").length) doc = read(t.replace(/&(?!#\d+;|#x[0-9a-f]+;|amp;|lt;|gt;|quot;|apos;)/gi, "&amp;"));
        list = doc.getElementsByTagName("item");
        if (!list.length) list = doc.getElementsByTagName("entry");
        function child(node, names) {
            for (var i = 0; i < names.length; i++) for (var c = node.firstElementChild; c; c = c.nextElementSibling) if (c.nodeName.toLowerCase() === names[i]) return c;
            return null;
        }
        function val(node, names) { var c = child(node, names); return c ? c.textContent : ""; }
        for (var i = 0; i < list.length && out.length < 30; i++) {
            var it = list[i], title = plain(val(it, ["title"]), 200), link = val(it, ["link"]).trim(), c;
            if (!title || seen[title]) continue;
            seen[title] = 1;
            for (c = it.firstElementChild; !link && c; c = c.nextElementSibling) if (c.nodeName.toLowerCase() === "link" && (c.getAttribute("rel") || "alternate") === "alternate") link = c.getAttribute("href") || "";
            var at = Date.parse(val(it, ["pubdate", "published", "dc:date", "updated"])), sum = plain(val(it, ["description", "summary"]), 280);
            out.push({ t: title, l: /^https?:\/\//i.test(link) && link.length < 600 ? link : "", at: isNaN(at) ? 0 : at, s: sum === title ? "" : sum });
        }
        if (!out.length) throw fault("format");
        var first = doc.getElementsByTagName("title")[0];
        return { n: plain(first && first.textContent, 60), items: out };
    }
    function readFeed(u) { return text(u).then(parseFeed); }
    var news = {
        FEEDS: FEEDS, country: country, feed: feed,
        kept: function () { var o = kept("n." + hash(feed().u)); return o ? o.d : null; },
        get: function (force) { var f = feed(); return fresh("n." + hash(f.u), 20 * MIN, force, function () { return readFeed(f.u); }); },
        /* An address sent from the phone, tried first */
        setOwn: function (url) {
            url = address(url);
            if (!url) return Promise.reject(fault("address"));
            return readFeed(url).then(function (d) {
                var m = mine();
                m.feed = { u: url, n: d.n || host(url) };
                setMine(m);
                keep("n." + hash(url), d);
                sys.setPref("todayFeed", "own");
                return { name: m.feed.n, count: d.items.length };
            });
        },
        own: function () { var m = mine(); return m.feed ? m.feed.n || host(m.feed.u) : ""; }
    };

    APL.todayData = {
        weather: weather, calendar: calendar, sports: sports, news: news, moon: moon, sweep: sweep, ymd: ymd,
        // for the tests (E:/APL-work/v2/l4) and nothing else
        ics: { trim: trim, parse: parse, happenings: happenings }, rss: parseFeed, text: text
    };
})(window);
