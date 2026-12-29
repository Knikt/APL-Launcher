/* ============================================================
   bubble.js: the launcher's one bubble, at the top centre of the screen (2.0).

   A black pill that opens out of the top edge, like Apple's Dynamic Island, says its few words and goes. Two users:
     nowplaying.js   what plays on the phone (level 1)
     homealerts.js   the doorbell, the washing machine (level 2)
   There is one at a time. An alert takes the place of the music and waits its turn behind another alert. The music
   never shows over something that is open (Settings, Search, a question, the Control Center, the screen saver, a
   trailer); an alert does. Do Not Disturb keeps both quiet.
   It moves with transform and opacity only, and leaves the page's layers when it has gone. No key is taken from
   the remote. The same file draws over the other apps on Android (android/web/island.html); on Samsung, APL
   Overlay draws the same bubble (overlay/PanelBubble.cs).

     APL.bubble.show({ key, level, ms, mini (ms, small afterwards), color, eyebrow, title, text,
                       picture (an address), wide (16:9), icon (js/icons.js), bar: { pos, dur, at, playing, speed } })
     APL.bubble.update(...)   the same, only if that key is the one shown: its words change, its time does not
     APL.bubble.hide(key)
   Every word is set as text, never as HTML.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL = global.APL || {};
    var ALONE = !!global.APL_ISLAND_PAGE;              // island.html: over another app, nothing else on the page
    var root = null, el = {}, cur = null, queue = [], state = "", stepTimer = 0, tickTimer = 0, goneTimer = 0, idle = null;

    var CSS =
        ".bub{position:fixed;top:34px;left:50%;width:0;height:0;z-index:48;pointer-events:none;color:#fff;display:none}" +
        ".bub.is-alert{z-index:62}" +                                  // over the screen saver too
        ".bub__mini,.bub__full{position:absolute;top:0;background:#000;overflow:hidden;opacity:0;will-change:transform,opacity;" +
        "transform-origin:50% 0;transition:transform .5s cubic-bezier(.3,1.3,.5,1),opacity .22s ease;" +
        "box-shadow:0 0 0 1.5px rgba(255,255,255,.08),0 18px 50px rgba(0,0,0,.5),0 0 60px var(--bub-glow,transparent)}" +
        ".bub__mini{left:-165px;width:330px;height:74px;border-radius:37px;transform:scale(.8);display:flex;align-items:center;justify-content:space-between;padding:0 24px 0 12px;box-sizing:border-box}" +
        ".bub__full{left:-430px;width:860px;height:196px;border-radius:58px;transform:translateY(-20px) scale(.36);display:flex;padding:26px 40px 26px 26px;box-sizing:border-box}" +
        ".bub.is-mini .bub__mini,.bub.is-open .bub__full{opacity:1;transform:none}" +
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
        ".bub.is-wide .bub__pic{width:256px}" +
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
        document.body.appendChild(root);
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
        return [APL.settings, APL.search, APL.controlCenter, APL.alert, APL.contextMenu, APL.folders, APL.profilesUI, APL.switcher, APL.sources, APL.screensaver, APL.trailer].some(open);
    }
    function quiet() { return !!(APL.sys && APL.sys.pref && APL.sys.pref("dnd")); }
    function allowed(level) { return !(document.hidden && !ALONE) && !quiet() && (level > 1 || !busy()); }

    function paint() {
        var o = cur, color = /^#[0-9a-f]{6}$/i.test(o.color || "") ? o.color : "#8e8e93", style = root.style, img;
        style.setProperty("--bub-color", color);
        style.setProperty("--bub-light", lighter(color));
        style.setProperty("--bub-glow", color + "66");
        el.eyebrow.textContent = o.eyebrow || "";
        el.eyebrow.style.display = o.eyebrow ? "" : "none";
        el.title.textContent = o.title || "";
        el.text.textContent = o.text || "";
        el.text.style.display = o.text ? "" : "none";
        // The picture is an address the callers checked (a JPEG in base64, or a camera of the house)
        var want = o.picture ? "p" + o.picture : "i" + (o.icon || "music");
        if (el.pic.__is !== want) {
            el.pic.__is = want;
            el.pic.innerHTML = "";
            if (o.picture) {
                img = make("img", "", el.pic);
                img.alt = "";
                img.onerror = function () { if (el.pic.__is === want) { el.pic.__is = ""; o.picture = ""; o.wide = false; if (cur === o) { paint(); classes(); } } };
                img.src = o.picture;
            } else if (APL.icon) el.pic.innerHTML = APL.icon(o.icon || "music", 84, 1.7);
            el.mini.innerHTML = "";
            if (o.picture) make("img", "", el.mini).src = o.picture;
            else if (APL.icon) el.mini.innerHTML = APL.icon(o.icon || "music", 32, 2);
        }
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
        root.className = "bub" + (cur.level > 1 ? " is-alert" : " is-music") + (state ? " is-" + state : "") + (cur.wide && cur.picture ? " is-wide" : "") +
                         (cur.bar ? " has-bar" : "") + (cur.bar && cur.bar.playing ? " is-playing" : "");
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
    }
    /* Open, then small for a while (the music on the Home Screen), then gone */
    function rest() {
        if (cur && cur.mini && !queue.length) step("mini", cur.mini, gone); else gone();
    }
    function gone() {
        if (!cur) return;
        step("", 0, null);
        cur = null;
        clearTimeout(goneTimer);
        goneTimer = setTimeout(function () {
            root.style.display = "none";
            var next = queue.shift();
            if (next) show(next); else if (idle) idle();
        }, 520);
    }

    function show(o) {
        o.level = o.level || 1;
        if (!allowed(o.level)) return false;
        if (cur && cur.level > o.level) return false;
        if (cur && cur.level > 1 && cur.key !== o.key) {
            if (queue.length < 5) queue.push(o);
            return true;
        }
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
        onIdle: function (fn) { idle = fn; }                   // island.html: its window can go
    };
})(window);
