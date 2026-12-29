/* ============================================================
   whoswatching.js: "Who's Watching?": the household's avatars, in full
   screen, as on Apple TV and Netflix.

   Off unless chosen (Settings › Users and Accounts, or the question asked
   once when a second profile is made). Shown when the launcher starts and
   when the screen wakes, after 30 minutes, 1 hour or 4 hours away: never
   between two apps, never after a short standby.
   OK chooses. Back, or nobody for a while, keeps the last profile, unless a
   PIN protects it (pin.js): the screen then waits for someone.

   What "away" is: the launcher keeps the time it was last in front, and what
   came over it: nothing, an app or an input it opened, or something it knows
   nothing of (a button of the remote, or the screen going off). With nothing
   over it, the time away is the screen's sleep. Otherwise only a real sleep
   counts: the page's own clock stops with the screen's processor while the
   date goes on, APL Overlay and Android tell it, a television that started
   again meanwhile was off. A film is no absence, so without such a sign five
   hours are needed.
   ES5: the screens' browsers are old.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, P = sys.profiles, pin = APL.pin;
    var AWAY = "apl.away", MIN = 60000;
    var LONG = 5 * 60 * MIN;            // away this long: a new visit, whatever was in front
    var ANSWER_MS = 45000;              // nobody answers: the last profile
    var TICK_MS = 60000, SLEEP_GAP = 3 * MIN;
    var s = null, wait = 0, tick = 0, started = false;
    var last = null;                    // { at: date, page: the page's clock, over: "" | "app" | "?" }
    var asked = -Infinity;              // when it was last answered, on the page's clock

    function page() { return global.performance && performance.now ? performance.now() : Date.now(); }
    function delay() { return (+sys.pref("whoWatching") || 0) * MIN; }
    function on() { return delay() > 0 && P.list().length > 1; }
    function save() { try { global.localStorage.setItem(AWAY, JSON.stringify({ at: last.at, over: last.over })); } catch (e) {} }
    /* Still here (over: something comes in front of it) */
    function here(over) {
        last = { at: Date.now(), page: page(), over: !over ? "" : page() - pin.openedAt() < 15000 ? "app" : "?" };
        if (on()) save();
    }

    /* How long nobody was there, in milliseconds, from what is known of the time since the last sign of life.
       fresh: the page has just been loaded, its clock says nothing of before. */
    function away(from, fresh) {
        var gone = Date.now() - from.at, slept = 0;
        if (gone < 0) return 0;                                        // the clock was set back meanwhile
        if (!from.over) return gone;
        if (!fresh) slept = gone - (page() - from.page);
        if (APL.platform && APL.platform.sleptMs) slept = Math.max(slept, APL.platform.sleptMs(from.at));      // Android
        else if (fresh && from.over === "?" && !APL.platform) return gone;     // Samsung closes the launcher for want of memory under an app it opened, rarely
        return slept > MIN ? Math.min(gone, slept) : gone >= LONG ? gone : 0;
    }

    /* ---------- the screen ---------- */
    function el(tag, cls) { var e = document.createElement(tag); e.className = cls; return e; }
    /* o: { atOnce, back(): instead of keeping the last profile (screentime.js), then(): once it is closed } */
    function open(o) {
        if (s) return;
        o = o || {};
        var list = P.list(), cur = P.current(), at = 0, tiles = [];
        var title = el("h1", "who__title"), row = el("div", "who__row" + (list.length > 12 ? " who__row--many who__row--crowd" : list.length > 5 ? " who__row--many" : ""));
        title.textContent = APL.t("Who's Watching?");
        list.forEach(function (p, i) {
            var t = el("div", "who__item"), av = el("span", "who__avatar"), name = el("span", "who__name");
            APL.profilesUI.paint(av, p);
            name.textContent = p.name;
            if (pin.has(p.id)) name.insertAdjacentHTML("afterbegin", APL.icon("lock", 26, 2));
            t.appendChild(av); t.appendChild(name);
            t._profile = p;
            if (p.id === cur.id) at = i;
            row.appendChild(t); tiles.push(t);
        });
        function close() {
            clearTimeout(wait);
            if (!s) return;
            asked = page();
            var was = s;
            s = null;
            here(false);
            was.close();
            if (o.then) o.then();
        }
        function choose(p, t) {
            function go() {
                if (t) t.classList.add("is-chosen");
                if (p.id !== P.current().id) P.switchTo(p.id);
                APL.toast(APL.t("Hello, {name}!", { name: p.name }), true);
                close();
            }
            if (!pin.profile(p, go, true)) go();
        }
        /* Nobody answers. The last profile, or if a PIN protects it, still here: the screen saver comes over it. */
        function alive() {
            clearTimeout(wait);
            if (o.back) return;
            wait = setTimeout(function () {
                if (pin.has(P.current().id)) return;
                if (APL.topNav() !== s.nav) { alive(); return; }        // someone is typing a PIN
                close();
            }, ANSWER_MS);
        }
        s = pin.screen("fam--who", {
            onFocus: function () { alive(); },
            onSelect: function (i, t) { alive(); choose(t._profile, t); },
            onBack: function () {
                if (o.back) { close(); o.back(); return; }
                if (!pin.has(P.current().id)) { close(); return; }
                if (APL.sound) APL.sound.edge();
                s.nav.focus(at);
            }
        }, true, o.atOnce);
        s.node.appendChild(title); s.node.appendChild(row);
        s.nav.setTiles(tiles);
        s.nav.focus(at);
        void s.node.offsetWidth;
        s.node.classList.add("is-in");               // the avatars rise into place, once
        alive();
    }

    /* ---------- when ---------- */
    /* The launcher in front again, or just started. wanted: opened for something (Settings, an app): that first,
       unless the last profile is protected. */
    function check(from, fresh, wanted) {
        if (s || !on() || !from) return false;
        if (away(from, fresh) < delay() || (wanted && !pin.has(P.current().id))) return false;
        open({ atOnce: true, then: function () { if (APL.screenTime) APL.screenTime.check(); } });
        return true;
    }
    function reloaded() {
        try {
            var n = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
            return n ? n.type === "reload" : performance.navigation.type === 1;
        } catch (e) { return false; }
    }
    /* Called by launcher.js once the Home Screen is drawn, under the start-up picture */
    function start(action) {
        if (started || APL.ccOverlay) return;
        started = true;
        var from = null, again = reloaded();
        try { from = JSON.parse(global.localStorage.getItem(AWAY) || "null"); } catch (e) {}
        /* A screen cut at the wall starts in 1970: it was off. So was it when nothing says when it was last on, or
           when APL Boot brings the launcher after a full start ("boot"). */
        if (!from || !(+from.at > 0) || !pin.clockSet() || action === "boot") from = { at: Date.now() - Math.max(LONG, delay()), over: "" };
        var wanted = !!action && action !== "boot";
        if (document.hidden) {
            /* Loaded behind an input or an app at power-on: asked if the launcher shows within two minutes, later only
               when a PIN protects the last profile (somebody has been watching something else since) */
            var t0 = page();
            document.addEventListener("visibilitychange", function once() {
                if (document.hidden) return;
                document.removeEventListener("visibilitychange", once);
                if (!again && (page() - t0 < 2 * MIN || pin.has(P.current().id))) check(from, true, false);
                watch();
            });
            return;
        }
        if (!again && !check(from, true, wanted) && !wanted) restarted(from);
        watch();
    }
    /* LG: only its service knows whether the TV started again while the launcher was away */
    function restarted(from) {
        var pf = APL.platform;
        if (!on() || !from.over || sys.platform !== "webos" || Date.now() - from.at < delay()) return;
        pf.service("time", { action: "uptime" }).then(function (r) {
            if (r && r.sec > 0 && Date.now() - r.sec * 1000 > from.at + MIN && !document.hidden && APL.topNav() && !pin.busy()) check({ at: from.at, over: "" }, true, false);
        }, function () {});
    }
    /* APL Overlay saw the screen sleep for so many seconds, told once with the launcher's next opening (overlay.js) */
    function slept(sec) {
        if (s || !on() || sec * 1000 < delay() || page() - asked < 2 * MIN) return;
        check({ at: Date.now() - sec * 1000, over: "" }, true, false);
    }
    /* Then: a minute's tick while the launcher is in front, and what the page is told when it is covered or shown.
       A sleep with the launcher in front stops the timers: a gap of minutes between two ticks is a wake. */
    function watch() {
        here(false);
        document.addEventListener("visibilitychange", function () {
            if (document.hidden) { here(true); beat(); return; }
            var from = last;
            here(false);
            check(from, false, false);
            beat();
        });
        sys.onPref("whoWatching", function () { here(false); beat(); });
        P.onChange(beat);
        beat();
    }
    function beat() {
        var want = on() && !document.hidden;
        if (!want) { clearInterval(tick); tick = 0; return; }
        if (tick) return;
        tick = setInterval(function () {
            if (document.hidden) return;
            var from = last, slept = Date.now() - from.at > SLEEP_GAP;
            here(false);
            if (slept) check(from, false, false);
        }, TICK_MS);
    }

    /* A second profile was just made: offered once, never again */
    function offer() {
        if (sys.pref("whoOffered") || delay() || P.list().length < 2) return;
        sys.setPref("whoOffered", true);
        APL.alert({
            title: APL.t("Turn On Who's Watching?"),
            message: APL.t("The screen asks who is watching when it comes on after 30 minutes away, so that everyone finds their own Home Screen. You can change this in Settings › Users and Accounts."),
            buttons: [{ label: APL.t("Turn On"), run: function () { sys.setPref("whoWatching", 30); } }, { label: APL.t("Not Now") }]
        });
    }

    APL.who = { open: open, isOpen: function () { return !!s; }, start: start, slept: slept, offer: offer, DEFAULT: 30 };
})(window);
