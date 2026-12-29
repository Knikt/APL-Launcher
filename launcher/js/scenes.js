/* ============================================================
   scenes.js: Scenes (2.1), for Supporters. One tile, or one press in the Control Center, does several things at once:
   the lights, the picture, the sound, Do Not Disturb, then an app or an input opens. As the scenes of Apple's Home app.

   A scene is { id, name, icon, color, home (its tile), at (minutes, or -1), days ([0-6], none: every day), steps: [...] }:
     { do: "lights", ids: [{ id, name }], on, bri (1-100, 0: as it is), color (COLORS, "": as it is) }
     { do: "ha", id, name }              a scene of Home Assistant
     { do: "pic" | "sound" | "out" | "vol" | "sleep", v }     { do: "game" | "dnd" | "follow", v: true or false }
     { do: "open", id, name }            always the last one
   Made in Settings (scenepages.js). Only what this screen can do is offered (can()), and nothing here ever touches a
   lock, a garage door or an alarm (HA_OK, HA_NEVER), not even through a scene of Home Assistant that holds one.

   Each step has an end: one that does not answer is named in one short line, and the next ones run all the same.
   The same scene pressed again puts back what it changed, and only what nobody changed since. What it changed is kept
   (apl.sceneNow): the launcher may have been closed meanwhile.
   With a time, a scene starts by itself, only while the launcher is in front.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    if (APL.ccOverlay) return;                                 // LG's Control Center over the apps keeps its own storage: no scenes there
    var STORE = "apl.scenes", NOW = "apl.sceneNow", RAN = "apl.sceneRan", MOST = 12, STEPS = 12, LIGHTS = 24, KEPT_MS = 8 * 3600000;
    var COLORS = { indigo: ["#8280ff", "#4a3fd0"], blue: ["#57a8ff", "#0a5fd6"], teal: ["#4fd0d6", "#127f8f"], green: ["#58d873", "#1c8f3a"], yellow: ["#ffd84a", "#e09a00"],
                   orange: ["#ffb547", "#e56b0a"], red: ["#ff7a70", "#cf2318"], pink: ["#ff82a8", "#d01d5c"], night: ["#4a4f8c", "#15173a"], gray: ["#9a9aa1", "#48484c"] };
    var ICONS = ["tv", "gamepad", "sunrise", "moon", "sun", "sunset", "bulb", "music", "play", "trophy", "sport", "home", "leaf", "sparkle", "clock", "bell", "cloud", "speaker"];
    /* What a lamp can be told, warm to cool whites by temperature: a lamp without colours takes them too */
    var LIGHT = { warm: { k: 2700 }, white: { k: 4000 }, cool: { k: 6000 }, red: { rgb: [255, 40, 24] }, orange: { rgb: [255, 122, 20] }, yellow: { rgb: [255, 200, 40] },
                  green: { rgb: [40, 220, 90] }, blue: { rgb: [30, 90, 255] }, purple: { rgb: [140, 60, 255] }, pink: { rgb: [255, 60, 140] } };
    var HA_OK = /^(light|switch|fan|input_boolean)\.[a-z0-9_]{1,200}$/, HA_SCENE = /^scene\.[a-z0-9_]{1,200}$/;
    /* A garage door or an alarm can also hide behind a switch: by its name, it is never offered */
    var HA_NEVER = /garage|gate|\block|lock_|_lock|alarm|siren|door|portail|serrure|porte|verrou|sir[e\u00e8]ne|\btor\b|t[u\u00fc]r|schloss|puerta|cerradura|port[a\u00e3]o|porta|fechadura|brama|zamek|drzwi|kap[\u0131i]|kilit|pintu|kunci|persiana|\bpany\b/i;
    function never(id, name) { return !/^(light|fan)\./.test(id) && HA_NEVER.test(id + " " + (name || "")); }       // a lamp by the garage door is a lamp
    var ONE = { pic: 1, sound: 1, out: 1, vol: 1, sleep: 1, game: 1, dnd: 1, follow: 1, open: 1 };
    var TITLE = { lights: "Lights", ha: "Home Assistant Scene", pic: "Picture Mode", sound: "Sound Mode", out: "Sound Output", vol: "Volume", sleep: "Sleep Timer", game: "Game Mode",
                  dnd: "Do Not Disturb", follow: "Lights Follow the Home Screen", open: "Open" };

    function t(s, v) { return APL.t(s, v); }
    function text(s, n) { return String(s === undefined || s === null ? "" : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, n); }
    function read(k) { try { return JSON.parse(global.localStorage.getItem(k) || "null"); } catch (e) { return null; } }
    function known(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

    /* ---------- what is kept ---------- */
    function cleanStep(s) {
        if (!s || typeof s !== "object" || !known(TITLE, s["do"])) return null;
        var o = { "do": s["do"] }, n;
        switch (s["do"]) {
            case "lights":
                o.ids = (Array.isArray(s.ids) ? s.ids : []).filter(function (x) { return x && HA_OK.test(x.id) && !never(x.id, x.name); }).slice(0, LIGHTS)
                    .map(function (x) { return { id: x.id, name: text(x.name, 80) || x.id }; });
                o.on = s.on !== false;
                n = Math.round(+s.bri) || 0;
                o.bri = n > 0 && n <= 100 ? n : 0;
                o.color = known(LIGHT, s.color) ? s.color : "";
                return o;
            case "ha": if (!HA_SCENE.test(s.id) || never(s.id, s.name)) return null; o.id = s.id; o.name = text(s.name, 80) || s.id; return o;
            case "open": if (!/^([A-Za-z0-9_.-]{1,120}|input:[\x21-\x7e]{1,100})$/.test(s.id) || /^apl\.scene\./.test(s.id)) return null; o.id = s.id; o.name = text(s.name, 80) || s.id; return o;
            case "game": case "dnd": case "follow": o.v = !!s.v; return o;
            case "vol": case "sleep": case "sound": n = Math.round(+s.v); if (!(n >= 0 && n <= (s["do"] === "sleep" ? 600 : 100))) return null; o.v = n; return o;
            default: if (typeof s.v !== "string" && typeof s.v !== "number") return null; o.v = typeof s.v === "string" ? text(s.v, 60) : s.v; return o;
        }
    }
    function cleanScene(s) {
        if (!s || typeof s !== "object" || !/^[a-z0-9]{1,16}$/.test(s.id)) return null;
        var seen = {}, steps = (Array.isArray(s.steps) ? s.steps : []).map(cleanStep).filter(function (x) {
            if (!x || (ONE[x["do"]] && seen[x["do"]])) return false;
            seen[x["do"]] = 1;
            return true;
        }).slice(0, STEPS);
        steps = steps.filter(function (x) { return x["do"] !== "open"; }).concat(steps.filter(function (x) { return x["do"] === "open"; }));
        var at = Math.floor(+s.at);
        return { id: s.id, name: text(s.name, 40) || t("Scene"), icon: ICONS.indexOf(s.icon) !== -1 ? s.icon : "sparkle", color: known(COLORS, s.color) ? s.color : "indigo", home: s.home !== false,
                 at: at >= 0 && at < 1440 && typeof s.at === "number" ? at : -1, days: (Array.isArray(s.days) ? s.days : []).filter(function (d, i, a) { return d >= 0 && d < 7 && Math.floor(d) === d && a.indexOf(d) === i; }), steps: steps };
    }
    var list = (Array.isArray(read(STORE)) ? read(STORE) : []).map(cleanScene).filter(Boolean).slice(0, MOST);
    function byId(id) { return list.filter(function (s) { return s.id === id; })[0] || null; }
    function save() { sys.save(STORE, list); plan(); if (APL.refreshHome) APL.refreshHome(); }
    function on() { return !!(APL.account && APL.account.supporter()); }

    /* ---------- what this screen can do ---------- */
    function P() { return APL.platform; }
    function android() { return !!global.APLAndroid; }
    function lights() { return !!(global.CleanFrameHA && global.CleanFrameHA.access && global.CleanFrameHA.access()); }
    function can(what) {
        var samsung = !P() && !android();
        switch (what) {
            case "lights": case "ha": return lights();
            case "follow": return lights() && !!APL.sceneLights;
            case "pic": return samsung ? !sys.noVetro() : !android() && !!P().rooted;
            case "sound": case "game": return samsung && !sys.noVetro();
            case "out": return !!(P() && P().soundOutputs);
            case "sleep": return android() ? !!P().knowsFront() : !samsung || !sys.noVetro();      // Android: with the remote's buttons, which turn the screen off
            case "vol": return !(sys.audio.isFixed && sys.audio.isFixed());
            default: return true;
        }
    }

    /* ---------- the steps ---------- */
    function label(s) { return t(TITLE[s["do"]]); }
    function targets(l) { return l.map(function (x) { return x.id; }); }
    /* One group of Home Assistant steps, on one link: how each thing was, then the orders. back gets what was changed. */
    function runHouse(steps, back, failed) {
        var ids = [], link;
        steps.forEach(function (s) { (s.ids || [{ id: s.id }]).forEach(function (x) { if (ids.indexOf(x.id) === -1) ids.push(x.id); }); });
        if (!ids.length) return Promise.resolve();
        return APL.haLink(4000).then(function (h) {
            link = h;
            return h.states(ids, 4000);
        }).then(function (was) {
            // A scene of Home Assistant names what it holds: that is looked at before it is started
            var inside = [];
            steps.forEach(function (s) { if (s["do"] === "ha" && was[s.id]) held(was[s.id]).forEach(function (id) { if (HA_OK.test(id) && !was[id] && inside.indexOf(id) === -1) inside.push(id); }); });
            return !inside.length ? was : link.states(inside.slice(0, 60), 3000).then(function (more) { inside.forEach(function (id) { if (more[id]) was[id] = more[id]; }); return was; }, function () { return was; });
        }).then(function (was) {
            return steps.reduce(function (chain, s) {
                return chain.then(function () { return s["do"] === "ha" ? haScene(link, s, was, back) : lamps(link, s, was, back, failed); })
                            .then(null, function () { failed.push(s.name || label(s)); });
            }, Promise.resolve());
        }).then(function () { link.close(); }, function (e) { if (link) link.close(); failed.push({ say: e.message }); });
    }
    function held(st) { var l = st.a && st.a.entity_id; return Array.isArray(l) ? l.map(String) : []; }
    function gone(st) { return !st || /^(unavailable|unknown|)$/.test(st.s); }
    function mark(back, id, was, ctx, set) {
        if (gone(was)) return;
        back.push({ k: "ha", id: id, c: String(ctx || "").slice(0, 64), set: set, was: { s: was.s, bri: was.a.brightness, mode: was.a.color_mode, hs: was.a.hs_color, k: was.a.color_temp_kelvin } });
    }
    function haScene(h, s, was, back) {
        var in_ = was[s.id] ? held(was[s.id]) : [];
        if (!was[s.id] || in_.some(function (id) { return /^(lock|cover|alarm_control_panel|valve|siren)\./.test(id) || never(id); })) return Promise.reject(new Error());
        return h.call({ type: "call_service", domain: "scene", service: "turn_on", service_data: { entity_id: s.id } }, 6000).then(function (r) {
            in_.forEach(function (id) { if (HA_OK.test(id) && was[id]) mark(back, id, was[id], r && r.context && r.context.id, null); });
        });
    }
    function lamps(h, s, was, back, failed) {
        var there = s.ids.filter(function (x) { if (!gone(was[x.id])) return true; failed.push(x.name); return false; });
        function order(l, domain, service, data) {
            if (!l.length) return Promise.resolve();
            data.entity_id = targets(l);
            return h.call({ type: "call_service", domain: domain, service: service, service_data: data }, 5000).then(function (r) {
                l.forEach(function (x) { mark(back, x.id, was[x.id], r && r.context && r.context.id, { on: s.on, bri: domain === "light" && s.on ? s.bri : 0 }); });
            }, function () { l.forEach(function (x) { failed.push(x.name); }); });
        }
        var bulbs = there.filter(function (x) { return /^light\./.test(x.id); }), rest = there.filter(function (x) { return !/^light\./.test(x.id); }), data = { transition: 1 };
        if (s.on && s.bri) data.brightness_pct = s.bri;
        if (s.on && s.color) { if (LIGHT[s.color].k) data.color_temp_kelvin = LIGHT[s.color].k; else data.rgb_color = LIGHT[s.color].rgb; }
        // Lamps that only go on and off take no colour: they are told apart
        var plainOnes = !s.on || (!s.bri && !s.color) ? [] : bulbs.filter(function (x) { var m = was[x.id].a.supported_color_modes; return Array.isArray(m) && m.length === 1 && m[0] === "onoff"; });
        bulbs = bulbs.filter(function (x) { return plainOnes.indexOf(x) === -1; });
        return Promise.all([order(bulbs, "light", s.on ? "turn_on" : "turn_off", data), order(plainOnes, "light", "turn_on", {}), order(rest, "homeassistant", s.on ? "turn_on" : "turn_off", {})]);
    }
    /* Each output has its own volume: the TV says it just after, and the next step reads it */
    function output(o) { return P().setSoundOutput(o).then(function () { return new Promise(function (ok) { setTimeout(ok, 700); }); }); }
    var DO = {
        vol: function (s) {
            var was = sys.audio.getVolume(), v = APL.quietHours && APL.quietHours.cap ? APL.quietHours.cap(s.v) : s.v;
            if (was === v) return null;
            sys.audio.setVolume(v);
            return { k: "vol", was: was, set: v };
        },
        dnd: function (s) { var was = !!sys.pref("dnd"); if (was === s.v) return null; sys.setPref("dnd", s.v); return { k: "dnd", was: was, set: s.v }; },
        pic: function (s) {
            return sys.tvItem("pictureMode").then(function (m) {
                if (!m) throw new Error();
                var was = m.value;                                                      // read now: that object follows the screen
                return was === s.v ? null : sys.setPictureMode(s.v).then(function () { return { k: "pic", was: was, set: s.v }; });
            });
        },
        sound: function (s) { return sys.native.get("soundMode").then(function (n) { return n === s.v ? null : sys.native.set("soundMode", s.v).then(function () { return { k: "sound", was: n, set: s.v }; }); }); },
        game: function (s) { return sys.game.get().then(function (g) { var was = !!g.on; return was === s.v ? null : sys.game.set(s.v).then(function (r) { return r && r.pending ? null : { k: "game", was: was, set: s.v }; }); }); },
        out: function (s) { var was = sys.audio.output(); return was === s.v ? null : output(s.v).then(function () { return was ? { k: "out", was: was, set: s.v } : null; }); },
        sleep: function (s) { sys.armSleepTimer(s.v); return { k: "sleep", at: sys.pref("sleepAt") }; },
        follow: function (s) { APL.sceneLights.scene(s.v); return { k: "follow" }; }
    };

    /* One short line: what did not answer (names), or why the house as a whole did not (a sentence) */
    function grumble(s, failed) {
        var names = failed.filter(function (w, i) { return typeof w === "string" && failed.indexOf(w) === i; }), why = failed.filter(function (w) { return typeof w !== "string"; })[0];
        if (why) APL.toast(s.name + ": " + why.say);
        else if (names.length) APL.toast(t("{scene}: {what} did not answer.", { scene: s.name, what: names.slice(0, 2).join(", ") + (names.length > 2 ? "…" : "") }));
        return !!(why || names.length);
    }
    var running = "";
    /* Everything in order, the steps for the house together when they follow each other. */
    function run(s) {
        var back = [], failed = [], groups = [], opens = null;
        if (running) return Promise.resolve();
        running = s.id;
        s.steps.forEach(function (x) {
            if (!can(x["do"]) || (x["do"] === "lights" && !x.ids.length)) return;
            if (x["do"] === "open") { opens = x; return; }
            var last = groups[groups.length - 1];
            if (x["do"] !== "lights" && x["do"] !== "ha") groups.push([x]);
            else if (last && /^(lights|ha)$/.test(last[0]["do"])) last.push(x);
            else groups.push([x]);
        });
        APL.toast(s.name, true);
        return groups.reduce(function (chain, g) {
            return chain.then(function () {
                if (/^(lights|ha)$/.test(g[0]["do"])) return APL.within(runHouse(g, back, failed), 14000, new Error());
                return APL.within(Promise.resolve().then(function () { return DO[g[0]["do"]](g[0]); }), 9000, new Error()).then(function (b) { if (b) back.push(b); });
            }).then(null, function () { failed.push(label(g[0])); });
        }, Promise.resolve()).then(function () {
            running = "";
            if (back.length) sys.save(NOW, { id: s.id, at: Date.now(), back: back.slice(0, 80) });
            else sys.save(NOW, null);
            var bad = grumble(s, failed);
            told();
            if (opens) setTimeout(function () { openIt(opens); }, bad ? 1600 : 350);              // time to read it
        });
    }
    function openIt(x) {
        var m = /^input:(.{1,80})$/.exec(x.id), i, all;
        if (m) {
            i = APL.sources ? inputs().filter(function (c) { return c.id === m[1]; })[0] : null;
            if (i) APL.sources.switchTo(i); else APL.toast(t("{name} is no longer on this screen", { name: x.name }));
            return;
        }
        all = APL.allApps().filter(function (a) { return a.id === x.id; })[0];
        // Not on this screen any more: the opening itself says so
        if (all) APL.openApp(all); else if (/^apl\./.test(x.id)) APL.toast(t("{name} is no longer on this screen", { name: x.name })); else APL.launchById(x.id);
    }
    function inputs() { var l = APL.sources ? APL.sources.list() : []; return P() && P().inputsHere ? P().inputsHere(l) : l; }

    /* ---------- put back ---------- */
    function now() {
        var n = read(NOW);
        return n && Array.isArray(n.back) && n.back.length && Date.now() - n.at < KEPT_MS && Date.now() >= n.at - 60000 && byId(n.id) ? n : null;
    }
    function isOn(id) { var n = now(); return !!n && n.id === id; }
    /* Is it still as the scene left it? Asked first for everything, so that nothing is said to be put back for nothing. */
    function lampSame(b, st) {
        if (!st || gone(st)) return false;
        if (b.c && st.c === b.c) return true;
        if (!b.set) return false;
        if ((st.s === "on") !== !!b.set.on) return false;
        return !b.set.on || !b.set.bri || typeof st.a.brightness !== "number" || Math.abs(st.a.brightness - b.set.bri * 2.55) <= 9;
    }
    var SAME = {
        vol: function (b) { return sys.audio.getVolume() === b.set; },
        dnd: function (b) { return !!sys.pref("dnd") === b.set; },
        pic: function (b) { return sys.tvItem("pictureMode").then(function (m) { return !!m && m.value === b.set; }); },
        sound: function (b) { return sys.native.get("soundMode").then(function (n) { return n === b.set; }); },
        game: function (b) { return sys.game.get().then(function (g) { return !!g.on === b.set; }); },
        out: function (b) { return sys.audio.output() === b.set; },
        sleep: function (b) { return !!b.at && sys.pref("sleepAt") === b.at && b.at > Date.now(); },
        follow: function () { return !!APL.sceneLights && APL.sceneLights.byScene(); }
    };
    var UNDO = {
        vol: function (b) { sys.audio.setVolume(APL.quietHours && APL.quietHours.cap ? APL.quietHours.cap(b.was) : b.was); },
        dnd: function (b) { sys.setPref("dnd", b.was); },
        pic: function (b) { return sys.setPictureMode(b.was); },
        sound: function (b) { return sys.native.set("soundMode", b.was); },
        game: function (b) { return sys.game.set(b.was); },
        out: function (b) { return output(b.was); },
        sleep: function () { sys.armSleepTimer(0); },
        follow: function () { return APL.sceneLights.scene(null); }
    };
    /* How a lamp was: its light, and its colour the way it had it */
    function asItWas(w) {
        var d = { transition: 1 };
        if (typeof w.bri === "number") d.brightness = Math.max(1, Math.min(255, Math.round(w.bri)));
        if (w.mode === "color_temp" && w.k > 0) d.color_temp_kelvin = w.k;
        else if (w.mode && w.mode !== "color_temp" && Array.isArray(w.hs) && w.hs.length === 2) d.hs_color = [+w.hs[0] || 0, +w.hs[1] || 0];
        return d;
    }
    function putLamp(h, b) {
        var bulb = /^light\./.test(b.id), was = b.was.s === "on", d = bulb && was ? asItWas(b.was) : {};
        if (!HA_OK.test(b.id)) return Promise.resolve();
        d.entity_id = b.id;
        return h.call({ type: "call_service", domain: bulb ? "light" : "homeassistant", service: was ? "turn_on" : "turn_off", service_data: d }, 5000);
    }
    function putBack(s, n) {
        var house = n.back.filter(function (b) { return b.k === "ha"; }), own = n.back.filter(function (b) { return b.k !== "ha" && UNDO[b.k]; }), done = 0, failed = [], link;
        running = s.id;
        function mine() {
            return own.reverse().reduce(function (chain, b) {
                return chain.then(function () {
                    return APL.within(Promise.resolve().then(function () { return can(b.k) && SAME[b.k](b); }), 6000, new Error()).then(function (same) {
                        if (!same) return;
                        done++;
                        return APL.within(Promise.resolve(UNDO[b.k](b)), 9000, new Error());
                    });
                }).then(null, function () { failed.push(t(TITLE[b.k])); });
            }, Promise.resolve());
        }
        function theirs() {
            if (!house.length || !lights()) return Promise.resolve();
            return APL.haLink(4000).then(function (h) {
                link = h;
                return h.states(house.map(function (b) { return b.id; }), 4000);
            }).then(function (st) {
                var l = house.filter(function (b, i) { return lampSame(b, st[b.id]) && house.map(function (x) { return x.id; }).indexOf(b.id) === i; });
                done += l.length;
                return Promise.all(l.map(function (b) { return putLamp(link, b).then(null, function () { failed.push(t("Lights")); }); }));
            }).then(function () { link.close(); }, function (e) { if (link) link.close(); failed.push({ say: e.message }); });
        }
        // The lights that follow first: they give the lamps back before the lamps are looked at
        return mine().then(function () { return APL.within(theirs(), 14000, new Error()).then(null, function () { failed.push(t("Lights")); }); }).then(function () {
            running = "";
            sys.save(NOW, null);
            told();
            if (!grumble(s, failed) && done) APL.toast(t("{scene}: everything is back as it was", { scene: s.name }), true);
            return done + failed.length;
        });
    }

    /* A press: the scene, or what it changed put back. When nothing it did is left, it runs again. */
    function start(id, byItself) {
        var s = byId(id), n;
        if (!s) return;
        if (!on()) { APL.account.need(t("Scenes"), function () { start(id); }); return; }
        if (running) return;
        if (!s.steps.length) { APL.toast(t("“{name}” has no action yet: hold OK on it, then Edit Scene", { name: s.name })); return; }
        n = byItself ? null : now();
        if (n && n.id === id) return putBack(s, n).then(function (some) { if (!some) return run(s); });
        return run(s);
    }
    var toldFns = [];
    function told() { toldFns.forEach(function (f) { try { f(); } catch (e) {} }); }

    /* ---------- at a time ---------- */
    var timer = 0, back_ = document.body && document.body.classList.contains("android-cc");
    function due(s, d) { var day = new Date(d); return s.at >= 0 && (!s.days.length || s.days.indexOf(day.getDay()) !== -1) && day.getHours() * 60 + day.getMinutes() === s.at; }
    function plan() {
        clearTimeout(timer);
        if (back_ || !on() || !list.some(function (s) { return s.at >= 0; })) return;
        timer = setTimeout(look, 60000 - Date.now() % 60000 + 200);                      // the next minute: one look at the list, nothing else
    }
    function look() {
        plan();
        if (document.hidden || Date.now() < Date.UTC(2026, 0, 1)) return;                // a screen that does not have the time yet
        var ran = read(RAN) || {}, minute = Math.floor(Date.now() / 60000);
        list.forEach(function (s) {
            if (!due(s, Date.now()) || ran[s.id] === minute || running) return;
            var keep = {};
            list.forEach(function (x) { if (ran[x.id]) keep[x.id] = ran[x.id]; });
            keep[s.id] = minute;
            sys.save(RAN, keep);
            start(s.id, true);
        });
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden) clearTimeout(timer); else { plan(); setTimeout(look, 2500); } });
    if (APL.account) APL.account.onChange(function () { plan(); if (APL.refreshHome && list.length) APL.refreshHome(); if (APL.sceneLights) APL.sceneLights.look(); });
    setTimeout(look, 5000);

    /* ---------- the tile, and the Control Center ---------- */
    function paint(c) { return "background:linear-gradient(180deg," + COLORS[c][0] + "," + COLORS[c][1] + ");color:#fff"; }
    function homeTiles() {
        if (!on()) return [];
        return list.filter(function (s) { return s.home; }).map(function (s) {
            return { id: "apl.scene." + s.id, scene: s.id, name: s.name, virtual: true, accent: COLORS[s.color][1], eyebrow: "SCENE",
                     tileHtml: '<div class="vtile" style="' + paint(s.color) + '">' + APL.icon(s.icon, 92, 1.6) + "</div>",
                     shelfHtml: '<div class="brandcard__glyph" style="' + paint(s.color) + '">' + APL.icon(s.icon, 180, 1.3) + "</div>",
                     run: function () { start(s.id); } };
        });
    }
    /* Hold OK on the tile (launcher.js) */
    function menuItems(app) {
        return [{ label: t("Edit Scene"), icon: "pencil", run: function () { var s = byId(app.scene); if (s) APL.scenes.edit(s); } },
                { label: t("Remove from Home Screen"), icon: "eyeOff", run: function () { var s = byId(app.scene); if (s) { s.home = false; save(); APL.toast(t("The scene stays in the Control Center"), true); } } }];
    }
    function ccTile(show) {
        if (!on() || !list.length) return null;
        return { cls: "round", icon: "sparkle", title: t("Scenes"), tint: "#5e5ce6", on: function () { return !!now(); }, sub: function () { var n = now(); return n ? byId(n.id).name : t("Off"); }, select: show };
    }
    function ccItems() {
        return [{ cls: "head", title: t("Scenes") }].concat(list.map(function (s) {
            return { cls: "row", icon: s.icon, title: s.name, sub: function () { return isOn(s.id) ? t("On: OK puts everything back") : t("{n} actions", { n: s.steps.length }); },
                     check: function () { return isOn(s.id); }, select: function () { APL.controlCenter.close(); APL.scenes.start(s.id); } };
        }));
    }

    APL.scenes = {
        list: function () { return list; }, byId: byId, save: save, on: on, can: can, start: start, isOn: isOn, inputs: inputs, clean: cleanScene, cleanStep: cleanStep, text: text,
        COLORS: COLORS, ICONS: ICONS, LIGHT: LIGHT, ONE: ONE, TITLE: TITLE, MOST: MOST, STEPS: STEPS, LIGHTS: LIGHTS,
        allowed: function (id, name) { return (HA_OK.test(id) || HA_SCENE.test(id)) && !never(id, name); },
        safeScene: function (st) { return !held({ a: st.attributes || {} }).some(function (id) { return /^(lock|cover|alarm_control_panel|valve|siren)\./.test(id) || never(id); }); },
        add: function (s) { s = cleanScene(s); if (!s || list.length >= MOST) return null; list.push(s); save(); return s; },
        remove: function (id) { list = list.filter(function (s) { return s.id !== id; }); save(); },
        homeTiles: homeTiles, menuItems: menuItems, ccTile: ccTile, ccItems: ccItems, paint: paint, asItWas: asItWas,
        running: function () { return running; }, onTold: function (f) { toldFns.push(f); }
    };
})(window);
