/* ============================================================
   museumwall.js - the Museum as the wallpaper (2.1, Supporter).

   A painting of the Museum screen saver (museumsaver.js) behind the Home
   Screen, among those as wide as the screen; Change the Wallpaper gives the
   pace. One more line of wallfeed.js, loaded before this file. The one that is
   up is kept on this screen: it is there at the next start, network or not.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, W = APL.wallFeeds, M = APL.museum;
    if (!W || !M) return;
    var up = { url: "", id: "", text: "", asked: false, bad: false, old: [] }, AGAIN = 10 * 60000;

    function T(s, v) { return APL.t(s, v); }
    function ready() { return !!APL.account && APL.account.supporter() && M.readable(); }
    function drawn() { return sys.pref("shelfArt") === "wall" && sys.pref("shelfWall") === "museum"; }
    function put(p) {
        if (up.url) up.old.push(up.url);
        up.url = global.URL.createObjectURL(p.blob);
        up.id = p.id; up.bad = false;
        up.text = p.title + (p.who ? " \u00b7 " + p.who : "");
    }
    function next() { return M.wide(up.id).then(function (p) { put(p); M.now(p); }); }

    W.add("museum", {
        name: function () { return T("Museum"); },
        ready: ready,
        url: function () {
            if (up.url || up.asked || !ready()) return up.url || (up.bad ? "images/backdrops/dusk.jpg" : "");
            up.asked = true;
            M.now().then(function (p) { if (p && p.blob) put(p); else return next(); return null; }).then(function () { if (drawn()) APL.wallChange.repaint(); }, function () {
                // Never a painting yet, and no network: the launcher's own picture, and asked again in a while
                up.bad = true;
                global.setTimeout(function () { up.asked = false; if (drawn()) APL.wallChange.repaint(); }, AGAIN);
                if (drawn()) APL.wallChange.repaint();
            });
            return "";
        },
        next: next,
        settled: function () {
            var old = up.old.splice(0);
            if (old.length) global.setTimeout(function () { old.forEach(function (u) { global.URL.revokeObjectURL(u); }); }, 4000);      // once the fade is over
        },
        caption: function () { return up.text ? { text: up.text } : null; },
        ask: function (then) {
            APL.account.need(T("Museum"), function () { if (M.readable()) then(); else APL.toast(T("Install APL Launcher again with APL Launcher Setup to read this on your screen.")); }, function () { if (ready()) then(); });
        },
        instead: function () { return "pic:dusk"; }
    });
})(window);
