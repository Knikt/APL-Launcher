/* ============================================================
   photos.js - My Photos (2.0): the household's own pictures.

   Sent from a phone (phone.js: the phone makes them the screen's size first)
   or read from a USB stick on Samsung (genart.js usbList), and kept in the
   page's own database, 60 at most. They are the wallpaper (wallchange.js, one
   or each in turn) and a screen saver (photosaver.js). Nothing leaves the
   screen.

   The database is the one the USB wallpapers already used ("apl-walls"): what
   was added before is still there. The list of names and sizes is in the
   settings (userWalls); a picture is read only when it is shown, from a blob:
   address given back once it has gone.

   APL.photos.open()                 the page of all the photos
   APL.photos.list()                 [{ id, name, w, h }], the newest first
   APL.photos.get(id)                its record: { blob, thumb, w, h }
   APL.photos.wallUrl(id)            its address as a wallpaper, "" until it is ready
   APL.photos.add(blob, name)        kept, or an error with the sentence to show
   APL.photos.receive(message, say)  a piece of a picture sent by the phone
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var DB = "apl-walls", STORE = "pics", MAX = 60, W = 1920, H = 1080;
    var TW = 384, TH = 216;                       // the small picture of the page of photos

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    function canvas(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

    /* ---------- the list ---------- */
    function list() { var u = sys.pref("userWalls"); return u && typeof u.length === "number" ? u.filter(function (p) { return p && p.id; }) : []; }
    function has(id) { return list().some(function (p) { return p.id === id; }); }

    /* ---------- the database ---------- */
    var opened = null;
    function db() {
        if (opened) return opened;
        var p = new Promise(function (resolve, reject) {
            var no = function () { opened = null; reject(new Error(APL.t("The picture could not be kept."))); }, req;
            if (!global.indexedDB) { no(); return; }
            try { req = global.indexedDB.open(DB, 1); } catch (e) { no(); return; }
            req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
            req.onsuccess = function () {
                var d = req.result;
                // Closed by the browser under us (its storage cleared): opened again the next time
                d.onclose = function () { opened = null; };
                d.onversionchange = function () { opened = null; d.close(); };
                resolve(d);
            };
            req.onerror = req.onblocked = no;
        });
        opened = p;
        return p;
    }
    /* run(store) gives a request, or nothing; the answer is its result once the transaction is really done */
    function store(mode, run) {
        return db().then(function (d) {
            return new Promise(function (resolve, reject) {
                var tx, req;
                try { tx = d.transaction(STORE, mode); req = run(tx.objectStore(STORE)); } catch (e) { opened = null; reject(e); return; }
                tx.oncomplete = function () { resolve(req ? req.result : undefined); };
                tx.onerror = tx.onabort = function () { reject(tx.error || new Error("db")); };
            });
        });
    }
    function get(id) { return store("readonly", function (s) { return s.get(id); }); }

    /* The list and the database say the same thing: a settings copy put back on another screen brings names without
       their pictures, and one put back after new pictures were added forgets those */
    function agree() {
        return store("readonly", function (s) { return s.getAllKeys(); }).then(function (keys) {
            var mine = list(), kept = mine.filter(function (p) { return keys.indexOf(p.id) !== -1; });
            keys.forEach(function (k) { if (/^w[a-z0-9]+$/.test(String(k)) && !mine.some(function (p) { return p.id === k; })) kept.push({ id: String(k), name: APL.t("My Picture") }); });
            if (kept.length !== mine.length || kept.some(function (p, i) { return p.id !== mine[i].id; })) sys.setPref("userWalls", kept);
            // The wallpaper was one of those with no picture: another one, not a black screen
            var lost = mine.map(function (p) { return p.id; }).filter(function (id) { return keys.indexOf(id) === -1; });
            if (lost.length && APL.wallChange) APL.wallChange.gone(lost);
        }, function () {});
    }

    /* ---------- a picture made the screen's size ----------
       A photo close to the screen's shape is cut to it, a little more off the bottom than the top (faces and the sky are
       up there); a portrait, a square or a panorama is kept whole, and shown over a blurred copy of itself. The phone's
       page does the same sum (phone.js PHONE_PHOTOS). */
    function framed(w, h) {
        var r = w / h, out = { sx: 0, sy: 0, sw: w, sh: h };
        if (r >= 1.25 && r <= 2.2) {
            if (r > W / H) { out.sw = h * W / H; out.sx = (w - out.sw) / 2; } else { out.sh = w * H / W; out.sy = (h - out.sh) * 0.42; }
        }
        var k = Math.min(1, W / out.sw, H / out.sh);
        out.w = Math.round(out.sw * k);
        out.h = Math.round(out.sh * k);
        return out;
    }
    function decode(blob) {
        return new Promise(function (resolve, reject) {
            var url = global.URL.createObjectURL(blob), im = new global.Image();
            im.onload = function () { resolve({ im: im, done: function () { im.onload = im.onerror = null; im.src = ""; global.URL.revokeObjectURL(url); } }); };
            im.onerror = function () { global.URL.revokeObjectURL(url); reject(new Error(APL.t("This picture's format isn't supported here."))); };
            im.src = url;
        });
    }
    function jpeg(c, q) {
        return new Promise(function (resolve, reject) {
            c.toBlob(function (b) { c.width = c.height = 1; if (b) resolve(b); else reject(new Error(APL.t("The picture could not be read."))); }, "image/jpeg", q);
        });
    }
    function smooth(x) { x.imageSmoothingEnabled = true; if ("imageSmoothingQuality" in x) x.imageSmoothingQuality = "high"; return x; }
    /* The picture over the whole of a w x h canvas, its overflow cut */
    function cover(x, im, w, h, iw, ih, up) {
        var k = Math.max(w / iw, h / ih);
        x.drawImage(im, (w - iw * k) / 2, (h - ih * k) * (up === undefined ? 0.5 : up), iw * k, ih * k);
    }

    /* How a camera was held is a number in the file (EXIF). Browsers from 2020 on turn the picture themselves; the ones
       before (Samsung's of 2021, LG's) show it on its side. 1: as it is. */
    var turnsAlone = !!(global.CSS && global.CSS.supports && global.CSS.supports("image-orientation", "from-image"));
    function orientation(bytes) {
        var v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), at = 2, n = v.byteLength;
        try {
            if (v.getUint16(0) !== 0xFFD8) return 1;
            while (at + 4 < n) {
                var mark = v.getUint16(at), size = v.getUint16(at + 2);
                if (mark === 0xFFE1 && v.getUint32(at + 4) === 0x45786966) {
                    var base = at + 10, little = v.getUint16(base) === 0x4949, dir = base + v.getUint32(base + 4, little), count = v.getUint16(dir, little), i;
                    for (i = 0; i < count; i++) if (v.getUint16(dir + 2 + i * 12, little) === 0x0112) return v.getUint16(dir + 10 + i * 12, little) || 1;
                    return 1;
                }
                if ((mark & 0xFF00) !== 0xFF00 || mark === 0xFFDA) return 1;
                at += 2 + size;
            }
        } catch (e) {}
        return 1;
    }
    function turned(im, o) {
        var w = im.naturalWidth, h = im.naturalHeight, side = o >= 5, k = Math.min(1, 2400 / Math.max(w, h)), c = canvas((side ? h : w) * k, (side ? w : h) * k), x = smooth(c.getContext("2d"));
        // The eight ways to hold a camera, as the EXIF standard numbers them
        var m = { 2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h], 5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w] }[o];
        x.scale(k, k);
        if (m) x.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
        x.drawImage(im, 0, 0);
        return c;
    }
    /* { blob, w, h } of the screen's size at most; what already is stays as it came */
    function fit(blob, bytes) {
        return decode(blob).then(function (d) {
            var im = d.im, w = im.naturalWidth, h = im.naturalHeight, o = bytes && !turnsAlone ? orientation(bytes) : 1, from = im;
            if (!w || !h) { d.done(); throw new Error(APL.t("This picture's format isn't supported here.")); }
            if (!bytes && w <= W && h <= H) { d.done(); return { blob: blob, w: w, h: h }; }
            if (o > 1 && o < 9) { from = turned(im, o); w = from.width; h = from.height; }
            var f = framed(w, h), c = canvas(f.w, f.h);
            smooth(c.getContext("2d")).drawImage(from, f.sx, f.sy, f.sw, f.sh, 0, 0, f.w, f.h);
            d.done();
            return jpeg(c, 0.88).then(function (b) { return { blob: b, w: f.w, h: f.h }; });
        });
    }
    function thumbOf(blob) {
        return decode(blob).then(function (d) {
            var c = canvas(TW, TH);
            cover(smooth(c.getContext("2d")), d.im, TW, TH, d.im.naturalWidth, d.im.naturalHeight, 0.35);
            d.done();
            return jpeg(c, 0.82);
        });
    }
    /* A very soft copy of a picture that doesn't fill the screen, for behind it: shrunk to a few points, then grown in
       two steps. A real blur of the whole screen took the processor for a second. */
    function backdrop(im, w, h) {
        var a = canvas(32, 18), b = canvas(240, 135), x;
        cover(smooth(a.getContext("2d")), im, 32, 18, w, h);
        x = smooth(b.getContext("2d"));
        x.drawImage(a, 0, 0, 240, 135);
        x.fillStyle = "rgba(0,0,0,0.42)";
        x.fillRect(0, 0, 240, 135);
        return b;
    }
    function fills(w, h) { var r = w / h; return r > 1.6 && r < 1.95; }

    /* ---------- added, deleted ---------- */
    function full() { return new Error(APL.t("{n} photos are kept at most. Delete some first.", { n: MAX })); }
    /* One after the other: two at once would each see the last free place */
    var line = Promise.resolve();
    function add(blob, name, bytes) {
        var job = line.then(function () {
            if (list().length >= MAX) throw full();
            return fit(blob, bytes).then(function (pic) {
                return thumbOf(pic.blob).then(function (thumb) {
                    var id = "w" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
                    return store("readwrite", function (s) { s.put({ blob: pic.blob, thumb: thumb, w: pic.w, h: pic.h, t: Date.now() }, id); }).then(function () {
                        var mine = list().filter(function (p) { return p.id !== id; });
                        mine.unshift({ id: id, name: String(name || "").replace(/[.][^.]+$/, "").slice(0, 40) || APL.t("My Picture"), w: pic.w, h: pic.h });
                        sys.setPref("userWalls", mine);
                        refresh();
                        return id;
                    }, function (e) {
                        throw new Error(e && e.name === "QuotaExceededError" ? APL.t("There is no room left on the screen for more photos.") : APL.t("The picture could not be kept."));
                    });
                });
            });
        });
        line = job.then(function () {}, function () {});
        return job;
    }
    function remove(ids) {
        return store("readwrite", function (s) { ids.forEach(function (id) { s["delete"](id); }); }).then(function () {
            sys.setPref("userWalls", list().filter(function (p) { return ids.indexOf(p.id) === -1; }));
            if (APL.wallChange) APL.wallChange.gone(ids);
            ids.forEach(drop);
        }, function () { throw new Error(APL.t("The photo could not be deleted.")); });
    }

    /* ---------- as a wallpaper ---------- */
    var urls = {}, loading = {};
    function drop(id) { if (urls[id]) { try { global.URL.revokeObjectURL(urls[id]); } catch (e) {} delete urls[id]; } }
    /* The others' addresses given back, once the fade to this one is over */
    function keepOnly(id) { global.setTimeout(function () { Object.keys(urls).forEach(function (k) { if (k !== id && k !== (APL.wallChange && APL.wallChange.photo())) drop(k); }); }, 4000); }
    function loadWall(id) {
        if (urls[id]) return Promise.resolve(urls[id]);
        if (loading[id]) return loading[id];
        loading[id] = get(id).then(function (r) {
            if (!r || !r.blob) throw new Error("gone");
            return decode(r.blob).then(function (d) {
                var w = d.im.naturalWidth, h = d.im.naturalHeight, c, x, k;
                if (fills(w, h)) { d.done(); return r.blob; }
                c = canvas(W, H); x = smooth(c.getContext("2d")); k = Math.min(W / w, H / h);
                x.drawImage(backdrop(d.im, w, h), 0, 0, W, H);
                x.drawImage(d.im, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
                d.done();
                return jpeg(c, 0.9);
            });
        }).then(function (blob) { delete loading[id]; urls[id] = global.URL.createObjectURL(blob); return urls[id]; },
                function (e) { delete loading[id]; if (e && e.message === "gone") agree(); throw e; });
        return loading[id];
    }
    var missing = {};
    function wallUrl(id) {
        if (urls[id]) return urls[id];
        // Asked again at every draw of the Home Screen: once is enough for a picture that has gone
        if (!loading[id] && !missing[id]) loadWall(id).then(function () { if (APL.restyleArt) APL.restyleArt(); }, function () { missing[id] = true; });
        return "";
    }

    /* ---------- from the phone ----------
       { type: "photo", id, name, n, of, part, parts, data }: photo n of a batch, in base64 pieces, so no message is ever
       big (each server and each platform's way back to the page has its own limit). */
    var PIECES = 12, PIECE_MAX = 400000, coming = null, batch = { got: 0, bad: 0 };
    function receive(o, say) {
        var part = o.part | 0, parts = o.parts | 0, n = o.n | 0, of = o.of | 0;
        if (typeof o.data !== "string" || o.data.length > PIECE_MAX || parts < 1 || parts > PIECES || part < 0 || part >= parts) return;
        if (n <= 1 && part === 0 && !(coming && coming.id === o.id)) batch = { got: 0, bad: 0 };
        if (!coming || coming.id !== o.id) coming = { id: o.id, parts: [], got: 0 };
        if (coming.parts[part] !== undefined) return;
        coming.parts[part] = o.data;
        coming.got++;
        say(APL.t("Photo {n} of {total}…", { n: n, total: of }));
        if (coming.got < parts) return;
        var text = coming.parts.join(""), name = String(o.name || ""), mine = batch, last = n >= of;
        coming = null;
        function end() {
            if (!last) return;
            say((mine.got === 1 ? APL.t("1 photo added.") : APL.t("{n} photos added.", { n: mine.got })) + (mine.bad && mine.why ? " " + mine.why : ""), true);
        }
        if (!text) { line.then(end); return; }                    // one the phone could not read itself: it says so there
        var bin, bytes, i;
        try { bin = global.atob(text); } catch (e) { bin = ""; }
        bytes = new global.Uint8Array(bin.length);
        for (i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        add(new global.Blob([bytes], { type: "image/jpeg" }), name).then(function () { mine.got++; }, function (e) { mine.bad++; mine.why = e && e.message; }).then(end);
    }

    /* ---------- from a USB stick (Samsung) ---------- */
    function fromUsb(file) {
        if (list().length >= MAX) return Promise.reject(full());
        return APL.wallpapers.readUsb(file).then(function (bytes) { return add(new global.Blob([bytes]), file.name, bytes); });
    }
    /* Every picture of the stick, until there is no more room */
    function allFromUsb(files, say) {
        var i = 0, got = 0, why = "";
        return (function next() {
            if (i >= files.length || list().length >= MAX) return Promise.resolve({ got: got, why: i < files.length ? full().message : got ? "" : why });
            var f = files[i++];
            say(i, files.length);
            return fromUsb(f).then(function () { got++; }, function (e) { why = e && e.message; }).then(next);
        })();
    }

    /* ---------- the page of photos ---------- */
    var root = null, titleEl, countEl, gridEl, emptyEl, nav = null, open = false, thumbs = [], tiles = [];
    function build() {
        root = el("section", "photos");
        titleEl = el("h1", "photos__title", APL.t("My Photos"));
        countEl = el("p", "photos__count");
        gridEl = el("div", "photos__grid");
        emptyEl = el("p", "photos__empty", APL.t("Your photos, as the wallpaper and the screen saver. They stay on this screen."));
        [titleEl, countEl, gridEl, emptyEl].forEach(function (e) { root.appendChild(e); });
        document.body.appendChild(root);
        nav = new APL.Nav({
            onFocus: function (i, t) { APL.slidePage([titleEl, countEl, gridEl], gridEl, t); },
            onSelect: function (i, t) { act(t); },
            canHold: function () { return true; },
            onLongPress: function (i, t) { act(t); },
            onBack: close
        });
    }
    function act(t) {
        if (!t) return;
        if (t._add) { if (APL.phone) APL.phone.open("photos"); return; }
        var p = t._photo;
        APL.contextMenu.open(t.querySelector(".photo__pic"), [
            { label: APL.t("Use as Wallpaper"), icon: "photo", run: function () { asWallpaper(p); } },
            { label: APL.t("Delete"), icon: "trash", destructive: true, run: function () { forget([p.id]); } },
            { label: APL.t("Delete All"), icon: "trash", destructive: true, run: askAll }
        ]);
    }
    function asWallpaper(p) {
        delete missing[p.id];
        if (APL.wallChange) APL.wallChange.choose("user:" + p.id);
        APL.toast(APL.t("Wallpaper: {name}", { name: p.name }), true);
    }
    function forget(ids) {
        remove(ids).then(function () { draw(nav.index); }, function (e) { APL.toast(e.message); });
    }
    function askAll() {
        APL.alert({ title: APL.t("Delete All Photos?"), message: APL.t("They are deleted from this screen. The ones on your phone stay there."), focus: 0,
                    buttons: [{ label: APL.t("Cancel") }, { label: APL.t("Delete All"), destructive: true, run: function () { forget(list().map(function (p) { return p.id; })); } }] });
    }
    function letGo() { thumbs.forEach(function (u) { global.URL.revokeObjectURL(u); }); thumbs = []; }
    function tile(cls) { var t = el("div", "photo " + (cls || "")), pic = el("div", "photo__pic"); t.appendChild(pic); gridEl.appendChild(t); return t; }
    function draw(at) {
        var mine = list(), add;
        letGo();
        gridEl.innerHTML = "";
        tiles = [];
        if (APL.phone && APL.phone.available()) {
            add = tile("photo--add");
            add._add = true;
            add.firstChild.innerHTML = APL.icon("phone", 58, 1.6);
            add.firstChild.appendChild(el("span", "photo__label", APL.t("Add From Your Phone")));
            tiles.push(add);
        }
        mine.forEach(function (p) {
            var t = tile();
            t._photo = p;
            tiles.push(t);
        });
        countEl.textContent = mine.length ? APL.t("{n} of {total}", { n: mine.length, total: MAX }) : "";
        emptyEl.style.display = mine.length ? "none" : "";
        nav.setTiles(tiles);
        if (tiles.length) nav.focus(Math.max(0, Math.min(at || 0, tiles.length - 1)));
        fill(tiles.filter(function (t) { return t._photo; }));
    }
    /* The small pictures, one after the other: sixty reads at once held the page */
    function fill(waiting) {
        var t = waiting.shift();
        if (!t || !open) return;
        if (tiles.indexOf(t) === -1) return;                      // the page was drawn again meanwhile
        get(t._photo.id).then(function (r) {
            if (!open || tiles.indexOf(t) === -1 || !r) return;
            var url = global.URL.createObjectURL(r.thumb || r.blob), im = el("img", "photo__img");      // no small one: added before 2.0
            thumbs.push(url);
            im.alt = "";
            im.onload = function () { im.classList.add("is-in"); };
            im.src = url;
            t.firstChild.appendChild(im);
        }).then(function () { fill(waiting); }, function () { fill(waiting); });
    }
    function show() {
        if (open) return;
        if (!root) build();
        open = true;
        root.classList.add("is-open");
        document.body.classList.add("has-photos");
        APL.pushNav(nav);
        draw(0);
        agree().then(function () { if (open && list().length !== tiles.filter(function (t) { return t._photo; }).length) draw(nav.index); });
    }
    /* Photos arriving from the phone, with the page open behind its panel */
    var again = 0;
    function refresh() {
        if (!open) return;
        clearTimeout(again);
        again = global.setTimeout(function () { if (open) draw(nav.index); }, 700);
    }
    function close() {
        if (!open) return;
        open = false;
        letGo();
        gridEl.innerHTML = "";
        tiles = [];
        root.classList.remove("is-open");
        document.body.classList.remove("has-photos");
        APL.popNav(nav);
        if (APL.settings && APL.settings.isOpen() && APL.settings.refresh) APL.settings.refresh();
    }

    /* My Photos was chosen (wallpaper, screen saver) and there is none yet: how to add some */
    function askForSome() {
        var buttons = [{ label: APL.t("Not Now") }];
        if (APL.phone && APL.phone.available()) buttons.unshift({ label: APL.t("Add From Your Phone"), run: function () { APL.phone.open("photos"); } });
        APL.alert({ title: APL.t("No Photos Yet"), message: APL.t("Add some from your phone or a USB stick: Settings › Appearance › My Photos."), buttons: buttons });
    }

    APL.photos = {
        MAX: MAX, W: W, H: H, open: show, close: close, isOpen: function () { return open; }, list: list, has: has, get: get, add: add, remove: remove, agree: agree,
        left: function () { return Math.max(0, MAX - list().length); }, receive: receive, fromUsb: fromUsb, allFromUsb: allFromUsb,
        wallUrl: wallUrl, loadWall: loadWall, keepOnly: keepOnly, askForSome: askForSome, backdrop: backdrop, fills: fills
    };
})(window);
