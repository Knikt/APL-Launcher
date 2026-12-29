/* ============================================================
   today.js: Today View, the iPhone's and the iPad's (2.0), and the screen saver
   made of the same widgets, their StandBy.

   Off unless it is turned on (Settings > Home Screen > Today View): the Home
   Screen then has nothing more and no key does anything else. On, Left from the
   first app of the dock slides a column of widgets in from the left, over the
   Home Screen: the Control Center's place, sizes and glass, on the other side.
   Back, or Right from its right edge, goes back.

   Two widgets of an iPhone's small size share a row, a medium one fills it. OK
   opens what the widget is about over the whole screen (Weather, Calendar,
   Sports, News, Home as Apple draws them); hold OK moves it, removes it or
   changes what it shows. Which widgets, and their order, belong to the profile
   (pref todayCards).

   What they show comes from today-data.js. Nothing is asked and nothing runs
   unless the column, or the screen saver, is on the screen: then one timer a
   minute, on the minute.

   Everything that comes from outside (events, titles, teams) is put in the page
   as text, never as HTML.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, D = APL.todayData, t = APL.t;
    if (!D || APL.ccOverlay) return;                 // the Control Center over the apps (LG) has no Today View
    var DAY = 86400000, MIN = 60000, K = APL.KEY;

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
    function colon() { return APL.lang === "fr" ? "\u00a0: " : ": "; }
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
    /* wide: an iPhone's medium size, the whole row; the others are squares. A widget says what it would like when it has nothing. */
    var ALL = ["clock", "weather", "calendar", "sports", "news", "home", "upnext"].concat(APL.subs ? ["subs"] : []);
    var W = {
        clock: { icon: "clock", name: function () { return t("Clock"); } },
        weather: { icon: "sun", name: function () { return t("Weather"); }, src: D.weather },
        calendar: { icon: "calendar", wide: true, name: function () { return t("Calendar"); }, src: D.calendar },
        sports: { icon: "sport", wide: true, name: function () { return t("Sports"); }, src: D.sports },
        news: { icon: "news", wide: true, name: function () { return t("Headlines"); }, src: D.news },
        home: { icon: "house", wide: true, name: function () { return t("Home"); } },
        upnext: { icon: "playNext", wide: true, name: function () { return t("Up Next"); }, src: null },
        subs: { icon: "card", wide: true, name: function () { return t("My Subscriptions"); } }              // (2.1) subscriptions.js
    };
    /* A store's package is for all ages, and the news of the day is not: no headlines there */
    var NEWS = !global.APL_STORE;
    if (!NEWS) { delete W.news; ALL = ALL.filter(function (id) { return id !== "news"; }); }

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

    /* ---- Up Next: every app's, the latest first, only what this profile may see (upnext.js) ---- */
    function nextUp() {
        var U = APL.upNext;
        function list() { return U.cards().filter(function (c) { return c.section === "next"; }).map(function (c) { return { app: U.appOf(c.app), card: c }; }).filter(function (it) { return it.app; }); }
        // What is known now at once, then again once the apps were read
        var now = list(), read = U.refresh().then(list);
        if (!now.length) return read;
        read.then(function (d) { if (state.upnext) { state.upnext.d = d; paint("upnext"); } });
        return Promise.resolve(now);
    }
    function resume(it) { close(); APL.upNext.run(it.card); }
    function cardPic(c, w) {
        var u = (c.images || (c.image ? [c.image] : []))[0];
        return u ? (APL.artSize ? APL.artSize(u, w || "w780") : u) : "";
    }

    /* ---- which cards ---- */
    /* Three rows, so that the first look is a calm one */
    function firstCards() { return ["clock", "weather", "calendar", haReady() ? "home" : NEWS ? "news" : "upnext"]; }
    function chosen() {
        var c = sys.pref("todayCards");
        c = Array.isArray(c) ? c : firstCards();
        return c.filter(function (id, i) { return W[id] && c.indexOf(id) === i; });
    }
    function saveCards(c) { sys.setPref("todayCards", c); }
    /* (2.1) The gentle card of My Subscriptions: a widget for one day, last in the column, never kept among the chosen ones */
    var guest = null;
    function shown() {
        var c = chosen();
        guest = APL.subs && c.indexOf("subs") === -1 && APL.subs.gentle() ? "subs" : null;
        return guest ? c.concat(guest) : c;
    }
    /* Choosing what a widget shows puts it on the page, if it was not there */
    function bring(id) { if (chosen().indexOf(id) === -1) saveCards(chosen().concat(id)); }

    /* ---------- what each card knows now ---------- */
    var state = {};                       // id: { d: data, e: error, asked }
    function load(id, force) {
        var w = W[id], s = state[id] = state[id] || {}, p;
        if (id === "clock") return;
        if (id === "home" || id === "subs") { paint(id); return; }
        if (w.src && s.d === undefined) s.d = w.src.kept() || undefined;
        p = id === "upnext" ? nextUp() : w.src.get(force);
        s.busy = true;
        p.then(function (d) { s.busy = false; s.e = null; s.d = d; paint(id); }, function (e) { s.busy = false; s.e = e; paint(id); });
    }

    /* ---------- the widgets drawn ---------- */
    function head(icon, title, right) { return h("div", "tc__head", [ic(icon, 24, 2.1), h("span", "tc__title", title), right ? h("span", "tc__right", right) : null]); }
    function calm(icon, title, sub) { return h("div", "tc__calm", [ic(icon, 46, 1.6), h("div", "tc__calmt", title), sub ? h("div", "tc__calms", sub) : null]); }
    /* Nothing to show yet: calm while it is asked, the reason once it failed */
    function waiting(id, s) {
        if (s.e) return [calm("wifiOff", why(s.e, id), s.e.code === "old" ? "" : t("OK to try again"))];
        return [h("div", "tc__calm tc__calm--wait", t("Loading…"))];
    }

    /* The iPhone's clock: hours, minutes, no second hand (it would move all the time) */
    function dial(size) {
        var d = new Date(), m = d.getMinutes(), hr = (d.getHours() % 12) + m / 60, i, a, marks = "", nums = "", e = h("span", "tdial");
        for (i = 0; i < 60; i++) if (i % 5) marks += '<path d="M100 7V12" transform="rotate(' + i * 6 + ' 100 100)"/>';
        for (i = 1; i <= 12; i++) { a = i * Math.PI / 6; nums += '<text x="' + (100 + Math.sin(a) * 76).toFixed(1) + '" y="' + (100 - Math.cos(a) * 76 + 7.6).toFixed(1) + '">' + i + "</text>"; }
        e.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 200 200" aria-hidden="true"><circle class="tdial__face" cx="100" cy="100" r="98"/><g class="tdial__marks">' + marks + '</g><g class="tdial__nums">' + nums + "</g>" +
            '<g class="tdial__hands"><path d="M100 100V52" stroke-width="8" transform="rotate(' + (hr * 30).toFixed(1) + ' 100 100)"/><path d="M100 100V20" stroke-width="6" transform="rotate(' + m * 6 + ' 100 100)"/><circle cx="100" cy="100" r="6"/></g></svg>';
        return e;
    }
    /* The colour of the sky: which of the four (today.css) */
    function skyClass(c) { return !c ? "is-clear" : !c.d ? "is-night" : c.c < 3 ? "is-clear" : c.c === 3 || c.c === 45 || c.c === 48 ? "is-cloud" : "is-rain"; }
    function hilo(d) { return t("H: {hi}  L: {lo}", { hi: deg(d.hi), lo: deg(d.lo) }); }
    function dayBlock(now) { return h("div", "tc__day", [h("div", "tc__wd", date(now, { weekday: "long" })), h("div", "tc__num", new Date(now).getDate())]); }
    function comingUp(d) { var now = Date.now(); return d.ev.filter(function (e) { return e.all || e.e > now || e.t > now; }); }

    /* FACE[id](what is known, wide): a square alone in its row is given the whole of it */
    var FACE = {
        clock: function (s, wide) {
            if (!wide) return [dial(222)];
            var m = D.moon(Date.now());
            return [h("div", "tc__clock", [dial(212), h("div", "", [dayBlock(Date.now()), h("div", "tc__small", date(Date.now(), { month: "long" })), h("div", "tc__small", moonName(m.phase))])])];
        },
        weather: function (s, wide) {
            var p = D.weather.place(), w = s.d, c, today, hours;
            if (!p) return [calm("cloudSun", t("The weather where you are"), t("OK to choose your city"))];
            if (!w) return waiting("weather", s);
            c = w.cur; today = w.days[0];
            if (!wide) return [h("div", "tc__city", p.name), h("div", "tc__temp", deg(c.t)), h("div", "tc__wlow", [sky(c.c, c.d, 34), h("div", "tc__sky", skyText(c.c, c.d)), h("div", "tc__small", hilo(today))])];
            hours = h("div", "tc__hours");
            w.hours.slice(0, 6).forEach(function (x, i) {
                hours.appendChild(h("div", "tc__hour", [h("span", "tc__small", i ? hourOnly(x.h) : t("Now")), sky(x.c, x.d, 32), h("span", "tc__hourt", deg(i ? x.t : c.t))]));
            });
            return [
                h("div", "tc__wtop", [h("div", "", [h("div", "tc__city", p.name), h("div", "tc__temp", deg(c.t))]),
                    h("div", "tc__wright", [sky(c.c, c.d, 34), h("div", "tc__sky", skyText(c.c, c.d)), h("div", "tc__small", hilo(today))])]),
                hours
            ];
        },
        calendar: function (s, wide) {
            var now = Date.now(), d = s.d, list, right, last = null, room;
            if (wide && !D.calendar.list().length) return [h("div", "tc__cal", [dayBlock(now), calm("calendar", t("Your calendar"), t("OK to add it from your phone"))])];
            if (!d) return s.e && wide ? waiting("calendar", s) : [h("div", "tc__cal", dayBlock(now))];
            list = comingUp(d);
            if (!wide) return [dayBlock(now), list[0] ? h("div", "tc__one", [dayGap(Math.max(list[0].t, now)) > 0 ? h("div", "tc__evday", dayName(list[0].t)) : null, event(list[0], d.cals)]) : h("div", "tc__one tc__small", t("Nothing planned"))];
            right = h("div", "tc__events");
            if (!list.length) right.appendChild(calm("check", t("Nothing planned"), t("in the next {n} days", { n: 45 })));
            else if (dayGap(Math.max(list[0].t, now)) > 0) right.appendChild(h("div", "tc__none", t("Nothing more today")));
            // As many as fit whole, in 212 px: an event is 60 high, a day's name 28, "Nothing more today" 36
            room = right.firstChild ? 176 : 212;
            list.some(function (e) {
                var day = dayGap(Math.max(e.t, midnight(now))), title = day > 0 && day !== last ? 28 : 0;
                if (room < title + 56) return true;
                if (title) right.appendChild(h("div", "tc__evday", dayName(e.t)));
                last = day; room -= title + 60;
                right.appendChild(event(e, d.cals));
                return false;
            });
            return [h("div", "tc__cal", [dayBlock(now), right])];
        },
        sports: function (s, wide, night) {
            var m = s.d, box;
            if (!D.sports.any()) return [calm("sport", t("Your teams and leagues"), t("OK to choose them"))];
            if (!m) return waiting("sports", s);
            if (!m.length) return [calm("sport", t("No matches soon"))];
            if (!wide) return m[0].h ? [h("div", "tc__lg", m[0].ln), teamLine(m[0], "h", night), teamLine(m[0], "a", night), h("div", "tc__when" + (m[0].st === "in" ? " is-live" : ""), whenOf(m[0]))] :
                [h("div", "tc__lg", m[0].ln), h("div", "tc__calmt", m[0].n), h("div", "tc__small", session(m[0].ss)), h("div", "tc__when", whenOf(m[0]))];
            box = h("div", "tc__matches");
            m.slice(0, 2).forEach(function (x) { box.appendChild(match(x)); });
            return [box];
        },
        news: function (s, wide) {
            var d = s.d, f = D.news.feed(), list;
            if (!d) return waiting("news", s);
            if (!wide) return [head("news", f.n), h("div", "tc__big", (d.items[s.turn % Math.min(10, d.items.length) || 0] || {}).t || "")];
            list = h("div", "tc__news");
            d.items.slice(0, 5).forEach(function (x) { list.appendChild(h("div", "tc__line", x.t)); });      // those that don't fit go to a second column, out of sight
            return [head("news", f.n), list];
        },
        home: function () {
            if (!haReady()) return [calm("house", t("Your home"), t("OK to connect Home Assistant"))];
            var list = haChosen().slice(0, 4), grid = h("div", "tc__home");
            if (!list.length) return [haLate() ? calm("wifiOff", t("Can't be read right now.")) :
                ha.isOnline && ha.isOnline() ? calm("house", t("Nothing to show"), t("Hold OK to choose")) : h("div", "tc__calm tc__calm--wait", t("Loading…"))];
            list.forEach(function (d) {
                grid.appendChild(h("div", "tc__acc" + (d.type !== "sensor" && haOn(d) ? " is-on" : "") + (haLate() ? " is-late" : ""),
                    [ic(HA_ICON[d.type] || "power", 28, 1.9), h("div", "tc__acct", [h("div", "tc__accn", d.name), h("div", "tc__accs", haWord(d))])]));
            });
            return [grid];
        },
        upnext: function (s) {
            var l = s.d, pic;
            if (!l) return waiting("upnext", s);
            if (!l.length) return [calm("playNext", t("Nothing to continue"), t("What you start watching shows up here"))];
            pic = poster(l[0]);
            pic.appendChild(h("div", "tc__over", [h("div", "tc__nextt", l[0].card.title), h("div", "tc__small tc__nexts", appLine(l[0]))]));
            return [pic];
        },
        subs: function () {
            var g = APL.subs.gentle(), l = APL.subs.list(), pic, box;
            if (g) {
                pic = h("span", "tc__subp");
                if (g.pic) pic.style.backgroundImage = "url(\"" + encodeURI(decodeURISafe(g.pic)).replace(/"/g, "%22") + "\")";
                return [head("card", t("My Subscriptions")), h("div", "tc__subg", [g.pic ? pic : null, h("div", "", [h("div", "tc__subn", g.name), h("div", "tc__small", g.said), h("div", "tc__small", g.price)])])];
            }
            if (!l.length) return [calm("card", t("What you pay each month"), t("OK to type it"))];
            box = h("div", "tc__subl");
            l.slice(0, 4).forEach(function (x) { box.appendChild(h("div", "tc__subr", [h("span", "", x.name), h("b", "", x.price)])); });
            return [head("card", t("My Subscriptions")), h("div", "tc__subs", [h("div", "", [h("div", "tc__subt", APL.subs.total()), h("div", "tc__small", t("each month"))]), box])];
        }
    };
    function appLine(it) { return [it.app.name, it.card.sub].filter(Boolean).join(" · "); }
    /* A card of Continue Watching: its picture and how far it is */
    function poster(it) {
        var pic = h("div", "tc__pic"), u = cardPic(it.card), bar;
        if (u) pic.style.backgroundImage = "url(\"" + encodeURI(decodeURISafe(u)).replace(/"/g, "%22") + "\")"; else pic.appendChild(ic("tv", 60, 1.4));
        if (it.card.progress > 0) { bar = h("i", ""); bar.style.width = Math.round(it.card.progress * 100) + "%"; pic.appendChild(h("div", "tc__bar", bar)); }
        return pic;
    }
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
    /* bare: its letters, for the screen saver at night */
    function logo(side, size, bare) {
        var box = h("span", "tm__logo"), img = new Image(), u = bare ? "" : D.sports.logo(side.l, !light());
        box.style.width = box.style.height = size + "px";
        function letters() { box.innerHTML = ""; box.appendChild(h("b", "", side.b || side.n.slice(0, 3).toUpperCase())); }
        if (!u) { letters(); return box; }
        img.onerror = function () { var again = D.sports.logo(side.l, false); if (img.src !== again && again) img.src = again; else { img.onerror = null; letters(); } };
        img.alt = ""; img.src = u;
        box.appendChild(img);
        return box;
    }
    function scored(m) { return m.st !== "pre" && m.h && m.h.s !== ""; }
    /* One team of a square widget, as Apple Sports: its logo, its letters, its score */
    function teamLine(m, k, bare) {
        var x = m[k], other = m[k === "h" ? "a" : "h"];
        return h("div", "tc__team" + (m.st === "post" && other.w ? " is-lost" : ""), [logo(x, 48, bare), h("span", "", x.b || x.n), h("b", "", scored(m) ? x.s : "")]);
    }
    function whenOf(m) { return m.st === "pre" ? dayName(m.t) + " · " + clock(m.t) : matchState(m); }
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
    function match(m) {
        var mid, score = scored(m);
        if (!m.h) {                         // a race
            return h("div", "tm tm--race", [ic("flag", 34, 1.8), h("div", "tm__race", [h("div", "tm__name", m.n), h("div", "tm__sub", session(m.ss))]),
                h("div", "tm__mid", [h("div", "tm__score", m.st === "pre" ? clock(m.t) : m.st === "in" ? t("Live") : t("Final")), h("div", "tm__sub", m.st === "pre" ? dayName(m.t) : "")])]);
        }
        function name(x) { return h("span", "tm__name", x.n.length > 10 && x.b ? x.b : x.n); }
        mid = h("div", "tm__mid", [h("div", "tm__score", score ? m.h.s + " – " + m.a.s : clock(m.t)), h("div", "tm__sub" + (m.st === "in" ? " tm__sub--live" : ""), matchState(m))]);
        return h("div", "tm", [
            h("div", "tm__side tm__side--h" + (m.st === "post" && m.a.w ? " is-lost" : ""), [name(m.h), logo(m.h, 50)]), mid,
            h("div", "tm__side" + (m.st === "post" && m.h.w ? " is-lost" : ""), [logo(m.a, 50), name(m.a)])]);
    }
    /* A team's colour, dark enough for white words on it */
    function teamColor(x) {
        var m = /^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(x.k || ""), c, top;
        if (!m) return "rgb(58,61,72)";
        c = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
        top = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 120;
        if (top > 1) c = c.map(function (v) { return Math.round(v / top); });
        return "rgb(" + c.join(",") + ")";
    }
    /* A match among the others: the Apple TV app's sports cards, both teams' colours, the names under it */
    function gameCard(m) {
        var art = h("div", "tgame__art"), when = h("div", "tgame__when" + (m.st === "in" ? " is-live" : ""), m.st === "pre" ? clock(m.t) : matchState(m));
        function team(x, lost) { return h("div", "tgame__team" + (lost ? " is-lost" : ""), [logo(x, 96), scored(m) ? h("b", "", x.s) : null]); }
        if (m.st === "in") art.classList.add("is-live");
        if (m.h) {
            art.style.backgroundImage = "linear-gradient(180deg, rgba(0,0,0,0.05), rgba(0,0,0,0.42)), linear-gradient(105deg, " + teamColor(m.h) + " 0%, " + teamColor(m.h) + " 38%, " + teamColor(m.a) + " 62%, " + teamColor(m.a) + " 100%)";
            [team(m.h, m.st === "post" && m.a.w), when, team(m.a, m.st === "post" && m.h.w)].forEach(function (e) { art.appendChild(e); });
        } else { art.classList.add("tgame__art--race"); art.appendChild(ic("flag", 84, 1.5)); art.appendChild(when); }
        return h("div", "tgame", [art, h("div", "tgame__n", m.h ? m.h.n + " – " + m.a.n : m.n), h("div", "tgame__s", [m.ln, m.h ? "" : session(m.ss), m.st === "pre" ? dayName(m.t) : ""].filter(Boolean).join(" · "))]);
    }

    /* ============================================================
       The column
       ============================================================ */
    var root, panel, col, hintEl, editBtn, nav, view = null;
    var isOpen = false, order = [], cards = {}, moving = -1, timer = null, scrollY = 0, dropTimer = null, unHa = null, haWait = null;
    var S = 264, GAP = 16, TOP = 72;              // a square, as large as the Control Center's Sleep tile and a little more: there is text in it

    function light() { return document.body.classList.contains("theme-light"); }

    function build() {
        root = h("section", "today");
        root.appendChild(h("div", "today__dim"));
        root.appendChild(h("div", "today__back"));
        panel = h("div", "today__panel");
        col = h("div", "today__col");
        editBtn = h("div", "tbtn tglass today__edit", h("span", "", t("Edit")));
        hintEl = h("div", "today__hint");
        panel.appendChild(col);
        root.appendChild(panel);
        nav = new APL.Nav({
            crossWeight: 2,
            onFocus: function (i, el) { reveal(el); },
            onSelect: function (i, el) { if (moving !== -1) return; if (el === editBtn) edit(); else openCard(order[i], el); },
            canHold: function (i) { return moving === -1 && i < order.length; },
            onLongPress: function (i) { menu(order[i], nav.tiles[i]); },
            onBack: function () { if (view) closeView(); else close(); },
            onKey: moveKey
        });
        // A setting of the column changed: from Settings, from the phone, another profile's
        ["todayCards", "todayTeams", "todayFeed", "todayHome", "weatherPlace", "clock24", "appearance"].forEach(function (k) { sys.onPref(k, changed); });
        if (sys.profiles && sys.profiles.onChange) sys.profiles.onChange(function () { state = {}; changed(); });
        document.addEventListener("visibilitychange", function () { if (!isOpen) return; if (document.hidden) rest(); else wake(); });
    }

    /* Two squares side by side, or a wide one; a square left alone takes the whole row (and shows more: FACE) */
    function layout() {
        var y = TOP, i = 0, two_;
        function put(id, x, wide) {
            var c = cards[id], was = c._wide;
            c.style.left = x + "px"; c.style.top = y + "px"; c.style.width = (wide ? 2 * S + GAP : S) + "px";
            c._y = y; c._wide = wide;                      // where it goes: offsetTop lags behind while it slides there
            if (was !== undefined && was !== wide) paint(id);
        }
        while (i < order.length) {
            two_ = !W[order[i]].wide && order[i + 1] && !W[order[i + 1]].wide;
            put(order[i], 0, !W[order[i]].wide && !two_ || !!W[order[i]].wide);
            if (two_) { put(order[i + 1], S + GAP, false); i++; }
            i++; y += S + GAP;
        }
        if (!order.length) y = 470;
        y += 12;
        editBtn._y = y; editBtn.style.top = y + "px"; hintEl.style.top = y + 14 + "px";
        col._h = y + 64;
    }

    function render(keep) {
        var had = nav.current(), hadId = had && had._id, tiles, at = nav.index;
        order = shown();
        cards = {};
        col.innerHTML = "";
        tiles = order.map(function (id) {
            var c = cards[id] = h("div", "tcard tcard--" + id + (/^(weather|upnext)$/.test(id) ? "" : " tglass"), [h("i", "tcard__lit"), h("div", "tcard__in")]);
            c._id = id;
            col.appendChild(c);
            return c;
        });
        if (!tiles.length) col.appendChild(h("div", "today__empty", t("No widgets yet")));
        col.appendChild(editBtn); col.appendChild(hintEl);
        editBtn.lastChild.textContent = t("Edit");
        layout();
        tiles.push(editBtn);
        nav.setTiles(tiles, keep);
        if (had === editBtn && tiles.length > 1) nav.focus(tiles.length - 1);
        else if (hadId && cards[hadId]) nav.focus(order.indexOf(hadId));
        else if (hadId && order.length) nav.focus(Math.min(at, order.length - 1));         // removed: the one that took its place
        order.forEach(paint);
        hint();
    }
    /* While a widget moves, what the keys do is written where Edit was */
    function hint() {
        hintEl.textContent = moving !== -1 ? t("Arrows: move the widget · OK: done") : "";
    }

    function paint(id) {
        if (!isOpen) return;
        if (view && view.id === id && view.refresh) view.refresh();
        var c = cards[id];
        if (!c) return;
        var box = c.lastChild, kids = FACE[id](state[id] || {}, c._wide);
        box.innerHTML = "";
        kids.forEach(function (k) { if (k) box.appendChild(k); });
        c.classList.toggle("is-wide", !!c._wide);
        if (id !== "weather") return;
        sky_(c, state.weather && state.weather.d && state.weather.d.cur);
    }
    function sky_(el, cur) { el.className = el.className.replace(/ ?\bis-(clear|night|cloud|rain)\b/g, "") + " " + skyClass(cur); }

    /* Longer than the screen, the column slides so that the widget in focus is in the middle of it */
    function reveal(el) {
        var y = col._h + 56 <= 1080 ? 0 : Math.max(0, Math.min(el._y + S / 2 - 540, col._h + 56 - 1080));
        if (y === scrollY) return;
        scrollY = y;
        col.style.transform = y ? "translateY(" + -Math.round(y) + "px)" : "";
    }

    function open() {
        if (isOpen) return;
        if (!root) build();
        clearTimeout(dropTimer);
        isOpen = true;
        if (!root.parentNode) document.body.appendChild(root);
        D.sweep();
        nav.index = -1; view = null; moving = -1; scrollY = -1;
        root.classList.remove("is-view");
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
        dropTimer = setTimeout(function () { if (isOpen) return; col.innerHTML = ""; cards = {}; if (root.parentNode) root.parentNode.removeChild(root); }, 400);
    }

    /* ---------- one timer, on the minute, while the column is in front ---------- */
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
        items.push({ label: t("Remove Widget"), icon: "minus", destructive: true, run: function () { if (id === guest) { APL.subs.gentleSeen(); render(true); return; } saveCards(chosen().filter(function (x) { return x !== id; })); } });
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
        hint();
    }
    function endMove() {
        if (moving === -1) return;
        moving = -1;
        root.classList.remove("is-moving");
        Object.keys(cards).forEach(function (id) { cards[id].classList.remove("is-moved"); });
        saveCards(order.filter(function (id) { return id !== guest; }));
        hint();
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
    function openCard(id, el) {
        var s = state[id] || {};
        if (!id) { edit(); return; }
        if (id === "clock") { menu(id, el); return; }                // nothing larger to see there
        if (id === "subs") { APL.subs.gentleSeen(); settings(APL.subs.page()); return; }
        if (s.e && !s.d && s.e.code !== "old") { s.e = null; paint(id); load(id, true); return; }
        if (id === "weather" && !D.weather.place()) { pickCity(); return; }
        if (id === "calendar" && !D.calendar.list().length) { addCalendar(); return; }
        if (id === "sports" && !D.sports.any()) { settings(sportsPage); return; }
        if (id === "home") { if (APL.ha) { if (haReady()) APL.ha.open(); else APL.ha.connect(); } return; }
        if (id === "upnext" && s.d && s.d.length === 1) { resume(s.d[0]); return; }
        if (!s.d || s.d.length === 0) return;
        openView(id);
    }

    /* ============================================================
       A widget opened: over the whole screen, the Home Screen's blurred picture behind
       ============================================================ */
    function openView(id) {
        var v = view = { id: id, buttons: [], tiles: [], y: 0 }, bar = h("div", "tview__bar");
        v.el = h("div", "tview tview--" + id);
        v.title = h("h1", "tview__title", W[id].name());
        v.sub = h("div", "tview__sub");
        v.body = h("div", "tview__body");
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
            if (!keep || i < 0) v.nav.focus(v.tiles.length ? (v.btns || []).length : 0);
        };
        v.set(false);
        v.title.classList.toggle("is-alone", !v.sub.textContent);
        if (APL.homeBlur) APL.homeBlur();            // the picture behind the Home Screen's grid, blurred once (launcher.js)
        void v.el.offsetWidth;
        root.classList.add("is-view");
        document.body.classList.add("has-tview");
        v.el.classList.add("is-on");
        APL.pushNav(v.nav);
    }
    function closeView(now) {
        var v = view;
        if (!v) return;
        view = null;
        APL.popNav(v.nav);
        v.el.classList.remove("is-on");
        root.classList.remove("is-view");
        document.body.classList.remove("has-tview");
        setTimeout(function () { if (v.el.parentNode) v.el.parentNode.removeChild(v.el); }, now ? 0 : 300);
        if (now) return;
        if (v.stale) render(true);
    }
    /* A long list slides so that the row in focus stays in the middle of the page */
    function slide(v, list, el, tall) {
        var want = Math.max(0, Math.min(el.offsetTop + el.offsetHeight / 2 - tall / 2, list.scrollHeight - tall + 24));
        list.style.transform = want ? "translateY(" + -Math.round(want) + "px)" : "";
    }

    var VIEW = {
        /* The iPad's Weather: the place and its sky in the middle, the hours, the week, then the small squares */
        weather: function (v, button) {
            button({ label: t("Change City"), icon: "search", run: pickCity });
            function mod(icon, label, kids, cls) { return h("div", "tmod" + (cls ? " " + cls : ""), [h("div", "tmod__h", [ic(icon, 21, 2.3), h("span", "", label)])].concat(kids)); }
            function fact(icon, label, value, small) { return mod(icon, label, [h("div", "tmod__v", value), small ? h("div", "tmod__s", small) : null]); }
            v.refresh = function () {
                var p = D.weather.place(), w = state.weather && state.weather.d, c, box = v.body, hours, week, lo, hi, today, m = D.moon(Date.now()), small, rise, set;
                v.title.textContent = "";
                box.innerHTML = "";
                if (!p || !w) return;
                c = w.cur; today = w.days[0];
                sky_(v.el, c);
                box.appendChild(h("div", "tw__top", [h("div", "tw__city", p.name), h("div", "tw__temp", deg(c.t)), h("div", "tw__sky", skyText(c.c, c.d)), h("div", "tw__hl", hilo(today))]));
                hours = h("div", "tw__hours");
                w.hours.slice(0, 13).forEach(function (x, i) {
                    hours.appendChild(h("div", "tw__hour", [h("span", "tw__small", i ? hourOnly(x.h) : t("Now")), sky(x.c, x.d, 42), h("span", "tw__rain", x.p >= 20 ? pct(x.p) : ""), h("span", "tw__t", deg(i ? x.t : c.t))]));
                });
                // The week: each day's span on the scale of the whole week
                lo = Math.min.apply(null, w.days.map(function (x) { return x.lo; })); hi = Math.max.apply(null, w.days.map(function (x) { return x.hi; }));
                week = h("div", "tw__week");
                w.days.slice(0, 7).forEach(function (x, i) {
                    var n = /(\d+)-(\d+)-(\d+)/.exec(x.d), bar = h("i", ""), k = 100 / Math.max(1, hi - lo);
                    bar.style.left = Math.min(92, Math.round((x.lo - lo) * k)) + "%"; bar.style.width = Math.max(8, Math.round((x.hi - x.lo) * k)) + "%";
                    week.appendChild(h("div", "tw__d", [h("div", "tw__dn", i ? date(new Date(+n[1], +n[2] - 1, +n[3], 12).getTime(), { weekday: "short" }).replace(/\.$/, "") : t("Today")), sky(x.c, true, 34), h("div", "tw__rain", x.p >= 20 ? pct(x.p) : ""),
                        h("div", "tw__lo", deg(x.lo)), h("div", "tw__bar", bar), h("div", "tw__hi", deg(x.hi))]));
                });
                rise = t("Sunrise") + colon() + wall(today.rise); set = wall(today.set);
                small = h("div", "tw__mods", [
                    fact("thermo", t("Feels Like"), deg(c.f)), fact("drop", t("Humidity"), pct(c.h)), fact("wind", t("Wind"), Math.round(c.w) + (w.mph ? " mph" : " km/h")),
                    fact("rain", t("Chance of Rain"), pct(today.p), t("Today")), fact("sunset", t("Sunset"), set, rise),
                    mod("moon", t("Moon"), [h("div", "tmod__moon", moonPic(m.part, 74, south())), h("div", "tmod__s", moonName(m.phase))])
                ]);
                box.appendChild(mod("clock", t("Hourly Forecast"), [hours], "tmod--hours" + (w.hours.slice(0, 13).some(function (x) { return x.p >= 20; }) ? "" : " is-dry")));
                box.appendChild(mod("calendar", t("7-Day Forecast"), [week], "tmod--week"));
                box.appendChild(small);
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

        /* The Apple TV app's Sports: cards in the teams' colours, by day */
        sports: function (v, button) {
            button({ label: t("Teams and Leagues"), icon: "sport", run: function () { settings(sportsPage); } });
            var list = h("div", "tlist tgames"), all = [];
            v.body.appendChild(h("div", "tlistbox", list));
            v.refresh = function () {
                var m = (state.sports && state.sports.d) || [], last = "", row_;
                v.sub.textContent = t("Results: {name}", { name: D.sports.source });
                list.innerHTML = ""; all = [];
                m.slice(0, 60).forEach(function (x) {
                    var name = x.st === "in" ? t("Live") : x.st === "post" ? t("Results") : dayName(x.t, true), c = gameCard(x);
                    if (name !== last) { list.appendChild(h("div", "tlist__day", name)); row_ = h("div", "tgames__row"); list.appendChild(row_); }
                    last = name;
                    row_.appendChild(c); all.push(c);
                });
                if (!all.length) list.appendChild(calm("sport", t("No matches soon")));
                v.tiles = all;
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

        upnext: function (v) {
            var list = (state.upnext && state.upnext.d) || [], grid = h("div", "tnext");
            v.body.appendChild(grid);
            v.tiles = list.map(function (it) {
                var e = h("div", "tnext__c", [poster(it), h("div", "tc__nextt", it.card.title), h("div", "tc__small tc__nexts", appLine(it))]);
                grid.appendChild(e);
                return e;
            });
            v.focus = function (i, el) { slide(v, grid, el, 860); };
            v.select = function (i) { resume(list[i]); };
        }
    };

    /* ============================================================
       Settings (Home Screen > Today View, or Edit under the widgets)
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
            }, W[id].wide ? t("A wide widget, the whole row.") : t("A small widget: two share a row."));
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
        }, t("Shown in Today View. Their addresses stay on this screen, out of the copy of your settings."), function () { return String(D.calendar.list().length || ""); });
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
        }, t("The matches shown in Today View."), function () { var f = D.sports.followed(), n = f.leagues.length + f.teams.length; return n ? String(n) : ""; });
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
        }, t("Whose headlines Today View shows."), function () { return D.news.feed().n; });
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
        }, t("The accessories shown in Today View, eight at most."));
    }
    /* The page of Settings: the same from the tree and from Edit. Off: nothing on the Home Screen says it exists. */
    function page_(tree) {
        return menuOf(t("Today View"), "today", [
            tree ? { type: "toggle", label: t("Today View"), key: "todayView", desc: t("On, ◀ from the first app of the Home Screen brings your widgets, as on an iPhone. Back closes them.") } : null,
            menuOf(t("Widgets"), "grid", widgetsRows(), t("What it shows. Hold OK on a widget to move it.")),
            calendarsPage(), sportsPage(), NEWS ? newsPage() : null, haReady() ? homePage() : null
        ], t("The iPhone's Today View: weather, calendar, matches, headlines and your home, left of the Home Screen."));
    }

    /* ---------- the phone page (phone.js) ---------- */
    if (APL.phone && APL.phone.add) APL.phone.add({
        html: function (field, esc) {
            return '<section id="cal"><h2>' + esc(t("Calendar")) + "</h2><p>" + esc(t("The private iCal address of a calendar, shown in Today View.")) + "</p><p>" +
                "<b>Google</b>" + colon() + esc(t("on a computer, Settings, your calendar, “Secret address in iCal format”.")) + "<br><b>iCloud</b>" + colon() + esc(t("Calendar app, the calendar's (i), Public Calendar, Share Link.")) +
                "<br><b>Outlook</b>" + colon() + esc(t("Settings, Shared calendars, Publish a calendar, the ICS link.")) + "</p>" +
                field("calUrl", t("iCal Address"), "url", "", "https://….ics") + '<button id="calSend">' + esc(t("Send to the Screen")) + '</button><div class="st" id="calSt"></div></section>' + (!NEWS ? "" :
                '<section id="feed"><h2>' + esc(t("Headlines")) + "</h2><p>" + esc(t("The RSS or Atom address of a site, for the headlines in Today View.")) + "</p>" +
                field("feedUrl", t("Address"), "url", "", "https://…/rss.xml") + '<button id="feedSend">' + esc(t("Send to the Screen")) + '</button><div class="st" id="feedSt"></div></section>');
        },
        script: "['cal'" + (NEWS ? ",'feed'" : "") + "].forEach(function(k){$(k+'Send').onclick=function(){var u=$(k+'Url').value.trim();if(!u){say(k+'St',X.texts.empty,true);return;}send({type:k,url:u},k+'St');};});",
        handle: function (o, say) {
            if (o.type !== "cal" && (o.type !== "feed" || !NEWS)) return false;
            var cal = o.type === "cal", id = cal ? "calendar" : "news";
            say(cal ? t("Reading the calendar…") : t("Reading the headlines…"));
            (cal ? D.calendar.add(String(o.url || "")) : D.news.setOwn(String(o.url || ""))).then(function (r) {
                state[id] = {};
                bring(id);
                changed();
                if (APL.settings.isOpen()) APL.settings.reload();
                say(cal ? t("“{name}” is in Today View ({n} events ahead).", { name: r.name, n: r.count }) : t("Today View shows the headlines of “{name}”.", { name: r.name }));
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
        if (!press.fresh || !sys.pref("todayView")) return false;
        open();
        return true;
    }

    /* ============================================================
       The screen saver: the iPhone's StandBy. Two squares side by side on black
       ============================================================ */
    /* For an OLED: no pane behind the widgets, nothing white, and nothing that stays put. The pair moves by one pixel
       every few seconds along a slow loop; every four minutes it fades to the next two. At night everything is a dim
       red, as StandBy's. */
    var amb = null, STEP_MS = 4000, TURN = 4 * MIN;
    function ambient(host, still) {
        ambientStop();
        var a = amb = { el: h("div", "tamb"), still: still, n: 150, turn: 0, at: Date.now(), timers: [], ids: chosen().filter(function (id) { return W[id].src; }) };
        a.ids.forEach(function (id) { if (state[id] === undefined) state[id] = { d: W[id].src.kept() || undefined }; });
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
            var n = a.n++, x = tri(n, 300) - 150, y = tri(Math.floor(n * 0.37) + 35, 180) - 90;        // from the middle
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
    /* On the left the clock, then the day; on the right each widget that has something to say, in turn */
    function drawAmb() {
        var a = amb, dark = night(), left, right, el = a.el;
        function has(id) {
            var d = state[id] && state[id].d;
            return !!d && (id === "weather" ? !!d.cur : id === "sports" ? !!d.length && d[0].t < Date.now() + 2 * DAY : id === "news" ? !!(d.items && d.items.length) : id === "calendar" ? comingUp(d).length > 0 : false);
        }
        right = a.ids.filter(has);
        left = a.turn % 3 === 2 && right.length > 1 ? "calendar" : "clock";
        right = right.filter(function (id) { return id !== left; });
        right = right.length ? right[a.turn % right.length] : "calendar";
        el.innerHTML = "";
        el.className = "tamb" + (dark ? " is-night" : "") + (el.classList.contains("is-away") ? " is-away" : "");
        [left, right].forEach(function (id) {
            var s = state[id] || {};
            s.turn = a.turn;
            el.appendChild(h("div", "tsb", h("div", "tsb__in tcard--" + id, FACE[id](s, false, dark))));
        });
    }

    APL.today = {
        open: open, close: close, isOpen: function () { return isOpen; }, edge: edge, changed: changed,
        page: page_, matchState: matchState, ambient: ambient, ambientStop: ambientStop
    };
})(window);
