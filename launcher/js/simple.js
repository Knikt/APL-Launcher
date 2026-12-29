/* ============================================================
   simple.js - Simple Mode (2.0): a calm Home Screen for a parent, a
   grandparent or a guest.

   Settings > Home Screen > Simple Mode, for the current profile only: the
   time and the date, large, then the first apps of the Home Screen (4, 8 or
   12, in the household's own order) with their names in big letters, four
   per row. No Top Shelf, nothing that turns by itself, and nothing to break:
   OK held does what OK does, no menu, no moving apps, no app switcher.
   The Control Center opens as usual.

   The way out: up to the gear at the top right (always in sight), then four
   arrows to press in the order the screen shows. Whoever reads the screen
   gets through with any remote, there is no code to forget, and nobody gets
   there by accident. The same question comes before Settings wherever they
   are opened from (Control Center, the overlay on Samsung and LG...).

   launcher.js keeps the list, the focus and the start of the apps: when
   on() is true it hands its apps to pick() and tiles(), and its focus to
   focus() and edge(). The wallpaper goes through its own backdrop, so the
   glass of the Control Center slices the right picture.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, K = APL.KEY;
    var ROW = 4, GATE_MS = 45000;
    /* Never on a simple Home Screen: the ways into settings, and the tools that act on the whole screen */
    var KEEP_OUT = /^(apl\.(settings|samsunghome|today)$|vetrotvapp|xvvl3S1bvH\.|org\.webosbrew\.)|(^|\.)settings$/i;
    var root, page, dateEl, clockEl, weatherEl, grid, gear, gearNav, timer = null, shown = false;
    var fromTile = null;            // on the gear: the app the focus left

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }
    function on() { return !!sys.pref("simpleMode") && !APL.ccOverlay; }
    function count() { var n = sys.pref("simpleApps"); return n === 4 || n === 12 ? n : 8; }

    /* The wallpaper chosen in Appearance > Top Shelf, whatever the Top Shelf shows. The Aerial video only runs with
       it as the Top Shelf's own (screensaver.js): a picture otherwise. */
    function wall() {
        var W = APL.wallpapers, w = W && W.current();
        if (w && w.video && sys.pref("shelfArt") !== "wall") w = W.list().filter(function (x) { return x.id === "pic:dusk"; })[0];
        return w || null;
    }

    function build() {
        if (root) return;
        root = el("section", "simple");
        page = el("div", "simple__page");
        var head = el("div", "simple__head"), line = el("div", "simple__line");
        dateEl = el("span", "simple__date");
        weatherEl = el("span", "simple__weather");
        clockEl = el("div", "simple__clock");
        grid = el("div", "simple__grid");
        gear = el("div", "simple__gear");
        gear.innerHTML = APL.icon("gear", 34, 1.9);
        gear.appendChild(el("span", "", APL.t("Settings")));
        line.appendChild(dateEl);
        line.appendChild(weatherEl);
        head.appendChild(line);
        head.appendChild(clockEl);
        page.appendChild(head);
        page.appendChild(grid);
        page.appendChild(gear);
        root.appendChild(page);
        document.body.appendChild(root);
        gearNav = new APL.Nav({
            onSelect: function () { APL.settings.open(APL.t("Home Screen"), APL.t("Simple Mode")); },
            onEdge: function (dir) { if (dir === "down" || dir === "left") leaveGear(); },
            onBack: leaveGear
        });
    }

    /* On or off, at each drawing of the Home Screen (launcher.js render); true when it has just gone off */
    function show(yes) {
        if (yes) build();
        if (yes === shown) return false;
        shown = yes;
        document.body.classList.toggle("is-simple", yes);
        clearInterval(timer);
        timer = null;
        if (!yes) { leaveGear(); return true; }
        tick();
        timer = setInterval(function () { if (!document.hidden) tick(); }, 10000);
        return false;
    }
    document.addEventListener("visibilitychange", function () { if (shown && !document.hidden) tick(); });

    function tick() {
        var d = new Date(), h = d.getHours(), m = (d.getMinutes() < 10 ? "0" : "") + d.getMinutes(), date = "", w;
        var time = sys.pref("clock24") ? (h < 10 ? "0" : "") + h + ":" + m : ((h % 12) || 12) + ":" + m;
        try { date = d.toLocaleDateString(APL.locale, { weekday: "long", day: "numeric", month: "long" }); } catch (e) {}
        date = date.charAt(0).toUpperCase() + date.slice(1);
        if (clockEl.textContent !== time) clockEl.textContent = time;
        if (dateEl.textContent !== date) dateEl.textContent = date;
        // The weather, when it is on: as weather.js drew it in the clock's pill
        w = document.querySelector(".status__weather");
        w = w && w.style.display !== "none" ? w.innerHTML : "";
        if (weatherEl._html !== w) { weatherEl._html = w; weatherEl.innerHTML = w; }
    }

    /* ---------- the apps ---------- */
    function pick(list) {
        return list.filter(function (a) { return !KEEP_OUT.test(a.id); }).slice(0, count());
    }
    function tiles(list) {
        grid.innerHTML = "";
        root.classList.toggle("is-one-row", list.length <= ROW);
        return list.map(function (a, i) {
            var t = APL.makeTile(a, i < ROW ? 0 : Math.floor(i / ROW));
            grid.appendChild(t);
            return t;
        });
    }
    /* Two rows fit; with twelve apps the page goes up by a row for the last one */
    function focus(i, tile) {
        if (fromTile) { tile.classList.remove("is-focused"); fromTile = tile; }       // the apps drawn again under the gear
        var end = grid.offsetTop + tile.offsetTop + tile.offsetHeight + 74, y = Math.max(0, end - 1046);
        root.classList.toggle("is-down", y > 0);
        page.style.transform = y ? "translateY(" + -y + "px)" : "";
    }
    function edge(dir) {
        if (dir !== "up") return;
        fromTile = APL.topNav().current() || grid;
        fromTile.classList.remove("is-focused");
        gearNav.setTiles([gear]);
        APL.pushNav(gearNav);
    }
    function leaveGear() {
        if (!fromTile) return;
        APL.popNav(gearNav);
        gear.classList.remove("is-focused");
        if (fromTile !== grid) fromTile.classList.add("is-focused");
        fromTile = null;
    }

    /* ---------- before Settings: four arrows, in the order shown ---------- */
    var ARROWS = [K.LEFT, K.UP, K.RIGHT, K.DOWN], TURN = { 37: -90, 38: 0, 39: 90, 40: 180 };
    var gateRoot = null, gateNav = null, gateTimer = null;

    function closeGate() {
        clearTimeout(gateTimer);
        if (!gateRoot) return;
        gateRoot.parentNode.removeChild(gateRoot);
        gateRoot = null;
        APL.popNav(gateNav);
    }
    function gate(then) {
        closeGate();
        var want = [], at = 0, row = el("div", "sgate__row"), box = el("div", "sgate__box"), chips;
        while (want.length < 4) {
            var k = ARROWS[Math.floor(Math.random() * 4)];
            if (k !== want[want.length - 1]) want.push(k);         // never twice in a row: a key held down is not an answer
        }
        gateRoot = el("section", "sgate");
        box.appendChild(el("h2", "sgate__title", APL.t("Open Settings?")));
        box.appendChild(el("p", "sgate__text", APL.t("Simple Mode is on. To open Settings, press these arrows on the remote, one after the other.")));
        chips = want.map(function (code) {
            var c = el("i", "sgate__arrow");
            c.innerHTML = '<svg viewBox="0 0 24 24" width="84" height="84" aria-hidden="true"><path transform="rotate(' + TURN[code] + ' 12 12)" d="M12 5.2 20 17.6a1 1 0 0 1-.9 1.4H4.9a1 1 0 0 1-.9-1.4z" fill="currentColor"/></svg>';
            row.appendChild(c);
            return c;
        });
        box.appendChild(row);
        box.appendChild(el("p", "sgate__back", APL.t("Back: return to the apps")));
        gateRoot.appendChild(box);
        document.body.appendChild(gateRoot);
        function mark() { chips.forEach(function (c, i) { c.classList.toggle("is-done", i < at); c.classList.toggle("is-next", i === at); }); }
        function wait() { clearTimeout(gateTimer); gateTimer = setTimeout(closeGate, GATE_MS); }      // left on the screen by mistake
        gateNav = new APL.Nav({
            onBack: closeGate,
            onKey: function (code) {
                if (ARROWS.indexOf(code) === -1 && code !== K.ENTER && code !== K.MEDIA_PLAY) return false;
                wait();
                if (at >= want.length) return true;
                if (code !== want[at]) {
                    if (APL.sound) APL.sound.edge();
                    if (code === K.ENTER || code === K.MEDIA_PLAY) return true;                  // OK is not an answer, nor a mistake
                    at = 0;
                    mark();
                    row.classList.remove("is-wrong");
                    void row.offsetWidth;
                    row.classList.add("is-wrong");
                    return true;
                }
                if (APL.sound) APL.sound.tick();
                at++;
                mark();
                if (at === want.length) setTimeout(function () { if (gateRoot) { closeGate(); then(); } }, 260);
                return true;
            }
        });
        mark();
        wait();
        APL.pushNav(gateNav);
    }

    /* Settings, from anywhere */
    var openSettings = APL.settings.open;
    APL.settings.open = function (section, sub) {
        if (!on() || APL.settings.isOpen()) { openSettings(section, sub); return; }
        gate(function () { openSettings(section, sub); });
    };
    /* Two quick presses on Home are the Home Screen here, not the open apps as cards */
    if (APL.switcher) {
        var openSwitcher = APL.switcher.open;
        APL.switcher.open = function () { return on() ? Promise.resolve(APL.goHome()) : openSwitcher(); };
    }

    /* ---------- turned on or off in Settings ---------- */
    function chosen(yes) {
        if (!yes) return;
        APL.alert({
            title: APL.t("Simple Mode Is On"),
            message: APL.t("To leave it: on the Home Screen, press ▲ up to the gear at the top right, then the arrows the screen shows. Simple Mode is turned off on this page."),
            buttons: [{ label: APL.t("See the Home Screen"), run: function () { APL.settings.close(); APL.goHome(); } }, { label: APL.t("Stay in Settings") }]
        });
    }
    sys.onPref("clock24", function () { if (shown) tick(); });
    ["simpleMode", "simpleApps"].forEach(function (k) {
        sys.onPref(k, function () { if (APL.allApps && APL.allApps().length) APL.reloadApps(); });
    });

    APL.simple = { on: on, wall: wall, show: show, pick: pick, tiles: tiles, focus: focus, edge: edge, chosen: chosen };
})(window);
