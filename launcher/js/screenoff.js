/* ============================================================
   screenoff.js: the picture off, the sound on (2.0).

   For music, a podcast or the radio of an app left open: the panel goes
   dark, nothing stops, and any button brings the picture back. That first
   press does nothing else: the launcher never gets it (heard before every
   other listener, below).

   Three ways, one per kind of screen:
     Samsung  Samsung's own Picture Off, a state of its display service
              (deviced, "lcdoff"), asked as root through Vetro. Without Vetro
              or when it is refused, APL Overlay tries its own way
              (overlay/ScreenOff.cs).
     LG       the TV's power service, through the remote-control API the
              launcher already uses (no root needed): P.screenOff.
     Android  no common order exists: a black page over the launcher, a
              black window over the other apps (Curtain.kt). An OLED panel
              turns its pixels off under it.

   The way back never rests on one thing: the TV itself wakes its panel at
   a press, the launcher asks for it too at the first key it hears, a check
   every few seconds sees that the picture is back, and after 12 hours it
   comes back on its own.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    /* Fixed text, nothing from outside in it. Samsung's service answers "i 0" when it takes the order (tried on a
       Q80A with Vetro's own "Turn off screen", which sends the same line); memory/pm/state: 1 on, 2 dimmed,
       3 picture off, 4 and 5 standby. */
    var ORDER = "busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display org.tizen.system.deviced.display ChangeState s ";
    var STATE = "vconftool get memory/pm/state 2>/dev/null";
    var NOTICE_MS = 1500, WATCH_MS = 10000, LIMIT_MS = 12 * 3600 * 1000, LATE_MS = 600;

    var off = false, busy = false, mode = "", watch = 0, limit = 0, late = 0, endSub = null, curtain = null, held = 0, heldAt = 0;

    function P() { return APL.platform || null; }

    /* ---------- dark ---------- */
    function start() {
        if (off || busy) return;
        busy = true;
        /* The Control Center over an app (LG, Android) is a page of its own: closed first, it would be gone before the
           order leaves. No notice there: it would stay on the app. */
        if (APL.ccOverlay || (P() && P().overApps)) {
            turnOff().then(function () { busy = false; APL.controlCenter.close(); },
                           function (e) { busy = false; if (APL.toast) APL.toast((e && e.message) || refused().message); });
            return;
        }
        if (APL.controlCenter && APL.controlCenter.isOpen()) APL.controlCenter.close();
        if (APL.screensaver && APL.screensaver.isActive()) APL.screensaver.stop();
        // Said before the dark: which button brings the picture back is no longer readable after it
        if (APL.toast) APL.toast(APL.t("The picture goes off, the sound stays. Any button brings it back."));
        setTimeout(function () {
            turnOff().then(function (how) { busy = false; if (how) gone(how); }, function (e) {
                busy = false;
                if (APL.toast) APL.toast((e && e.message) || refused().message);
            });
        }, NOTICE_MS);
    }

    /* Resolves with the way it was done, or "" when something else looks after it (APL Overlay, Android's window) */
    function turnOff() {
        var p = P();
        if (sys.PREVIEW) return Promise.resolve("curtain");
        if (p && p.screenOff) return p.screenOff(true);
        if (p) return Promise.resolve("curtain");
        return samsungOff();
    }
    function refused() { return new Error(APL.t("This screen refused to turn its picture off.")); }
    function samsungOff() {
        return sys.vetroAlive().then(function (alive) {
            if (!alive) return byOverlay();
            // One second later the state says whether the picture really went; any other answer is put back at once
            return sys.exec(ORDER + "lcdoff 2>&1; sleep 1; " + STATE).then(function (r) {
                var out = String((r && r.output) || ""), state = (/memory\/pm\/state, value = (\d+)/.exec(out) || [])[1];
                if (/^\s*i 0\s*$/m.test(out) && (state === undefined || state === "3")) {
                    APL.overlay.ask("screen_watch");       // its own watch goes on when the launcher is behind an app
                    return "panel";
                }
                sys.exec(ORDER + "lcdon >/dev/null 2>&1; true").catch(function () {});
                return byOverlay();
            }, byOverlay);
        });
    }
    function byOverlay() {
        return APL.overlay.ask("screen_off").then(function (asked) {
            if (asked) return "";                      // it says so itself when the screen refuses
            throw sys.noVetro() ? new Error(APL.t("This needs Vetro, which isn't on this screen.")) : refused();
        });
    }

    function gone(how) {
        off = true;
        mode = how;
        if (how === "curtain") {
            curtain = document.createElement("div");
            curtain.className = "darkness";
            document.body.appendChild(curtain);
        }
        limit = setTimeout(wake, LIMIT_MS);
        var p = P();
        if (p && p.screenOffWatch) endSub = p.screenOffWatch(pictureBack);
        // The screen saver must not start in the dark; and has the TV turned its picture back on by itself?
        watch = setInterval(function () {
            if (APL.screensaver && APL.screensaver.touch) APL.screensaver.touch();
            if (mode === "panel" && !p && !document.hidden) sys.exec(STATE).then(function (r) {
                var state = (/value = (\d+)/.exec(String((r && r.output) || "")) || [])[1];
                if (state !== undefined && state !== "3") pictureBack();
            }, function () {});
        }, WATCH_MS);
        if (APL.screensaver && APL.screensaver.touch) APL.screensaver.touch();
    }

    /* ---------- the picture back ---------- */
    function over() {
        off = false;
        clearInterval(watch); clearTimeout(limit); clearTimeout(late);
        watch = limit = late = 0;
        if (endSub) { endSub(); endSub = null; }
        if (curtain && curtain.parentNode) curtain.parentNode.removeChild(curtain);
        curtain = null;
        if (APL.screensaver && APL.screensaver.touch) APL.screensaver.touch();
    }
    /* The panel is lit again without the launcher: the TV did it at a press it kept for itself. The press may still
       be on its way here, so the next key is held back a moment longer. An older Vetro passes the key on in a way
       that wakes the state and not the panel: the order is given once more, it changes nothing when the picture is
       there. */
    function pictureBack() {
        if (!off || late) return;
        if (!P() && !sys.PREVIEW) sys.exec(ORDER + "lcdon >/dev/null 2>&1; true").catch(function () {});
        late = setTimeout(over, LATE_MS);
    }
    function wake() {
        if (!off) return false;
        var how = mode, p = P();
        over();
        if (how === "curtain") return true;
        if (p && p.screenOff) p.screenOff(false).catch(function () {});
        else if (!sys.PREVIEW) sys.exec(ORDER + "lcdon >/dev/null 2>&1; true").catch(function () {});
        return true;
    }

    /* The first key, before every other listener of the page (capture, on the window): it brings the picture back
       and goes no further, nor do its repeats and its release. */
    function swallow(e) {
        var now = Date.now();
        if (off) { held = e.keyCode; heldAt = now; wake(); }
        else if (!held || e.keyCode !== held || now - heldAt > 700) { held = 0; return; }
        heldAt = now;
        if (e.type === "keyup") held = 0;
        e.preventDefault();
        e.stopImmediatePropagation();
    }
    global.addEventListener("keydown", swallow, true);
    global.addEventListener("keyup", swallow, true);
    /* Home reaches the page as another event, and an app opened over the launcher as none at all: the black page
       must not be there any more when the launcher shows again */
    global.addEventListener("appcontrol", function () { wake(); }, true);
    document.addEventListener("visibilitychange", function () { if (document.hidden && mode === "curtain") wake(); });

    APL.screenOff = { start: start, wake: wake, isOff: function () { return off; } };
})(window);
