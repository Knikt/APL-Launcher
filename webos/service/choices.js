/* ============================================================
   choices.js: (2.0) what the Guide button does and what shows when the TV turns on, read and checked. Rooted TV.
   No luna and no file here: index.js does what these say, tools can test them.

   Guide: "controlcenter" (as before 2.0), another page of the launcher, "none", "screenoff", "sleeptimer",
   "app:<id>" (an input is an app on webOS, com.webos.app.hdmi1) or "open:<id>" (one of the launcher's own tiles).
   At power-on: "launcher", "last" (the last app or input used) or "app:<id>".
   ============================================================ */
"use strict";

var ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
var PAGES = /^(switcher|sources|search|screensaver)$/, OTHERS = /^(controlcenter|launcher|none|screenoff|sleeptimer)$/;
var STEPS = [15, 30, 60, 90, 120];

function idOf(value, prefix) {
    var v = String(value || "");
    if (v.indexOf(prefix) !== 0) return "";
    v = v.slice(prefix.length);
    return ID.test(v) ? v : "";
}
/* The action asked, or the one from before 2.0 for anything not known */
exports.guide = function (value) {
    var v = String(value || "");
    return PAGES.test(v) || OTHERS.test(v) || idOf(v, "app:") || idOf(v, "open:") ? v : "controlcenter";
};
/* What the launcher is opened with for it: null when the launcher has nothing to do */
exports.launcherParams = function (action) {
    if (action === "launcher") return {};
    if (PAGES.test(action) || idOf(action, "open:")) return { apl_action: action };
    return null;
};
exports.appOf = function (value) { return idOf(value, "app:"); };

exports.start = function (value) {
    var v = String(value || "");
    if (v === "apltv") return "app:com.knikt.apltv";
    return v === "last" || idOf(v, "app:") ? v : "launcher";
};
/* The app to open over the launcher at power-on ("" for none). last: the last app used. */
exports.startTarget = function (value, last, launcher) {
    var v = exports.start(value), id = v === "last" ? (ID.test(String(last || "")) ? String(last) : "") : idOf(v, "app:");
    return id === launcher ? "" : id;
};
/* Sleep Timer from a button: the next step above the minutes left, then off */
exports.nextTimer = function (minutesLeft) {
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i] > minutesLeft + 1) return STEPS[i];
    return 0;
};
