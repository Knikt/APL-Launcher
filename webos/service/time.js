/* ============================================================
   A kids profile's screen time on LG (2.0, launcher/js/screentime.js): the launcher's page sleeps while an app or an
   input is in front, so this service counts for it, and brings it back at the end.

   {action: "arm", id, left, bed, warn, text}  counts for id: seconds left today, seconds until the bedtime (-1: none),
                                               and the line shown "warn" seconds before the end
   {action: "spent", id}                       -> {sec}: seconds seen for id (-1: not known, then "up": seconds since the TV started)
   {action: "off"}                             nobody to count for
   {action: "uptime"}                          -> {sec} since the TV started (whoswatching.js)

   Every 15 seconds the TV is asked which app is in front and whether its screen is on (its remote API, on this TV
   itself). Only an app or an input counts, never the launcher or LG's Home. The seconds are read on a clock that stops
   with the TV's processor and that a new date doesn't move. At the end the launcher opens over the app, and again if another one
   is opened. What was seen is written down every minute, for a TV turned off in the middle.
   ============================================================ */
"use strict";
var fs = require("fs");

/* o: { app, homes: ids that never count, request(uri, payload) -> promise, launch(params), note(text), files: where to
   write, the first that works; keep(on): the service must stay, or may go } */
module.exports = function (o) {
    var STEP = 15, k = null, timer = null, file = null;

    function clock() { return process.hrtime()[0]; }
    function save() {
        k.saved = k.sec;
        var text = JSON.stringify({ id: k.id, sec: Math.round(k.sec) });
        (file ? [file] : o.files).some(function (f) { try { fs.writeFileSync(f, text); file = f; return true; } catch (e) { return false; } });
    }
    function saved(id) {
        for (var i = 0; i < o.files.length; i++) {
            try { var v = JSON.parse(fs.readFileSync(o.files[i], "utf8")); if (v && v.id === id) return v.sec; } catch (e) {}
        }
        return -1;
    }

    /* cb(true) when somebody watches something else than the launcher. The TV doesn't answer: the launcher asked to
       count because something covered it, so it does. */
    function watched(cb) {
        o.request("ssap://com.webos.service.tvpower/power/getPowerState", {}).then(function (r) { return r && r.state; }, function () { return ""; }).then(function (state) {
            if (state && state !== "Active") { cb(false); return; }             // "Active Standby", "Suspend", "Screen Off", the screen saver
            o.request("ssap://com.webos.applicationManager/getForegroundAppInfo", {}).then(function (r) {
                var id = String(r && r.appId || "");
                if (!k) return;
                if (id) k.front = id;
                cb(o.homes.indexOf(k.front) === -1);
            }, function () { cb(true); });
        });
    }
    function rest() {
        return Math.min(k.left < 0 ? Infinity : k.left - k.sec, k.bed < 0 ? Infinity : (k.bedAt - Date.now()) / 1000);
    }
    function plan() {
        clearTimeout(timer);
        timer = setTimeout(tick, Math.max(2, Math.min(STEP, rest())) * 1000);
    }
    function tick() {
        var mine = k;
        watched(function (yes) {
            if (k !== mine) return;
            var now = clock(), step = now - k.at;
            k.at = now;
            // A gap of minutes: this service was asleep with the TV
            if (yes && step < 120) k.sec += step;
            if (yes) {
                var r = rest();
                if (r <= 0) {
                    save();
                    if (now - k.sent > 20) { k.sent = now; o.note("screen time over, " + k.front + " in front: launcher"); o.launch({ apl_action: "timeup" }); }
                } else if (r <= k.warn && !k.warned) {
                    k.warned = true;
                    // Opened with less than that left, the line would come at once: the launcher knows
                    if (r > k.warn - 2 * STEP && k.text) o.request("ssap://system.notifications/createToast", { message: k.text }).then(null, function () {});
                }
                if (k.sec - k.saved >= 60) save();
            }
            plan();
        });
    }
    function off() { clearTimeout(timer); timer = null; k = null; o.keep(false); }

    return {
        busy: function () { return !!k; },
        handle: function (p, answer) {
            if (p.action === "arm") {
                k = { id: String(p.id), left: +p.left, bed: +p.bed, warn: +p.warn || 0, text: String(p.text || "").slice(0, 60),
                      bedAt: Date.now() + p.bed * 1000,
                      sec: 0, saved: 0, at: clock(), sent: -1000, front: "", warned: false };
                if (isNaN(k.left) || isNaN(k.bed)) { off(); answer({ returnValue: false, errorText: "left and bed must be numbers" }); return; }
                o.keep(true);
                save();
                plan();
                answer({ returnValue: true });
            } else if (p.action === "spent") {
                var sec = k && k.id === String(p.id) ? Math.round(k.sec + (rest() > 0 ? Math.min(STEP, clock() - k.at) : 0)) : saved(String(p.id));
                off();
                answer({ returnValue: true, sec: sec, up: o.uptime() });
            } else if (p.action === "uptime") {
                answer({ returnValue: true, sec: o.uptime() });
            } else {
                off();
                answer({ returnValue: true });
            }
        }
    };
};
