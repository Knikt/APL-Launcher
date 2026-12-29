/* ============================================================
   alerts.js: a word from APL TV over the Home Screen (2.0): a program you
   asked to be reminded of, a match of your teams about to start, an
   invitation to watch together, what you left on another screen. OK opens
   APL TV on it.

   Drawn as tvOS draws its own notices: a small panel in the top right
   corner, a picture, two lines, gone by itself.

   APL TV writes them ahead of time (docs/apl-tv-link.md, "alerts"); here,
   one timer waits for the next one. A few a day at most, one at a time,
   none with Do Not Disturb, none for something already over. Settings ›
   Apps › APL TV › Alerts From APL TV turns them off.

     APL.alerts.show({ icon (js/icons.js), title, text, picture, poster (true: a poster), color, open: function, ms })
     APL.alerts.upcoming()   what is planned: [{ id, kind, at, title, text }]

   OK is taken only when the remote was left alone before the notice came:
   nobody opens a program by pressing OK on an app at the wrong moment.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t;
    var SEEN = "apl.alerts", A_DAY = 5, SHOW_MS = 12000, QUIET_MS = 2500;
    var root = null, cur = null, hideTimer = 0, planTimer = 0;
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

    /* ---------- showing one ---------- */
    function el(tag, cls, parent) { var e = document.createElement(tag); e.className = cls; if (parent) parent.appendChild(e); return e; }
    function build() {
        root = el("div", "notice");
        root.setAttribute("aria-live", "polite");
        root._pic = el("div", "notice__pic", root);
        var words = el("div", "notice__words", root);
        root._title = el("div", "notice__title", words);
        root._text = el("div", "notice__text", words);
        root._ok = el("div", "notice__ok", root);
        root._ok.textContent = "OK";
        document.body.appendChild(root);
    }
    function show(o) {
        if (!o || !o.title || sys.pref("dnd")) return false;
        clearTimeout(hideTimer);
        if (!root) build();
        cur = { o: o, at: Date.now(), takes: !!o.open && (!APL.eco || Date.now() - APL.eco.keyAt() > QUIET_MS) };
        root.style.setProperty("--notice", /^#[0-9a-f]{6}$/i.test(o.color || "") ? o.color : "#0a84ff");
        root._pic.innerHTML = APL.icon(o.icon || "bell", 48, 1.9);
        root._pic.className = "notice__pic";
        if (o.picture) {
            var img = new global.Image();
            img.alt = "";
            img.onload = function () {
                if (!cur || cur.o !== o) return;
                root._pic.innerHTML = "";
                root._pic.appendChild(img);
                root._pic.className = "notice__pic is-pic" + (o.poster && img.naturalHeight > img.naturalWidth ? " is-poster" : "");
            };
            img.src = o.picture;
        }
        root._title.textContent = o.title;
        root._text.textContent = o.text || "";
        root._ok.style.display = cur.takes ? "" : "none";
        root.classList.add("is-there");
        void root.offsetWidth;
        root.classList.add("is-open");
        hideTimer = setTimeout(hide, o.ms || SHOW_MS);
        if (APL.sound && APL.sound.tick) APL.sound.tick();
        return true;
    }
    function hide() {
        clearTimeout(hideTimer);
        cur = null;
        if (!root) return;
        root.classList.remove("is-open");
        hideTimer = setTimeout(function () { root.classList.remove("is-there"); }, 400);
    }
    /* OK while it shows opens it; any arrow and the remote is the Home Screen's again */
    if (APL.addHotkey) APL.addHotkey(function (code) {
        if (!cur || !cur.takes || Date.now() - cur.at < 400) return false;
        if (code === APL.KEY.ENTER) { var o = cur.o; hide(); o.open(); return true; }
        cur.takes = false;
        if (root) root._ok.style.display = "none";
        return false;
    });

    /* ---------- APL TV's ---------- */
    var LOOK = { program: ["bell", "#ff9f0a"], match: ["trophy", "#30d158"], party: ["person", "#5e5ce6"], handoff: ["play", "#0a84ff"] };
    function list() {
        if (!APL.eco || !sys.pref("ecoAlerts")) return [];
        return APL.eco.alerts().filter(function (a) { return a && a.id && a.title && LOOK[a.kind] && +a.at > 0 && +a.until > Date.now() && !st.seen[a.id]; })
            .sort(function (a, b) { return a.at - b.at; });
    }
    function present(a) {
        var data = {}, o = a.open || {}, k = ["channel", "title", "match", "party", "resume"].filter(function (x) { return /^[A-Za-z0-9_.:|-]{1,80}$/.test(String(o[x] || "")); })[0];
        if (!k) return false;
        data[k] = String(o[k]);
        data.alert = String(a.id).slice(0, 120);
        var lead = a.kind === "handoff" ? T("Continue From {device}", { device: String(a.from || "").slice(0, 30) }) : a.kind === "party" ? T("Watch Together") :
                   +a.start > Date.now() + 30000 ? T("At {time}", { time: APL.eco.clock(+a.start) }) : T("alert|Now");
        return show({
            icon: LOOK[a.kind][0], color: LOOK[a.kind][1], picture: APL.eco.picture(a.image), poster: a.kind === "handoff",
            title: String(a.title).slice(0, 120), text: [lead, String(a.text || "").slice(0, 80)].filter(Boolean).join(" · "), open: function () { APL.eco.open(data); }
        });
    }
    /* The Home Screen in front and nothing being typed or answered. The screen saver waits for the end of its picture:
       an alert is a word, not a reason to wake a whole room. */
    function fits() {
        if (APL.bubble && APL.bubble.shown && APL.bubble.shown()) return false;            // the bubble (bubble.js) is there: one after the other
        return !document.hidden && global.APL_HOME_UP && !(APL.alert && APL.alert.isOpen && APL.alert.isOpen()) && !(APL.screensaver && APL.screensaver.isActive && APL.screensaver.isActive()) &&
               !(APL.pin && APL.pin.busy && APL.pin.busy()) && !(APL.who && APL.who.isOpen()) && !/(^| )has-(search|profiles)( |$)/.test(document.body.className);
    }
    var backAt = 0;                                  // when an app was last left
    function plan() {
        clearTimeout(planTimer);
        if (document.hidden) return;
        /* What was left on another screen: not on coming out of APL TV, which has just shown it itself */
        var now = Date.now(), away = now - backAt < 10 * 60000, l = list().filter(function (x) { return x.kind !== "handoff" || !away; }), a = l[0];
        if (!a) return;
        if (a.at > now) { planTimer = setTimeout(plan, Math.min(a.at - now + 200, 3600000)); return; }
        if (cur || !fits()) { planTimer = setTimeout(plan, 15000); return; }
        if (count() >= A_DAY || sys.pref("dnd")) return;
        st.seen[a.id] = now;
        if (present(a)) { st.n = count() + 1; st.day = today(); }
        save();
        planTimer = setTimeout(plan, SHOW_MS + 8000);                  // the next one, if there is one, after a while
    }
    if (APL.eco) APL.eco.onChange(plan);
    sys.onPref("ecoAlerts", plan);
    sys.onPref("dnd", plan);
    document.addEventListener("visibilitychange", function () { if (document.hidden) { hide(); clearTimeout(planTimer); } else { backAt = Date.now(); setTimeout(plan, 1500); } });
    setTimeout(plan, 12000);

    APL.alerts = { show: show, hide: hide, plan: plan, upcoming: function () { return list().map(function (a) { return { id: a.id, kind: a.kind, at: a.at, title: a.title, text: a.text }; }); } };
})(window);
