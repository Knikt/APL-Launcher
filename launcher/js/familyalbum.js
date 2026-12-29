/* ============================================================
   familyalbum.js: the pictures of the home's own photo server, as wallpaper and screen saver (2.1, Supporter).

   The server is the person's (albumserver.js: Immich first), asked for its pictures and nothing else. Everything,
   the favorites, or some albums: Settings › Appearance › Family Album.

   The deck: every picture of the choice, shuffled once and gone through to the end before any comes back. The same
   deck serves the wallpaper and the screen saver, and it is kept: a restart goes on where it was. It is packed, 17
   bytes a picture (3,000 pictures: 50 KB), in the database of wallfeed.js. New pictures join it by themselves, among
   the next twenty; the ones deleted on the server leave it.
   Portraits are dealt together, two of a phone's or three narrow ones, on one picture of the size of the screen; one
   alone, a square or a panorama stands on a very soft copy of itself, as in tvOS's Photos.

   Kept on the screen: the picture up now, so the Home Screen has it at once, and the last forty seen (16 MB at most),
   which go round when the server is off. The address and the key: "apl.album.conn", never in the settings copy
   (system.js EXPORT_SKIP), never in an address.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t, W = APL.wallFeeds, A = APL.account;
    if (!W || !A || !APL.albumServers) return;
    var CONN = "apl.album.conn", HOUR = 3600000, MAX = 50000, SHELF = 40, SHELF_BYTES = 16 * 1024 * 1024, SOON = 20;
    var DOWN_MS = 2 * 60000, SW = 1920, SH = 1080, GAP = 4;

    function read(k) { try { return JSON.parse(global.localStorage.getItem(k) || "null"); } catch (e) { return null; } }
    var conn = read(CONN), server = null, trouble = "", downUntil = 0;
    if (!conn || typeof conn.url !== "string" || typeof conn.key !== "string" || !APL.albumServers[conn.kind]) conn = null;
    function name() { return T("Family Album"); }
    function kind() { return APL.albumServers[(conn && conn.kind) || "immich"]; }
    function open() { return server || (server = kind().open(conn)); }
    function show() {
        var s = sys.pref("albumShow") || {}, l = Array.isArray(s.albums) ? s.albums.filter(function (a) { return a && a.id; }) : [];
        return { what: s.what === "fav" || (s.what === "albums" && l.length) ? s.what : "all", albums: l };
    }
    function ready() { return !!conn && A.supporter(); }

    /* ---------- the deck ----------
       { key: the server and the choice, ids: 16 bytes each, shapes: 1 byte each, n, pos: the next one, stamp, at: last
       looked at, full: last whole list, since: the newest picture's date there, marks: the albums as they were } */
    var deck = null, loaded = null, syncing = null;
    function keyNow() { var s = show(); return conn.url + "|" + s.what + (s.what === "albums" ? "|" + s.albums.map(function (a) { return a.id; }).sort().join(",") : ""); }
    function idAt(ids, i) {
        var s = "", k, b;
        for (k = 0; k < 16; k++) { b = ids[i * 16 + k]; s += (b < 16 ? "0" : "") + b.toString(16); if (k === 3 || k === 5 || k === 7 || k === 9) s += "-"; }
        return s;
    }
    function pack(list) {
        var n = Math.min(MAX, list.length), ids = new global.Uint8Array(n * 16), shapes = new global.Uint8Array(n), i, k, h;
        for (i = 0; i < n; i++) {
            h = list[i].id.replace(/-/g, "");
            for (k = 0; k < 16; k++) ids[i * 16 + k] = parseInt(h.substr(k * 2, 2), 16);
            shapes[i] = list[i].shape;
        }
        return { ids: ids, shapes: shapes, n: n };
    }
    function shuffled(l) {
        for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = l[i]; l[i] = l[j]; l[j] = x; }
        return l;
    }
    /* How many go up together from here: two portraits, two or three narrow ones, else one */
    function together(shapes, i, n) {
        var s = shapes[i], most = s === 3 ? 2 : s === 4 ? 3 : 1, k = 1;
        while (k < most && i + k < n && shapes[i + k] === s) k++;
        return k;
    }
    /* Portraits wait for their like, so that they are next to each other in the deck */
    function arrange(l) {
        var out = [], two = [], three = [];
        l.forEach(function (p) {
            if (p.shape === 3) { two.push(p); if (two.length === 2) { out.push(two[0], two[1]); two = []; } }
            else if (p.shape === 4) { three.push(p); if (three.length === 3) { out.push(three[0], three[1], three[2]); three = []; } }
            else out.push(p);
        });
        return out.concat(three, two);
    }
    function groups(l) {
        var out = [], shapes = l.map(function (p) { return p.shape; }), i = 0, k;
        while (i < l.length) { k = together(shapes, i, l.length); out.push(l.slice(i, i + k)); i += k; }
        return out;
    }
    function keepDeck() {
        deck.stamp = Date.now() + Math.random();
        return W.keep.put("kv", "deck", { v: 1, key: deck.key, ids: deck.ids, shapes: deck.shapes, n: deck.n, pos: deck.pos, stamp: deck.stamp, at: deck.at, full: deck.full, since: deck.since, marks: deck.marks, part: deck.part }).catch(function () {});
    }
    function keepPos() { W.keep.put("kv", "pos", { stamp: deck.stamp, pos: deck.pos }).catch(function () {}); }
    function load() {
        if (!loaded) loaded = Promise.all([W.keep.get("kv", "deck"), W.keep.get("kv", "pos")]).then(function (r) {
            var d = r[0], p = r[1];
            if (deck || !d || d.v !== 1 || !d.ids || !d.shapes || d.shapes.length !== d.n || d.ids.length !== d.n * 16) return;
            deck = d;
            if (p && p.stamp === d.stamp && p.pos >= 0) deck.pos = p.pos;
        }).catch(function () {});
        return loaded;
    }

    /* items: what the server has now (whole), or only what was added since */
    function merge(items, whole) {
        var have = {}, seen = [], rest = [], fresh = [], i, id, p;
        items.forEach(function (x) { have[x.id] = x; });
        for (i = 0; i < deck.n; i++) {
            id = idAt(deck.ids, i);
            p = have[id];
            if (p) delete have[id]; else if (whole) continue;                    // deleted on the server, or out of the album
            (i < deck.pos ? seen : rest).push({ id: id, shape: p && p.shape ? p.shape : deck.shapes[i] });
        }
        for (id in have) fresh.push(have[id]);
        if (!fresh.length && seen.length + rest.length === deck.n && !deck.part) return false;
        if (deck.part || fresh.length > 24) rest = arrange(shuffled(rest.concat(fresh)));
        else if (fresh.length) {
            var g = groups(rest);
            groups(arrange(shuffled(fresh))).forEach(function (f) { g.splice(Math.floor(Math.random() * (Math.min(SOON, g.length) + 1)), 0, f); });
            rest = [];
            g.forEach(function (x) { rest = rest.concat(x); });
        }
        p = pack(seen.concat(rest));
        deck.ids = p.ids; deck.shapes = p.shapes; deck.n = p.n; deck.pos = seen.length;
        return true;
    }
    function begin(key, items, part) {
        var p = pack(arrange(shuffled(items.slice())));
        deck = { key: key, ids: p.ids, shapes: p.shapes, n: p.n, pos: 0, at: 0, full: 0, since: "", marks: {}, part: !!part };
    }
    function pause(ms) { return new Promise(function (ok) { global.setTimeout(ok, ms); }); }
    /* The reading of a big library stops while the launcher is hidden */
    function inFront() {
        return !document.hidden ? Promise.resolve() : new Promise(function (ok) {
            document.addEventListener("visibilitychange", function f() { if (document.hidden) return; document.removeEventListener("visibilitychange", f); ok(); });
        });
    }
    /* Every page of every album asked for, one after the other. first(): called with the first page of a long list */
    function readAll(whats, first) {
        var all = [], ids = {}, newest = "", w = 0, told = false;
        function page(from) {
            return inFront().then(function () { return open().list(whats[w], from); }).then(function (r) {
                r.items.forEach(function (x) {
                    if (x.added > newest) newest = x.added;
                    if (!ids[x.id] && all.length < MAX) { ids[x.id] = 1; all.push(x); }
                });
                var more = r.next && all.length < MAX;
                if (!more && ++w >= whats.length) return { items: all, newest: newest };
                if (!told && all.length && first) { told = true; first(all); }
                return pause(120).then(function () { return page(more ? r.next : null); });
            });
        }
        return page(null);
    }
    /* Whether the server has something new: asked at most once an hour, when a picture is wanted */
    function sync(now) {
        if (syncing) return syncing;
        if (!conn) return Promise.reject(new Error("none"));
        var key = keyNow(), s = show(), t = Date.now(), mine = conn, marks = null;
        if (deck && deck.key !== key) deck = null;
        if (deck && deck.n && !deck.part && !now && t - deck.at < HOUR && t >= deck.at) return Promise.resolve();
        var whole = !deck || deck.part || !deck.n || t - deck.full > 7 * 24 * HOUR || t < deck.full || (s.what === "fav" && t - deck.full > 6 * HOUR);
        var ask = s.what === "albums" ? open().albums().then(function (l) {
            marks = {};
            l.forEach(function (a) { marks[a.id] = a.mark; });
            if (!whole) whole = s.albums.some(function (a) { return marks[a.id] !== deck.marks[a.id]; });
            return s.albums.filter(function (a) { return marks[a.id] !== undefined; }).map(function (a) { return { album: a.id }; });      // an album deleted there is no longer asked for
        }) : Promise.resolve(s.what === "fav" ? [{ fav: true }] : [{}]);
        var job = syncing = ask.then(function (whats) {
            if (!whole && s.what !== "all") return null;                                  // the albums are as they were
            if (!whole) whats = [{ after: deck.since }];
            if (!whats.length) return { items: [], newest: "" };
            return readAll(whats, whole && !deck ? function (some) { if (conn === mine) { begin(key, some, true); arrived(); } } : null);
        }).then(function (r) {
            if (syncing === job) syncing = null;
            if (conn !== mine || keyNow() !== key) return;                                // something else was chosen meanwhile
            trouble = ""; downUntil = 0;
            if (r && !deck) begin(key, r.items);
            else if (r) merge(r.items, whole);
            if (r && r.newest > deck.since) deck.since = r.newest;
            deck.part = false; deck.at = t;
            if (whole) deck.full = t;
            if (marks) { deck.marks = {}; s.albums.forEach(function (a) { deck.marks[a.id] = marks[a.id]; }); }
            keepDeck();
        }, function (e) {
            if (syncing === job) syncing = null;
            if (conn === mine) heard(e);
            throw e;
        });
        return job;
    }
    /* What went wrong last, for Settings; a server that is off is left alone for two minutes */
    function heard(e) {
        var c = (e && e.code) || "offline";
        if (c === "gone") return;
        trouble = c;
        downUntil = Date.now() + DOWN_MS;
    }
    var waiting = [];
    function arrived() { waiting.splice(0).forEach(function (f) { f(); }); }

    /* The next ones of the deck; when it is over, shuffled again, without starting on the last one shown */
    function take() {
        var n = deck.n, k, out = [], i, l, last;
        if (!n) return out;
        if (deck.pos >= n) {
            l = [];
            last = idAt(deck.ids, n - 1);
            for (i = 0; i < n; i++) l.push({ id: idAt(deck.ids, i), shape: deck.shapes[i] });
            l = groups(arrange(shuffled(l)));
            if (l.length > 1 && l[0].some(function (p) { return p.id === last; })) l.push(l.shift());
            i = [];
            l.forEach(function (g) { i = i.concat(g); });
            l = pack(i);
            deck.ids = l.ids; deck.shapes = l.shapes; deck.pos = 0;
            keepDeck();
        }
        k = together(deck.shapes, deck.pos, n);
        for (i = 0; i < k; i++) out.push({ id: idAt(deck.ids, deck.pos + i), shape: deck.shapes[deck.pos + i] });
        deck.pos += k;
        keepPos();
        return out;
    }
    /* A picture deleted on the server: out of the deck */
    function lost(id) {
        for (var i = 0; i < deck.n; i++) {
            if (idAt(deck.ids, i) !== id) continue;
            deck.ids.copyWithin(i * 16, (i + 1) * 16);
            deck.shapes.copyWithin(i, i + 1);
            deck.n--;
            deck.ids = deck.ids.slice(0, deck.n * 16);
            deck.shapes = deck.shapes.slice(0, deck.n);
            if (i < deck.pos) deck.pos--;
            keepDeck();
            return;
        }
    }

    /* ---------- the last ones seen, for when the server is off ---------- */
    var shelf = [], shelving = null, offBag = [];
    function shelfOf() {
        if (!shelving) shelving = Promise.all([W.keep.get("kv", "shelf"), W.keep.keys("pics")]).then(function (r) {
            shelf = (Array.isArray(r[0]) ? r[0] : []).filter(function (p) { return r[1].indexOf(p.id) !== -1; });
            // Pictures whose list was not written in time (the screen was unplugged): nothing would ever take them away
            r[1].forEach(function (id) { if (!shelf.some(function (p) { return p.id === id; })) W.keep.del("pics", id).catch(function () {}); });
        }).catch(function () { shelf = []; });
        return shelving;
    }
    function toShelf(id, blob) {
        return shelfOf().then(function () {
            var bytes = 0, gone = [], kept = [], had = shelf.some(function (p) { return p.id === id; });
            shelf = [{ id: id, size: blob.size }].concat(shelf.filter(function (p) { return p.id !== id; }));
            shelf.forEach(function (p, i) { bytes += p.size; (i < SHELF && bytes <= SHELF_BYTES ? kept : gone).push(p); });
            shelf = kept;
            return (had ? Promise.resolve() : W.keep.put("pics", id, blob)).then(function () {
                gone.forEach(function (p) { W.keep.del("pics", p.id).catch(function () {}); });
                return W.keep.put("kv", "shelf", shelf);
            });
        }).catch(function () {});                        // no room: the pictures still come from the server
    }
    function fromShelf(not) {
        return shelfOf().then(function () {
            if (!shelf.length) throw new Error("empty");
            offBag = offBag.filter(function (id) { return shelf.some(function (p) { return p.id === id; }); });
            if (!offBag.length) { offBag = shuffled(shelf.map(function (p) { return p.id; })); if (offBag.length > 1 && offBag[0] === not) offBag.push(offBag.shift()); }
            var id = offBag.shift();
            return W.keep.get("pics", id).then(function (b) {
                if (!b) throw new Error("not written in time");
                return compose([b]).then(function (c) { return { blob: c, ids: [id], off: true }; });
            }).catch(function () {
                shelf = shelf.filter(function (p) { return p.id !== id; });
                return fromShelf(not);
            });
        });
    }

    /* ---------- one picture of the size of the screen ---------- */
    function decode(blob) {
        var im = new global.Image(), url = global.URL.createObjectURL(blob);
        function done() { im.onload = im.onerror = null; im.removeAttribute("src"); global.URL.revokeObjectURL(url); }
        return new Promise(function (ok, no) {
            im.onload = function () { ok({ im: im, w: im.naturalWidth, h: im.naturalHeight, done: done }); };
            im.onerror = function () { done(); no(new Error("bad")); };
            im.src = url;
        });
    }
    function draw(x, d, left, top, w, h, whole) {
        var k = whole ? Math.min(w / d.w, h / d.h) : Math.max(w / d.w, h / d.h), sw = Math.min(d.w, w / k), sh = Math.min(d.h, h / k), dw = d.w * k, dh = d.h * k;
        if (whole) x.drawImage(d.im, left + (w - dw) / 2, top + (h - dh) / 2, dw, dh);
        else x.drawImage(d.im, (d.w - sw) / 2, (d.h - sh) * 0.42, sw, sh, left, top, w, h);           // a little more of the top: the faces
    }
    /* Wide pictures go as they are, cut to the screen by the page. The others are drawn one after the other, each one's
       memory given back before the next is read */
    function compose(blobs) {
        var c = null, x, soft, i, cell;
        function start() { c = null; soft = false; i = 0; cell = (SW - GAP * (blobs.length - 1)) / blobs.length; return one(); }
        function one() {
            if (i >= blobs.length) return finish();
            return decode(blobs[i]).then(function (d) {
                var r = d.w / d.h, whole;
                if (blobs.length === 1 && r >= 1.25 && r <= 2.2) { d.done(); return blobs[0]; }
                if (!c) {
                    c = document.createElement("canvas"); c.width = SW; c.height = SH;
                    x = c.getContext("2d");
                    x.imageSmoothingQuality = "high";
                    x.fillStyle = "#000"; x.fillRect(0, 0, SW, SH);
                }
                whole = r / (cell / SH) < 0.8 || r / (cell / SH) > 1.35;
                if (whole && !soft) { soft = true; x.drawImage(APL.photos.backdrop(d.im, d.w, d.h), 0, 0, SW, SH); }
                draw(x, d, Math.round(i * (cell + GAP)), 0, Math.round(cell), SH, whole);
                d.done();
                i++;
                return one();
            }, function () {                                             // one that can't be read: the others without it
                blobs.splice(i, 1);
                if (!blobs.length) throw new Error("bad");
                return start();
            });
        }
        function finish() {
            return new Promise(function (yes, no) {
                c.toBlob(function (b) { c.width = c.height = 1; if (b) yes(b); else no(new Error("bad")); }, "image/jpeg", 0.88);
            });
        }
        return start();
    }

    /* ---------- the next picture, for the wallpaper and the screen saver ----------
       { blob, ids, off } once it can be shown. The server silent: one of the last ones seen, and it is left alone a while */
    function deal(not, tries) {
        tries = tries || 0;
        if (!conn) return Promise.reject(new Error("none"));
        return load().then(function () {
            if (deck && deck.key !== keyNow()) deck = null;
            var down = Date.now() < downUntil;
            if (down) return deck && deck.n ? null : Promise.reject(new Error(trouble));
            var s = sync();
            if (deck && deck.n) { s.catch(function () {}); return null; }              // there is something to show: the rest arrives behind
            return Promise.race([s, new Promise(function (ok) { waiting.push(ok); })]);
        }).then(function () {
            if (Date.now() < downUntil) throw new Error(trouble);
            if (!deck || !deck.n) { var e = new Error("empty"); e.code = "empty"; throw e; }
            var at = deck.pos, group = take(), was = deck, off = null;
            return Promise.all(group.map(function (p) {
                return open().picture(p.id).catch(function (e) {
                    if (e.code === "gone") { if (deck === was) lost(p.id); } else off = e;
                    return null;
                });
            })).then(function (l) {
                var blobs = l.filter(Boolean);
                if (off && !blobs.length) {
                    if (deck === was && deck.pos === at + group.length) { deck.pos = at; keepPos(); }      // not seen: they keep their place
                    heard(off);
                    throw off;
                }
                if (!blobs.length) throw new Error("bad");
                trouble = "";
                return compose(blobs).then(function (b) {
                    // compose() left out the ones that can't be read: only what was really seen is kept
                    var seen = group.filter(function (p, i) { return l[i] && blobs.indexOf(l[i]) !== -1; });
                    seen.forEach(function (p) { toShelf(p.id, l[group.indexOf(p)]); });
                    return { blob: b, ids: seen.map(function (p) { return p.id; }) };
                });
            });
        }).catch(function (e) {
            // One that can't be read, or that is gone: the one after
            if (e.message === "bad" || (e.code === "gone")) { if (tries < 8) return deal(not, tries + 1); throw e; }
            if (e.code === "empty" || e.message === "none") throw e;
            return fromShelf(not).catch(function () { throw e; });
        });
    }

    /* The date and the place, when they are wanted: "Saint-Malo, France · 3 June 2023" */
    function about(ids) {
        if (!sys.pref("albumCaption") || !ids.length || Date.now() < downUntil) return Promise.resolve("");
        return open().about(ids[0]).then(function (a) {
            var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(a.date), day = "";
            if (m) try { day = new Date(+m[1], +m[2] - 1, +m[3], 12).toLocaleDateString(APL.locale || APL.lang || undefined, { day: "numeric", month: "long", year: "numeric" }); } catch (e) { day = a.date; }
            return [a.place, day].filter(Boolean).join(" · ");
        }, function () { return ""; });
    }

    /* ---------- as the wallpaper ---------- */
    var up = { url: "", text: "", ids: [], old: [], asked: false, bad: false };
    function put(r) {
        if (up.url) up.old.push(up.url);
        up.url = global.URL.createObjectURL(r.blob);
        up.ids = r.ids; up.text = r.text || ""; up.bad = false;
    }
    function next() {
        return deal(up.ids[0]).then(function (r) {
            return about(r.ids).then(function (text) {
                r.text = text;
                put(r);
                W.keep.put("kv", "wall", { key: keyNow(), blob: r.blob, ids: r.ids, text: text }).catch(function () {});
            });
        });
    }
    function draws() { return sys.pref("shelfWall") === "album" && sys.pref("shelfArt") === "wall"; }
    W.add("album", {
        name: name, ready: ready,
        url: function () {
            if (up.url || up.asked || !ready()) return up.url || (up.bad ? "images/backdrops/dusk.jpg" : "");
            up.asked = true;
            W.keep.get("kv", "wall").catch(function () {}).then(function (w) {
                if (!conn || up.url) return null;
                if (w && w.blob && w.key === keyNow()) { put(w); return null; }
                return next();
            }).then(function () { if (draws()) APL.wallChange.repaint(); }, function () {
                // Nothing to show at all: the launcher's own picture, and the server asked again in a while
                up.bad = true;
                global.setTimeout(function () { up.asked = false; if (draws()) APL.wallChange.repaint(); }, DOWN_MS + 5000);
                if (draws()) APL.wallChange.repaint();
            });
            return "";
        },
        next: next,
        settled: function () {
            var old = up.old.splice(0);
            if (old.length) global.setTimeout(function () { old.forEach(function (u) { global.URL.revokeObjectURL(u); }); }, 4000);      // once the fade is over
        },
        caption: function () { return sys.pref("albumCaption") && up.text ? { text: up.text } : null; },
        ask: function (then) { need(function () { if (conn) then(); else offer(then); }); },
        instead: function () { return APL.photos && APL.photos.list().length ? "photos" : "pic:dusk"; }
    });
    /* Something else to show from now on: another choice, another server */
    function changed() {
        up.asked = false; up.ids = [];
        W.keep.del("kv", "wall").catch(function () {});
        if (draws() && ready()) next().then(function () { APL.wallChange.repaint(); }, function () {});
    }

    /* ---------- as the screen saver (photosaver.js) ---------- */
    if (APL.photoScene) APL.saverScenes.album = APL.photoScene({
        ready: ready,
        next: function (not) { return deal(not).then(function (r) { return { blobs: [r.blob], id: r.ids[0], full: true, text: about(r.ids) }; }); },
        tries: function () { return 3; }
    });

    /* ---------- connecting ---------- */
    function need(run) { A.need(name(), run, function () { if (A.supporter()) run(); }); }
    function why(e, https) {
        var c = (e && e.code) || e;
        return c === "key" ? T("The server doesn't know this key.") :
            c === "may" ? T("This key may not read everything it needs. In Immich, give it: {list}.", { list: ((e && e.may) || kind().needs).join(", ") }) :
            c === "certificate" ? T("This server's certificate was made at home, and the screen refuses it. Type its http address instead, or give the server a real certificate.") :
            c === "plain" ? T("This server has no https: type its address with http.") :
            c === "other" ? T("This isn't an Immich server.") :
            c === "empty" ? T("No picture there yet. Videos are skipped.") :
            T("The photo server doesn't answer. Is it on, and on the same network as the screen?") + (https ? " " + T("With https, it needs a real certificate: one made at home is refused.") : "");
    }
    var RANK = ["offline", "timeout", "http", "other", "plain", "certificate", "may", "key"];
    function connect(text, key, say) {
        var K = APL.albumServers.immich, list = K.addresses(text), worst = null, i = 0;
        key = String(key || "").replace(/\s+/g, "");
        if (!list.length) return Promise.reject(new Error(T("This doesn't look like an address.")));
        if (!/^[\x21-\x7e]{8,300}$/.test(key)) return Promise.reject(new Error(T("This doesn't look like a key.")));
        say(T("Looking for the server…"));
        function next() {
            if (i >= list.length) {
                var bare = /^https:/.test(list[0]) && !sys.albumHelped;
                return Promise.reject(new Error(why(worst, bare && (worst.code === "offline" || worst.code === "timeout"))));
            }
            var c = { kind: "immich", url: list[i++], key: key };
            return K.open(c).hello().then(function (h) {
                if (h.may.length) { var e = new Error("may"); e.code = "may"; e.may = h.may; throw e; }
                return c;
            }).catch(function (e) {
                if (!worst || RANK.indexOf(e.code) > RANK.indexOf(worst.code)) worst = e;
                if (e.code === "key" || e.code === "may") i = list.length;                  // that is the server: no other address
                return next();
            });
        }
        return next().then(function (c) {
            var other = !conn || conn.url !== c.url;
            conn = c; server = null; trouble = ""; downUntil = 0; deck = null; syncing = null; loaded = Promise.resolve();
            sys.save(CONN, c);
            if (other) sys.setPref("albumShow", { what: "all", albums: [] });               // the albums of another server mean nothing here
            say(T("Connected. Reading the list of pictures…"));
            up.asked = false;
            return new Promise(function (ok, no) { waiting.push(ok); sync(true).then(ok, no); }).then(function () {
                var then = afterConnect;
                afterConnect = null;
                if (!deck || !deck.n) throw new Error(why("empty"));
                if (then) then(); else changed();
                if (APL.settings.isOpen()) APL.settings.reload("album");
                return T("The Family Album is connected.") + (then ? "" : " " + T("Choose it as the wallpaper, or as the screen saver."));
            });
        });
    }
    var afterConnect = null;
    function fromPhone() {
        APL.phone.open({ section: "album", why: T("Scan the code with your phone's camera, on the same network as the screen, then type the address of your photo server and its key under Family Album.") });
    }
    function typed() {
        var K = kind();
        APL.appStyle.ask({ title: T("Address of Your Immich Server"), value: conn ? conn.url : "", placeholder: "192.168.1.20:2283", max: 200 }, function (url) {
            if (!url) return;
            APL.appStyle.ask({ title: T("API Key"), value: "", placeholder: "", max: 300, note: T("In Immich: your account, Account Settings, API Keys. It only needs {list}.", { list: K.needs.join(", ") }) }, function (key) {
                if (key) connect(url, key, function (t) { APL.toast(t); }).then(function (t) { APL.toast(t, true); }, function (e) { APL.toast(e.message); });
            });
        });
    }
    /* Chosen before a server was given */
    function offer(then) {
        afterConnect = then;
        var b = [{ label: T("Type It on the Screen"), run: function () { global.setTimeout(typed, 300); } }, { label: T("Not Now"), run: function () { afterConnect = null; } }];
        if (APL.phone && APL.phone.available()) b.unshift({ label: T("Connect From Your Phone"), run: function () { global.setTimeout(fromPhone, 300); } });
        APL.alert({ title: name(), message: T("The pictures of your own photo server, Immich, at home. The screen needs its address and an API key, and only ever reads."), buttons: b });
    }
    function forget() {
        var id = W.get("album").instead();
        conn = null; server = null; deck = null; syncing = null; loaded = null; trouble = ""; shelf = []; offBag = [];
        sys.save(CONN, null);                                          // its second copy too (system.js)
        sys.setPref("albumShow", { what: "all", albums: [] });
        W.keep.clear("pics").catch(function () {});
        ["deck", "pos", "wall", "shelf"].forEach(function (k) { W.keep.del("kv", k).catch(function () {}); });
        if (up.url) up.old.push(up.url);
        up.url = up.text = ""; up.ids = []; up.asked = false;
        if (sys.pref("shelfWall") === "album") { sys.setPref("shelfWall", id); if (APL.restyleArt) APL.restyleArt(); }
        if (sys.pref("screensaverStyle") === "album") sys.setPref("screensaverStyle", id === "photos" ? "photos" : global.APL_STORE ? "sky" : "aerial");
        W.get("album").settled();
        W.look();
    }

    /* ---------- Settings › Appearance › Family Album ---------- */
    function chosen() {
        var s = show();
        return s.what === "fav" ? T("Favorites") : s.what === "all" ? T("Everything") : s.albums.length === 1 ? s.albums[0].name : T("{n} albums", { n: s.albums.length });
    }
    function state() {
        if (!conn) return T("Not connected");
        return trouble === "key" ? T("Key refused") : trouble === "may" ? T("Key too limited") : trouble ? T("Not answering") : deck && !deck.part ? (deck.n === 1 ? T("1 picture") : T("{n} pictures", { n: deck.n.toLocaleString(APL.locale || undefined) })) : T("Connected");
    }
    function rechoose(s) {
        sys.setPref("albumShow", s);
        deck = null; syncing = null; offBag = [];
        changed();
        // Read now, so that an empty choice is said at once
        sync(true).then(function () {
            if (deck && !deck.n) APL.toast(why("empty"));
            if (APL.settings.isOpen()) APL.settings.reload("album");
        }, function () {});
    }
    function albumRows() {
        return open().albums().then(function (l) {
            if (!l.length) throw new Error(T("No album on this server yet."));
            function on(a) { return show().what === "albums" && show().albums.some(function (x) { return x.id === a.id; }); }
            return l.sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (a) {
                return { type: "check", label: a.name || T("Album"), get: function () { return on(a); },
                    set: function (yes) {
                        var mine = show().what === "albums" ? show().albums.slice() : [];
                        mine = mine.filter(function (x) { return x.id !== a.id; });
                        if (yes) mine.push({ id: a.id, name: a.name });
                        rechoose({ what: mine.length ? "albums" : "all", albums: mine });
                    }, desc: a.count === 1 ? T("1 picture or video.") : T("{n} pictures and videos. Videos are skipped.", { n: a.count }) };
            });
        }, function (e) { heard(e); throw new Error(why(e)); });
    }
    function rows() {
        var out = [];
        if (!conn) {
            if (APL.phone && APL.phone.available()) out.push({ type: "action", label: T("Connect From Your Phone"), icon: "phone", run: function () { afterConnect = null; fromPhone(); },
                desc: T("Shows a code: scan it with your phone, and type the address of your Immich server and an API key there.") });
            out.push({ type: "action", label: T("Type It on the Screen"), icon: "sliders", run: function () { afterConnect = null; typed(); },
                desc: T("The address of your Immich server, then an API key that may read: {list}. Nothing else is needed, and nothing is ever changed there.", { list: kind().needs.join(", ") }) });
            return Promise.resolve(out);
        }
        return load().then(function () {
            out.push({ type: "info", label: conn.url.replace(/^https?:\/\//, ""), get: state, desc: trouble ? why(trouble, /^https:/.test(conn.url) && !sys.albumHelped) : T("Your Immich server. OK asks it again."),
                run: function () { APL.toast(T("One moment…")); sync(true).then(function () { APL.toast(state(), true); APL.settings.reload("album"); }, function (e) { APL.toast(why(e)); APL.settings.reload("album"); }); } });
            out.push({ type: "pick", label: T("What It Shows"), options: [["all", T("Everything")], ["fav", T("Favorites")], ["albums", T("Albums")]], get: function () { return show().what; }, shown: chosen,
                set: function (v, done) {
                    if (v !== "albums") { if (v !== show().what) rechoose({ what: v, albums: [] }); done(); APL.settings.reload("album"); return; }
                    done();
                    var there = APL.settings.here();
                    albumRows().then(function (l) { if (there()) APL.settings.push({ label: T("Albums"), icon: "photo", id: "albums", children: l, load: albumRows }); }, function (e) { APL.toast(e.message); });
                }, desc: T("Every picture once before any comes back. New ones arrive by themselves.") });
            out.push({ type: "toggle", label: T("Date and Place"), key: "albumCaption", desc: T("Small, at the bottom left of the picture.") });
            out.push({ type: "action", label: T("Disconnect"), icon: "trash", run: function (done) {
                APL.alert({ title: T("Disconnect the Family Album?"), message: T("The address, the key and the pictures kept on this screen are erased. Nothing changes on your server."),
                    buttons: [{ label: T("Disconnect"), destructive: true, run: function () { forget(); done(true); } }, { label: T("Cancel") }], focus: 1 });
            }, desc: T("Forgets the server and its key.") });
            return out;
        });
    }
    sys.onPref("albumCaption", function () {
        if (!sys.pref("albumCaption") || !up.ids.length || up.text || !conn) { W.look(); return; }
        about(up.ids).then(function (t) { up.text = t; W.look(); });
    });

    /* ---------- the phone page (phone.js) ---------- */
    if (APL.phone && APL.phone.add) APL.phone.add({
        html: function (field, esc) {
            if (!A.supporter()) return "";
            return '<section id="album"><h2>' + esc(name()) + "</h2><p>" + esc(T("The pictures of your own Immich server, as wallpaper and screen saver. The screen only ever reads.")) + "</p><p>" +
                esc(T("The key: in Immich, your account, Account Settings, API Keys, New API Key. It only needs {list}.", { list: APL.albumServers.immich.needs.join(", ") })) + "</p>" +
                field("albUrl", T("Address"), "url", conn ? conn.url : "", "192.168.1.20:2283") + field("albKey", T("API Key"), "password", "", "") +
                '<button id="albSend">' + esc(T("Send to the Screen")) + '</button><div class="st" id="albSt"></div></section>';
        },
        script: "if($('albSend'))$('albSend').onclick=function(){var u=$('albUrl').value.trim(),k=$('albKey').value.trim();if(!u||!k){say('albSt',X.texts.empty,true);return;}send({type:'album',url:u,key:k},'albSt');$('albKey').value='';};",
        handle: function (o, say) {
            if (o.type !== "album") return false;
            if (!A.supporter()) { say(T("{what} comes with Supporter.", { what: name() })); return true; }
            connect(String(o.url || "").slice(0, 300), String(o.key || "").slice(0, 300), say).then(function (t) { say(t); APL.toast(t, true); }, function (e) { say(e.message); });
            return true;
        }
    });

    APL.familyAlbum = {
        name: name, ready: ready, connected: function () { return !!conn; }, connect: connect, ask: function (then) { W.get("album").ask(then); }, need: need,
        /* The row of Settings: its page, or Supporter */
        row: function () {
            return { type: "action", label: name(), icon: "photo", next: true, get: function () { return A.supporter() ? (conn ? chosen() : "") : T("Supporter"); },
                run: function () { need(function () { rows().then(function (l) { APL.settings.push({ label: name(), icon: "photo", id: "album", children: l, load: rows }); }); }); },
                desc: T("The pictures of your own photo server at home (Immich), as wallpaper and screen saver.") };
        },
        // For the tests: the deck as it is
        deck: function () { return deck; }, deal: deal, sync: sync, shelf: function () { return shelf; }
    };
})(window);
