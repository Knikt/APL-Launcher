/* ============================================================
   homesync.js: One Home Screen, the same one on every TV (2.1, Supporter).

   On an Apple TV it is Settings > Users and Accounts > One Home Screen. Here too, under APL Account: the order of
   the apps, the folders, the names, the icons, the style and the choices that make sense elsewhere follow the
   account from one TV to the next.

   What leaves the screen is one text, encrypted here with a key made from the account's data key: the server keeps
   it and can't read it. Two addresses of APL TV's account server, with the answers of its /v1/sync
   (docs/development.md, One Home Screen):
     GET /v1/home                 { version, data, updated }, version 0 and data null when there is nothing yet
     PUT /v1/home { base, data }  { version }, or 409 when another TV wrote since version "base"
   A server that has no such address answers 404: nothing of this is shown then.

   Who changed last? Never told by the TVs' clocks, some are wrong by hours. The server's version counts the changes:
   a TV can only write over the version it has read, so a change made on two TVs at once always reaches the second
   one, which puts the two together (merge() below), group by group and app by app. Only when both changed the very
   same thing does the last one to arrive win, and the other is kept with the states one can go back to.

   ES5: the screens' browsers are old.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, P = sys.profiles, A = APL.account, T = APL.t;
    if (!A) return;

    /* ================= what follows from one TV to the other, and what stays =================
       THE list: a setting that is not in it stays on its screen. To make one follow, add its name to a line (each: the
       settings of a profile, system.js PROFILE_KEYS; the others are the whole screen's). A value is checked by can()
       before it is used here, and never leaves when it is made of what is on this screen (ours()). */
    var FOLLOWS = [
        // the Home Screen itself. Apps go by what they are (Netflix), not by their number on one make of TV: keyOf()
        { id: "order", each: true, keys: ["appOrder"] },
        { id: "folders", each: true, keys: ["folders"] },
        { id: "hidden", each: true, keys: ["hiddenApps"] },
        { id: "names", keys: ["appNames"] },
        { id: "icons", keys: ["appIcons"] },
        // how it looks
        { id: "style", keys: ["style", "myStyles", "styleDaily", "shelfArt", "shelfWall", "wallChange"] },
        { id: "grid", keys: ["appsPerRow", "continueStyle"] },
        // how this person reads a screen, whichever it is
        { id: "person", each: true, keys: ["appearance", "clock24", "reduceMotion", "showHint"] },
        // what this person wants to find on it
        { id: "shelf", each: true, keys: ["hubShelf", "liveShelf", "shelfFamily", "upNext", "tonightTile"] },
        { id: "saver", each: true, keys: ["screensaverStyle", "saverShuffle", "saverNight", "aerialHidden", "standbyFace", "standbyColor",
                                          "museumRoom", "museumEvery", "museumZoom"] },
        { id: "today", each: true, keys: ["todayView", "todayCards", "todayTeams", "todayFeed"] }
    ];
    /* What stays, and why:
         secrets          the account's session, the keys typed, the tokens and addresses of the home's servers (Home Assistant,
                          Jellyfin, Immich), the remote's pairing: each screen is given its own, by hand
         rules            PINs, locked apps, kids ages, limits, bedtimes and the time used, Search Hidden Apps, Who's Watching: a rule
                          is made in front of the TV it is for. What a child does elsewhere must not loosen it (see layHome)
         pictures         photos, one's own icons and wallpapers, the Family Album, My Video, My Films: files of this screen
         history          the apps opened, My Subscriptions, what Tonight showed, what was taken out of Up Next: the server would hold somebody's evenings
         the screen's own picture, sound, network, performance (glass, motion of the background, unused apps), how long a still
                          picture may stay (screensaverDelay, screensaverClockMove: an OLED TV and a monitor differ), inputs and their
                          names, the scenes, Quiet Hours, the remote's buttons, start-up, Samsung's and LG's services, updates, the language, the town of the
                          weather, Do Not Disturb, the sleep timer, Home Assistant's accessories, APL TV's channels */

    var LIVE = true;                  // the server has /v1/home since December 29, 2026: the row shows signed out too, before anything is asked
    var FORMAT = 1, KEEP = "apl.home.sync", AT = "apl.home.at", UNDO = "apl.home.undo", THERE = "apl.home.there";
    var MAX = 96 * 1024;              // of text before it is encrypted. A full Home Screen of four people is 15 to 25 KB
    var AFTER = 6000, FIRST = 14000, WAKE = 5 * 60000, DAY = 86400000, HOUR = 3600000, TRIES = [5000, 20000, 60000, 180000];
    var S = global.crypto && global.crypto.subtle;
    var FOUR = ["shelfArt", "shelfWall", "wallChange", "screensaverStyle"];      // what a style changes (styles.js), kept for the way back

    function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
    function isMap(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
    function copy(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
    /* The same text for the same thing, whatever the order its names were written in */
    function canon(v) {
        if (Array.isArray(v)) return "[" + v.map(canon).join() + "]";
        if (isMap(v)) return "{" + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join() + "}";
        return v === undefined ? "" : JSON.stringify(v);
    }
    function same(a, b) { return canon(a) === canon(b); }
    function text(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim().slice(0, n) : ""; }
    function rand() { var a = new Uint8Array(6), s = "", i; global.crypto.getRandomValues(a); for (i = 0; i < 6; i++) s += ("0" + a[i].toString(16)).slice(-2); return s; }
    function read(k) { try { return JSON.parse(global.localStorage.getItem(k) || "null"); } catch (e) { return null; } }
    function age(p) { return p && +p.kid > 0 ? +p.kid : 0; }

    /* st: on, id (this TV's number), name, acct (whose), ver and doc (the last state agreed with the server), who (this screen's
       profiles, there), and what could not be used here: alias, stay, held, out, apart */
    var st = read(KEEP), lastAt = +read(AT) || 0, there = read(THERE) || {}, bad = "", failed = false;
    if (!isMap(st)) st = {};
    if (!st.id && global.crypto && global.crypto.getRandomValues) st.id = rand();
    function keep() { sys.save(KEEP, st); }
    function agreed() { lastAt = Date.now(); failed = false; bad = ""; sys.save(AT, lastAt); }
    function active() { return !!st.on && A.signedIn() && A.supporter() && !!st.acct && st.acct === tag; }

    /* ================= an app, on any make of TV ================= */
    function plain(s) {
        s = String(s || "").toLowerCase();
        if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return s.replace(/[\s!-\/:-@\[-`{-~\u00a0-\u00bf\u2000-\u206f\u2122]+/g, "").slice(0, 60);
    }
    /* null: a tile that only means something here (an input, a channel of APL TV, a scene: its lights and picture mode) */
    function keyOf(a, idx) {
        var id = String(a.id), n = plain(a.realName || a.name);
        if (/^apl\.(source|tv|scene)\./.test(id)) return null;
        if (has(idx, id)) return idx[id];
        if (n === "tizentube") return "apl:tizentube";                    // the tile, or its own app in the tile's place
        if (/^apl\./.test(id)) return "apl:" + id.slice(4);
        if (n === "apltv") return "apl:tv";
        if (/^web\./.test(id)) return "id:" + id;
        if (a.key) return "svc:" + a.key;                                // js/catalog.js: Netflix is Netflix
        return n.length > 1 ? "n:" + n : "id:" + id;
    }
    /* This screen's apps. known: { key: [ids] } as seen by all the TVs, so that the same app under two languages is one */
    function appMap(known, list) {
        var m = { key: {}, id: {}, list: [] }, idx = {}, k;
        for (k in known) if (has(known, k)) known[k].forEach(function (id) { if (!has(idx, id)) idx[id] = k; });
        (list || (APL.allApps && APL.allApps()) || []).forEach(function (a) {
            if (!a || !a.id || a.folder || has(m.key, a.id)) return;
            var key = keyOf(a, idx);
            if (key && has(m.id, key)) key = "id:" + a.id;                 // two apps of one name: the second goes by its number
            m.key[a.id] = key; m.list.push(a.id);
            if (key) m.id[key] = a.id;
        });
        return m;
    }
    /* main's order, with those of other that it lacks, each one after the one it followed there */
    function weave(main, other, may) {
        var out = main.slice(), at = -1;
        (other || []).forEach(function (x) {
            var i = out.indexOf(x);
            if (i !== -1) { at = i; return; }
            if (may && !may(x)) return;
            out.splice(++at, 0, x);
        });
        return out;
    }

    /* ================= this screen's settings, and the same without this screen ================= */
    function people() { return P.list().slice(0, 12); }
    /* { "": { the screen's }, p1: { a profile's } }, only what follows */
    function readAll() {
        var raw = {};
        function from(id, each) {
            var all = sys.peek(id), o = raw[id] = {};
            FOLLOWS.forEach(function (f) { if (!!f.each === each) f.keys.forEach(function (k) { o[k] = copy(all[k]); }); });
        }
        from("", false);
        people().forEach(function (p) { from(p.id, true); });
        return raw;
    }
    /* A Home Screen nobody arranged follows the alphabet, and moves with each app installed: it counts as arranged like
       that from now on, else every new app would look like a change made by somebody. */
    function unfold(raw, m) {
        people().forEach(function (p) {
            var r = raw[p.id];
            if (r && !(r.appOrder || []).length && m.list.length) r.appOrder = m.list.concat((r.folders || []).map(function (f) { return "folder." + f.id; }));
        });
        return raw;
    }

    function ours(k, v) {
        if (k === "style") return !!v && (ours("shelfWall", v.wall) || ours("screensaverStyle", v.saver));
        if (k === "shelfWall") return /^(user:|photos$|album$|video$|posters$)/.test(v || "");
        if (k === "screensaverStyle") return v === "photos" || v === "album";
        return k === "todayFeed" && v === "own";
    }
    /* Can this value be used here? It comes from another TV, maybe with a newer launcher. */
    function can(k, v, kid) {
        var d = sys.defaultOf(k), t = canon(v);
        if (v === undefined || t.length > 6000) return false;
        if (d !== null && d !== undefined && (typeof v !== typeof d || Array.isArray(v) !== Array.isArray(d) || v === null)) return false;
        if ((d === null || d === undefined) && v !== null && typeof v !== "object") return false;
        switch (k) {
            case "shelfFamily": return !(kid && v === false);             // a child's Top Shelf is never opened up from another room
            case "appsPerRow": return v === 5 || v === 6 || v === 7;
            case "appearance": return /^(dark|light|auto)$/.test(v);
            case "todayFeed": return !v || /^https?:\/\/[^\s'"<>]{3,500}$/i.test(v);
            case "screensaverStyle": return v === "aerial" ? !global.APL_STORE : /^(sky|art|clock|dark|today|shuffle|standby|museum)$/.test(v);
            case "shelfWall":
                return (!!APL.waves && APL.waves.has(v)) || (!!APL.wallpapers && APL.wallpapers.list().some(function (w) { return w.id === v; }));
            case "style": return v === null || (isMap(v) && typeof v.id === "string");
            default: return true;
        }
    }
    function bare(k, v) { var o; if (k !== "style" || !isMap(v)) return v; o = copy(v); delete o.before; return o; }

    /* ---------- from this screen ----------
       was: the last state agreed. What this screen lacks is taken from it, in its place: an app not installed here keeps its
       own for the day it is, and a value this screen could not use is not a change made here. */
    function takeHome(r, was, m, n) {
        var hidden = {}, folders = {}, stay = {}, k, order, placed = {};
        /* Not here, or installed a moment ago (each app this screen has seen is in the saved order): the others' word holds */
        function lacks(x) { return !has(m.id, x) || !has(placed, m.id[x]); }
        (r.appOrder || []).forEach(function (id) { placed[id] = 1; });
        (r.hiddenApps || []).forEach(function (id) { var x = m.key[id]; if (x && has(n.stay, x)) stay[x] = 1; });
        for (k in was.hidden) if (has(was.hidden, k) && (lacks(k) || stay[k])) hidden[k] = 1;
        (r.hiddenApps || []).forEach(function (id) { var x = m.key[id]; if (x && !stay[x]) hidden[x] = 1; });
        (r.folders || []).forEach(function (f) {
            if (!f || !Array.isArray(f.apps)) return;
            var b = has(was.folders, f.id) ? was.folders[f.id].a : [];
            folders[f.id] = { n: text(f.name, 40), a: weave(f.apps.map(function (id) { return m.key[id]; }).filter(Boolean), b,
                function (x) { return lacks(x) || stay[x] || has(n.held, x); }) };
        });
        (n.out || []).forEach(function (id) { if (!has(folders, id) && has(was.folders, id)) folders[id] = was.folders[id]; });
        order = (r.appOrder || []).map(function (id) { return /^folder\./.test(id) ? id : m.key[id]; }).filter(function (x, i, l) { return x && l.indexOf(x) === i; });
        order = weave(order, was.order).filter(function (x) { return !/^folder\./.test(x) || has(folders, x.slice(7)); });
        return { order: order, folders: folders, hidden: hidden };
    }
    function takeMap(mine, was, m, photo, placed) {
        var out = {}, k, id;
        for (k in was) if (has(was, k) && (!has(m.id, k) || !has(placed, m.id[k]))) out[k] = was[k];
        for (id in mine) {
            k = has(mine, id) && m.key[id];
            if (!k || typeof mine[id] !== "string") continue;
            if (photo && /^photo:/.test(mine[id])) { if (has(was, k)) out[k] = was[k]; } else out[k] = mine[id];
        }
        return out;
    }
    function takePrefs(r, keys, was, alias) {
        var out = copy(was) || {};                                         // with what a newer launcher put there
        keys.forEach(function (k) {
            var v = bare(k, r[k]), a = alias && alias[k];
            if (a && a[1] === canon(v)) { out[k] = copy(a[0]); return; }       // still what it was when the other TV's could not be used
            if (!ours(k, v) && v !== undefined) out[k] = copy(v);
        });
        return out;
    }
    function homeOf(g, who) { return { order: g["order:" + who] || [], folders: g["folders:" + who] || {}, hidden: g["hidden:" + who] || {} }; }
    function threeOf(r) { return canon([r.appOrder, r.folders, (r.hiddenApps || []).slice().sort()]); }
    function capture(raw, was, m, who) {
        var g = {}, placed = {};
        people().forEach(function (p) { ((raw[p.id] || {}).appOrder || []).forEach(function (id) { placed[id] = 1; }); });
        FOLLOWS.forEach(function (f) {
            if (f.each) {
                people().forEach(function (p) {
                    var w = who[p.id], n = (st.note || {})[p.id] || {}, r = raw[p.id], h, id = f.id + ":" + w;
                    if (!w || !r) return;
                    if (f.id === "folders" || f.id === "hidden") return;
                    if (f.id !== "order") { g[id] = takePrefs(r, f.keys, was[id], n.alias); return; }
                    // the other TV's had no app to show here (settle()), and nothing was changed since
                    h = n.apart && n.apart === threeOf(r) ? homeOf(was, w) : takeHome(r, homeOf(was, w), m, { stay: n.stay || {}, held: n.held || {}, out: n.out });
                    g[id] = h.order; g["folders:" + w] = h.folders; g["hidden:" + w] = h.hidden;
                });
            } else if (f.id === "names" || f.id === "icons") g[f.id] = takeMap(raw[""][f.keys[0]], was[f.id], m, f.id === "icons", placed);
            else g[f.id] = takePrefs(raw[""], f.keys, was[f.id], ((st.note || {})[""] || {}).alias);
        });
        return g;
    }

    /* ---------- to this screen ----------
       whole: chosen in the question of the first time, everything is taken. Else what is only this screen's stays where it is. */
    function layHome(h, r, m, kid, whole) {
        var stay = {}, held = {}, out = [], hid = [], was = r.hiddenApps || [], folders = [], seen, order, shown;
        m.list.forEach(function (id) {
            var k = m.key[id], want = k ? has(h.hidden, k) : was.indexOf(id) !== -1;
            /* A child's profile: what was hidden here stays hidden, whatever was shown again on another TV, where there may be
               no PIN. It is this screen's rule: noted, not sent to the others. */
            if (!want && kid && was.indexOf(id) !== -1) { want = true; stay[k] = 1; }
            if (want && id !== "apl.settings") hid.push(id);
        });
        was.forEach(function (id) { if (!has(m.key, id)) hid.push(id); });              // not here today
        Object.keys(h.folders).sort().forEach(function (fid) {
            var f = h.folders[fid], old = (r.folders || []).filter(function (x) { return x.id === fid; })[0];
            var ids = f.a.filter(function (k) { if (stay[k]) held[k] = 1; return has(m.id, k) && !stay[k]; }).map(function (k) { return m.id[k]; });      // a folder would show it
            ids = weave(ids, old ? old.apps : [], function (id) { return m.key[id] === null; });
            if (!ids.length && (f.a.length || !old || old.apps.length)) { out.push(fid); return; }      // nothing of it is here: no empty folder
            folders.push({ id: fid, name: f.n || T("Folder {n}", { n: 1 }), apps: ids });
        });
        function real(x) { return /^folder\./.test(x) ? (folders.some(function (f) { return "folder." + f.id === x; }) ? x : "") : has(m.id, x) ? m.id[x] : has(m.key, x) ? x : ""; }
        seen = (r.appOrder || []).map(function (id) { return m.key[id] || id; });          // an input goes by its own number
        order = (whole ? h.order.concat(seen.filter(function (x) { return h.order.indexOf(x) === -1; })) : weave(h.order, seen)).map(real).filter(Boolean);
        shown = m.list.filter(function (id) { return hid.indexOf(id) === -1 && !/^apl\.(settings|sources|source\..*)$/.test(id); });
        if (!shown.length || !h.order.length) return null;                 // a Home Screen is never emptied from another room
        if (same(hid.slice().sort(), was.slice().sort())) hid = was;
        return { appOrder: order, folders: folders, hiddenApps: hid, stay: stay, held: held, out: out };
    }
    function layMap(there2, mine, m, photo) {
        var out = {}, id, k;
        for (id in mine) if (has(mine, id) && (!m.key[id] || (photo && /^photo:/.test(mine[id])))) out[id] = mine[id];      // a photo is only here
        for (k in there2) if (has(there2, k) && has(m.id, k) && !has(out, m.id[k])) out[m.id[k]] = there2[k];
        return out;
    }
    function layPrefs(d, r, keys, kid, whole, alias) {
        keys.forEach(function (k) {
            var v = d[k], mine = bare(k, r[k]), before;
            if (!has(d, k) || same(v, mine)) { if (has(d, k)) delete alias[k]; return; }
            if (ours(k, mine) && !whole) return;                           // a wallpaper of one's own photos stays
            if (!can(k, v, kid)) { alias[k] = [copy(v), canon(mine)]; return; }
            delete alias[k];
            if (k === "style" && v) {
                before = (r.style && r.style.before) || {};
                if (!r.style) FOUR.forEach(function (n) { if (typeof r[n] === "string") before[n] = r[n]; });
                r.style = copy(v); r.style.before = before;
            } else r[k] = copy(v);
        });
    }
    /* A new set of settings from the groups g; o: { whole, who, fresh } ; answers { raw, note, refused } */
    function lay(g, raw, m, o) {
        var next = copy(raw), note = copy(st.note) || {}, refused = [], n = note[""] = note[""] || {};
        n.alias = n.alias || {};
        FOLLOWS.forEach(function (f) {
            if (f.each) return;
            if (f.id === "names" || f.id === "icons") { if (g[f.id]) next[""][f.keys[0]] = layMap(g[f.id], next[""][f.keys[0]] || {}, m, f.id === "icons"); return; }
            if (f.id !== "style") { if (g[f.id]) layPrefs(g[f.id], next[""], f.keys, false, o.whole, n.alias); return; }
            next[""].screensaverStyle = (raw[P.current().id] || {}).screensaverStyle;       // the way back of a style has the screen saver too
            if (g[f.id]) layPrefs(g[f.id], next[""], f.keys, false, o.whole, n.alias);
            delete next[""].screensaverStyle;
        });
        people().forEach(function (p) {
            var w = o.who[p.id], r = next[p.id], h, whole = o.whole || !!(o.fresh && o.fresh[p.id]);
            if (!w || !r) return;
            n = note[p.id] = note[p.id] || {};
            n.alias = n.alias || {};
            FOLLOWS.forEach(function (f) { if (f.each && f.keys[0] !== "appOrder" && f.keys[0] !== "folders" && f.keys[0] !== "hiddenApps" && g[f.id + ":" + w]) layPrefs(g[f.id + ":" + w], r, f.keys, age(p), whole, n.alias); });
            if (!g["order:" + w]) return;
            h = layHome(homeOf(g, w), r, m, age(p), whole);
            if (!h) { n.apart = threeOf(r); refused.push(p.id); return; }
            delete n.apart;
            r.appOrder = h.appOrder; r.hiddenApps = h.hiddenApps; n.stay = h.stay; n.held = h.held; n.out = h.out;
            if (!same(byId(h.folders), byId(r.folders || []))) r.folders = h.folders;
        });
        return { raw: next, note: note, refused: refused };
    }
    function byId(l) { var o = {}; l.forEach(function (f) { o[f.id] = f; }); return o; }

    /* ================= two TVs' changes, put together ================= */
    function mergeList(w, a, b, c) {                                       // was, here, there
        function kept(l) { return l.filter(function (x) { return w.indexOf(x) !== -1; }); }
        function news(x) { return w.indexOf(x) === -1; }
        if (same(a, b) || same(a, w)) return b;
        if (same(b, w)) return a;
        if (same(kept(a), w)) return weave(b, a, news);                      // here, only new ones: the other TV's order holds
        if (!same(kept(b), w)) c.hit = true;
        return weave(a, b, news);
    }
    function mergeMap(w, a, b, c, kind) {
        var out = {}, all = {};
        w = w || {};
        [a, b].forEach(function (o) { Object.keys(o).forEach(function (k) { all[k] = 1; }); });
        Object.keys(all).forEach(function (k) {
            var x = w[k], y = a[k], z = b[k], v;
            if (same(y, z) || same(y, x)) v = z;
            else if (same(z, x)) v = y;
            else if (kind === "prefs" && x === undefined && z !== undefined) v = z;        // a setting new to this launcher: the other TV's
            else if (kind === "folders" && y && z) v = { n: same(y.n, x && x.n) ? z.n : y.n, a: mergeList((x && x.a) || [], y.a, z.a, c) };
            else { c.hit = true; v = y; }
            if (v !== undefined) out[k] = v;
        });
        return out;
    }
    function kindOf(gid) { var k = gid.split(":")[0]; return k === "order" || k === "folders" || k === "hidden" || k === "names" || k === "icons" ? k : "prefs"; }
    /* mode: "" both count, "keep" this TV's, "use" the other's; fresh: { group's person: 1 } taken whole in any mode */
    function merge(was, mine, theirs, known, mode, fresh, c) {
        var g = {}, all = {};
        [mine, theirs].forEach(function (o) { Object.keys(o).forEach(function (k) { all[k] = 1; }); });
        Object.keys(all).forEach(function (id) {
            var a = mine[id], b = theirs[id], kind = kindOf(id), k;
            if (a === undefined || b === undefined) { g[id] = a === undefined ? b : a; return; }
            if (mode === "keep") { g[id] = a; return; }
            if (mode === "use" || fresh[id.split(":")[1]]) {
                if (kind === "order") { g[id] = b.concat(a.filter(function (x) { return b.indexOf(x) === -1 && !/^folder\./.test(x); })); return; }
                if (kind === "folders") { g[id] = b; return; }
                g[id] = copy(b);
                // an app the others never had keeps its name, its icon and its place out of sight
                for (k in a) if (has(a, k) && !has(b, k) && (kind === "prefs" || !has(known, k))) g[id][k] = a[k];
                return;
            }
            g[id] = kind === "order" ? mergeList(was[id] || [], a, b, c) : mergeMap(was[id], a, b, c, kind);
        });
        return g;
    }

    /* ================= the text the server keeps ================= */
    var KEYS = /^(svc|n|id|apl):.{1,140}$/, keyed = "", key = null, tag = "";
    function bytes(s) { return new global.TextEncoder().encode(s); }
    /* The account's data key opens APL TV's own data: what is used here is another key, made from it. The tag tells one
       account from another on this screen, and says nothing of either. */
    function keys() {
        var k = A.dataKey();
        if (!k || !S || !global.TextEncoder) return Promise.reject(new Error("crypto"));
        if (keyed === k && key) return Promise.resolve(key);
        return Promise.all([S.digest("SHA-256", bytes("apl-launcher-home:" + k)), S.digest("SHA-256", bytes("apl-launcher-home-tag:" + k))]).then(function (d) {
            return S.importKey("raw", d[0], { name: "AES-GCM" }, false, ["encrypt", "decrypt"]).then(function (made) {
                keyed = k; key = made; tag = A.toB64(d[1]).slice(0, 12);
                return key;
            });
        });
    }
    function seal(doc) {
        var plainText = bytes(JSON.stringify(doc)), iv = global.crypto.getRandomValues(new Uint8Array(12));
        if (plainText.length > MAX) return Promise.reject(new Error("big"));
        return keys().then(function (k) { return S.encrypt({ name: "AES-GCM", iv: iv }, k, plainText); })
                     .then(function (b) { return "h1." + A.toB64(iv) + "." + A.toB64(b); });
    }
    /* An error of name "key" (not ours, or damaged) or "newer" (written by a launcher this one does not understand) */
    function open(data) {
        var p = String(data).split(".");
        if (/^h[2-9]$/.test(p[0])) return Promise.reject(new Error("newer"));
        if (p[0] !== "h1" || p.length !== 3 || data.length > 4 * MAX) return Promise.reject(new Error("key"));
        return keys().then(function (k) {
            return S.decrypt({ name: "AES-GCM", iv: A.fromB64(p[1]) }, k, A.fromB64(p[2])).then(function (b) {
                return JSON.parse(new global.TextDecoder().decode(b));
            }).catch(function () { throw new Error("key"); });
        }).then(function (o) {
            if (isMap(o) && +o.v > FORMAT) throw new Error("newer");
            o = clean(o);
            if (!o) throw new Error("key");
            return o;
        });
    }
    function strings(l, ok, max) { return (Array.isArray(l) ? l : []).filter(function (x, i) { return typeof x === "string" && ok(x) && l.indexOf(x) === i; }).slice(0, max); }
    function pick(o, ok, make, max) {
        var out = {}, n = 0;
        Object.keys(isMap(o) ? o : {}).forEach(function (k) { var v = n < max && k !== "__proto__" && ok(k) ? make(o[k]) : undefined; if (v !== undefined) { out[k] = v; n++; } });
        return out;
    }
    function isKey(k) { return KEYS.test(k); }
    function isFolder(k) { return /^f[\w-]{1,40}$/.test(k); }
    var ICON = /^(images\/[\w\/-]+[.](png|jpg|webp|svg)|app:|ink:[0-9a-f]{6}|text:[0-9a-f]{6}:[^]{1,24})$/i;
    /* Written by our own other TVs, and still read as something from outside: a part that is not as expected is left out,
       and this screen's own takes its place. A group this launcher does not know goes through untouched. */
    function clean(o) {
        if (!isMap(o) || !isMap(o.g) || !(+o.v >= 1)) return null;
        var d = { v: FORMAT, by: text(o.by, 20), g: {} };
        d.tvs = pick(o.tvs, function (k) { return /^\w{4,20}$/.test(k); }, function (v) { return { n: text(v && v.n, 40) }; }, 24);
        d.people = pick(o.people, function (k) { return /^\w{4,20}$/.test(k); }, function (v) { return isMap(v) ? { n: strings(v.n, function (x) { return x.length < 61; }, 4), k: +v.k || 0, f: v.f ? 1 : 0 } : undefined; }, 40);
        d.apps = pick(o.apps, isKey, function (v) { return strings(v, function (x) { return x.length < 141; }, 4); }, 500);
        Object.keys(o.g).slice(0, 400).forEach(function (id) {
            var v = o.g[id], kind = kindOf(id);
            if (id === "__proto__" || !/^\w{1,20}(:\w{4,20})?$/.test(id)) return;
            if (kind === "order") { if (Array.isArray(v)) d.g[id] = strings(v, function (x) { return isKey(x) || (/^folder\./.test(x) && isFolder(x.slice(7))); }, 700); }
            else if (!isMap(v)) return;
            else if (kind === "folders") d.g[id] = pick(v, isFolder, function (f) { return isMap(f) && Array.isArray(f.a) ? { n: text(f.n, 40), a: strings(f.a, isKey, 200) } : undefined; }, 60);
            else if (kind === "hidden") d.g[id] = pick(v, isKey, function () { return 1; }, 600);
            else if (kind === "names") d.g[id] = pick(v, isKey, function (s) { return text(s, 24) || undefined; }, 400);
            else if (kind === "icons") d.g[id] = pick(v, isKey, function (s) { return typeof s === "string" && ICON.test(s) && s.indexOf("..") === -1 ? s : undefined; }, 400);
            else d.g[id] = pick(v, function (k) { return /^\w{1,40}$/.test(k); }, function (x) { return canon(x).length > 6000 ? undefined : x; }, 60);
        });
        return d;
    }

    /* ---------- whose Home Screen is whose ----------
       A profile here and one there are the same person by the number noted when they met, else by the same name, else both
       are the first of their screen and neither is a child's. fresh: met just now. Nobody is made nor deleted elsewhere. */
    function meet(doc) {
        var who = {}, used = {}, fresh = {}, all = copy(doc.people), l = people();
        function take(p, id) { who[p.id] = id; used[id] = 1; }
        function find(ok) { return Object.keys(all).filter(function (id) { return !used[id] && ok(all[id]); })[0]; }
        l.forEach(function (p) { var id = (st.who || {})[p.id]; if (id && has(all, id) && !used[id]) take(p, id); });
        [function (p) { return find(function (x) { return x.n.some(function (n) { return plain(n) === plain(p.name); }); }); },
         function (p) { return p === l[0] && !age(p) ? find(function (x) { return x.f && !x.k; }) : ""; },
         function (p) { var id = rand(); all[id] = { n: [], k: 0, f: 0 }; return id; }].forEach(function (way) {
            l.forEach(function (p) { var id = who[p.id] ? "" : way(p); if (id) { if (has(doc.people, id)) fresh[p.id] = 1; take(p, id); } });
        });
        l.forEach(function (p, i) {
            var x = all[who[p.id]], n = text(p.name, 60);
            if (n && x.n.indexOf(n) === -1) x.n = x.n.concat([n]).slice(-4);
            if (!has(doc.people, who[p.id])) { x.k = age(p) ? 1 : 0; x.f = i ? 0 : 1; }
        });
        return { who: who, fresh: fresh, people: all };
    }
    function blank() { return { v: FORMAT, by: "", tvs: {}, people: {}, apps: {}, g: {} }; }
    function tvName() {
        var n = "";
        try { n = global.webapis.network.getTVName(); } catch (e) {}              // Samsung: the name given to the TV in its own settings
        try { n = n || sys.product().name || sys.product().model; } catch (e) {}
        return text(st.name || n, 40) || T("TV");
    }
    function short(n) { return n.length > 20 ? n.slice(0, 19).trim() + "…" : n; }
    function others(doc) { return Object.keys((doc && doc.tvs) || {}).filter(function (id) { return id !== st.id; }); }
    function lastTv(doc) { var o = others(doc), id = o.indexOf(doc.by) !== -1 ? doc.by : o[0]; return (id && doc.tvs[id].n) || T("Another TV"); }

    /* ================= the states one can go back to ================= */
    function states() { var l = read(UNDO); return (Array.isArray(l) ? l : []).filter(function (s) { return s && s.at && isMap(s.s) && isMap(s.s[""]); }).slice(0, 3); }
    /* how: "before" that TV's came, "of" that TV, "back" before going back. Changes that come one after the other in the same
       hour are one: else ten touches on the other TV would push out the three states worth having. */
    function note(raw, name, how, always) {
        var l = states();
        if (!always && l[0] && l[0].how === "before" && Math.abs(Date.now() - l[0].at) < HOUR) return;
        l.unshift({ at: Date.now(), n: name, how: how, s: raw });
        sys.save(UNDO, l.slice(0, 3));
    }

    /* ================= writing on this screen ================= */
    var mineNow = false;
    /* launcher.js moves AquaPlay and Stremio up into the dock, once, the first time an order is saved on a TV. An order
       written here is arranged already: without this each new TV moved them again, then sent that to all the others. */
    function placeAll(id, o) {
        if (o.appOrder) ["aquaInDock", "stremioInDock"].forEach(function (k) { if (!sys.pref(k)) sys.setPref(k, true); });
        sys.poke(id, o);
    }
    function write(from, to, only) {
        var changed = {}, any = false;
        mineNow = true;                                                    // not a change made by somebody
        Object.keys(to).forEach(function (id) {
            var o = {}, some = false;
            Object.keys(to[id]).forEach(function (k) { if (from[id] && !same(from[id][k], to[id][k]) && to[id][k] !== undefined) { o[k] = to[id][k]; some = true; if (!id || id === P.current().id) changed[k] = 1; } });
            if (some) { placeAll(id, o); any = true; }
        });
        mineNow = false;
        if (only) return null;                                             // the Home Screen is being made: it shows them
        if (changed.style || changed.shelfWall || changed.shelfArt || changed.wallChange) {
            if (APL.styles) APL.styles.apply();
            if (changed.shelfWall && sys.pref("shelfWall") === "sky" && APL.sky && APL.sky.chosen) APL.sky.chosen();
            if (APL.restyleArt) APL.restyleArt();
        }
        if (changed.appOrder || changed.folders || changed.hiddenApps || changed.appNames) { if (APL.refreshHome) APL.refreshHome(!!changed.appOrder); }
        else if (changed.appIcons && APL.reloadApps) APL.reloadApps();
        return any ? changed : null;
    }
    /* On the Home Screen left alone for a few seconds, or under an app: nothing moves under somebody's thumb */
    function calm() {
        return document.hidden || (!!APL.eco && APL.eco.calm() && !/(^| )(is-editing|has-folder)( |$)/.test(document.body.className) && !(APL.contextMenu && APL.contextMenu.isOpen()));
    }

    /* The state read from the server (doc, its version) and this screen's, one after this. mode: see merge() */
    function settle(doc, ver, mode) {
        var kept = readAll(), m = appMap(doc.apps), raw = unfold(copy(kept), m), l = meet(doc), base = mode ? doc.g : (st.doc || doc).g, c = {}, fresh = {}, mine, g, done, changed, name = lastTv(doc);
        Object.keys(l.fresh).forEach(function (p) { if (mode !== "keep") fresh[l.who[p]] = 1; });
        mine = capture(raw, base, m, l.who);
        g = merge(base, mine, doc.g, doc.apps, mode, fresh, c);
        done = lay(g, raw, m, { whole: mode === "use", who: l.who, fresh: mode === "keep" ? null : l.fresh });
        if (c.hit) note(lay(doc.g, raw, m, { whole: false, who: l.who }).raw, name, "of", true);
        if (!same(done.raw, raw)) note(kept, name, "before", !!mode || !!c.hit || !!st.told);
        changed = write(kept, done.raw);
        Object.keys(g).forEach(function (id) { if (!has(doc.g, id) && has(base, id)) { doc.g[id] = base[id]; st.heal = 1; } });      // a damaged part: sent again, whole
        st.note = done.note; st.who = l.who; st.doc = doc; st.ver = ver; st.told = 0;
        keep();
        done = done.refused.indexOf(P.current().id) !== -1;
        if (done) APL.toast(T("None of the apps of that Home Screen are on this TV: this one was kept."));
        else if (c.hit) APL.toast(T("Changed on two TVs at once: this one's was kept. The other is in Earlier Home Screens."));
        else if (!mode && changed && (changed.appOrder || changed.folders || changed.hiddenApps)) APL.toast(T("Home Screen updated from {name}", { name: name }), true);
        return done;
    }

    /* An app this screen did not have is installed (launcher.js buildList): it goes where the other TVs have it, before it is shown */
    function arrived(list) {
        if (!st.on || !st.doc || !st.who || !list.length) return;
        var m = appMap(st.doc.apps, list), kept, raw;
        if (!people().some(function (p) {
            var o = st.doc.g["order:" + st.who[p.id]], mine = sys.peek(p.id).appOrder || [];
            return o && mine.length && o.some(function (k) { return has(m.id, k) && mine.indexOf(m.id[k]) === -1; });
        })) return;
        kept = readAll();
        raw = unfold(copy(kept), m);
        var done = lay(capture(raw, st.doc.g, m, st.who), raw, m, { who: st.who });
        write(kept, done.raw, true);
        st.note = done.note;
        keep();
    }

    /* ================= the server ================= */
    function seen(yes) { if (there.yes === yes && Date.now() - there.at < DAY) return; there = { yes: yes, at: Date.now() }; sys.save(THERE, there); }
    /* Only what is really its answer: a hotel's sign in page answers 200 to everything */
    function good(r, put) {
        if (isMap(r) && typeof r.version === "number" && r.version >= 0 && Math.floor(r.version) === r.version && (put ? r.version > 0 : r.version ? typeof r.data === "string" && r.data : true)) return r;
        throw new Error("answer");
    }
    function get() { asked = Date.now(); return A.api("/v1/home", { token: A.token() }).then(function (r) { r = good(r); seen(true); return r; }, missing); }
    function put(base, data) { return A.api("/v1/home", { method: "PUT", token: A.token(), body: { base: base, data: data } }).then(function (r) { r = good(r, true); seen(true); return r; }, missing); }
    function missing(e) { if (e.status === 404) seen(false); else if (e.status === 403 || e.status === 409 || e.status === 413) seen(true); throw e; }

    var busy = null, again = "", more = "", timer = 0, asked = 0, tries = 0, held = null, holdTimer = 0, sent = "";
    function soon(ms, what) { if (what === "read" || !again) again = what || "send"; clearTimeout(timer); timer = setTimeout(function () { var w = again; again = ""; go(w); }, ms); }
    /* what: "read" the server's first, "send" only what changed here. One at a time. force: asked for in Settings, over
       whatever is on the screen. Answers a promise that is kept whatever happens. */
    function go(what, force) {
        if (!active() || (what === "send" && (bad === "key" || bad === "newer"))) return Promise.resolve();
        // the apps are not read yet: every one would pass for missing
        if (!(APL.allApps && APL.allApps().length)) { soon(AFTER, what); return Promise.resolve(); }
        if (busy) { if (what === "read" || !more) more = what; return busy; }
        if (what !== "read" && !force && /(^| )is-editing( |$)/.test(document.body.className)) { soon(AFTER, what); return Promise.resolve(); }
        clearTimeout(timer);
        if (again === "read") what = "read";
        again = "";
        var mine = tag;
        busy = keys().then(function () { return what === "read" ? bring(force, 0) : send(force, 0); }).then(function () {
            tries = 0;
        }, function (e) { if (tag === mine) fell(e); }).then(function () {
            busy = null;
            if (more) soon(AFTER, more);
            more = "";
            if (APL.settings && APL.settings.isOpen()) APL.settings.refresh();
        });
        return busy;
    }
    function fell(e) {
        var s = e.status, m = e.message;
        if (s === 401 || s === 403) { A.refresh(true).catch(function () {}); return; }       // signed out elsewhere, or no longer a Supporter: account.js says so
        if (s === 404 || m === "stop") return;
        if (m === "key" || m === "newer" || m === "crypto" || m === "big" || s === 413) { bad = s === 413 ? "big" : m; return; }
        failed = true;
        if (tries < TRIES.length) soon(TRIES[tries++], "read");               // then nothing, until a change, or until the TV wakes
    }
    function still(mine) { if (!st.on || mine !== tag || !A.signedIn()) throw new Error("stop"); }
    function bring(force, round) {
        var mine = tag;
        return get().then(function (r) {
            still(mine);
            if (!r.version) { st.doc = blank(); st.ver = 0; return send(force, round); }     // nothing there (any more): this TV's
            if (st.doc && r.version === st.ver) { agreed(); return send(force, round); }
            return open(r.data).then(function (doc) {
                still(mine);
                if (!force && !calm()) { hold(doc, r.version); return; }
                held = null;
                settle(doc, r.version, "");
                agreed();
                return send(force, round);
            });
        });
    }
    /* Read, and waiting for a quiet moment */
    function hold(doc, ver) {
        held = { doc: doc, ver: ver, tag: tag };
        clearTimeout(holdTimer);
        holdTimer = setTimeout(function wait() {
            if (!held || !active() || held.tag !== tag) { held = null; return; }
            if (busy || !calm()) { holdTimer = setTimeout(wait, 3000); return; }
            var h = held;
            held = null;
            settle(h.doc, h.ver, "");
            agreed();
            go("send");
        }, 3000);
    }
    /* What this TV has to say. Nothing when it is what the server has. */
    function build() {
        var from = st.doc || blank(), kept, m, raw, l = meet(from), d = blank(), k;
        if (Object.keys(l.fresh).length) { settle(from, st.ver || 0, ""); l = meet(from); }      // a profile made here since, that the others have
        kept = readAll(); m = appMap(from.apps); raw = unfold(copy(kept), m);
        if (!same(kept, raw)) { mineNow = true; people().forEach(function (p) { if (!same(kept[p.id].appOrder, raw[p.id].appOrder)) placeAll(p.id, { appOrder: raw[p.id].appOrder }); }); mineNow = false; }
        d.by = st.id;
        d.people = l.people;
        d.tvs = copy(from.tvs); d.tvs[st.id] = { n: tvName() };
        d.apps = copy(from.apps);
        for (k in m.id) if (has(m.id, k)) { d.apps[k] = has(d.apps, k) ? d.apps[k] : []; if (d.apps[k].indexOf(m.id[k]) === -1) d.apps[k] = d.apps[k].concat([m.id[k]]).slice(-4); }
        d.g = copy(from.g);
        var g = capture(raw, from.g, m, l.who);
        for (k in g) if (has(g, k)) d.g[k] = g[k];
        st.who = l.who;
        return { doc: d, news: !!st.heal || !same(d.g, from.g) || !same(d.people, from.people) || !same(d.tvs, from.tvs) };
    }
    function send(force, round) {
        var mine = tag, b, base;
        if (held) return Promise.resolve();
        b = build();
        if (!b.news) { if (bad === "big") bad = ""; keep(); return Promise.resolve(); }
        if (bad === "big" && sent === canon(b.doc.g)) return Promise.reject(new Error("big"));     // still the same: not sent again and again
        sent = canon(b.doc.g);
        base = st.ver || 0;
        return seal(b.doc).then(function (data) { still(mine); return put(base, data); }).then(function (r) {
            still(mine);
            if (!same(b.doc.g, st.doc.g)) st.told = 1;                        // changed here since the last state noted
            st.doc = clean(b.doc); st.ver = r.version; st.heal = 0;
            keep();
            agreed();
        }, function (e) {
            // another TV wrote first: its state is read, and this one's put with it
            if (e.status === 409 && round < 3) return bring(force, round + 1);
            throw e;
        });
    }

    /* ================= in and out ================= */
    function drop() { st = { id: st.id, name: st.name }; bad = ""; failed = false; held = null; clearTimeout(timer); again = more = ""; tries = 0; keep(); }
    function who() { return keys().then(function () { return tag; }); }
    /* Another account on this screen: nothing of the first one's stays, and nothing of this screen goes to the second one
       before somebody says so. */
    function look() {
        if (!A.signedIn()) { keyed = ""; key = null; tag = ""; clearTimeout(timer); held = null; return Promise.resolve(); }
        return who().then(function () { if (st.acct && st.acct !== tag) drop(); }, function () {});
    }
    function join(done) {
        var mine;
        function start(doc, ver, mode) {
            st.on = 1; st.acct = tag; st.doc = blank(); st.ver = 0; st.who = null; st.note = null; bad = "";
            var refused = doc ? settle(doc, ver, mode) : keep();
            return go("send", true).then(function () {
                done();
                if (refused) return;
                if (!failed && !bad) APL.toast(mode === "use" ? T("This is now the Home Screen of {name}", { name: lastTv(doc) }) : T("Your other TVs take this Home Screen when they are next on"), true);
                else APL.toast(says());
            });
        }
        APL.toast(T("One moment…"));
        who().then(function (t) { mine = t; return get(); }).then(function (r) { return r.version ? open(r.data).then(function (d) { return { doc: d, ver: r.version }; }) : null; }).then(function (r) {
            if (mine !== tag || !A.signedIn()) return;
            if (!r || !others(r.doc).length) { start(r && r.doc, r ? r.ver : 0, "keep"); return; }
            ask(r.doc, function (mode) { start(r.doc, r.ver, mode); }, done);
        }).catch(function (e) {
            if (e.message === "key" && !e.status) { bad = "key"; replace(done, true); return; }
            APL.toast(why(e));
            done();
        });
    }
    /* The first time on a TV: which of the two? */
    function ask(doc, then, no) {
        var names = others(doc).map(function (id) { return doc.tvs[id].n || T("Another TV"); }), picked = false;
        function choice(mode) { return function () { picked = true; then(mode); }; }
        APL.alert({
            title: T("Which Home Screen?"),
            message: T("Your account already has one, from: {names}.", { names: names.slice(0, 4).join(", ") }) + "\n" + T("If you keep this one, your other TVs take it. You can always go back, in Earlier Home Screens."),
            buttons: [{ label: T("Use the Home Screen of {name}", { name: short(lastTv(doc)) }), run: choice("use") }, { label: T("Keep This One"), run: choice("keep") }, { label: T("Cancel") }],
            onClose: function () { setTimeout(function () { if (!picked) no(); }, 0); }
        });
    }
    /* What the server has can't be read (another data key, a damaged text): never written over without a yes */
    function replace(done, first) {
        APL.alert({
            title: T("It Can't Be Read"), message: T("The Home Screen kept with your account can't be read by this TV. This one can take its place."),
            buttons: [{ label: T("Use This One"), run: function () {
                get().then(function (r) {
                    if (first) { st.on = 1; st.acct = tag; }
                    st.doc = blank(); st.ver = r.version; bad = "";
                    return go("send", true);
                }).then(function () { done(); APL.toast(says()); }, function (e) { APL.toast(why(e)); done(); });
            } }, { label: T("Cancel"), run: done }], focus: 1
        });
    }
    function leave(done) {
        var doc = st.doc, ver = st.ver, was = active();
        drop();
        done();
        // its name leaves the list of the others. Not done, it only stays in a list
        if (was && doc && has(doc.tvs, st.id)) { doc = copy(doc); delete doc.tvs[st.id]; seal(doc).then(function (d) { return put(ver, d); }).catch(function () {}); }
    }
    function back(s, done) {
        var now = readAll(), to = copy(now), l;
        Object.keys(to).forEach(function (id) { if (isMap(s.s[id])) Object.keys(to[id]).forEach(function (k) { if (has(s.s[id], k)) to[id][k] = s.s[id][k]; }); });
        l = states();
        for (var i = 0; i < l.length; i++) if (same(l[i], s)) { l.splice(i, 1); break; }
        sys.save(UNDO, l);
        note(now, "", "back", true);
        write(now, to);
        done();
        APL.toast(T("The earlier Home Screen is back"), true);
        soon(1500, "send");
    }

    /* ================= Settings > Users and Accounts > One Home Screen ================= */
    function why(e) {
        return e.message === "newer" ? T("Another TV has a newer APL Launcher. Update this one first.") : e.message === "crypto" ? T("This screen's software is too old for the account.")
             : e.message === "big" || e.status === 413 ? T("This Home Screen is too big to follow on the other TVs.") : e.status === 403 ? T("Supporter") : T("The account can't be reached. Check the connection.");
    }
    function ago() {
        var m = Math.round((Date.now() - lastAt) / 60000);
        if (m < 0 || m > 7 * 1440) return T("Up to Date");
        return m < 1 ? T("Up to date, just now") : m < 60 ? T("Up to date, {n} min ago", { n: m }) : m < 1440 ? T("Up to date, {n} h ago", { n: Math.round(m / 60) }) : T("Up to date, {n} d ago", { n: Math.round(m / 1440) });
    }
    function says() {
        return bad === "key" ? T("It Can't Be Read") : bad === "newer" ? T("Update This TV") : bad === "big" ? T("Too Big") : bad === "crypto" ? T("Not on This Screen")
             : failed ? T("Waiting for the Connection") : !lastAt || !st.doc ? T("One moment…") : ago();
    }
    function value() { return !A.supporter() ? T("Supporter") : !st.on || st.acct !== tag ? T("Off") : says(); }
    function date(at) {
        var o = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: !sys.pref("clock24") };
        try { return new Date(at).toLocaleString(APL.locale, o); } catch (e) { return new Date(at).toLocaleString(); }
    }
    function stateRows() {
        return states().map(function (s) {
            var n = short(s.n), said = s.how === "back" ? T("Before going back") : s.how === "of" ? T("Of {name}", { name: n }) : T("Before {name}", { name: n });
            return { type: "action", label: date(s.at), get: function () { return said; }, desc: T("The apps, the folders, the names, the icons and the style as they were then. The one you have now is kept in this list."),
                run: function (done) {
                    APL.alert({ title: T("Go Back to This One?"), message: said + "\n" + date(s.at) + (active() ? "\n" + T("Your other TVs follow.") : ""),
                                buttons: [{ label: T("Go Back"), run: function () { back(s, function () { done(true); }); } }, { label: T("Cancel") }], focus: 0 });
                } };
        });
    }
    function rows() {
        var on = !!st.on && st.acct === tag, l = [{ type: "action", label: T("One Home Screen"), icon: "tv", get: function () { return on ? T("On") : T("Off"); },
            run: function (done) { if (on) leave(function () { done(true); }); else join(function () { done(true); }); },
            desc: T("The same apps in the same order, folders, names, icons, style and screen saver on each TV with your account. An app that a TV doesn't have keeps its place there. Photos, PINs, picture and sound stay on each TV.") }], tvs;
        if (on) {
            l.push({ type: "action", label: T("Check Now"), get: says, desc: T("Changes leave a few seconds after you make them. A TV reads them when it comes on. They are encrypted: nobody else can read them."),
                     run: function (done) { bad = bad === "big" ? bad : ""; tries = 0; APL.toast(T("One moment…")); go("read", true).then(function () { done(); APL.toast(says()); APL.settings.reload("homesync"); }); } });
            if (bad === "key") l.push({ type: "action", label: T("Use This One"), run: function (done) { replace(function () { done(true); }); }, desc: T("The Home Screen kept with your account can't be read by this TV. This one can take its place.") });
            tvs = st.doc ? Object.keys(st.doc.tvs).map(function (id) { return id === st.id ? tvName() : st.doc.tvs[id].n; }) : [];
            if (tvs.length > 1) l.push({ type: "info", label: T("TVs"), get: function () { var l = tvs.join(", "); return l.length > 28 ? String(tvs.length) : l; }, desc: tvs.join(", ") });
        }
        l.push({ type: "action", label: T("Name of This TV"), get: tvName, desc: T("The name your other TVs show: Living Room, Bedroom…"),
                 run: function (done) { APL.appStyle.ask({ title: T("Name of This TV"), value: tvName(), max: 30, placeholder: T("Living Room") }, function (n) { st.name = text(n, 30); keep(); done(); if (active()) soon(1500, "send"); }); } });
        if (states().length) l.push({ type: "dynamic", label: T("Earlier Home Screens"), load: function () { return Promise.resolve(stateRows()); }, desc: T("The last three that were replaced on this TV.") });
        return l;
    }
    /* null while the server has no place for it: a promise nobody can use is not shown */
    function row() {
        if (!(there.at ? there.yes : LIVE)) return null;
        var it = { type: "dynamic", id: "homesync", label: T("One Home Screen"), icon: "tv", get: value, desc: T("The same Home Screen on every TV with your account, encrypted. For Supporters."),
                   load: function () { return look().then(rows); } };
        if (A.supporter()) return it;
        return { type: "action", label: it.label, icon: it.icon, get: value, desc: it.desc, run: function (done) { A.need(it.label, function () { APL.settings.openPage(it); }, done); } };
    }

    /* ================= when ================= */
    sys.hear(function (k) {
        if (mineNow || !st.on) return;
        if (FOLLOWS.some(function (f) { return f.keys.indexOf(k) !== -1; })) soon(AFTER, "send");
    });
    P.onChange(function () { if (active() && !mineNow) soon(AFTER, "send"); });                // a profile made, or renamed
    P.onRemove(function (id) { if (st.who && st.who[id]) { delete st.who[id]; if (st.note) delete st.note[id]; keep(); } });    // its number may serve again
    function woke() { if (document.hidden || !active() || Math.abs(Date.now() - asked) < WAKE) return; tries = 0; soon(1500, "read"); }
    document.addEventListener("visibilitychange", woke);
    global.addEventListener("online", function () { if (failed) { tries = 0; soon(2000, "read"); } });
    // signed in, or a Supporter again. The account also says so at each start: the first read below does for it
    A.onChange(function () { look().then(function () { if (asked && active() && Math.abs(Date.now() - asked) > 60000) soon(AFTER, "read"); }); });
    look();
    setTimeout(function () {
        look().then(function () {
            if (active()) { if (!asked) go("read"); return; }
            asked = 1;
            // is it there? Asked with an account only, and once a day until it is
            if (A.signedIn() && !there.yes && !(there.at && Math.abs(Date.now() - there.at) < DAY)) get().catch(function () {});
        });
    }, FIRST);

    APL.homeSync = { row: row, arrived: arrived, status: value, follows: FOLLOWS };
})(window);
