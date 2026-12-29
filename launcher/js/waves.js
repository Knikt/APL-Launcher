/* ============================================================
   waves.js - the launcher's drawn wallpapers (2.1): soft folds of
   color, drawn on the screen from a few numbers, nothing downloaded.

   APL.waves.list()              [{ id: "drawn:ember", name, css, stops, free }]
   APL.waves.wall(id)            for genart.js current(): its gradient the first second,
                                 then the picture; null for an id of nobody
   APL.waves.paint(x, w, h, id)  drawn at once, at any size (the small ones of the page of styles)

   They come with Supporter (js/styles.js); without it, the free gradient
   closest to the one chosen stands in for it, and the choice is kept.
   The picture is drawn once and stays in the icon looks' database.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL;
    var W = 1920, H = 1080, V = 1;
    /* bottom and top of the ground, then each fold from the back to the front: [its light, its depth]. seed: their shape */
    var ALL = {
        midnight: { name: "Midnight", free: "grad:blue",     seed: 3,  ground: ["#0b1030", "#1b2358"], folds: [["#3a49a8", "#141a48"], ["#2b3790", "#0f1438"], ["#4a3f9e", "#120f36"], ["#1f2a70", "#090c26"], ["#141a4a", "#05071a"]] },
        silk:     { name: "Silk",     free: "grad:purple",   seed: 11, ground: ["#3f63b8", "#7f9fe6"], folds: [["#a9b6f2", "#5a72c8"], ["#c3a6e8", "#6d63b8"], ["#eab0c8", "#8b63a8"], ["#f0b49a", "#a5648a"], ["#c98a96", "#5e4a86"]] },
        ember:    { name: "Ember",    free: "grad:sunset",   seed: 7,  ground: ["#2a0a10", "#5a1a18"], folds: [["#d8552a", "#5a1418"], ["#f08a34", "#7a2216"], ["#c43c22", "#4a0f14"], ["#8e2418", "#2c0a0e"], ["#5a1614", "#160608"]] },
        lagoon:   { name: "Lagoon",   free: "grad:mint",     seed: 19, ground: ["#04283c", "#0c5a74"], folds: [["#2aa0b4", "#0a4a62"], ["#4cc4c4", "#0d5a6c"], ["#1c86a4", "#083a54"], ["#125f80", "#05283e"], ["#0c4260", "#031826"]] },
        orchid:   { name: "Orchid",   free: "grad:purple",   seed: 23, ground: ["#2a0e44", "#5c2a7c"], folds: [["#b45cc8", "#4a1c70"], ["#e07ab4", "#6a2478"], ["#9a44b0", "#3a1460"], ["#6c2c90", "#240c44"], ["#46206c", "#14072a"]] },
        graphite: { name: "Graphite", free: "grad:graphite", seed: 31, ground: ["#1a1b20", "#3c3e46"], folds: [["#7c7f8a", "#2c2e36"], ["#9a9da8", "#34363e"], ["#62656f", "#22242a"], ["#44464f", "#17181d"], ["#2b2d34", "#0c0d10"]] }
    };

    function canvas(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
    function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
    function rgb(h) { return [0, 1, 2].map(function (i) { return parseInt(h.substr(1 + i * 2, 2), 16); }); }

    /* The jobs of a drawing, a band of the picture each, so that a slow screen answers its remote in between.
       A pixel is on the fold nearest the front whose crest is above it: lit at its crest, deeper further down, in the
       shadow of the fold in front, with the slow sheen of a fabric. */
    function jobs(x, w, h, p) {
        var r = rng(p.seed * 7919), n = p.folds.length, im = x.createImageData(w, h), d = im.data, list = [], BANDS = Math.max(1, Math.round(h / 20)), i;
        var g0 = rgb(p.ground[1]), g1 = rgb(p.ground[0]), fall = new Float32Array(1025), dark = new Float32Array(1025), wave = new Float32Array(1024), folds;
        for (i = 0; i <= 1024; i++) { fall[i] = 1 - Math.exp(-i / 1024 * 3.4); dark[i] = 0.52 * Math.exp(-i / 1024 * 15) + 0.1 * Math.exp(-i / 1024 * 60); }
        for (i = 0; i < 1024; i++) wave[i] = Math.sin(i / 1024 * Math.PI * 2);
        folds = p.folds.map(function (f, k) {
            var y0 = 0.16 + k * 0.74 / n, a = 0.075 + r() * 0.075, b = 0.02 + r() * 0.03, q1 = 3.2 + r() * 2.4, q2 = 7 + r() * 3.6, u = r() * 6.28, v = r() * 6.28, lean = (r() - 0.45) * 0.36;
            var y = new Float32Array(w), flat = new Float32Array(w), glow = new Float32Array(w), lit = 0.12 + r() * 0.76, m, z, sl;
            for (m = 0; m < w; m++) {
                z = m / w;
                y[m] = y0 + a * Math.sin(q1 * z + u) + b * Math.sin(q2 * z + v) + lean * (z - 0.5);
                sl = (a * q1 * Math.cos(q1 * z + u) + b * q2 * Math.cos(q2 * z + v) + lean) * h / w;
                flat[m] = 1 / Math.sqrt(1 + sl * sl);                                // across the fold, not down the screen
                glow[m] = Math.exp(-Math.pow((z - lit) / 0.3, 2));
            }
            return { y: y, flat: flat, glow: glow, a: rgb(f[0]), b: rgb(f[1]), at: r() * 1024, far: 0.42 + r() * 0.2 };
        });
        function shade(out, m, z, k) {
            var f = k < 0 ? null : folds[k], next = 9, j, v, t, g, c;
            for (j = k + 1; j < n; j++) { v = (folds[j].y[m] - z) * folds[j].flat[m]; if (v >= 0 && v < next) next = v; }
            v = 1 - dark[next >= 1 ? 1024 : next * 1024 | 0] * (next < 0.6 ? 1 : 0);
            if (!f) { t = Math.min(1, z * 1.1 + m / w * 0.3); for (c = 0; c < 3; c++) out[c] = (g0[c] + (g1[c] - g0[c]) * t) * v; return; }
            t = Math.max(0, (z - f.y[m]) * f.flat[m]);
            g = f.glow[m] * Math.exp(-t * 9);
            j = fall[Math.min(1024, t / f.far * 1024 | 0)] - f.glow[m] * 0.2;
            j += 0.055 * wave[(f.at + t * 2600 + 210 * wave[(m / w * 900 + f.at) & 1023]) & 1023] * (1 - j * 0.5);       // the sheen
            j = j < 0 ? 0 : j > 1 ? 1 : j;
            for (c = 0; c < 3; c++) out[c] = (f.a[c] + (f.b[c] - f.a[c]) * j + (255 - f.a[c]) * g * 0.32) * (v + (1 - v) * f.b[c] / 700);       // a shadow keeps some of the color
        }
        function band(from, to) {
            return function () {
                var one = [0, 0, 0], two = [0, 0, 0], l, m, z, k, o, e, c;
                for (l = from; l < to; l++) {
                    z = l / h; o = l * w * 4;
                    for (m = 0; m < w; m++, o += 4) {
                        for (k = n - 1; k >= 0 && z < folds[k].y[m]; k--);
                        shade(one, m, z, k);
                        e = k < 0 ? 1 : (z - folds[k].y[m]) * h * folds[k].flat[m] * 0.8;           // the edge is shared by two folds
                        if (e < 1) {
                            for (c = k - 1; c >= 0 && z < folds[c].y[m]; c--);
                            shade(two, m, z, c);
                            one[0] = two[0] + (one[0] - two[0]) * e; one[1] = two[1] + (one[1] - two[1]) * e; one[2] = two[2] + (one[2] - two[2]) * e;
                        }
                        d[o] = one[0]; d[o + 1] = one[1]; d[o + 2] = one[2]; d[o + 3] = 255;
                    }
                }
            };
        }
        for (i = 0; i < BANDS; i++) list.push(band(Math.round(i * h / BANDS), Math.round((i + 1) * h / BANDS)));
        list.push(function () { x.putImageData(im, 0, 0); });
        return list;
    }
    function def(id) { var m = /^drawn:([a-z]+)$/.exec(String(id || "")); return m && Object.prototype.hasOwnProperty.call(ALL, m[1]) ? ALL[m[1]] : null; }
    function paint(x, w, h, id) { var p = def(id); if (p) jobs(x, w, h, p).forEach(function (j) { j(); }); }
    function stopsOf(p) { return [p.ground[1], p.folds[1][0], p.folds[2][1], p.folds[4][1]]; }

    function entry(id) {
        var p = def(id), s = stopsOf(p);
        return { id: id, name: APL.t(p.name), stops: s, css: "linear-gradient(180deg, " + s.join(", ") + ")", free: p.free };
    }
    function list() { return Object.keys(ALL).map(function (k) { return entry("drawn:" + k); }); }

    /* ---------- the picture ---------- */
    var urls = {}, busy = "";
    function wall(id) {
        if (!def(id)) return null;
        var w = entry(id);
        if (urls[id]) return { id: id, name: w.name, url: urls[id] };
        ready(id);
        return w;
    }
    function current(id) { return APL.sys.pref("shelfArt") === "wall" && APL.sys.pref("shelfWall") === id; }
    function ready(id) {
        if (busy === id) return;
        busy = id;
        var key = "wall" + V + ":" + id, store = APL.iconLook.store;
        function shown(blob) {
            if (busy === id) busy = "";
            if (!blob) return;
            Object.keys(urls).forEach(function (k) { if (k !== id && !current(k)) { global.URL.revokeObjectURL(urls[k]); delete urls[k]; } });
            urls[id] = global.URL.createObjectURL(blob);
            if (current(id) && APL.wallChange) APL.wallChange.repaint();
        }
        store.get(key, function (blob) {
            if (blob) { shown(blob); return; }
            var alive = function () { return busy === id; }, all = canvas(W, H), x = all.getContext("2d");
            // the grain hides the steps of a gradient
            APL.sky.runner(alive)(jobs(x, W, H, def(id)).concat([function () { APL.sky.parts.grain(x); }]), function () {
                all.toBlob(function (b) { all.width = 1; if (b) store.put(key, b); shown(b); }, "image/jpeg", 0.93);
            });
        });
    }

    APL.waves = { list: list, entry: entry, has: function (id) { return !!def(id); }, wall: wall, paint: paint };
})(window);
