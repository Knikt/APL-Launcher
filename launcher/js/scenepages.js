/* ============================================================
   scenepages.js: Settings > Home Screen > Scenes (2.1), where a scene is made: a ready example or an empty one, its
   name, its icon and its colour, then its actions one by one. scenes.js keeps them and runs them.

   Only what this screen can do is in "Add Action" (APL.scenes.can). The lights are read from Home Assistant when their
   list opens, and kept two minutes: only lamps, plugs, fans and on/off helpers, never a lock, a garage door or an alarm.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, S = APL.scenes;
    if (!S) return;
    var ICON_NAMES = { tv: "TV", gamepad: "Game Controller", sunrise: "Sunrise", moon: "Moon", sun: "Daylight", sunset: "Sunset", bulb: "Lamp", music: "Music", play: "Play", trophy: "Trophy",
                       sport: "Sports", home: "Home", leaf: "Leaf", sparkle: "Sparkles", clock: "Clock", bell: "Bell", cloud: "Cloud", speaker: "Speaker" };
    var COLOR_NAMES = { indigo: "Indigo", blue: "Blue", teal: "Teal", green: "Green", yellow: "Yellow", orange: "Orange", red: "Red", pink: "Pink", night: "Night", gray: "Gray" };
    var LIGHT_NAMES = { "": "As It Is", warm: "Warm White", white: "White", cool: "Cool White", red: "Red", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", purple: "Purple", pink: "Pink" };
    var STEP_ICONS = { lights: "bulb", ha: "house", pic: "display", sound: "speaker", out: "speaker", vol: "volumeUp", sleep: "timer", game: "gamepad", dnd: "moon", follow: "sparkle", open: "grid" };
    var ORDER = ["lights", "ha", "follow", "pic", "game", "sound", "out", "vol", "dnd", "sleep", "open"], STATES_MS = 120000;

    function t(s, v) { return APL.t(s, v); }
    function page(label, icon, rows, id) {
        var node = { label: label, icon: icon };
        if (id) node.id = id;
        Object.defineProperty(node, "children", { get: rows });         // made again at each showing: a choice changes them
        return node;
    }
    function row(label, run, o) {
        var r = { type: "action", label: label, run: run }, k;
        for (k in o || {}) r[k] = o[k];
        return r;
    }
    /* A tick that follows what it shows */
    function tick(r, is) { Object.defineProperty(r, "selected", { get: is }); return r; }
    function push(node, at) { APL.settings.push(node, at); }
    function hour(min) {
        var h = Math.floor(min / 60), m = min % 60, mm = (m < 10 ? "0" : "") + m;
        return sys.pref("clock24") ? (h < 10 ? "0" : "") + h + ":" + mm : ((h % 12) || 12) + ":" + mm + (h < 12 ? " AM" : " PM");
    }

    /* ---------- what the house has ---------- */
    var house = { at: 0, list: null };
    function states() {
        if (house.list && Date.now() - house.at < STATES_MS) return Promise.resolve(house.list);
        var link;
        return APL.haLink(6000).then(function (h) { link = h; return h.call({ type: "get_states" }, 12000); }).then(function (l) {
            link.close();
            house.list = (Array.isArray(l) ? l : []).filter(function (s) { return s && typeof s.entity_id === "string" && /^(light|switch|fan|input_boolean|scene)\./.test(s.entity_id); });
            house.at = Date.now();
            return house.list;
        }, function (e) { if (link) link.close(); throw e; });
    }
    function rooms() {
        var out = {}, H = global.CleanFrameHA;
        ((H && H.ROOMS) || []).forEach(function (r) { (r.devices || r.entities || []).forEach(function (d) { var id = d && (d.entity || d.id); if (id) out[id] = S.text(r.name, 40); }); });
        return out;
    }
    function nameOf(s) { return S.text(s.attributes && s.attributes.friendly_name, 80) || s.entity_id; }
    /* kind: "lights" (everything a scene may turn on or off), "colors" (lamps with colours), "scenes" */
    function find(kind) {
        return states().then(function (l) {
            var where = rooms(), out = l.filter(function (s) {
                var id = s.entity_id, modes = (s.attributes && s.attributes.supported_color_modes) || [];
                if (!S.allowed(id, nameOf(s))) return false;
                if (kind === "scenes") return /^scene\./.test(id) && S.safeScene(s);
                if (kind === "colors") return /^light\./.test(id) && Array.isArray(modes) && modes.some(function (m) { return /^(hs|rgb|rgbw|rgbww|xy)$/.test(m); });
                return !/^scene\./.test(id);
            }).map(function (s) { return { id: s.entity_id, name: nameOf(s), room: where[s.entity_id] || "" }; });
            function rank(x) { return /^light\./.test(x.id) ? 0 : /^switch\./.test(x.id) ? 1 : 2; }
            out.sort(function (a, b) { return rank(a) - rank(b) || a.room.localeCompare(b.room) || a.name.localeCompare(b.name); });
            if (!out.length) throw new Error(t("Home Assistant has nothing of this kind."));
            return out.slice(0, 200);
        });
    }
    /* The list, once it came, on the page that asked for it */
    function withList(kind, then) {
        var here = APL.settings.here(), slow = setTimeout(function () { APL.toast(t("Asking Home Assistant…"), true); }, 700);
        find(kind).then(function (l) { clearTimeout(slow); if (here()) then(l); }, function (e) { clearTimeout(slow); if (here()) APL.toast(e.message); });
    }
    /* Several of them, by a tick. get(): the ones chosen, set(list) */
    function tickPage(label, list, most, get, set, desc) {
        return page(label, "bulb", function () {
            var chosen = get(), gone = chosen.filter(function (c) { return !list.some(function (x) { return x.id === c.id; }); });      // no longer in Home Assistant: can be taken off
            return gone.map(function (c) { return { id: c.id, name: c.name, room: t("Unavailable") }; }).concat(list).map(function (x) {
                function on() { return get().some(function (c) { return c.id === x.id; }); }
                return tick(row(x.name, function (done) {
                    var now = get();
                    if (on()) set(now.filter(function (c) { return c.id !== x.id; }));
                    else if (now.length >= most) { APL.toast(t("{n} at most", { n: most })); return; }
                    else set(now.concat([{ id: x.id, name: x.name }]));
                    done();
                }, { get: function () { return x.room; }, desc: desc }), on);
            });
        });
    }

    /* ---------- one action ---------- */
    function values(what) {
        var i, out;
        switch (what) {
            case "pic": return sys.PICTURE_MODES.slice();
            case "sound": return [[1, t("Standard")], [5, t("Amplify")]];
            case "out": return APL.platform && APL.platform.soundOutputs ? APL.platform.soundOutputs() : [];
            case "vol": for (out = [], i = 0; i <= 60; i += i < 20 ? 1 : 5) out.push([i, String(i)]); return out;
            case "sleep": return [[0, t("Off")]].concat([15, 30, 45, 60, 90, 120].map(function (n) { return [n, t("{n} min", { n: n })]; }));
            default: return [[true, t("On")], [false, t("Off")]];
        }
    }
    function explain(what) {
        return what === "lights" ? t("The lamps and plugs you choose, on or off, with their brightness and their color.")
            : what === "ha" ? t("A scene made in Home Assistant. One that moves a lock, a garage door or an alarm is not in the list.")
            : what === "follow" ? t("The lights chosen in Scenes take the color of what APL Launcher shows, until the scene is put back.")
            : what === "open" ? t("Always the last one: an app or an input, once everything else is ready.")
            : what === "vol" ? t("The screen's volume. A sound system with its own volume is not changed.")
            : what === "dnd" ? t("On: nothing is announced on the screen.")
            : what === "out" ? t("Where the sound comes out.") : "";
    }
    function valueOf(s) {
        var o;
        switch (s["do"]) {
            case "lights":
                if (!s.ids.length) return t("Choose…");
                return (s.ids.length === 1 ? s.ids[0].name : t("{n} lights", { n: s.ids.length })) + " · " + (!s.on ? t("Off") : s.bri ? s.bri + "%" : t("On"));
            case "ha": case "open": return s.name;
            default:
                o = values(s["do"]).filter(function (x) { return x[0] === s.v; })[0];
                return o ? o[1] : String(s.v);
        }
    }
    function put(scene, step, old) {
        if (old) scene.steps[scene.steps.indexOf(old)] = step;
        else {
            var last = scene.steps[scene.steps.length - 1];
            if (last && last["do"] === "open") scene.steps.splice(scene.steps.length - 1, 0, step); else scene.steps.push(step);
        }
        S.save();
        return step;
    }
    function remove(scene, step) {
        return row(t("Remove Action"), function () { scene.steps = scene.steps.filter(function (x) { return x !== step; }); S.save(); APL.settings.back(1); }, { icon: "trash" });
    }
    /* back: how many pages to go back once it is chosen (from Add Action: two) */
    function valuePage(scene, what, old, back) {
        return page(S.TITLE[what] ? t(S.TITLE[what]) : what, STEP_ICONS[what], function () {
            var out = values(what).map(function (v) {
                return tick(row(v[1], function () { put(scene, S.cleanStep({ "do": what, v: v[0] }), old); APL.settings.back(back); }, { desc: explain(what) }), function () { return !!old && old.v === v[0]; });
            });
            return old ? out.concat([remove(scene, old)]) : out;
        });
    }
    function lightsPage(scene, s) {
        return page(t("Lights"), "bulb", function () {
            var out = [row(t("Lights"), function () {
                withList("lights", function (l) {
                    push(tickPage(t("Lights"), l, S.LIGHTS, function () { return s.ids; }, function (v) { s.ids = v; S.save(); }, t("OK to add it to the scene or take it off.")));
                });
            }, { next: true, get: function () { return s.ids.length ? (s.ids.length === 1 ? s.ids[0].name : String(s.ids.length)) : t("Choose…"); }, desc: explain("lights") })];
            out.push({ type: "pick", label: t("Turned On"), options: [[true, t("On")], [false, t("Off")]], get: function () { return s.on; },
                       set: function (v) { s.on = v; S.save(); APL.settings.again(); }, desc: "" });
            if (s.on) {
                out.push({ type: "pick", label: t("Brightness"), options: [[0, t("As It Is")]].concat([1, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(function (n) { return [n, n + "%"]; })),
                           get: function () { return s.bri; }, set: function (v, done) { s.bri = v; S.save(); done(); }, desc: t("For the lamps that can be dimmed.") });
                out.push({ type: "pick", label: t("Color"), options: Object.keys(LIGHT_NAMES).map(function (k) { return [k, t(LIGHT_NAMES[k])]; }),
                           get: function () { return s.color; }, set: function (v, done) { s.color = v; S.save(); done(); }, desc: t("For the lamps that have colors. The whites also work with lamps that only change their warmth.") });
            }
            return out.concat([remove(scene, s)]);
        });
    }
    function haPage(scene, l, old, back) {
        return page(t(S.TITLE.ha), "house", function () {
            var out = l.map(function (x) {
                return tick(row(x.name, function () { put(scene, S.cleanStep({ "do": "ha", id: x.id, name: x.name }), old); APL.settings.back(back); }, { get: function () { return x.room; }, desc: explain("ha") }),
                            function () { return !!old && old.id === x.id; });
            });
            return old ? out.concat([remove(scene, old)]) : out;
        });
    }
    function openPage(scene, old, back) {
        return page(t("Open"), "grid", function () {
            function one(id, name, sub) {
                return tick(row(name, function () {
                    var s = S.cleanStep({ "do": "open", id: id, name: name });
                    if (!s) { APL.toast(t("This one can't be part of a scene.")); return; }
                    put(scene, s, old);
                    APL.settings.back(back);
                }, { get: function () { return sub || ""; }, desc: explain("open") }), function () { return !!old && old.id === id; });
            }
            var ins = S.inputs(), out = [];
            if (ins.length) out = [{ type: "section", label: t("Inputs") }].concat(ins.map(function (i) { return one("input:" + i.id, i.name, i.name === i.port ? "" : i.port); }));
            out.push({ type: "section", label: t("Apps") });
            out = out.concat((APL.allApps() || []).filter(function (a) { return a.id && !a.folder && !a.scene; }).map(function (a) { return one(a.id, a.name); }));
            return old ? [remove(scene, old)].concat(out) : out;
        });
    }
    function edit(scene, s, back) {
        if (s["do"] === "lights") push(lightsPage(scene, s));
        else if (s["do"] === "ha") withList("scenes", function (l) { push(haPage(scene, l, s, 1)); });
        else if (s["do"] === "open") push(openPage(scene, s, 1));
        else push(valuePage(scene, s["do"], s, back || 1));
    }
    function addPage(scene) {
        return page(t("Add Action"), "plus", function () {
            return ORDER.filter(function (w) { return S.can(w) && !(S.ONE[w] && scene.steps.some(function (s) { return s["do"] === w; })); }).map(function (w) {
                return row(t(S.TITLE[w]), function () {
                    if (w === "lights") { APL.settings.replace(lightsPage(scene, put(scene, S.cleanStep({ "do": "lights", ids: [], on: true, bri: 0, color: "" })))); return; }
                    if (w === "ha") { withList("scenes", function (l) { push(haPage(scene, l, null, 2)); }); return; }
                    push(w === "open" ? openPage(scene, null, 2) : valuePage(scene, w, null, 2));
                }, { next: true, desc: explain(w) });
            });
        });
    }

    /* ---------- one scene ---------- */
    function dayName(d) {
        var day = new Date(2026, 1, 1 + d, 12);                               // the first of February 2026 is a Sunday
        try { return day.toLocaleDateString(APL.lang || undefined, { weekday: "long" }); } catch (e) { return day.toDateString().slice(0, 3); }
    }
    var WEEK = [1, 2, 3, 4, 5, 6, 0], SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    function daysText(s) { return !s.days.length || s.days.length === 7 ? t("Every day") : WEEK.filter(function (d) { return s.days.indexOf(d) !== -1; }).map(function (d) { return t(SHORT[d]); }).join(", "); }
    function daysPage(s) {
        return page(t("Days"), "clock", function () {
            return WEEK.map(function (d) {
                return tick(row(dayName(d), function (done) {
                    s.days = s.days.indexOf(d) === -1 ? s.days.concat([d]) : s.days.filter(function (x) { return x !== d; });
                    S.save();
                    done();
                }, { desc: t("No day chosen: every day.") }), function () { return s.days.indexOf(d) !== -1; });
            });
        });
    }
    function looks(label, now, names, set, art) {
        return page(label, now.icon, function () {
            return Object.keys(names).map(function (k) {
                return tick(row(t(names[k]), function () { set(k); S.save(); APL.settings.back(1); }, { art: art(k) }), function () { return now.is() === k; });
            });
        });
    }
    function scenePage(s) {
        var node = page(s.name, "", function () {
            var full = s.steps.length >= S.STEPS, out = [
                row(S.isOn(s.id) ? t("Put Everything Back") : t("Start Now"), function () { S.start(s.id); }, { desc: t("The scene once more puts back what it changed, except what somebody changed since.") }),
                { type: "section", label: t("Actions") }];
            s.steps.forEach(function (x) { out.push(row(t(S.TITLE[x["do"]]), function () { edit(s, x); }, { next: true, get: function () { return S.can(x["do"]) ? valueOf(x) : t("Not on This Screen"); }, desc: explain(x["do"]) })); });
            if (!full) out.push(row(t("Add Action"), function () { push(addPage(s)); }, { next: true, desc: S.can("lights") ? t("They run in this order.") : t("They run in this order. With Home Assistant connected (Settings, Apps), your lights can be part of it.") }));
            out.push({ type: "section", label: t("Look") });
            out.push(row(t("Name"), function (done) {
                APL.appStyle.ask({ title: t("Name of the Scene"), value: s.name, placeholder: s.name, max: 40 }, function (v) { v = S.text(v, 40); if (v) { s.name = v; S.save(); APL.settings.replace(scenePage(s)); } else done(); });
            }, { get: function () { return s.name; } }));
            out.push(row(t("Icon"), function () { push(looks(t("Icon"), { icon: s.icon, is: function () { return s.icon; } }, ICON_NAMES, function (k) { s.icon = k; }, function (k) { return APL.icon(k, 40, 2); })); },
                         { next: true, get: function () { return t(ICON_NAMES[s.icon]); } }));
            out.push(row(t("Color"), function () { push(looks(t("Color"), { icon: s.icon, is: function () { return s.color; } }, COLOR_NAMES, function (k) { s.color = k; }, function (k) { return '<i class="srow__swatch" style="' + S.paint(k) + '"></i>'; })); },
                         { next: true, get: function () { return t(COLOR_NAMES[s.color]); } }));
            out.push({ type: "pick", label: t("Show on Home Screen"), options: [[true, t("On")], [false, t("Off")]], get: function () { return s.home; }, set: function (v, done) { s.home = v; S.save(); done(); },
                       desc: t("A tile next to your apps. Off: the scene stays in the Control Center.") });
            out.push({ type: "section", label: t("Start by Itself") });
            var times = [[-1, t("Never")]], i;
            for (i = 0; i < 1440; i += 15) times.push([i, hour(i)]);
            out.push({ type: "pick", label: t("Time"), options: times, get: function () { return s.at; }, set: function (v, done) { s.at = v; S.save(); done(); },
                       desc: t("Only while APL Launcher is on the screen: what you are watching is never interrupted.") });
            if (s.at >= 0) out.push(row(t("Days"), function () { push(daysPage(s)); }, { next: true, get: function () { return daysText(s); } }));
            out.push({ type: "section", label: "" });
            out.push(row(t("Delete Scene"), function () {
                APL.alert({ title: t("Delete “{name}”?", { name: s.name }), message: t("What it changed stays as it is."), focus: 1,
                            buttons: [{ label: t("Delete"), destructive: true, run: function () { S.remove(s.id); APL.settings.back(1); } }, { label: t("Cancel") }] });
            }, { icon: "trash" }));
            return out;
        }, "scene");
        Object.defineProperty(node, "icon", { get: function () { return s.icon; } });          // changed on this very page
        return node;
    }

    /* ---------- the ready ones ---------- */
    function movie() { return sys.PICTURE_MODES.filter(function (m) { return m[0] === 65538 || m[0] === "filmMaker" || /cinema$/i.test(m[0]); })[0]; }
    function gameMode() { return sys.PICTURE_MODES.filter(function (m) { return /^(hdr|dolbyHdr)?game$/i.test(m[0]); })[0]; }
    var READY = {
        movie: { name: "Movie Night", icon: "tv", color: "indigo", desc: "Low, warm lights, the Movie picture and no announcements.",
                 steps: function () { var m = movie(); return [{ "do": "lights", ids: [], on: true, bri: 10, color: "warm" }, m && { "do": "pic", v: m[0] }, { "do": "dnd", v: true }]; } },
        game: { name: "Game", icon: "gamepad", color: "green", desc: "Blue lights, the game picture and no announcements. Add your console with Open.",
                steps: function () { var m = gameMode(); return [{ "do": "lights", ids: [], on: true, bri: 40, color: "blue" }, { "do": "game", v: true }, m && { "do": "pic", v: m[0] }, { "do": "dnd", v: true }]; } },
        morning: { name: "Morning", icon: "sunrise", color: "orange", desc: "Bright lights, a gentle volume, and announcements are back.",
                   steps: function () { return [{ "do": "lights", ids: [], on: true, bri: 80, color: "white" }, { "do": "vol", v: 10 }, { "do": "dnd", v: false }]; } },
        night: { name: "Good Night", icon: "moon", color: "night", desc: "Lights off, a low volume, and the screen goes to sleep in 30 minutes.",
                 steps: function () { return [{ "do": "lights", ids: [], on: false }, { "do": "vol", v: 6 }, { "do": "dnd", v: true }, { "do": "sleep", v: 30 }]; } }
    };
    function create(o) {
        var id = "s" + Date.now().toString(36).slice(-7);
        var s = S.add({ id: id, name: t(o.name), icon: o.icon, color: o.color, home: true, at: -1, days: [], steps: o.steps().filter(function (x) { return x && S.can(x["do"]); }) });
        if (s) APL.settings.replace(scenePage(s));
    }
    /* What it does, in a sentence. With a step this screen can't do: only the names of what is left */
    function says(o) {
        var all = o.steps(), can = all.filter(function (x) { return x && S.can(x["do"]); });
        return can.length === all.length ? t(o.desc) : can.map(function (x) { return t(S.TITLE[x["do"]]); }).join(", ");
    }
    function newPage() {
        return page(t("New Scene"), "plus", function () {
            return Object.keys(READY).map(function (k) { var o = READY[k]; return row(t(o.name), function () { create(o); }, { next: true, desc: says(o) }); })
                .concat([row(t("Empty Scene"), function () { create({ name: "Scene", icon: "sparkle", color: "indigo", steps: function () { return []; } }); }, { next: true, desc: t("You choose everything it does.") })]);
        });
    }

    /* ---------- the page of all of them ---------- */
    function follow() {
        return page(t("Lights and the Home Screen"), "bulb", function () {
            function chosen() { var l = sys.pref("lightsList"); return Array.isArray(l) ? l : []; }
            return [{ type: "toggle", label: t("Lights Follow the Home Screen"), key: "lightsFollow",
                      desc: t("They softly take the color of what APL Launcher shows: the app you are on, the wallpaper, the screen saver. Never brighter than you had them, and your own light comes back when an app opens.") },
                    row(t("Lights"), function () {
                        withList("colors", function (l) {
                            push(tickPage(t("Lights"), l, 12, chosen, function (v) { sys.setPref("lightsList", v); }, t("Only the lamps that have colors are here, and only those that are on follow.")));
                        });
                    }, { next: true, get: function () { var l = chosen(); return !l.length ? t("Choose…") : l.length === 1 ? l[0].name : String(l.length); }, desc: t("Only the lamps that have colors are here, and only those that are on follow.") })];
        });
    }
    function mainPage() {
        return page(t("Scenes"), "sparkle", function () {
            var out = S.list().map(function (s) {
                return row(s.name, function () { push(scenePage(s)); }, { next: true, get: function () { return s.at >= 0 ? hour(s.at) + " · " + daysText(s) : t("{n} actions", { n: s.steps.length }); },
                                                                         desc: s.steps.map(function (x) { return t(S.TITLE[x["do"]]); }).join(", ") });
            });
            if (S.list().length < S.MOST) out.push(row(t("New Scene"), function () { push(newPage()); }, { next: true, desc: t("One tile does several things at once: the lights, the picture, the sound, then an app opens. A second press puts everything back.") }));
            if (S.can("follow")) out.push(row(t("Lights and the Home Screen"), function () { push(follow()); }, { next: true, get: function () { return sys.pref("lightsFollow") ? t("On") : t("Off"); },
                                              desc: t("Your color lamps take the colors of the Home Screen.") }));
            return out;
        }, "scenes");
    }

    /* From the tile, or from its menu */
    S.edit = function (s) { APL.settings.openPage(mainPage()); push(scenePage(s)); };
    APL.scenePages = {
        row: function () {
            return row(t("Scenes"), function (done) {
                APL.account.need(t("Scenes"), function () { done(); push(mainPage()); }, done);
            }, { icon: "sparkle", next: true, get: function () { return S.on() ? (S.list().length ? String(S.list().length) : "") : t("Supporter"); },
                 desc: t("One tile does several things at once: the lights, the picture, the sound, then an app opens. A second press puts everything back.") });
        },
        find: find
    };
    S.onTold(function () { if (APL.settings.isOpen()) APL.settings.reload("scene"); });
})(window);
