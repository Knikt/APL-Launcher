/* ============================================================
   alerts.js: a word from APL TV over the Home Screen (2.0): a program you
   asked to be reminded of, a match of your teams about to start, an
   invitation to watch together. OK opens APL TV on it.

   APL TV writes them ahead of time (docs/apl-tv-link.md, "alerts"); here,
   one timer waits for the next one. A few a day at most, one at a time,
   none with Do Not Disturb, none for something already over. Settings ›
   Apps › APL TV › Alerts From APL TV turns them off.

     APL.alerts.show({ key, icon (js/icons.js), title, text, eyebrow, picture, color, open: function, ms })
     APL.alerts.upcoming()   what is planned: [{ id, kind, at, title, text }]

   The bubble is bubble.js's when it is there (APL.bubble.show), else the
   same pill drawn here. OK is taken only when the remote was left alone
   before the bubble came: nobody opens a program by pressing OK on an app
   at the wrong moment.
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
        root = el("div", "alertpill");
        root.setAttribute("aria-live", "polite");
        root._pic = el("div", "alertpill__pic", root);
        var words = el("div", "alertpill__words", root);
        root._over = el("div", "alertpill__over", words);
        root._title = el("div", "alertpill__title", words);
        root._text = el("div", "alertpill__text", words);
        root._ok = el("div", "alertpill__ok", root);
        document.body.appendChild(root);
    }
    function show(o) {
        if (!o || !o.title || sys.pref("dnd")) return false;
        hide();
        var ms = o.ms || SHOW_MS, now = Date.now(), quiet = !APL.eco || now - APL.eco.keyAt() > QUIET_MS;
        cur = { o: o, at: now, takes: !!o.open && quiet };
        var text = [o.text || "", cur.takes ? T("OK to open") : ""].filter(Boolean).join(" · ");
        if (APL.bubble && APL.bubble.show) {
            APL.bubble.show({ key: "alert:" + (o.key || o.title), level: 2, ms: ms, color: o.color || "#0a84ff", eyebrow: o.eyebrow || "", title: o.title, text: text, picture: o.picture || "", icon: o.icon || "bell" });
        } else {
            if (!root) build();
            root.style.setProperty("--alert", /^#[0-9a-f]{6}$/i.test(o.color || "") ? o.color : "#0a84ff");
            root._pic.innerHTML = APL.icon(o.icon || "bell", 62, 1.8);
            root._pic.classList.remove("is-pic");
            if (o.picture) {
                var img = new global.Image();
                img.alt = "";
                img.onload = function () { if (cur && cur.o === o) { root._pic.innerHTML = ""; root._pic.appendChild(img); root._pic.classList.add("is-pic"); } };
                img.src = o.picture;
            }
            root._over.textContent = o.eyebrow || "";
            root._title.textContent = o.title;
            root._text.textContent = o.text || "";
            root._ok.textContent = cur.takes ? "OK" : "";
            root._ok.style.display = cur.takes ? "" : "none";
            root.classList.add("is-there");
            void root.offsetWidth;
            root.classList.add("is-open");
        }
        clearTimeout(hideTimer);
        hideTimer = setTimeout(hide, ms);
        if (APL.sound && APL.sound.tick) APL.sound.tick();
        return true;
    }
    function hide() {
        var was = cur;
        clearTimeout(hideTimer);
        cur = null;
        if (was && APL.bubble && APL.bubble.hide) APL.bubble.hide("alert:" + (was.o.key || was.o.title));
        if (!root) return;
        root.classList.remove("is-open");
        setTimeout(function () { if (!cur && root) root.classList.remove("is-there"); }, 350);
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
    var LOOK = { program: ["bell", "#ff9f0a"], match: ["trophy", "#30d158"], party: ["person", "#5e5ce6"] };
    function list() {
        if (!APL.eco || !sys.pref("ecoAlerts")) return [];
        return APL.eco.alerts().filter(function (a) { return a && a.id && a.title && LOOK[a.kind] && +a.at > 0 && +a.until > Date.now() && !st.seen[a.id]; })
            .sort(function (a, b) { return a.at - b.at; });
    }
    function present(a) {
        var data = {}, o = a.open || {}, k = ["channel", "title", "match", "party"].filter(function (x) { return /^[A-Za-z0-9_.:|-]{1,80}$/.test(String(o[x] || "")); })[0];
        if (!k) return false;
        data[k] = String(o[k]);
        data.alert = String(a.id).slice(0, 120);
        return show({
            key: String(a.id), icon: LOOK[a.kind][0], color: LOOK[a.kind][1], picture: APL.eco.picture(a.image),
            eyebrow: a.kind === "party" ? T("Watch Together") : +a.start > Date.now() + 30000 ? T("At {time}", { time: APL.eco.clock(+a.start) }) : T("alert|Now"),
            title: String(a.title).slice(0, 120), text: String(a.text || "").slice(0, 80), open: function () { APL.eco.open(data); }
        });
    }
    /* The Home Screen in front and nothing being typed or answered. The screen saver waits for the end of its picture:
       an alert is a word, not a reason to wake a whole room. */
    function fits() {
        return !document.hidden && global.APL_HOME_UP && !(APL.alert && APL.alert.isOpen && APL.alert.isOpen()) && !(APL.screensaver && APL.screensaver.isActive && APL.screensaver.isActive()) &&
               !(APL.pin && APL.pin.busy && APL.pin.busy()) && !(APL.who && APL.who.isOpen()) && !/(^| )has-(search|profiles)( |$)/.test(document.body.className);
    }
    function plan() {
        clearTimeout(planTimer);
        if (document.hidden) return;
        var l = list(), now = Date.now(), a = l[0];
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
    document.addEventListener("visibilitychange", function () { if (document.hidden) { hide(); clearTimeout(planTimer); } else setTimeout(plan, 1500); });
    setTimeout(plan, 12000);

    APL.alerts = { show: show, hide: hide, plan: plan, upcoming: function () { return list().map(function (a) { return { id: a.id, kind: a.kind, at: a.at, title: a.title, text: a.text }; }); } };
})(window);
