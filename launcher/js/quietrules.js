/* ============================================================
   quietrules.js: what Quiet Hours does with the volume (2.1). No page here, only the rules: the launcher uses them
   while it is in front (quiethours.js), LG's service with an app in front (webos/service/quiet.js, which gets a copy
   of this file from tools/make-webos.py). APL Overlay and the Android app have the same ones in their own language
   (overlay/QuietRules.cs, QuietRules.kt), tried with the same cases.

   Nobody is ever fought:
     - at the start of the quiet hours, a volume over the limit comes down once
     - turned up over it later, it comes back 2 seconds after the last press
     - turned up again just after that, it is allowed until the quiet hours end
     - muted, lower than the limit, or a TV that does not have the time yet: nothing happens
   The times are minutes of the day, and the quiet hours can go past midnight. shift: the minutes the TV's own clock
   is wrong by (clock.js); the page's dates are already right, the helpers' are not.
   ============================================================ */
(function (global) {
    "use strict";

    var KNOWN = Date.UTC(2026, 0, 1), HOUR = 3600000;
    var SETTLE = 2000, LONGEST = 5000, AGAIN_FROM = 700, AGAIN = 10000, LOOK = 600000;

    function minutes(v) { return typeof v === "number" && v >= 0 && v < 1440 && Math.floor(v) === v ? v : -1; }
    /* What Settings holds, or null: off */
    function clean(c) {
        if (!c || typeof c !== "object" || !c.on) return null;
        var from = minutes(c.from), until = minutes(c.until), max = +c.max, shift = +c.shift || 0;
        if (from < 0 || until < 0 || !(max >= 0 && max <= 100) || Math.abs(shift) > 840) return null;
        return { on: true, from: from, until: until, max: Math.round(max), shift: shift };
    }
    function state(s) {
        s = s && typeof s === "object" ? s : {};
        return { win: +s.win || 0, allowed: +s.allowed || 0, at: +s.at || 0 };
    }

    /* The day k days after t's, at that minute: by its date, so a night of 23 or 25 hours ends at the right time */
    function moment(t, k, min, shift) {
        var d = new Date(t + shift * 60000);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, 0, min).getTime() - shift * 60000;
    }
    /* The quiet hours t is in: [start, end], or null. The same time twice: the whole day. */
    function span(c, t) {
        for (var k = -1; k < 1; k++) {
            var s = moment(t, k, c.from, c.shift), e = moment(t, c.until <= c.from ? k + 1 : k, c.until, c.shift);
            if (t >= s && t < e) return [s, e];
        }
        return null;
    }
    function next(c, t) {
        var s = moment(t, 0, c.from, c.shift);
        return s > t ? s : moment(t, 1, c.from, c.shift);
    }
    function known(t) { return t > KNOWN; }
    /* Allowed for this night: a date further away was written with another clock */
    function allowed(st, w, t) { return st.allowed > t && st.allowed <= w[1] + HOUR; }

    /* One look at the volume. st: { win: the start of the quiet hours already begun, allowed: until when it is, at }
       and, while it runs, over, first, vol, said. Gives { to: the volume to go to, or -1, say: "start", "over",
       "allowed" or "", wait: when to look again, new: the state is worth keeping }. */
    function step(c, st, t, vol, muted) {
        var out = { to: -1, say: "", wait: LOOK, "new": false }, w;
        if (!c) return out;
        if (!known(t)) { out.wait = 60000; return out; }
        w = span(c, t);
        if (!w) { st.over = st.said = 0; out.wait = Math.min(LOOK, next(c, t) - t); return out; }
        out.wait = Math.min(LOOK, w[1] - t);
        if (allowed(st, w, t) || vol < 0 || muted) { st.over = 0; return out; }
        if (vol <= c.max) {
            st.over = 0;
            if (st.win !== w[0]) { st.win = w[0]; st.at = t; out["new"] = true; }
            return out;
        }
        if (st.win !== w[0]) {
            st.win = w[0]; st.at = t; st.over = 0;
            out.to = c.max; out.say = "start"; out["new"] = true;
            return out;
        }
        if (st.said && t - st.said >= AGAIN_FROM && t - st.said < AGAIN) {
            st.allowed = w[1]; st.at = t; st.over = st.said = 0;
            out.say = "allowed"; out["new"] = true;
            return out;
        }
        // Still being turned up: the two seconds start again with each press, five at most
        if (!st.over) { st.first = st.over = t; st.vol = vol; }
        else if (vol !== st.vol) { st.over = t; st.vol = vol; }
        var left = Math.min(SETTLE - (t - st.over), LONGEST - (t - st.first));
        if (left > 0) { out.wait = left; return out; }
        st.over = 0;
        out.to = c.max; out.say = "over";
        return out;
    }

    /* The one who watches: o { set(volume), say(what, end of the quiet hours), save(state) }.
       volume(v, muted) is called with every change of the volume. */
    function create(o) {
        var c = null, st = state(), vol = -1, muted = false, timer = 0, glide = null, dead = 0;
        function now() { return Date.now(); }
        function stop() { clearTimeout(timer); timer = 0; if (glide) clearTimeout(glide.timer); glide = null; }
        function kept() { return { win: st.win, allowed: st.allowed, at: st.at }; }
        function look() {
            clearTimeout(timer);
            if (!c || glide) return;
            var t = now(), w = known(t) ? span(c, t) : null, r;
            if (dead && w && w[0] === dead) { timer = setTimeout(look, Math.min(LOOK, w[1] - t + 50)); return; }
            dead = 0;
            r = step(c, st, t, vol, muted);
            if (r["new"]) o.save(kept());
            if (r.to >= 0) { down(r.to, w); st.said = t; }
            if (r.say) o.say(r.say, w[1]);
            if (!glide) timer = setTimeout(look, Math.max(50, r.wait + 20));
        }
        /* Softly: ten steps at most, in a second and a half. A volume that is none of ours is somebody's: it stops there. */
        function down(to, w) {
            var from = vol, n = Math.min(10, from - to), i = 0, mine = {};
            glide = { mine: mine, timer: 0, from: from };
            mine[from] = 1;
            (function one() {
                if (!glide) return;
                if (++i > n) {
                    glide.timer = setTimeout(function () {
                        glide = null;
                        // It did not move at all: a sound system the TV has no hold on. Left alone until the next night.
                        if (vol >= from && from > to) { dead = w[0]; o.say("fixed", w[1]); }
                        look();
                    }, 700);
                    return;
                }
                var v = Math.round(from - (from - to) * i / n);
                mine[v] = 1;
                glide.last = v;
                o.set(v);
                glide.timer = setTimeout(one, 160);                 // LG sends a volume 120 ms after it is asked: faster, only the last one would go
            })();
        }
        return {
            configure: function (conf, s) {
                stop();
                c = clean(conf);
                dead = 0;
                if (s) { s = state(s); if (s.at >= st.at) st = s; }
                look();
            },
            volume: function (v, m) {
                v = typeof v === "number" && v >= 0 ? v : -1;
                var same = v === vol && !!m === muted;
                vol = v; muted = !!m;
                if (glide) {
                    if (glide.last === undefined || v <= glide.last || glide.mine[v]) return;
                    clearTimeout(glide.timer);
                    glide = null;
                } else if (same && timer) return;
                look();
            },
            /* Allowed for tonight, or no longer */
            allow: function (yes) {
                var t = now(), w = c && known(t) ? span(c, t) : null;
                stop();
                st.allowed = yes && w ? w[1] : 0;
                st.at = t;
                st.over = st.said = 0;
                if (!yes) dead = 0;
                o.save(kept());
                look();
            },
            state: kept,
            /* The volume may change while nobody looks: the last one seen is forgotten */
            stop: function () { stop(); c = null; vol = -1; }
        };
    }

    var RULES = { clean: clean, state: state, span: span, next: next, known: known, allowed: allowed, step: step, create: create };
    if (typeof module !== "undefined" && module.exports) module.exports = RULES;
    else (global.APL = global.APL || {}).quietRules = RULES;
})(typeof window !== "undefined" ? window : this);
