/* ============================================================
   alerts.js: a word from APL TV (2.0): a program you asked to be reminded
   of, a match of your teams about to start, an invitation to watch
   together, what you left on another screen. OK opens APL TV on it.

   Drawn by the launcher's bubble (bubble.js, level 2): the card tvOS shows
   in the top right corner, gone by itself.

   APL TV writes them ahead of time (docs/apl-tv-link.md, "alerts"); here,
   one timer waits for the next one. A few a day at most, one at a time,
   none with Do Not Disturb, none for something already over. Settings ›
   Apps › APL TV › Alerts From APL TV turns them off.

     APL.alerts.show({ icon (js/icons.js), title, text, picture, fit (true: a logo, whole), color, open: function, ms })
     APL.alerts.upcoming()   what is planned: [{ id, kind, at, title, text }]

   OK is taken only when the remote was left alone before the card came:
   nobody opens a program by pressing OK on an app at the wrong moment.

   With another app in front, somebody else shows the same card, without OK:
     Samsung   APL Overlay (overlay/TvAlerts.cs), given the plan by overlayExtra() (overlay.js)
     LG        the launcher's service (webos/service/tvalerts.js), as a notification of the TV
     Android   this page, which goes on behind the app: the card is drawn by Island.kt (android.js)
   Never over APL TV itself, which says its own. What was said there is not said again here.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t;
    var SEEN = "apl.alerts", KEY = "apltv", A_DAY = 5, SHOW_MS = 12000, OVER_MS = 9000, QUIET_MS = 2500, AHEAD = 12 * 3600000;
    var cur = null, planTimer = 0, carrier = null, given = "";
    var st = {};
    try { st = JSON.parse(global.localStorage.getItem(SEEN) || "null") || {}; } catch (e) {}
    st.seen = st.seen || {};
    function save() {
        // what was shown is forgotten after three days
        Object.keys(st.seen).forEach(function (k) { if (Date.now() - st.seen[k] > 3 * 86400000) delete st.seen[k]; });
        try { global.localStorage.setItem(SEEN, JSON.stringify(st)); } catch (e) {}
    }
    function today() { return new Date().toDateString(); }
    function count() { return st.day === today() ? st.n || 0 : 0; }
    function said(id) { if (st.seen[id]) return; st.seen[id] = Date.now(); st.n = count() + 1; st.day = today(); }

    /* ---------- showing one ---------- */
    function card(o, ms) {
        return { level: 2, key: KEY, ms: ms, color: o.color || "#0a84ff", icon: o.icon || "bell", title: String(o.title), text: o.text || "", picture: o.picture || "", fit: !!o.fit };
    }
    function there() { return !!(cur && APL.bubble && APL.bubble.shown() === KEY); }
    function show(o) {
        if (!o || !o.title || !APL.bubble) return false;
        var c = card(o, o.ms || SHOW_MS), takes = !!o.open && (!APL.eco || Date.now() - APL.eco.keyAt() > QUIET_MS);
        c.ok = takes;
        if (!APL.bubble.show(c)) return false;
        cur = { o: o, card: c, at: Date.now(), takes: takes };
        if (APL.sound && APL.sound.tick) APL.sound.tick();
        return true;
    }
    function hide() { cur = null; if (APL.bubble) APL.bubble.hide(KEY); }
    /* OK while it shows opens it; any arrow and the remote is the Home Screen's again */
    if (APL.addHotkey) APL.addHotkey(function (code) {
        if (!there() || !cur.takes || Date.now() - cur.at < 400) return false;
        if (code === APL.KEY.ENTER) { var o = cur.o; hide(); o.open(); return true; }
        cur.takes = cur.card.ok = false;
        APL.bubble.update(cur.card);
        return false;
    });

    /* ---------- APL TV's ---------- */
    var LOOK = { program: ["bell", "#ff9f0a"], match: ["trophy", "#30d158"], party: ["person", "#5e5ce6"], handoff: ["play", "#0a84ff"] };
    function list() {
        if (!APL.eco || !sys.pref("ecoAlerts")) return [];
        return APL.eco.alerts().filter(function (a) { return a && a.id && a.title && LOOK[a.kind] && +a.at > 0 && +a.until > Date.now() && !st.seen[a.id]; })
            .sort(function (a, b) { return a.at - b.at; });
    }
    /* Its look and its words, as they are at that moment ("At 20:45", or "Now") */
    function words(a, at) {
        var lead = a.kind === "handoff" ? T("Continue From {device}", { device: String(a.from || "").slice(0, 30) }) : a.kind === "party" ? T("Watch Together") :
                   +a.start > at + 30000 ? T("At {time}", { time: APL.eco.clock(+a.start) }) : T("alert|Now");
        return { icon: LOOK[a.kind][0], color: LOOK[a.kind][1], picture: APL.eco.picture(a.image), fit: a.kind !== "handoff",
                 title: String(a.title).slice(0, 120), text: [lead, String(a.text || "").slice(0, 80)].filter(Boolean).join(" · ") };
    }
    function present(a) {
        var data = {}, o = a.open || {}, w, k = ["channel", "title", "match", "party", "resume"].filter(function (x) { return /^[A-Za-z0-9_.:|-]{1,80}$/.test(String(o[x] || "")); })[0];
        if (!k) return false;
        data[k] = String(o[k]);
        data.alert = String(a.id).slice(0, 120);
        w = words(a, Date.now());
        w.open = function () { APL.eco.open(data); };
        return show(w);
    }
    /* The Home Screen in front and nothing being typed or answered. The screen saver waits for the end of its picture:
       an alert is a word, not a reason to wake a whole room. */
    function fits() {
        var other = APL.bubble && APL.bubble.shown();
        if (other && other !== "music") return false;                                      // another alert is there: one after the other
        return !document.hidden && global.APL_HOME_UP && !(APL.alert && APL.alert.isOpen && APL.alert.isOpen()) && !(APL.screensaver && APL.screensaver.isActive && APL.screensaver.isActive()) &&
               !(APL.pin && APL.pin.busy && APL.pin.busy()) && !(APL.who && APL.who.isOpen()) && !(APL.screenOff && APL.screenOff.isOff && APL.screenOff.isOff()) && !/(^| )has-(search|profiles)( |$)/.test(document.body.className);
    }

    /* ---------- with another app in front ---------- */
    /* The plan of the next hours, worded, or null: nothing to say there. What was left on another screen is for the
       Home Screen only: it is no reason to cover a movie. */
    function abroad() {
        if (!APL.eco || !APL.eco.on() || sys.pref("dnd")) return null;
        var left = A_DAY - count(), items = left < 1 ? [] : list().filter(function (a) { return a.kind !== "handoff" && +a.at < Date.now() + AHEAD; }).slice(0, 8).map(function (a) {
            var w = words(a, Math.max(+a.at, Date.now()));
            return { id: String(a.id).slice(0, 120), at: +a.at, until: +a.until, icon: w.icon, color: w.color, title: w.title, text: w.text };
        });
        return items.length ? { left: left, items: items } : null;
    }
    /* Told ahead, as soon as the plan changes: this page is stopped once an app is in front (Samsung, LG) */
    function give() {
        if (!carrier || !carrier.tell || document.hidden) return;
        var p = abroad(), text = p ? JSON.stringify(p) : "";
        if (text === given) return;
        given = text;
        carrier.tell(p);
    }
    /* Back here: what was said over the app is not said again */
    function back() {
        var had = given;
        if (!had || !carrier || !carrier.told) return Promise.resolve();
        return carrier.told().then(function (ids) { (ids || []).slice(0, 20).forEach(function (id) { if (had.indexOf(JSON.stringify(id)) >= 0) said(id); }); save(); }, function () {});
    }
    /* Android: this page goes on behind the app, and Island.kt draws over it */
    function behind() { return !!(carrier && carrier.over && carrier.allowed() && abroad()); }
    var asking = false;
    function over(a) {
        asking = true;
        APL.eco.refresh(true).then(function (l) {
            asking = false;
            if (!document.hidden) return;                              // back here meanwhile: shown here
            if (l && l.front) st.seen[a.id] = Date.now();              // APL TV itself is in front: it says its own
            else { said(a.id); carrier.over(card(words(a, Date.now()), OVER_MS)); }
            save();
            clearTimeout(planTimer);
            planTimer = setTimeout(plan, SHOW_MS + 8000);
        });
    }

    var backAt = 0;                                  // when an app was last left
    function plan() {
        clearTimeout(planTimer);
        give();
        var hidden = document.hidden;
        if (hidden && !behind()) return;
        /* What was left on another screen: not on coming out of APL TV, which has just shown it itself */
        var now = Date.now(), away = hidden || now - backAt < 10 * 60000, l = list().filter(function (x) { return x.kind !== "handoff" || !away; }), a = l[0];
        if (!a) return;
        if (a.at > now) { planTimer = setTimeout(plan, Math.min(a.at - now + 200, 3600000)); return; }
        if (count() >= A_DAY || sys.pref("dnd")) return;
        if (hidden) { if (!asking) over(a); return; }
        if (!fits()) { planTimer = setTimeout(plan, 15000); return; }
        if (present(a)) said(a.id); else st.seen[a.id] = now;
        save();
        planTimer = setTimeout(plan, SHOW_MS + 8000);                  // the next one, if there is one, after a while
    }
    if (APL.eco) APL.eco.onChange(plan);
    sys.onPref("ecoAlerts", plan);
    sys.onPref("dnd", plan);
    document.addEventListener("visibilitychange", function () {
        cur = null;                                                    // (bubble.js takes its card away itself)
        clearTimeout(planTimer);
        if (document.hidden) { if (carrier && carrier.away) carrier.away(); planTimer = setTimeout(plan, 4000); return; }      // the app opens first
        backAt = Date.now();
        back().then(function () { clearTimeout(planTimer); planTimer = setTimeout(plan, 1500); });
    });
    setTimeout(plan, 12000);

    /* ---------- who carries them over the apps ---------- */
    /* LG: the service keeps quiet as long as this page holds the subscription. Its answer says what it told since. */
    function lg(P) {
        var sub = null;
        function away() { P.endSub(sub); sub = null; }
        return {
            tell: function (p) {
                away();
                if (p) sub = P.luna("luna://com.knikt.apllauncher.service/tvAlerts", { subscribe: true, plan: p }, function () {});
                else P.service("tvAlerts", { plan: null }).catch(function () {});
            },
            away: away,
            told: function () { given = ""; return P.service("tvAlerts", {}).then(function (m) { return m.told; }); }        // then the plan is given again, and the subscription with it
        };
    }
    var P = APL.platform;
    if (P && P.name === "webos") carrier = lg(P);
    else if (!P && !global.APLAndroid && !sys.PREVIEW) carrier = {
        tell: function () { if (APL.overlay) APL.overlay.refresh(); },
        told: function () { return sys.exec("head -c 4000 /tmp/apl-tv-told 2>/dev/null; true").then(function (r) { return String(r && r.output || "").split("\n").filter(Boolean); }); }
    };

    APL.alerts = {
        show: show, hide: hide, plan: plan,
        /* android.js: { over(card), allowed(): may it draw over the apps? } */
        attach: function (c) { carrier = c; },
        /* overlay.js: what APL Overlay is given; "0": nothing; "": it is not told of this at all (no APL TV that knows the link) */
        overlayExtra: function () { var p = abroad(); return p ? JSON.stringify(p) : APL.eco && APL.eco.on() ? "0" : ""; },
        upcoming: function () { return list().map(function (a) { return { id: a.id, kind: a.kind, at: a.at, title: a.title, text: a.text }; }); }
    };
})(window);
