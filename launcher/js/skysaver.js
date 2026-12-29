/* ============================================================
   skysaver.js - Living Sky as a screen saver (2.0).

   The sky of sky.js in layers: the sky itself, the clouds that drift, stars
   that twinkle, rain and snow that fall, the hills. Each layer is drawn once
   and moved by the graphics chip alone; the whole is drawn again every five
   minutes, where the sun is then, and fades over the last one. The picture
   itself slides by a few pixels all along, so no line stays on the same spot.

   On a screen too slow for it, or with animations reduced: one still picture,
   placed a little elsewhere at every fade.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL;
    var EVERY = 5 * 60000, FADE = 4000, scenes = APL.saverScenes = APL.saverScenes || {};
    var stage = null, run = 0, up = null, timer = 0;

    function el(tag, cls) { var e = document.createElement(tag); e.className = cls; return e; }
    function layer(box, cls, w, h, draw) {
        var c = APL.sky.canvas(w, h);
        c.className = "ssky__layer " + (cls || "");
        draw(c.getContext("2d"), c);
        box.appendChild(c);
        return c;
    }
    /* A layer that falls without end: the same picture twice, one above the other, moved down by one of them */
    function falling(box, cls, k, seconds, draw) {
        var W = APL.sky.W, H = APL.sky.H, tile = APL.sky.canvas(W * k, H * k), x = tile.getContext("2d");
        x.scale(k, k);
        draw(x);
        var c = layer(box, "ssky__fall " + cls, W * k, H * k * 2, function (y) { y.drawImage(tile, 0, 0); y.drawImage(tile, 0, H * k); });
        tile.width = tile.height = 1;
        c.style.animationDuration = seconds + "s";
    }

    function build(s, done, alive) {
        var K = APL.sky, P = K.parts, box = el("div", "ssky"), move = el("div", "ssky__move"), run = K.runner(alive);
        box._move = move;
        box.appendChild(move);
        if (scenes.calm()) {
            K.paint(s, function (c) { c.className = "ssky__layer"; move.appendChild(c); done(box); }, alive);
            return;
        }
        run([function () {
            layer(move, "", K.W, K.H, function (x) { P.sky(x, s); P.milkyWay(x, s); P.stars(x, s, 0); P.stars(x, s, 1); P.sun(x, s); P.moon(x, s); P.grain(x); });
        }, function () {
            if (s.night > 0.3 && s.w.over < 0.8) layer(move, "ssky__twinkle", K.W, K.H, function (x) { P.stars(x, s, 2); });
            if (s.w.storm) move.appendChild(el("div", "ssky__flash"));
        }], function () {
            P.clouds(s, 1.5, function (c) {
                run([function () {
                    if (!c) return;
                    c.className = "ssky__layer ssky__clouds";
                    c.style.width = c.width * 4 + "px";
                    c.style.height = c.height * 4 + "px";
                    move.appendChild(c);
                }, function () {
                    // Only the bottom of the screen: the rest of that layer would be empty
                    var top = Math.round(K.H * 0.66);
                    layer(move, "", K.W, K.H - top, function (x, c2) { x.translate(0, -top); P.hills(x, s); c2.style.top = top + "px"; c2.style.height = K.H - top + "px"; });
                    if (s.w.fog) layer(move, "", 480, 270, function (x) { x.scale(0.25, 0.25); P.fog(x, s); });
                }, function () {
                    var lean;
                    if (s.w.rain) {
                        lean = el("div", "ssky__lean");
                        box.appendChild(lean);
                        falling(lean, "", 0.5, 1.1, function (x) { P.rain(x, s, 0, s.w.rain, 0); });
                        falling(lean, "", 0.5, 0.62, function (x) { P.rain(x, s, 1, s.w.rain, 0); });
                    }
                    if (s.w.snow) {
                        lean = el("div", "ssky__sway");
                        box.appendChild(lean);
                        falling(lean, "", 0.5, 22, function (x) { P.snow(x, s, 0, s.w.snow); });
                        falling(lean, "", 0.5, 14, function (x) { P.snow(x, s, 1, s.w.snow); });
                        falling(lean, "", 0.25, 9, function (x) { P.snow(x, s, 2, s.w.snow); });
                    }
                }], function () { done(box); });
            }, run);
        });
    }
    function release(box) {
        if (!box) return;
        [].forEach.call(box.querySelectorAll("canvas"), function (c) { c.width = c.height = 1; });
        if (box.parentNode) box.parentNode.removeChild(box);
    }

    var side = 1;
    function show() {
        var mine = run, alive = function () { return mine === run; };
        clearTimeout(timer);
        build(APL.sky.state(), function (box) {
            if (!alive()) { release(box); return; }
            var old = up;
            up = box;
            side = -side;
            box._move.style.transform = "scale(1.03) translate(" + side + "%, " + (side * 0.6) + "%)";
            stage.appendChild(box);
            void box.offsetWidth;
            box.classList.add("is-on");
            if (!scenes.calm()) {
                box._move.style.transition = "transform " + (EVERY + 2 * FADE) + "ms linear";
                box._move.style.transform = "scale(1.03) translate(" + -side + "%, " + (-side * 0.6) + "%)";
            }
            global.setTimeout(function () { release(old); }, FADE + 300);
            timer = global.setTimeout(show, EVERY);
        }, alive);
    }

    scenes.sky = {
        ready: function () { return !!APL.sky; },
        start: function (where) {
            stage = where;
            run++;
            if (APL.weather && APL.weather.refresh && APL.weather.place() && !APL.weather.now()) APL.weather.refresh();
            show();
            scenes.watch(show);                                     // too slow: the still picture instead
        },
        stop: function () {
            run++;
            clearTimeout(timer);
            release(up);
            up = null;
            if (stage) { [].forEach.call(stage.children, release); stage.innerHTML = ""; }
        }
    };
})(window);
