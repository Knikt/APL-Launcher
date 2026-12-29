/* ============================================================
   screentime.js: screen time for a kids profile: so much a day, and a
   bedtime (Settings › Users and Accounts › Screen Time).

   What counts is what the launcher really knows: the time an app or an
   input is in front, not the Home Screen. The day starts at 4 in the
   morning. At the end, a full screen that only a grown-up opens again:
   More Time, or another profile, behind the PIN (pin.js).

   The launcher's page sleeps while an app is in front, so something else
   counts then, and brings the launcher back at the end ("timeup"):
     Samsung   APL Overlay (overlay/ScreenTime.cs)
     LG        the launcher's service (webos/service, "time")
     Android   ScreenTime.kt, when Android lets the launcher come forward
   It is given the seconds left, and tells the seconds seen when the
   launcher is back. Without it (Samsung without APL Overlay), the page
   counts by its own clock and the limit shows on the way back: Settings
   says so.

   The rules are in the profile (limit, bedFrom, bedTo, in minutes); the
   time used is in apl.time, out of the settings copy (system.js). The last
   three days are kept: a clock moved back finds the day as it was left.
   ES5: the screens' browsers are old.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, P = sys.profiles, pin = APL.pin;
    var STORE = "apl.time", DAY_STARTS = 4 * 3600 * 1000, DAY_S = 24 * 3600;
    var WARN_S = 300;                    // "5 minutes left", over the app, where something can say it
    var GUESS_MAX = 3 * 3600;            // counted by the page alone, a longer absence is a screen that was off
    var CHECK_MS = 30000;                // the bedtime, while the launcher is in front
    var over = null, tick = 0, started = false, lastOut = null;

    /* { who: { profile: { days: { "2026-12-29": { u: seconds used, x: seconds added } }, until: date } },
         out: { id, who, day, at, sec }: an app is in front since then } */
    var T = read();
    function read() {
        var v = null;
        try { v = JSON.parse(global.localStorage.getItem(STORE) || "null"); } catch (e) {}
        var clean = { who: {}, out: null };
        if (!v || typeof v !== "object") return clean;
        // Damaged, a day counts as unused rather than stop the launcher
        Object.keys(v.who && typeof v.who === "object" ? v.who : {}).forEach(function (id) {
            var w = v.who[id], days = {};
            Object.keys(w && w.days && typeof w.days === "object" ? w.days : {}).forEach(function (k) {
                var d = w.days[k];
                if (d && d.u >= 0) days[k] = { u: +d.u, x: +d.x || 0 };
            });
            clean.who[id] = { days: days, until: +(w && w.until) || 0 };
        });
        var o = v.out;
        if (o && typeof o.who === "string" && typeof o.day === "string" && +o.at > 0) clean.out = { id: String(o.id), who: o.who, day: o.day, at: +o.at, sec: +o.sec || 0 };
        return clean;
    }
    function save() { sys.save(STORE, T); }

    function page() { return global.performance && performance.now ? performance.now() : Date.now(); }
    function two(n) { return ("0" + n).slice(-2); }
    function mine(id) { return T.who[id] || (T.who[id] = { days: {}, until: 0 }); }
    /* Without the date (a screen cut at the wall, not online yet): the last day known goes on */
    function today(id) {
        if (!pin.clockSet()) return Object.keys(mine(id).days).sort().pop() || "?";
        var d = new Date(Date.now() - DAY_STARTS);
        return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
    }
    function dayOf(id, name) {
        var days = mine(id).days, k = name || today(id);
        if (!days[k]) {
            days[k] = { u: 0, x: 0 };
            var old = Object.keys(days).filter(function (x) { return x !== k; }).sort();
            while (old.length > 2) delete days[old.shift()];
        }
        return days[k];
    }
    function bedtime(p) { return typeof p.bedFrom === "number" && p.bedFrom >= 0 && p.bedFrom !== bedEnd(p); }
    function bedEnd(p) { return typeof p.bedTo === "number" ? p.bedTo : 420; }
    function rules(p) { return !!p && pin.isKid(p) && (+p.limit > 0 || bedtime(p)); }

    /* Seconds of the day's time left; no limit: Infinity */
    function left(p) {
        if (!(+p.limit > 0)) return Infinity;
        var d = dayOf(p.id);
        return Math.max(0, p.limit * 60 + d.x - d.u);
    }
    /* Seconds until the bedtime starts, 0 during it, and how long it still lasts. A grown-up's More Time puts it off. */
    function bed(p) {
        if (!bedtime(p) || !pin.clockSet()) return { start: Infinity, end: 0 };
        var d = new Date(), at = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
        var len = (bedEnd(p) * 60 - p.bedFrom * 60 + DAY_S) % DAY_S, since = (at - p.bedFrom * 60 + DAY_S) % DAY_S;
        var more = (mine(p.id).until - Date.now()) / 1000;
        if (!(more > 0 && more <= DAY_S)) more = 0;
        return { start: Math.max(since < len ? 0 : DAY_S - since, more), end: since < len ? len - since : 0 };
    }
    /* "" | "time" | "bed" */
    function isOver(p) { return !rules(p) ? "" : left(p) <= 0 ? "time" : bed(p).start <= 0 ? "bed" : ""; }

    /* ---------- who counts while an app is in front ---------- */
    function watcher() {
        var pf = APL.platform;
        if (pf && pf.screenTime) return pf.screenTime;                       // android.js
        if (pf && pf.service && sys.platform === "webos") return {           // LG
            arm: function (o) { o.action = "arm"; pf.service("time", o).catch(function () {}); },
            off: function () { pf.service("time", { action: "off" }).catch(function () {}); },
            spent: function (id, gone) { return pf.service("time", { action: "spent", id: id }).then(function (r) {
                // Not known there: the TV was turned off since then, for nobody knows how long
                return r && r.sec >= 0 ? +r.sec : r && r.up > 0 && gone > r.up + 60 ? 0 : null;
            }); }
        };
        if (APL.overlay && APL.overlay.screenTime && APL.overlay.isInstalled()) return APL.overlay.screenTime;
        return null;
    }
    /* ahead: before anything covers the launcher (Samsung: its page is stopped the moment an app shows) */
    function arm(id, p) {
        var w = watcher(), l = left(p), b = bed(p).start;
        if (w) w.arm({ id: id, left: l === Infinity ? -1 : Math.ceil(l), bed: b === Infinity ? -1 : Math.ceil(b), warn: WARN_S,
                       text: APL.t("5 minutes left, {name}", { name: p.name }) });
    }
    function newId() { return String(Date.now() % 1000000000); }
    var nextId = "";
    function armAhead() {
        var w = watcher(), p = P.current();
        if (!w || !w.ahead) return;
        if (!rules(p)) { if (nextId) { nextId = ""; w.off(); } return; }
        nextId = newId();
        arm(nextId, p);
    }

    /* Something comes in front: the time runs from here */
    function leave() {
        var p = P.current(), w = watcher();
        if (!rules(p)) { if (w && !w.ahead) w.off(); return; }
        T.out = { id: nextId || newId(), who: p.id, day: today(p.id), at: Date.now(), sec: 0 };
        T.out.page = page();
        if (w && !w.ahead) arm(T.out.id, p);
        save();
    }
    /* The time seen for one absence: again when a better count comes (APL Overlay's, after the page's own) */
    function settle(o, sec, known) {
        var d = dayOf(o.who, o.day);
        d.u = Math.max(0, d.u - o.sec + sec);
        o.sec = sec;
        o.known = !!known;
        save();
    }
    /* The launcher in front again. fresh: its page was closed meanwhile. */
    function back(fresh, then) {
        var o = T.out, w = watcher(), done = false;
        if (!o) { then(); return; }
        T.out = null;
        lastOut = o;
        var guess = Math.max(0, Math.round((fresh ? Date.now() - o.at : page() - o.page) / 1000));
        if (guess > GUESS_MAX) guess = 0;
        function count(sec) {
            if (done) return;
            done = true;
            if (!o.known) settle(o, sec === null || isNaN(sec) ? guess : sec);
            then();
        }
        if (!w || !w.spent) { count(null); return; }
        setTimeout(function () { count(null); }, 2000);
        w.spent(o.id, (Date.now() - o.at) / 1000).then(count, function () { count(null); });
    }
    /* APL Overlay's count, with a launch request (overlay.js): "id:seconds" */
    function told(text) {
        var m = /^(\d+):(\d+)$/.exec(String(text || "")), o = T.out && m && T.out.id === m[1] ? T.out : lastOut;
        if (!m || !o || o.id !== m[1]) return;
        settle(o, +m[2], true);
        if (started && !document.hidden) check();
    }

    /* ---------- the screen at the end ---------- */
    function dur(n) {
        var h = Math.floor(n / 60), m = n % 60;
        return !h ? APL.t("{n} min", { n: m }) : !m ? APL.t("{h} h", { h: h }) : APL.t("{h} h {n} min", { h: h, n: m });
    }
    function clock(min) { var d = new Date(); d.setHours(Math.floor(min / 60), min % 60, 0, 0); return pin.when(d.getTime()); }
    function el(tag, cls, text) { var e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e; }

    function show(why) {
        var p = P.current(), buttons = [
            { label: APL.t("More Time"), run: function () { more(p); } },
            { label: APL.t("Switch Profile"), run: function () { hide(); APL.who.open({ atOnce: true, back: check, then: check }); } }
        ];
        if (sys.canSleep ? sys.canSleep() : !sys.PREVIEW && !sys.noVetro()) buttons.push({ label: APL.t("Turn Off the Screen"), run: function () { sys.sleepNow().catch(function (e) { APL.toast(e.message); }); } });
        var box = el("div", "fam__sheet"), btns = el("div", "fam__btns"), art = el("div", "timeup__art"), av = el("span", "fam__avatar");
        APL.profilesUI.paint(av, p);
        art.appendChild(av);
        art.insertAdjacentHTML("beforeend", '<span class="timeup__badge">' + APL.icon(why === "bed" ? "moon" : "timer", 44, 2) + "</span>");
        box.appendChild(art);
        box.appendChild(el("h1", "fam__title fam__title--big", why === "bed" ? APL.t("Good Night, {name}", { name: p.name }) : APL.t("That's All for Today, {name}", { name: p.name })));
        box.appendChild(el("p", "fam__text", why === "bed" ? APL.t("It's bedtime. The screen is back at {time}.", { time: clock(bedEnd(p)) })
                                                           : APL.t("You've had your {time} of screen time. See you tomorrow!", { time: dur(+p.limit) })));
        var tiles = buttons.map(function (b) { var t = el("div", "fam__btn", b.label); btns.appendChild(t); return t; });
        box.appendChild(btns);
        var s = pin.screen("fam--timeup", {
            onSelect: function (i) { buttons[i].run(); },
            onBack: function () { if (APL.sound) APL.sound.edge(); }           // only a grown-up opens it again
        }, true, true);
        s.node.appendChild(box);
        s.nav.setTiles(tiles);
        s.why = why; s.who = p.id;
        over = s;
    }
    function hide() { if (over) { var s = over; over = null; s.close(); } }

    /* A grown-up's PIN, then how long. Without a PIN in the household (removed since): no question. */
    function more(p) {
        function choose() {
            var MORE = [15, 30, 60];
            pin.sheet({
                title: APL.t("More Time for {name}", { name: p.name }),
                buttons: MORE.map(function (n) { return { label: dur(n), run: function () { give(p, n); } }; })
                    .concat({ label: APL.t("The Rest of the Day"), run: function () { give(p, 0); } }, { label: APL.t("Cancel") })
            });
        }
        if (pin.grownUps().length) pin.ask("grown", { ok: choose }); else choose();
    }
    /* n minutes from now, whatever stopped it; 0: the rest of the day, or of the night at bedtime */
    function give(p, n) {
        var sec = n * 60, m = mine(p.id), b = bed(p);
        if (!n) {
            dayOf(p.id).x = DAY_S;
            if (b.start <= 0) m.until = Date.now() + b.end * 1000;
        } else {
            if (left(p) < sec) dayOf(p.id).x = sec + dayOf(p.id).u - p.limit * 60;
            if (b.start < sec) m.until = Date.now() + sec * 1000;
        }
        save();
        APL.toast(n ? APL.t("{time} more for {name}", { time: dur(n), name: p.name }) : APL.t("No limit for {name} until tomorrow", { name: p.name }), true);
        check();
    }

    /* ---------- when ---------- */
    /* The end reached, or not any more: the screen follows. Also what is given to the one who counts. */
    function check() {
        var p = P.current(), why = document.hidden ? "" : isOver(p);
        if (over && (over.why !== why || over.who !== p.id)) hide();
        if (why && !over && !(APL.who && APL.who.isOpen())) show(why);
        armAhead();
        var want = rules(p) && !document.hidden;
        if (!want) { clearInterval(tick); tick = 0; }
        else if (!tick) tick = setInterval(function () {
            // The one who counts already knows when the bedtime starts: only the screen follows
            var now = isOver(P.current());
            if ((over ? over.why : "") !== now) check();
        }, CHECK_MS);
    }
    /* Asked before anything opens (pin.js): true when the time is over, with its screen up */
    function blocked() {
        if (!isOver(P.current())) return false;
        if (!over) check();
        return true;
    }
    /* Called by launcher.js once the Home Screen is drawn, under the start-up picture */
    function start() {
        if (started || APL.ccOverlay) return;
        started = true;
        document.addEventListener("visibilitychange", function () {
            if (document.hidden) { leave(); clearInterval(tick); tick = 0; }
            else back(false, check);
        });
        P.onChange(function () { check(); });
        back(true, check);
    }
    P.onRemove(function (id) { if (T.who[id]) { delete T.who[id]; save(); } });

    /* ---------- Settings › Users and Accounts › Screen Time ---------- */
    /* What happens at the end on this screen, said plainly */
    function note() {
        var w = watcher(), can = w && (!w.can || w.can());
        if (can) return APL.t("Counts while an app or an input is in front. At the end, APL Launcher comes back over it.");
        if (sys.platform === "android") return APL.t("Counts while an app is in front. At the end, Android keeps the app open until Home is pressed, unless APL Launcher may show over other apps (Settings › Android TV).");
        return APL.t("Counts while an app or an input is in front. Without APL Overlay, the launcher can't close an app: the limit shows when you come back to it.");
    }
    function rows() {
        var kids = P.list().filter(pin.isKid), out = [], text = note(), i;
        if (!kids.length) return [{ type: "info", label: APL.t("No Kids Profile Yet"), get: function () { return ""; },
                                    desc: APL.t("In Household Profiles, hold OK on a profile, then Kids Profile. Its screen time is then set here.") }];
        var limits = [[0, APL.t("No Limit")]].concat([30, 45, 60, 90, 120, 150, 180, 240].map(function (n) { return [n, dur(n)]; }));
        var evening = [[-1, APL.t("Off")]], morning = [];
        for (i = 17 * 60; i < 24 * 60; i += 30) evening.push([i, clock(i)]);
        for (i = 5 * 60; i <= 11 * 60; i += 30) morning.push([i, clock(i)]);
        kids.forEach(function (p) {
            function row(label, get, options, field, desc) {
                return { type: "pick", label: label, get: get, options: options, desc: desc, set: function (v, done) {
                    // Without a grown-up's PIN, a child changes it here too
                    function put() { var f = {}; f[field] = v; P.update(p.id, f); done(); check(); }
                    if (v > 0 && field !== "bedTo") pin.needPin(APL.t("Only a grown-up can then give more time or change these limits."), put); else put();
                } };
            }
            function now() { return P.list().filter(function (x) { return x.id === p.id; })[0] || p; }
            out.push({ type: "section", label: p.name });
            out.push(row(APL.t("Daily Limit"), function () { return +now().limit || 0; }, limits, "limit", text));
            out.push(row(APL.t("Bedtime"), function () { var v = now().bedFrom; return typeof v === "number" ? v : -1; }, evening, "bedFrom",
                         APL.t("From this time, the screen says good night. More Time puts it off.")));
            out.push(row(APL.t("Until"), function () { return bedEnd(now()); }, morning, "bedTo", APL.t("The time the screen is back in the morning, when a bedtime is set.")));
            out.push({ type: "info", label: APL.t("Used Today"), get: function () { return dur(Math.floor(dayOf(p.id).u / 60)); }, desc: APL.t("The day starts at 4 in the morning.") });
        });
        return out;
    }

    APL.screenTime = { start: start, check: check, over: blocked, isOver: isOver, told: told, rows: rows };
})(window);
