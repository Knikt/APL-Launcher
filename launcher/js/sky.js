/* ============================================================
   sky.js - Living Sky (2.0): a sky drawn by the launcher, as it is outside.

   The sun is where it really is for the city of the weather (or the screen's
   time zone without one), so the colours follow the day: blue at noon, gold
   before sunset, the blue hour, then the stars, and the moon in its real place
   and phase. The weather is the one next to the clock (weather.js): clear,
   clouds, rain, snow, storm, fog.

   As a wallpaper it is a still picture, drawn again every few minutes, only
   with the Home Screen in front: nothing moves and nothing runs in between. It
   goes through the same way as the other wallpapers (a picture's address), so
   the dock's glass and the grid's blur are cut from it. As a screen saver its
   parts are layers that drift slowly, moved by the graphics chip alone.

   Everything is drawn here: no picture, nothing to credit.

   APL.sky.wall()      { url } or, until it is drawn, { css, stops }: the wallpaper (genart.js)
   APL.sky.state(t)    the sky at a time: sun, moon, weather
   APL.sky.paint(...)  one still picture on a canvas
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var W = 1920, H = 1080, HORIZON = 0.8, R = Math.PI / 180;

    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function ramp(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
    function canvas(w, h) { var c = document.createElement("canvas"); c.width = Math.round(w); c.height = Math.round(h); return c; }
    function rng(seed) {
        var s = seed >>> 0 || 1;
        return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    }

    /* ---------- colours: mixed as light, not as screen values (a blue and an orange stay clean between them) ---------- */
    function hex(h) { var v = parseInt(h, 16); return [v >> 16, (v >> 8) & 255, v & 255]; }
    function mix(a, b, t) {
        function m(i) { return Math.pow(Math.pow(a[i], 2.2) + (Math.pow(b[i], 2.2) - Math.pow(a[i], 2.2)) * t, 1 / 2.2); }
        return t <= 0 ? a : t >= 1 ? b : [m(0), m(1), m(2)];
    }
    function times(c, k) { return [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)]; }
    function rgba(c, a) { return "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + (a === undefined ? 1 : Math.round(a * 1000) / 1000) + ")"; }

    /* The clear sky from its top to the horizon (at 0, 22, 45, 68, 86 and 100 % of the way), by the sun's height in degrees */
    var AT = [0, 0.22, 0.45, 0.68, 0.86, 1];
    var SKY = [
        [-18, "02040c", "04081a", "081026", "0d1834", "14223f", "1b2a47"],
        [-12, "050a1c", "09122e", "101d44", "1a2c5a", "2b3f6b", "3f5074"],
        [-8, "0a1430", "12224a", "1f3566", "36497c", "61648c", "8c7a86"],
        [-5, "111f45", "1d3364", "34487f", "655f8e", "a87884", "d89470"],
        [-2, "1a2f60", "2c4a80", "57659a", "967f9c", "d6957e", "f3a45f"],
        [0.5, "22427a", "3a609a", "6f83ae", "b19ca4", "eaad82", "ffb562"],
        [4, "275393", "4274b0", "7b9cc2", "b7b8bc", "ebc79b", "ffd18a"],
        [10, "2459a3", "3f7cc0", "74a4d2", "a9c6da", "d6dcd6", "f0e4c6"],
        [25, "1b57aa", "347bc9", "639fdc", "95c1e8", "bfdaef", "d9e8f0"],
        [60, "1450a8", "2d76cb", "5a9be0", "8bbdea", "b6d6f0", "d2e6f3"]
    ].map(function (k) { return [k[0]].concat(k.slice(1).map(hex)); });
    /* Clouds: their lit side, their shaded side */
    var CLOUD = [
        [-18, "2a3350", "0b1022"], [-12, "343c5e", "10162e"], [-8, "4c4a70", "1b2244"], [-5, "8a6080", "33335f"], [-2, "ea917a", "5d5280"],
        [0.5, "ffb27c", "7d6a90"], [4, "ffdcae", "948ba6"], [10, "fff4e2", "9fb0c8"], [25, "ffffff", "a9bcd4"], [60, "ffffff", "adc0d8"]
    ].map(function (k) { return [k[0], hex(k[1]), hex(k[2])]; });

    function between(table, v) {
        var i = 0;
        while (i < table.length - 2 && v > table[i + 1][0]) i++;
        var a = table[i], b = table[i + 1], t = clamp((v - a[0]) / (b[0] - a[0]), 0, 1);
        return a.slice(1).map(function (c, n) { return mix(c, b[n + 1], t); });
    }
    /* How much light is left outside: 1 by day, a little at night */
    function daylight(alt) { return 0.055 + 0.945 * Math.pow(ramp(-11, 14, alt), 1.25); }

    /* ---------- the sun and the moon, for a place (degrees) and a time ---------- */
    function place() { return APL.sunPlace ? APL.sunPlace() : { lat: 48, lon: 2 }; }
    function heightOf(lat, dec, hour) { return Math.asin(clamp(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hour), -1, 1)) / R; }
    /* Half of its way over the horizon, as an angle */
    function halfArc(lat, dec) { return Math.acos(clamp((Math.sin(-0.83 * R) - Math.sin(lat) * Math.sin(dec)) / (Math.cos(lat) * Math.cos(dec)), -1, 1)); }
    function turn(a) { a = a % (2 * Math.PI); return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; }
    /* Low precision formulas (a quarter of a degree for the sun, half a degree for the moon): plenty for a picture */
    function bodies(t, at) {
        var d = t / 86400000 - 10957.5, lat = clamp(at.lat, -89, 89) * R, tilt = 23.4397 * R;
        function equatorial(l, b) {
            return { ra: Math.atan2(Math.sin(l) * Math.cos(tilt) - Math.tan(b) * Math.sin(tilt), Math.cos(l)),
                     dec: Math.asin(clamp(Math.sin(b) * Math.cos(tilt) + Math.cos(b) * Math.sin(tilt) * Math.sin(l), -1, 1)) };
        }
        var M = (357.5291 + 0.98560028 * d) * R;
        var sunL = M + (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 102.9372 + 180) * R, s = equatorial(sunL, 0);
        var ml = (218.316 + 13.176396 * d) * R, mm = (134.963 + 13.064993 * d) * R, mf = (93.272 + 13.22935 * d) * R;
        var m = equatorial(ml + 6.289 * R * Math.sin(mm), 5.128 * R * Math.sin(mf)), far = 385001 - 20905 * Math.cos(mm);
        var star = (280.16 + 360.9856235 * d + at.lon) * R, sunH = turn(star - s.ra), moonH = turn(star - m.ra);
        // the moon's lit part, and the direction of its bright side seen from here (from the top, counter-clockwise)
        var apart = Math.acos(clamp(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra), -1, 1));
        var inc = Math.atan2(149598000 * Math.sin(apart), far - 149598000 * Math.cos(apart));
        var limb = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
        var lean = Math.atan2(Math.sin(moonH), Math.tan(lat) * Math.cos(m.dec) - Math.sin(m.dec) * Math.cos(moonH));
        var way = at.lat >= 0 ? 1 : -1;                    // facing south the sun goes from left to right, facing north from right to left
        return {
            sun: { alt: heightOf(lat, s.dec, sunH), side: way * clamp(sunH / Math.max(0.3, halfArc(lat, s.dec)), -1.15, 1.15) },
            moon: { alt: heightOf(lat, m.dec, moonH), side: way * clamp(moonH / Math.max(0.3, halfArc(lat, m.dec)), -1.15, 1.15),
                    lit: (1 + Math.cos(inc)) / 2, inc: inc, limb: limb - lean }
        };
    }
    /* Where it stands in the picture: from side to side, and up with its height (the first degrees count most, as they look) */
    function spot(b) { return { x: 0.5 + 0.4 * b.side, y: HORIZON - 0.66 * (1 - Math.exp(-Math.max(-6, b.alt) / 26)) }; }

    /* ---------- the weather (WMO codes, as weather.js keeps them) ---------- */
    function weatherOf(code) {
        var w = { cover: 0, over: 0, rain: 0, snow: 0, fog: 0, storm: 0, wisps: 0 };
        if (code === undefined || code === null || code === 0) w.wisps = 1;
        else if (code === 1) { w.cover = 0.3; w.wisps = 0.6; }
        else if (code === 2) w.cover = 0.56;
        else if (code === 3) { w.cover = 1; w.over = 0.82; }
        else if (code === 45 || code === 48) { w.fog = 1; w.over = 0.62; w.cover = 0.5; }
        else if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
            w.snow = code === 75 || code === 86 ? 1 : code === 73 ? 0.75 : 0.5; w.cover = 1; w.over = 0.86; w.fog = 0.3;
        } else if (code >= 95) { w.storm = 1; w.rain = 0.9; w.cover = 1; w.over = 1; }
        else if (code >= 51) {
            w.rain = code <= 57 ? 0.4 : code === 65 || code === 67 || code === 82 ? 1 : code === 63 || code === 81 ? 0.75 : 0.55;
            w.cover = 1; w.over = 0.92;
        } else w.cover = 0.5;
        return w;
    }
    function kindOf(w) { return w.storm ? "storm" : w.snow ? "snow" : w.rain ? "rain" : w.fog > 0.5 ? "fog" : w.over ? "clouds" : w.cover ? "partly" : "clear"; }

    function state(t, code, at) {
        if (t === undefined) t = Date.now();
        if (code === undefined) { var now = APL.weather && APL.weather.now ? APL.weather.now() : null; code = now ? now.code : null; }
        var b = bodies(t, at || place()), w = weatherOf(code), alt = b.sun.alt, light = daylight(alt);
        var sky = between(SKY, alt), cl = between(CLOUD, alt), night = 1 - ramp(-13, -5, alt);
        // Overcast: the blue goes, the light with it, a little brighter low down
        if (w.over) {
            var town = 1 - ramp(-10, 2, alt), low = Math.max(light, 0.2);
            var grey = w.storm ? [66, 74, 92] : w.rain ? [116, 128, 146] : w.snow ? [176, 187, 203] : [150, 163, 181];
            grey = mix(grey, [grey[0] * 0.66, grey[1] * 0.8, grey[2] * 1.12], town);            // at night a deep blue, not a grey
            sky = sky.map(function (c, i) {
                var k = low * (w.storm ? 0.55 + 0.5 * AT[i] : 0.78 + 0.34 * AT[i]);
                return mix(mix(c, mix(times(grey, k), c, 0.16), w.over), [70, 66, 84], town * w.over * 0.36 * AT[i] * AT[i]);
            });
            cl = [mix(cl[0], times(mix(grey, [255, 255, 255], w.storm ? 0.1 : 0.42), Math.max(light, 0.27)), w.over),
                  mix(cl[1], times(grey, Math.max(light, 0.2) * (w.storm ? 0.42 : 0.62)), w.over)];
        }
        // The moon lights the clouds a little
        var moonlight = night * b.moon.lit * ramp(-2, 12, b.moon.alt) * (1 - 0.8 * w.over);
        cl[0] = mix(cl[0], [128, 142, 178], 0.3 * moonlight);
        return { t: t, sun: b.sun, moon: b.moon, w: w, kind: kindOf(w), light: light, night: night, sky: sky, cloud: cl, moonlight: moonlight };
    }

    /* The colour at a height of the picture, 0 at its top; below the horizon, a little darker */
    function skyAt(s, y) {
        var v = clamp(y / HORIZON, 0, 1), i = 0;
        while (i < AT.length - 2 && v > AT[i + 1]) i++;
        var t = (v - AT[i]) / (AT[i + 1] - AT[i]);
        // through the neighbours' slopes: no visible line where two parts meet
        t = t + (t * t * (3 - 2 * t) - t) * 0.35;
        return mix(s.sky[i], s.sky[i + 1], clamp(t, 0, 1));
    }
    function stops(s, n) {
        var out = [];
        for (var i = 0; i < n; i++) out.push(skyAt(s, i / (n - 1)));
        return out;
    }

    /* ---------- noise ---------- */
    var NOISE = null, NN = 256;
    function noiseTable() {
        if (NOISE) return NOISE;
        var r = rng(20261229), i;
        NOISE = new Float32Array(NN * NN);
        for (i = 0; i < NOISE.length; i++) NOISE[i] = r();
        return NOISE;
    }
    function noise(T, x, y) {
        var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
        fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        var x0 = ix & 255, x1 = (ix + 1) & 255, y0 = (iy & 255) << 8, y1 = ((iy + 1) & 255) << 8;
        var a = T[y0 + x0], b = T[y0 + x1], c = T[y1 + x0], d = T[y1 + x1];
        return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    }
    function fbm(T, x, y, n) {
        var v = 0, a = 0.5, sum = 0, k;
        for (k = 0; k < n; k++) { v += a * noise(T, x, y); sum += a; a *= 0.5; x = x * 2.03 + 17.3; y = y * 2.01 + 9.1; }
        return v / sum;
    }

    /* ---------- the parts ---------- */
    function glow(x, cx, cy, rx, ry, colour, alpha) {
        if (alpha <= 0.004) return;
        x.save();
        x.translate(cx, cy);
        x.scale(1, ry / rx);
        var g = x.createRadialGradient(0, 0, 0, 0, 0, rx), i;
        for (i = 0; i <= 12; i++) g.addColorStop(i / 12, rgba(colour, alpha * (Math.exp(-4.5 * i * i / 144) - 0.0111)));      // a bell: no edge
        x.fillStyle = g;
        x.fillRect(-rx, -rx, 2 * rx, 2 * rx);
        x.restore();
    }

    function drawSky(x, s) {
        var g = x.createLinearGradient(0, 0, 0, H), n = 40, list = stops(s, n), i;
        for (i = 0; i < n; i++) g.addColorStop(i / (n - 1), rgba(list[i]));
        x.fillStyle = g;
        x.fillRect(0, 0, W, H);
        // The light around the sun, before it rises and after it sets too
        var p = spot(s.sun), alt = s.sun.alt, low = ramp(-9, -1, alt) * (1 - ramp(6, 24, alt)), clear = 1 - 0.86 * s.w.over;
        glow(x, p.x * W, HORIZON * H, W * 0.5, H * 0.34, [246, 132, 62], 0.62 * low * clear * ramp(-6, 0, alt));
        x.globalCompositeOperation = "screen";
        glow(x, p.x * W, HORIZON * H, W * 0.66, H * 0.4, [255, 104, 44], 0.5 * low * clear);
        glow(x, p.x * W, Math.min(p.y, HORIZON) * H, W * 0.3, H * 0.36, mix([255, 176, 96], [190, 210, 235], ramp(3, 20, alt)), (0.12 + 0.4 * low) * ramp(-5, 1, alt) * clear);
        x.globalCompositeOperation = "source-over";
    }

    function starList(s) {
        var r = rng(77), out = [], i;
        for (i = 0; i < 620; i++) {
            var y = Math.pow(r(), 1.15) * HORIZON, m = Math.pow(r(), 5), t = r();
            out.push({ x: r(), y: y, r: 0.55 + 1.25 * m, a: (0.18 + 0.82 * m) * ramp(HORIZON, HORIZON - 0.3, y), group: i % 3,
                       c: t < 0.2 ? [255, 222, 190] : t < 0.45 ? [190, 212, 255] : [244, 247, 255] });
        }
        return out;
    }
    /* group: only one star in three, for the layers of the screen saver that twinkle one after the other */
    function drawStars(x, s, group) {
        var see = s.night * (1 - s.w.over) * (1 - 0.9 * s.w.fog) * (1 - 0.3 * s.moonlight);
        if (see < 0.02) return;
        starList(s).forEach(function (st) {
            if (group !== undefined && st.group !== group) return;
            var px = st.x * W, py = st.y * H;
            if (st.r > 1.25) glow(x, px, py, st.r * 7, st.r * 7, st.c, 0.3 * see * st.a);
            x.fillStyle = rgba(st.c, st.a * see);
            x.beginPath(); x.arc(px, py, st.r, 0, 7); x.fill();
        });
    }
    /* The Milky Way: a band of faint light across the sky, broken by dust */
    function drawMilkyWay(x, s) {
        var see = s.night * (1 - s.w.over) * (1 - 0.75 * s.moonlight) * (1 - 0.5 * s.w.cover);
        if (see < 0.05) return;
        var w = 240, h = 108, c = canvas(w, h), g = c.getContext("2d"), im = g.createImageData(w, h), d = im.data, T = noiseTable(), i = 0, px, py;
        for (py = 0; py < h; py++) for (px = 0; px < w; px++, i += 4) {
            var u = px / w, v = py / h * HORIZON, along = u * 0.86 + v * 0.9, off = v - (0.72 - 0.78 * u) + 0.05 * (noise(T, along * 5, 3) - 0.5);
            var band = Math.exp(-off * off / 0.014), core = Math.exp(-off * off / 0.0026);
            var cloud = fbm(T, u * 9 + 40, v * 13 + 11, 4), dust = ramp(0.46, 0.68, fbm(T, u * 11 + 3, v * 16 + 70, 4));
            var a = (band * 0.55 + core * 0.55) * (0.35 + cloud) * (1 - 0.78 * dust * core) * ramp(HORIZON, HORIZON - 0.26, v);
            d[i] = 172 + 40 * core; d[i + 1] = 176 + 14 * core; d[i + 2] = 214 - 20 * core;
            d[i + 3] = clamp(a * 62 * see, 0, 255);
        }
        g.putImageData(im, 0, 0);
        x.imageSmoothingQuality = "high";
        x.drawImage(c, 0, 0, W, H * HORIZON);
    }

    function drawSun(x, s) {
        var p = spot(s.sun), alt = s.sun.alt, see = ramp(-1.2, 0.8, alt) * (1 - 0.94 * s.w.over);
        if (see < 0.02) return;
        var cx = p.x * W, cy = p.y * H, warm = 1 - ramp(2, 20, alt), core = mix([255, 254, 248], [255, 247, 226], warm);
        x.globalCompositeOperation = "screen";
        glow(x, cx, cy, 400, 400, mix([255, 244, 222], [255, 168, 84], warm), (0.3 + 0.14 * warm) * see);
        glow(x, cx, cy, 130, 130, mix([255, 250, 238], [255, 196, 118], warm), 0.78 * see);
        x.globalCompositeOperation = "source-over";
        glow(x, cx, cy, 54 - 8 * warm, 54 - 8 * warm, core, (0.9 - 0.2 * warm) * see);
        var size = 24 + 5 * warm, g = x.createRadialGradient(cx, cy, size * 0.8, cx, cy, size * 1.12);      // a soft edge
        g.addColorStop(0, rgba(core, see)); g.addColorStop(1, rgba(core, 0));
        x.fillStyle = g;
        x.beginPath(); x.arc(cx, cy, size * 1.12, 0, 7); x.fill();
    }

    /* The moon, lit from where the sun is: each point of the ball by the light it gets */
    function moonPic(s, size) {
        var c = canvas(size, size), g = c.getContext("2d"), im = g.createImageData(size, size), d = im.data, T = noiseTable(), i = 0, px, py;
        var a = s.moon.limb, side = Math.sin(s.moon.inc), front = Math.cos(s.moon.inc), lx = -Math.sin(a) * side, ly = -Math.cos(a) * side, r = size / 2 - 1.5;
        for (py = 0; py < size; py++) for (px = 0; px < size; px++, i += 4) {
            var nx = (px + 0.5 - size / 2) / r, ny = (py + 0.5 - size / 2) / r, q = nx * nx + ny * ny;
            if (q > 1.1) continue;
            var nz = Math.sqrt(Math.max(0, 1 - q)), sunny = nx * lx + ny * ly + nz * front;
            var seas = ramp(0.44, 0.64, fbm(T, nx * 1.6 + 7, ny * 1.6 + 21, 4)), fine = fbm(T, nx * 7 + 90, ny * 7 + 33, 3);
            var lit = Math.pow(clamp(sunny * 1.5 + 0.04, 0, 1), 0.75) * (1 - 0.34 * seas) * (0.88 + 0.24 * fine) + 0.02;
            d[i] = clamp(252 * lit, 0, 255); d[i + 1] = clamp(248 * lit, 0, 255); d[i + 2] = clamp(236 * lit, 0, 255);
            d[i + 3] = 255 * clamp((1 - Math.sqrt(q)) * r + 0.5, 0, 1) * clamp(lit * 3, 0, 1);
        }
        g.putImageData(im, 0, 0);
        return c;
    }
    function drawMoon(x, s) {
        var b = s.moon, see = ramp(-0.5, 5, b.alt) * (1 - 0.94 * s.w.over) * (0.42 + 0.58 * ramp(4, -8, s.sun.alt));
        // By day only a good moon, away from the sun, pale
        if (see < 0.03 || b.lit < 0.02 || (s.sun.alt > 2 && b.lit < 0.3)) return;
        var p = spot(b), cx = p.x * W, cy = p.y * H, night = ramp(2, -9, s.sun.alt);
        x.globalCompositeOperation = "screen";
        glow(x, cx, cy, 380, 380, [120, 140, 190], 0.3 * see * b.lit * night);
        glow(x, cx, cy, 110, 110, [200, 212, 240], 0.34 * see * b.lit * night);
        // On a bright sky the shaded part of the moon is the sky itself: light is only added
        x.globalAlpha = see;
        if (night > 0.6) x.globalCompositeOperation = "source-over";
        x.drawImage(moonPic(s, 76), cx - 38, cy - 38);
        x.globalAlpha = 1;
        x.globalCompositeOperation = "source-over";
    }

    /* The clouds on a canvas of their own: a flat layer of cloud seen from below, so it closes up towards the horizon.
       wide: how many screens wide (the screen saver's drift); done(canvas), a few rows at a time. */
    var GH = 270;
    function clouds(s, wide, done, run) {
        var w = s.w, cover = w.cover, wisps = w.wisps;
        if (!cover && !wisps) { done(null); return; }
        var T = noiseTable(), gw = Math.round(480 * wide), rows = Math.round(GH * HORIZON) + 8, c = canvas(gw, rows), g = c.getContext("2d");
        var F = new Float32Array(gw * rows), drift = s.t / 3600000 % 512, day = Math.floor(s.t / 10800000) % 97, row = 0;
        var limit = 0.66 - 0.36 * cover - 0.12 * w.over, soft = w.over ? 0.38 : 0.17, heavy = w.over;
        function fill(to) {
            for (; row < to; row++) {
                var up = Math.max(0, 1 - row / (GH * HORIZON)), near = 1 / (up * 1.05 + 0.17), v = near * 1.35 + day * 5.1, k = row * gw, px;
                for (px = 0; px < gw; px++) {
                    var u = (px / 480 - 0.5) * 2.5 * near + drift * 1.4, warp = noise(T, u * 0.7 + 50, v * 0.7 + 13) - 0.5;
                    F[k + px] = cover ? fbm(T, u * 1.25 + warp * 0.9, v * 1.7 + warp * 0.6, 6)
                                      : fbm(T, u * 0.55 + v * 0.35 + warp, v * 2.6 - u * 0.5 + warp * 0.5, 5);
                }
            }
        }
        function shade() {
            var im = g.createImageData(gw, rows), d = im.data, p = spot(s.sun), lit = s.cloud[0], dark = s.cloud[1], i = 0, px, py;
            var body = s.sun.alt < -7 && s.moonlight > 0.05 ? spot(s.moon) : p, bx = body.x * 480, by = Math.min(body.y, HORIZON + 0.08) * GH;
            for (py = 0; py < rows; py++) {
                var up = 1 - py / (GH * HORIZON), fade = ramp(-0.02, 0.2, up);
                for (px = 0; px < gw; px++, i += 4) {
                    var f = F[py * gw + px], dn = ramp(limit, limit + soft, f);
                    if (!cover) dn = ramp(0.5, 0.86, f) * 0.5 * wisps;
                    if (dn < 0.004) continue;
                    // towards the light: less cloud there than here, this side is lit
                    var dx = bx - px, dy = by - py, far = Math.sqrt(dx * dx + dy * dy) + 1, sx = clamp(Math.round(px + dx / far * 7), 0, gw - 1), sy = clamp(Math.round(py + dy / far * 7), 0, rows - 1);
                    var l = clamp(0.52 + (f - F[sy * gw + sx]) * (heavy ? 3.2 : 4.6) - (dn - 0.5) * (heavy ? 0.24 : 0.42), 0, 1);
                    var close = Math.exp(-far * far / 5200) * (1 - dn * 0.75) * (1 - heavy);                  // thin cloud in front of the sun glows
                    l = clamp(l + close, 0, 1);
                    d[i] = dark[0] + (lit[0] - dark[0]) * l;
                    d[i + 1] = dark[1] + (lit[1] - dark[1]) * l;
                    d[i + 2] = dark[2] + (lit[2] - dark[2]) * l;
                    d[i + 3] = 255 * dn * fade * (heavy ? 0.9 : cover ? 0.94 : 0.8);
                }
            }
            g.putImageData(im, 0, 0);
            done(c);
        }
        var jobs = [];
        for (var n = 12; n < rows + 12; n += 12) jobs.push(fill.bind(null, Math.min(rows, n)));
        jobs.push(shade);
        run(jobs);
    }
    function drawClouds(x, c, s) {
        if (!c) return;
        if (s.w.storm) {                                        // the light of the storm, inside the cloud
            var r = rng(Math.floor(s.t / 600000) + 5), cx = (0.2 + 0.6 * r()) * W;
            x.globalCompositeOperation = "screen";
            glow(x, cx, 0.36 * H, 560, 330, [150, 150, 235], 0.42);
            x.globalCompositeOperation = "source-over";
        }
        x.imageSmoothingEnabled = true;
        x.imageSmoothingQuality = "high";
        x.drawImage(c, 0, 0, c.width * 4, c.height * 4);
    }

    /* Three lines of far hills in the haze: the place the sky is seen from, always the same */
    function drawHills(x, s) {
        var T = noiseTable(), snow = s.w.snow, fog = s.w.fog, alt = s.sun.alt;
        var dusk = ramp(-14, -4, alt) * (1 - ramp(6, 18, alt)) * (1 - s.w.over);                   // evening and morning: violet, darker
        var haze = mix(skyAt(s, HORIZON), skyAt(s, 0.62 - 0.26 * dusk), 0.2 + 0.3 * dusk);
        var ink = mix(mix([62, 34, 104], [22, 62, 72], ramp(2, 20, alt)), [205, 214, 226], 0.8 * snow);
        ink = mix(times(ink, 0.14 + 0.86 * s.light), s.cloud[1], 0.12);
        [[0.785, 0.075, 2.1, 5.3, 0.3], [0.85, 0.085, 3.0, 31.7, 0.56], [0.925, 0.1, 2.3, 62.1, 0.86]].forEach(function (l, n) {
            var px, top = 1;
            x.beginPath();
            x.moveTo(0, H);
            for (px = 0; px <= W; px += 6) {
                var u = px / W * l[2] + l[3], y = l[0] + l[1] * (0.5 - fbm(T, u, l[3], n === 0 ? 6 : 5)) * 1.7;
                top = Math.min(top, y);
                x.lineTo(px, y * H);
            }
            x.lineTo(W, H);
            x.closePath();
            var deep = (l[4] + (1 - l[4]) * 0.42 * dusk) * (1 - 0.62 * fog), g = x.createLinearGradient(0, top * H, 0, Math.min(1, l[0] + 0.13) * H);
            g.addColorStop(0, rgba(mix(haze, ink, deep)));
            g.addColorStop(1, rgba(mix(haze, ink, deep * (n === 2 ? 0.92 : 0.5))));
            x.fillStyle = g;
            x.fill();
        });
    }

    function drawFog(x, s) {
        var f = s.w.fog;
        if (!f) return;
        var T = noiseTable(), w = 240, h = 135, c = canvas(w, h), g = c.getContext("2d"), im = g.createImageData(w, h), d = im.data, i = 0, px, py;
        var col = mix(s.cloud[0], skyAt(s, 0.74), 0.35), t = s.t / 3600000 % 256;
        for (py = 0; py < h; py++) for (px = 0; px < w; px++, i += 4) {
            var v = py / h, n = fbm(T, px / w * 2.6 + t, v * 7 + 4, 4);
            d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2];
            d[i + 3] = 255 * f * clamp(ramp(0.12, 0.86, v) * (0.5 + 0.75 * n), 0, 0.93);
        }
        g.putImageData(im, 0, 0);
        x.imageSmoothingQuality = "high";
        x.drawImage(c, 0, 0, W, H);
    }

    /* depth: 0 far and fine, 1 near. A tile that repeats every screen height (the screen saver makes it fall) */
    function drawRain(x, s, depth, amount, slant) {
        var r = rng(900 + depth * 7), n = Math.round(amount * (depth ? 110 : 330)), col = mix([214, 226, 244], s.cloud[0], 0.3), lean = slant === undefined ? 0.13 : slant, i, k;
        col = times(col, 0.6 + 0.4 * s.light);
        x.lineCap = "round";
        for (i = 0; i < n; i++) {
            var px = r() * (W + 200) - 40, py = r() * H, len = (depth ? 70 : 26) * (0.7 + 0.7 * r()), a = (depth ? 0.34 : 0.3) * (0.4 + 0.6 * r());
            x.lineWidth = depth ? 1.9 : 1.1;
            for (k = 0; k < 2; k++) {                             // over the bottom edge: again at the top
                var y0 = py - k * H, g = x.createLinearGradient(px, y0, px - len * lean, y0 + len);
                if (k && y0 + len < 0) break;
                g.addColorStop(0, rgba(col, 0));
                g.addColorStop(0.75, rgba(col, a));
                g.addColorStop(1, rgba(col, a * 0.6));
                x.strokeStyle = g;
                x.beginPath(); x.moveTo(px, y0); x.lineTo(px - len * lean, y0 + len); x.stroke();
            }
        }
    }
    function drawSnow(x, s, depth, amount) {
        var r = rng(300 + depth * 11), n = Math.round(amount * [420, 150, 34][depth]), size = [1.5, 3.6, 10][depth], i, k;
        var col = mix([255, 255, 255], s.cloud[0], 0.25 * (1 - s.light)), a = [0.62, 0.74, 0.3][depth] * (0.5 + 0.5 * s.light);
        for (i = 0; i < n; i++) {
            var px = r() * W, py = r() * H, z = size * (0.55 + 0.9 * r()), al = a * (0.5 + 0.5 * r());
            for (k = -1; k <= 1; k++) {
                if (py + k * H < -2 * z || py + k * H > H + 2 * z) continue;
                glow(x, px, py + k * H, z * 1.9, z * 1.9, col, al);
            }
        }
    }

    /* A fine grain over everything: a smooth sky has fewer shades than lines on a screen, and showed bands (seen most in a dark
       blue one). Strong enough to go through the JPEG. */
    var grainTile = null;
    function drawGrain(x) {
        if (!grainTile) {
            grainTile = canvas(256, 256);
            var g = grainTile.getContext("2d"), im = g.createImageData(256, 256), d = im.data, r = rng(4242), i;
            for (i = 0; i < d.length; i += 4) {
                var v = r() + r() - 1;                            // most points hardly change
                d[i] = d[i + 1] = d[i + 2] = v > 0 ? 255 : 0;
                d[i + 3] = Math.round(Math.abs(v) * (v > 0 ? 7 : 12));
            }
            g.putImageData(im, 0, 0);
        }
        x.fillStyle = x.createPattern(grainTile, "repeat");
        x.fillRect(0, 0, W, H);
    }
    function drawEdges(x, s) {
        var g = x.createRadialGradient(W / 2, H * 0.52, H * 0.55, W / 2, H * 0.52, W * 0.66);
        g.addColorStop(0, "rgba(0,0,10,0)");
        g.addColorStop(1, "rgba(0,0,10," + (0.16 + 0.08 * s.night).toFixed(3) + ")");
        x.fillStyle = g;
        x.fillRect(0, 0, W, H);
    }

    /* Jobs one after the other, the screen free to draw and to answer a key between two */
    function runner(alive) {
        return function run(jobs, then) {
            (function next() {
                if (alive && !alive()) return;
                var t0 = Date.now();
                while (jobs.length && Date.now() - t0 < 12) jobs.shift()();
                if (jobs.length) global.setTimeout(next, 8);
                else if (then) then();
            })();
        };
    }

    /* The whole sky on one canvas: done(canvas). alive() false: given up on the way. */
    function paint(s, done, alive) {
        var run = runner(alive), c = canvas(W, H), x = c.getContext("2d");
        run([function () { drawSky(x, s); }, function () { drawMilkyWay(x, s); }, function () { drawStars(x, s); },
             function () { drawSun(x, s); drawMoon(x, s); }], function () {
            clouds(s, 1, function (cl) {
                run([function () { drawClouds(x, cl, s); }, function () { drawHills(x, s); }, function () { drawFog(x, s); },
                     function () { if (s.w.rain) { drawRain(x, s, 0, s.w.rain); drawRain(x, s, 1, s.w.rain); } },
                     function () { if (s.w.snow) { drawSnow(x, s, 0, s.w.snow); drawSnow(x, s, 1, s.w.snow); drawSnow(x, s, 2, s.w.snow); } },
                     function () { drawEdges(x, s); drawGrain(x); }], function () { done(c); });
            }, run);
        });
    }

    /* ---------- as the wallpaper ----------
       A picture drawn every ten minutes, every three while the sun rises or sets, and when the weather changes; only
       with the launcher on screen. Its gradient alone stands in for it the first second. */
    var url = "", made = null, busy = false, asked = false, first = null;
    function walls() { return (sys.pref("shelfArt") === "wall" || !!(APL.simple && APL.simple.on())) && sys.pref("shelfWall") === "sky"; }
    function used() { return walls() || sys.pref("screensaverStyle") === "sky"; }
    function hexOf(c) { return "#" + c.map(function (v) { var h = Math.round(v).toString(16); return h.length < 2 ? "0" + h : h; }).join(""); }
    function wall() {
        if (url) return { id: "sky", name: "", url: url };
        if (!first || Date.now() - first.at > 300000) {
            var list = stops(state(), 6).map(hexOf);
            first = { at: Date.now(), stops: list, css: "linear-gradient(180deg, " + list.join(", ") + ")" };
        }
        // After the Home Screen's own start: drawing takes a second or two on a slow screen
        if (!asked) { asked = true; global.setTimeout(function () { asked = false; draw(); }, 1200); }
        return { id: "sky", name: "", css: first.css, stops: first.stops };
    }
    /* Nobody at the remote: making the picture of the canvas is one step that can't be cut (0.45 s with a processor six
       times slower than a PC's), and a move in the dock would wait for it. Thirty seconds at most, then all the same */
    var lastKey = 0;
    document.addEventListener("keydown", function () { lastKey = Date.now(); }, true);
    function quiet(then, tries) {
        if (Date.now() - lastKey > 2500 || tries > 30) then();
        else global.setTimeout(function () { quiet(then, (tries || 0) + 1); }, 1000);
    }
    function draw() {
        // Not under the screen saver: it is drawn when it stops (screensaver.js)
        if (busy || document.hidden || !walls() || (APL.screensaver && APL.screensaver.isActive())) return;
        busy = true;
        var s = state(), code = codeNow(), alive = function () { if (!document.hidden && walls()) return true; busy = false; return false; };
        quiet(function () { if (alive()) paint(s, function (c) { quiet(function () { keepPicture(c, s, code); }); }, alive); });
    }
    function keepPicture(c, s, code) {
        c.toBlob(function (blob) {
            var old = url;
            busy = false;
            c.width = c.height = 1;                                                // its 8 MB, at once
            if (!blob || !walls()) return;
            url = global.URL.createObjectURL(blob);
            made = { at: Date.now(), code: code, sun: s.sun.alt };                 // the weather it was drawn in, not the one of now
            if (old) {
                APL.wallChange.repaint();
                global.setTimeout(function () { global.URL.revokeObjectURL(old); }, 6000);
            } else if (APL.restyleArt) APL.restyleArt();
        }, "image/jpeg", 0.93);
    }
    function codeNow() { var w = APL.weather && APL.weather.now ? APL.weather.now() : null; return w ? w.code : null; }
    function tick() {
        if (!walls()) {                                                           // another wallpaper was chosen
            if (url) { var old = url; url = ""; made = null; global.setTimeout(function () { global.URL.revokeObjectURL(old); }, 6000); }
            return;
        }
        if (!made || made.code !== codeNow() || Date.now() - made.at > (Math.abs(made.sun) < 9 ? 3 : 10) * 60000 - 5000) draw();
    }
    function weather() { if (walls() && made && made.code !== codeNow()) draw(); }
    /* Chosen in Settings, as the wallpaper or the screen saver: without a city the sun is the time zone's and the sky clear */
    function chosen() {
        if (!APL.weather) return;
        if (!APL.weather.place()) APL.toast(APL.t("For the weather outside, choose your city in Appearance › Weather."));
        else if (!APL.weather.now()) APL.weather.refresh();
    }

    APL.sky = {
        wall: wall, used: used, tick: tick, weather: weather, chosen: chosen,
        state: state, paint: paint, stops: stops, bodies: bodies, W: W, H: H, HORIZON: HORIZON, runner: runner, rgba: rgba, canvas: canvas,
        parts: { sky: drawSky, stars: drawStars, milkyWay: drawMilkyWay, sun: drawSun, moon: drawMoon, clouds: clouds, drawClouds: drawClouds,
                 hills: drawHills, fog: drawFog, rain: drawRain, snow: drawSnow, grain: drawGrain, edges: drawEdges }
    };
})(window);
