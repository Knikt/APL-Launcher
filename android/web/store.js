/* ============================================================
   store.js: what the package of a store does its own way (Google Play).

   In that package only, loaded right before android.js, which calls APL_PLAY() with a few of its own tools
   (tools/make-android.py --store play, tools/store_play.py). The package of GitHub never has this file.

     - the Home button: a page that says what the service does and asks for a yes, then Android's
       Accessibility settings (HomeKeyService.kt). Never on by itself, never asked in a hurry: three times at
       most, and again from Settings;
     - the two other things Android asks for (the Play Next row, a page over another app): said first, here;
     - Settings without what a store does not take: other apps closed, the remote's other buttons, the
       Aerial videos, prices and addresses to pay;
     - Living Sky as the screen saver.
   ES5, like the rest of the launcher.
   ============================================================ */
(function (global) {
    "use strict";

    global.APL_PLAY = function (kit) {
        var B = kit.B, APL = global.APL, sys = APL.sys, T = APL.t, fresh = kit.fresh, toast = kit.toast, wait = "";

        function ask(what) { return !!(B.variant && B.variant(what)); }
        function homeWorks(i) { return !!(i.defaultHome || (i.accessibility && sys.pref("catchHome"))); }
        function busy() {
            return document.hidden || !!wait || (APL.settings && APL.settings.isOpen()) || (APL.alert && APL.alert.isOpen && APL.alert.isOpen()) ||
                   (APL.pin && APL.pin.busy()) || (APL.screensaver && APL.screensaver.isActive && APL.screensaver.isActive());
        }
        function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

        /* Samsung's services (js/services.js) are not in the package: Settings asks for their list */
        if (!APL.services) APL.services = { groups: [] };
        if (sys.setDefault) sys.setDefault("screensaverStyle", "sky");
        /* All ages: Family Friendly is always on (Settings has no switch for it), whatever comes from another TV */
        var plain = sys.pref;
        sys.pref = function (k) { return k === "shelfFamily" ? true : plain.apply(sys, arguments); };
        // Settings copied from another screen can still name the Aerial videos
        if (sys.pref("screensaverStyle") === "aerial") sys.setPref("screensaverStyle", "sky");
        if (sys.pref("shelfWall") === "aerial") sys.setPref("shelfWall", "sky");
        if (APL.wallpapers && APL.wallpapers.list) (function () {
            var all = APL.wallpapers.list;
            APL.wallpapers.list = function () { return all().filter(function (w) { return w.id !== "aerial"; }); };
        })();
        /* The App Switcher: no app closes another one here. ▲ takes it off the list. */
        sys.closeApps = function (ids) { ids.forEach(function (id) { ask("forget:" + id); }); return Promise.resolve(); };

        /* ---------- the Home button ----------
           Google Play: before Android's own page, and apart from everything else, the app says which data the service gets
           and what is done with it, and waits for a yes. Back, Home or "Not Now" is a no. */
        function here(text) { return fresh().googleTv ? text.replace("Android TV", "Google TV") : text; }        // the name of the page of Settings (menu)
        function needsService() { return here(T("Turn on the Home Button service first (Settings › Android TV).")); }
        function homePage(done) {
            var i = fresh(), on = ask("service"), box = el("div", "store"), kept = !i.defaultHome && (i.homeBlocked || i.chosenHome);
            [kept ? T("This device keeps the Home button for its own home screen. APL Launcher can answer it instead, with Android's Accessibility service.")
                  : T("With Android's Accessibility service, APL Launcher can answer the remote's Home button in any app, and turn the device off when you ask for it."),
             T("The service receives the buttons you press on the remote. It acts on the Home button only: press it for APL Launcher, hold it for the Control Center. The other buttons go on to your apps, untouched. Sleep and the Sleep Timer use the service too, to turn the device off."),
             T("It cannot read what is on the screen, and it does not read what you type. The buttons you press are not kept, not sent and not shared with anyone.")]
                .concat(on ? [] : [here(T("If you agree, Android's Accessibility settings open: choose “APL Launcher Home button” and turn it on. Android warns there, as for any service of this kind, that it could collect what you type: this one does not. You can turn it off again there, or in Settings › Android TV."))])
                .forEach(function (t, n) { box.appendChild(el("p", "store__text" + (n === 3 ? " store__text--next" : ""), t)); });
            APL.pin.sheet({
                title: kept ? T("Let the Home Button Open APL Launcher?") : T("Use the Home Button Service?"), node: box,
                buttons: [{ label: T("Agree"), run: function () {
                              ask("agree");
                              if (on) { fresh(); toast(T("All set: Home now opens APL Launcher."), true); if (done) done(); return; }
                              wait = "service";
                              B.openSettings("accessibility");
                          } },
                          { label: T("Not Now"), run: function () { if (done) done(); } }],
                cancel: function () { if (done) done(); }
            });
            box.parentNode.classList.add("is-store");
        }
        function turnOff(done) {
            APL.alert({ title: T("Turn Off the Home Button Service?"),
                message: T("Home opens the device's own home screen again. Sleep, the Sleep Timer and the Control Center over apps stop working."),
                buttons: [{ label: T("Turn Off"), run: function () { ask("off"); setTimeout(function () { fresh(); if (done) done(); }, 600); } }, { label: T("Cancel") }] });
        }

        /* The standard way first: Android's own question about the Home app. Where the device's launcher keeps Home whatever
           the answer (Android TV 12 and later, Google TV: homeBlocked), that question changes nothing: only the service does. */
        function askHome() {
            APL.alert({ title: T("Make APL Launcher Your Home Screen?"),
                message: T("So that the remote's Home button and the device's start-up open APL Launcher. Android then asks which app to use: choose APL Launcher, then Set as default."),
                buttons: [{ label: T("Continue"), run: function () {
                              var r = B.requestHome();
                              if (r === "role" || r === "settings") wait = "home";
                              else if (!homeWorks(fresh())) homePage();
                          } }, { label: T("Not Now") }] });
        }
        function back() {
            var w = wait;
            wait = "";
            if (homeWorks(fresh())) { if (w) toast(T("All set: Home now opens APL Launcher."), true); return; }
            if (w === "home") setTimeout(function () { homePage(); }, 400);
            else if (w === "service") toast(T("Not yet: in Android's Accessibility settings, choose “APL Launcher Home button” and turn it on."));
        }
        function first() {
            var i = fresh(), n = sys.pref("androidSetupAsked") || 0;
            if (busy()) return;
            // Turned on in Android's settings without this page having been seen: it does nothing until a yes
            if (!i.accessibility && ask("service")) { homePage(); return; }
            if (homeWorks(i) || n >= 3) return;
            sys.setPref("androidSetupAsked", n + 1);
            if (i.homeBlocked || i.chosenHome) homePage(); else askHome();
        }

        /* ---------- the Play Next row (READ_TV_LISTINGS) ---------- */
        function listingsPage() {
            APL.alert({ title: T("Show What You're Watching?"),
                message: T("Films and episodes you started in your apps can show on the Home Screen, from Android TV's Play Next row. Android asks for the permission to read TV listings. APL Launcher reads them to show them here and keeps them nowhere else. Only a title can be looked up on TMDB, for its logo or its age rating."),
                buttons: [{ label: T("Continue"), run: function () { B.requestWatchNext(); } }, { label: T("Not Now") }] });
        }
        function canAsk() { return !!(B.requestWatchNext && B.watchNextSupported() && !B.watchNextAllowed()); }
        var tries = 0;
        function askListings() {
            if (!canAsk() || !sys.pref("hubShelf") || sys.pref("listingsAsked")) return;
            if (busy()) { if (++tries < 40) setTimeout(askListings, 15000); return; }
            sys.setPref("listingsAsked", true);
            listingsPage();
        }

        /* ---------- over the app in front (SYSTEM_ALERT_WINDOW) ---------- */
        function askOver() {
            APL.alert({ title: T("Show APL Launcher Over Your Apps?"),
                message: T("The Control Center, and the alerts and music you choose to see over apps, are drawn on top of the app in front. Android asks you to allow it: choose APL Launcher in the list. Nothing of the app under it is read."),
                buttons: [{ label: T("Continue"), run: function () { B.openSettings("overlay"); } }, { label: T("Not Now") }] });
        }

        function code(title, message, url) {
            var box = el("div", "aplalert__qr");
            if (APL.qr) box.appendChild(APL.qr.canvas(url, 320));
            box.appendChild(el("div", "aplalert__qrurl", url.replace("https://", "")));
            APL.alert({ title: title, message: message, node: box, buttons: [{ label: T("Close") }] });
        }

        /* ---------- Settings ---------- */
        function onOff(v) { return v ? T("On") : T("Off"); }
        function menu() {
            var i = fresh(), name = kit.homeName(), rows = [
                kit.info(T("Home App"), function () { return fresh().defaultHome ? "APL Launcher" : (name || T("Not set")); }, T("The app the device starts on. Home on the remote opens it too, unless the Home Button service is on."))
            ];
            if (!i.defaultHome && !i.homeBlocked) rows.push(kit.action(T("Make APL Launcher the Home App"), askHome, T("Android asks which app to use: choose APL Launcher."), "grid"));
            rows.push({ type: "info", label: T("Home Button Service"), icon: "remote", get: function () { return onOff(fresh().accessibility); },
                run: function (done) { if (fresh().accessibility) turnOff(done); else homePage(done); },
                desc: T("Home opens APL Launcher and holding Home opens its Control Center, on devices that keep Home for their own launcher. Sleep and the Sleep Timer need it too. OK says exactly what the service does before anything is turned on.") });
            if (i.accessibility && !i.defaultHome) rows.push({ type: "choice", label: T("Home Button"), key: "catchHome", options: [[true, "APL Launcher"], [false, name]],
                desc: T("What Home on the remote opens.") });
            rows.push({ type: "info", label: T("Over Apps"), icon: "sliders", get: function () { return fresh().overlayAllowed ? T("Allowed") : T("Not allowed"); },
                run: function () { if (fresh().overlayAllowed) B.openSettings("overlay"); else askOver(); },
                desc: T("The Control Center over the app in front. Without it, holding Home opens the launcher with its Control Center.") });
            rows.push(kit.action(T("Privacy Policy"), function () { code(T("Privacy Policy"), T("Scan this code with your phone to read it."), "https://aplsuite.com/privacy"); },
                T("What APL Launcher keeps on this device, and what it asks of the internet."), "info"));
            return kit.menu(i.googleTv ? "Google TV" : "Android TV", "display", rows, T("Home app, Home button, Control Center over apps, privacy."));
        }
        function sub(top, path) {
            var it = { children: top };
            for (var i = 0; it && i < path.length; i++) it = it.children ? kit.find(it.children, path[i]) : null;
            return it;
        }
        /* The rows of js/settings-tree.js that this package does not have */
        function tree(top) {
            var home = sub(top, ["Home Screen"]), remote = sub(top, ["Remote and Devices"]), saver = sub(top, ["Screen Saver"]), users = sub(top, ["Users and Accounts"]),
                online = sub(top, ["Appearance", "Top Shelf", "Online Services"]);
            if (home) home.children = kit.without(home.children, ["Return to the Launcher", "Home in APL TV"]);
            if (remote) remote.children = kit.without(remote.children, ["Remote Buttons", "Home in APL TV", "Play/Pause Button"]);
            // Holding Home needs the service, or APL Launcher as the Home app
            var cc = kit.find(top, "Control Center");
            if (cc && !homeWorks(fresh())) cc.desc = T("Also opens with the play/pause button on the remote.");
            // What these pages hold here
            [["Remote and Devices", T("Your phone's music, and Bluetooth.")], ["Picture", T("Resolution, HDR and Android's picture settings.")], ["Sound", T("Volume, and Android's sound settings.")],
             ["Apps", T("Artwork found online, Home Assistant, installed apps.")], ["General & Privacy", T("Language, clock, start-up, accessibility.")], ["Support", T("Version, about.")]]
                .forEach(function (d) { var it = kit.find(top, d[0]); if (it) it.desc = d[1]; });
            if (online) online.desc = T("The keys are kept on this device. Type them here or on your phone.");
            if (saver) saver.children = kit.without(saver.children, ["Aerial Themes"]);          // the type itself: saverchoice.js
            if (users && APL.account && APL.account.signedIn()) users.children.push(kit.action(T("Delete My Account"), function () {
                code(T("Delete My Account"), T("Scan this code with your phone and sign in: the account and all its data can be deleted there."), "https://aplsuite.com/account");
            }, T("Your APL account and everything kept with it, on the web."), "trash"));
        }

        /* ---------- at start-up, once the launcher is there (android.js) ---------- */
        function start() {
            Object.defineProperty(APL.platform, "ccHint", { configurable: true, get: function () { return homeWorks(fresh()) ? "" : T("Tip: ⏯ opens Control Center"); } });
            // Back on the first app: out, as Android TV asks of an app, until APL Launcher is what Home opens
            APL.platform.leave = function () { return !homeWorks(fresh()) && !!B.openSystemHome(); };
            kit.listen("homeRole", function () { if (wait === "home") back(); });
            // Android's settings say nothing when they close: the launcher showing again is the answer
            document.addEventListener("visibilitychange", function () {
                if (document.hidden) return;
                // Something was allowed, or not any more: Settings, left open, says it
                if (APL.settings.isOpen() && APL.settings.refresh) setTimeout(APL.settings.refresh, 300);
                if (wait) setTimeout(function () { if (wait && !document.hidden) back(); }, 600);
            });
            // Turned on again in Settings: Android asks again if it was refused
            sys.onPref("hubShelf", function (v) { kit.listings(); if (v && canAsk()) listingsPage(); });
        }

        return { needsService: needsService, menu: menu, tree: tree, first: first, askListings: askListings, askOver: askOver, start: start };
    };
})(window);
