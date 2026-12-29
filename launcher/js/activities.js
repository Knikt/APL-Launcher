/* ============================================================
   activities.js: Live Activities (2.1, Supporter). A small black capsule at the top centre, the iPhone's Dynamic
   Island, for what goes on by itself: the score of a match, a timer, rain on its way, a machine of the house.

   Every kind is off until it is turned on in Settings, and nothing else ever shows here. It is silent, it takes no
   key, it moves by a few pixels each minute (OLED screens), it steps aside for the bubble (bubble.js: one thing at a
   time at the top of the screen) and for anything that opens, Do Not Disturb hides it, and it leaves when what it
   tells is over. Two at most show: a capsule, and a round one next to it. On the Home Screen only, the yellow button
   (or Info) opens it larger, then the next one.

   Where each kind comes from:
     match   today-data.js, the teams of Today View: asked once a minute while one plays, as Today does
     timer   here (Control Center, or Settings): apl.timer in the storage
     rain    Open-Meteo, for the city of the weather, by quarters of an hour, every ten minutes
     home    Home Assistant: a timer, a sensor with a time left or an end time, a machine that runs. Its own link,
             only while the Home Screen shows (or goes on behind an app, on Android)

   Over the apps, only when "Show Over Apps" is on:
     Android   this page goes on behind, LiveCapsule.kt draws what attach() is given
     Samsung   this page is stopped: APL Overlay (overlay/Activities.cs) follows by itself what overlayExtra() lists
     LG        not possible: on the Home Screen only
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t, MIN = 60000, KEEP = "apl.timer";
    sys.setDefault("activityMatch", false);
    sys.setDefault("activityLeagues", false);           // every match of the leagues followed, not only the teams'
    sys.setDefault("activityTimer", false);
    sys.setDefault("activityRain", false);
    sys.setDefault("activityHome", []);                 // [{ id, name }]
    sys.setDefault("activityOver", false);
    var KINDS = ["activityMatch", "activityLeagues", "activityTimer", "activityRain", "activityHome", "activityOver"];
    var TIMES = [1, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120], TILE = [0, 5, 10, 15, 20, 30, 45, 60];
    var ID = /^(timer|sensor|binary_sensor|switch|input_boolean|vacuum)\.[a-z0-9_]{1,120}$/;
    var over = null;                                    // android.js: { show(items), alert(card), allowed(), ask() }

    function supporter() { return !!(APL.account && APL.account.supporter()); }
    function homes() { var l = sys.pref("activityHome"); return (Array.isArray(l) ? l : []).filter(function (x) { return x && ID.test(x.id); }).slice(0, 6); }
    function onCount() { return (sys.pref("activityMatch") ? 1 : 0) + (sys.pref("activityTimer") ? 1 : 0) + (sys.pref("activityRain") ? 1 : 0) + (homes().length ? 1 : 0); }
    function on() { return supporter() && onCount() > 0; }
    function overApps() { return !!(sys.pref("activityOver") && over && over.allowed()); }
    function overlay() { return !APL.platform && !global.APLAndroid && !!(APL.overlay && APL.overlay.isInstalled && APL.overlay.isInstalled()); }
    /* Somebody could see it: this screen, or the app in front on Android */
    function awake() {
        if (!on() || sys.pref("dnd") || (APL.screenOff && APL.screenOff.isOff())) return false;
        return document.hidden ? overApps() : !(APL.screensaver && APL.screensaver.isActive());
    }

    /* ---------- the match ---------- */
    var played = {}, ended = {};
    function wanted(e) {
        var f;
        if (!e.h || !e.a) return false;
        if (sys.pref("activityLeagues")) return true;
        f = APL.todayData.sports.followed();
        return f.teams.some(function (t) { return t.l.split("/")[0] === e.lg.split("/")[0] && (t.i === e.h.i || t.i === e.a.i); });
    }
    function kept() { return sys.pref("activityMatch") && APL.todayData ? (APL.todayData.sports.kept() || []).filter(wanted) : []; }
    function matches() {
        var now = Date.now();
        return kept().filter(function (e) {
            if (e.st === "in") { played[e.i] = 1; return true; }
            if (e.st !== "post" || !played[e.i]) return false;
            ended[e.i] = ended[e.i] || now;                       // the final score, for five minutes
            return now - ended[e.i] < 5 * MIN;
        }).slice(0, 6).map(function (e) {
            var S = APL.todayData.sports, state = APL.today.matchState(e);
            function side(x) { return { p: S.logo(x.l, true), t: x.s, b: x.b || x.n.slice(0, 3).toUpperCase(), n: x.n }; }
            return { id: "match:" + e.i, kind: "match", h: side(e.h), a: side(e.a), mid: state, live: e.st === "in", text: e.ln };
        });
    }

    /* ---------- the timer ---------- */
    var bell = 0;
    function timer() {
        var o = null;
        try { o = JSON.parse(global.localStorage.getItem(KEEP) || "null"); } catch (e) {}
        return o && o.end > 0 && o.total > 0 ? o : null;
    }
    function setTimer(minutes) {
        try {
            if (minutes) global.localStorage.setItem(KEEP, JSON.stringify({ end: Date.now() + minutes * MIN, total: minutes * MIN }));
            else global.localStorage.removeItem(KEEP);
        } catch (e) {}
        wind();
        told();
        look();
    }
    function wind() {
        clearTimeout(bell);
        var o = timer();
        if (o) bell = setTimeout(ring, Math.max(0, Math.min(o.end - Date.now(), 6 * 3600000)));
    }
    function ring() {
        var o = timer(), late, card;
        if (!o) return;
        if (o.end > Date.now() + 500) { wind(); return; }
        late = Date.now() - o.end;
        try { global.localStorage.removeItem(KEEP); } catch (e) {}
        look();
        // APL Overlay has said it over the app, when this page was stopped meanwhile
        if (!supporter() || late > 10 * MIN || (late > 5000 && overlay() && sys.pref("activityOver"))) return;
        card = { level: 2, key: "timer", ms: 12000, color: "#ff9f0a", icon: "timer", title: T("Time Is Up"), text: T("The timer of {n} min has finished", { n: Math.round(o.total / MIN) }) };
        if (!document.hidden) APL.bubble.show(card); else if (overApps() && !sys.pref("dnd")) over.alert(card);
    }
    function clock(ms) {
        var s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
        s = s % 60;
        return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (s < 10 ? "0" : "") + s;
    }
    function left(ms) {
        var m = Math.max(1, Math.round(ms / MIN));
        return m < 60 ? T("{n} min", { n: m }) : T("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 });
    }
    function at(ms) { var d = new Date(ms), h = d.getHours(), m = (d.getMinutes() < 10 ? "0" : "") + d.getMinutes(); return sys.pref("clock24") ? h + ":" + m : (h % 12 || 12) + ":" + m + (h < 12 ? " AM" : " PM"); }

    /* ---------- the rain ---------- */
    var sky = null, skyAt = 0, skyBad = 0;
    function askRain() {
        var p = APL.weather && APL.weather.place && APL.weather.place();
        if (!p || !sys.pref("activityRain") || Date.now() - skyAt < (skyBad ? 20 : 10) * MIN) return;
        skyAt = Date.now();
        APL.todayData.text("https://api.open-meteo.com/v1/forecast?latitude=" + p.lat.toFixed(2) + "&longitude=" + p.lon.toFixed(2) + "&minutely_15=precipitation,snowfall&forecast_minutely_15=6&timeformat=unixtime").then(function (x) {
            var q = JSON.parse(x).minutely_15, i, out = [];
            for (i = 0; i < q.time.length && i < 8; i++) out.push({ to: q.time[i] * 1000, mm: +q.precipitation[i] || 0, snow: +q.snowfall[i] > 0 });
            sky = out; skyBad = 0;
            look();
        }).catch(function () { skyBad++; });
    }
    /* Each value is what falls in the quarter of an hour before its time. The rain that comes within the hour, or its end. */
    function rain() {
        var now = Date.now(), q = (sky || []).filter(function (x) { return x.to > now; }), first = -1, dry = -1, i, ms, snow, o;
        if (!sys.pref("activityRain") || q.length < 3 || now - skyAt > 40 * MIN) return null;
        for (i = 0; i < q.length; i++) { if (q[i].mm >= 0.1) { if (first < 0) first = i; } else if (first >= 0 && dry < 0) dry = i; }
        if (first < 0) return null;
        ms = q[first].to - 15 * MIN - now;
        snow = q[first].snow;
        o = { id: "rain", kind: "rain", icon: snow ? "snow" : "rain", color: "#64d2ff", bars: q.slice(0, 5).map(function (x) { return x.mm; }) };
        if (ms > 0) {
            if (ms > 60 * MIN) return null;
            o.name = snow ? T("Snow in {n} min", { n: Math.max(1, Math.round(ms / MIN)) }) : T("Rain in {n} min", { n: Math.max(1, Math.round(ms / MIN)) });
        } else {
            if (first > 0 || dry < 0) return null;              // it goes on for the hour: nothing new to tell
            ms = q[dry].to - 15 * MIN - now;
            if (ms <= 0 || ms > 60 * MIN) return null;
            o.name = snow ? T("Snow ends in {n} min", { n: Math.max(1, Math.round(ms / MIN)) }) : T("Rain ends in {n} min", { n: Math.max(1, Math.round(ms / MIN)) });
        }
        o.text = APL.weather.place().name || "";
        return o;
    }

    /* ---------- the machines of the house ---------- */
    var link = null, again = 0, tries = 0, has = {}, listens = "";
    function access() { return global.CleanFrameHA && global.CleanFrameHA.access ? global.CleanFrameHA.access() : null; }
    function hear(ev) {                                          // subscribe_entities: a (added), c (changed), r (removed), short names
        var a = ev && ev.a || {}, c = ev && ev.c || {};
        Object.keys(a).forEach(function (id) { if (ID.test(id)) has[id] = { s: String(a[id].s), a: a[id].a || {}, at: (a[id].lc || 0) * 1000 }; });
        Object.keys(c).forEach(function (id) {
            var p = c[id]["+"] || {}, w = has[id], k;
            if (!w) return;
            if (p.s !== undefined) w.s = String(p.s);
            if (p.lc || p.lu) w.at = (p.lc || p.lu) * 1000;
            for (k in p.a || {}) w.a[k] = p.a[k];
            ((c[id]["-"] || {}).a || []).forEach(function (x) { delete w.a[x]; });
        });
        (ev && ev.r || []).forEach(function (id) { delete has[id]; });
        look();
    }
    function follow() {
        var ids = homes().map(function (x) { return x.id; }), need = ids.length && awake() && access(), key = need ? ids.join() : "";
        if (key === listens) return;
        clearTimeout(again);
        if (link) link.close();
        link = null; listens = key; has = {};
        if (need) connect(ids);
    }
    function connect(ids) {
        var mine = link = APL.liveCard.link(access(), function () {
            if (mine !== link) return;
            tries = 0;
            mine.listen({ type: "subscribe_entities", entity_ids: ids }, hear);
        }, function (why) {
            if (mine !== link) return;
            link = null; has = {};
            look();
            // Refused: asked again rarely, Home Assistant bans who insists
            again = setTimeout(function () { if (listens) connect(ids); }, why === "refused" ? 30 * MIN : [5000, 15000, MIN, 5 * MIN][Math.min(tries++, 3)]);
        });
    }
    /* What an entity says: { end } when it knows, { run: true } while it works, or null */
    function machine(id, w) {
        var now = Date.now(), a = w.a, s = w.s, end = 0, u, m;
        // The time left is what the sensor says, less the minutes since it said it: a machine on pause keeps its time
        function rest(ms) { var since = Math.max(0, now - (w.at || now)); return ms > 0 ? now + ms - (since < 10 * MIN && since < ms ? since : 0) : 0; }
        if (/^(unknown|unavailable|)$/i.test(s)) return null;
        if (/^timer\./.test(id)) end = s === "active" ? Date.parse(a.finishes_at) : 0;
        else if (/^sensor\./.test(id)) {
            u = { s: 1000, min: MIN, h: 3600000 }[a.unit_of_measurement];
            m = /^(\d{1,2}):(\d\d)(?::\d\d)?$/.exec(s);
            if (a.device_class === "timestamp") end = Date.parse(s);
            else if (u) end = rest(parseFloat(s) * u);
            else if (m) end = rest((m[1] * 60 + +m[2]) * MIN);
            else if (isFinite(s) || APL.alertRules.IDLE.test(s)) return null;
            else return { run: true };
        } else return APL.alertRules.IDLE.test(s) ? null : { run: true };
        return end > now && end < now + 24 * 3600000 ? { end: end } : null;
    }
    function machines() {
        return homes().map(function (x) {
            var w = has[x.id], m = w && machine(x.id, w);
            if (!m) return null;
            return { id: "home:" + x.id, kind: "home", icon: /^timer\./.test(x.id) ? "timer" : /vacuum|robot/i.test(x.id) ? "home" : "washer", color: "#30d158", name: x.name, end: m.end || 0,
                     mid: m.end ? left(m.end - Date.now()) : "", text: m.end ? T("{time} left, until {at}", { time: left(m.end - Date.now()), at: at(m.end) }) : T("Running") };
        }).filter(Boolean);
    }

    /* ---------- all of them, the first one in the capsule ---------- */
    function list() {
        var l = matches(), o = sys.pref("activityTimer") ? timer() : null, r = rain();
        if (o && o.end > Date.now()) l.push({ id: "timer", kind: "timer", icon: "timer", color: "#ff9f0a", name: T("Timer"), end: o.end, total: o.total, tick: true, text: T("Until {at}", { at: at(o.end) }) });
        if (o && o.end - Date.now() < MIN && l.length > 1) l.unshift(l.pop());                     // its last minute: first
        if (r) l.push(r);
        return l.concat(machines());
    }

    /* ---------- drawing ---------- */
    var CSS =
        ".act{position:fixed;left:0;right:0;top:52px;height:0;z-index:47;pointer-events:none;display:none;color:#fff}.act.is-there{display:block}" +
        "body.has-cc .act,body.has-alert .act,body.has-fam .act,body.has-settings .act{display:none}" +
        ".act__row{display:flex;justify-content:center;transition:opacity .2s ease,transform .4s cubic-bezier(.3,1.3,.5,1);transform-origin:50% 0}" +
        ".act__pill,.act__dot{height:54px;box-sizing:border-box;border-radius:27px;background:#000;box-shadow:0 0 0 1.5px rgba(255,255,255,.1),0 8px 26px rgba(0,0,0,.35);display:flex;align-items:center;white-space:nowrap}" +
        ".act__pill{padding:0 20px 0 14px;max-width:620px;font-size:24px;line-height:54px;font-weight:600}" +
        ".act__dot{width:54px;margin-left:10px;justify-content:center}" +
        ".act__pill svg,.act__dot svg{display:block;flex:none;color:var(--act-color)}" +
        ".act__pill svg{margin-right:12px}" +
        ".act__pill img,.act__dot img{width:36px;height:36px;object-fit:contain;flex:none;display:block}" +
        ".act__pill.is-match{padding:0 14px}.act__pill b{font-size:27px;font-weight:700;margin:0 12px;min-width:16px;text-align:center}" +
        ".act__pill i{font-style:normal;font-size:21px;color:rgba(235,235,245,.66);margin:0 4px}.act__pill.is-live i{color:#30d158}" +
        ".act__pill.is-timer span{color:var(--act-color)}.act__pill span{overflow:hidden;text-overflow:ellipsis}" +
        ".act__abbr{font-size:20px;font-weight:700;color:rgba(235,235,245,.8)}" +
        ".act__goal{animation:act-goal 1.6s ease 1}@keyframes act-goal{0%{transform:none}20%{transform:scale(1.6)}40%{transform:none}60%{transform:scale(1.35)}100%{transform:none}}" +
        ".act__full{position:absolute;left:50%;top:0;width:860px;margin-left:-430px;min-height:190px;box-sizing:border-box;padding:28px 40px;border-radius:56px;background:#000;box-shadow:0 0 0 1.5px rgba(255,255,255,.1),0 18px 50px rgba(0,0,0,.5);" +
        "display:flex;align-items:center;opacity:0;visibility:hidden;transform:translateY(-14px) scale(.4);transform-origin:50% 0;transition:transform .45s cubic-bezier(.3,1.3,.5,1),opacity .2s ease,visibility 0s linear .45s}" +
        ".act.is-open .act__full{opacity:1;visibility:visible;transform:none;transition-delay:0s}.act.is-open .act__row{opacity:0;transform:scale(1.6)}" +
        ".act__side{flex:1;min-width:0;text-align:center;font-size:25px;line-height:32px;font-weight:600}.act__side>div{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:8px}" +
        ".act__side img{width:92px;height:92px;object-fit:contain;display:block;margin:0 auto}.act__side .act__abbr{font-size:40px;line-height:92px}" +
        ".act__mid{flex:none;width:300px;text-align:center}.act__mid b{display:block;font-size:66px;line-height:74px;font-weight:700}" +
        ".act__mid i{display:block;font-style:normal;font-size:24px;line-height:30px;font-weight:600;color:rgba(235,235,245,.66)}.act__mid i.is-live{color:#30d158}" +
        ".act__mid em{display:block;font-style:normal;font-size:20px;line-height:26px;color:rgba(235,235,245,.6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
        ".act__badge{flex:none;width:112px;height:112px;margin-right:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.1);color:var(--act-color)}" +
        ".act__words{flex:1;min-width:0}.act__name{font-size:36px;line-height:44px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
        ".act__text{font-size:25px;line-height:32px;color:rgba(235,235,245,.66);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
        ".act__big{flex:none;margin-left:24px;font-size:72px;line-height:80px;font-weight:600;color:var(--act-color)}" +
        ".act__bars{flex:none;display:flex;align-items:flex-end;height:104px;margin-left:24px}.act__bars u{display:block;width:30px;margin-left:10px;border-radius:8px;background:var(--act-color);text-decoration:none}" +
        ".reduce-motion .act__row,.reduce-motion .act__full{transition:none}.reduce-motion .act__goal{animation:none}";
    // A few pixels each minute: nothing stays at the same place for the length of a match
    var DRIFT = [[0, 0], [7, 3], [-6, 5], [3, 8], [-9, 2], [10, 6], [-3, 9], [5, 1]];
    var root = null, row, full, items = [], opened = "", openAt = 0, tickAt = 0, drawn = "", drawnFull = "", said = "", scores = {};

    function el(tag, cls, text, parent) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined && text !== null) e.textContent = text;
        if (parent) parent.appendChild(e);
        return e;
    }
    function icon(name, px, parent) { var s = el("div", "", null, parent); s.innerHTML = APL.icon(name, px, 2); return parent.replaceChild(s.firstChild, s); }
    function crest(x, parent) {                                  // the team's badge, or its letters
        if (!x.p) { el("div", "act__abbr", x.b, parent); return; }
        var i = el("img", "", null, parent);
        i.alt = "";
        i.onerror = function () { if (i.parentNode) i.parentNode.replaceChild(el("div", "act__abbr", x.b), i); };
        i.src = x.p;
    }
    function build() {
        if (root) return;
        el("style", "", CSS, document.head);
        root = el("div", "act");
        row = el("div", "act__row", null, root);
        full = el("div", "act__full", null, root);
        document.body.appendChild(root);
    }
    function words(x) { return x.kind === "timer" ? clock(x.end - Date.now()) : x.kind === "home" ? x.mid || x.name : x.name; }
    function pill(x) {
        var p = el("div", "act__pill is-" + x.kind + (x.live ? " is-live" : ""), null, row), g;
        if (x.kind !== "match") {
            p.style.setProperty("--act-color", x.color);
            icon(x.icon, 32, p);
            el("span", "", words(x), p);
            return;
        }
        g = scores[x.id] || [x.h.t, x.a.t];
        crest(x.h, p); el("b", x.h.t !== g[0] ? "act__goal" : "", x.h.t, p);
        el("i", "", x.mid, p);
        el("b", x.a.t !== g[1] ? "act__goal" : "", x.a.t, p); crest(x.a, p);
        scores[x.id] = [x.h.t, x.a.t];
    }
    function dot(x) {
        var d = el("div", "act__dot", null, row);
        if (x.kind === "match") { crest(x.h, d); return; }
        d.style.setProperty("--act-color", x.color);
        icon(x.icon, 30, d);
    }
    function large(x) {
        var m, w, most;
        full.innerHTML = "";
        full.style.setProperty("--act-color", x.color || "#fff");
        if (x.kind === "match") {
            m = el("div", "act__side", null, full); crest(x.h, m); el("div", "", x.h.n, m);
            w = el("div", "act__mid", null, full); el("em", "", x.text, w); el("b", "", x.h.t + " \u2013 " + x.a.t, w); el("i", x.live ? "is-live" : "", x.mid, w);
            m = el("div", "act__side", null, full); crest(x.a, m); el("div", "", x.a.n, m);
            return;
        }
        icon(x.icon, 60, el("div", "act__badge", null, full));
        w = el("div", "act__words", null, full);
        el("div", "act__name", x.name, w);
        if (x.text) el("div", "act__text", x.text, w);
        if (x.kind === "timer") el("div", "act__big", words(x), full);
        if (x.kind === "rain") {
            w = el("div", "act__bars", null, full);
            most = Math.max.apply(null, x.bars.concat(0.8));
            x.bars.forEach(function (v) { var u = el("u", "", null, w); u.style.height = Math.round(6 + 98 * v / most) + "px"; u.style.opacity = v >= 0.1 ? 1 : 0.35; });
        }
    }
    function sign(x) { return JSON.stringify([x.id, x.icon, x.mid, x.name, x.text, x.live, x.h, x.a, x.bars]); }
    function free() {                                            // nothing in front of the Home Screen
        return APL.bubble.room() && !/(^| )(has-|is-editing)/.test(document.body.className) && !(global.CleanFrameHomeApp && global.CleanFrameHomeApp.isOpen());
    }
    function look() {
        clearTimeout(tickAt);
        items = on() && !sys.pref("dnd") ? list() : [];
        abroad();
        var there = items.length > 0 && !document.hidden && free(), x, d, key, seconds;
        if (!there) {
            if (root) root.className = "act";
            opened = "";
            drawn = "";
            if (items.length && !document.hidden) tickAt = setTimeout(look, 15000);
            return;
        }
        build();
        x = items.filter(function (i) { return i.id === opened; })[0];
        if (opened && (!x || Date.now() - openAt > 10000)) { opened = ""; x = null; }
        key = items.slice(0, 2).map(sign).join();
        if (key !== drawn) { drawn = key; row.innerHTML = ""; pill(items[0]); if (items[1]) dot(items[1]); }
        else if (items[0].tick) row.querySelector("span").textContent = words(items[0]);
        if (x) {
            key = sign(x);
            if (key !== drawnFull) { drawnFull = key; large(x); }
            else if (x.tick) full.querySelector(".act__big").textContent = words(x);
        }
        d = DRIFT[Math.floor(Date.now() / MIN) % DRIFT.length];
        root.style.transform = "translate(" + d[0] + "px," + d[1] + "px)";
        root.className = "act is-there" + (x ? " is-open" : "");
        seconds = items[0].tick || (x && x.tick);
        tickAt = setTimeout(look, seconds ? 1000 - Date.now() % 1000 + 20 : x ? 1000 : 15000);
    }

    /* ---------- larger, on the Home Screen only ---------- */
    APL.addHotkey(function (code, e) {
        var K = APL.KEY, i;
        if (code !== K.YELLOW && code !== K.INFO) return false;
        if (!root || !/is-there/.test(root.className) || !free()) return false;
        if (e && e.repeat) return true;
        i = -1;
        items.forEach(function (x, n) { if (x.id === opened) i = n; });
        opened = items[i + 1] ? items[i + 1].id : "";                        // the next one, then small again
        openAt = Date.now();
        look();
        return true;
    });

    /* ---------- over the apps ---------- */
    var refresh = 0, plan = "", pictures = {};
    /* Android: what the capsule shows, each time it changes; nothing when this page is in front. An icon is drawn here once. */
    function abroad() {
        if (!over) return;
        var l = document.hidden && overApps() ? items.slice(0, 2).map(function (x) {
            if (x.kind === "match") return { kind: "match", h: { p: x.h.p, t: x.h.t, b: x.h.b }, a: { p: x.a.p, t: x.a.t, b: x.a.b }, mid: x.mid, live: x.live };
            return { kind: x.kind, icon: picture(x.icon, x.color), color: x.color, text: x.tick ? "" : words(x), end: x.tick ? x.end : 0 };
        }) : [], key = JSON.stringify(l) + (l.length ? Math.floor(Date.now() / (5 * MIN)) : "");       // said again now and then: LiveCapsule.kt forgets a page that has gone
        if (key === said) return;
        said = key;
        over.show(l);
    }
    function picture(name, color) {
        var k = name + color, svg, img;
        if (pictures[k]) return pictures[k];
        pictures[k] = "";
        svg = APL.icon(name, 64, 2).replace(/currentColor/g, color).replace(/<svg(?![^>]*xmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg"');
        img = new Image();
        img.onload = function () {
            var c = el("canvas");
            c.width = c.height = 64;
            try { c.getContext("2d").drawImage(img, 0, 0, 64, 64); pictures[k] = c.toDataURL("image/png"); } catch (e) {}
            look();
        };
        img.src = "data:image/svg+xml," + encodeURIComponent(svg);
        return "";
    }
    /* Samsung: what APL Overlay follows by itself with an app in front ("0": nothing) */
    function overlayExtra() {
        var o = {}, now = Date.now(), t = timer(), p = APL.weather && APL.weather.place && APL.weather.place(), a = homes().length && access(), l;
        if (!on() || !sys.pref("activityOver") || sys.pref("dnd")) return "0";
        if (sys.pref("activityTimer") && t && t.end > now) o.timer = { end: t.end, total: t.total };
        if (sys.pref("activityRain") && p) o.rain = { lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) };
        if (a) { o.home = homes(); o.url = a.url; o.token = a.token; }
        l = kept().filter(function (e) { return e.st === "in" || (e.st === "pre" && e.t < now + 12 * 3600000 && e.t > now - 4 * 3600000); }).slice(0, 8);
        if (l.length) o.match = l.map(function (e) {
            function side(x) { return { p: APL.todayData.sports.logo(x.l, true), b: x.b || x.n.slice(0, 3).toUpperCase(), s: x.s }; }
            return { id: e.i, lg: e.lg, t: e.t, live: e.st === "in", mid: e.st === "in" ? APL.today.matchState(e) : "", h: side(e.h), a: side(e.a) };
        });
        if (!Object.keys(o).length) return "0";
        o.words = { up: T("Time Is Up"), upText: T("The timer of {n} min has finished"), rain: T("Rain in {n} min"), rainEnd: T("Rain ends in {n} min"), snow: T("Snow in {n} min"), snowEnd: T("Snow ends in {n} min"),
                    min: T("{n} min"), hours: T("{h} h {m} min"), live: T("Live"), final: T("Final"), half: T("Half-time"), pens: T("Penalties"), delayed: T("Delayed"), extra: T("Overtime"), q: T("Q{n}"), p: T("P{n}") };
        return JSON.stringify(o);
    }
    function told() {
        clearTimeout(refresh);
        refresh = setTimeout(function () { if (overlay() && !sys.PREVIEW) APL.overlay.refresh(); }, 800);
    }

    /* ---------- once a minute, only while somebody could see it ---------- */
    var beat = 0, S = APL.todayData && APL.todayData.sports;
    function work() {
        clearTimeout(beat);
        follow();
        if (!on() || (document.hidden && !overApps())) { look(); return; }              // this page shows again: visibilitychange
        beat = setTimeout(work, MIN);
        if (!awake()) { look(); return; }
        if (sys.pref("activityMatch") && S && S.any()) S.get().catch(function () {}).then(function () {
            var k = kept().filter(function (e) { return e.st !== "post"; }).map(function (e) { return e.i; }).join();
            look();
            if (k !== plan) { plan = k; if (sys.pref("activityOver")) told(); }       // a match of today: APL Overlay is told before an app opens
        });
        askRain();
        look();
    }
    function soon() { clearTimeout(beat); beat = setTimeout(work, 300); }

    document.addEventListener("visibilitychange", function () { if (!document.hidden) { wind(); said = said && ""; } soon(); look(); });
    APL.bubble.watch(function () { look(); });
    if (global.MutationObserver) new MutationObserver(function () { setTimeout(look, 0); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    KINDS.concat(["dnd", "todayTeams", "weatherPlace"]).forEach(function (k) {
        sys.onPref(k, function () {
            if (k === "weatherPlace") { sky = null; skyAt = 0; }
            if (k === "activityTimer" && !sys.pref(k)) setTimer(0);
            soon(); told(); look();
            if (k !== "activityHome") setTimeout(function () { APL.settings.reload("activities"); }, 0);
        });
    });
    sys.profiles.onChange(function () { soon(); told(); });
    if (APL.account) APL.account.onChange(function () { soon(); told(); });
    setTimeout(function () { wind(); work(); }, 6000);            // the Home Screen first

    /* ---------- Settings > Apps > Live Activities, and the Control Center's timer ---------- */
    function remaining() { var o = timer(); return o && o.end > Date.now() ? left(o.end - Date.now()) : T("Off"); }
    function candidates(states) {
        var out = [];
        states.forEach(function (s) {
            var id = String(s && s.entity_id || ""), a = (s && s.attributes) || {}, name = APL.alertRules.text(a.friendly_name, 80) || id, n = 0;
            if (!ID.test(id)) return;
            if (/^timer\./.test(id)) n = 6;
            else if (/^sensor\./.test(id) && (/^(duration|timestamp)$/.test(a.device_class || "") || /^(s|min|h)$/.test(a.unit_of_measurement || ""))) {
                if (/uptime|boot|last_|update|sun_|_sun|moon|next_(dawn|dusk|noon|midnight|rising|setting)|battery|screen_on/i.test(id)) return;
                n = 3 + (/remain|left|finish|end|rest|left|fin|zeit|tiempo|tempo|czas|s[\u00fcu]re|masa/i.test(id + " " + name) ? 4 : 0);
            }
            if (n) out.push({ id: id, name: name, rank: n });
        });
        out = out.sort(function (a, b) { return b.rank - a.rank || (a.name < b.name ? -1 : 1); }).slice(0, 40);
        return out.concat(APL.homeAlerts.machines(states).filter(function (e) { return ID.test(e.id) && !out.some(function (o) { return o.id === e.id; }); }).slice(0, 30));
    }
    function homeRow() {
        return { type: "dynamic", label: T("Appliances"), desc: T("What is left on the washing machine, the oven, or a timer of Home Assistant. A sensor with the time left or the end time says the most."),
            get: function () { var n = homes().length; return n ? String(n) : T("Off"); },
            load: function () {
                if (!access()) return Promise.reject(new Error(T("Home Assistant is not set up")));
                return APL.homeAlerts.states().then(function (all) {
                    var l = candidates(all), known = {};
                    l.forEach(function (e) { known[e.id] = 1; });
                    l = homes().filter(function (e) { return !known[e.id]; }).concat(l);
                    if (!l.length) throw new Error(T("Home Assistant has nothing of this kind."));
                    return l.map(function (e) {
                        function chosen() { return homes().some(function (x) { return x.id === e.id; }); }
                        return { type: "info", label: e.name, desc: e.id, get: function () { return chosen() ? T("On") : T("Off"); },
                            run: function (done) {
                                var h = homes().filter(function (x) { return x.id !== e.id; });
                                if (!chosen()) { if (h.length >= 6) { APL.toast(T("Six at most.")); return; } h.push({ id: e.id, name: e.name }); }
                                sys.setPref("activityHome", h);
                                done();
                            } };
                    });
                });
            } };
    }
    function rows() {
        var out = [{ type: "toggle", label: T("Match"), key: "activityMatch", desc: S && S.any() ? T("The score of your teams, while they play.") : T("The score of your teams, while they play. Choose them first in Today View.") }];
        if (sys.pref("activityMatch") && S && S.followed().leagues.length) out.push({ type: "toggle", label: T("My Leagues Too"), key: "activityLeagues", desc: T("Every match of the leagues you follow, not only your teams'.") });
        out.push({ type: "toggle", label: T("Timer"), key: "activityTimer", desc: T("A kitchen timer: it is also in the Control Center, and a card says when time is up.") });
        if (sys.pref("activityTimer")) out.push({ type: "pick", label: T("Start the Timer"), options: [[0, T("Off")]].concat(TIMES.map(function (n) { return [n, T("{n} min", { n: n })]; })),
            shown: remaining, get: function () { var o = timer(); return o ? Math.round(o.total / MIN) : 0; }, set: function (v, done) { setTimer(+v); done(); } });
        out.push({ type: "toggle", label: T("Rain Within the Hour"), key: "activityRain", desc: APL.weather && APL.weather.place && APL.weather.place() ? T("Only when rain is about to begin or to stop, in your city.") : T("Only when rain is about to begin or to stop. Choose your city first, in Appearance, Weather.") });
        out.push(homeRow());
        if (over && !over.allowed()) out.push({ type: "action", label: T("Allow Over Other Apps"), icon: "sliders", run: over.ask, desc: T("Also shows the capsule over the app in front, very small, without taking the remote.") });
        else if (over || overlay()) out.push({ type: "toggle", label: T("Show Over Apps"), key: "activityOver", desc: T("Also shows the capsule over the app in front, very small, without taking the remote.") });
        return out;
    }
    function page() {
        return { type: "action", label: T("Live Activities"), icon: "timer", next: true, desc: T("A small capsule at the top of the screen for what goes on: a score, a timer, rain, the washing machine. Silent, and hidden with Do Not Disturb. The yellow button opens it larger on the Home Screen."),
            get: function () { return !supporter() ? T("Supporter") : onCount() ? String(onCount()) : T("Off"); },
            run: function () {
                APL.account.need(T("Live Activities"), function () {
                    APL.settings.push({ label: T("Live Activities"), icon: "timer", id: "activities", children: rows(), load: function () { return Promise.resolve(rows()); } });
                });
            } };
    }
    function ccTile() {
        if (!supporter() || !sys.pref("activityTimer")) return null;
        return { cls: "round", icon: "timer", title: T("Timer"), tint: "#ff9f0a", sub: remaining, on: function () { return !!timer(); },
            select: function () {
                var o = timer(), n = o ? TILE.filter(function (x) { return x > Math.round(o.total / MIN); })[0] || 0 : TILE[1];
                setTimer(n);
                APL.toast(n ? T("Timer: {n} min", { n: n }) : T("Timer off"), true);
            } };
    }

    APL.activities = {
        page: page, ccTile: ccTile, overlayExtra: overlayExtra,
        attach: function (l) { over = l; soon(); },
        list: list, timer: setTimer                                // the tests, and nothing else
    };
})(window);
