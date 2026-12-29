/* ============================================================
   standby.js - StandBy Clocks, a screen saver (2.1, Supporter).

   The iPhone's StandBy, on its side as it stands on a night table, made for a
   TV: one clock over the whole screen, on black. Digital, Analog, Solar (the
   sun's way through this very day), Floating Numbers, and the two panes (the
   clock, and the month, the weather or what comes next). In a colour chosen in
   Settings or taken from the wallpaper; dim and red once it is night.

   For an OLED first. Nothing stays lit on the same spot: the whole picture
   moves by one pixel every four seconds, and every three or four minutes it
   fades and comes back somewhere else. The largest numerals can't help crossing
   where they were: they go, of the places they may have, to the one that lights
   what was dark (freshest(), below).

   For a slow screen too. One timer: a second long when there is a second hand
   (a thin layer of its own, turned by the graphics chip: the rest of the screen
   is not painted again), four seconds otherwise. The faces are drawn again once
   a minute. No animation runs in between.

   The numerals are drawn here, as lines with round ends: no font, the same on
   every TV. The weather and the calendars come from today-data.js, asked only
   while a face that shows them is up. Every word from outside is set as text.

   APL.nightfall(mode)      0 by day, up to 1 at night: "sun", an hour (20...23), "off" (museumsaver.js too)
   APL.saverScenes.standby  the scene of screensaver.js
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, D = null;
    var scenes = APL.saverScenes = APL.saverScenes || {};
    var MIN = 60000, DAY = 86400000, STEP = 4000, FADE = 1500, W = 1920, H = 1080;

    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function two(n) { return (n < 10 ? "0" : "") + n; }
    function h(cls, kids, tag) {
        var e = document.createElement(tag || "div");
        if (cls) e.className = cls;
        (kids === undefined || kids === null ? [] : Array.isArray(kids) ? kids : [kids]).forEach(function (k) {
            if (k === null || k === undefined || k === false) return;
            e.appendChild(typeof k === "object" ? k : document.createTextNode(String(k)));
        });
        return e;
    }
    function put(e, css) { Object.keys(css).forEach(function (k) { e.style[k] = typeof css[k] === "number" && k !== "opacity" ? css[k] + "px" : css[k]; }); return e; }
    /* Drawings made here only: nothing from outside ever goes through this one */
    function svg(cls, w, hh, box, inner) {
        var e = h(cls);
        e.innerHTML = '<svg width="' + w + '" height="' + hh + '" viewBox="' + box + '" aria-hidden="true">' + inner + "</svg>";
        return e;
    }
    function upper(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    function date(ms, o) { try { return upper(new Date(ms).toLocaleDateString(APL.locale, o)); } catch (e) { return new Date(ms).toDateString(); } }
    function midnight(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
    function digits(ms) {
        var d = new Date(ms), n = d.getHours();
        return (sys.pref("clock24") ? two(n) : String(n % 12 || 12)) + ":" + two(d.getMinutes());
    }
    function hour(ms) { return digits(ms) + (sys.pref("clock24") ? "" : new Date(ms).getHours() < 12 ? " AM" : " PM"); }

    /* ---------- the night ---------- */
    function altitude(ms) {
        try { return APL.sky.bodies(ms, APL.sunPlace ? APL.sunPlace() : { lat: 48, lon: 2 }).sun.alt; } catch (e) { return 90; }
    }
    /* With the sun: it comes as it sets, whole when it is 6 degrees under. Never between 9:00 and 17:00, in the far north
       in winter neither. An hour: from then to 7:00. */
    function night(mode) {
        var d = new Date(), n = d.getHours();
        if (mode === "off") return 0;
        if (mode !== "sun") return n >= +mode || n < 7 ? 1 : 0;
        return n >= 9 && n < 17 ? 0 : clamp((0.5 - altitude(d.getTime())) / 6.5, 0, 1);
    }
    APL.nightfall = night;

    /* ---------- the colours: [its light, itself, its shade] ---------- */
    var COLORS = {
        red: ["#ff9a8c", "#ff453a", "#a8160f"], orange: ["#ffd596", "#ff9f0a", "#b85200"], yellow: ["#fff2a8", "#ffd60a", "#b98a00"],
        green: ["#b9f5ae", "#32d15a", "#0b7534"], mint: ["#c4fff3", "#4fdccb", "#0c7f7c"], blue: ["#a9dcff", "#3b93ff", "#1a3fc4"],
        purple: ["#e2c4ff", "#a862f8", "#5a27b4"], pink: ["#ffc9df", "#ff5c9b", "#ad1a60"], silver: ["#f6f6f8", "#c9cbd3", "#7c7f8c"]
    };
    /* Night: StandBy's red, dim. Two of them for the texts and the thin lines. */
    var RED = { a: "#a62a21", b: "#8c1f18", c: "#55110d", t1: "#8c1f18", t2: "#6b1712", line: "#2e0b09", hand: "#a62a21" };

    function hsl(p, s, l) { return "hsl(" + Math.round((p + 360) % 360) + "," + Math.round(s) + "%," + Math.round(l) + "%)"; }
    function hue(r, g, b) {
        var x = Math.max(r, g, b), n = Math.min(r, g, b), d = x - n, p = !d ? 0 : x === r ? ((g - b) / d) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4;
        return { h: (p * 60 + 360) % 360, s: x ? d / x : 0, v: x / 255 };
    }
    /* The colour that stands out in some pixels: twelve families of hue, the one with the most of it. Hardly any: silver. */
    function telling(px) {
        var bag = [], best = null, all = 0, i, q, w, k;
        for (i = 0; i < px.length; i += 4) {
            q = hue(px[i], px[i + 1], px[i + 2]);
            w = q.s * q.s * q.v;
            all += w;
            k = Math.floor(q.h / 30);
            if (!bag[k]) bag[k] = { w: 0, x: 0, y: 0, s: 0 };
            bag[k].w += w; bag[k].s += w * q.s;
            bag[k].x += w * Math.cos(q.h * Math.PI / 180); bag[k].y += w * Math.sin(q.h * Math.PI / 180);
        }
        bag.forEach(function (b) { if (b && (!best || b.w > best.w)) best = b; });
        if (!best || all / (px.length / 4) < 0.012) return COLORS.silver;
        var p = Math.atan2(best.y, best.x) * 180 / Math.PI, s = clamp(best.s / best.w * 100, 45, 92);
        return [hsl(p - 6, s, 82), hsl(p, s, 60), hsl(p + 10, s, 33)];
    }
    /* The wallpaper as it is behind the Home Screen: its picture, or the colours of its gradient */
    function fromWall() {
        var pic = APL.homePicture && APL.homePicture(), c = document.createElement("canvas"), x, w, g;
        c.width = 32; c.height = 18;
        x = c.getContext("2d");
        try {
            if (pic) x.drawImage(pic, 0, 0, 32, 18);
            else {
                w = sys.pref("shelfArt") === "wall" && APL.wallpapers ? APL.wallpapers.current() : null;
                if (!w || !w.stops) return COLORS.blue;
                g = x.createLinearGradient(0, 0, 0, 18);
                w.stops.forEach(function (s, i) { g.addColorStop(i / Math.max(1, w.stops.length - 1), s); });
                x.fillStyle = g;
                x.fillRect(0, 0, 32, 18);
            }
            return telling(x.getImageData(0, 0, 32, 18).data);
        } catch (e) { return COLORS.blue; }                     // a picture this page may show but not read
    }

    /* ---------- the numerals: [width, the middle of the line], 160 high, for a line 28 to 30 wide ---------- */
    var GLYPH = {
        "0": [100, "M50 15C75 15 85 40 85 80S75 145 50 145S15 120 15 80S25 15 50 15Z"],
        "1": [66, "M15 41L45 17V145"],
        "2": [98, "M16 50C16 29 30 15 49 15C69 15 82 28 82 47C82 62 74 73 62 86L16 141Q14 145 18 145H84"],
        "3": [98, "M17 40C21 24 33 15 49 15C68 15 80 27 80 45C80 63 66 74 45 74C69 74 84 88 84 109C84 131 69 145 48 145C31 145 18 135 14 118"],
        "4": [108, "M73 145V17L16 105Q14 110 19 110H94"],
        "5": [98, "M80 15H29L23 72C31 64 40 61 50 61C71 61 84 78 84 102C84 128 69 145 47 145C30 145 18 135 14 119"],
        "6": [100, "M80 37C75 23 65 15 52 15C28 15 15 45 15 104C15 129 30 145 50 145C71 145 86 129 86 105C86 81 72 66 52 66C32 66 15 80 15 104"],
        "7": [92, "M15 15H76Q79 15 77 20L36 145"],
        "8": [100, "M50 15C68 15 80 27 80 44C80 61 67 74 50 74S20 61 20 44C20 27 32 15 50 15ZM50 74C71 74 85 88 85 109C85 131 71 145 50 145S15 131 15 109C15 88 29 74 50 74Z"],
        "9": [100, "M20 123C25 137 35 145 48 145C72 145 85 115 85 56C85 31 70 15 50 15C29 15 14 31 14 55C14 79 28 94 48 94C68 94 85 80 85 56"],
        ":": [34, "M17 56V56.1M17 106V106.1"]
    };
    function wide(text) { var w = -8, i; for (i = 0; i < text.length; i++) w += GLYPH[text[i]][0] + 8; return w; }
    var ids = 0;
    /* A time, tall pixels high, its colours from the top down. thick: the width of its line. */
    function numerals(text, tall, colors, thick) {
        var x = 0, out = "", w = wide(text), id = "sbyg" + (++ids), i;
        for (i = 0; i < text.length; i++) { out += '<path transform="translate(' + x + ' 0)" d="' + GLYPH[text[i]][1] + '"/>'; x += GLYPH[text[i]][0] + 8; }
        var stops = colors.map(function (c, n) { return '<stop offset="' + n / (colors.length - 1) + '" stop-color="' + c + '"/>'; }).join("");
        var e = svg("sby__num", Math.round(w * tall / 160), tall, "0 0 " + w + " 160", '<defs><linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="160">' + stops +
            '</linearGradient></defs><g fill="none" stroke="url(#' + id + ')" stroke-width="' + (thick || 29) + '" stroke-linecap="round" stroke-linejoin="round">' + out + "</g>");
        e._w = Math.round(w * tall / 160);
        return e;
    }

    /* ---------- where the largest ones go ----------
       The screen in squares of 16 pixels: for how many minutes in a row each one has been lit, and how much of late. The
       minutes of the turn to come are drawn there, at every place it may have and moving as they will: the least worn
       is taken. */
    var MW = 120, MH = 68, SQ = 16, sheet = null;
    function trace(g, text, x, y, tall, thick) {
        var i;
        g.save(); g.translate(x, y); g.scale(tall / 160, tall / 160); g.lineWidth = thick || 29;
        for (i = 0; i < text.length; i++) { g.stroke(new global.Path2D(GLYPH[text[i]][1])); g.translate(GLYPH[text[i]][0] + 8, 0); }
        g.restore();
    }
    /* Minutes of the turn, as it will show them */
    function minutes() { var l = [], i; for (i = 0; i < up.face.turn; i++) l.push(digits(Date.now() + i * MIN)); return l; }
    function widest(l) { return Math.max.apply(null, l.map(wide)); }
    function freshest(places, draw) {
        var s = up, times, best = -1, kept = null, heat = null, g, i, j, first = Math.floor(Math.random() * places.length), k, m, px, now, hot, sum, at;
        if (s.placed === s.turn) return s.place;
        s.placed = s.turn; s.place = places[s.turn % places.length];
        if (!global.Path2D) return s.place;
        if (!sheet) { sheet = document.createElement("canvas"); sheet.width = MW; sheet.height = MH; }
        g = sheet.getContext("2d");
        g.lineCap = g.lineJoin = "round"; g.strokeStyle = g.fillStyle = "#fff";
        times = minutes();
        for (j = 0; j < places.length; j++) {
            i = (first + j) % places.length;                      // nothing worn yet: not the same corner every evening
            now = s.worn ? s.worn.slice(0) : new Uint8Array(MW * MH);
            hot = s.heat ? s.heat.slice(0) : new Float32Array(MW * MH);
            sum = 0;
            for (m = 0; m < times.length; m++) {
                at = drift(s.n + m * MIN / STEP);
                g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, MW, MH);
                g.setTransform(1 / SQ, 0, 0, 1 / SQ, at[0] / SQ, at[1] / SQ);
                draw(g, places[i], times[m]);
                px = g.getImageData(0, 0, MW, MH).data;
                for (k = 0; k < now.length; k++) {
                    hot[k] *= 0.97;
                    if (px[k * 4 + 3] > 100) { now[k]++; sum += hot[k] * 0.1; hot[k]++; } else now[k] = 0;
                    if (now[k] > 3) sum += (now[k] - 3) * (now[k] - 3);
                }
            }
            if (best < 0 || sum < best) { best = sum; kept = now; heat = hot; s.place = places[i]; }
        }
        s.worn = kept; s.heat = heat;
        return s.place;
    }
    /* Places from the left edge to the right one, for something w wide, at each of these heights */
    function across(w, tops) {
        var l = [], i;
        tops.forEach(function (t) { for (i = 0; i < 5; i++) l.push({ x: Math.round(80 + (W - 160 - w) * i / 4), y: t[0], line: t[1] }); });
        return l;
    }

    /* ---------- small parts ---------- */
    function icon(name, size) { var e = h("sby__ico", null, "span"); e.innerHTML = APL.icon(name, size, 1.8); return e; }
    function deg(n) { return (Math.round(n) || 0) + "\u00b0"; }
    function weather() { var w = D && D.weather.place() && D.weather.kept(); return w && w.cur && w.days && w.days.length ? w : null; }
    function skyIcon(c, day, size) { return icon(APL.weather && APL.weather.icon ? APL.weather.icon(c, day) : "cloud", size); }
    function temperature(size) {
        var w = weather();
        return w ? h("sby__temp", [skyIcon(w.cur.c, w.cur.d, size || 46), h("", deg(w.cur.t), "span")]) : null;
    }
    function dayLine() { return h("sby__date", date(Date.now(), { weekday: "long", day: "numeric", month: "long" })); }

    /* ---------- the hands ----------
       Each one a thin box turned around the middle of the dial: moving one paints nothing else. */
    function hand(cls, wdt, len, tail) {
        return put(h("sby__hand " + cls), { width: wdt, height: len + tail, marginLeft: -wdt / 2, marginTop: -len, transformOrigin: "50% " + len + "px" });
    }
    function dial(size, big) {
        var i, a, marks = "", nums = "", k = size / 200, box = put(h("sby__dial"), { width: size, height: size });
        for (i = 0; i < 60; i++) marks += '<path d="M100 3V' + (i % 5 ? 8 : 12) + '"' + (i % 5 ? "" : ' class="is-hour"') + ' transform="rotate(' + i * 6 + ' 100 100)"/>';
        for (i = 1; i <= 12; i++) { a = i * Math.PI / 6; nums += '<text x="' + (100 + Math.sin(a) * 74).toFixed(1) + '" y="' + (100 - Math.cos(a) * 74 + 7.4).toFixed(1) + '">' + i + "</text>"; }
        box.appendChild(svg("sby__face", size, size, "0 0 200 200", '<g class="sby__marks">' + marks + '</g><g class="sby__nums">' + nums + "</g>"));
        box._hour = hand("is-hour", 8.6 * k, 50 * k, 0);
        box._min = hand("is-min", 8.6 * k, 80 * k, 0);
        box._sec = hand("is-sec", 2.2 * k, 90 * k, 16 * k);
        [box._hour, box._min].forEach(function (e) { e.appendChild(put(h("sby__stem"), { height: 15 * k, width: 3.4 * k, marginLeft: -1.7 * k })); e.firstChild.style.bottom = "0"; put(e.appendChild(h("sby__blade")), { bottom: 13 * k, borderRadius: 4.3 * k }); });
        [box._hour, box._min, box._sec, put(h("sby__pin"), { width: 8 * k, height: 8 * k, marginLeft: -4 * k, marginTop: -4 * k })].forEach(function (e) { box.appendChild(e); });
        if (big) box.classList.add("is-big");
        return box;
    }
    function turnHands(box) {
        var d = new Date(), m = d.getMinutes() + d.getSeconds() / 60;
        box._hour.style.transform = "rotate(" + ((d.getHours() % 12) * 30 + m / 2).toFixed(2) + "deg)";
        box._min.style.transform = "rotate(" + (m * 6).toFixed(2) + "deg)";
        box._sec.style.transform = "rotate(" + d.getSeconds() * 6 + "deg)";
    }

    /* ============================================================
       The faces. draw(box, turn, c): puts it in the empty box for this minute; every turn, on another side. turn: its minutes.
       tick(): each second, for the ones with a second hand.
       ============================================================ */
    var FACE = {};

    /* Numerals half the screen high, with the day and the weather on one line, over or under them */
    FACE.digital = { turn: 3, draw: function (box, turn, c) {
        var s = up, line = h("sby__line", [dayLine(), temperature()]), text = digits(Date.now()), w, n, right;
        if (s.placed !== turn) s.tall = Math.round(Math.min(510, 1400 * 160 / widest(minutes())));         // the same size until it moves
        w = widest(minutes()) * s.tall / 160;
        var at = freshest(across(w, [[54, 1], [150, 1], [930 - s.tall, 0], [1026 - s.tall, 0]]), function (g, p, t) { trace(g, t, p.x, p.y, s.tall); });
        n = numerals(text, s.tall, [c.a, c.b, c.c]);
        right = at.x + w / 2 > W / 2;                             // the line starts where they do, or ends where they end
        put(n, { top: at.y, left: at.x });
        put(line, { top: at.line ? at.y + s.tall + 40 : at.y - 100 });
        if (right) { line.classList.add("is-right"); line.style.right = Math.max(80, W - at.x - n._w + 8) + "px"; }
        else line.style.left = at.x + 8 + "px";
        box.appendChild(n); box.appendChild(line);
    } };

    /* The dial on one side, the day on the other */
    FACE.analog = { turn: 4, seconds: true, draw: function (box, turn) {
        var right = turn % 2 === 1, d = this.dial = dial(860, true), now = Date.now(), high = turn % 4 < 2, w = weather();
        put(d, { left: right ? 960 : 100, top: 110 });
        turnHands(d);
        box.appendChild(d);
        box.appendChild(put(h("sby__side", [
            h("sby__week", date(now, { weekday: "long" })), h("sby__day", new Date(now).getDate()), h("sby__month", date(now, { month: "long" })),
            w ? h("sby__temp", [skyIcon(w.cur.c, w.cur.d, 50), h("", deg(w.cur.t), "span")]) : null
        ]), { left: right ? 130 : 1090, top: high ? 210 : 330 }));
    }, tick: function () { turnHands(this.dial); } };

    /* The sun's height from midnight to midnight, as a line across the screen, and the sun where it is on it */
    FACE.solar = { turn: 4, draw: function (box, turn, c) {
        var top = turn % 2 === 0, start = midnight(Date.now()), i, a, alt = [], lo = 90, hi = -90, x0 = 110, x1 = 1810, tall = 400, y0 = top ? 570 : 110;
        for (i = 0; i <= 96; i++) { a = altitude(start + i * 15 * MIN); alt.push(a); lo = Math.min(lo, a); hi = Math.max(hi, a); }
        lo = Math.min(lo, -4); hi = Math.max(hi, 4);
        function y(v) { return (hi - v) / (hi - lo) * tall; }
        function x(ms) { return x0 + (x1 - x0) * clamp((ms - start) / DAY, 0, 1); }
        var path = alt.map(function (v, n) { return (n ? "L" : "M") + (x0 + (x1 - x0) * n / 96).toFixed(1) + " " + y(v).toFixed(1); }).join(""), flat = y(-0.83);
        var now = Date.now(), here = altitude(now), sx = x(now), sy = y(here), day = here > -0.83;
        var s = svg("sby__path", W, tall + 80, "0 -40 " + W + " " + (tall + 80),
            '<defs><clipPath id="sbyup"><rect x="0" y="-40" width="1920" height="' + (flat + 40).toFixed(1) + '"/></clipPath></defs>' +
            '<path class="is-under" d="' + path + '"/><path class="is-over" clip-path="url(#sbyup)" d="' + path + '"/><path class="is-flat" d="M' + x0 + " " + flat.toFixed(1) + "H" + x1 + '"/>');
        box.appendChild(put(h("sby__glow" + (day ? "" : " is-down")), { left: sx - 380, top: y0 + sy - 380 }));
        box.appendChild(put(s, { left: 0, top: y0 - 40 }));
        box.appendChild(put(h("sby__sun" + (day ? "" : " is-down")), { left: sx - 21, top: y0 + sy - 21 }));
        // Where the line crosses the horizon: the sunrise and the sunset, under it on the side of the day
        for (i = 1; i <= 96; i++) {
            if ((alt[i - 1] < -0.83) === (alt[i] < -0.83)) continue;
            var k = (-0.83 - alt[i - 1]) / (alt[i] - alt[i - 1]), at = start + (i - 1 + k) * 15 * MIN, rises = alt[i] > alt[i - 1];
            box.appendChild(put(h("sby__mark" + (rises ? "" : " is-set"), [icon(rises ? "sunrise" : "sunset", 34), h("", hour(Math.round(at / MIN) * MIN), "span")]), { top: y0 + flat + 14, left: rises ? x(at) + 14 : x(at) - 314 }));
        }
        var n = numerals(digits(now), 300, [c.a, c.b, c.c], 27), line = h("sby__line", [dayLine(), temperature()]);
        var spot = freshest(across(widest(minutes()) * 300 / 160, [[top ? 90 : 660, 1]]), function (g, p, t) {
            trace(g, t, p.x, p.y, 300, 27);
            g.lineWidth = 12;
            g.beginPath(); alt.forEach(function (v, i) { g.lineTo(x0 + (x1 - x0) * i / 96, y0 + y(v)); }); g.moveTo(x0, y0 + flat); g.lineTo(x1, y0 + flat); g.stroke();
            g.beginPath(); g.arc(sx, y0 + sy, day ? 170 : 20, 0, 7); g.fill();            // the sun, and what glows around it
        }), right = spot.x + n._w / 2 > W / 2;
        put(n, { top: spot.y, left: spot.x });
        put(line, { top: top ? 420 : 985 });
        if (right) { line.classList.add("is-right"); line.style.right = Math.max(80, W - spot.x - n._w + 6) + "px"; }
        else line.style.left = spot.x + 6 + "px";
        box.appendChild(n); box.appendChild(line);
    } };

    /* The hours across from the minutes, each numeral on its own, slowly afloat */
    FACE.float = { turn: 4, draw: function (box, turn, c, night) {
        var text = digits(Date.now()).replace(":", ""), flip = turn % 2 === 1, tall = 470, all = [], i;             // two rows that don't cross, however far they float
        if (text.length === 3) text = " " + text;
        var tones = [[c.a, c.b], [c.b, c.c]];                      // the two of a pair never in the same one
        for (i = 0; i < 4; i++) {
            if (text[i] === " ") continue;
            var n = numerals(text[i], tall, tones[(i + turn) % 2], 31), hours = i < 2, second = i % 2 === 1;
            // Two pairs, across from each other: up on one side, down on the other; four minutes later, the other way round
            var x = (hours !== flip ? 180 : 1110) + (second ? 306 : 0), y = hours ? 52 : 558;
            if (text[i] === "1") x += 50;
            put(n, { left: x, top: y, opacity: night ? 0.9 : 0.93 });
            n.style.zIndex = (i + turn) % 4;
            all.push(n);
            box.appendChild(n);
        }
        // At the turn of the minute they float to another spot close by: from where they were, in five seconds
        var was = this.was, calm = scenes.calm && scenes.calm(), spots = [];
        function set(n, p) { n.style.transform = "translate(" + p[0] + "px," + p[1] + "px) rotate(" + p[2] + "deg)"; }
        all.forEach(function (n, k) {
            var p = [Math.round(Math.random() * 44 - 22), Math.round(Math.random() * 44 - 22), (Math.random() * 5 - 2.5).toFixed(1)];
            spots.push(p);
            n.style.transition = "none";
            set(n, !calm && was && was.turn === turn && was.spots[k] || p);
        });
        this.was = { turn: turn, spots: spots };
        if (calm) return;
        void box.offsetWidth;
        all.forEach(function (n, k) { n.style.transition = ""; set(n, spots[k]); });
    } };

    /* The month, today marked, a dot under the days that have something */
    function monthPane() {
        var now = new Date(), y = now.getFullYear(), m = now.getMonth(), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), busy = {}, i, g = h("sby__grid");
        var start = APL.lang === "en" || APL.lang === "pt" ? 0 : 1, cal = D && D.calendar.list().length ? D.calendar.kept() : null;                 // as in Today View
        ((cal && cal.ev) || []).forEach(function (e) { var d = new Date(e.t); if (d.getMonth() === m && d.getFullYear() === y) busy[d.getDate()] = 1; });
        for (i = 0; i < 7; i++) g.appendChild(h("sby__wd", date(Date.UTC(2026, 1, 1 + start + i, 12), { weekday: "narrow" }), "span"));          // 1 February 2026 is a Sunday
        for (i = (first - start + 7) % 7; i > 0; i--) g.appendChild(h("", null, "span"));
        for (i = 1; i <= days; i++) g.appendChild(h("sby__d" + (i === now.getDate() ? " is-now" : "") + (busy[i] ? " is-busy" : ""), h("", i, "b"), "span"));
        return h("sby__pane sby__pane--month", [h("sby__title", date(now.getTime(), { month: "long" })), g]);
    }
    function weatherPane() {
        var w = weather(), t = w.days[0], row = h("sby__hours"), p = D.weather.place();
        (w.hours || []).slice(1, 6).forEach(function (x) {
            row.appendChild(h("sby__hour", [h("", sys.pref("clock24") ? two(x.h) : (x.h % 12 || 12) + (x.h < 12 ? " AM" : " PM"), "span"), skyIcon(x.c, x.d, 54), h("", deg(x.t), "b")]));
        });
        return h("sby__pane sby__pane--weather", [h("sby__title", p.name), h("sby__huge", [h("", deg(w.cur.t), "span"), skyIcon(w.cur.c, w.cur.d, 150)]),
            h("sby__hilo", APL.t("H: {hi}  L: {lo}", { hi: deg(t.hi), lo: deg(t.lo) })), row]);
    }
    function coming() {
        var cal = D && D.calendar.list().length ? D.calendar.kept() : null, now = Date.now();
        return ((cal && cal.ev) || []).filter(function (e) { return (e.all ? e.e || e.t + DAY : Math.max(e.e || 0, e.t)) > now; });
    }
    function when(e) {
        var n = Math.round((midnight(Math.max(e.t, Date.now())) - midnight(Date.now())) / DAY), day = n === 0 ? APL.t("Today") : n === 1 ? APL.t("Tomorrow") : date(e.t, n < 7 ? { weekday: "long" } : { weekday: "short", day: "numeric", month: "short" });
        return day + " \u00b7 " + (e.all || e.t < Date.now() - DAY ? APL.t("All day") : hour(e.t));
    }
    function eventPane() {
        var l = coming(), now = Date.now();
        return h("sby__pane sby__pane--next", [h("sby__title", date(now, { weekday: "long" })), h("sby__bignum", new Date(now).getDate())].concat(l.slice(0, 2).map(function (e, i) {
            return h("sby__event" + (i ? " is-second" : ""), [h("sby__what", e.s || APL.t("(No title)")), h("sby__when", when(e))]);
        })));
    }
    /* The clock on one side; on the other, in turn, what there is to say */
    FACE.duo = { turn: 4, seconds: true, data: true, draw: function (box, turn) {
        var right = turn % 2 === 1, d = this.dial = dial(700), panes = [monthPane];
        if (weather()) panes.push(weatherPane);
        if (coming().length) panes.push(eventPane);
        var pane = panes[turn % panes.length]();
        put(d, { left: right ? 1060 : 150, top: 190 });
        put(pane, { left: right ? 160 : 1060 });
        turnHands(d);
        box.appendChild(d); box.appendChild(pane);
    }, tick: function () { turnHands(this.dial); } };

    /* ---------- the scene ---------- */
    var up = null;
    function colours(s) {
        var c = s.wall || COLORS[sys.pref("standbyColor")] || COLORS.blue;
        return s.night ? RED : { a: c[0], b: c[1], c: c[2], t1: "#c6c8d0", t2: "#8a8d97", line: "#26282f", hand: c[1] };
    }
    function paint(s) {
        var dark = night(sys.pref("saverNight")) > 0.5, c;
        s.night = dark;
        c = colours(s);
        s.el.className = "sby sby--" + s.name + (dark ? " is-night" : "") + (s.away ? " is-away" : "");
        ["a", "b", "c", "t1", "t2", "line", "hand"].forEach(function (k) { s.el.style.setProperty("--sb-" + k, c[k]); });
        s.move.innerHTML = "";
        s.face.draw(s.move, s.turn, c, dark);
    }
    function ask(s) {
        if (!D) return;
        var mine = s, got = [], again = function () { if (up === mine && !mine.away) { mine.fresh = true; } };
        if (D.weather.place()) got.push(D.weather.get(false));
        if (s.face.data && D.calendar.list().length) got.push(D.calendar.get(false));
        got.forEach(function (p) { p.then(again, function () {}); });
    }
    function wave(n, size) { var m = n % (2 * size); return m < size ? m : 2 * size - m; }
    function drift(n) { return [wave(n, 60) - 30, wave(Math.floor(n * 0.7) + 11, 44) - 22]; }
    function shift(s) {
        s.n++;
        var at = drift(s.n);
        s.move.style.transform = "translate3d(" + at[0] + "px," + at[1] + "px,0)";
    }
    function later(s, ms, f) { var id = global.setTimeout(function () { if (up === s) f(); }, ms); s.timers.push(id); return id; }
    /* One step: the second hand, a pixel every four seconds, the minute, and every few minutes the other side */
    function step(s) {
        var now = Date.now(), every = s.face.seconds ? 1000 : STEP, minute = Math.floor(now / MIN);
        s.timers = [];
        later(s, every - now % every + 15, function () { step(s); });
        if (now - s.moved >= STEP - 60 || now < s.moved) { s.moved = now; shift(s); }
        if (minute !== s.minute) {
            var far = Math.abs(minute - s.minute) > 1;
            s.minute = minute;
            ask(s);
            if (!far && ++s.count < s.face.turn) { paint(s); }
            else {
                s.count = 0;
                s.away = true;
                s.el.classList.add("is-away");
                s.back = global.setTimeout(function () {
                    if (up !== s) return;
                    s.turn++;
                    s.away = false;
                    paint(s);
                }, sys.pref("reduceMotion") ? 0 : FADE + 80);
            }
        } else if (s.fresh && !s.away) { s.fresh = false; paint(s); }
        else if (s.face.tick) s.face.tick();
    }
    scenes.standby = {
        bare: true,                                              // no corner clock, no name, no shade (screensaver.js)
        ready: function () { return true; },
        start: function (where) {
            this.stop();
            D = APL.todayData || null;
            var name = FACE[sys.pref("standbyFace")] ? sys.pref("standbyFace") : "digital";
            var s = up = { el: h("sby"), move: h("sby__move"), name: name, face: FACE[name], turn: Math.floor(Math.random() * 4), count: 0, n: Math.floor(Math.random() * 90),
                           minute: Math.floor(Date.now() / MIN), moved: Date.now(), timers: [], back: 0, away: false, fresh: false,
                           placed: -1, place: null, worn: null, heat: null, tall: 0 };
            if (sys.pref("standbyColor") === "wall") s.wall = fromWall();
            s.el.appendChild(s.move);
            where.appendChild(s.el);
            shift(s);
            paint(s);
            ask(s);
            step(s);
        },
        stop: function () {
            var s = up;
            up = null;
            if (!s) return;
            s.timers.forEach(global.clearTimeout);
            global.clearTimeout(s.back);
            if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
            Object.keys(FACE).forEach(function (k) { FACE[k].dial = FACE[k].was = null; });
        }
    };
    APL.standby = { COLORS: COLORS, telling: telling };           // the choices of Settings (saversettings.js), and the tests
})(window);
