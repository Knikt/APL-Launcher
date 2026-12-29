/* ============================================================
   pin.js: a 4-digit PIN per profile, and what it protects.

   - A profile with a PIN asks for it before it opens (profiles.js, whoswatching.js).
   - Locked apps: hold OK on an app, Lock with PIN. Asked at each opening. Settings and the
     App Store are tiles like the others, so they lock the same way.
   - A kids profile (profiles.js, Kids Profile) can't leave for another profile, open Settings or
     change the household while a grown-up has a PIN.
   A grown-up is a profile that is not a kids one; the main profile is the first of them with a PIN.
   The main profile's PIN opens every profile. Forgotten: From Your Phone (phone.js), or the PIN goes
   away by itself after 24 hours. Neither is offered before three wrong tries.

   This protects from children, not from an attacker: four digits are only 10,000 tries for a computer
   that has the file. The PIN is kept salted and hashed so that nobody reads it by looking, never as digits,
   and stays out of the settings copy made for the phone (system.js EXPORT_SKIP).

   The full screens of this file (the pad, a question) and of whoswatching.js and screentime.js are "held"
   (navigation.js): whatever opens meanwhile stays under them, so no button goes round them.
   ES5: the screens' browsers are old.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, P = sys.profiles;
    var STORE = "apl.lock", ROUNDS = 8000, DAY = 24 * 3600 * 1000;

    /* ---------- the hash: SHA-256, many times over ----------
       Written here because SubtleCrypto is missing on a page served over plain http and on old engines.
       Each round is SHA-256(previous 32 bytes + salt, 16 letters + PIN, 4 digits): 52 bytes, one block, so the
       cost is the number of rounds (about 10 ms on a PC, a tenth of a second or two on an old TV).
       Checked against Node's own SHA-256 by tools/test-pin.js. */
    var K = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    var IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

    /* One SHA-256 block: w holds its 16 words (and room for the 48 made from them) */
    function block(w) {
        var a = IV[0] | 0, b = IV[1] | 0, c = IV[2] | 0, d = IV[3] | 0, e = IV[4] | 0, f = IV[5] | 0, g = IV[6] | 0, h = IV[7] | 0;
        for (var i = 0; i < 64; i++) {
            if (i > 15) {
                var x = w[i - 15], y = w[i - 2];
                w[i] = (w[i - 16] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ x >>> 3) + w[i - 7] +
                        ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ y >>> 10)) | 0;
            }
            var t1 = (h + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + w[i]) | 0;
            var t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c)) | 0;
            h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        w[0] = (a + IV[0]) | 0; w[1] = (b + IV[1]) | 0; w[2] = (c + IV[2]) | 0; w[3] = (d + IV[3]) | 0;
        w[4] = (e + IV[4]) | 0; w[5] = (f + IV[5]) | 0; w[6] = (g + IV[6]) | 0; w[7] = (h + IV[7]) | 0;
    }
    function word(s, i) { return s.charCodeAt(i) << 24 | s.charCodeAt(i + 1) << 16 | s.charCodeAt(i + 2) << 8 | s.charCodeAt(i + 3); }
    /* pin: 4 digits, salt: 16 letters or digits. Answers 64 hexadecimal digits. */
    function hash(pin, salt, rounds) {
        var w = new Array(64), i, out = "";
        for (i = 0; i < 64; i++) w[i] = 0;                                  // the first round starts from 32 empty bytes
        for (i = 0; i < rounds; i++) {
            w[8] = word(salt, 0); w[9] = word(salt, 4); w[10] = word(salt, 8); w[11] = word(salt, 12);
            w[12] = word(pin, 0); w[13] = 0x80000000 | 0; w[14] = 0; w[15] = 416;    // the end mark, then the length in bits
            block(w);
        }
        for (i = 0; i < 8; i++) out += ("0000000" + (w[i] >>> 0).toString(16)).slice(-8);
        return out;
    }
    function newSalt() {
        var out = "", b = [], i;
        try { b = global.crypto.getRandomValues(new Uint8Array(8)); } catch (e) {}
        for (i = 0; i < 8; i++) out += ("0" + (b[i] !== undefined ? b[i] : Math.floor(Math.random() * 256)).toString(16)).slice(-2);
        return out;
    }

    /* ---------- what is kept ----------
       { pins: { profile: { s: salt, h: hash, n: rounds } }, apps: [locked ids], tries, wait, until, free: { who, at } } */
    var L = read();
    function read() {
        var v = null;
        try { v = JSON.parse(global.localStorage.getItem(STORE) || "null"); } catch (e) {}
        v = v && typeof v === "object" ? v : {};
        /* A PIN that nobody could enter (a damaged store) would lock the owner out: it counts as none */
        var pins = {}, all = v.pins && typeof v.pins === "object" ? v.pins : {};
        Object.keys(all).forEach(function (id) {
            var k = all[id];
            if (k && /^[0-9a-f]{16}$/.test(k.s) && /^[0-9a-f]{64}$/.test(k.h) && k.n > 0 && k.n <= 100000) pins[id] = { s: k.s, h: k.h, n: Math.floor(k.n) };
        });
        return { pins: pins, apps: Array.isArray(v.apps) ? v.apps.filter(function (x) { return typeof x === "string"; }) : [],
                 tries: +v.tries || 0, wait: Math.min(+v.wait || 0, 300000), until: +v.until || 0,
                 free: v.free && typeof v.free.who === "string" && +v.free.at > 0 ? { who: v.free.who, at: +v.free.at } : null };
    }
    function save() { sys.save(STORE, L); }
    /* A screen starts in 1970 and gets the time once online: no date to go by until then */
    function clockSet() { return Date.now() > Date.UTC(2026, 0, 1); }

    function kid(p) { return !!(p && +p.kid); }
    function has(id) { due(); return !!L.pins[id]; }
    function byId(id) { return P.list().filter(function (p) { return p.id === id; })[0] || null; }
    function grownUps() { due(); return P.list().filter(function (p) { return !kid(p) && L.pins[p.id]; }); }
    /* The PINs that open something: a profile's own and the main profile's; "grown": any grown-up's */
    function openers(who) {
        var g = grownUps().map(function (p) { return p.id; });
        if (who === "grown") return g;
        return L.pins[who] ? [who].concat(g.slice(0, 1).filter(function (id) { return id !== who; })) : [];
    }
    function matches(who, pin) {
        return openers(who).some(function (id) { var k = L.pins[id]; return hash(pin, k.s, k.n) === k.h; });
    }
    function setPin(id, pin) {
        var s = newSalt();
        L.pins[id] = { s: s, h: hash(pin, s, ROUNDS), n: ROUNDS };
        if (L.free && L.free.who === id) L.free = null;
        L.tries = L.wait = L.until = 0;
        save();
        changed();
    }
    function dropPin(id) {
        if (!L.pins[id]) return;
        delete L.pins[id];
        L.tries = L.wait = L.until = 0;
        save();
        changed();
    }
    /* The PIN asked for is forgotten: that profile's, or every grown-up's (any of them would have done) */
    function forgetPins(who) { (who === "grown" ? openers("grown") : [who]).forEach(dropPin); L.free = null; save(); }
    var changeFns = [];
    function changed() {
        changeFns.forEach(function (fn) { try { fn(); } catch (e) {} });
        toEcho();
    }
    /* The Echo's list leaves the locked apps out (overlay.js) */
    function toEcho() { if (L.apps.length && APL.overlay && APL.overlay.refresh) APL.overlay.refresh(); }
    // A profile deleted: its number is used again for the next one, which must not get its PIN
    if (P.onRemove) P.onRemove(dropPin);

    /* ---------- "Remove It in 24 Hours": the way back without a phone ---------- */
    function due() {
        if (!L.free || !clockSet() || Date.now() < L.free.at) return;
        var who = L.free.who;
        L.free = null;                          // first: forgetPins asks again who has a PIN
        forgetPins(who);
    }

    /* ---------- wrong tries: three for nothing, then a wait that grows, 5 minutes at most ---------- */
    var WAITS = [0, 0, 0, 15, 30, 60, 120, 300];
    function waiting() {
        // The clock set back meanwhile must not make the wait longer than it was
        return Math.max(0, Math.min(L.until - Date.now(), L.wait));
    }
    function wrong() {
        L.tries++;
        L.wait = WAITS[Math.min(L.tries, WAITS.length - 1)] * 1000;
        L.until = L.wait ? Date.now() + L.wait : 0;
        save();
    }
    function right() {
        var told = L.free;
        if (!L.tries && !L.until && !told) return;
        L.tries = L.wait = L.until = 0;
        L.free = null;
        save();
        if (told) APL.toast(APL.t("Someone asked to remove a PIN after 24 hours: canceled."));
    }

    /* ---------- the full screens ---------- */
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }
    var open = [], back = null;
    /* Behind them all, as behind tvOS's own: what the Home Screen shows, else its wallpaper, blurred. Drawn once
       in a small canvas that the screen stretches: nothing is blurred live. */
    function backdrop(atOnce) {
        var node = el("div", "fambg"), art = sys.pref("shelfArt"), pic = APL.homePicture && APL.homePicture(), W = APL.wallpapers, w = null;
        back = node;
        document.body.appendChild(node);
        if (!atOnce) void node.offsetWidth;
        node.classList.add("is-open");
        if (art === "black") return;                              // chosen for an OLED panel: dark here too
        if (pic) { draw(node, pic); return; }
        w = W && W.current();
        if (w && w.stops) { node.style.background = "linear-gradient(" + TINT + ", " + TINT + "), " + w.css; return; }
        if (w && !w.url) w = W.list().filter(function (x) { return x.url && !x.user; })[0];       // the Aerial video, a picture not read yet
        if (!w) return;
        var img = new global.Image();
        img.onload = function () { if (back === node) draw(node, img); };
        img.src = global.APL_ASSET ? global.APL_ASSET(w.url) : w.url;
    }
    var TINT = "rgba(14, 16, 28, 0.46)";                          // white text stays easy to read on a white picture
    function draw(node, img) {
        var c = document.createElement("canvas"), ctx = c.getContext("2d"), soft = ctx && "filter" in ctx, m = soft ? 14 : 0;
        if (!ctx) return;
        c.width = soft ? 192 : 48; c.height = soft ? 108 : 27;    // without filters: smaller is softer
        if (soft) ctx.filter = "blur(7px) saturate(180%)";
        var r = Math.max((c.width + 2 * m) / img.naturalWidth, (c.height + 2 * m) / img.naturalHeight), dw = img.naturalWidth * r, dh = img.naturalHeight * r;
        try { ctx.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh); } catch (e) { return; }
        if (soft) ctx.filter = "none";
        ctx.fillStyle = TINT;
        ctx.fillRect(0, 0, c.width, c.height);
        node.appendChild(c);
    }

    /* A full screen above everything the launcher shows, with its own Nav, held on top of the others. One shows at
       a time, over the same backdrop. at once: no fade, so that nothing of the Home Screen shows before it. */
    function screen(cls, navOpts, atOnce) {
        var node = el("section", "fam " + cls), nav = new APL.Nav(navOpts), s;
        nav.held = true;
        // What the Home Screen was doing stops: a name being typed, a trailer
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        if (APL.trailer && APL.trailer.stop) APL.trailer.stop();
        if (!back) backdrop(atOnce);
        document.body.appendChild(node);
        if (!atOnce) void node.offsetWidth;
        APL.pushNav(nav);
        s = {
            node: node, nav: nav, closed: false,
            close: function () {
                if (s.closed) return;
                s.closed = true;
                APL.popNav(nav);
                open.splice(open.indexOf(s), 1);
                node.classList.remove("is-open");
                top();
                under();
                gone(node);
                if (!open.length && back) { back.classList.remove("is-open"); gone(back); back = null; }
            }
        };
        open.push(s);
        top();
        document.body.classList.add("has-fam");
        setTimeout(under, atOnce ? 0 : 240);
        return s;
    }
    function gone(node) { setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 260); }
    function top() { open.forEach(function (s, i) { s.node.classList.toggle("is-open", i === open.length - 1); }); }
    /* Once the fade is over, nothing of the Home Screen is drawn under them */
    function under() {
        document.body.classList.toggle("has-fam", open.length > 0);
        document.body.classList.toggle("has-fam-solid", open.length > 0);
    }
    /* The Control Center, the App Switcher and the rest have nothing to do over these screens. Blue (Home on
       some screens) goes on to the launcher, whose Home closes them the way Back does. */
    APL.addHotkey(function (code) {
        var K = APL.KEY;
        return open.length > 0 && (code === K.RED || code === K.GREEN || code === K.YELLOW || code === K.MEDIA_PLAY_PAUSE);
    });

    /* A question over them (APL.alert would open under): the same fields, and it answers { close } */
    function sheet(spec) {
        var s, box = el("div", "fam__sheet"), btns = el("div", "fam__btns"), done = false;
        function shut() { if (done) return; done = true; s.close(); if (spec.onClose) spec.onClose(); }
        box.appendChild(el("h2", "fam__title", spec.title || ""));
        if (spec.message) box.appendChild(el("p", "fam__text", spec.message));
        if (spec.node) box.appendChild(spec.node);
        var tiles = spec.buttons.map(function (b) {
            var e = el("div", "fam__btn" + (b.destructive ? " is-destructive" : ""), b.label);
            btns.appendChild(e);
            return e;
        });
        box.appendChild(btns);
        s = screen("fam--sheet", {
            onSelect: function (i) { var b = spec.buttons[i]; shut(); if (b && b.run) b.run(); },
            onBack: function () { shut(); if (spec.cancel) spec.cancel(); }
        });
        s.node.appendChild(box);
        s.nav.setTiles(tiles);
        s.nav.focus(spec.focus || 0);
        return { close: shut };
    }

    /* The number keys of the remote: Samsung gives them to an app that asks, and only while the pad is there */
    function digitKeys(on) {
        var d = global.tizen && global.tizen.tvinputdevice;
        for (var i = 0; d && i < 10; i++) try { if (on) d.registerKey(String(i)); else d.unregisterKey(String(i)); } catch (e) {}
    }

    var BACKSPACE = '<svg viewBox="0 0 24 24" width="42" height="42" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
                    '<path d="M9 5.5h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9L3 12z"/><path d="M11.5 9.5l5 5M16.5 9.5l-5 5"/></svg>';
    var IDLE_MS = 60000;
    /* The pad, as tvOS asks for a passcode: four boxes and one row of digits. The remote's number keys, or the
       arrows and OK. No digit is ever written on the screen.
       o: { title, text, check(pin): true | a sentence to show, penalty, forgot(close), done(), cancel() } */
    function pad(o) {
        var typed = "", busy = false, clock = 0, idle = 0, ended = false, s;
        var box = el("div", "pin"), dots = el("div", "pin__dots"), text = el("p", "pin__text", o.text || ""), keys = el("div", "pin__keys");
        box.appendChild(el("h2", "fam__title", o.title));
        for (var i = 0; i < 4; i++) dots.appendChild(el("i"));
        box.appendChild(text); box.appendChild(dots); box.appendChild(keys);
        var tiles = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "back"].map(function (k) {
            var e = el("div", "pin__key", k === "back" ? "" : k);
            if (k === "back") e.innerHTML = BACKSPACE;
            e._key = k;
            keys.appendChild(e);
            return e;
        });
        var forgot = el("div", "pin__forgot", APL.t("Forgot the PIN?"));
        box.appendChild(forgot);

        function paint() { [].forEach.call(dots.children, function (d, n) { d.classList.toggle("is-on", n < typed.length); }); }
        function say(t, bad) { text.textContent = t || ""; text.classList.toggle("is-bad", !!bad); }
        function alive() {                                       // nobody there: the pad goes away by itself
            clearTimeout(idle);
            idle = setTimeout(function () { if (APL.topNav() !== s.nav) alive(); else end(o.cancel); }, IDLE_MS);   // the phone's code may be over it
        }
        function end(then) {
            if (ended) return;
            ended = true;
            clearInterval(clock); clearTimeout(idle);
            digitKeys(false);
            s.close();
            if (then) then();
        }
        function offer() {
            var on = !!o.forgot && L.tries >= 3, list = on ? tiles.concat(forgot) : tiles;
            forgot.classList.toggle("is-on", on);
            if (s.nav.tiles.length !== list.length) { var at = s.nav.index; s.nav.setTiles(list); s.nav.focus(Math.max(0, Math.min(at, list.length - 1))); }
        }
        function hold() {
            var left = o.penalty ? waiting() : 0;
            clearInterval(clock); clock = 0;
            keys.classList.toggle("is-off", left > 0);
            if (!left) return;
            var tick = function () {
                var ms = waiting();
                if (ms <= 0) { clearInterval(clock); clock = 0; keys.classList.remove("is-off"); say(o.text); return; }
                say(APL.t("Too many wrong tries. Try again in {n} s.", { n: Math.ceil(ms / 1000) }), true);
            };
            tick();
            clock = setInterval(tick, 1000);
        }
        function check() {
            busy = true;
            // The fourth dot is drawn first: the hash takes a moment on an old TV
            setTimeout(function () {
                if (ended) return;
                var r = o.check(typed);
                if (r === true) { if (o.penalty) right(); end(function () { o.done(); }); return; }
                typed = "";
                if (o.penalty) wrong();
                if (r.next) { busy = false; paint(); say(r.next); return; }        // the next step of a new PIN
                if (APL.sound) APL.sound.edge();
                dots.classList.add("is-wrong");
                say(r.bad, true);
                setTimeout(function () {
                    busy = false;
                    if (ended) return;
                    dots.classList.remove("is-wrong");
                    paint(); offer(); hold();
                }, 420);
            }, 60);
        }
        function digit(d) {
            alive();
            if (busy || clock || typed.length > 3) return;
            typed += d;
            paint();
            if (typed.length === 1 && text.classList.contains("is-bad")) say(o.text);
            if (typed.length === 4) check();
        }
        s = screen("fam--pin", {
            onSelect: function (n, t) {
                alive();
                if (t === forgot) { o.forgot(function () { end(o.done); }); return; }
                if (t._key !== "back") { digit(t._key); return; }
                if (!busy && typed) { typed = typed.slice(0, -1); paint(); }
            },
            onKey: function (code) {
                alive();
                var d = code >= 48 && code <= 57 ? code - 48 : code >= 96 && code <= 105 ? code - 96 : -1;
                if (d < 0) return false;
                if (APL.sound) APL.sound.tick();
                digit(String(d));
                return true;
            },
            onBack: function () { end(o.cancel); }
        });
        s.node.appendChild(box);
        s.nav.setTiles(tiles);
        s.nav.focus(0);
        digitKeys(true);
        offer();
        hold();
        alive();
        return { close: end };
    }

    /* Asks for the PIN of who (a profile, or "grown"). o: { why, ok, cancel } */
    function ask(who, o) {
        var g = grownUps(), one = who === "grown" ? (g.length === 1 ? g[0] : null) : byId(who);
        pad({
            penalty: true, text: o.why || APL.t("Use the number keys or the pad."),
            title: one ? APL.t("Enter {name}'s PIN", { name: one.name }) : APL.t("Enter a Grown-Up's PIN"),
            check: function (pin) { return matches(who, pin) || { bad: APL.t("Wrong PIN") }; },
            forgot: function (done) { forgotten(who, one, done); },
            done: o.ok, cancel: o.cancel
        });
    }

    /* ---------- "Forgot the PIN?": offered after three wrong tries, never a dead end ---------- */
    function when(ts) {
        var d = new Date(ts), h = d.getHours(), m = ("0" + d.getMinutes()).slice(-2);
        return sys.pref("clock24") ? ("0" + h).slice(-2) + ":" + m : ((h % 12) || 12) + ":" + m + (h < 12 ? " AM" : " PM");
    }
    /* The phone's page for it (phone.js): one button, and that message only. The usual page's copy of the settings
       has no place on it. */
    function phonePage(name, done) {
        var t = APL.t, over = false;
        return {
            alert: sheet, texts: {}, script: "$('pin').onclick=function(){send({type:'pin'},'pinSt');};",
            message: t("Scan the code with your phone's camera, on the same network as the screen, then remove the PIN there."),
            html: function (esc) {
                return "<section><h2>" + esc(t("Forgot the PIN?")) + "</h2><p>" + esc(name ? t("Removes {name}'s PIN from the screen. A new one is then chosen there.", { name: name })
                                                                                          : t("Removes the grown-ups' PINs from the screen. New ones are then chosen there.")) + "</p>" +
                       '<button id="pin">' + esc(t("Remove the PIN")) + '</button><div class="st" id="pinSt"></div></section>';
            },
            handle: function (o) { if (over || o.type !== "pin") return; over = true; APL.phone.close(); done(); }
        };
    }
    function forgotten(who, one, done) {
        var main = grownUps()[0], lines = [], buttons = [];
        if (who !== "grown" && main && main.id !== who) lines.push(APL.t("{name}'s PIN opens this profile too.", { name: main.name }));
        lines.push(L.free ? APL.t("The PIN goes away by itself tomorrow at {time}. The right PIN entered before then cancels it.", { time: when(L.free.at) })
                          : APL.t("Remove it from your phone, on the same network. Without a phone, it can go away by itself after 24 hours."));
        if (APL.phone && APL.phone.available()) buttons.push({ label: APL.t("Use My Phone"), run: function () {
            APL.phone.open(phonePage(one ? one.name : "", function () {
                forgetPins(who);
                APL.toast(APL.t("The PIN is removed. Choose a new one in the profile's menu."), true);
                done();
            }));
        } });
        if (!L.free) buttons.push({ label: APL.t("Remove It in 24 Hours"), run: function () {
            if (!clockSet()) { APL.toast(APL.t("The screen doesn't have the time yet. Try again in a minute.")); return; }
            L.free = { who: who, at: Date.now() + DAY };
            save();
            APL.toast(APL.t("The PIN goes away by itself tomorrow at {time}. The right PIN entered before then cancels it.", { time: when(L.free.at) }));
        } });
        buttons.push({ label: APL.t("Cancel") });
        sheet({ title: APL.t("Forgot the PIN?"), message: lines.join("\n"), buttons: buttons });
    }

    /* A new PIN, typed twice. then(true) once it is set, then(false) if not. */
    function choose(p, then) {
        var first = "";
        pad({
            title: APL.t("New PIN for {name}", { name: p.name }), text: APL.t("Choose 4 digits."),
            check: function (pin) {
                if (!first) { first = pin; return { next: APL.t("Enter it again.") }; }
                if (pin === first) return true;
                first = "";
                return { bad: APL.t("Not the same PIN twice. Choose 4 digits.") };
            },
            done: function () { setPin(p.id, first); if (then) then(true); },
            cancel: function () { if (then) then(false); }
        });
    }

    /* ---------- the gates ----------
       Each answers true when it takes over: the PIN is asked, and run comes after the right one. While run goes,
       the gates behind it let it through (the Settings tile opens Settings, which has a gate of its own).
       passing: whose PIN was just given. */
    var passing = "", openedAt = -Infinity;
    function page() { return global.performance && performance.now ? performance.now() : Date.now(); }
    function gate(who, why, run) {
        ask(who, { why: why, ok: function () { passing = who; try { run(); } finally { passing = ""; } } });
        return true;
    }
    /* What leaves the launcher's protection: its Settings, the TV's own settings and home, Vetro (root) */
    var OWNERS = /^(apl\.settings$|apl\.samsunghome$|vetrotvapp\.|com\.palm\.app\.settings|com\.(google\.)?android\.tv\.settings$|com\.android\.settings$|com\.amazon\.tv\.settings)/;
    function locked(id) { return L.apps.indexOf(id) !== -1 && grownUps().length > 0; }
    function kidHeld() { return kid(P.current()) && grownUps().length > 0; }

    function app(a, run) {
        if (!a || a.folder) return false;
        if (!passing && APL.screenTime && APL.screenTime.over()) return true;           // its full screen is up, or comes back up
        if (passing || (!locked(a.id) && !(kidHeld() && OWNERS.test(a.id)))) {
            if (a.id !== "apl.settings") openedAt = page();              // something else is about to be in front (whoswatching.js)
            return false;
        }
        return gate("grown", a.name ? APL.t("To open {app}", { app: a.name }) : "", run);
    }
    function settings(run) { return app({ id: "apl.settings", name: APL.t("Settings") }, run); }
    /* Changing the household from a kids profile, or a profile with a PIN from another one */
    function manage(p, run) {
        if (passing) return false;
        if (kidHeld()) return gate("grown", "", run);
        return !!p && p.id !== P.current().id && has(p.id) && gate(p.id, "", run);
    }
    /* Going to profile p. arriving: from Who's Watching?, where two kids may each choose their own, unless the one
       who leaves has no time left today. */
    function profile(p, run, arriving) {
        var cur = P.current();
        if (passing) return false;
        if (has(p.id) && (arriving || p.id !== cur.id)) return gate(p.id, "", run);
        if (p.id === cur.id || !kidHeld()) return false;
        if (arriving && kid(p) && !(APL.screenTime && APL.screenTime.isOver(cur))) return false;
        return gate("grown", APL.t("To leave {name}'s profile", { name: cur.name }), run);
    }

    /* ---------- menus and Settings ---------- */
    function setLock(id, on) {
        L.apps = L.apps.filter(function (x) { return x !== id; });
        if (on) L.apps.push(id); else if (!L.apps.length && APL.overlay && APL.overlay.refresh) APL.overlay.refresh();
        save();
        toEcho();
    }
    /* A lock needs a grown-up's PIN: chosen now if there is none (from a kids profile, by the first grown-up) */
    function needPin(why, then) {
        if (grownUps().length) { then(); return; }
        var p = kid(P.current()) ? P.list().filter(function (x) { return !kid(x); })[0] : P.current();
        if (!p) { APL.toast(APL.t("Every profile here is a kids profile: a PIN needs a grown-up's.")); return; }
        APL.alert({ title: APL.t("Set a PIN First"), message: why,
                    buttons: [{ label: APL.t("Set a PIN"), run: function () { choose(p, function (ok) { if (ok) then(); }); } }, { label: APL.t("Cancel") }] });
    }
    /* The line of the menu of an app (hold OK), null when it has none: a folder, an input (Sources opens it too),
       or a kids profile */
    function menuItem(a) {
        if (!a || a.folder || kid(P.current()) || /^apl\.source\./.test(a.id)) return null;
        if (locked(a.id)) return { label: APL.t("Remove the Lock"), icon: "lock", run: function () {
            ask("grown", { why: APL.t("To unlock {app}", { app: a.name }), ok: function () { setLock(a.id, false); APL.toast(APL.t("“{app}” opens without a PIN again", { app: a.name }), true); } });
        } };
        return { label: APL.t("Lock with PIN"), icon: "lock", run: function () {
            needPin(APL.t("{app} then asks for it each time it is opened.", { app: a.name }), function () {
                setLock(a.id, true);
                APL.toast(APL.t("“{app}” now asks for a PIN", { app: a.name }), true);
            });
        } };
    }
    /* The lines of a profile's menu (hold OK on it, profiles.js) */
    function profileItems(p, reopen) {
        var given = passing === p.id;                    // just typed, to open this menu: not asked twice
        function sure(then) { if (given) then(); else ask(p.id, { ok: then }); }
        function set() { choose(p, function (ok) { reopen(); if (ok && !suggestWho(p)) APL.toast(APL.t("{name}'s PIN is set.", { name: p.name }), true); }); }
        if (!has(p.id)) return [{ label: APL.t("Set a PIN"), icon: "lock", run: set }];
        return [
            { label: APL.t("Change the PIN"), icon: "lock", run: function () { sure(set); } },
            { label: APL.t("Remove the PIN"), icon: "lock", run: function () {
                sure(function () { dropPin(p.id); reopen(); APL.toast(APL.t("{name}'s PIN is removed.", { name: p.name }), true); });
            } }
        ];
    }
    /* A PIN on a profile the screen comes back to by itself protects little: said once it is set */
    function suggestWho(p) {
        if (!APL.who || +sys.pref("whoWatching") || P.list().length < 2) return false;
        APL.alert({ title: APL.t("Turn On Who's Watching?"),
                    message: APL.t("The screen comes back to the last profile, even {name}'s, without asking for its PIN. With Who's Watching? it asks first.", { name: p.name }),
                    buttons: [{ label: APL.t("Turn On"), run: function () { sys.setPref("whoWatching", APL.who.DEFAULT); } }, { label: APL.t("Not Now") }] });
        return true;
    }
    /* Settings › Users and Accounts › Locked Apps: Settings and the store first */
    function lockRows() {
        var first = function (a) { return a.id === "apl.settings" ? 0 : STORES.test(a.id) ? 1 : 2; };
        var list = ((APL.allApps && APL.allApps()) || []).filter(function (a) { return !a.folder && !/^apl\.source\./.test(a.id); });
        return list.slice().sort(function (a, b) { return first(a) - first(b) || String(a.name).localeCompare(String(b.name), APL.locale, { sensitivity: "base" }); })
            .map(function (a) {
                return { type: "pick", label: a.name, get: function () { return locked(a.id); }, options: [[true, APL.t("Locked")], [false, APL.t("Not Locked")]],
                         set: function (on, done) {
                             if (!on) { setLock(a.id, false); done(); return; }
                             needPin(APL.t("{app} then asks for it each time it is opened.", { app: a.name }), function () { setLock(a.id, true); done(); });
                         },
                         desc: APL.t("The PIN is asked each time {app} is opened from APL Launcher. A button of the remote made for one app still opens it directly.", { app: a.name }) };
            });
    }
    var STORES = /^com\.samsung\.[\w.]*\.store$|samsungapps|^org\.volt\.apps|^com\.webos\.app\.discovery|^com\.android\.vending$|^com\.amazon\.venezia/i;

    APL.pin = {
        has: has, locked: locked, isKid: kid, grownUps: grownUps, ask: ask, choose: choose,
        app: app, settings: settings, manage: manage, profile: profile,
        menuItem: menuItem, profileItems: profileItems, lockRows: lockRows, needPin: needPin,
        onChange: function (fn) { changeFns.push(fn); },
        screen: screen, sheet: sheet, busy: function () { return open.length > 0; }, when: when, clockSet: clockSet, openedAt: function () { return openedAt; },
        hash: hash, digitKeys: digitKeys
    };
})(window);
