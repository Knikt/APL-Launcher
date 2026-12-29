/* ============================================================
   today.js: Today, a board of widgets (2.0), and the screen saver made of them.

   Left from the first app of the dock opens it, as Today View sits left of the
   first Home Screen page on an iPhone or an iPad; or its own tile, or Settings.
   Back, or Right from its right edge, goes back home.

   Large cards on a grid of four columns: a small card takes one, a wide one
   takes two, and each row is filled. OK opens a card larger; hold OK moves it,
   removes it or changes what it shows. Which cards, and their order, belong to
   the profile (pref todayCards).

   What the cards show comes from today-data.js. Nothing is asked and nothing
   runs unless the board, or its screen saver, is on the screen: then one timer
   a minute, on the minute.

   Everything that comes from outside (events, titles, teams) is put in the page
   as text, never as HTML.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, D = APL.todayData, t = APL.t;
    if (!D || APL.ccOverlay) return;                 // the Control Center over the apps (LG) has no board
    var DAY = 86400000, MIN = 60000, K = APL.KEY;
    var TILE = "apl.today";

    /* ---------- small tools ---------- */
    /* h("div", "cls", ["text", node]) : strings are text */
    function h(tag, cls, kids) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        (kids === undefined || kids === null ? [] : Array.isArray(kids) ? kids : [kids]).forEach(function (k) {
            if (k === null || k === undefined || k === false) return;
            e.appendChild(typeof k === "object" ? k : document.createTextNode(String(k)));
        });
        return e;
    }
    function ic(name, size, stroke, cls) { var e = document.createElement("span"); e.className = "tico" + (cls ? " " + cls : ""); e.innerHTML = APL.icon(name, size, stroke); return e; }
    function two(n) { return (n < 10 ? "0" : "") + n; }
    function upper(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    /* 76%, 76 % or %76 */
    function pct(n) { n = Math.round(n) || 0; return APL.lang === "tr" ? "%" + n : /^(fr|de)$/.test(APL.lang) ? n + "\u00a0%" : n + "%"; }
    function hhmm(hour, min) { return sys.pref("clock24") ? two(hour) + ":" + two(min) : ((hour % 12) || 12) + ":" + two(min) + (hour < 12 ? " AM" : " PM"); }
    function clock(ms) { var d = new Date(ms); return hhmm(d.getHours(), d.getMinutes()); }
    function wall(s) { var m = /^(\d\d):(\d\d)/.exec(s || ""); return m ? hhmm(+m[1], +m[2]) : ""; }          // "08:41", a place's own time
    function hourOnly(n) { return sys.pref("clock24") ? two(n) + ":00" : ((n % 12) || 12) + (n < 12 ? " AM" : " PM"); }
    function date(ms, opts) { try { return upper(new Date(ms).toLocaleDateString(APL.locale, opts)); } catch (e) { return new Date(ms).toDateString(); } }
    function midnight(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
    function dayGap(ms) { return Math.round((midnight(ms) - midnight(Date.now())) / DAY); }
    function dayName(ms, long) {
        var n = dayGap(ms);
        if (n === 0) return t("Today");
        if (n === 1) return t("Tomorrow");
        if (n === -1) return t("Yesterday");
        if (long) return date(ms, { weekday: "long", day: "numeric", month: "long" });
        return n > 1 && n < 7 ? date(ms, { weekday: "long" }) : date(ms, { weekday: "short", day: "numeric", month: "short" });
    }
    function deg(n) { return (Math.round(n) || 0) + "°"; }
    /* Why a source has nothing to say, in the words of someone on a sofa */
    function why(e, id) {
        var c = e && e.code;
        if (id === "weather" || id === "sports") c = "";                        // no address of the user's there
        if (c === "old") return t("Install APL Launcher again with APL Launcher Setup to read this on your screen.");
        if (c === "home") return t("This address is on your home network: only one on the internet can be read here.");
        if (c === "http" || c === "address") return t("This address no longer answers.");
        if (c === "format") return t("This address doesn't lead to what was expected.");
        if (c === "big") return t("There is too much to read there.");
        return t("Can't be read right now.");
    }

    /* ---------- weather words ---------- */
    function skyIcon(code, day) { return APL.weather && APL.weather.icon ? APL.weather.icon(code, day) : "cloud"; }
    function sky(code, day, size, stroke) { var n = skyIcon(code, day); return ic(n, size, stroke || 1.7, "tico--" + n); }
    function skyText(code, day) {
        if (code === 0) return day ? t("Sunny") : t("Clear");
        if (code === 1 || code === 2) return t("Partly Cloudy");
        if (code === 3) return t("Cloudy");
        if (code === 45 || code === 48) return t("Fog");
        if (code >= 51 && code <= 57) return t("Drizzle");
        if ((code >= 61 && code <= 67)) return t("Rain");
        if (code >= 80 && code <= 82) return t("Showers");
        if ((code >= 71 && code <= 77) || code === 85 || code === 86) return t("Snow");
        if (code >= 95) return t("Thunderstorms");
        return t("Cloudy");
    }

    /* ---------- the moon ---------- */
    function moonName(n) {
        return [t("New Moon"), t("Waxing Crescent"), t("First Quarter"), t("Waxing Gibbous"), t("Full Moon"), t("Waning Gibbous"), t("Last Quarter"), t("Waning Crescent")][n];
    }
    /* Its lit side drawn from two arcs: the edge of the disc, and the line between night and day. South of the
       equator it is seen the other way up. */
    function moonPic(part, size, south) {
        var waxing = part < 0.5, p = waxing ? part : 1 - part, k = Math.cos(2 * Math.PI * p), rx = Math.abs(k) * 46;
        var path = "M50 4A46 46 0 0 1 50 96A" + rx.toFixed(1) + " 46 0 0 " + (k > 0 ? 0 : 1) + " 50 4Z", flip = waxing === !!south;
        var e = h("span", "tmoon");
        e.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 100 100" aria-hidden="true"><circle class="tmoon__dark" cx="50" cy="50" r="46"/>' +
            '<g' + (flip ? ' transform="matrix(-1 0 0 1 100 0)"' : "") + '><path class="tmoon__lit" d="' + path + '"/></g></svg>';
        return e;
    }
    function south() { var p = D.weather.place(); return !!p && p.lat < 0; }

    /* ============================================================
       The widgets
       ============================================================ */
    /* wide: takes two columns. get: what it shows (kept answer first). A card says what it would like when it has nothing. */
    var ALL = ["clock", "weather", "calendar", "sports", "news", "home", "upnext"];
    var W = {
        clock: { icon: "clock", name: function () { return t("Clock"); } },
        weather: { icon: "sun", wide: true, name: function () { return t("Weather"); }, src: D.weather },
        calendar: { icon: "calendar", wide: true, name: function () { return t("Calendar"); }, src: D.calendar },
        sports: { icon: "sport", wide: true, name: function () { return t("Sports"); }, src: D.sports },
        news: { icon: "news", wide: true, name: function () { return t("Headlines"); }, src: D.news },
        home: { icon: "house", name: function () { return t("Home"); } },
        upnext: { icon: "playNext", name: function () { return t("Up Next"); }, src: null }
    };

    /* ---- Home Assistant ---- */
    var ha = global.CleanFrameHA;
    function haReady() { return !!(ha && ((ha.connected && ha.connected()) || (ha.preview && ha.ROOMS && ha.ROOMS.length))); }
    var haSince = 0, haSlow = null;           // when it was asked: "Loading…" doesn't stay for a house that isn't there
    function haLate() { return !!(ha.isOnline && !ha.isOnline()) && Date.now() - haSince > 12000; }
    function haState(id) { return (ha.getState && ha.getState(id)) || {}; }
    function haList() {
        var out = [], seen = {};
        (ha && ha.ROOMS || []).forEach(function (r) { (r.devices || []).concat(r.extras || []).forEach(function (d) { if (d && d.id && !seen[d.id] && !(ha.isHidden && ha.isHidden(d.id))) { seen[d.id] = 1; out.push({ id: d.id, name: d.name, type: d.type, room: r.name }); } }); });
        return out;
    }
    /* Temperatures and humidity, from the sensors that say what they measure */
    function haSensors() {
        var all = (ha && ha.getAllStates && ha.getAllStates()) || {}, out = [];
        Object.keys(all).forEach(function (id) {
            var a = (all[id] || {}).attributes || {};
            if (/^sensor\./.test(id) && /^(temperature|humidity)$/.test(a.device_class || "") && a.unit_of_measurement) out.push({ id: id, name: String(a.friendly_name || id), type: "sensor" });
        });
        return out.sort(function (a, b) { return a.name.localeCompare(b.name, APL.locale); }).slice(0, 30);
    }
    var MAX_HOME = 8;
    function haChosen() {
        var want = sys.pref("todayHome"), all = haList(), sensors, out = [];
        if (!want || !want.length) return all.filter(function (d) { return d.type !== "scene"; }).slice(0, 4);
        sensors = haSensors();
        want.forEach(function (id) { all.concat(sensors).forEach(function (d) { if (d.id === id && out.indexOf(d) === -1) out.push(d); }); });
        return out;
    }
    function haOn(d) { var s = haState(d.id).state; return d.type === "media" ? s === "playing" || s === "on" : d.type === "climate" ? !!s && !/^(off|unavailable|unknown)$/.test(s) : s === "on"; }
    function haWord(d) {
        var s = haState(d.id), a = s.attributes || {}, v = s.state;
        if (!v || v === "unavailable" || v === "unknown") return t("No Response");
        if (d.type === "sensor") return (isNaN(+v) ? v : String(Math.round(+v * 10) / 10)) + " " + (a.unit_of_measurement || "");
        if (d.type === "climate") return typeof a.current_temperature === "number" ? a.current_temperature + "°" : haOn(d) ? t("On") : t("Off");
        if (d.type === "light" && haOn(d) && ha.brightnessPct) return pct(ha.brightnessPct(d.id));
        if (d.type === "media" && v === "playing" && a.media_title) return String(a.media_title);
        return haOn(d) ? t("On") : t("Off");
    }
    var HA_ICON = { light: "bulb", climate: "snow", fan: "fan", media: "speaker", "switch": "power", sensor: "sliders", scene: "moon" };

    /* ---- Up Next: what widgets.js knows of Continue Watching ---- */
    var next = { at: 0, list: null, busy: null };
    function nextUp() {
        if (next.busy) return next.busy;
        if (next.list && Date.now() - next.at < 5 * MIN) return Promise.resolve(next.list);
        var w = APL.widgets, apps = w && w.hasCards ? ((APL.allApps && APL.allApps()) || []).filter(function (a) { return !a.virtual && w.hasCards(a.id); }).slice(0, 8) : [];
        next.busy = Promise.all(apps.map(function (a) {
            return w.cardsFor(a.id).then(function (cards) {
                return (cards || []).filter(function (c) { return c && c.title && c.kind !== "channel"; }).slice(0, 4).map(function (c) { return { app: a, card: c }; });
            }, function () { return []; });
        })).then(function (all) {
            // One of each app first, then their second ones: no app fills the row
            var out = [], i, any = true;
            for (i = 0; any; i++) { any = false; all.forEach(function (l) { if (l[i]) { any = true; out.push(l[i]); } }); }
            next.busy = null; next.at = Date.now(); next.list = out.slice(0, 12);
            return next.list;
        });
        return next.busy;
    }
    function resume(it) { close(); if (APL.widgets && APL.widgets.resume) APL.widgets.resume(it.app, it.card); }
    function cardPic(c, w) {
        var u = (c.images || (c.image ? [c.image] : []))[0];
        return u ? (APL.artSize ? APL.artSize(u, w || "w780") : u) : "";
    }

    /* ---- which cards ---- */
    function firstCards() {
        var c = ["clock", "weather"];
        if (haReady()) c.push("home");
        return c.concat(["calendar", "news"]);
    }
    function chosen() {
        var c = sys.pref("todayCards");
        c = Array.isArray(c) ? c : firstCards();
        return c.filter(function (id, i) { return W[id] && c.indexOf(id) === i; });
    }
    function saveCards(c) { sys.setPref("todayCards", c); }
    /* Choosing what a widget shows puts it on the page, if it was not there */
    function bring(id) { if (chosen().indexOf(id) === -1) saveCards(chosen().concat(id)); }

    /* ---------- what each card knows now ---------- */
    var state = {};                       // id: { d: data, e: error, asked }
    function load(id, force) {
        var w = W[id], s = state[id] = state[id] || {}, p;
        if (id === "clock") return;
        if (id === "home") { paint(id); return; }
        if (w.src && s.d === undefined) s.d = w.src.kept() || undefined;
        p = id === "upnext" ? nextUp() : w.src.get(force);
        s.busy = true;
        p.then(function (d) { s.busy = false; s.e = null; s.d = d; paint(id); }, function (e) { s.busy = false; s.e = e; paint(id); });
    }

    /* ---------- the cards ---------- */
    function head(icon, title, right) { return h("div", "tc__head", [ic(icon, 28, 2), h("span", "tc__title", title), right ? h("span", "tc__right", right) : null]); }
    function calm(icon, title, sub) { return h("div", "tc__calm", [ic(icon, 60, 1.5), h("div", "tc__calmt", title), sub ? h("div", "tc__calms", sub) : null]); }
    /* Nothing to show yet: calm while it is asked, the reason once it failed */
    function waiting(id, s) {
        if (s.e) return [head(W[id].icon, W[id].name()), calm("wifiOff", why(s.e, id), s.e.code === "old" ? "" : t("OK to try again"))];
        return [head(W[id].icon, W[id].name()), h("div", "tc__calm tc__calm--wait", t("Loading…"))];
    }

    var FACE = {
        clock: function () {
            var now = Date.now(), m = D.moon(now), d = new Date();
            return [
                h("div", "tc__time", hhmm(d.getHours(), d.getMinutes()).replace(/ [AP]M$/, "")),
                h("div", "tc__date", date(now, { weekday: "long", day: "numeric", month: "long" })),
                h("div", "tc__moon", [moonPic(m.part, 52, south()), h("div", "", [h("div", "tc__moonn", moonName(m.phase)), h("div", "tc__small", t("{n} lit", { n: pct(m.lit) }))])])
            ];
        },
        weather: function (s) {
            var p = D.weather.place(), w = s.d, c, today, hours;
            if (!p) return [head("sun", t("Weather")), calm("cloudSun", t("The weather where you are"), t("OK to choose your city"))];
            if (!w) return waiting("weather", s);
            c = w.cur; today = w.days[0];
            hours = h("div", "tc__hours");
            w.hours.slice(0, 7).forEach(function (x, i) {
                hours.appendChild(h("div", "tc__hour", [h("span", "tc__small", i ? hourOnly(x.h) : t("Now")), sky(x.c, x.d, 40), h("span", "tc__hourt", deg(i ? x.t : c.t))]));
            });
            return [
                h("div", "tc__wtop", [
                    h("div", "", [h("div", "tc__city", p.name), h("div", "tc__temp", deg(c.t))]),
                    h("div", "tc__wright", [sky(c.c, c.d, 58), h("div", "tc__sky", skyText(c.c, c.d)), h("div", "tc__small", t("H: {hi}  L: {lo}", { hi: deg(today.hi), lo: deg(today.lo) })),
                        h("div", "tc__sunl tc__small", [ic("sunrise", 26), wall(today.rise), ic("sunset", 26), wall(today.set)])])
                ]),
                hours
            ];
        },
        calendar: function (s) {
            var now = Date.now(), d = s.d, list, right, last = null;
            var left = h("div", "tc__day", [h("div", "tc__wd", date(now, { weekday: "long" })), h("div", "tc__num", new Date().getDate()), h("div", "tc__small", date(now, { month: "long" }))]);
            if (!D.calendar.list().length) return [h("div", "tc__cal", [left, calm("calendar", t("Your calendar"), t("OK to add it from your phone"))])];
            if (!d) return s.e ? waiting("calendar", s) : [h("div", "tc__cal", [left])];
            list = d.ev.filter(function (e) { return e.all || e.e > now || e.t > now; });
            right = h("div", "tc__events");
            if (!list.length) right.appendChild(calm("check", t("Nothing planned"), t("in the next {n} days", { n: 45 })));
            else if (dayGap(Math.max(list[0].t, now)) > 0) right.appendChild(h("div", "tc__none", t("Nothing more today")));
            // As many as fit whole: an event is 74 px high, a day's name 37, "Nothing more today" 48, and the card 340
            var room = right.firstChild ? 292 : 350;
            list.some(function (e) {
                var day = dayGap(Math.max(e.t, midnight(now))), title = day > 0 && day !== last ? 37 : 0;
                if (room < title + 74) return true;
                if (title) right.appendChild(h("div", "tc__evday", dayName(e.t)));
                last = day; room -= title + 74;
                right.appendChild(event(e, d.cals));
                return false;
            });
            return [h("div", "tc__cal", [left, right])];
        },
        sports: function (s) {
            var m = s.d;
            if (!D.sports.any()) return [head("sport", t("Sports")), calm("sport", t("Your teams and leagues"), t("OK to choose them"))];
            if (!m) return waiting("sports", s);
            var box = h("div", "tc__matches"), live = m.filter(function (x) { return x.st === "in"; }).length;
            if (!m.length) return [head("sport", t("Sports")), calm("sport", t("No matches soon"))];
            m.slice(0, 3).forEach(function (x) { box.appendChild(match(x)); });
            return [head("sport", t("Sports"), live ? h("span", "tlive", t("Live")) : null), box];
        },
        news: function (s) {
            var d = s.d, f = D.news.feed(), list;
            if (!d) return waiting("news", s);
            list = h("div", "tc__news");
            d.items.slice(0, 7).forEach(function (x) { list.appendChild(h("div", "tc__line", x.t)); });      // those that don't fit go to a second column, out of sight
            return [head("news", f.n), list];
        },
        home: function () {
            if (!haReady()) return [head("house", t("Home")), calm("house", t("Your home"), t("OK to connect Home Assistant"))];
            var list = haChosen().slice(0, 4), grid = h("div", "tc__home");
            if (!list.length) return [head("house", t("Home")), haLate() ? calm("wifiOff", t("Can't be read right now.")) :
                ha.isOnline && ha.isOnline() ? calm("house", t("Nothing to show"), t("Hold OK to choose")) : h("div", "tc__calm tc__calm--wait", t("Loading…"))];
            list.forEach(function (d) { grid.appendChild(h("div", "tc__acc" + (d.type !== "sensor" && haOn(d) ? " is-on" : ""), [ic(HA_ICON[d.type] || "power", 34, 1.8), h("div", "tc__accn", d.name), h("div", "tc__accs", haWord(d))])); });
            return [head("house", t("Home"), haLate() ? ic("wifiOff", 26, 2) : null), grid];
        },
        upnext: function (s) {
            var l = s.d, it, pic, u;
            if (!l) return waiting("upnext", s);
            if (!l.length) return [head("playNext", t("Up Next")), calm("playNext", t("Nothing to continue"), t("What you start watching shows up here"))];
            it = l[0]; u = cardPic(it.card);
            pic = h("div", "tc__pic");
            if (u) pic.style.backgroundImage = "url(\"" + encodeURI(decodeURISafe(u)).replace(/"/g, "%22") + "\")"; else pic.appendChild(ic("tv", 80, 1.4));
            if (it.card.progress > 0) { var bar = h("i", ""); bar.style.width = Math.round(it.card.progress * 100) + "%"; pic.appendChild(h("div", "tc__bar", bar)); }
            return [pic, h("div", "tc__nextt", it.card.title), h("div", "tc__small tc__nexts", [it.app.name, it.card.sub].filter(Boolean).join(" · "))];
        }
    };
    function decodeURISafe(u) { try { return decodeURI(u); } catch (e) { return u; } }

    var CAL_COLORS = ["#ff453a", "#0a84ff", "#30d158", "#ff9f0a"];
    function when(e, dayMs) {
        if (e.all) return t("All day");
        // An event of several days: only its first and last ones have an hour
        if (dayMs !== undefined && midnight(e.t) < dayMs) return midnight(e.e) > dayMs ? t("All day") : t("until {time}", { time: clock(e.e) });
        return e.e > e.t && midnight(e.e) === midnight(e.t) ? clock(e.t) + " – " + clock(e.e) : clock(e.t);
    }
    function event(e, cals, dayMs) {
        var bar = h("i", "tev__bar");
        bar.style.background = CAL_COLORS[(cals > 1 ? e.c || 0 : 0) % 4];
        return h("div", "tev", [bar, h("div", "tev__in", [h("div", "tev__t", e.s || t("(No title)")), h("div", "tev__w", when(e, dayMs === undefined ? midnight(Math.max(e.t, Date.now())) : dayMs) + (dayMs !== undefined && e.l ? " · " + e.l : ""))])]);
    }

    /* ---- a match ---- */
    function logo(side, size) {
        var box = h("span", "tm__logo"), img = new Image(), u = D.sports.logo(side.l, !light());
        box.style.width = box.style.height = size + "px";
        function letters() { box.innerHTML = ""; box.appendChild(h("b", "", side.b || side.n.slice(0, 3).toUpperCase())); }
        if (!u) { letters(); return box; }
        img.onerror = function () { var again = D.sports.logo(side.l, false); if (img.src !== again && again) img.src = again; else { img.onerror = null; letters(); } };
        img.alt = ""; img.src = u;
        box.appendChild(img);
        return box;
    }
    function matchState(m) {
        var n = m.pd, sport = m.lg.split("/")[0], q;
        if (/POSTPONED/.test(m.sh)) return t("Postponed");
        if (/CANCELED|CANCELLED|ABANDONED|FORFEIT/.test(m.sh)) return t("Canceled");
        if (m.st === "post") return t("Final");
        if (m.st !== "in") return dayName(m.t);
        if (/HALFTIME/.test(m.sh)) return t("Half-time");
        if (/SHOOTOUT|PENALTY/.test(m.sh)) return t("Penalties");
        if (/DELAY|SUSPENDED/.test(m.sh)) return t("Delayed");
        if (sport === "baseball") { q = /^(Top|Bot|Mid|End)\w*\s+(\d+)/i.exec(m.sd || ""); return q ? (/^b/i.test(q[1]) ? "▼ " : "▲ ") + q[2] : t("Live"); }
        if (sport === "basketball" || sport === "football") return (n > 4 ? t("Overtime") : t("Q{n}", { n: n || 1 })) + (m.ck && m.ck !== "0.0" ? " · " + m.ck : "");
        if (sport === "hockey") return (n > 3 ? t("Overtime") : t("P{n}", { n: n || 1 })) + (m.ck ? " · " + m.ck : "");
        return m.ck && !/^0/.test(m.ck) ? m.ck : t("Live");
    }
    function session(s) { return s === "Race" ? t("Race") : s === "Qual" ? t("Qualifying") : s === "SR" ? t("Sprint") : s === "SS" ? t("Sprint Qualifying") : s; }
    function match(m, big) {
        var size = big ? 60 : 56, row, mid, score = m.st !== "pre" && m.h && m.h.s !== "";
        if (!m.h) {                         // a race
            return h("div", "tm tm--race", [ic("flag", big ? 44 : 40, 1.7), h("div", "tm__race", [h("div", "tm__name", m.n), h("div", "tm__sub", session(m.ss))]),
                h("div", "tm__mid", [h("div", "tm__score", m.st === "pre" ? clock(m.t) : m.st === "in" ? t("Live") : t("Final")), h("div", "tm__sub", m.st === "pre" ? dayName(m.t) : "")])]);
        }
        mid = h("div", "tm__mid", [h("div", "tm__score", score ? m.h.s + " – " + m.a.s : clock(m.t)), h("div", "tm__sub" + (m.st === "in" ? " tm__sub--live" : ""), matchState(m))]);
        row = h("div", "tm" + (m.st === "post" ? " tm--over" : ""), [
            h("div", "tm__side tm__side--h" + (m.st === "post" && m.a.w ? " is-lost" : ""), [h("span", "tm__name", m.h.n), logo(m.h, size)]), mid,
            h("div", "tm__side" + (m.st === "post" && m.h.w ? " is-lost" : ""), [logo(m.a, size), h("span", "tm__name", m.a.n)])]);
        if (big) row.insertBefore(h("div", "tm__lg", m.ln), row.firstChild);
        return row;
    }

    /* ============================================================
       The board
       ============================================================ */
    var root, page, titleEl, subEl, timeEl, board, hintEl, editBtn, nav, view = null;
    var isOpen = false, order = [], cards = {}, moving = -1, timer = null, scrollY = 0, dropTimer = null, unHa = null, haWait = null;
    var AREA = { x: 90, y: 158, w: 1740, h: 396, gap: 36 };

    function light() { return document.body.classList.contains("theme-light"); }

    function build() {
        root = h("section", "today");
        root.appendChild(h("div", "today__dim"));
        page = h("div", "today__page");
        titleEl = h("h1", "today__title", t("Today"));
        subEl = h("div", "today__sub");
        timeEl = h("div", "today__time");
        editBtn = h("div", "tbtn today__edit", [ic("sliders", 28, 2), t("Edit")]);
        board = h("div", "today__board");
        hintEl = h("div", "today__hint");
        [titleEl, subEl, timeEl, editBtn, board].forEach(function (e) { page.appendChild(e); });
        root.appendChild(page);
        root.appendChild(hintEl);
        nav = new APL.Nav({
            crossWeight: 2,
            onFocus: function (i, el) { reveal(el); },
            onSelect: function (i, el) { if (moving !== -1) return; if (el === editBtn) edit(); else openCard(order[i]); },
            canHold: function (i) { return moving === -1 && i < order.length; },
            onLongPress: function (i) { menu(order[i], nav.tiles[i]); },
            onBack: function () { if (view) closeView(); else close(); },
            onKey: moveKey
        });
        // A setting of the board changed: from Settings, from the phone, another profile's
        ["todayCards", "todayTeams", "todayFeed", "todayHome", "weatherPlace", "clock24", "appearance"].forEach(function (k) { sys.onPref(k, changed); });
        if (sys.profiles && sys.profiles.onChange) sys.profiles.onChange(function () { state = {}; changed(); });
        document.addEventListener("visibilitychange", function () { if (!isOpen) return; if (document.hidden) rest(); else wake(); });
    }

    /* Rows of four columns, in the order chosen; a row that isn't full is stretched, a lone card not too much */
    function layout() {
        var rows = [[]], used = 0, y = 0, u = (AREA.w - 3 * AREA.gap) / 4;
        order.forEach(function (id) {
            var n = W[id].wide ? 2 : 1;
            if (used + n > 4) { rows.push([]); used = 0; }
            rows[rows.length - 1].push(id); used += n;
        });
        rows.forEach(function (row) {
            var units = 0, x = 0, room;
            row.forEach(function (id) { units += W[id].wide ? 2 : 1; });
            room = Math.min(AREA.w - (row.length - 1) * AREA.gap, units * u * 1.5 + (row.length > 1 ? AREA.gap : 0));
            row.forEach(function (id) {
                var c = cards[id], w = Math.round(room * (W[id].wide ? 2 : 1) / units), s = c.style;
                s.left = AREA.x + x + "px"; s.top = AREA.y + y + "px"; s.width = w + "px"; s.height = AREA.h + "px";
                c._y = AREA.y + y;                      // where it goes: offsetTop lags behind while it slides there
                c.classList.toggle("is-large", w > (W[id].wide ? 1000 : 500));
                x += w + AREA.gap;
            });
            if (row.length) y += AREA.h + AREA.gap;
        });
        board._rows = rows.length;
    }

    function render(keep) {
        var had = nav.current(), hadId = had && had._id, tiles, at = nav.index;
        order = chosen();
        cards = {};
        board.innerHTML = "";
        tiles = order.map(function (id) {
            var c = cards[id] = h("div", "tcard tcard--" + id, [h("i", "tcard__lit"), h("div", "tcard__in")]);
            c._id = id;
            board.appendChild(c);
            return c;
        });
        if (!tiles.length) board.appendChild(h("div", "today__empty", [ic("today", 90, 1.4), h("div", "", t("No widgets yet")), h("div", "tc__calms", t("OK to choose what this page shows"))]));
        layout();
        tiles.push(editBtn);
        nav.setTiles(tiles, keep);
        if (had === editBtn && tiles.length > 1) nav.focus(tiles.length - 1);
        else if (hadId && cards[hadId]) nav.focus(order.indexOf(hadId));
        else if (hadId && order.length) nav.focus(Math.min(at, order.length - 1));         // removed: the one that took its place
        order.forEach(paint);
        header();
    }

    function header() {
        var now = Date.now();
        // The date is on the clock and on the calendar already
        subEl.textContent = order.indexOf("clock") === -1 && order.indexOf("calendar") === -1 ? date(now, { weekday: "long", day: "numeric", month: "long" }) : "";
        titleEl.classList.toggle("is-alone", !subEl.textContent);
        timeEl.textContent = order.indexOf("clock") === -1 || view ? hhmm(new Date().getHours(), new Date().getMinutes()) : "";
        hintEl.textContent = !sys.pref("showHint") || view ? "" : moving !== -1 ? t("Arrows: move the widget · OK: done") : order.length ? t("Hold OK on a widget to move or remove it · Back: Home") : "";
    }

    function paint(id) {
        if (!isOpen) return;
        if (view && view.id === id && view.refresh) view.refresh();
        var c = cards[id];
        if (!c) return;
        var box = c.lastChild, kids = FACE[id](state[id] || {});
        box.innerHTML = "";
        kids.forEach(function (k) { if (k) box.appendChild(k); });
        if (id !== "weather") return;
        var now = state.weather && state.weather.d && state.weather.d.cur;
        c.classList.toggle("is-night", !!now && !now.d);
        c.classList.toggle("is-clear", !now || (now.d && now.c < 3));
    }

    /* A board of more than two rows slides to the row in focus */
    function reveal(el) {
        var y = 0;
        if (el !== editBtn && board._rows > 2 && el._y + AREA.h + 60 > 1080) y = el._y + AREA.h + 90 - 1080;
        else if (el !== editBtn && el._y > AREA.y + 20 && board._rows > 2) y = Math.min(scrollY, el._y - 130);
        scrollY = y;
        page.style.transform = y ? "translateY(" + -y + "px)" : "";
        hintEl.classList.toggle("is-off", y > 0 || (board._rows > 2));
    }

    function open() {
        if (isOpen) return;
        if (!root) build();
        clearTimeout(dropTimer);
        isOpen = true;
        if (!root.parentNode) document.body.appendChild(root);
        D.sweep();
        nav.index = -1; view = null; moving = -1;
        page.classList.remove("is-away");
        if (APL.homeBlur) APL.homeBlur();            // the picture behind the Home Screen's grid, blurred once (launcher.js), is behind this page too
        render();
        nav.focus(0);
        void root.offsetWidth;
        root.classList.add("is-open");
        document.body.classList.add("has-today");
        APL.pushNav(nav);
        wake();
    }
    function close() {
        if (!isOpen) return;
        if (view) closeView(true);
        endMove();
        isOpen = false;
        rest();
        root.classList.remove("is-open");
        document.body.classList.remove("has-today");
        APL.popNav(nav);
        dropTimer = setTimeout(function () { if (isOpen) return; board.innerHTML = ""; cards = {}; if (root.parentNode) root.parentNode.removeChild(root); }, 400);
    }

    /* ---------- one timer, on the minute, while the board is in front ---------- */
    function wake() {
        rest();
        if (order.indexOf("home") !== -1 && haReady()) {
            haSince = Date.now();
            haSlow = setTimeout(function () { paint("home"); }, 12500);
            if (!unHa && ha.subscribe) unHa = ha.subscribe(function () { if (haWait) return; haWait = setTimeout(function () { haWait = null; paint("home"); }, 120); });
            if (ha.setPanelActive) ha.setPanelActive(true);
        }
        order.forEach(function (id) { load(id); });
        timer = setTimeout(beat, MIN - Date.now() % MIN + 60);
    }
    function beat() {
        timer = setTimeout(beat, MIN - Date.now() % MIN + 60);
        header();
        order.forEach(function (id) { if (id === "clock") paint(id); else load(id); });
        if (unHa && ha.setPanelActive) ha.setPanelActive(true);          // the Home app, closed over this page, had stopped it
    }
    function rest() {
        clearTimeout(timer); timer = null;
        clearTimeout(haSlow); clearTimeout(haWait); haWait = null;
        if (unHa) { unHa(); unHa = null; if (ha.setPanelActive && !(global.CleanFrameHomeApp && global.CleanFrameHomeApp.isOpen && global.CleanFrameHomeApp.isOpen())) ha.setPanelActive(false); }
    }
    var changeTimer = null;
    function changed() {
        if (!isOpen) return;
        clearTimeout(changeTimer);
        changeTimer = setTimeout(function () {
            if (!isOpen || moving !== -1) return;
            if (!view) render(true); else { order = chosen(); view.stale = true; }
            wake();
        }, 60);
    }

    /* ---------- hold OK: move, options, remove ---------- */
    function menu(id, el) {
        var items = [{ label: t("Move"), icon: "arrows", run: function () { startMove(id); } }], o = options(id);
        if (o) items.push({ label: o.label, icon: o.icon || "sliders", run: o.run });
        items.push({ label: t("Remove Widget"), icon: "minus", destructive: true, run: function () { saveCards(chosen().filter(function (x) { return x !== id; })); } });
        APL.contextMenu.open(el, items);
    }
    function options(id) {
        if (id === "weather") return { label: t("Change City"), icon: "search", run: pickCity };
        if (id === "calendar") return { label: t("Calendars"), icon: "calendar", run: function () { settings(calendarsPage); } };
        if (id === "sports") return { label: t("Teams and Leagues"), icon: "sport", run: function () { settings(sportsPage); } };
        if (id === "news") return { label: t("News Source"), icon: "news", run: function () { settings(newsPage); } };
        if (id === "home" && haReady()) return { label: t("Accessories"), icon: "house", run: function () { settings(homePage); } };
        return null;
    }
    function startMove(id) {
        moving = order.indexOf(id);
        root.classList.add("is-moving");
        cards[id].classList.add("is-moved");
        nav.focus(moving);
        header();
    }
    function endMove() {
        if (moving === -1) return;
        moving = -1;
        root.classList.remove("is-moving");
        Object.keys(cards).forEach(function (id) { cards[id].classList.remove("is-moved"); });
        saveCards(order.slice());
        header();
    }
    /* Left and Right stay on the row (a card is not as wide as the one above it: the nearest one was at times there);
       from its end, a press of its own on Right goes back home */
    function sideKey(dir) {
        var i = nav.index, to = i + (dir === "right" ? 1 : -1);
        if (i >= order.length) return false;
        if (to >= 0 && to < order.length && cards[order[to]]._y === cards[order[i]]._y) { nav.focus(to); if (APL.sound) APL.sound.tick(); return true; }
        if (dir === "right" && press.fresh) { close(); return true; }
        if (APL.sound) APL.sound.edge();
        return true;
    }
    function moveKey(code) {
        if (moving === -1) return code === K.LEFT || code === K.RIGHT ? sideKey(code === K.LEFT ? "left" : "right") : false;
        var to = -1, id = order[moving], dir = code === K.LEFT ? "left" : code === K.RIGHT ? "right" : code === K.UP ? "up" : code === K.DOWN ? "down" : "";
        if (code === K.ENTER || code === K.RETURN || code === K.ESC || code === K.BACKSPACE) { if (APL.sound) APL.sound.select(); endMove(); return true; }
        if (!dir) return true;
        if (dir === "left") to = moving - 1;
        else if (dir === "right") to = moving + 1;
        else { to = nav.neighbour(dir); if (to >= order.length) to = -1; }
        if (to < 0 || to >= order.length) { if (APL.sound) APL.sound.edge(); return true; }
        order.splice(moving, 1);
        order.splice(to, 0, id);
        moving = to;
        layout();
        nav.tiles = order.map(function (x) { return cards[x]; }).concat(editBtn);
        nav.index = moving;
        reveal(cards[id]);
        if (APL.sound) APL.sound.tick();
        return true;
    }

    /* ---------- OK on a card ---------- */
    function pickCity() { APL.weather.pickCity({ quiet: true, done: function () { state.weather = {}; changed(); } }); }
    function addCalendar() { if (APL.phone) APL.phone.open("cal"); }
    function openCard(id) {
        var s = state[id] || {};
        if (!id) { edit(); return; }
        if (s.e && !s.d && s.e.code !== "old") { s.e = null; paint(id); load(id, true); return; }
        if (id === "weather" && !D.weather.place()) { pickCity(); return; }
        if (id === "calendar" && !D.calendar.list().length) { addCalendar(); return; }
        if (id === "sports" && !D.sports.any()) { settings(sportsPage); return; }
        if (id === "home" && !haReady()) { if (APL.ha) APL.ha.connect(); return; }
        if (id === "upnext" && s.d && s.d.length === 1) { resume(s.d[0]); return; }
        if (id !== "clock" && id !== "home" && (!s.d || (s.d.length === 0))) return;
        openView(id);
    }

    /* ============================================================
       A card opened: the same page, larger
       ============================================================ */
    function openView(id) {
        var v = view = { id: id, buttons: [], tiles: [], y: 0 }, bar = h("div", "tview__bar");
        v.el = h("div", "tview tview--" + id);
        v.title = h("h1", "today__title", W[id].name());
        v.sub = h("div", "today__sub");
        v.body = h("div", "tview__body");
        v.time = h("div", "today__time tview__time");
        [v.title, v.sub, bar, v.body].forEach(function (e) { v.el.appendChild(e); });
        root.appendChild(v.el);
        v.bar = bar;
        v.nav = new APL.Nav({
            crossWeight: 2,
            onFocus: function (i, el) { if (v.focus) v.focus(i - v.buttons.length, el); },
            onSelect: function (i) { if (i < v.buttons.length) v.buttons[i].run(); else if (v.select) v.select(i - v.buttons.length); },
            onBack: function () { closeView(); }
        });
        function button(b) { var e = h("div", "tbtn", [ic(b.icon, 28, 2), b.label]); bar.appendChild(e); v.buttons.push(b); v.btns = (v.btns || []).concat(e); }
        VIEW[id](v, button);
        v.set = function (keep) {
            var i = v.nav.index, all = (v.btns || []).concat(v.tiles);
            v.nav.setTiles(all, keep);
            if (!keep || i < 0) v.nav.focus(v.tiles.length ? (v.btns || []).length + (v.first || 0) : 0);
        };
        v.set(false);
        v.title.classList.toggle("is-alone", !v.sub.textContent);
        page.classList.add("is-away");
        void v.el.offsetWidth;
        v.el.classList.add("is-on");
        APL.pushNav(v.nav);
        header();
    }
    function closeView(now) {
        var v = view;
        if (!v) return;
        view = null;
        APL.popNav(v.nav);
        v.el.classList.remove("is-on");
        page.classList.remove("is-away");
        setTimeout(function () { if (v.el.parentNode) v.el.parentNode.removeChild(v.el); }, now ? 0 : 300);
        if (now) return;
        if (v.stale) render(true);
        header();
    }
    /* A long list slides so that the row in focus stays in the middle of the page */
    function slide(v, list, el, tall) {
        var want = Math.max(0, Math.min(el.offsetTop + el.offsetHeight / 2 - tall / 2, list.scrollHeight - tall + 24));
        list.style.transform = want ? "translateY(" + -Math.round(want) + "px)" : "";
    }

    var VIEW = {
        clock: function (v) {
            var now = Date.now(), m = D.moon(now), w = D.weather.kept(), p = D.weather.place(), d = w && w.days && w.days[0];
            function fact(icon, label, value) { return h("div", "tfact", [typeof icon === "string" ? ic(icon, 40, 1.7) : icon, h("div", "tfact__l", label), h("div", "tfact__v", value)]); }
            var full = { weekday: "short", day: "numeric", month: "long" };
            v.title.textContent = t("Moon");
            v.refresh = null;
            v.body.appendChild(h("div", "tmoonv", [
                moonPic(m.part, 520, south()),
                h("div", "tmoonv__in", [h("div", "tmoonv__n", moonName(m.phase)), h("div", "tmoonv__s", t("{n} lit", { n: pct(m.lit) })),
                    h("div", "tfacts", [fact(moonPic(0.5, 40), t("Full Moon"), date(m.full, full)), fact(moonPic(0.001, 40), t("New Moon"), date(m.fresh, full)),
                        d && p ? fact("sunrise", t("Sunrise"), wall(d.rise)) : null, d && p ? fact("sunset", t("Sunset"), wall(d.set)) : null])])
            ]));
            v.nav.onSelect = function () { closeView(); };
        },

        weather: function (v, button) {
            button({ label: t("Change City"), icon: "search", run: pickCity });
            v.refresh = function () {
                var p = D.weather.place(), w = state.weather && state.weather.d, c, box = v.body, hours, week, lo, hi, today;
                if (!p || !w) { v.sub.textContent = ""; box.innerHTML = ""; return; }
                c = w.cur; today = w.days[0];
                v.title.textContent = p.name;
                v.sub.textContent = p.region || "";
                box.innerHTML = "";
                function fact(icon, label, value) { return h("div", "tfact", [ic(icon, 40, 1.7), h("div", "tfact__l", label), h("div", "tfact__v", value)]); }
                box.appendChild(h("div", "tw__now", [sky(c.c, c.d, 150, 1.3), h("div", "tw__temp", deg(c.t)),
                    h("div", "tw__words", [h("div", "tw__sky", skyText(c.c, c.d)), h("div", "tw__hl", t("H: {hi}  L: {lo}", { hi: deg(today.hi), lo: deg(today.lo) }))]),
                    h("div", "tfacts tfacts--w", [fact("thermo", t("Feels Like"), deg(c.f)), fact("drop", t("Humidity"), pct(c.h)), fact("wind", t("Wind"), Math.round(c.w) + (w.mph ? " mph" : " km/h")),
                        fact("rain", t("Chance of Rain"), pct(today.p)), fact("sunrise", t("Sunrise"), wall(today.rise)), fact("sunset", t("Sunset"), wall(today.set))])]));
                hours = h("div", "tw__hours tpane" + (w.hours.slice(0, 24).some(function (x) { return x.p >= 20; }) ? "" : " is-dry"));
                w.hours.filter(function (x, i) { return i % 2 === 0 && i < 24; }).forEach(function (x, i) {
                    hours.appendChild(h("div", "tw__hour", [h("span", "tw__small", i ? hourOnly(x.h) : t("Now")), sky(x.c, x.d, 48), h("span", "tw__rain", x.p >= 20 ? pct(x.p) : ""), h("span", "tw__t", deg(i ? x.t : c.t))]));
                });
                box.appendChild(hours);
                // The week: each day's span on the scale of the whole week, as on an iPhone
                lo = Math.min.apply(null, w.days.map(function (x) { return x.lo; })); hi = Math.max.apply(null, w.days.map(function (x) { return x.hi; }));
                week = h("div", "tw__week tpane");
                w.days.forEach(function (x, i) {
                    var m = /(\d+)-(\d+)-(\d+)/.exec(x.d), bar = h("i", ""), k = 100 / Math.max(1, hi - lo);
                    bar.style.left = Math.round((x.lo - lo) * k) + "%"; bar.style.width = Math.max(8, Math.round((x.hi - x.lo) * k)) + "%";
                    week.appendChild(h("div", "tw__d", [h("div", "tw__dn", i ? date(new Date(+m[1], +m[2] - 1, +m[3], 12).getTime(), { weekday: "short" }).replace(/\.$/, "") : t("Today")), sky(x.c, true, 56), h("div", "tw__rain", x.p >= 20 ? pct(x.p) : ""),
                        h("div", "tw__bar", bar), h("div", "tw__mm", [h("span", "", deg(x.lo)), h("b", "", deg(x.hi))])]));
                });
                box.appendChild(week);
                box.appendChild(h("div", "tview__src", "Open-Meteo"));
            };
            v.refresh();
        },

        calendar: function (v, button) {
            button({ label: t("Calendars"), icon: "calendar", run: function () { settings(calendarsPage); } });
            var grid = h("div", "tmonth tpane"), list = h("div", "tlist"), box = h("div", "tlistbox", list), shown = "", rows = [];
            v.body.appendChild(grid); v.body.appendChild(box);
            /* The month of the event in focus, its day marked, a dot under the days that have something */
            function month(ms) {
                var d = new Date(ms), y = d.getFullYear(), m = d.getMonth(), first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), i, c, busy = {}, start, w, now = new Date();
                if (shown === y + "-" + m + "-" + d.getDate()) return;
                shown = y + "-" + m + "-" + d.getDate();
                rows.forEach(function (r) { var x = new Date(r.day); if (x.getMonth() === m && x.getFullYear() === y) busy[x.getDate()] = 1; });
                grid.innerHTML = "";
                grid.appendChild(h("div", "tmonth__n", date(ms, { month: "long", year: "numeric" })));
                start = APL.lang === "en" || APL.lang === "pt" ? 0 : 1;                                    // weeks begin on Sunday or Monday
                w = h("div", "tmonth__g");
                for (i = 0; i < 7; i++) w.appendChild(h("span", "tmonth__w", date(Date.UTC(2026, 1, 1 + start + i, 12), { weekday: "narrow" })));      // 1 February 2026 is a Sunday
                for (i = (first.getDay() - start + 7) % 7; i > 0; i--) w.appendChild(h("span", ""));
                for (i = 1; i <= days; i++) {
                    c = h("span", "tmonth__d" + (busy[i] ? " is-busy" : "") + (i === d.getDate() ? " is-on" : "") + (now.getDate() === i && now.getMonth() === m && now.getFullYear() === y ? " is-now" : ""), h("b", "", i));
                    w.appendChild(c);
                }
                grid.appendChild(w);
            }
            v.refresh = function () {
                var d = state.calendar && state.calendar.d, days = {}, keys = [], now = Date.now(), today = midnight(now);
                if (!d) return;
                v.sub.textContent = d.wrong ? t("A calendar can't be read right now.") : D.calendar.list().map(function (c) { return c.name; }).join(", ");
                // An event of several days is on each of them, twenty days at most
                d.ev.forEach(function (e) {
                    var k = Math.max(midnight(e.t), today), n = 0;
                    do { if (!days[k]) { days[k] = []; keys.push(k); } days[k].push(e); n++; k = midnight(k + 1.5 * DAY); } while (k < e.e && n < 20);
                });
                keys.sort(function (a, b) { return a - b; });
                rows = [];
                list.innerHTML = "";
                keys.forEach(function (k) {
                    if (rows.length > 120) return;
                    list.appendChild(h("div", "tlist__day", dayName(k, true)));
                    days[k].forEach(function (e) { var r = h("div", "trow", event(e, d.cals, k)); if (!e.all && e.e < now && e.t < now) r.classList.add("is-past"); list.appendChild(r); rows.push({ el: r, day: k }); });
                });
                if (!rows.length) list.appendChild(calm("check", t("Nothing planned"), t("in the next {n} days", { n: 45 })));
                v.tiles = rows.map(function (r) { return r.el; });
                shown = ""; month(rows.length ? rows[0].day : now);
                if (v.set) v.set(true);
            };
            v.focus = function (i, el) { if (i < 0) { list.style.transform = ""; return; } month(rows[i].day); slide(v, list, el, 870); };
            v.refresh();
        },

        sports: function (v, button) {
            button({ label: t("Teams and Leagues"), icon: "sport", run: function () { settings(sportsPage); } });
            var list = h("div", "tlist"), rows = [];
            v.body.appendChild(h("div", "tlistbox", list));
            v.refresh = function () {
                var m = (state.sports && state.sports.d) || [], last = "";
                v.sub.textContent = t("Results: {name}", { name: D.sports.source });
                list.innerHTML = ""; rows = [];
                m.slice(0, 80).forEach(function (x) {
                    var name = x.st === "in" ? t("Live") : x.st === "post" ? t("Results") : dayName(x.t, true), r = h("div", "trow trow--m", match(x, true));
                    if (name !== last) list.appendChild(h("div", "tlist__day", name));
                    last = name;
                    list.appendChild(r); rows.push(r);
                });
                if (!rows.length) list.appendChild(calm("sport", t("No matches soon")));
                v.tiles = rows;
                if (v.set) v.set(true);
            };
            v.focus = function (i, el) { if (i < 0) list.style.transform = ""; else slide(v, list, el, 870); };
            v.refresh();
        },

        news: function (v, button) {
            button({ label: t("News Source"), icon: "news", run: function () { settings(newsPage); } });
            var list = h("div", "tlist"), side = h("div", "tread tpane"), items = [], wait = null;
            v.body.appendChild(h("div", "tlistbox", list)); v.body.appendChild(side);
            function ago(at) {
                var m = Math.round((Date.now() - at) / MIN);
                return !at || m < 0 ? "" : m < 60 ? t("{n} min ago", { n: Math.max(1, m) }) : m < 24 * 60 ? t("{n} hr ago", { n: Math.round(m / 60) }) : dayName(at);
            }
            function read(x) {
                var qr = null;
                side.innerHTML = "";
                if (!x) return;
                side.appendChild(h("div", "tread__at", ago(x.at)));
                side.appendChild(h("div", "tread__t", x.t));
                if (x.s) side.appendChild(h("div", "tread__s", x.s));
                // Without what only says where the reader comes from; an address still too long for a code: none
                try { qr = x.l && APL.qr ? APL.qr.canvas(x.l.replace(/#.*$/, "").replace(/([?&])(utm_[a-z]+|xtor|at_medium|at_campaign|ns_[a-z]+)=[^&]*(?=&|$)/g, "$1").replace(/[?&]+$/, "").replace(/([?&])&+/g, "$1"), 265) : null; } catch (e) {}
                if (qr) side.appendChild(h("div", "tread__qr", [qr, h("div", "", t("Scan to read it on your phone"))]));
            }
            v.refresh = function () {
                var d = state.news && state.news.d, f = D.news.feed();
                if (!d || d === v.d) return;
                v.d = d; items = d.items;
                v.title.textContent = f.n; v.sub.textContent = t("Headlines");
                list.innerHTML = "";
                v.tiles = items.map(function (x) { var r = h("div", "trow trow--n", [h("div", "trow__t", x.t), h("div", "trow__s", ago(x.at))]); list.appendChild(r); return r; });
                read(items[0]);
                if (v.set) v.set(true);
            };
            v.focus = function (i, el) {
                if (i < 0) { list.style.transform = ""; return; }
                slide(v, list, el, 870);
                clearTimeout(wait);
                wait = setTimeout(function () { read(items[i]); }, 120);          // not for each title passed over
            };
            v.refresh();
        },

        home: function (v, button) {
            button({ label: t("Accessories"), icon: "house", run: function () { settings(homePage); } });
            if (APL.ha && !ha.preview) button({ label: t("Open Home"), icon: "external", run: function () { closeView(); APL.ha.open(); } });
            var grid = h("div", "thome"), list = [];
            v.body.appendChild(grid);
            v.refresh = function () {
                var now = haChosen(), same = now.length === list.length && now.every(function (d, i) { return d.id === list[i].id; });
                list = now;
                if (!same) { grid.innerHTML = ""; v.tiles = list.map(function () { var e = h("div", "tacc"); grid.appendChild(e); return e; }); }
                list.forEach(function (d, i) {
                    var e = v.tiles[i];
                    e.classList.toggle("is-on", d.type !== "sensor" && haOn(d));
                    e.innerHTML = "";
                    [ic(HA_ICON[d.type] || "power", 56, 1.7), h("div", "tacc__n", d.name), h("div", "tacc__s", haWord(d))].forEach(function (k) { e.appendChild(k); });
                });
                if (!same && v.set) v.set(true);
            };
            v.select = function (i) { var d = list[i]; if (d && d.type !== "sensor") ha.toggleEntity(d.id); };
            v.refresh();
        },

        upnext: function (v) {
            var list = (state.upnext && state.upnext.d) || [], grid = h("div", "tnext");
            v.body.appendChild(grid);
            v.tiles = list.map(function (it) {
                var pic = h("div", "tc__pic"), u = cardPic(it.card), bar, e;
                if (u) pic.style.backgroundImage = "url(\"" + encodeURI(decodeURISafe(u)).replace(/"/g, "%22") + "\")"; else pic.appendChild(ic("tv", 80, 1.4));
                if (it.card.progress > 0) { bar = h("i", ""); bar.style.width = Math.round(it.card.progress * 100) + "%"; pic.appendChild(h("div", "tc__bar", bar)); }
                e = h("div", "tnext__c", [pic, h("div", "tc__nextt", it.card.title), h("div", "tc__small tc__nexts", [it.app.name, it.card.sub].filter(Boolean).join(" · "))]);
                grid.appendChild(e);
                return e;
            });
            v.focus = function (i, el) { slide(v, grid, el, 860); };
            v.select = function (i) { resume(list[i]); };
        }
    };

    /* ============================================================
       Settings (Home Screen > Today, or Edit on the board)
       ============================================================ */
    function settings(node) { APL.settings.openPage(typeof node === "function" ? node() : node); }
    function edit() { settings(page_()); }
    function menuOf(label, icon, children, desc) { return { type: "menu", label: label, icon: icon, children: children.filter(Boolean), desc: desc }; }
    /* Lists that change while they are open are read when they open (settings.js "dynamic") */
    function listOf(label, icon, load, desc, get) { return { type: "dynamic", label: label, icon: icon, load: function () { return Promise.resolve().then(load); }, desc: desc, get: get }; }
    function check(label, get, set, desc) { return { type: "check", label: label, get: get, set: set, desc: desc }; }
    function row(label, run, desc, icon) { return { type: "action", label: label, run: run, desc: desc, icon: icon }; }
    function section(label) { return { type: "section", label: label }; }
    function pageOf(item) { return { label: item.label, icon: item.icon, load: item.load, children: null }; }

    function widgetsRows() {
        return ALL.map(function (id) {
            return check(W[id].name(), function () { return chosen().indexOf(id) !== -1; }, function (on) {
                var c = chosen().filter(function (x) { return x !== id; });
                if (on) c.push(id);
                saveCards(c);
            }, W[id].wide ? t("A wide widget, half a row.") : t("A small widget, a quarter of a row."));
        });
    }
    function calendarsPage() {
        return listOf(t("Calendars"), "calendar", function () {
            var rows = D.calendar.list().map(function (c, i) {
                // The host only: the rest of the address is the key to the calendar
                return { type: "action", label: c.name, desc: t("Read from {host}. OK to remove it from this screen.", { host: c.host }), icon: "calendar", run: function () {
                    APL.alert({ title: t("Remove “{name}”?", { name: c.name }), message: t("Its address is forgotten on this screen. The calendar itself isn't touched."), focus: 1,
                        buttons: [{ label: t("Remove"), destructive: true, run: function () { D.calendar.remove(i); state.calendar = {}; changed(); APL.settings.reload(); } }, { label: t("Cancel") }] });
                } };
            });
            rows.push(row(t("Add a Calendar"), function () {
                if (D.calendar.full()) { APL.toast(t("Four calendars at most.")); return; }
                addCalendar();
            }, t("Google, iCloud, Outlook and most calendars give a private iCal address (.ics). You paste it on your phone, and it stays on this screen."), "phone"));
            return rows;
        }, t("Shown in Today. Their addresses stay on this screen, out of the copy of your settings."), function () { return String(D.calendar.list().length || ""); });
    }
    function follow(change) {
        var f = D.sports.followed(), keep = { leagues: f.leagues.slice(), teams: f.teams.slice() };
        if (change(keep) === false) return;
        sys.setPref("todayTeams", keep);
        if (keep.leagues.length + keep.teams.length > f.leagues.length + f.teams.length) bring("sports");
    }
    function wholeLeague(l) {
        return function (on) {
            follow(function (f) {
                f.leagues = f.leagues.filter(function (x) { return x !== l; });
                if (!on) return true;
                if (f.leagues.length >= D.sports.max.leagues) { APL.toast(t("{n} leagues at most.", { n: D.sports.max.leagues })); return false; }
                f.leagues.push(l);
                return true;
            });
        };
    }
    function sportsPage() {
        return listOf(t("Teams and Leagues"), "sport", function () {
            var names = { soccer: t("Soccer"), basketball: t("Basketball"), football: t("American Football"), hockey: t("Ice Hockey"), baseball: t("Baseball"), rugby: t("Rugby"), racing: t("Motorsport") };
            var cc = D.news.country(), here = {}, sports = ["soccer", "rugby", "basketball", "racing", "football", "hockey", "baseball"], rows = [];
            if (/^(US|CA)$/.test(cc)) sports = ["football", "basketball", "hockey", "baseball", "soccer", "racing", "rugby"];
            sports.forEach(function (s) {
                var list = D.sports.LEAGUES.filter(function (l) { return l[2] === s; });
                list.forEach(function (l) { here[l[0]] = (" " + l[3] + " ").indexOf(" " + cc + " ") !== -1 ? 0 : 1; });
                list.sort(function (a, b) { return here[a[0]] - here[b[0]] || D.sports.LEAGUES.indexOf(a) - D.sports.LEAGUES.indexOf(b); });
                rows.push(section(names[s]));
                list.forEach(function (l) {
                    function whole() { return D.sports.followed().leagues.indexOf(l[0]) !== -1; }
                    if (s === "racing") { rows.push(check(l[1], whole, wholeLeague(l[0]), t("Qualifying, sprints and races."))); return; }
                    rows.push(listOf(l[1], "sport", function () { return teamRows(l, whole); }, t("Follow the whole league, or only some teams."), function () {
                        var n = D.sports.followed().teams.filter(function (x) { return x.l === l[0]; });
                        return whole() ? t("Whole League") : n.length === 1 ? n[0].n : n.length ? t("{n} teams", { n: n.length }) : "";
                    }));
                });
            });
            return rows;
        }, t("The matches shown in Today."), function () { var f = D.sports.followed(), n = f.leagues.length + f.teams.length; return n ? String(n) : ""; });
    }
    function teamRows(l, whole) {
        return D.sports.teams(l[0]).then(function (teams) {
            return [check(t("Whole League"), whole, wholeLeague(l[0]), t("Every match of {name}.", { name: l[1] })), section(t("Teams"))].concat(teams.map(function (x) {
                function on() { return D.sports.followed().teams.some(function (y) { return y.l === l[0] && y.i === x.i; }); }
                return check(x.n, on, function (want) {
                    follow(function (f) {
                        f.teams = f.teams.filter(function (y) { return !(y.l === l[0] && y.i === x.i); });
                        if (!want) return true;
                        if (f.teams.length >= D.sports.max.teams) { APL.toast(t("{n} teams at most.", { n: D.sports.max.teams })); return false; }
                        f.teams.push({ l: l[0], i: x.i, n: x.n });
                        return true;
                    });
                });
            }));
        }, function () { throw new Error(t("Can't be read right now.")); });
    }
    function newsPage() {
        return listOf(t("News Source"), "news", function () {
            var cc = D.news.country(), rows = [], own = D.news.own();
            function feeds(c) {
                return D.news.FEEDS[c].slice(1).map(function (f) { return check(f[0], function () { return D.news.feed().u === f[1]; }, function () { sys.setPref("todayFeed", f[1]); state.news = {}; bring("news"); }); });
            }
            rows = rows.concat(feeds(cc));
            if (own) rows.push(check(own, function () { return !!D.news.feed().own; }, function () { sys.setPref("todayFeed", "own"); state.news = {}; bring("news"); }, t("The address sent from your phone.")));
            rows.push(row(t("Another Address"), function () { if (APL.phone) APL.phone.open("feed"); }, t("Any site's RSS or Atom address, typed on your phone."), "phone"));
            rows.push(listOf(t("Other Countries"), "globe", function () {
                return Object.keys(D.news.FEEDS).filter(function (c) { return c !== cc; }).map(function (c) { return menuOf(D.news.FEEDS[c][0], "globe", feeds(c)); });
            }));
            return rows;
        }, t("Whose headlines Today shows."), function () { return D.news.feed().n; });
    }
    function homePage() {
        return listOf(t("Accessories"), "house", function () {
            var rooms = {}, order_ = [], rows = [], sensors = haSensors();
            function one(d) {
                return check(d.name, function () { return haChosen().some(function (x) { return x.id === d.id; }); }, function (on) {
                    var ids = haChosen().map(function (x) { return x.id; }).filter(function (x) { return x !== d.id; });
                    if (on && ids.length >= MAX_HOME) { APL.toast(t("{n} accessories at most.", { n: MAX_HOME })); return; }
                    if (on) ids.push(d.id);
                    sys.setPref("todayHome", ids);
                    if (on) bring("home");
                });
            }
            haList().forEach(function (d) { if (!rooms[d.room]) { rooms[d.room] = []; order_.push(d.room); } rooms[d.room].push(d); });
            order_.forEach(function (r) { rows.push(section(r)); rows = rows.concat(rooms[r].map(one)); });
            if (sensors.length) { rows.push(section(t("Sensors"))); rows = rows.concat(sensors.map(one)); }
            if (!rows.length) throw new Error(t("Home Assistant hasn't answered yet."));
            return rows;
        }, t("The accessories shown in Today, eight at most."));
    }
    /* The page of Settings: the same from the tree and from the board */
    function page_(tree) {
        return menuOf(t("Today"), "today", [
            tree ? row(t("Open Today"), function () { APL.settings.close(); open(); }, t("Also: ◀ from the first app of the Home Screen."), "today") : null,
            menuOf(t("Widgets"), "grid", widgetsRows(), t("What the page shows. On the page itself, hold OK on a widget to move it.")),
            calendarsPage(), sportsPage(), newsPage(), haReady() ? homePage() : null,
            { type: "toggle", label: t("Open With ◀"), key: "todayLeft", desc: t("◀ from the first app of the Home Screen opens Today.") }
        ], t("A page of widgets left of the Home Screen: weather, calendar, matches, headlines, your home."));
    }

    /* ---------- the phone page (phone.js) ---------- */
    if (APL.phone && APL.phone.add) APL.phone.add({
        html: function (field, esc) {
            var colon = APL.lang === "fr" ? "\u00a0: " : ": ";
            return '<section id="cal"><h2>' + esc(t("Calendar")) + "</h2><p>" + esc(t("The private iCal address of a calendar, shown in Today.")) + "</p><p>" +
                "<b>Google</b>" + colon + esc(t("on a computer, Settings, your calendar, “Secret address in iCal format”.")) + "<br><b>iCloud</b>" + colon + esc(t("Calendar app, the calendar's (i), Public Calendar, Share Link.")) +
                "<br><b>Outlook</b>" + colon + esc(t("Settings, Shared calendars, Publish a calendar, the ICS link.")) + "</p>" +
                field("calUrl", t("iCal Address"), "url", "", "https://….ics") + '<button id="calSend">' + esc(t("Send to the Screen")) + '</button><div class="st" id="calSt"></div></section>' +
                '<section id="feed"><h2>' + esc(t("Headlines")) + "</h2><p>" + esc(t("The RSS or Atom address of a site, for the headlines in Today.")) + "</p>" +
                field("feedUrl", t("Address"), "url", "", "https://…/rss.xml") + '<button id="feedSend">' + esc(t("Send to the Screen")) + '</button><div class="st" id="feedSt"></div></section>';
        },
        script: "['cal','feed'].forEach(function(k){$(k+'Send').onclick=function(){var u=$(k+'Url').value.trim();if(!u){say(k+'St',X.texts.empty,true);return;}send({type:k,url:u},k+'St');};});",
        handle: function (o, say) {
            if (o.type !== "cal" && o.type !== "feed") return false;
            var cal = o.type === "cal", id = cal ? "calendar" : "news";
            say(cal ? t("Reading the calendar…") : t("Reading the headlines…"));
            (cal ? D.calendar.add(String(o.url || "")) : D.news.setOwn(String(o.url || ""))).then(function (r) {
                state[id] = {};
                bring(id);
                changed();
                if (APL.settings.isOpen()) APL.settings.reload();
                say(cal ? t("“{name}” is in Today ({n} events ahead).", { name: r.name, n: r.count }) : t("Today shows the headlines of “{name}”.", { name: r.name }));
            }, function (e) {
                say(e && e.code === "many" ? t("Four calendars at most.") : cal && e && (e.code === "format" || e.code === "address") ? t("This isn't an iCal address (.ics).") :
                    e && (e.code === "format" || e.code === "address") ? t("This isn't an RSS or Atom address.") : why(e));
            });
            return true;
        }
    });

    /* ---------- Left from the first app of the dock ----------
       Only a press of its own: Left held to run back to the first app, or tapped quickly, stops there. The remotes
       repeat a held key, or send "released, pressed" pairs a few milliseconds apart (navigation.js). */
    var press = { at: 0, up: 0, fresh: false };
    global.addEventListener("keydown", function (e) {
        if (e.keyCode !== K.LEFT && e.keyCode !== K.RIGHT) return;
        var now = e.timeStamp;
        press.fresh = !e.repeat && now - press.at > 350 && now - press.up > 60;
        press.at = now;
    }, true);
    global.addEventListener("keyup", function (e) { if (e.keyCode === K.LEFT || e.keyCode === K.RIGHT) press.up = e.timeStamp; }, true);
    function edge() {
        if (!press.fresh || !sys.pref("todayLeft")) return false;
        open();
        return true;
    }

    /* ============================================================
       The screen saver: the same widgets, as dim words on black
       ============================================================ */
    /* For an OLED: no filled card, nothing white, and nothing that stays put. The whole page drifts by one pixel
       every few seconds along a slow loop, and every four minutes it fades to another arrangement. */
    var amb = null, STEP_MS = 4000, TURN = 4 * MIN;
    function ambient(host, still) {
        ambientStop();
        var a = amb = { el: h("div", "tamb"), still: still, n: 0, turn: 0, at: Date.now(), timers: [], ids: chosen() };
        ["clock"].concat(a.ids).forEach(function (id) { if (W[id].src && state[id] === undefined) state[id] = { d: W[id].src.kept() || undefined }; });
        a.ids = a.ids.filter(function (id) { return /^(weather|calendar|sports|news)$/.test(id); });
        host.appendChild(a.el);
        drawAmb(); ask(); drift();
        function ask() { a.ids.forEach(function (id) { W[id].src.get(false).then(function (d) { state[id] = { d: d }; }, function () {}); }); }
        function minute() {
            a.timers[0] = setTimeout(minute, MIN - Date.now() % MIN + 80);
            if (document.hidden) return;
            ask();                                     // the kept answers, most of the time (today-data.js)
            if (Date.now() - a.at < TURN) { drawAmb(); return; }
            a.at = Date.now(); a.turn++;
            a.el.classList.add("is-away");
            a.timers[1] = setTimeout(function () { drawAmb(); a.el.classList.remove("is-away"); }, still ? 0 : 1600);
        }
        /* A loop of its own on each axis: the same place comes back after hours only */
        function drift() {
            var n = a.n++, x = tri(n, 240) - 120, y = tri(Math.floor(n * 0.37), 130) - 65;
            a.el.style.transform = "translate3d(" + x + "px," + y + "px,0)";
            a.timers[2] = setTimeout(drift, STEP_MS);
        }
        a.timers[0] = setTimeout(minute, MIN - Date.now() % MIN + 80);
        a.timers[3] = setTimeout(function () { if (amb === a) drawAmb(); }, 2500);       // the first answers
    }
    function tri(n, size) { var m = n % (2 * size); return m < size ? m : 2 * size - m; }
    function ambientStop() {
        if (!amb) return;
        amb.timers.forEach(clearTimeout);
        if (amb.el.parentNode) amb.el.parentNode.removeChild(amb.el);
        amb = null;
    }
    /* Night: between sunset and sunrise where the weather is, else from 21:00 to 7:00 */
    function night() {
        var d = new Date(), h_ = d.getHours() + d.getMinutes() / 60, w = D.weather.kept(), x = w && w.days && w.days[0];
        function num(s) { var m = /(\d+):(\d+)/.exec(s || ""); return m ? +m[1] + m[2] / 60 : null; }
        var rise = x && num(x.rise), set = x && num(x.set);
        if (rise === null || rise === undefined || rise === false || !set) return h_ >= 21 || h_ < 7;
        return h_ > Math.max(set, 17) + 0.5 || h_ < Math.min(rise, 9);
    }
    function drawAmb() {
        var a = amb, now = Date.now(), d = new Date(), blocks = [], el = a.el, m;
        function data(id) { return state[id] && state[id].d; }
        function block(icon, big, small) { blocks.push(h("div", "tamb__b", [typeof icon === "string" ? ic(icon, 44, 1.6) : icon, h("div", "", [h("div", "tamb__t", big), small ? h("div", "tamb__s", small) : null])])); }
        a.ids.forEach(function (id) {
            var x = data(id), e;
            if (!x) return;
            if (id === "weather" && x.cur) block(sky(x.cur.c, x.cur.d, 44, 1.6), deg(x.cur.t) + "  " + skyText(x.cur.c, x.cur.d), t("H: {hi}  L: {lo}", { hi: deg(x.days[0].hi), lo: deg(x.days[0].lo) }));
            if (id === "calendar") {
                e = x.ev.filter(function (v) { return (v.all ? v.e > now : v.t > now - 10 * MIN) && v.t < now + 2 * DAY; })[0];
                if (e) block("calendar", e.s || t("(No title)"), (dayGap(Math.max(e.t, now)) ? dayName(e.t) + " · " : "") + when(e, midnight(Math.max(e.t, now))));
            }
            if (id === "sports" && x.length) {
                e = x.filter(function (v) { return v.h && v.t < now + 2 * DAY; })[0];
                if (e) block("sport", e.st === "pre" ? e.h.n + " – " + e.a.n : e.h.n + "  " + e.h.s + " – " + e.a.s + "  " + e.a.n, e.st === "pre" ? dayName(e.t) + " · " + clock(e.t) : matchState(e));
            }
            if (id === "news" && x.items && x.items.length) { e = x.items[a.turn % Math.min(10, x.items.length)]; block("news", e.t, D.news.feed().n); }
        });
        m = D.moon(now);
        el.innerHTML = "";
        el.className = "tamb tamb--" + (a.turn % 3) + (night() ? " is-night" : "") + (blocks.length ? "" : " is-alone") + (el.classList.contains("is-away") ? " is-away" : "");
        el.appendChild(h("div", "tamb__clock", [h("div", "tamb__time", hhmm(d.getHours(), d.getMinutes()).replace(/ [AP]M$/, "")),
            h("div", "tamb__date", [date(now, { weekday: "long", day: "numeric", month: "long" }), a.ids.length < 3 ? h("span", "tamb__moon", [moonPic(m.part, 34, south()), moonName(m.phase)]) : null])]));
        if (blocks.length) el.appendChild(h("div", "tamb__list", blocks.slice(0, 4)));
    }

    APL.today = {
        TILE: TILE, open: open, close: close, isOpen: function () { return isOpen; }, edge: edge, changed: changed,
        page: page_, ambient: ambient, ambientStop: ambientStop
    };
})(window);
