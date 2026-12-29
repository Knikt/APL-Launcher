/* ============================================================
   saverchoice.js - which screen saver plays (2.1).

   Settings > Screen Saver > Type. "shuffle" (free): another one each time,
   among those ticked. Each of them plays once before any comes back, and never
   the same one twice in a row. Those with nothing to show (My Photos with none)
   sit out.

   StandBy Clocks and Museum, and the Family Album (familyalbum.js), come with Supporter. Without it, or once it is
   over, Aerial plays in their place; what was chosen is kept, and comes back
   with Supporter.

   The rows that belong to one type only show while it is the chosen one: the
   page stays short.

   APL.saverChoice.next()     the one to play now (screensaver.js)
   APL.saverChoice.rows(...)  the rows of Settings (settings-tree.js)
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var STORE = "apl.saverTurn", PLUS = { standby: 1, museum: 1, album: 1 }, OWN = { standby: 1, museum: 1 };     // OWN: no clock in the corner
    var ALL = ["aerial", "sky", "photos", "album", "today", "standby", "museum"];           // those that can take turns
    var BASE = global.APL_STORE ? "sky" : "aerial";                // what plays when nothing else can: a store's package has no Aerial videos

    function T(s, v) { return APL.t(s, v); }
    function plus() { return !!(APL.account && APL.account.supporter()); }
    function name(id) {
        return { aerial: "Aerial", sky: T("Living Sky"), photos: T("My Photos"), today: T("Widgets on black"), standby: T("StandBy Clocks"), museum: T("Museum"), album: APL.familyAlbum ? APL.familyAlbum.name() : "" }[id];
    }
    function here(id) { return id === "aerial" ? BASE === id : (id === "today" ? !!APL.today : id === "album" ? !!APL.familyAlbum : !!(APL.saverScenes && APL.saverScenes[id])); }
    function ready(id) { return here(id) && (!PLUS[id] || plus()) && (id === BASE || id === "today" || APL.saverScenes[id].ready()); }

    /* What is chosen, as it plays: a Supporter one without Supporter is Aerial, the family's album the photos of this screen */
    function shown() {
        var v = sys.pref("screensaverStyle");
        return !PLUS[v] || plus() ? v : v === "album" && ready("photos") ? "photos" : BASE;
    }

    function turn() {
        var all = (sys.pref("saverShuffle") || []).filter(function (id) { return ALL.indexOf(id) !== -1 && ready(id); }), s = null, left, i, j, x;
        if (!all.length) return BASE;
        try { s = JSON.parse(global.localStorage.getItem(STORE) || "null"); } catch (e) {}
        s = s && typeof s === "object" ? s : {};
        left = (Array.isArray(s.left) ? s.left : []).filter(function (id) { return all.indexOf(id) !== -1 && id !== s.last; });
        if (!left.length) {
            left = all.slice();
            for (i = left.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); x = left[i]; left[i] = left[j]; left[j] = x; }
            if (left.length > 1 && left[0] === s.last) left.push(left.shift());
        }
        x = left.shift();
        try { global.localStorage.setItem(STORE, JSON.stringify({ last: x, left: left })); } catch (e) {}
        return x;
    }
    function next() { var v = shown(); return v === "shuffle" ? turn() : v; }

    /* ---------- Settings ---------- */
    function hours() { return [20, 21, 22, 23].map(function (n) { return [n, T("From {time}", { time: sys.pref("clock24") ? n + ":00" : (n - 12) + " PM" })]; }); }
    function when(ids) { return function () { return ids.indexOf(shown()) !== -1; }; }
    function choice(ids, label, key, options, desc, apply) { return { type: "choice", label: label, key: key, options: options, desc: desc, apply: apply, when: when(ids) }; }
    /* A Supporter's: asked for with its name while the account is free. The album also needs a server, and asks by itself. */
    function guard(id, run, after) {
        if (id === "album") { if (APL.familyAlbum.ready()) run(); else APL.familyAlbum.ask(run); }
        else if (PLUS[id]) APL.account.need(name(id), run, after);
        else run();
    }
    function note(id) { return function () { return PLUS[id] && !plus() ? T("Supporter") : ""; }; }

    /* types: the ones of before, [value, name]; desc: what is said of them; chosen(value): what one of them needs */
    function rows(types, desc, chosen) {
        var list = types.filter(function (o) { return o[0] !== "aerial" || BASE === o[0]; }).map(function (o) { return [o[0], o[1], o[2], desc]; }), at = list.length;
        list.forEach(function (o, i) { if (o[0] === "sky") at = i + 1; });                // the new ones after Living Sky
        function add(id, text) { if (here(id)) list.splice(at++, 0, [id, name(id), note(id), text]); }
        add("album", desc);
        add("standby", T("The iPhone's StandBy, on the whole screen: large numbers, a dial, the sun's path or widgets beside the clock. Everything keeps moving a little, so nothing stays lit on the same spot."));
        add("museum", T("A painting at a time, with its title, its artist and its year. The pictures are in the public domain, from the Cleveland Museum of Art."));
        list.push(["shuffle", T("Shuffle"), null, T("A different one each time, among those you choose.")]);
        function save(v) { sys.setPref("screensaverStyle", v); if (chosen) chosen(v); }
        return [
            { type: "pick", label: T("Type"), options: list, get desc() { return (list.filter(function (o) { return o[0] === shown(); })[0] || list[0])[3]; }, get: shown, set: function (v, done) {
                guard(v, function () { save(v); done(); }, function () { if (plus()) { save(v); done(); } else if (APL.settings) APL.settings.refresh(); });
            } },
            choice(["standby"], T("Clock Face"), "standbyFace", [["digital", T("Digital")], ["analog", T("Analog")], ["solar", T("Solar")], ["float", T("Floating Numbers")], ["duo", T("Clock and Widgets")]],
                T("Solar: the sun on its path of the day. Clock and Widgets: beside the clock, in turn, the month, the weather and your next events.")),
            choice(["standby"], T("Color"), "standbyColor", [["wall", T("From the Wallpaper")], ["red", T("Red")], ["orange", T("Orange")], ["yellow", T("Yellow")], ["green", T("Green")], ["mint", T("Mint")], ["blue", T("Blue")], ["purple", T("Purple")], ["pink", T("Pink")], ["silver", T("Silver")]], ""),
            choice(["museum"], T("Gallery"), "museumRoom", [["best", T("Masterpieces")], ["impressionists", T("Impressionists")], ["landscapes", T("Landscapes")], ["portraits", T("Portraits")], ["japan", T("Japanese Prints")]].concat(global.APL_STORE ? [] : [["all", T("Everything")]]),
                T("From the Cleveland Museum of Art. The last ones seen stay on this screen, for when there is no network."), function () { APL.museum.prepare(); }),
            choice(["museum"], T("Change the Painting"), "museumEvery", [[2, T("Every 2 minutes")], [5, T("Every 5 minutes")], [10, T("Every 10 minutes")], [30, T("Every 30 minutes")], [60, T("Every hour")]], ""),
            { type: "toggle", label: T("Slow Zoom"), key: "museumZoom", desc: T("Very slowly gets closer to the painting. Off with Reduce Motion."), when: when(["museum"]) },
            choice(["standby", "museum"], T("Night Look"), "saverNight", [["sun", T("From sunset to sunrise")]].concat(hours(), [["off", T("Never")]]),
                T("The clocks turn dim and red, the paintings get darker. From an hour you choose, it lasts until 7 in the morning.")),
            { type: "menu", label: T("Shuffle Between"), icon: "photo", when: when(["shuffle"]), desc: T("The screen savers that take turns."), children: ALL.filter(here).map(function (id) {
                function on() { return sys.pref("saverShuffle").indexOf(id) !== -1; }
                function flip() {
                    var l = sys.pref("saverShuffle").slice(), k = l.indexOf(id);
                    if (k === -1) l.push(id); else l.splice(k, 1);
                    sys.setPref("saverShuffle", l);
                    if (k === -1 && chosen) chosen(id);
                }
                return { type: "check", label: name(id), note: note(id), get: function () { return on() && (!PLUS[id] || plus()); }, set: function () {
                    guard(id, flip, function () { if (plus() && !on()) flip(); if (APL.settings) APL.settings.refresh(); });
                }, desc: T("With none of them, Aerial plays.") };
            }) }
        ];
    }

    /* Move the Clock: not for the two that have no clock in the corner */
    function cornerClock(row) { row.when = function () { return !OWN[shown()]; }; return row; }

    APL.saverChoice = { next: next, shown: shown, rows: rows, cornerClock: cornerClock };
})(window);
