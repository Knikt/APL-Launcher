/* ============================================================
   iconlook.js - icon looks (2.1, Supporter): Default, Dark, Clear and
   Tinted, as on Apple's Home Screen since iOS 26 and tvOS 26.

   A tile's picture is taken apart once, on a canvas: its ground (a flat
   color, a gradient, a transparent icon's nothing) and the mark on it.
     dark    the mark in its colors on a dark ground; a white mark on a
             colored ground takes that color, as Apple's own icons do
     clear   the mark in white over a pane of glass, the wallpaper behind
     tinted  the mark in one color on the same color, very dark
   The picture made has the mark alone. The ground is the page's
   (css/styles.css), so one picture does for both appearances and for the
   focused tile. Artwork that can't be taken apart (a photo, a poster) is
   darkened or tinted as a whole.

   Drawn once per app, look and artwork, kept in the page's own database
   (300 pictures at most, about 6 KB each); the Home Screen then only shows
   pictures, no filter runs on it. Tiles not drawn yet turn one after the
   other, the ones on the screen first.

   The person's own choice always wins: an icon from Change Icon
   (appstyle.js), then one from an icon pack (iconpack.js), are shown as
   they are.

   APL.iconLook.set(look, tint)   the look of the whole Home Screen, now
   APL.iconLook.dress(card, app)  a tile's card (launcher.js makeTile)
   APL.iconLook.css(app)          its background, for a folder's miniature
   APL.iconLook.mini(app, look, tint, w, h)   a small canvas (styles.js)
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var READ = { willReadFrequently: true };        // read back at once: kept off the GPU (genart.js)

    function canvas(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function luma(r, g, b) { return 0.299 * r + 0.587 * g + 0.114 * b; }
    /* The light a color gives, 0 to 1, for contrasts */
    function light(r, g, b) {
        function f(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    }
    function toHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2, h = 0, s = 0;
        if (d) {
            s = d / (1 - Math.abs(2 * l - 1));
            h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
        }
        return [h * 60, s, l];
    }
    function toRgb(h, s, l) {
        var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
        var v = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        return [(v[0] + m) * 255, (v[1] + m) * 255, (v[2] + m) * 255];
    }
    function hexRgb(h) { var v = parseInt(String(h || "").replace("#", ""), 16) || 0; return [v >> 16, (v >> 8) & 255, v & 255]; }
    function rgbHex(c) { return c.map(function (v) { v = Math.round(clamp(v, 0, 255)).toString(16); return v.length < 2 ? "0" + v : v; }).join(""); }
    /* The same color, light enough to be read on a dark tile */
    function lift(c, least) {
        var q = toHsl(c[0], c[1], c[2]), n = 0;
        while (light(c[0], c[1], c[2]) < least && n++ < 40) { q[2] += (1 - q[2]) * 0.06; c = toRgb(q[0], q[1], q[2]); }
        return c;
    }

    /* ---------- one tile's picture taken apart ---------- */
    /* The artwork on a 5:3 canvas. A square icon stands in the middle, its own edge continued on both sides; one with
       round corners (a phone's icon: a full square seen through nothing) is cut to its inside, its ground fills the tile. */
    function lay(img, w, h) {
        var c = canvas(w, h), x = c.getContext("2d", READ), iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        if (!iw || !ih) return null;
        x.imageSmoothingEnabled = true;
        x.imageSmoothingQuality = "high";
        if (Math.abs(iw / ih - w / h) < 0.12) { x.drawImage(img, 0, 0, w, h); return { c: c, x: x }; }
        var box = plate(img, iw, ih), sx = 0, sy = 0, sw = iw, sh = ih;
        if (box) {
            sx = box.x; sy = box.y; sw = box.w; sh = box.h;
            x.fillStyle = "rgb(" + box.c.map(Math.round).join(",") + ")";
            x.fillRect(0, 0, w, h);
        }
        var k = Math.min(w / sw, h / sh), dw = sw * k, dh = sh * k, dx = (w - dw) / 2, dy = (h - dh) / 2;
        if (!box) {
            // its first and last columns carried to the sides (nothing when they are transparent)
            if (dx > 1) { x.drawImage(img, sx, sy, 1, sh, 0, dy, dx + 1, dh); x.drawImage(img, sx + sw - 1, sy, 1, sh, dx + dw - 1, dy, dx + 1, dh); }
            if (dy > 1) { x.drawImage(img, sx, sy, sw, 1, dx, 0, dw, dy + 1); x.drawImage(img, sx, sy + sh - 1, sw, 1, dx, dy + dh - 1, dw, dy + 1); }
        }
        x.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
        return { c: c, x: x, square: true };
    }
    /* An icon whose corners are cut out of a full square: that square (a little inside it) and its edge's color */
    function plate(img, iw, ih) {
        var n = 64, c = canvas(n, n), x = c.getContext("2d", READ), d, i, px, py, a = [n, n, -1, -1], full = 0;
        x.drawImage(img, 0, 0, n, n);
        d = x.getImageData(0, 0, n, n).data;
        for (py = 0; py < n; py++) for (px = 0; px < n; px++) {
            if (d[(py * n + px) * 4 + 3] < 128) continue;
            full++;
            if (px < a[0]) a[0] = px; if (px > a[2]) a[2] = px; if (py < a[1]) a[1] = py; if (py > a[3]) a[3] = py;
        }
        var bw = a[2] - a[0] + 1, bh = a[3] - a[1] + 1;
        if (bw < 24 || bh < 24 || Math.abs(bw - bh) > 6 || full > n * n * 0.985 || full < bw * bh * 0.84) return null;
        // the middles of its four sides: one color, or it is no plate but a round mark
        var s = [0, 0, 0], got = [], m, t;
        for (t = -5; t <= 5; t++) [[a[0] + 2, (a[1] + a[3] >> 1) + t], [a[2] - 2, (a[1] + a[3] >> 1) + t], [(a[0] + a[2] >> 1) + t, a[1] + 2], [(a[0] + a[2] >> 1) + t, a[3] - 2]].forEach(function (p) {
            i = (p[1] * n + p[0]) * 4;
            got.push([d[i], d[i + 1], d[i + 2]]);
        });
        got.forEach(function (p) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; });
        s = s.map(function (v) { return v / got.length; });
        m = 0.05 * bw;
        return { x: (a[0] + m) * iw / n, y: (a[1] + m) * ih / n, w: (bw - 2 * m) * iw / n, h: (bh - 2 * m) * ih / n, c: s };
    }

    /* The ground as a smooth surface: each channel a + bx + cy + dxy + exx + fyy, fitted to the pixels that agree with it,
       starting from the tile's edges (a flat color, a gradient at any angle, a soft light in the middle all follow it). */
    function solve(A, B) {                                    // 6 equations, three right-hand sides
        var n = 6, i, j, k, p, f, t;
        for (i = 0; i < n; i++) {
            p = i;
            for (j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
            if (Math.abs(A[p][i]) < 1e-9) return null;
            t = A[i]; A[i] = A[p]; A[p] = t; t = B[i]; B[i] = B[p]; B[p] = t;
            for (j = 0; j < n; j++) {
                if (j === i) continue;
                f = A[j][i] / A[i][i];
                for (k = i; k < n; k++) A[j][k] -= f * A[i][k];
                for (k = 0; k < 3; k++) B[j][k] -= f * B[i][k];
            }
        }
        return B.map(function (r, m) { return [r[0] / A[m][m], r[1] / A[m][m], r[2] / A[m][m]]; });
    }
    function fit(pts) {
        var A = [], B = [], i, j, k, v;
        for (i = 0; i < 6; i++) { A.push([0, 0, 0, 0, 0, 0]); B.push([0, 0, 0]); }
        for (k = 0; k < pts.length; k++) {
            v = basis(pts[k][0], pts[k][1]);
            for (i = 0; i < 6; i++) {
                for (j = 0; j < 6; j++) A[i][j] += v[i] * v[j];
                B[i][0] += v[i] * pts[k][2]; B[i][1] += v[i] * pts[k][3]; B[i][2] += v[i] * pts[k][4];
            }
        }
        for (i = 0; i < 6; i++) A[i][i] += 1e-6 * pts.length;
        return pts.length > 20 ? solve(A, B) : null;
    }
    function basis(x, y) { return [1, x, y, x * y, x * x, y * y]; }
    function at(m, x, y) {
        var v = basis(x, y), o = [0, 0, 0], i;
        for (i = 0; i < 6; i++) { o[0] += v[i] * m[i][0]; o[1] += v[i] * m[i][1]; o[2] += v[i] * m[i][2]; }
        return o;
    }
    function off(m, p) { var g = at(m, p[0], p[1]); return Math.max(Math.abs(g[0] - p[2]), Math.abs(g[1] - p[3]), Math.abs(g[2] - p[4])); }

    /* apart(): { w, h, whole: true } for artwork that has no ground, or
       { a: how much of each pixel is the mark (0 to 255), t: its tone (0 to 255, how strongly it stands out), rgb: its color, ground } */
    function apart(img, w, h) {
        var next = begin(img, w, h);
        while (typeof next === "function") next = next();
        return next;
    }
    /* The same in four steps, each giving the next one: the page breathes between them (make) */
    function begin(img, w, h) {
        var laid = lay(img, w, h);
        if (!laid) return null;
        var im = laid.x.getImageData(0, 0, w, h), d = im.data, n = w * h, out = { w: w, h: h, d: d }, i, j, x, y, p, ring = [], clear = 0, edge = 0;
        var step = Math.max(1, Math.round(w / 100)), inset = Math.max(1, Math.round(w / 170));
        function take(px, py, into) {
            var k = (py * w + px) * 4;
            into.push([px / w * 2 - 1, py / h * 2 - 1, d[k], d[k + 1], d[k + 2], d[k + 3]]);
        }
        for (x = inset; x < w - inset; x += step) { take(x, inset, ring); take(x, h - 1 - inset, ring); }
        for (y = inset; y < h - inset; y += step) { take(inset, y, ring); take(w - 1 - inset, y, ring); }
        edge = ring.length;
        ring.forEach(function (r) { if (r[5] < 60) clear++; });
        var see = clear > edge * 0.5, model = null, alpha = new Uint8ClampedArray(n), tone = new Uint8ClampedArray(n);
        if (!see) {
            var solid = ring.filter(function (r) { return r[5] > 200; }), good = 0;
            model = fit(solid);
            // twice more: the edge without what doesn't follow it (a mark that touches the border), then the whole tile's pixels that do
            if (model) model = fit(solid.filter(function (r) { return off(model, r) < 34; })) || model;
            if (model) {
                solid.forEach(function (r) { if (off(model, r) < 26) good++; });
                if (good < edge * 0.72) model = null;
            }
            if (model) {
                var all = [];
                for (y = inset; y < h; y += step * 2) for (x = inset; x < w; x += step * 2) take(x, y, all);
                all = all.filter(function (r) { return r[5] > 200 && off(model, r) < 18; });
                model = fit(all.concat(solid.filter(function (r) { return off(model, r) < 26; }))) || model;
            }
            if (!model) { out.whole = true; return out; }
        }
        // the ground's color, at the middle: what a white mark takes when dark
        var g0 = see ? [0, 0, 0] : at(model, 0, 0).map(function (v) { return clamp(v, 0, 255); }), gl = luma(g0[0], g0[1], g0[2]);
        out.see = see;
        out.ground = g0;

        return function () {
        /* How far each pixel is from the ground under it, worked out row by row (the surface is a parabola along a row) */
        var far = new Uint8ClampedArray(n), lum = new Int16Array(n), gx, gy, gr, gg, gb, r, g, b, dl, k0, k1, k2;
        for (y = 0, i = 0, j = 0; y < h; y++) {
            gy = y / h * 2 - 1;
            if (!see) { k0 = [0, 1, 2].map(function (q) { return model[0][q] + model[2][q] * gy + model[5][q] * gy * gy; }); k1 = [0, 1, 2].map(function (q) { return model[1][q] + model[3][q] * gy; }); k2 = model[4]; }
            for (x = 0; x < w; x++, i++, j += 4) {
                r = d[j]; g = d[j + 1]; b = d[j + 2];
                if (see) { far[i] = d[j + 3]; lum[i] = luma(r, g, b); continue; }
                gx = x / w * 2 - 1;
                gr = k0[0] + (k1[0] + k2[0] * gx) * gx; gg = k0[1] + (k1[1] + k2[1] * gx) * gx; gb = k0[2] + (k1[2] + k2[2] * gx) * gx;
                dl = Math.max(Math.abs(r - gr), Math.abs(g - gg), Math.abs(b - gb));
                far[i] = dl * d[j + 3] / 255;
                lum[i] = luma(r - gr, g - gg, b - gb);
            }
        }

        return function () {
        /* The ground as the eye follows it: from the edges inwards, as long as nothing changes sharply. A soft light, a glow, a
           shadow around the mark belong to the ground even where they left the smooth surface. */
        var STEP = 4, out0 = new Uint8Array(n), todo = new Int32Array(n), head = 0, tail = 0;
        function near(to, from) {
            if (out0[to]) return;
            if (see) { if (d[to * 4 + 3] > 40) return; }
            else {
                var a = to * 4, c = from * 4;
                if (far[to] > 96 || Math.abs(d[a] - d[c]) > STEP || Math.abs(d[a + 1] - d[c + 1]) > STEP || Math.abs(d[a + 2] - d[c + 2]) > STEP) return;
            }
            out0[to] = 1;
            todo[tail++] = to;
        }
        function start(k) { if (!out0[k] && (see ? d[k * 4 + 3] < 40 : far[k] < 26)) { out0[k] = 1; todo[tail++] = k; } }
        for (x = 0; x < w; x++) { start(x); start(n - w + x); }
        for (y = 0; y < h; y++) { start(y * w); start(y * w + w - 1); }
        while (head < tail) {
            p = todo[head++]; x = p % w;
            if (x > 0) near(p - 1, p);
            if (x < w - 1) near(p + 1, p);
            if (p >= w) near(p - w, p);
            if (p < n - w) near(p + w, p);
        }

        return function () {
        /* The mark: what stands out. Its full strength is its own (a pale mark on a pale ground is whole all the same). */
        var hist = new Uint32Array(256), sum = 0, up = 0, down = 0, top = 0, acc = 0;
        for (i = 0; i < n; i++) if (!out0[i] && far[i] > 20) { hist[far[i]]++; sum++; if (lum[i] > 12) up += far[i]; else if (lum[i] < -12) down += far[i]; }
        // too little, too much, or lit from behind by a glow of its own (Vetro's rings, Sony LIV): cut out, it would have ragged edges
        for (i = 0, acc = 0; i < n; i += 3) if (out0[i] && far[i] > 45) acc += 3;
        if (sum < n * 0.003 || sum > n * 0.8 || acc > n * 0.025) {
            out.whole = true;
            if (sum <= n * 0.8 && up > down) { out.far = far; out.lum = lum; }        // a light on a darker ground: it is lifted off softly, its glow with it
            return out;
        }
        acc = 0;
        for (i = 255; i > 0 && acc < sum * 0.06; i--) { acc += hist[i]; top = i; }
        var lo = see ? 8 : Math.min(18, top * 0.16), hi = see ? 200 : clamp(top * 0.42, 34, 84);
        /* A mark lighter than its ground: what is darker than the ground inside it is its shadow (Settings' gear), and the other way round */
        var way = see ? 0 : up > down * 5 ? 1 : down > up * 5 ? -1 : 0, rim = [], soft = 0, body = 0, a;
        var lmax = 1, lh = new Uint32Array(256);
        for (i = 0; i < n; i++) {
            if (out0[i]) continue;
            a = (far[i] - lo) / (hi - lo);
            a = a <= 0 ? 0 : a >= 1 ? 1 : a * a * (3 - 2 * a) * 0.5 + a * 0.5;
            if (way && lum[i] * way < -6 && far[i] < 90) a = 0;
            alpha[i] = a * 255;
            if (a > 0.5) { body++; lh[Math.min(255, Math.abs(lum[i]))]++; }
            if (a > 0.12 && a < 0.85) soft++;
        }
        for (i = 255, acc = 0; i > 0 && acc < body * 0.05; i--) { acc += lh[i]; lmax = i; }

        /* The edges, measured against the mark just inside them: how far between the ground and it, not between the ground and
           the tile's strongest color. Without it a red mark on white had a rim of white specks once on the dark. */
        var near = [-1, 1, -w, w, -2, 2, -2 * w, 2 * w, -w - 1, -w + 1, w - 1, w + 1], inn = new Uint8Array(n), m, best;
        if (!see) {
            lo = 6;
            for (y = 2; y < h - 2; y++) for (x = 2, i = y * w + 2; x < w - 2; x++, i++) {
                if (out0[i] || far[i] < lo || (way && lum[i] * way < -6 && far[i] < 90)) continue;
                if (!(alpha[i - 1] < 60 && far[i - 1] < far[i] || alpha[i + 1] < 60 && far[i + 1] < far[i] || alpha[i - w] < 60 && far[i - w] < far[i] || alpha[i + w] < 60 && far[i + w] < far[i])) continue;
                for (best = far[i] * 1.15, m = 0; m < 12; m++) if (far[i + near[m]] > best && alpha[i + near[m]] > 200) { best = far[i + near[m]]; inn[i] = m + 1; }
                if (inn[i]) rim.push(i, Math.min(255, 270 * far[i] / best));
            }
            for (i = 0; i < rim.length; i += 2) alpha[rim[i]] = rim[i + 1];
        }

        /* Tone: half how different its color is, half how much lighter or darker, spread over what this mark has */
        var th = new Uint32Array(256), t, t0, t1, seen = 0, night = false;
        if (see) { for (i = 0, acc = 0; i < 100; i++) acc += lh[i]; night = acc > body * 0.6; }
        for (i = 0; i < n; i++) {
            if (!alpha[i]) continue;
            if (see) t = night ? 1 - lum[i] / 255 : lum[i] / 255;         // a cut-out logo: its own lights and darks, a black one the other way round
            else t = 0.5 * Math.min(1, far[i] / top) + 0.5 * Math.min(1, Math.abs(lum[i]) / lmax);
            tone[i] = t * 255;
            if (inn[i]) { m = i + near[inn[i] - 1]; tone[i] = (0.5 * Math.min(1, far[m] / top) + 0.5 * Math.min(1, Math.abs(lum[m]) / lmax)) * 255; }
            if (alpha[i] > 200) { th[tone[i]]++; seen++; }
        }
        for (t0 = 0, acc = 0; t0 < 255 && acc < seen * 0.08; t0++) acc += th[t0];
        for (t1 = 255, acc = 0; t1 > t0 && acc < seen * 0.08; t1--) acc += th[t1];
        out.t0 = t0; out.t1 = Math.max(t0 + 1, t1);
        out.a = alpha; out.t = tone; out.inn = inn; out.near = near; out.out0 = out0;
        out.share = body / n; out.soft = body ? soft / body : 1;
        out.model = model; out.square = laid.square;
        return out;
        }; }; };
    }

    /* ---------- the mark drawn again ---------- */
    /* How strong a pixel of the mark is, 0.5 to 1: its tones keep the drawing readable in one color (the play sign in
       Stremio's diamond, the two reds of Netflix), a mark of one tone is whole */
    function strengths(p) {
        var out = new Float32Array(256), wide = (p.t1 - p.t0) / 255, least = 1 - Math.min(0.5, wide * 1.7), i;
        for (i = 0; i < 256; i++) out[i] = wide < 0.09 ? 1 : least + (1 - least) * clamp((i - p.t0) / (p.t1 - p.t0), 0, 1);
        return out;
    }
    /* The mark in white: the clear look as it is, and what the tint is poured in */
    function inWhite(p) {
        var o = canvas(p.w, p.h), x = o.getContext("2d", READ), im = x.createImageData(p.w, p.h), q = im.data, s = strengths(p), i, j, n = p.w * p.h;
        for (i = 0, j = 0; i < n; i++, j += 4) {
            if (!p.a[i]) continue;
            q[j] = q[j + 1] = q[j + 2] = 255;
            q[j + 3] = p.a[i] * s[p.t[i]] * (1 - 0.1 * i / n);
        }
        x.putImageData(im, 0, 0);
        return o;
    }
    /* That drawing (a canvas, or its picture read back) in the tint, lighter at the top as light falls on it */
    function pour(white, tint) {
        var w = white.naturalWidth || white.width, h = white.naturalHeight || white.height, o = canvas(w, h), x = o.getContext("2d", READ), c = lift(hexRgb(tint), 0.22), g = x.createLinearGradient(0, 0, 0, h);
        x.drawImage(white, 0, 0);
        g.addColorStop(0, "#" + rgbHex(c.map(function (v) { return v + (255 - v) * 0.26; })));
        g.addColorStop(1, "#" + rgbHex(c));
        x.globalCompositeOperation = "source-in";
        x.fillStyle = g;
        x.fillRect(0, 0, w, h);
        return o;
    }
    /* Its own colors on a dark ground. A white (or black) mark on a colored ground takes the ground's color; black turns
       white; a color too dark to be read is lit. The hole of a big colored shape on a white ground stays white (YouTube's
       play sign), those of letters open on the dark. */
    function onDark(p) {
        var o = canvas(p.w, p.h), x = o.getContext("2d", READ), im = x.createImageData(p.w, p.h), q = im.data, d = p.d, n = p.w * p.h, i, j, k, a, r, g, b, m, mx, mn, l, u, f;
        var gr = p.ground, gh = toHsl(gr[0], gr[1], gr[2]), gg = light(gr[0], gr[1], gr[2]);
        var swap = !p.see && gh[1] > 0.45 && gg > 0.06 && Math.max(gr[0], gr[1], gr[2]) - Math.min(gr[0], gr[1], gr[2]) > 50, colour = swap ? lift(gr, 0.2) : null, white = !p.see && gg > 0.72;
        var fill = white ? holes(p) : null;
        for (i = 0, j = 0; i < n; i++, j += 4) {
            a = p.a[i];
            if (fill && fill[i] && a < 255) {                        // the white inside of a colored shape
                q[j] = q[j + 1] = q[j + 2] = 255; q[j + 3] = 255;
                if (!a) continue;
                q[j] = d[j]; q[j + 1] = d[j + 1]; q[j + 2] = d[j + 2];
                continue;
            }
            if (!a) continue;
            r = d[j]; g = d[j + 1]; b = d[j + 2];
            if (p.inn[i]) { k = (i + p.near[p.inn[i] - 1]) * 4; r = d[k]; g = d[k + 1]; b = d[k + 2]; }      // an edge has some of the ground in it: the color just inside
            mx = Math.max(r, g, b); mn = Math.min(r, g, b); l = luma(r, g, b);
            u = mx ? (mx - mn) / mx : 0;                              // how much color it has
            if (swap) {
                m = 1 - clamp((u - 0.25) / 0.3, 0, 1);                // its neutral part takes the ground's color, a color of its own stays
                if (gg > 0.4) m = 1;                                  // on a pale color, any mark
                k = 0.72 + 0.28 * p.t[i] / 255;
                r += (colour[0] * k - r) * m; g += (colour[1] * k - g) * m; b += (colour[2] * k - b) * m;
                l = luma(r, g, b);
            } else if (u < 0.28 && l < 120) {
                k = 255 - l * 0.75;                                   // black turns white
                r = g = b = k; l = k;
            }
            if (l < 92) {                                            // a dark color: lit until it can be read
                k = (92 - l) / 92 * 0.62;
                r += (255 - r) * k * (0.35 + 0.65 * r / (mx || 1)); g += (255 - g) * k * (0.35 + 0.65 * g / (mx || 1)); b += (255 - b) * k * (0.35 + 0.65 * b / (mx || 1));
            }
            q[j] = r; q[j + 1] = g; q[j + 2] = b; q[j + 3] = a;
        }
        x.putImageData(im, 0, 0);
        return o;
    }
    /* The holes to keep white: closed in by one big colored shape, and small beside it */
    function holes(p) {
        var w = p.w, h = p.h, n = w * h, mark = new Uint8Array(n), todo = new Int32Array(n), out = null, d = p.d, i, k, q, x, head, tail, list, edge, sat, big = {}, id = 0, of = new Uint16Array(n), size = [0];
        function each(q, f) { x = q % w; if (x > 0) f(q - 1); if (x < w - 1) f(q + 1); if (q >= w) f(q - w); if (q < n - w) f(q + w); }
        // the shapes of the mark, numbered
        for (i = 0; i < n; i++) {
            if (of[i] || p.a[i] < 128) continue;
            id++; of[i] = id; head = 0; tail = 0; todo[tail++] = i;
            while (head < tail) each(todo[head++], function (t) { if (!of[t] && p.a[t] >= 128) { of[t] = id; todo[tail++] = t; } });
            size[id] = tail;
            if (id > 400) return null;
        }
        for (i = 0; i < n; i++) {
            if (mark[i] || p.out0[i] || p.a[i] >= 128) continue;
            head = 0; tail = 0; todo[tail++] = i; mark[i] = 1; edge = {}; sat = 0; k = 0; list = false;
            while (head < tail) {
                q = todo[head++];
                each(q, function (t) {
                    if (p.a[t] >= 128) {
                        var j = t * 4, mx = Math.max(d[j], d[j + 1], d[j + 2]), mn = Math.min(d[j], d[j + 1], d[j + 2]);
                        edge[of[t]] = (edge[of[t]] || 0) + 1; k++;
                        sat += mx ? (mx - mn) / mx : 0;
                    } else if (p.out0[t]) list = true;                // open to the outside
                    else if (!mark[t]) { mark[t] = 1; todo[tail++] = t; }
                });
            }
            big = Object.keys(edge);
            if (list || !k || tail < n * 0.002 || sat / k < 0.45 || big.length !== 1 || size[big[0]] < n * 0.06 || tail > size[big[0]] * 0.13) continue;
            out = out || new Uint8Array(n);
            for (q = 0; q < tail; q++) { out[todo[q]] = 1; each(todo[q], function (t) { if (p.a[t] < 255 && !p.out0[t]) out[t] = 1; }); }
        }
        return out;
    }
    /* No ground to take away: the whole picture. Dark: it is darkened, more towards its edges. Clear and tinted: its lights
       are the color, its shadows the glass. */
    function wholly(p, look) {
        var o = canvas(p.w, p.h), x = o.getContext("2d", READ), im = x.createImageData(p.w, p.h), q = im.data, d = p.d, n = p.w * p.h, h = new Uint32Array(256), i, j, l, a, b, acc, k, px, py;
        if (p.lum) for (i = 0; i < n; i++) h[clamp(p.lum[i], 0, 255)]++;
        else for (i = 0, j = 0; i < n; i++, j += 4) h[Math.round(luma(d[j], d[j + 1], d[j + 2]) * d[j + 3] / 255)]++;
        for (a = 0, acc = 0; !p.lum && a < 250 && acc < n * 0.05; a++) acc += h[a];
        for (b = 255, acc = 0; b > a + 5 && acc < n * 0.03; b--) acc += h[b];
        for (i = 0, j = 0; i < n; i++, j += 4) {
            l = p.lum ? p.lum[i] : luma(d[j], d[j + 1], d[j + 2]);
            if (look === "dark" && p.lum) {
                k = clamp((p.far[i] - 4) / 86, 0, 1);
                if (!k) continue;
                for (px = 0; px < 3; px++) q[j + px] = clamp(p.ground[px] + (d[j + px] - p.ground[px]) / Math.max(k, 0.3), 0, 255);
                q[j + 3] = 255 * k;
                continue;
            }
            if (look === "dark") {
                px = (i % p.w) / p.w * 2 - 1; py = i / n * 2 - 1;
                k = 0.66 - 0.16 * Math.min(1, px * px * 0.6 + py * py * 0.6);
                q[j] = (l + (d[j] - l) * 0.9) * k; q[j + 1] = (l + (d[j + 1] - l) * 0.9) * k; q[j + 2] = (l + (d[j + 2] - l) * 0.9) * k;
                q[j + 3] = d[j + 3];
                continue;
            }
            k = clamp((l * d[j + 3] / 255 - a) / (b - a), 0, 1);
            q[j] = q[j + 1] = q[j + 2] = 255;
            q[j + 3] = 255 * (p.lum ? 0.96 * k : 0.06 + 0.9 * k);
        }
        x.putImageData(im, 0, 0);
        return o;
    }
    function draw(p, look, tint) {
        if (look === "dark") return p.whole ? wholly(p, look) : onDark(p);
        var white = p.whole ? wholly(p, look) : inWhite(p);
        return look === "tinted" ? pour(white, tint) : white;
    }

    /* ---------- the look of the Home Screen ---------- */
    var W = 500, H = 300, V = 1, DB = "apl-looks", STORE = "pics", MOST = 340;      // V: the drawing changed, every picture is made again
    var now = { look: "default", tint: "ffffff" };
    var pool = {}, failed = {}, queue = [], busy = false, resting = 0, lastKey = 0, asked = {};

    /* The ground under a mark: the tile's own, not a filter. Clear is a pane over the wallpaper: a little white in the dark
       appearance, smoked glass in the light one, where white on white would not be read. */
    var film = 0;                                                       // 0 to 1: how pale the wallpaper is (styles.js)
    function groundOf(look, tint, pale) {
        var f = pale === undefined ? film : pale, c;
        if (look === "dark") return "linear-gradient(180deg, #353538, #161618)";
        if (look === "clear") return document.body.classList.contains("theme-light") ? "linear-gradient(180deg, rgba(48, 52, 68, 0.40), rgba(40, 43, 58, 0.50))"
                                                                                     : "linear-gradient(180deg, " + pane(f, 0.19, 0.30) + ", " + pane(f, 0.10, 0.36) + ")";
        c = hexRgb(tint);
        var q = toHsl(c[0], c[1], c[2]), s = Math.min(0.5, q[1] * 0.55);
        return "linear-gradient(180deg, #" + rgbHex(toRgb(q[0], s, 0.165)) + ", #" + rgbHex(toRgb(q[0], s, 0.07)) + ")";
    }
    function pane(f, clear, smoked) { return "rgba(" + [40, 46, 66].map(function (v) { return Math.round(255 + (v - 255) * f); }).join(", ") + ", " + (clear + (smoked - clear) * f).toFixed(3) + ")"; }
    function paler(v) { v = Math.max(0, Math.min(1, v)); if (Math.abs(v - film) < 0.04) return; film = v; if (now.look === "clear") themed(); }
    /* What is written or drawn by the page on a tile (Sources, a letter) */
    function inkOf(app, look, tint) {
        if (look === "clear") return "#ffffff";
        return "#" + rgbHex(lift(hexRgb(look === "tinted" ? tint : app.accent || "#8e8e93"), look === "tinted" ? 0.22 : 0.2));
    }
    function hash(s) {
        var h = 2166136261, i, step = Math.max(1, Math.floor(s.length / 240));
        for (i = 0; i < s.length; i += step) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
        return (h >>> 0).toString(36) + s.length.toString(36);
    }
    function sourceOf(app) { return app.lookSrc || (app.tileHtml ? "" : app.tile || app.icon || ""); }
    function own(app) { return !!((APL.appStyle && APL.appStyle.icon(app)) || (APL.iconPack && APL.iconPack.icon(app))); }
    function prefix(look, tint) { return V + (look === "tinted" ? "tint-" + tint : look) + ":"; }
    function keyOf(app, look, tint) { return prefix(look, tint) + app.id + ":" + hash(sourceOf(app)); }

    /* ---------- kept pictures ---------- */
    function database(then) {
        var req;
        if (!global.indexedDB) { then(null); return; }
        try { req = global.indexedDB.open(DB, 1); } catch (e) { then(null); return; }
        req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
        req.onsuccess = function () { then(req.result); };
        req.onerror = function () { then(null); };
    }
    /* A look's pictures, all at once */
    function read(look, tint, then) {
        var pre = prefix(look, tint);
        if (asked[pre]) { then(); return; }
        asked[pre] = true;
        database(function (db) {
            if (!db) { then(); return; }
            var range = global.IDBKeyRange.bound(pre, pre + "\uffff"), tx, keys = [];
            try { tx = db.transaction(STORE, "readonly"); } catch (e) { then(); return; }
            tx.objectStore(STORE).getAllKeys(range).onsuccess = function (e) { keys = e.target.result || []; };
            tx.objectStore(STORE).getAll(range).onsuccess = function (e) {
                (e.target.result || []).forEach(function (v, i) { if (v && v.blob && !pool[keys[i]]) pool[keys[i]] = global.URL.createObjectURL(v.blob); });
            };
            tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); then(); };
        });
    }
    var unsaved = [], saver = 0;
    function save(key, blob) {
        unsaved.push([key, blob]);
        global.clearTimeout(saver);
        saver = global.setTimeout(write, 1500);              // written together, once the tiles have turned
    }
    function write() {
        var list = unsaved;
        unsaved = [];
        database(function (db) {
            if (!db) return;
            try {
                var tx = db.transaction(STORE, "readwrite"), s = tx.objectStore(STORE), all = [], pre = prefix(now.look, now.tint);
                list.forEach(function (p) { s.put({ at: Date.now(), blob: p[1] }, p[0]); });
                // over the bound: the oldest go, those of the look in use last
                s.count().onsuccess = function (e) {
                    var over = e.target.result - MOST;
                    if (over <= 0) return;
                    s.openCursor().onsuccess = function (ev) {
                        var c = ev.target.result;
                        if (c) { all.push({ k: c.key, at: (String(c.key).indexOf(pre) === 0 ? 1e14 : 0) + (c.value.at || 0) }); c["continue"](); return; }
                        all.sort(function (a, b) { return a.at - b.at; }).slice(0, over).forEach(function (o) { s["delete"](o.k); });
                    };
                };
                tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); };
            } catch (e) { try { db.close(); } catch (e2) {} }
        });
    }

    /* Pictures kept for good beside them (waves.js, iconpack.js) */
    var store = {
        get: function (key, then) {
            database(function (db) {
                if (!db) { then(null); return; }
                try {
                    var q = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
                    q.onsuccess = function () { db.close(); then(q.result && q.result.blob || null); };
                    q.onerror = function () { db.close(); then(null); };
                } catch (e) { then(null); }
            });
        },
        /* Those whose key starts like this: { key: blob } */
        all: function (pre, then) {
            database(function (db) {
                var out = {};
                if (!db) { then(out); return; }
                try {
                    var tx = db.transaction(STORE, "readonly");
                    tx.objectStore(STORE).openCursor(global.IDBKeyRange.bound(pre, pre + "\uffff")).onsuccess = function (e) {
                        var c = e.target.result;
                        if (c) { if (c.value && c.value.blob) out[c.key] = c.value.blob; c["continue"](); }
                    };
                    tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); then(out); };
                } catch (e) { then(out); }
            });
        },
        clear: function (pre, then) {
            database(function (db) {
                if (!db) { then(); return; }
                try {
                    var tx = db.transaction(STORE, "readwrite");
                    tx.objectStore(STORE)["delete"](global.IDBKeyRange.bound(pre, pre + "\uffff"));
                    tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); then(); };
                } catch (e) { then(); }
            });
        },
        put: function (key, blob) {
            database(function (db) {
                if (!db) return;
                try { var tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).put({ at: 9e15, blob: blob }, key); tx.oncomplete = tx.onerror = tx.onabort = function () { db.close(); }; } catch (e) {}
            });
        }
    };

    /* ---------- the tiles ---------- */
    function onScreen(el) {
        var r = el.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < 1080 && r.right > 0 && r.left < 1920;
    }
    /* The card takes its picture: a tile on the screen fades out and in again, at its turn */
    function wear(el, url, soft) {
        var look = now.look, mini = el.tagName === "I";
        function put() {
            if (now.look !== look) return;
            if (el.__own === undefined) { el.__own = el.style.background; el.__icon = el.classList.contains("tile__card--icon"); el.classList.remove("tile__card--icon"); }
            el.style.background = (url ? "url('" + url + "') center / cover no-repeat, " : "") + groundOf(now.look, now.tint);
            if (mini) return;
            el.classList.add("tile__card--look");
            el.classList.toggle("is-drawn", !!url);
            el.classList.toggle("is-dark", now.look === "dark");
            el.style.setProperty("--ink", inkOf(el.__app, now.look, now.tint));
        }
        if (soft && !mini && onScreen(el)) turn(el, put); else put();
    }
    function bare(el, soft) {
        function put() {
            if (now.look !== "default" || el.__own === undefined) return;
            el.style.background = el.__own;
            el.__own = undefined;
            el.classList.remove("tile__card--look", "is-drawn", "is-dark");
            if (el.__icon) el.classList.add("tile__card--icon");
        }
        if (el.__own === undefined) return;
        if (soft && el.tagName !== "I" && onScreen(el)) turn(el, put); else put();
    }
    function turn(el, put) {
        global.clearTimeout(el.__turn);
        el.classList.remove("is-turning");
        void el.offsetWidth;
        el.classList.add("is-turning");
        el.__turn = global.setTimeout(function () {
            put();
            el.__turn = global.setTimeout(function () { el.classList.remove("is-turning"); }, 230);
        }, 110);
    }
    function show(el, soft) {
        var app = el.__app, key;
        if (!app) return;
        if (now.look === "default" || own(app)) { if (now.look !== "default") el.__own = undefined; else bare(el, soft); return; }
        if (!sourceOf(app)) { wear(el, "", soft); return; }
        key = keyOf(app, now.look, now.tint);
        if (pool[key]) { wear(el, pool[key], soft); return; }
        if (failed[key]) { wear(el, "", soft); if (!app.lookSrc) el.classList.add("is-drawn"); return; }
        el.__want = key;
        queue.push(el);
        if (!busy) rest(0);                 // not at once: a tile being made isn't in the page yet, and would lose its turn
    }

    /* One tile at a time, in steps the page can breathe between; nothing while keys are pressed or the page is hidden */
    function rest(ms) { global.clearTimeout(resting); resting = global.setTimeout(run, ms); }
    function run() {
        if (busy || !queue.length || document.hidden) return;
        if (Date.now() - lastKey < 130) { rest(140); return; }
        var i, el = null;
        for (i = 0; i < queue.length && !el; i++) if (onScreen(queue[i])) el = queue.splice(i, 1)[0];
        el = el || queue.shift();
        var app = el.__app, look = now.look, tint = now.tint;
        if (!document.documentElement.contains(el) || el.__want !== keyOf(app, look, tint)) { rest(0); return; }
        if (pool[el.__want]) { wear(el, pool[el.__want], true); rest(18); return; }
        busy = true;
        make(app, look, tint).then(function (url) {
            busy = false;
            if (!url) failed[keyOf(app, look, tint)] = true;
            if (el.__app === app && now.look === look && now.tint === tint) show(el, true);
            rest(12);
        });
    }
    function step(fn) { return new Promise(function (ok, no) { global.setTimeout(function () { try { ok(fn()); } catch (e) { no(e); } }, 0); }); }
    function load(src) {
        return APL.genArt.loadPicture(src).then(function (img) {
            if (!img) throw new Error("no picture");
            return img.decode ? img.decode().then(function () { return img; }, function () { return img; }) : img;
        });
    }
    /* The picture of an app in a look: read again, or drawn and kept */
    function make(app, look, tint) {
        var key = keyOf(app, look, tint), white = prefix("clear", "") + key.slice(prefix(look, tint).length);
        if (pool[key]) return Promise.resolve(pool[key]);
        // a tint is poured in the clear look's drawing: another color costs a tenth of a new drawing
        var made = look === "tinted" && pool[white] ? load(pool[white]).then(function (img) { return pour(img, tint); })
            : load(sourceOf(app)).then(function (img) {
                return step(function () { return begin(img, W, H); }).then(function more(p) {
                    if (typeof p === "function") return step(p).then(more);
                    if (!p) throw new Error("no picture");
                    return step(function () {
                        if (look !== "tinted") return draw(p, look, tint);
                        var w = draw(p, "clear");
                        keep(white, w);
                        return pour(w, tint);
                    });
                });
            });
        return made.then(function (c) { return keep(key, c); }).then(function (url) {
            // decoded before the tile turns: no empty tile in between
            var im = new global.Image();
            im.src = url;
            return im.decode ? im.decode().then(function () { return url; }, function () { return url; }) : url;
        })["catch"](function () { return ""; });
    }
    function keep(key, c) {
        return new Promise(function (ok, no) {
            c.toBlob(function (blob) {
                if (!blob) { no(new Error("no picture")); return; }
                pool[key] = global.URL.createObjectURL(blob);
                save(key, blob);
                if (++kept > 420) thin();
                ok(pool[key]);
            }, "image/webp", 0.92);
        });
    }

    /* Many colors looked at one after the other: the pictures of the look in use and the clear ones stay in memory */
    var kept = 0;
    function thin() {
        var pre = prefix(now.look, now.tint), white = prefix("clear", "");
        kept = 0;
        Object.keys(pool).forEach(function (k) {
            if (k.indexOf(pre) === 0 || k.indexOf(white) === 0) { kept++; return; }
            global.URL.revokeObjectURL(pool[k]);
            delete pool[k];
            asked[k.slice(0, k.indexOf(":") + 1)] = false;
        });
    }

    function cards() { return [].slice.call(document.querySelectorAll(".tile__card, .ftile i")).filter(function (e) { return e.__app; }); }
    /* The look changes: the tiles on the screen turn in order, the others at once */
    function set(look, tint) {
        look = look || "default"; tint = String(tint || "ffffff").replace("#", "").toLowerCase();
        if (now.look === look && (look !== "tinted" || now.tint === tint)) return;
        var token = now = { look: look, tint: tint };
        queue = [];
        document.body.classList.toggle("has-look", look !== "default");
        document.body.classList.toggle("look-clear", look === "clear");
        function go() {
            if (now !== token) return;
            var list = cards(), n = 0;
            list.forEach(function (el) {
                if (el.tagName === "I" || !onScreen(el)) { show(el, false); return; }
                global.setTimeout(function () { if (now === token) show(el, true); }, 20 * n++);
            });
        }
        if (look === "default") go();
        else read(look, tint, function () { if (look === "tinted") read("clear", "", go); else go(); });
    }
    /* A tile just made (launcher.js makeTile): in its look at once when its picture is there */
    function dress(card, app) {
        card.__app = app;
        if (app.folder) [].forEach.call(card.querySelectorAll(".ftile i"), function (i) {
            var a = null, id = i.getAttribute("data-app");
            APL.allApps().forEach(function (b) { if (b.id === id) a = b; });
            if (a) { i.__app = a; if (now.look !== "default") show(i, false); }
        });
        if (now.look !== "default") show(card, false);
    }
    function css(app) { var u = now.look !== "default" && !own(app) && pool[keyOf(app, now.look, now.tint)]; return u ? "url('" + u + "') center / cover no-repeat, " + groundOf(now.look, now.tint) : ""; }
    /* The appearance changed: clear tiles have another glass */
    function themed() { if (now.look !== "default") cards().forEach(function (el) { show(el, false); }); }

    /* A small one, for the page of styles: its analysis is kept, eight styles are drawn from it */
    var smalls = {};
    function mini(app, look, tint, w, h) {
        var chosen = (APL.appStyle && APL.appStyle.icon(app)) || (APL.iconPack && APL.iconPack.icon(app)) || "", src = chosen || app.tile || app.icon || "", k = app.id + hash(src) + w;
        if (!src) return Promise.resolve(null);
        smalls[k] = smalls[k] || load(src).then(function (img) { return { img: img, p: null }; }, function () { return null; });
        return smalls[k].then(function (s) {
            if (!s) return null;
            if (look === "default" || chosen) {
                var o = canvas(w, h), iw = s.img.naturalWidth, ih = s.img.naturalHeight, f = Math.max(w / iw, h / ih);
                o.getContext("2d").drawImage(s.img, (w - iw * f) / 2, (h - ih * f) / 2, iw * f, ih * f);
                return { c: o, full: true };
            }
            try { s.p = s.p || apart(s.img, w, h); return { c: draw(s.p, look, tint) }; } catch (e) { return null; }
        });
    }

    document.addEventListener("keydown", function () { lastKey = Date.now(); }, true);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) rest(400); });

    APL.iconLook = {
        set: set, store: store, lay: lay, now: function () { return { look: now.look, tint: now.tint }; }, dress: dress, css: css, mini: mini, themed: themed, paler: paler,
        ground: groundOf, ink: inkOf, waiting: function () { return queue.length + (busy ? 1 : 0); },
        apart: apart, draw: draw, colour: { hsl: toHsl, rgb: toRgb, light: light, lift: lift, hex: rgbHex, of: hexRgb, luma: luma }, canvas: canvas
    };
})(window);
