/* ============================================================
   buttons.js: the remote's buttons, each doing what you choose (2.0).
   Settings › Remote and Devices › Remote Buttons.

   A press and a held press each have an action: an app, an input, the
   Control Center, the App Switcher, Sources, the picture off, the sleep
   timer, a Home Assistant scene… or the button's own function again.

   Who does it, one per platform:
     Samsung  Vetro takes the button (one rule per button) and launches APL
              Overlay, which knows the choices (overlay/Buttons.cs). Without
              the overlay, or with one from before 2.0, Vetro does the simple
              ones alone: an app, an input, the picture off, nothing.
     Android  APL Launcher Home Button, the module with the accessibility
              service (android/homebutton, KeyService.kt).
     LG       only the Guide button of a rooted TV (webos/service): webOS
              hands an app no other button of the remote.

   Never given away: Home, OK, Back, the arrows, volume, mute, power (KEPT
   here, and again in each of the three). Play/Pause has its own setting.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var KEY = "remoteButtons", SEEN = "remoteSeen", LISTEN_MS = 20000, ASK_MS = 350;

    function P() { return APL.platform || null; }
    function mode() {
        var p = P();
        return sys.PREVIEW && !(p && p.buttons) ? "preview" : p ? p.name : "vetro";
    }

    /* The keys' codes: Linux's on Samsung (what Vetro reads on the remote), Android's own on Android. Captured on real
       remotes by Vetro and its users; the ones nobody has captured yet (Ambient, Bixby…) are found by pressing them. */
    var VETRO = {
        known: { "226": "Netflix", "221": "Prime Video", "626": "Disney+", "560": "Samsung TV Plus", "529": "YouTube", "627": "Kinopoisk",
                 "497": "Multi View", "185": "123", "59": APL.t("Red Button"), "60": APL.t("Green Button"), "61": APL.t("Yellow Button"), "62": APL.t("Blue Button") },
        // Shown before any of them was pressed: what most Samsung remotes have
        shown: ["226", "221", "626", "560", "497", "185", "59", "60", "61", "62"],
        kept: [28, 96, 353, 103, 105, 106, 108, 1, 158, 174, 66, 67, 68, 113, 114, 115, 116, 142, 143, 63, 102, 172, 164],
        pause: 244
    };
    var ANDROID = {
        // "k" before Android's codes: settings copied from a Samsung screen have other numbers for the same buttons
        known: { "k183": APL.t("Red Button"), "k184": APL.t("Green Button"), "k185": APL.t("Yellow Button"), "k186": APL.t("Blue Button"), "k172": APL.t("Guide Button"), "k178": APL.t("Input Button"),
                 "k165": APL.t("Info Button"), "k176": APL.t("Settings Button"), "k82": APL.t("Menu Button"), "k219": APL.t("Assistant Button"), "k231": APL.t("Assistant Button") },
        // The module says no again (Buttons.kt, kept): moving, typing, volume, power, a game controller
        shown: [], kept: [3, 4, 79, 91, 111, 112, 160, 164, 177, 179, 181, 223, 224, 276].concat(upTo(7, 26), upTo(29, 56), [61, 62, 66, 67], upTo(96, 110), upTo(144, 153)), pause: 85
    };
    function upTo(a, b) { var l = []; for (; a <= b; a++) l.push(a); return l; }
    function num(code) { return +String(code).replace(/^k/, ""); }
    function isHere(code) { return (mode() === "android" ? /^k\d+$/ : mode() === "webos" ? /^guide$/ : /^\d+$/).test(code); }
    var LG = { known: { "guide": APL.t("Guide Button") }, shown: ["guide"], kept: [], pause: 0 };
    function table() { var m = mode(); return m === "android" ? ANDROID : m === "webos" ? LG : VETRO; }
    // What APL Launcher Setup already gives three of them when nothing else was chosen (overlay/Program.cs)
    var BUILT_IN = { "497": ["controlcenter", ""], "560": ["AquaPlay", "AquaPlay02.AquaPlay"], "221": ["TizenTube", "xvvl3S1bvH.TizenBrewStandalone"] };

    // This platform's buttons only (settings copied from another screen may hold others)
    function map() {
        var all = sys.pref(KEY) || {}, out = {};
        Object.keys(all).forEach(function (c) { if (isHere(c) && all[c] && typeof all[c] === "object") out[c] = all[c]; });
        return out;
    }
    function seen() { return sys.pref(SEEN) || {}; }
    function copy(o) { var c = {}; Object.keys(o || {}).forEach(function (k) { c[k] = o[k]; }); return c; }
    function nameOf(code) {
        code = String(code);
        return seen()[code] || table().known[code] || APL.t("Button {code}", { code: code });
    }

    /* ---------- the actions ---------- */
    var PLAIN = [["controlcenter", "sliders"], ["switcher", "apps"], ["sources", "source"], ["launcher", "tv"], ["search", "search"],
                 ["screensaver", "photo"], ["screenoff", "screenOff"], ["sleeptimer", "timer"], ["none", "minus"]];
    var LABEL = { original: "Original Function", none: "Do Nothing", launcher: "Home Screen", controlcenter: "Control Center", switcher: "App Switcher",
                  sources: "Sources", search: "Search", screensaver: "Screen Saver", screenoff: "Screen Off", sleeptimer: "Sleep Timer" };
    function can(action) {
        var m = mode();
        if (m === "vetro" && !vetro.full) return /^(launcher|screenoff|none)$/.test(action);
        if (action === "sources") return inputs().length > 0;
        return true;
    }
    function apps() {
        var simple = mode() === "vetro" && !vetro.full;
        return ((APL.allApps && APL.allApps()) || []).filter(function (a) { return !a.folder && a.id && !(simple && a.virtual); });
    }
    function inputs() {
        try {
            var list = (APL.sources && APL.sources.list ? APL.sources.list() : []).filter(function (i) { return i.sourceType >= 0; });
            return P() && P().inputsHere ? P().inputsHere(list) : list;         // Android: a box has no input, a TV its HDMI ports
        } catch (e) { return []; }
    }
    // Home Assistant's scenes and devices, once it is connected
    function homeItems() {
        var H = global.CleanFrameHA, out = [];
        if (!H || !H.connected() || !H.access || mode() === "webos" || (mode() === "vetro" && !vetro.full)) return out;
        (H.SCENES || []).forEach(function (s) { out.push({ id: s.entity || s.id, name: s.name, room: APL.t("Scenes") }); });
        (H.ROOMS || []).forEach(function (r) {
            (r.devices || r.entities || []).forEach(function (d) {
                var id = d.entity || d.id;
                if (/^(light|switch|fan|cover|input_boolean|media_player|lock|script|scene)\./.test(id)) out.push({ id: id, name: d.name, room: r.name });
            });
        });
        return out.filter(function (x) { return /^[a-z_]+\.[a-z0-9_]+$/.test(String(x.id)); });
    }
    function labelOf(action) {
        if (!action) return APL.t(LABEL.original);
        if (LABEL[action]) return APL.t(LABEL[action]);
        var v = action.substr(action.indexOf(":") + 1), i, list;
        if (action.indexOf("app:") === 0) {
            list = (APL.allApps && APL.allApps()) || [];
            for (i = 0; i < list.length; i++) if (list[i].id === v) return list[i].name;
        } else if (action.indexOf("source:") === 0) {
            list = inputs();
            for (i = 0; i < list.length; i++) if (list[i].id === v) return list[i].name;
        } else if (action.indexOf("ha:") === 0) {
            list = homeItems();
            for (i = 0; i < list.length; i++) if (list[i].id === v) return list[i].name;
        }
        return v;
    }

    /* ---------- Vetro's rules (Samsung) ---------- */
    var OVERLAYS = ["APLauncher.Overlay", "apl.launcher.overlay"], HOME = "APLauncher.Home";
    var vetro = { rules: [], full: false, oldOverlay: false, reading: null };
    function ruleOf(code) {
        for (var i = 0; i < vetro.rules.length; i++) {
            var t = vetro.rules[i].trigger;
            if (t && t.type === "physical" && String(t.value) === String(code)) return vetro.rules[i];
        }
        return null;
    }
    function toOverlay(rule) {
        return !!rule && rule.enabled !== false && (rule.actions || []).some(function (a) { return a.type === "launch" && OVERLAYS.indexOf(a.appId) !== -1; });
    }
    /* What Vetro does by itself. null: not something it can do alone. */
    function alone(action) {
        var v = action.substr(action.indexOf(":") + 1);
        if (action === "none" || action === "screenoff") return [{ type: action }];
        if (action === "launcher") return [{ type: "launch", appId: HOME }];
        if (action.indexOf("app:") === 0 && !/^apl\./.test(v)) return [{ type: "launch", appId: v }];
        if (action.indexOf("source:") === 0) {
            var i = inputs().filter(function (x) { return x.id === v; })[0];
            if (i) return [{ type: "key", key: i.sourceType === 0 ? "KEY_TV" : "KEY_HDMI" + (i.sourceType - 12) }];
        }
        return null;
    }
    /* The rules with this button's changed: null gives the button back. The rules for a double or held press of the
       same button go too: Vetro refuses them without the first one. */
    function withRule(rules, code, actions) {
        var ids = {}, out = rules.filter(function (r) {
            var t = r.trigger || {};
            return !(String(t.value) === String(code) && /^(physical|double|hold)$/.test(t.type));
        });
        if (!actions) return out;
        out.forEach(function (r) { ids[r.id] = true; });
        var id = "physical_" + code;
        if (ids[id]) id += "_apl";
        out.push({ id: id, enabled: true, trigger: { type: "physical", value: String(code) }, actions: actions });
        return out;
    }
    function actionsFor(choice) {
        if (!choice || (choice.s === "original" && !choice.l)) return null;
        if (vetro.full) return [{ type: "launch", appId: APL.overlay.id() }];
        return alone(choice.s || "original");
    }
    function same(a, b) { return JSON.stringify(a || null) === JSON.stringify(b || null); }
    function writeRules(rules) {
        return sys.vetroPost("/remap", { rules: rules }).then(function (r) {
            if (!r || r.sent || !r.ok) throw new Error(APL.t("Vetro did not save the buttons"));
            vetro.rules = rules;
        });
    }
    function readVetro() {
        return Promise.all([sys.vetroGet("/remap"), APL.overlay.isInstalled() ? APL.overlay.can("buttons") : Promise.resolve(false)]).then(function (got) {
            vetro.rules = (got[0] && got[0].rules) || [];
            vetro.full = got[1];
            vetro.oldOverlay = APL.overlay.isInstalled() && !got[1];
        });
    }
    /* The remote goes through Vetro only when its interception is on (a switch of Vetro's own page). null: not known. */
    function intercepting() { return APL.overlay.intercepting(); }

    /* ---------- a choice made ---------- */
    /* Saved once the screen has taken it: a refusal leaves everything as it was, and says so. */
    function choose(code, which, action) {
        var all = copy(map()), was = all[code] || {}, now = { s: was.s || "", l: was.l || "" };
        now[which] = action;
        if (which === "s" && action === "original") now.l = "";              // the button's own function again, whole
        if (which === "s" && now.l === action) now.l = "";
        if (!now.s && !now.l) delete all[code];
        else if (now.s === "original" && !now.l && !(mode() === "vetro" && BUILT_IN[code])) delete all[code];
        else {
            all[code] = {};
            if (now.s) all[code].s = now.s;
            if (now.l) all[code].l = now.l;
        }
        var ready = Promise.resolve();
        if (mode() === "vetro") {
            var actions = actionsFor(all[code] || null), rule = ruleOf(code);
            if (all[code] && !actions && all[code].s !== "original") return Promise.reject(new Error(APL.t("This needs APL Overlay: run APL Launcher Setup again.")));
            if (!same(rule && rule.actions, actions) || (rule && rule.enabled === false)) ready = writeRules(withRule(vetro.rules, code, actions));
        }
        return ready.then(function () { sys.setPref(KEY, all); });
    }
    function resetAll() {
        var ready = Promise.resolve();
        if (mode() === "vetro") ready = Promise.all([APL.isInstalled(BUILT_IN["560"][1]), APL.isInstalled(BUILT_IN["221"][1])]).then(function (has) {
            var rules = vetro.rules, codes = Object.keys(map());
            codes.forEach(function (code) {
                // The three that Setup gives a use go back to it, the others to Samsung
                var built = APL.overlay.isInstalled() && (code === "497" || (code === "560" && has[0]) || (code === "221" && has[1]));
                rules = withRule(rules, code, built ? [{ type: "launch", appId: APL.overlay.id() }] : null);
            });
            return codes.length ? writeRules(rules) : null;
        });
        return ready.then(function () { sys.setPref(KEY, {}); sys.setPref(SEEN, {}); });
    }
    function failed(e) { APL.toast((e && e.message) || APL.t("The screen did not take this button.")); }

    /* ---------- the pages (settings.js) ---------- */
    function row(label, icon, run, o) {
        var r = { type: "action", label: label, icon: icon, run: run };
        Object.keys(o || {}).forEach(function (k) { r[k] = o[k]; });
        return r;
    }
    // A page whose rows are made again each time it shows: a choice changes them
    function page(label, icon, rows) {
        var node = { label: label, icon: icon };
        Object.defineProperty(node, "children", { get: rows });
        return node;
    }
    function shortOf(code) {
        var c = map()[code];
        if (c && c.s) return c.s;
        if (mode() === "webos") return "controlcenter";
        return "original";
    }
    function describe(code) {
        var c = map()[code], rule = mode() === "vetro" ? ruleOf(code) : null;
        if (!c) {
            if (rule && BUILT_IN[code] && toOverlay(rule)) return code === "497" ? APL.t(LABEL.controlcenter) : BUILT_IN[code][0];
            return rule ? APL.t("Set in Vetro") : labelOf(shortOf(code));
        }
        // Chosen, but Vetro no longer has it (given back after crashes, CrashGuard.cs, or changed on Vetro's own page): what the button really does
        if (mode() === "vetro" && !rule) return labelOf("original");
        // One value, as in every list of tvOS: what a press does, or what holding does when only that was changed
        var press = shortOf(code);
        return labelOf(press === "original" && c.l ? c.l : press);
    }
    function codes() {
        var t = table(), out = [];
        // The ones found by pressing them first; the others keep their place whatever is chosen for them
        var found = Object.keys(seen()).concat(Object.keys(map())).filter(function (c) { return isHere(c) && t.shown.indexOf(c) === -1; });
        found.concat(t.shown).forEach(function (c) {
            if (out.indexOf(c) === -1 && t.kept.indexOf(num(c)) === -1 && num(c) !== t.pause) out.push(c);
        });
        return out;
    }
    function mainPage() {
        return page(APL.t("Remote Buttons"), "remote", function () {
            var rows = [];
            if (mode() !== "webos") rows.push(row(APL.t("Press the Button to Change"), "remote", listen,
                { desc: APL.t("Then press a button of your remote: the launcher finds it and shows what it can do. Home, OK, Back, the arrows, volume and power always keep their own job.") }));
            var list = codes();
            if (list.length > 1) rows.push({ type: "section", label: APL.t("Buttons") });
            list.forEach(function (code) {
                rows.push(row(nameOf(code), "remote", function () { APL.settings.push(buttonPage(code)); },
                    { next: true, get: function () { return describe(code); }, desc: APL.t("What this button does, pressed or held. A button your remote doesn't have changes nothing.") }));
            });
            if (list.length > 1 || Object.keys(map()).length) {
                rows.push({ type: "section", label: APL.t("All the Buttons") });
                rows.push(row(APL.t("Reset All Buttons"), "reset", confirmReset, { desc: APL.t("Every button of this page does what it did before. Home and Play/Pause don't change.") }));
            }
            return rows;
        });
    }
    function confirmReset() {
        APL.alert({ title: APL.t("Reset All Buttons?"), message: APL.t("Every button of this page does what it did before. Home and Play/Pause don't change."), focus: 0,
            buttons: [{ label: APL.t("Cancel") }, { label: APL.t("Reset"), destructive: true, run: function () {
                var here = APL.settings.here();
                resetAll().then(function () { APL.toast(APL.t("The buttons are back to their own functions"), true); if (here()) APL.settings.again(); }, failed);
            } }] });
    }
    function buttonPage(code) {
        code = String(code);
        return page(nameOf(code), "remote", function () {
            var c = map()[code] || {}, rows = [];
            rows.push(row(APL.t("remote|Press"), "remote", function () { APL.settings.push(actionPage(code, "s")); },
                { next: true, get: function () { return map()[code] ? labelOf(shortOf(code)) : describe(code); }, desc: APL.t("What a press of this button does.") }));
            if (mode() !== "webos" && !(mode() === "vetro" && !vetro.full)) rows.push(row(APL.t("Hold"), "remote", function () {
                // Android hands a key over whole: its own function can't be played again after waiting to know how long it is held
                if (mode() === "android" && shortOf(code) === "original") { APL.toast(APL.t("Choose what a press does first.")); return; }
                APL.settings.push(actionPage(code, "l"));
            }, { next: true, get: function () { var l = (map()[code] || {}).l; return l ? labelOf(l) : APL.t("Same as a Press"); },
                 desc: APL.t("What this button does when it is held. With a choice here, a press takes half a second more: the launcher waits to know which one it is.") }));
            if (mode() !== "webos") rows.push(row(APL.t(LABEL.original), "reset", function () { set(code, "s", "original", 0); },
                { selected: !c.s && !c.l && !ruleOf(code) || c.s === "original" && !c.l, desc: APL.t("The button does what its maker intended, as before APL Launcher.") }));
            if (seen()[code]) rows.push(row(APL.t("Rename"), "pencil", function () { rename(code); }, { desc: APL.t("The name this button has in this page.") }));
            return rows;
        });
    }
    function rename(code) {
        APL.appStyle.ask({ title: APL.t("Name of This Button"), value: nameOf(code), max: 24 }, function (v) {
            if (v) { var s = copy(seen()); s[code] = v.replace(/[\u0000-\u001f]/g, " ").slice(0, 24); sys.setPref(SEEN, s); }
            APL.settings.replace(buttonPage(code));
        });
    }
    /* back: how many pages to go back once it is done */
    function set(code, which, action, back) {
        var here = APL.settings.here();
        APL.toast(APL.t("Setting the button…"), true);
        choose(code, which, action).then(function () {
            APL.toast(APL.t("{button}: {action}", { button: nameOf(code), action: which === "l" ? labelOf(action || shortOf(code)) : describe(code) }), true);
            if (here()) { if (back) APL.settings.back(back); else APL.settings.again(); }
        }, failed);
    }
    function currentOf(code, which) { var c = map()[code] || {}; return which === "l" ? c.l || "" : shortOf(code); }
    function actionPage(code, which) {
        return page(nameOf(code) + " · " + (which === "l" ? APL.t("Hold") : APL.t("remote|Press")), "remote", function () {
            var now = currentOf(code, which), rows = [];
            function pick(action, label, icon, desc) { return row(label, icon, function () { set(code, which, action, 1); }, { selected: now === action, desc: desc }); }
            function sub(prefix, label, icon, list, desc) {
                if (!list.length) return;
                rows.push(row(label, icon, function () { APL.settings.push(listPage(code, which, label, icon, prefix, list)); },
                    { next: true, get: function () { return now.indexOf(prefix) === 0 ? labelOf(now) : ""; }, desc: desc }));
            }
            if (which === "l") rows.push(pick("", APL.t("Same as a Press"), "remote", APL.t("The button acts at once, without waiting.")));
            sub("app:", APL.t("Open an App"), "grid", apps().map(function (a) { return { id: a.id, name: a.name }; }), APL.t("One of the apps of your Home Screen."));
            sub("source:", APL.t("Switch to an Input"), "hdmi", inputs().map(function (i) { return { id: i.id, name: i.name, sub: i.name === i.port ? "" : i.port }; }), APL.t("A console, a box or the antenna, with one button."));
            sub("ha:", "Home Assistant", "house", homeItems().map(function (h) { return { id: h.id, name: h.name, sub: h.room }; }), APL.t("Start a scene, or turn a device on and off, over whatever is on."));
            PLAIN.forEach(function (p) { if (can(p[0])) rows.push(pick(p[0], APL.t(LABEL[p[0]]), p[1], explain(p[0]))); });
            return rows;
        });
    }
    function explain(action) {
        return action === "controlcenter" ? APL.t("Over the app in front, as with Home held.")
            : action === "switcher" ? APL.t("The open apps, side by side.")
            : action === "sources" ? APL.t("The inputs, to choose one.")
            : action === "launcher" ? APL.t("Back to APL Launcher.")
            : action === "search" ? APL.t("The launcher's search, in every app at once.")
            : action === "screensaver" ? APL.t("The Aerial videos, at once.")
            : action === "screenoff" ? APL.t("The picture goes off and the sound stays, for music or a podcast. Any button brings the picture back.")
            : action === "sleeptimer" ? APL.t("Each press adds time before the screen turns off: 15, 30, 60, 90, 120 minutes, then off.")
            : APL.t("For a button pressed by mistake.");
    }
    function listPage(code, which, label, icon, prefix, list) {
        return page(label, icon, function () {
            var now = currentOf(code, which);
            return list.map(function (x) {
                return row(x.name, icon, function () { set(code, which, prefix + x.id, 2); }, { selected: now === prefix + x.id, get: function () { return now === prefix + x.id ? "" : x.sub || ""; } });
            });
        });
    }

    /* ---------- opening it ---------- */
    function needs(title, message, buttons) { APL.alert({ title: title, message: message, buttons: buttons || [{ label: APL.t("OK") }] }); }
    function open(done) {
        var m = mode(), here = APL.settings.here();
        function show() { if (done) done(); if (here()) APL.settings.push(mainPage()); }
        if (APL.sources && APL.sources.refresh) APL.sources.refresh();       // the inputs' list and names as they are now
        if (m === "vetro") {
            if (sys.noVetro()) { APL.toast(APL.t("This needs Vetro, which isn't on this screen.")); return; }
            // Said only when the screen is slow to answer
            var slow = setTimeout(function () { APL.toast(APL.t("Reading the buttons…"), true); }, 900);
            // Refused: said, and the page still shows, with what the buttons really do
            Promise.all([readVetro().then(function () { return Promise.resolve(repair()).then(null, failed); }), intercepting()]).then(function (got) {
                clearTimeout(slow);
                show();
                if (got[1] === false) needs(APL.t("Remote Buttons"), APL.overlay.interceptionHelp());
                else if (vetro.oldOverlay) needs(APL.t("Remote Buttons"), APL.t("APL Overlay on this screen is from before 2.0: only apps, inputs, Screen Off and Do Nothing work, pressed. Run APL Launcher Setup again for the rest."));
            }, function (e) { clearTimeout(slow); failed(e); });
            return;
        }
        if (P() && P().buttons && P().buttons.ready && !P().buttons.ready()) return;        // it says what is missing
        show();
    }
    /* Choices without their rule: the settings copied from another screen, or rules lost with Vetro's file. Not after
       Give Home Back to Samsung, which took them away on purpose. */
    function repair() {
        if (sys.pref("gaveHome")) return null;
        var rules = vetro.rules, changed = false, all = map();
        Object.keys(all).forEach(function (code) {
            var want = actionsFor(all[code]);
            if (want && !ruleOf(code)) { rules = withRule(rules, code, want); changed = true; }
        });
        return changed ? writeRules(rules) : null;
    }

    /* ---------- press the button to change ---------- */
    var ear = null;
    function listen() {
        var said = document.createElement("p");
        said.className = "aplalert__msg";
        said.textContent = APL.t("Waiting for the button…");
        ear = { said: said, until: Date.now() + LISTEN_MS, from: 0, away: false, timer: 0, here: APL.settings.here() };
        var mine = ear;
        APL.alert({ title: APL.t("Press a Button"), node: said,
            message: APL.t("Press the button of your remote you want to change. If its app opens, come back here with Home."),
            buttons: [{ label: APL.t("Cancel") }], onClose: function () { if (ear === mine && !mine.away) deaf(); } });
        var m = mode();
        if (m === "android") {
            if (!P().buttons.learn(LISTEN_MS, heard)) { APL.alert.close(); return; }
            mine.timer = setTimeout(late, LISTEN_MS);
        }
        else if (m === "preview") mine.timer = setTimeout(function () { heard("226", ""); }, 2500);
        else {
            APL.overlay.ask("learn");                        // the buttons it already has do nothing meanwhile
            events().then(function (list) {
                if (ear !== mine) return;
                mine.from = newest(list);
                poll(mine);
            }, function (e) { if (ear === mine) { APL.alert.close(); failed(/404/.test(String(e && e.message)) ? new Error(APL.t("The launcher's bridge on this screen is too old for this: run APL Launcher Setup again.")) : e); } });
        }
    }
    function deaf() {
        if (!ear) return;
        clearTimeout(ear.timer);
        ear = null;
        if (mode() === "android") P().buttons.learn(0);
        else if (mode() === "vetro") APL.overlay.ask("learn_end");
    }
    function late() { if (ear) { APL.alert.close(); APL.toast(APL.t("No button heard. Some buttons never reach the apps of this screen.")); } }
    function when(e) { return (+e.time_seconds || 0) * 1000 + (+e.time_microseconds || 0) / 1000; }
    function events() { return sys.vetroGet("/input").then(function (r) { return (r && r.status && r.status.events) || []; }); }
    function newest(list) { return list.reduce(function (m, e) { return Math.max(m, when(e)); }, 0); }
    // One question at a time, only while the sheet is up (20 s at most)
    function poll(mine) {
        mine.timer = setTimeout(function () {
            if (ear !== mine || mine.away) return;
            events().then(function (list) {
                if (ear !== mine || mine.away || find(mine, list)) return;
                if (Date.now() > mine.until) late(); else poll(mine);
            }, function () { if (ear === mine) { if (Date.now() > mine.until) late(); else poll(mine); } });
        }, ASK_MS);
    }
    function find(mine, list) {
        for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (e.action !== "down" || when(e) <= mine.from) continue;
            mine.from = when(e);
            if (heard(String(e.code), e.key)) return true;
        }
        return false;
    }
    /* "XF86AmbientMode" reads "Ambient Mode", "KEYCODE_TV_INPUT" reads "Tv Input" */
    function readable(raw) {
        return String(raw || "").replace(/^(XF86|KEYCODE_|KEY_)/, "").replace(/_/g, " ").replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase()
            .replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }).replace(/[^A-Za-z0-9 +-]/g, "").trim().slice(0, 24);
    }
    /* True: this one is it. A button that is never given away leaves the sheet waiting for another. */
    function heard(code, raw) {
        if (!ear) return true;
        var t = table();
        code = String(code);
        if (t.kept.indexOf(num(code)) !== -1) { if (!/^(28|13|k23|k66)$/.test(code)) ear.said.textContent = APL.t("This one always keeps its own job. Another?"); return false; }
        if (num(code) === t.pause) { ear.said.textContent = APL.t("Play/Pause has its own row, just above Remote Buttons."); return false; }
        var here = ear.here, away = ear.away;
        deaf();
        if (!t.known[code] && !seen()[code]) { var s = copy(seen()); s[code] = readable(raw) || APL.t("Button {code}", { code: code }); sys.setPref(SEEN, s); }
        else if (!seen()[code]) { var k = copy(seen()); k[code] = t.known[code]; sys.setPref(SEEN, k); }
        if (away) {
            // Back from the app the button opened: Settings was closed by Home, straight to the button's page
            APL.settings.open("Remote and Devices");
            APL.settings.push(mainPage());
            APL.settings.push(buttonPage(code));
            return true;
        }
        APL.alert.close();
        if (here()) { APL.settings.again(); APL.settings.push(buttonPage(code)); }
        return true;
    }
    document.addEventListener("visibilitychange", function () {
        if (!ear) return;
        if (document.hidden) { ear.away = true; clearTimeout(ear.timer); return; }
        var mine = ear;
        if (!mine.away) return;
        if (mode() !== "vetro" || Date.now() > mine.until + 10 * 60000) { deaf(); return; }
        // After Home has put the launcher at rest (launcher.js, goHome)
        setTimeout(function () {
            if (ear !== mine || document.hidden) return;
            if (APL.alert.isOpen()) APL.alert.close();
            events().then(function (list) { if (ear === mine && !find(mine, list)) deaf(); }, function () { if (ear === mine) deaf(); });
        }, 1200);
    });
    /* The button pressed reaches the page too (a color key opens the Control Center): only OK and Back count meanwhile */
    global.addEventListener("keydown", function (e) {
        if (!ear || e.keyCode === 13 || e.keyCode === 10009 || e.keyCode === 27 || e.keyCode === 8) return;
        e.preventDefault();
        e.stopImmediatePropagation();
    }, true);

    /* ---------- what APL Overlay, the Android module and LG's service are told ---------- */
    function usesHome() {
        var m = map();
        return Object.keys(m).some(function (c) { return /^ha:/.test(m[c].s || "") || /^ha:/.test(m[c].l || ""); });
    }
    function handover() {
        var names = {}, m = map(), H = global.CleanFrameHA, access = usesHome() && H && H.access ? H.access() : null;
        if (access) Object.keys(m).forEach(function (c) { [m[c].s, m[c].l].forEach(function (a) { if (/^ha:/.test(a || "")) names[a.substr(3)] = labelOf(a); }); });
        return {
            buttons: JSON.stringify(m),
            inputs: JSON.stringify(inputs().map(function (i) { return { id: i.id, type: i.sourceType, name: i.name, port: i.port }; })),
            // The address and the token only while a button needs them; "0" makes the other side forget them
            ha: access ? JSON.stringify({ url: access.url, token: access.token, names: names }) : "0"
        };
    }

    /* ---------- At Power-On (settings-tree.js) ----------
       "launcher", "apltv", "last", "app:id" or "source:HDMI1". The launcher is always opened first and stays behind:
       an app gone or an input that says nothing leaves the launcher on the screen. */
    function powerOnOptions() {
        var now = sys.pref("startApp"), list = [["launcher", "APL Launcher"], ["last", APL.t("The Last App")], ["apltv", "APL TV"]];
        // Android tells which app was in front to the Home Button module only
        if (P() && P().knowsFront && !P().knowsFront()) list.splice(1, 1);
        inputs().forEach(function (i) { list.push(["source:" + i.id, i.name + (i.name === i.port ? "" : " (" + i.port + ")")]); });
        ((APL.allApps && APL.allApps()) || []).forEach(function (a) {
            if (!a.folder && !a.virtual && !/^(APLTVMedia\.TV|com\.knikt\.apltv)$/.test(a.id)) list.push(["app:" + a.id, a.name]);
        });
        if (!list.some(function (o) { return o[0] === now; })) list.push([now, labelOf(String(now))]);     // deleted since: still readable
        return list;
    }
    /* For APL Overlay and APL Boot: an input goes with its number and its port */
    function powerOnValue() {
        var v = String(sys.pref("startApp") || "launcher");
        if (v.indexOf("source:") !== 0) return v;
        var i = inputs().filter(function (x) { return "source:" + x.id === v; })[0];
        return i ? "source:" + i.sourceType + ":" + i.port.replace(/[^A-Za-z0-9 +-]/g, "") : "launcher";
    }

    APL.buttons = {
        open: open, nameOf: nameOf, handover: handover, powerOnOptions: powerOnOptions, powerOnValue: powerOnValue,
        // overlay.js, Set Up the Remote Buttons: the buttons that need their rule back, and the ones that must stay without
        wanted: function () { var m = map(); return Object.keys(m).filter(function (c) { return m[c].s !== "original" || m[c].l; }); },
        isOriginal: function (code) { var c = map()[code]; return !!c && c.s === "original" && !c.l; }
    };
})(window);
