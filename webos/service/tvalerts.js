/* ============================================================
   tvalerts.js: APL TV's alerts over the app in front, on LG (2.0).

   The launcher's page (launcher/js/alerts.js) chooses them, words them and shows them while it is on screen. It gives
   this service the ones of the next hours: with another app in front, each one is a notification of the TV when its
   time comes. Never over APL TV itself, which says its own. One timer while there is something to wait for, none
   otherwise. Titles and times only, kept in memory.
   ============================================================ */
"use strict";

var MOST = 8, SETTLE = 4000, HOUR = 3600000;

function str(v, n) { return String(v === undefined || v === null ? "" : v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, n); }

/* o: { toast(text): false if the TV has not allowed it, apltv(done(bool)): is APL TV the app in front?, changed() } */
function create(o) {
    var items = [], left = 0, told = [], ear = false, timer = 0, asking = false;

    function waiting() { var now = Date.now(); return items.filter(function (a) { return a.until > now; }).sort(function (a, b) { return a.at - b.at; }); }
    function next(wait) {
        clearTimeout(timer);
        timer = 0;
        items = waiting();
        if (!ear || left < 1 || !items.length) { o.changed(); return; }
        timer = setTimeout(look, Math.min(Math.max(items[0].at - Date.now(), wait || 0), HOUR));
    }
    function look() {
        var a = waiting()[0];
        if (!a || a.at > Date.now()) { next(); return; }
        if (asking) return;
        asking = true;
        o.apltv(function (front) {
            asking = false;
            if (!ear || items.indexOf(a) < 0) return;                    // the launcher is back, or has another plan
            items.splice(items.indexOf(a), 1);
            if (!front && o.toast(a.title + (a.text ? " \u00b7 " + a.text : "")) !== false) { left--; told.push(a.id); told = told.slice(-20); }
            next(20000);                                                 // one at a time
        });
    }
    return {
        /* p: { left, items: [{ id, at, until, title, text }] }, or null: nothing to say */
        plan: function (p) {
            left = Math.min(+(p && p.left) || 0, 5);
            items = (p && Array.isArray(p.items) ? p.items : []).slice(0, MOST).map(function (a) {
                a = a || {};
                return { id: str(a.id, 120), at: +a.at || 0, until: +a.until || 0, title: str(a.title, 120), text: str(a.text, 160) };
            }).filter(function (a) { return a.id && a.title && a.at > 0; });
            next(SETTLE);
        },
        /* Is another app than the launcher in front? */
        listen: function (yes) { if (ear === yes) return; ear = yes; next(SETTLE); },
        told: function () { return told; },
        busy: function () { return !!timer; }
    };
}
module.exports = { create: create };
