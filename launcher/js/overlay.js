/* ============================================================
   overlay.js — the link with APL Overlay (overlay/ folder), the native app
   that shows Control Center on top of a video.

   The Home, Pause, Samsung TV Plus and Prime Video keys go to the overlay
   (Vetro rules): see overlay/Program.cs. The launcher
   starts it hidden so that it responds right away, and passes it the theme,
   the "Return to the Launcher" setting and the delay for closing background apps.

   With no overlay installed, the Home key must stay with the launcher and the others
   with Samsung: the Vetro rules are put back at start-up, so that no key is lost, and an
   alert says what was changed.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    /* APL Overlay is apl.launcher.overlay when APL Launcher Setup installs it (a package of its own), and
       APLauncher.Overlay inside the hybrid package for Apps2Samsung. The one installed is used; if both
       are, the one in this package. */
    var OVERLAY_IDS = ["APLauncher.Overlay", "apl.launcher.overlay"];
    var OVERLAY = OVERLAY_IDS[1], LAUNCHER = "APLauncher.Home", HOME_RULE = "physical_63";
    var installed = false, light = false;

    /* The apps the Echo can open: "Name=app:id", Home Screen first (the first ones
       are used the most). No ";" or "=" in a name, and few enough apps to stay readable
       in the Alexa app. */
    var ALEXA_APPS = 16;
    var IDLE_MINUTES = 10;          // an app in the background for this long is closed
    function alexaList() {
        return ((APL.allApps && APL.allApps()) || []).filter(function (a) {
            // (2.0) an app locked with a PIN is not for the Echo to open
            return !a.folder && a.id !== "apl.settings" && a.id !== "apl.sources" && !(APL.pin && APL.pin.locked(a.id));
        }).slice(0, ALEXA_APPS).map(function (a) {
            return String(a.name).replace(/[;=]/g, " ") + "=app:" + a.id;
        }).join(";");
    }

    /* The Home Screen apps, which the overlay closes when they stay in the background (overlay/IdleApps.cs):
       never a service. A virtual tile counts as the app it opens (TizenTube: TizenBrew). */
    function homeApps() {
        return ((APL.allApps && APL.allApps()) || []).map(function (a) {
            return a.folder ? "" : a.virtual ? (a.needs || "") : a.id;
        }).filter(function (id) { return /^[A-Za-z0-9_.-]+$/.test(id); }).join(";");
    }

    function send() {
        if (!installed || sys.PREVIEW) return;
        try {
            var T = global.tizen;
            var data = [new T.ApplicationControlData("apl_action", ["stay"]),
                        new T.ApplicationControlData("apl_theme", [light ? "light" : "dark"]),
                        new T.ApplicationControlData("apl_return", [sys.pref("homeReturn") ? "1" : "0"]),
                        new T.ApplicationControlData("apl_pause", [sys.pref("pauseKey") === "playpause" ? "playpause" : "controlcenter"]),
                        new T.ApplicationControlData("apl_apltv_home", [sys.pref("apltvHome") !== false ? "1" : "0"]),
                        new T.ApplicationControlData("apl_start_app", [APL.buttons.powerOnValue()]),           // (2.0) any app, an input, the last app
                        new T.ApplicationControlData("apl_alexa_on", [sys.pref("alexaBridge") ? "1" : "0"]),
                        new T.ApplicationControlData("apl_alexa", [alexaList()]),
                        new T.ApplicationControlData("apl_idle", [sys.pref("idleClose") ? String(IDLE_MINUTES) : "0"]),
                        new T.ApplicationControlData("apl_keep_apltv", [sys.pref("keepApltv") !== false ? "1" : "0"]),
                        new T.ApplicationControlData("apl_game_inputs", [sys.pref("gameInputs") !== false ? "1" : "0"]),
                        // (2.0) Phone Music, on or off, over the apps or not, and what lets this page listen to it (nowplaying.js)
                        new T.ApplicationControlData("apl_phone_music", [APL.phoneMusic ? APL.phoneMusic.overlayExtra() : ""]),
                        // (2.0) Home Alerts: what APL Overlay listens to in Home Assistant with an app in front (homealerts.js)
                        new T.ApplicationControlData("apl_home_alerts", [APL.homeAlerts ? APL.homeAlerts.overlayExtra() : ""]),
                        new T.ApplicationControlData("apl_doorbell", [APL.doorbell ? APL.doorbell.overlayExtra() : "0"]),            // (2.1) doorbell.js
                        new T.ApplicationControlData("apl_activities", [APL.activities ? APL.activities.overlayExtra() : "0"]),      // (2.1) activities.js
                        new T.ApplicationControlData("apl_apps", [homeApps()]),
                        new T.ApplicationControlData("apl_who", [+sys.pref("whoWatching") ? "1" : "0"]),
                        new T.ApplicationControlData("apl_lang", [APL.langKey || APL.lang || "en"])];
            // (2.0) the remote's buttons, the inputs with their names, Home Assistant while a button uses it (buttons.js)
            var more = APL.buttons.handover();
            data.push(new T.ApplicationControlData("apl_buttons", [more.buttons]),
                      new T.ApplicationControlData("apl_inputs", [more.inputs]), new T.ApplicationControlData("apl_ha", [more.ha]));
            // (2.0) what APL TV has to say in the next hours, for the overlay to show over another app (alerts.js). Only with an APL TV that knows the link.
            var said = APL.alerts ? APL.alerts.overlayExtra() : "";
            if (said) data.push(new T.ApplicationControlData("apl_tv_alerts", [said]));
            var ctl = new T.ApplicationControl("http://tizen.org/appcontrol/operation/default", null, null, null, data);
            T.application.launchAppControl(ctl, OVERLAY, function () {}, function () {});
        } catch (e) {}
    }

    /* (2.0) A kids profile's screen time (screentime.js): the overlay counts while an app is in front, and comes back
       with the launcher at the end (overlay/ScreenTime.cs). It is told before an app opens: this page is stopped then. */
    function sendTime(value) {
        if (!installed || sys.PREVIEW) return;
        try {
            var T = global.tizen;
            T.application.launchAppControl(new T.ApplicationControl("http://tizen.org/appcontrol/operation/default", null, null, null,
                [new T.ApplicationControlData("apl_action", ["stay"]), new T.ApplicationControlData("apl_screen_time", [value])]), OVERLAY, function () {}, function () {});
        } catch (e) {}
    }
    /* (2.1) Quiet Hours: told apart, as soon as something changes, for the same reason (quiethours.js, overlay/QuietHours.cs) */
    function sendQuiet(value) {
        if (!installed || sys.PREVIEW) return;
        can("quiet").then(function (yes) {
            if (!yes) return;                                         // an older one takes a launch it doesn't know for a press of the remote
            var T = global.tizen;
            T.application.launchAppControl(new T.ApplicationControl("http://tizen.org/appcontrol/operation/default", null, null, null,
                [new T.ApplicationControlData("apl_action", ["stay"]), new T.ApplicationControlData("apl_quiet", [value])]), OVERLAY, function () {}, function () {});
        }).catch(function () {});
    }
    /* A small file of the overlay's data folder: what it says there */
    function dataFile(name) {
        if (!installed || sys.PREVIEW || !/^[a-z-]+$/.test(name)) return Promise.resolve("");
        return sys.exec("cat /opt/usr/home/owner/apps_rw/" + OVERLAY.replace(/\.Overlay$/, "") + "/data/" + name + " 2>/dev/null; true").then(function (r) { return String((r && r.output) || ""); });
    }
    var screenTime = {
        ahead: true,
        arm: function (o) { sendTime([o.id, o.left, o.bed, o.warn, o.text].join(";")); },
        off: function () { sendTime("off"); }
    };
    /* What it has to say comes with its requests to open the launcher: the seconds an app was in front (apl_spent), and
       how long the screen slept (apl_slept, for whoswatching.js) */
    function heard() {
        var data = [];
        try { data = global.tizen.application.getCurrentApplication().getRequestedAppControl().appControl.data || []; } catch (e) {}
        data.forEach(function (d) {
            if (d.key === "apl_spent" && APL.screenTime) APL.screenTime.told(d.value[0]);
            if (d.key === "apl_slept" && APL.who) APL.who.slept(+d.value[0]);
            // (2.1) Apps opened by voice or with a button of the remote, a day each (overlay/UsedApps.cs)
            if (d.key === "apl_used" && APL.subs) APL.subs.used(String(d.value[0] || "").split(",").map(function (x) { return x.split(" ").reverse(); }));
        });
    }
    if (!APL.ccOverlay && !APL.platform) global.addEventListener("appcontrol", heard);

    /* The Smart Hub tile: the overlay opens Samsung's home and leaves it on screen until something
       else comes in front (overlay/Program.cs, apl_action samsung_home). */
    function openSamsungHome() {
        if (!installed || sys.PREVIEW) return;
        try {
            var T = global.tizen;
            var ctl = new T.ApplicationControl("http://tizen.org/appcontrol/operation/default", null, null, null,
                                               [new T.ApplicationControlData("apl_action", ["samsung_home"])]);
            T.application.launchAppControl(ctl, OVERLAY, function () {}, function () {});
        } catch (e) {}
    }

    /* (2.0) What the overlay on this screen can do: it says so in its data folder (overlay/Buttons.cs). The launcher can
       be newer than it: the launcher updates on its own, the overlay with APL Launcher Setup. */
    var features = null;
    function can(what) {
        if (!installed || sys.PREVIEW) return Promise.resolve(false);
        if (features) return Promise.resolve(features.indexOf(what) !== -1);
        return sys.exec("cat /opt/usr/home/owner/apps_rw/" + OVERLAY.replace(/\.Overlay$/, "") + "/data/features 2>/dev/null; true").then(function (r) {
            var said = String((r && r.output) || "").trim();
            if (said) features = said.split(/\s+/);
            return said.split(/\s+/).indexOf(what) !== -1;
        });
    }

    /* (2.0) One action asked of the overlay: the picture off (js/screenoff.js), a button being chosen (js/buttons.js).
       Only when it knows them: an older one takes any launch it doesn't know for a press of the remote. Resolves with
       true when it was asked. */
    var NEEDS = { screen_off: "screenoff", screen_watch: "screenoff", learn: "buttons", learn_end: "buttons" };
    function ask(action) {
        return can(NEEDS[action]).then(function (yes) {
            if (!yes) return false;
            var T = global.tizen;
            var ctl = new T.ApplicationControl("http://tizen.org/appcontrol/operation/default", null, null, null,
                                               [new T.ApplicationControlData("apl_action", [action])]);
            T.application.launchAppControl(ctl, OVERLAY, function () {}, function () {});
            return true;
        }).catch(function () { return false; });
    }

    /* Keys handed to the overlay while it is not there: Home goes back to the launcher, the others to
       Samsung. Only the rules that launch the overlay change (the ones APL Launcher Setup made), and
       the person at the screen is told what changed: nothing happens behind their back. */
    var KEY_NAMES = { "63": "Home", "244": "⏯", "560": "Samsung TV Plus", "221": "Prime Video", "497": "Multi View" };
    function keyName(rule) {
        var code = rule.trigger && String(rule.trigger.value);
        return KEY_NAMES[code] || (APL.buttons ? APL.buttons.nameOf(code) : APL.t("key {code}", { code: code }));
    }
    function checkHomeRule() {
        sys.vetroGet("/remap").then(function (r) {
            var rules = (r && r.rules) || [], changed = false, home = false, freed = [];
            rules = rules.filter(function (rule) {
                var mine = (rule.actions || []).filter(function (a) { return a.type === "launch" && OVERLAY_IDS.indexOf(a.appId) !== -1; });
                if (!mine.length) return true;
                changed = true;
                mine.forEach(function (a) { a.appId = LAUNCHER; });
                if (rule.id === HOME_RULE) { home = true; return true; }
                freed.push(keyName(rule));
                return false;
            });
            if (!changed) return;
            sys.vetroPost("/remap", { rules: rules }).then(function () { tellRepaired(home, freed); }).catch(function () {});
        }, function () {});
    }
    function tellRepaired(home, freed) {
        if (!APL.alert) return;
        var keys = freed.join(", "), many = freed.length > 1, message;
        if (home && freed.length) message = many
            ? APL.t("Home now opens APL Launcher, and {keys} are back to Samsung. Run APL Launcher Setup again to get the overlay back.", { keys: keys })
            : APL.t("Home now opens APL Launcher, and {keys} is back to Samsung. Run APL Launcher Setup again to get the overlay back.", { keys: keys });
        else if (home) message = APL.t("Home now opens APL Launcher. Run APL Launcher Setup again to get the overlay back.");
        else message = many
            ? APL.t("{keys} are back to Samsung. Run APL Launcher Setup again to get the overlay back.", { keys: keys })
            : APL.t("{keys} is back to Samsung. Run APL Launcher Setup again to get the overlay back.", { keys: keys });
        APL.alert({ title: APL.t("APL Overlay is not installed"), message: message, buttons: [{ label: APL.t("OK") }] });
    }

    /* Settings › Remote and Devices › Set Up the Remote Buttons: the Vetro rules APL Launcher Setup makes,
       from the screen itself. Installed from a phone with Apps2Samsung, there is no Setup, and Vetro's own
       Remapper does not list APL Overlay (an app without an icon). Home and ⏯ go to the overlay (Home to the
       launcher without it); Samsung TV Plus and Prime Video too, as Setup does, when AquaPlay and TizenBrew
       are installed and no rule uses those buttons yet. Other rules stay as they are. Then: is Vetro
       intercepting the remote at all? That switch needs the remote to be picked, so it stays in Vetro. */
    var EXTRA_KEYS = [["560", "AquaPlay02.AquaPlay"], ["221", "xvvl3S1bvH.TizenBrewStandalone"]];
    var MULTI_VIEW = "497";          // Multi View opens the Control Center (overlay/RemoteKeys.cs); not 28, which is OK
    var REMAP_FILE = "/opt/usr/home/owner/share/vetro-remap.json";     // where Vetro keeps its rules and the remote it intercepts
    // Does Vetro take the remote's keys at all? null: not known
    function intercepting() {
        return sys.exec("cat " + REMAP_FILE).then(function (r) {
            var store = {};
            try { store = JSON.parse(r.output || "{}"); } catch (e) {}
            return !!(store.input && store.input.enabled === true && store.input.device);
        }, function () { return null; });
    }
    function interceptionHelp() {
        var ip = (sys.network().ip || "").replace(/^\u2014$/, "");
        return APL.t("One step left, in Vetro: on a phone or a computer, open {url}, then Remapper. Choose your remote (Smart Control when it is paired over Bluetooth, rc device by infrared) and turn on Remote interception.",
            { url: "http://" + (ip || APL.t("the screen's address")) + ":" + sys.vetroPort() });
    }
    function setUpButtons() {
        if (sys.PREVIEW) return Promise.resolve({ preview: true });
        var target = installed ? OVERLAY : LAUNCHER;
        return Promise.all([sys.vetroGet("/remap"), APL.isInstalled(EXTRA_KEYS[0][1]), APL.isInstalled(EXTRA_KEYS[1][1])]).then(function (got) {
            var rules = (got[0] && got[0].rules) || [], changed = [], ids = {};
            rules.forEach(function (r) { ids[r.id] = true; });
            function ruleFor(code) {
                for (var i = 0; i < rules.length; i++) {
                    var t = rules[i].trigger;
                    if (t && t.type === "physical" && String(t.value) === code) return rules[i];
                }
                return null;
            }
            function point(code, always) {
                if (!always && APL.buttons.isOriginal(code)) return;          // (2.0) given back to its own function on purpose
                var rule = ruleFor(code), launch = [{ type: "launch", appId: target }];
                if (rule) {
                    var a = rule.actions || [];
                    if (!always || (rule.enabled !== false && a.length === 1 && a[0].type === "launch" && a[0].appId === target)) return;
                    rule.enabled = true;
                    rule.actions = launch;
                } else {
                    var id = "physical_" + code;
                    if (ids[id]) id += "_apl";
                    rules.push({ id: id, enabled: true, trigger: { type: "physical", value: code }, actions: launch });
                }
                changed.push(code);
            }
            point("63", true);
            if (installed) {
                point("244", true);
                point(MULTI_VIEW, false);       // the remotes that have it (#47); a rule already on it stays
                if (got[1]) point(EXTRA_KEYS[0][0], false);
                if (got[2]) point(EXTRA_KEYS[1][0], false);
                APL.buttons.wanted().forEach(function (code) { point(code, false); });       // (2.0) the ones chosen in Remote Buttons
            }
            var saved = changed.length ? sys.vetroPost("/remap", { rules: rules }).then(function (r) {
                if (!r || r.sent || !r.ok) throw new Error(APL.t("Vetro did not save the buttons"));
            }) : Promise.resolve();
            return saved.then(function () {
                /* After Give Home Back: what it turned off comes back with the buttons, as its message says */
                var gave = sys.pref("gaveHome");
                if (gave) {
                    sys.setPref("gaveHome", null);
                    sys.setPref("homeReturn", gave.homeReturn !== false);     // its listener tells APL Overlay
                    if (gave.homeApp) sys.native.set("homeApp", 1).then(null, function () {});
                }
                return intercepting();
            }).then(function (intercepting) {
                return { changed: changed, target: target, intercepting: intercepting };
            });
        });
    }
    /* Settings › Remote and Devices › Give Home Back to Samsung (asked on Reddit): what Restore in APL Launcher
       Setup does first, from the screen. The Vetro rules that open APL Launcher or APL Overlay go (Home, ⏯, Multi
       View…; the other rules stay), Start on APL Launcher goes off and Return to the Launcher too, so the screen
       starts and goes home the Samsung way again. The launcher stays installed, in Samsung's Apps, and Set Up the
       Remote Buttons brings it all back. Vetro keeps the remote: a key with no rule reaches the screen as before. */
    function giveHomeBack() {
        if (sys.PREVIEW) return Promise.resolve({ removed: 0 });
        return sys.vetroGet("/remap").then(function (r) {
            var rules = (r && r.rules) || [];
            var keep = rules.filter(function (rule) {
                return !(rule.actions || []).some(function (a) {
                    return a.type === "launch" && (a.appId === LAUNCHER || OVERLAY_IDS.indexOf(a.appId) !== -1);
                });
            });
            var removed = rules.length - keep.length;
            var saved = removed ? sys.vetroPost("/remap", { rules: keep }).then(function (x) {
                if (!x || x.sent || !x.ok) throw new Error(APL.t("Vetro did not save the buttons"));
            }) : Promise.resolve();
            return saved.then(function () {
                var wasReturning = !!sys.pref("homeReturn");
                sys.setPref("homeReturn", false);
                send();                                     // APL Overlay stops bringing the launcher back
                return sys.native.get("homeApp").then(function (on) {
                    // Remembered, so Set Up the Remote Buttons can bring back what was on (setUpButtons)
                    sys.setPref("gaveHome", { homeApp: on === 1, homeReturn: wasReturning });
                    return on === 1 ? sys.native.set("homeApp", 0) : 0;
                }, function () { sys.setPref("gaveHome", { homeApp: false, homeReturn: wasReturning }); return 0; });
            }).then(function () { return { removed: removed }; });
        });
    }
    function giveHomeBackNow() {
        APL.alert({
            title: APL.t("Give Home Back to Samsung?"),
            message: APL.t("Home and the other buttons open Samsung's own screens again, and the screen starts as before. APL Launcher stays in Samsung's Apps. Set Up the Remote Buttons brings it all back."),
            focus: 0,
            buttons: [{ label: APL.t("Cancel") }, { label: APL.t("Give It Back"), destructive: true, run: function () {
                APL.toast(APL.t("Giving Home back to Samsung…"), true);
                giveHomeBack().then(function (r) {
                    APL.alert({ title: APL.t("Home Is Samsung's Again"),
                                message: APL.t("{n} Vetro rule(s) removed. To come back, open APL Launcher from Samsung's Apps, then Settings › Remote and Devices › Set Up the Remote Buttons.", { n: r.removed }),
                                buttons: [{ label: APL.t("OK") }] });
                }, function (e) {
                    APL.alert({ title: APL.t("Remote Buttons"), message: (e && e.message) || APL.t("Vetro is not responding"), buttons: [{ label: APL.t("OK") }] });
                });
            } }]
        });
    }

    function setUpButtonsNow() {
        APL.toast(APL.t("Setting up the buttons in Vetro…"), true);
        setUpButtons().then(function (r) {
            if (r.preview) { APL.toast(APL.t("Preview: the buttons are set on the screen"), true); return; }
            var done = r.target === LAUNCHER ? APL.t("Home opens APL Launcher.")
                : APL.t("Home and ⏯ open APL Overlay: hold Home for the Control Center, press it twice for the open apps.");
            var lines = [r.changed.length ? done : APL.t("The buttons were already set up.") + " " + done];
            if (r.intercepting === false) lines.push(interceptionHelp());
            APL.alert({ title: APL.t("Remote Buttons"), message: lines.join("\n\n"), buttons: [{ label: APL.t("OK") }] });
        }, function (e) {
            APL.alert({ title: APL.t("Remote Buttons"), message: (e && e.message) || APL.t("Vetro is not responding"), buttons: [{ label: APL.t("OK") }] });
        });
    }

    function start() {
        if (sys.PREVIEW) return;
        Promise.all(OVERLAY_IDS.map(function (id) { return APL.isInstalled(id); })).then(function (found) {
            var i = found.indexOf(true);
            installed = i !== -1;
            if (installed) OVERLAY = OVERLAY_IDS[i];
            if (installed) send(); else checkHomeRule();
            heard();
            if (installed && APL.screenTime) APL.screenTime.check();         // its limits, now that there is somebody to count
            if (installed && APL.phoneMusic) APL.phoneMusic.overlayReady();
            if (installed && APL.quietHours) sendQuiet(APL.quietHours.overlayExtra());
        });
    }

    sys.onPref("homeReturn", send);
    sys.onPref("alexaBridge", send);
    sys.onPref("appNames", function () { setTimeout(send, 500); });      // (2.0) an app renamed: the name the Echo knows it by, once applied
    sys.onPref("idleClose", send);
    sys.onPref("keepApltv", send);
    sys.onPref("gameInputs", send);
    sys.onPref("pauseKey", send);
    sys.onPref("apltvHome", send);
    sys.onPref("startApp", send);
    sys.onPref("whoWatching", send);
    ["remoteButtons", "sourceNames", "sourceDevices", "sourcePorts"].forEach(function (k) { sys.onPref(k, send); });      // (2.0)

    APL.overlay = {
        start: start,
        setTheme: function (isLight) {
            if (isLight === light) return;
            light = isLight;
            send();
        },
        refresh: send,
        openSamsungHome: openSamsungHome,
        ask: ask, can: can, intercepting: intercepting, interceptionHelp: interceptionHelp, id: function () { return OVERLAY; },      // (2.0)
        setUpButtons: setUpButtonsNow,
        giveHomeBack: giveHomeBackNow,
        isInstalled: function () { return installed; },
        screenTime: screenTime,
        quiet: sendQuiet, data: dataFile                                 // (2.1) quiethours.js
    };
})(window);
