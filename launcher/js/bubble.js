/* ============================================================
   bubble.js: the launcher's one place for a few words at the top of the screen (2.0).

   They come, stay a few seconds and go. Two looks, both Apple's:
     level 1   a black pill at the top centre, the iPhone's Dynamic Island: what plays on the phone (nowplaying.js)
     level 2   a card at the top right, tvOS's notices (AirPods, a HomeKit doorbell): an alert (homealerts.js). With a
               camera's picture, the picture is on top and the words under it.
   There is one at a time. An alert takes the place of the music and waits its turn behind another alert. The music
   never shows over something that is open (Settings, Search, a question, the Control Center, the screen saver, a
   trailer); an alert does. Do Not Disturb keeps both quiet.
   It moves with transform and opacity only, and leaves the page's layers when it has gone. No key is taken from
   the remote. The same file draws over the other apps on Android (android/web/island.html); on Samsung, APL
   Overlay draws the same bubble (overlay/PanelBubble.cs).

     APL.bubble.show({ key, level, ms, mini (ms, small afterwards), color, eyebrow, title, text,
                       picture (an address), wide (a camera: 16:9), fit (a logo, shown whole), icon (js/icons.js),
                       ok (true: the OK key opens it, and the card says so; the caller takes the key), bar: { pos, dur, at, playing, speed } })
     APL.bubble.update(...)   the same, only if that key is the one shown: its words change, its time does not
     APL.bubble.hide(key)
   (2.1) A card can carry something of its caller's (livecard.js, the live doorbell): live (an element in the picture's
   place), foot (an element under the words), full (it takes the whole screen), begin() when it comes on the screen,
   end() when it leaves it. more(key, ms) gives it more time; watch(fn) and room() are for what steps aside for the
   bubble (activities.js).
   Every word is set as text, never as HTML.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL = global.APL || {};
    var ALONE = !!global.APL_ISLAND_PAGE;              // island.html: over another app, nothing else on the page
    var root = null, el = {}, cur = null, queue = [], state = "", stepTimer = 0, tickTimer = 0, goneTimer = 0, idle = null, watchers = [];

    var CSS =
        ".bub{position:fixed;top:34px;left:50%;width:0;height:0;z-index:48;pointer-events:none;color:#fff;display:none}" +
        ".bub.is-alert{z-index:62}" +                                  // over the screen saver too
        ".bub__mini,.bub__full{position:absolute;top:0;background:#000;overflow:hidden;opacity:0;will-change:transform,opacity;" +
        "transform-origin:50% 0;transition:transform .5s cubic-bezier(.3,1.3,.5,1),opacity .22s ease;" +
        "box-shadow:0 0 0 1.5px rgba(255,255,255,.08),0 18px 50px rgba(0,0,0,.5),0 0 60px var(--bub-glow,transparent)}" +
        ".bub__mini{left:-165px;width:330px;height:74px;border-radius:37px;transform:scale(.8);display:flex;align-items:center;justify-content:space-between;padding:0 24px 0 12px;box-sizing:border-box}" +
        ".bub__full{left:-430px;width:860px;height:196px;border-radius:58px;transform:translateY(-20px) scale(.36);display:flex;padding:26px 40px 26px 26px;box-sizing:border-box}" +
        ".bub.is-mini .bub__mini,.bub.is-open.is-music .bub__full{opacity:1;transform:none}" +
        // The card is as wide as tvOS's, and as tall as its words
        ".bub__card{position:fixed;top:40px;right:42px;width:560px;box-sizing:border-box;border-radius:46px;background:rgba(46,46,50,.98);overflow:hidden;opacity:0;" +
        "transform:translateX(70px);transition:transform .45s cubic-bezier(.2,.9,.25,1),opacity .25s ease;will-change:transform,opacity;" +
        "box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.09),0 24px 60px rgba(0,0,0,.45)}" +
        ".bub.is-open.is-alert .bub__card{opacity:1;transform:none}" +
        ".bub__shot{display:none;margin:14px 14px 0;height:299px;border-radius:33px;overflow:hidden;background:#1c1c1e}" +
        ".bub.is-wide .bub__shot{display:block}" +
        ".bub__shot img,.bub__badge img{width:100%;height:100%;object-fit:cover;display:block}" +
        ".bub__line{display:flex;align-items:center;min-height:120px;box-sizing:border-box;padding:20px 34px 20px 22px}" +
        ".bub__badge{flex:none;width:76px;height:76px;margin-right:22px;border-radius:50%;overflow:hidden;background:var(--bub-color,#0a84ff);display:flex;align-items:center;justify-content:center}" +
        ".bub__badge.is-picture{border-radius:20px;background:#1c1c1e}" +
        ".bub__badge.is-fit{padding:9px;box-sizing:border-box;background:#23262f}.bub__badge.is-fit img{object-fit:contain}" +
        ".bub__ok{display:none;flex:none;margin-left:20px;height:46px;padding:0 15px;border-radius:14px;line-height:46px;font-size:21px;font-weight:700;background:rgba(255,255,255,.16)}" +
        ".bub.has-ok .bub__ok{display:block}.theme-light .bub__ok{background:rgba(0,0,0,.08)}" +
        ".bub__line .bub__eyebrow{font-size:21px;line-height:26px}" +
        ".bub__line .bub__title{font-size:30px;line-height:38px;margin-top:0}" +
        ".bub__line .bub__text{font-size:25px;line-height:31px;max-height:93px;-webkit-line-clamp:3}" +
        ".theme-light .bub__card{background:rgba(246,246,248,.98);color:#1d1d1f;box-shadow:0 0 0 1px rgba(0,0,0,.06),0 24px 60px rgba(0,0,0,.28)}" +
        ".theme-light .bub__line .bub__text{color:rgba(60,60,67,.72)}.theme-light .bub__line .bub__eyebrow{color:rgba(60,60,67,.72)}" +
        ".theme-light .bub__badge{color:#fff}" +
        ".bub__dot{width:52px;height:52px;border-radius:15px;overflow:hidden;background:#2c2c2e;display:flex;align-items:center;justify-content:center}" +
        ".bub__dot img{width:100%;height:100%;object-fit:cover;display:block}" +
        ".bub__dot.is-icon{background:var(--bub-color,#0a84ff)}" +
        ".bub__eq{display:flex;align-items:center;height:34px}" +
        ".bub__eq i{width:7px;height:34px;margin-left:6px;border-radius:4px;background:var(--bub-color,#8e8e93);transform:scaleY(.3)}" +
        // The equalizer moves only while the small bubble is there, and a fixed number of times
        ".bub.is-mini.is-playing .bub__eq i{animation:bub-eq .9s ease-in-out 26 alternate}" +
        ".bub__eq i:nth-child(2){animation-delay:-.3s!important}.bub__eq i:nth-child(3){animation-delay:-.6s!important}.bub__eq i:nth-child(4){animation-delay:-.15s!important}" +
        "@keyframes bub-eq{0%{transform:scaleY(.2)}50%{transform:scaleY(1)}100%{transform:scaleY(.45)}}" +
        ".bub__pic{flex:none;width:144px;height:144px;margin-right:28px;border-radius:32px;overflow:hidden;background:#2c2c2e;display:flex;align-items:center;justify-content:center}" +
        ".bub__pic img{width:100%;height:100%;object-fit:cover;display:block}" +
        ".bub__pic.is-icon{background:var(--bub-color,#0a84ff)}" +
        ".bub__words{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center}" +
        ".bub__eyebrow,.bub__title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
        ".bub__eyebrow{font-size:22px;line-height:28px;font-weight:700;letter-spacing:.02em;color:var(--bub-light,#aeaeb2)}" +
        ".bub__title{font-size:38px;line-height:46px;font-weight:700;margin-top:2px}" +
        ".bub__text{font-size:27px;line-height:33px;max-height:66px;color:rgba(235,235,245,.68);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}" +
        ".bub.has-bar .bub__text{white-space:nowrap;text-overflow:ellipsis;display:block}" +
        ".bub__bar{display:none;align-items:center;margin-top:12px;font-size:20px;line-height:24px;color:rgba(235,235,245,.6)}" +
        ".bub.has-bar .bub__bar{display:flex}" +
        ".bub__track{flex:1;height:8px;margin:0 16px;border-radius:4px;background:rgba(255,255,255,.18);overflow:hidden}" +
        ".bub__track i{display:block;height:100%;background:#fff;border-radius:4px;transform-origin:0 50%;transform:scaleX(0)}" +
        ".bub__foot{display:none}.bub.has-foot .bub__foot{display:block}" +
        // Something opens over the Home Screen: the music leaves at once
        "body.has-cc .bub.is-music,body.has-alert .bub.is-music,body.has-settings .bub.is-music{display:none!important}";

    function make(tag, cls, parent) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (parent) parent.appendChild(e);
        return e;
    }
    function build() {
        if (root) return;
        make("style", "", document.head).textContent = CSS;
        root = make("div", "bub");
        root.setAttribute("aria-live", "polite");
        var mini = make("div", "bub__mini", root), i;
        el.mini = make("div", "bub__dot", mini);
        var eq = make("div", "bub__eq", mini);
        for (i = 0; i < 4; i++) make("i", "", eq);
        var full = make("div", "bub__full", root);
        el.pic = make("div", "bub__pic", full);
        var words = make("div", "bub__words", full);
        el.eyebrow = make("div", "bub__eyebrow", words);
        el.title = make("div", "bub__title", words);
        el.text = make("div", "bub__text", words);
        var bar = make("div", "bub__bar", words);
        el.pos = make("span", "", bar);
        el.fill = make("i", "", make("div", "bub__track", bar));
        el.dur = make("span", "", bar);
        var card = make("div", "bub__card", root), line;
        el.shot = make("div", "bub__shot", card);
        line = make("div", "bub__line", card);
        el.badge = make("div", "bub__badge", line);
        words = make("div", "bub__words", line);
        el.cardEyebrow = make("div", "bub__eyebrow", words);
        el.cardTitle = make("div", "bub__title", words);
        el.cardText = make("div", "bub__text", words);
        make("div", "bub__ok", line).textContent = "OK";
        el.foot = make("div", "bub__foot", card);
        document.body.appendChild(root);
    }
    function put(box, node) {
        if (box.firstChild === node) return;
        box.innerHTML = "";
        box.__is = "";
        box.appendChild(node);
    }
    function say(node, words) { node.textContent = words || ""; node.style.display = words ? "" : "none"; }
    /* The picture, or the icon in its place. The picture is an address the callers checked (a JPEG in base64, or a
       camera of the house): one that does not load leaves the icon. */
    function fill(o, box, size) {
        var want = o.picture ? "p" + o.picture : "i" + (o.icon || "music"), img;
        if (box.__is === want) return;
        box.__is = want;
        box.innerHTML = "";
        if (!o.picture) { if (APL.icon) box.innerHTML = APL.icon(o.icon || "music", size, size > 50 ? 1.7 : 2); return; }
        img = make("img", "", box);
        img.alt = "";
        img.onerror = function () { if (box.__is !== want) return; box.__is = ""; o.picture = ""; o.wide = false; if (cur === o) { paint(); if (cur) classes(); } };
        img.src = o.picture;
    }

    function clock(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); }
    /* Where the song is: the phone only says when something changes, the bar moves here */
    function position(b) {
        var p = b.pos + (b.playing ? (Date.now() - b.at) * (b.speed || 1) : 0);
        return Math.max(0, b.dur > 0 ? Math.min(p, b.dur) : p);
    }
    /* A colour of the cover can be close to black: lighter, so the words read on the bubble */
    function lighter(hex) {
        var out = "#", i, v;
        for (i = 1; i < 7; i += 2) { v = Math.min(255, Math.round(parseInt(hex.substr(i, 2), 16) * 0.55 + 115)); out += (v < 16 ? "0" : "") + v.toString(16); }
        return out;
    }

    /* Is something open that the music must not cover? */
    function open(p) { return !!(p && ((p.isOpen && p.isOpen()) || (p.isActive && p.isActive()) || (p.playing && p.playing()))); }
    function busy() {
        if (ALONE) return false;
        if (APL.pin && APL.pin.busy()) return true;
        return [APL.who, APL.settings, APL.search, APL.controlCenter, APL.alert, APL.contextMenu, APL.folders, APL.profilesUI, APL.switcher, APL.sources, APL.today, APL.screensaver, APL.trailer].some(open);
    }
    /* Do Not Disturb; and with the picture off (screenoff.js) nobody would see it */
    function quiet() { return !!((APL.sys && APL.sys.pref && APL.sys.pref("dnd")) || (APL.screenOff && APL.screenOff.isOff())); }
    function allowed(level) { return !(document.hidden && !ALONE) && !quiet() && (level > 1 || !busy()); }

    function paint() {
        var o = cur, color = /^#[0-9a-f]{6}$/i.test(o.color || "") ? o.color : "#8e8e93", style = root.style;
        style.setProperty("--bub-color", color);
        style.setProperty("--bub-light", lighter(color));
        style.setProperty("--bub-glow", color + "66");
        if (o.level > 1) {
            say(el.cardEyebrow, o.eyebrow);
            say(el.cardTitle, o.title);
            say(el.cardText, o.text);
            if (o.foot) put(el.foot, o.foot);
            if (o.live) { put(el.shot, o.live); fill({ icon: o.icon }, el.badge, 42); }
            else if (o.wide && o.picture) { fill(o, el.shot, 84); fill({ icon: o.icon }, el.badge, 42); }
            else fill(o, el.badge, 42);
            el.badge.className = "bub__badge" + (o.picture && !o.wide && !o.live ? " is-picture" + (o.fit ? " is-fit" : "") : "");
            return;
        }
        say(el.eyebrow, o.eyebrow);
        el.title.textContent = o.title || "";
        say(el.text, o.text);
        fill(o, el.pic, 84);
        fill(o, el.mini, 32);
        el.pic.className = "bub__pic" + (o.picture ? "" : " is-icon");
        el.mini.className = "bub__dot" + (o.picture ? "" : " is-icon");
        tick();
    }
    function tick() {
        var b = cur && cur.bar;
        if (cur && cur.level < 2 && !allowed(1)) { gone(); return; }         // a panel opened since
        if (!b) return;
        var p = position(b);
        el.pos.textContent = clock(p);
        el.dur.textContent = b.dur > 0 ? clock(b.dur) : "";
        el.fill.style.transform = "scaleX(" + (b.dur > 0 ? Math.round(1000 * p / b.dur) / 1000 : 0) + ")";
    }
    function classes() {
        root.className = "bub" + (cur.level > 1 ? " is-alert" : " is-music") + (state ? " is-" + state : "") + (cur.live || (cur.wide && cur.picture) ? " is-wide" : "") +
                         (cur.live ? " is-live" : "") + (cur.foot ? " has-foot" : "") + (cur.full ? " is-full" : "") +
                         (cur.bar ? " has-bar" : "") + (cur.bar && cur.bar.playing ? " is-playing" : "") + (cur.ok ? " has-ok" : "");
    }
    function step(name, ms, then) {
        state = name;
        clearTimeout(stepTimer);
        clearInterval(tickTimer);
        classes();
        if (name) tickTimer = setInterval(tick, 1000);
        if (then) stepTimer = setTimeout(then, ms);
    }
    function reveal() {
        build();
        clearTimeout(goneTimer);
        root.style.display = "block";
        paint();
        void root.offsetWidth;                     // it starts small: the browser has to see that first
        step("open", cur.ms, rest);
        tell();
        if (cur && cur.begin) { var begin = cur.begin; cur.begin = null; begin(); }
    }
    /* Open, then small for a while (the music on the Home Screen), then gone */
    function rest() {
        if (cur && cur.mini && !queue.length) step("mini", cur.mini, gone); else gone();
    }
    function gone() {
        if (!cur) return;
        var was = cur;
        step("", 0, null);
        cur = null;
        if (was.end) was.end();
        clearTimeout(goneTimer);
        goneTimer = setTimeout(function () {
            root.style.display = "none";
            var next = queue.shift();
            if (next) show(next); else { tell(); if (idle) idle(); }
        }, 520);
    }
    /* Those who give their place to the bubble: it has come, or there is nothing left to show */
    function tell() { watchers.forEach(function (fn) { try { fn(!!cur); } catch (e) {} }); }

    function show(o) {
        o.level = o.level || 1;
        if (!allowed(o.level)) return false;
        if (cur && cur.level > o.level) return false;
        if (cur && cur.level > 1 && cur.key !== o.key) {
            if (queue.length < 5) queue.push(o);
            return true;
        }
        if (cur && cur !== o && cur.end) cur.end();
        cur = o;
        reveal();
        return true;
    }
    function update(o) {
        if (!cur || cur.key !== o.key) return;
        var ms = cur.ms, mini = cur.mini, level = cur.level;
        cur = o; cur.ms = ms; cur.mini = mini; cur.level = level;
        paint();
        if (cur) classes();
    }
    function hide(key) {
        queue = queue.filter(function (o) { return key && o.key !== key; });
        if (cur && (!key || cur.key === key)) gone();
    }
    /* An app comes in front: nothing waits here for the way back */
    document.addEventListener("visibilitychange", function () { if (document.hidden && !ALONE) { queue = []; if (cur) gone(); } });
    if (APL.sys && APL.sys.onPref) APL.sys.onPref("dnd", function (on) { if (on) hide(); });

    APL.bubble = {
        show: show, update: update, hide: hide,
        shown: function () { return cur ? cur.key : ""; },
        position: position, clock: clock,
        more: function (key, ms) { if (cur && cur.key === key && state === "open") { clearTimeout(stepTimer); stepTimer = setTimeout(rest, ms); } },
        watch: function (fn) { watchers.push(fn); },
        room: function () { return !cur && allowed(1); },
        onIdle: function (fn) { idle = fn; }                   // island.html: its window can go
    };
})(window);
