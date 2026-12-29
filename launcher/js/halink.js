/* ============================================================
   halink.js: one short talk with Home Assistant, where each order gets its answer (2.1).

   ha.js draws the Home app and sends its orders without waiting for a word back. A scene (scenes.js) has to know
   whether the lamp answered, and how it was before; the lights that follow the Home Screen (scenelights.js) have to
   know when a person took one over. Home Assistant's own WebSocket API, with the address and the token of the Home app
   (ha.js access()): nothing else is asked, nothing is kept.

     APL.haLink(ms, lost)  a promise of { call(message, ms): a promise of its result, states(ids, ms, changed): a promise
                           of { id: { s, a, c } }, then changed(id, state) as they change, close(), alive() }
                           lost(): the link closed by itself
   Every wait has an end. An error has a sentence for the person.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, LONG = 8e6;

    function said(k) { return new Error(k === "token" ? APL.t("Home Assistant refused that token.") : k === "none" ? APL.t("Home Assistant is not set up") : APL.t("Home Assistant did not answer.")); }
    function within(p, ms, error) {
        return new Promise(function (ok, no) {
            var t = setTimeout(function () { no(error); }, ms);
            p.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); no(e); });
        });
    }
    APL.within = within;

    APL.haLink = function (ms, lost) {
        var a = global.CleanFrameHA && global.CleanFrameHA.access ? global.CleanFrameHA.access() : null;
        if (!a || !global.WebSocket) return Promise.reject(said("none"));
        var ws, seq = 0, waits = {}, watch = {}, open = false, ended = false;
        function send(m) { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }
        function close() { ended = true; open = false; try { ws.close(); } catch (e) {} }
        function call(m, wait) {
            if (!open) return Promise.reject(said());
            var id = m.id = ++seq;
            var p = new Promise(function (ok, no) { waits[id] = function (good, r) { if (good) ok(r); else no(new Error(r && r.message ? String(r.message).slice(0, 160) : said().message)); }; });
            send(m);
            return within(p, wait || 4000, said());
        }
        /* The compact form of Home Assistant 2022.4 and later: s the state, a its attributes, c the context of the change */
        function merge(id, x, into) {
            var o = into[id] || (into[id] = { s: "", a: {}, c: "" }), k;
            if (typeof x.s === "string") o.s = x.s;
            if (x.c) o.c = typeof x.c === "string" ? x.c : String(x.c.id || "");
            if (x.a && typeof x.a === "object") for (k in x.a) if (Object.prototype.hasOwnProperty.call(x.a, k)) o.a[k] = x.a[k];
            return o;
        }
        function states(ids, wait, changed) {
            var all = {}, first, p = new Promise(function (ok) { first = ok; }), told = false;
            var asked = call({ type: "subscribe_entities", entity_ids: ids }, wait);
            watch[seq] = function (ev) {
                var k, d;
                for (k in ev.a || {}) if (ids.indexOf(k) !== -1) { merge(k, ev.a[k] || {}, all); if (told && changed) changed(k, all[k]); }
                for (k in ev.c || {}) if (ids.indexOf(k) !== -1) {
                    d = ev.c[k] || {};
                    if (d["+"]) merge(k, d["+"], all);
                    if (d["-"] && Array.isArray(d["-"].a)) d["-"].a.forEach(function (n) { delete all[k].a[n]; });
                    if (told && changed) changed(k, all[k]);
                }
                if (!told) { told = true; first(JSON.parse(JSON.stringify(all))); }        // how it was: all goes on changing
            };
            return asked.then(function () { return within(p, wait || 4000, said()); });
        }
        var link = { call: call, states: states, close: close, alive: function () { return open; } };
        var ready = new Promise(function (ok, no) {
            try { ws = new global.WebSocket(a.url.replace(/^http/i, "ws") + "/api/websocket"); } catch (e) { no(said("none")); return; }
            ws.onmessage = function (e) {
                if (typeof e.data !== "string" || e.data.length > LONG) return;
                var m;
                try { m = JSON.parse(e.data); } catch (x) { return; }
                (Array.isArray(m) ? m : [m]).forEach(function (m) {
                    if (!m || typeof m !== "object") return;
                    if (m.type === "auth_required") send({ type: "auth", access_token: a.token });
                    else if (m.type === "auth_invalid") { no(said("token")); close(); }
                    else if (m.type === "auth_ok") { open = true; ok(link); }
                    else if (m.type === "event" && m.event && watch[m.id]) watch[m.id](m.event);
                    else if (m.type === "result" && waits[m.id]) { var f = waits[m.id]; delete waits[m.id]; f(m.success === true, m.success === true ? m.result : m.error); }
                });
            };
            ws.onerror = function () {};
            ws.onclose = function () { var was = open; open = false; no(said()); if (was && !ended && lost) lost(); };
        });
        return within(ready, ms || 5000, said()).then(null, function (e) { close(); throw e; });
    };
})(window);
