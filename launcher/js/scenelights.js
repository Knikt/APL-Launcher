/* ============================================================
   scenelights.js: the lights follow the Home Screen (2.1), a part of Scenes, for Supporters.

   The colour lamps the person chose take, softly, the main colour of the picture the launcher itself shows: the artwork
   of the app in focus, the wallpaper, the screen saver. The launcher knows its own pictures, so nothing is read from
   the screen, and nothing happens over an app: the lamps get their own light back as soon as one opens.

     - only lamps that are on: this never turns one on
     - never brighter than the person had it, a dark picture a little less
     - one order every 2 seconds at most, and only when the colour really changed
     - a lamp somebody changes meanwhile is theirs: it is left alone until the next time
   How each lamp was is kept (apl.lightsWas) until it is given back: a page closed in between does not forget it.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    if (APL.ccOverlay || (document.body && document.body.classList.contains("android-cc"))) return;
    var KEPT = "apl.lightsWas", EVERY = 2000, SETTLE = 700, SAVER_MS = 5000, OLD_MS = 12 * 3600000, WARM = { h: 30, s: 0.35 };
    var link = null, linking = false, lamps = {}, mine = [], pending = 0, last = null, lastAt = 0, timer = 0, saver = 0, forced = null, tries = 0, later = 0, turn = 0, calls = 0, idle = 0, away = 0;

    sys.setDefault("lightsFollow", false);
    sys.setDefault("lightsList", []);                            // [{ id, name }]: nothing until the person chooses

    function chosen() { var l = sys.pref("lightsList"); return (Array.isArray(l) ? l : []).filter(function (x) { return x && /^light\.[a-z0-9_]{1,200}$/.test(x.id); }).slice(0, 12); }
    function access() { return !!(global.CleanFrameHA && global.CleanFrameHA.access && global.CleanFrameHA.access()); }
    function wanted() {
        return !!(APL.scenes && APL.scenes.on() && Date.now() > away && (forced !== null ? forced : sys.pref("lightsFollow")) && chosen().length && access() && !document.hidden && !(APL.screenOff && APL.screenOff.isOff && APL.screenOff.isOff()));
    }

    /* ---------- the colour of what is shown ---------- */
    var canvas = null;
    function points(src) {
        if (!canvas) { canvas = document.createElement("canvas"); canvas.width = 16; canvas.height = 9; }
        var x = canvas.getContext("2d", { willReadFrequently: true });
        x.clearRect(0, 0, 16, 9);
        x.drawImage(src, 0, 0, 16, 9);
        return x.getImageData(0, 0, 16, 9).data;               // throws for a picture from elsewhere
    }
    function hsv(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var mx = Math.max(r, g, b), d = mx - Math.min(r, g, b), h = 0;
        if (d) h = 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
        return { h: h, s: mx ? d / mx : 0, v: mx };
    }
    /* The hue most of its lively points share; a grey picture is a warm white. light: how bright it is as a whole. */
    function main(d) {
        var bins = [], i, k, c, w, sum = 0, n = 0, best = -1, out;
        for (i = 0; i < 12; i++) bins.push({ w: 0, x: 0, y: 0, s: 0 });
        for (i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 128) continue;
            c = hsv(d[i], d[i + 1], d[i + 2]);
            sum += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; n++;
            w = c.s * c.s * c.v;
            k = bins[Math.floor(c.h / 30) % 12];
            k.w += w; k.s += c.s * w; k.x += Math.cos(c.h * Math.PI / 180) * w; k.y += Math.sin(c.h * Math.PI / 180) * w;
        }
        if (!n) return null;
        // Two neighbours together: an orange on the edge of two parts is one colour
        var total = function (j) { return bins[j].w + bins[(j + 1) % 12].w; };
        for (i = 0; i < 12; i++) if (best < 0 || total(i) > total(best)) best = i;
        w = total(best);
        if (w / n < 0.02) out = { h: WARM.h, s: WARM.s };
        else {
            c = bins[(best + 1) % 12]; k = bins[best];
            out = { h: (Math.atan2(k.y + c.y, k.x + c.x) * 180 / Math.PI + 360) % 360, s: Math.max(0.3, Math.min(1, (k.s + c.s) / w * 1.15)) };
        }
        out.light = sum / n / 255;
        return out;
    }
    function ofText(css) {
        var d = [], m, r = /rgba?\((\d+),\s*(\d+),\s*(\d+)/g, x = /#([0-9a-f]{6})\b/gi;
        while ((m = r.exec(css))) d.push(+m[1], +m[2], +m[3], 255);
        while ((m = x.exec(css))) d.push(parseInt(m[1].substr(0, 2), 16), parseInt(m[1].substr(2, 2), 16), parseInt(m[1].substr(4, 2), 16), 255);
        return d.length ? main(d) : null;
    }
    /* A picture from elsewhere can be shown but not read: a small copy of it is, where its server allows it */
    var copies = {};
    function readable(img) {
        try { return Promise.resolve(main(points(img))); } catch (e) {}
        var src = String(img.currentSrc || img.src || "");
        if (!/^https?:/.test(src) || img.tagName === "VIDEO") return Promise.resolve(null);
        return small(src);
    }
    function small(src) {
        if (!/^(https?:|images\/|blob:|data:|file:)/.test(src)) return Promise.resolve(null);
        src = src.replace(/(image\.tmdb\.org\/t\/p\/)(original|w\d+)\//, "$1w300/");
        if (copies[src] !== undefined) return Promise.resolve(copies[src]);
        return APL.genArt.loadPicture(src).then(function (i) {
            var c = null;
            if (i) try { c = main(points(i)); } catch (e) {}
            if (Object.keys(copies).length > 60) copies = {};
            return (copies[src] = c);
        });
    }
    function saverOn() { return !!(APL.screensaver && APL.screensaver.isActive()); }
    function shown() {
        var q, all, app, bg;
        if (saverOn()) {
            all = document.querySelectorAll(".saver .sphoto__img");
            if (all.length) return readable(all[all.length - 1]);
            if ((q = document.querySelector(".saver__video.is-on"))) return readable(q);
            if ((q = document.querySelector(".saver__img.is-on"))) return small((/url\(["']?([^"')]+)/.exec(q.style.backgroundImage) || ["", ""])[1]);
            q = document.querySelector(".saver canvas");
            return q ? readable(q) : Promise.resolve(null);
        }
        q = APL.homePicture && APL.homePicture();
        app = (APL.allApps ? APL.allApps() : []).filter(function (a) { return a.id === document.body.getAttribute("data-bg-app"); })[0];
        bg = document.body.__bgLive;
        return (q ? readable(q) : Promise.resolve(null)).then(function (c) {
            return c || (bg && ofText(global.getComputedStyle(bg).backgroundImage)) || (app && app.accent && ofText(app.accent)) || null;
        });
    }

    /* ---------- the lamps ---------- */
    function keep() {
        var o = {}, k, n = 0;
        for (k in lamps) if (!lamps[k].left) { o[k] = { was: lamps[k].was, set: lamps[k].set }; n++; }
        sys.save(KEPT, n ? { at: Date.now(), lamps: o } : null);
    }
    function kept() { try { var o = JSON.parse(global.localStorage.getItem(KEPT) || "null"); return o && o.lamps && Date.now() - o.at < OLD_MS ? o.lamps : {}; } catch (e) { return {}; } }
    function snap(st) { return { bri: st.a.brightness, mode: st.a.color_mode, hs: st.a.hs_color, k: st.a.color_temp_kelvin }; }
    function colours(st) { return (Array.isArray(st.a.supported_color_modes) ? st.a.supported_color_modes : []).some(function (m) { return /^(hs|rgb|rgbw|rgbww|xy)$/.test(m); }); }
    function near(a, b) { return Array.isArray(a) && Array.isArray(b) && Math.min(Math.abs(a[0] - b[0]), 360 - Math.abs(a[0] - b[0])) < 14 && Math.abs(a[1] - b[1]) < 14; }
    function take(id, st, old) {
        if (st.s !== "on" || !colours(st)) return;
        // Left in our colour by a page that was closed: how it was before is the one to give back
        var o = old[id];
        lamps[id] = { was: o && o.set && near(st.a.hs_color, o.set) ? o.was : snap(st), set: null, left: false };
    }
    function changed(id, st) {
        var l = lamps[id], ours = mine.indexOf(st.c) !== -1 || Date.now() < pending;
        if (!l) { take(id, st, {}); if (lamps[id]) { last = null; soon(200); } return; }     // turned on meanwhile
        if (ours && st.s === "on") return;
        if (st.s !== "on") { delete lamps[id]; keep(); return; }
        // Somebody's: its colour or its light. Only the light moved a little by itself: a lamp that rounds.
        if (l.set && near(st.a.hs_color, l.set) && Math.abs((st.a.brightness || 0) - (l.bri || 0)) < 12) return;
        l.left = true;
        keep();
    }
    function live() { return Object.keys(lamps).filter(function (id) { return !lamps[id].left; }); }

    function connect() {
        if (linking || link) return;
        linking = true;
        var me = ++turn, ids = chosen().map(function (x) { return x.id; }), old = kept(), h;
        APL.haLink(5000, function () { if (me === turn) { link = null; again(); } }).then(function (l) { h = l; return h.states(ids, 5000, function (id, st) { if (me === turn) changed(id, st); }); }).then(function (all) {
            linking = false;
            if (me !== turn || !wanted()) { h.close(); if (me === turn) giveBack(); return; }
            link = h;
            tries = 0;
            lamps = {};
            ids.forEach(function (id) { if (all[id]) take(id, all[id], old); });
            keep();
            last = null;
            soon(0);
            idle = setInterval(function () { if (saverOn() && !saver) look(); }, 15000);          // the screen saver started
        }).then(null, function () { linking = false; if (h) h.close(); if (me === turn) again(); });
    }
    function again() { clearTimeout(later); if (wanted()) later = setTimeout(look, [5000, 20000, 60000, 300000][Math.min(tries++, 3)]); }

    function same(a, b) { return !!a && !!b && Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h)) < 12 && Math.abs(a.s - b.s) < 0.15 && Math.abs(a.light - b.light) < 0.15; }
    /* One order for all the lamps that had the same light: often one in all */
    function paint(c) {
        var groups = {}, hs = [Math.round(c.h), Math.round(c.s * 100)], part = 0.55 + 0.45 * Math.min(1, c.light / 0.45);
        live().forEach(function (id) {
            var most = typeof lamps[id].was.bri === "number" ? lamps[id].was.bri : 255, bri = Math.max(1, Math.min(most, Math.round(most * part)));
            lamps[id].set = hs;
            lamps[id].bri = bri;
            (groups[bri] = groups[bri] || []).push(id);
        });
        pending = Date.now() + 2500;                              // the lamps say their new colour before the order is answered
        Object.keys(groups).forEach(function (b) {
            calls++;
            link.call({ type: "call_service", domain: "light", service: "turn_on", service_data: { entity_id: groups[b], hs_color: hs, brightness: +b, transition: 1.5 } }, 5000).then(function (r) {
                if (r && r.context && r.context.id) { mine.push(String(r.context.id)); if (mine.length > 24) mine.shift(); }
            }, function () {});
        });
        keep();
    }
    function soon(ms) {
        clearTimeout(timer);
        if (!link) return;
        timer = setTimeout(function () {
            var me = turn;
            if (!wanted()) { look(); return; }
            shown().then(function (c) {
                if (me !== turn || !link || !c || !live().length || same(c, last)) return;
                var wait = lastAt + EVERY - Date.now();
                if (wait > 0) { soon(wait); return; }
                last = c;
                lastAt = Date.now();
                paint(c);
            }, function () {});
        }, ms);
    }
    /* Each lamp its own light again, on the link that is there or on a new one; then the link goes */
    function giveBack() {
        var h = link, ids = live().filter(function (id) { return lamps[id].set; }), all = lamps;
        turn++;
        clearTimeout(timer); clearTimeout(later); clearInterval(saver); clearInterval(idle);
        saver = 0; link = null; linking = false; lamps = {}; last = null; mine = [];
        if (!h) return Promise.resolve();
        if (!ids.length) { h.close(); sys.save(KEPT, null); return Promise.resolve(); }
        return Promise.all(ids.map(function (id) {
            var d = APL.scenes.asItWas(all[id].was);
            d.entity_id = id;
            return h.call({ type: "call_service", domain: "light", service: "turn_on", service_data: d }, 4000);
        })).then(function () { sys.save(KEPT, null); h.close(); }, function () { h.close(); });         // not answered: kept for the next time
    }

    /* Called at each change of picture (launcher.js), and when anything that decides changes */
    function look() {
        if (!wanted()) { if (link || linking) return giveBack(); clearTimeout(later); return Promise.resolve(); }
        if (!link) { connect(); return Promise.resolve(); }
        soon(SETTLE);
        // The screen saver's pictures change by themselves
        if (saverOn() && !saver) saver = setInterval(function () { if (saverOn()) soon(0); else { clearInterval(saver); saver = 0; soon(SETTLE); } }, SAVER_MS);
        return Promise.resolve();
    }
    ["lightsFollow", "lightsList"].forEach(function (k) { sys.onPref(k, function () { giveBack().then(look); }); });
    document.addEventListener("visibilitychange", function () { look(); });
    /* An app opens: at once, a screen can stop this page the moment it is covered. Not opened after all: again in 6 s. */
    var opens = APL.launchApp;
    if (opens) APL.launchApp = function () {
        if (link || linking) { away = Date.now() + 6000; giveBack(); clearTimeout(later); later = setTimeout(look, 6200); }
        return opens.apply(this, arguments);
    };
    setTimeout(look, 6000);                                       // the Home Screen first

    APL.sceneLights = {
        look: function () { look(); },
        /* A scene turns it on or off, null: as Settings says. A promise: the lamps have their light back. */
        scene: function (v) { forced = v; return Promise.resolve(look()); },
        byScene: function () { return forced !== null; },
        main: main, calls: function () { return calls; }
    };
})(window);
