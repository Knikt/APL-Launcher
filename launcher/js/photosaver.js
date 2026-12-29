/* ============================================================
   photosaver.js - My Photos as a screen saver (2.0).

   The photos (photos.js) in no order, each seen once before any comes back:
   one that fills the screen moves slowly under its fade, two portraits fill it
   side by side, anything else is as high or as wide as the screen over a very
   soft copy of itself. The look is the Photos screen saver of tvOS: the picture
   to the edges, the small clock in its corner, nothing else.
   The next one is read and decoded while the last is still up, so a fade never
   waits; the memory of the one that left is given back at once.

   A scene of screensaver.js (APL.saverScenes): ready() says it has something to
   show, start(stage, fail, say) fills the stage, stop() empties it.

   (2.1) APL.photoScene(source) makes the same show of other pictures
   (familyalbum.js): ready(); begin() at each start; next(last shown) a promise of { blobs, id, full: cut
   to the screen, text: a promise of its few words }, null when there is nothing;
   tries() how many bad ones in a row before it gives up.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var STAY = 12000, FADE = 1800, W = 1920, H = 1080;
    var scenes = APL.saverScenes = APL.saverScenes || {};

    /* Whether this screen moves a full-screen picture smoothly: counted once, over the first three seconds of the first
       scene. Too slow, or animations reduced: pictures that stay still and fade. */
    var slow = !!(APL.platform && APL.platform.lightGpu);
    scenes.calm = function () { return slow || !!sys.pref("reduceMotion"); };
    scenes.watch = function (then) {
        if (scenes.calm() || !global.requestAnimationFrame) return;
        var t0 = 0, n = 0;
        global.setTimeout(function () {                             // after the saver's own fade
            global.requestAnimationFrame(function frame(t) {
                if (!t0) t0 = t;
                n++;
                if (t - t0 < 3000) { global.requestAnimationFrame(frame); return; }
                if (document.hidden || n / ((t - t0) / 1000) >= 24) return;
                slow = true;
                then();
            });
        }, 2500);
    };

    function el(tag, cls) { var e = document.createElement(tag); e.className = cls; return e; }
    function tall(p) { return !!(p.w && p.h && p.w / p.h < 0.95); }
    function alike(a, b) { return Math.abs(a.w / a.h - b.w / b.h) < 0.12; }        // a 3:4 next to a 9:16 is lopsided
    var bag = [], last = "";
    function take() {
        if (!bag.length) {
            bag = APL.photos.list();
            for (var i = bag.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = bag[i]; bag[i] = bag[j]; bag[j] = x; }
            if (bag.length > 1 && bag[0].id === last) bag.push(bag.shift());
        }
        var one = bag.shift(), k;
        if (!one) return [];
        last = one.id;
        if (tall(one)) for (k = 0; k < bag.length; k++) if (tall(bag[k]) && alike(one, bag[k])) return [one, bag.splice(k, 1)[0]];
        return [one];
    }

    var MINE = {
        ready: function () { return !!(APL.photos && APL.photos.list().length); },
        begin: function () { bag = []; },
        next: function () {
            var want = take();
            if (!want.length) return Promise.resolve(null);
            return Promise.all(want.map(function (p) { return APL.photos.get(p.id).then(function (r) { return r && r.blob; }, function () { return null; }); })).then(function (l) { return { blobs: l.filter(Boolean), id: want[0].id }; });
        },
        tries: function () { return APL.photos.list().length; }
    };

    function picture(blob) {
        var im = el("img", "sphoto__img"), url = global.URL.createObjectURL(blob);
        im.alt = "";
        im._url = url;
        return new Promise(function (resolve, reject) {
            im.onload = function () { resolve(im); };
            im.onerror = function () { global.URL.revokeObjectURL(url); reject(new Error("bad")); };
            im.src = url;
        }).then(function () { return im.decode ? im.decode().then(function () { return im; }, function () { return im; }) : im; });
    }
    function release(slide) {
        if (!slide) return;
        slide._pics.forEach(function (im) { im.onload = im.onerror = null; im.removeAttribute("src"); global.URL.revokeObjectURL(im._url); });
        if (slide._back) slide._back.width = slide._back.height = 1;
        if (slide.parentNode) slide.parentNode.removeChild(slide);
    }
    function make(pics, full) {
        var s = el("div", "sphoto"), move = el("div", "sphoto__move"), im = pics[0], w = im.naturalWidth, h = im.naturalHeight, half = (W - 4) / 2;
        s._pics = pics;
        s._move = move;
        if (pics.length === 1 && (full || APL.photos.fills(w, h))) {
            im.classList.add("is-full");
            s._full = true;
        } else if (pics.length === 2 && pics.every(function (p) { return p.naturalWidth / p.naturalHeight > 0.7; })) {
            // Two of a phone's 3:4 portraits: half the screen each, a sixth of their height cut (little of it at the top)
            pics.forEach(function (p) { p.style.width = half + "px"; p.style.height = H + "px"; });
            s._full = true;
        } else {
            s._back = APL.photos.backdrop(im, w, h);
            s._back.className = "sphoto__back";
            s.appendChild(s._back);
            pics.forEach(function (p) {
                var k = Math.min((pics.length === 2 ? half : W) / p.naturalWidth, H / p.naturalHeight);
                p.style.width = Math.round(p.naturalWidth * k) + "px";
                p.style.height = Math.round(p.naturalHeight * k) + "px";
            });
        }
        pics.forEach(function (p) { move.appendChild(p); });
        s.appendChild(move);
        return s;
    }

    APL.photoScene = function (source) {
        var stage = null, failed = null, say = null, run = 0, shown = "", up = null, next = null, timer = 0, misses = 0, side = 0;

        /* The next one is read as soon as the last fade is over */
        function prepare() {
            var mine = run;
            source.next(shown).catch(function () { return { blobs: [] }; }).then(function (r) {
                if (mine !== run) return null;
                if (!r) { failed(); return null; }
                return Promise.all(r.blobs.map(function (b) { return picture(b).catch(function () { return null; }); })).then(function (got) {
                    var pics = got.filter(Boolean);
                    if (mine !== run) { pics.forEach(function (im) { global.URL.revokeObjectURL(im._url); }); return; }
                    if (!pics.length) {
                        // One that can't be read: the following, until every one was tried
                        if (++misses > source.tries()) failed(); else prepare();
                        return;
                    }
                    misses = 0;
                    shown = r.id;
                    next = make(pics, r.full);
                    next._text = r.text;
                    stage.appendChild(next);
                    if (!up) swap();
                });
            });
        }
        function swap() {
            clearTimeout(timer);
            var old = up, mine = run;
            up = next;
            next = null;
            move(up);
            void up.offsetWidth;
            up.classList.add("is-on");
            if (up._text && say) up._text.then(function (t) { if (mine === run && t) say(t); });
            timer = global.setTimeout(turn, STAY);
            global.setTimeout(function () {
                if (mine !== run) return;
                release(old);                                           // whole under the new one until its fade was over
                prepare();
            }, FADE + 200);
        }
        function turn() {
            if (next) swap(); else {                                    // still being read: as soon as it is there
                var mine = run;
                timer = global.setTimeout(function () { if (mine === run) turn(); }, 300);
            }
        }
        /* A slow pan and zoom, by the graphics chip alone. Another way each time, and never past the picture's edge */
        function move(s) {
            if (scenes.calm()) return;
            side = (side + 1) % 4;
            var x = side % 2 ? 1.4 : -1.4, y = side < 2 ? 1 : -1;
            var from = "scale(1)", to = s._full ? "scale(1.08) translate(" + x + "%, " + y + "%)" : "scale(1.035)";
            if (side === 1 || side === 2) { var t = from; from = to; to = t; }
            s._move.style.transform = from;
            void s._move.offsetWidth;
            s._move.style.transition = "transform " + (STAY + FADE + 1000) + "ms linear";
            s._move.style.transform = to;
        }

        var scene = {
            ready: source.ready,
            start: function (where, fail, words) {
                stage = where;
                say = words;
                failed = function () { scene.stop(); fail(); };
                run++;
                if (source.begin) source.begin();
                misses = 0;
                prepare();
                scenes.watch(function () { if (up) { up._move.style.transition = "none"; } });
            },
            stop: function () {
                run++;
                clearTimeout(timer);
                release(up);
                release(next);
                up = next = null;
                if (stage) stage.innerHTML = "";
            }
        };
        return scene;
    };

    scenes.photos = APL.photoScene(MINE);
})(window);
