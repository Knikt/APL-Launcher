/* ============================================================
   museumsaver.js - Museum, a screen saver (2.1, Supporter).

   One painting at a time, with its label: title, artist, year, museum. The
   ones as wide as the screen fill it; the others hang whole on a wall in a tone
   of their own, with a thin mat, their label beside or under them. They fade
   into one another at the pace chosen in Settings, and get darker in the
   evening.

   The Cleveland Museum of Art, Open Access API, version 5 (https and no key,
   https://openaccess-api.clevelandart.org/api/docs, read on 29/12/2026): its
   data and the works marked CC0 are free of rights, for any use. Only those are
   asked for, and each answer is checked again here. Its name is written on the
   label as the source; its logo is never shown.

   Little is asked: one page of a room a day, another one the day after, and one
   picture per painting. All of it is kept on this screen (IndexedDB, 24
   pictures at most, the oldest leaves first), so the saver goes on without a
   network. The museum's picture server lets a page show its pictures and not
   read them: they come through the launcher's helper on the screen, which can
   (service.js, Program.cs, LG's service). Without it they are shown straight
   from the museum, and not kept.

   APL.museum.prepare()      asks for the room of Settings ahead of time
   APL.museum.wide(id)       a painting for the wallpaper (museumwall.js)
   APL.saverScenes.museum    the scene of screensaver.js
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var scenes = APL.saverScenes = APL.saverScenes || {};
    var API = "https://openaccess-api.clevelandart.org/api/artworks/";
    var CDN = "https://openaccess-cdn.clevelandart.org/", ADDRESS = /^https:\/\/openaccess-cdn\.clevelandart\.org\/([\w.-]{1,60}\/[\w.-]{1,80}\.jpg)$/;
    var FIELDS = "id,accession_number,share_license_status,title,creation_date,creators,culture,images,description";
    var MUSEUM = "The Cleveland Museum of Art";
    var MIN = 60000, DAY = 86400000, W = 1920, H = 1080, PICS = 24, FADE = 2600;
    var PATIENCE = 25000, LIST_TIME = 60000, PIC_TIME = 40000, SIDE = 10;           // SIDE: minutes on one side of the wall

    function T(s, v) { return APL.t(s, v); }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function h(cls, text) { var e = document.createElement("div"); e.className = cls; if (text) e.textContent = text; return e; }
    function number(v) { var n = parseInt(v, 10); return n > 0 && n < 30000 ? n : 0; }
    function words(v, max) { var s = String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim(); return s.length > max ? s.slice(0, max - 1).trim() + "\u2026" : s; }

    /* ---------- the rooms ---------- */
    var PAINTERS = /Monet|Renoir|Degas|Pissarro|Sisley|Morisot|Caillebotte|Bazille|Guillaumin|Manet|Cezanne|C\u00e9zanne|van Gogh|Gauguin|Seurat|Signac|Boudin|Jongkind|Cross\b|Hayet|Maufra|Le Sidaner|Raffa\u00eblli|Toulouse-Lautrec|Guillaume Martin/;
    var ROOMS = {
        best: { type: "Painting", highlight: 1, limit: 100 },
        impressionists: { type: "Painting", department: "Modern European Painting and Sculpture", created_after: 1860, created_before: 1926, limit: 200, only: PAINTERS },
        landscapes: { type: "Painting", q: "landscape", limit: 200 },
        portraits: { type: "Painting", q: "portrait", limit: 200 },
        japan: { type: "Print", department: "Japanese Art", limit: 200, whole: true },
        all: { type: "Painting", limit: 200, anywhere: 3600 }                        // some 4,000 of them: the first page of a screen is any of them
    };
    function room() { var r = sys.pref("museumRoom"); return ROOMS[r] ? r : "best"; }
    function address(id, skip) {
        var r = ROOMS[id], q = ["cc0=1", "has_image=1", "fields=" + FIELDS];
        ["type", "department", "q", "highlight", "created_after", "created_before", "limit"].forEach(function (k) { if (r[k] !== undefined) q.push(k + "=" + encodeURIComponent(r[k])); });
        if (skip) q.push("skip=" + skip);
        return API + "?" + q.join("&");
    }
    /* The same choice as for the Top Shelf (Family Friendly): what the title says is left out, and what only the museum's
       own text says ("In the Waves" is a nude, and its title does not tell) */
    var GROWN = /\b(nudes?|naked|bathers?|bathing|venus|leda|susanna|erotic|courtesans?|lovers?|love-?making|rape|consort|nymphs?|satyrs?|brothel|beheading|beheaded|massacre|martyrdom|cupid|psyche|eve|three graces|lucretia|bacchan\w*|bacchus|diana|actaeon|judith|holofernes|salome|odalisques?|in the waves|pleasures?|yoshiwara|flirtatious|abalone|bath|bathhouse|cleaning combs|crucifixion|sacrifice of isaac|perseus|wrestlers|suicide|murder\w*)\b|\bdana[e\u00eb]/i;
    var TOLD = /\b(nudes?|nudity|naked|undress\w*|erotic\w*|sexual\w*|genitals?|prostitut\w*|courtesans?|brothels?|behead\w*|massacre\w*|tortur\w*|murder\w*|corpses?|suicide|rape[ds]?)\b/i;
    function grown(i) { return !!i.g || GROWN.test(i.t); }
    if (global.APL_STORE) delete ROOMS.all;          // a store's package is for all ages: nobody has looked at those 4,000

    /* Prints and leaves of a book have borders and writing up to their edges: whole, always */
    var LEAF = /\b(folio|leaf|page|album|scroll|screen)\b/i;

    /* One answer into what is kept of it. Anything missing, odd or not CC0 is left out. */
    function read(x, room) {
        var only = room && room.only;
        if (!x || typeof x !== "object" || x.share_license_status !== "CC0" || !x.images) return null;
        function pic(o) {
            var m = o && ADDRESS.exec(String(o.url || "")), a = o && number(o.width), b = o && number(o.height);
            return m && a && b ? { u: m[1], w: a, h: b, s: parseInt(o.filesize, 10) || 0 } : null;
        }
        var web = pic(x.images.web), print = pic(x.images.print), title = words(x.title, 240), who = [], ratio;
        if (!web || !title) return null;
        ratio = web.w / web.h;
        if (ratio < 0.45 || ratio > 2.6) return null;                               // scrolls and banners: a thread on a TV
        (Array.isArray(x.creators) ? x.creators : []).slice(0, 2).forEach(function (c) {
            var d = c && words(c.description, 120), q = c && words(c.qualifier, 40);
            if (!d || (who.length && !/\(/.test(d)) || /publish/i.test(c.role || "")) return;
            who.push(q && q !== "and" ? q.charAt(0).toUpperCase() + q.slice(1) + " " + d : d);
        });
        if (only && (!who.length || !only.test(who[0]) || /imitator|copy|follower/i.test(who[0]))) return null;
        return { i: words(x.id, 20), t: title, g: TOLD.test(String(x.description || "")) ? 1 : 0, n: !!(room && room.whole) || LEAF.test(title), a: who.join("\n") || words(Array.isArray(x.culture) ? x.culture[0] : x.culture, 90), d: words(x.creation_date, 60), r: ratio, w: web,
                 p: print && print.s <= 9e6 && Math.abs(print.w / print.h / ratio - 1) < 0.03 ? print : null };
    }
    function shuffled(l) {
        l = l.slice();
        for (var i = l.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = l[i]; l[i] = l[j]; l[j] = x; }
        return l;
    }
    /* A TV lies on its side: two wide ones for each tall one, as long as there are */
    function hung(items) {
        var wide = shuffled(items.filter(function (i) { return i.r >= 1.1; })), tall = shuffled(items.filter(function (i) { return i.r < 1.1; })), out = [];
        while (wide.length || tall.length) out = out.concat(wide.splice(0, 2), tall.splice(0, 1));
        return out;
    }

    /* ---------- kept on this screen ---------- */
    var opened = null;
    function base() {
        if (opened) return opened;
        opened = new Promise(function (yes, no) {
            var q;
            try { q = global.indexedDB.open("apl-museum", 1); } catch (e) { no(e); return; }
            q.onupgradeneeded = function () { q.result.createObjectStore("rooms"); q.result.createObjectStore("pics"); };
            q.onsuccess = function () { var d = q.result; d.onclose = function () { opened = null; }; d.onversionchange = function () { opened = null; d.close(); }; yes(d); };
            q.onerror = q.onblocked = function () { no(new Error("storage")); };
        });
        opened.catch(function () { opened = null; });
        return opened;
    }
    /* run(store) gives a request; the answer is its result, null when nothing can be kept here */
    function store(name, mode, run) {
        return base().then(function (d) {
            return new Promise(function (yes, no) {
                var t = d.transaction(name, mode), q = run(t.objectStore(name));
                t.oncomplete = function () { yes(q ? q.result : null); };
                t.onerror = t.onabort = function () { no(new Error("storage")); };
            });
        }).catch(function () { return null; });
    }
    function get(name, key) { return store(name, "readonly", function (s) { return s.get(key); }); }
    function put(name, key, v) { return store(name, "readwrite", function (s) { return s.put(v, key); }); }

    /* A picture is kept with what its label says. Over the limit, the ones shown the longest ago leave. */
    function keepPic(item, id, blob) {
        return put("pics", item.i, { item: item, room: id, blob: blob, at: Date.now() }).then(function () { return kept(); }).then(function (all) {
            all.sort(function (a, b) { return b.at - a.at; }).slice(PICS).forEach(function (p) { store("pics", "readwrite", function (s) { return s.delete(p.item.i); }); });
        });
    }
    function kept() { return store("pics", "readonly", function (s) { return s.getAll(); }).then(function (l) { return (l || []).filter(function (p) { return p && p.item && p.blob; }); }); }

    /* ---------- what is asked ---------- */
    /* Every request has an end: slow (this server has taken more than a minute), cut or refused, it is the same */
    function ask(url, ms, how, mine) {
        var stop = global.AbortController ? new AbortController() : null, id = 0;
        if (mine) mine.cut = function () { if (stop) stop.abort(); };
        return Promise.race([
            fetch(url, { signal: stop ? stop.signal : undefined, credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) { if (!r.ok) throw new Error("answer " + r.status); return r[how](); }),
            new Promise(function (yes, no) { id = global.setTimeout(function () { if (stop) stop.abort(); no(new Error("time")); }, ms); })
        ]).then(function (v) { global.clearTimeout(id); return v; }, function (e) { global.clearTimeout(id); throw e; });
    }
    var asking = {}, refused = {};
    /* A room's page: the one of the day, or the next. A failure is not tried again for five minutes. */
    function fetchRoom(id, before) {
        if (asking[id]) return asking[id];
        if (refused[id] && Math.abs(Date.now() - refused[id]) < 5 * MIN) return Promise.reject(new Error("later"));
        var r = ROOMS[id], skip = before ? before.skip + r.limit : r.anywhere ? Math.floor(Math.random() * r.anywhere) : 0;
        if (before && skip >= before.total) skip = 0;
        asking[id] = ask(address(id, skip), LIST_TIME, "text").then(function (text) {
            if (text.length > 4e6) throw new Error("size");
            var d = JSON.parse(text), items = (d && Array.isArray(d.data) ? d.data : []).map(function (x) { try { return read(x, r); } catch (e) { return null; } }).filter(Boolean);
            if (!items.length) throw new Error("empty");
            var rec = { at: Date.now(), skip: skip, total: number(d.info && d.info.total) || items.length, items: hung(items), pos: 0 };
            return put("rooms", id, rec).then(function () { return rec; });
        });
        asking[id].then(function () { asking[id] = refused[id] = null; }, function () { asking[id] = null; refused[id] = Date.now(); });
        return asking[id];
    }
    /* The kept page at once, whatever its age: a day old, the next one is asked for behind it */
    function open(id) {
        return get("rooms", id).then(function (rec) {
            if (!rec || !Array.isArray(rec.items) || !rec.items.length) return fetchRoom(id, null);
            if (Math.abs(Date.now() - rec.at) > DAY) fetchRoom(id, rec).catch(function () {});
            return rec;
        });
    }

    /* ---------- a picture ---------- */
    /* It opens on the first ask and may take ten seconds to say it isn't there: a painting waits three for it at most,
       and is shown straight from the museum meanwhile. Its answer still counts for the next one; no answer is asked again. */
    var relay = { asking: null, base: "", said: false, old: false }, HELPER_TIME = 3000;
    function helper(patient) {
        if (relay.base || relay.old) return Promise.resolve(relay.base);
        if (!relay.asking) {
            relay.asking = (sys.aerialBase ? sys.aerialBase() : Promise.resolve(null)).then(function (b) { return b || ""; }, function () { return ""; }).then(function (b) {
                relay.asking = null;
                relay.said = true;
                return relay.base = /\/aerial\/$/.test(b) ? b.replace(/aerial\/$/, "museum/") : "";
            });
        }
        if (patient) return relay.asking;
        return new Promise(function (yes) {
            var id = global.setTimeout(function () { yes(""); }, HELPER_TIME);
            relay.asking.then(function (b) { global.clearTimeout(id); yes(b); });
        });
    }
    var direct = true;                                        // Android's page may read it; elsewhere refused once, not tried again
    function bytes(path, mine) {
        function good(b) { if (!b || b.size < 2000 || b.size > 12e6 || (b.type && b.type.indexOf("image/") !== 0)) throw new Error("not a picture"); return b; }
        return (direct ? ask(CDN + path, PIC_TIME, "blob", mine).then(good).catch(function (e) { if (!mine.off) direct = false; throw e; }) : Promise.reject(new Error("refused"))).catch(function () {
            if (mine.off) throw new Error("off");
            return helper(mine.patient).then(function (b) {
                if (!b) throw new Error("no helper");
                return ask(b + path, PIC_TIME, "blob", mine).then(good).catch(function (e) { if (/answer/.test(e.message)) { relay.base = ""; relay.old = true; } throw e; });      // a helper of before 2.1
            });
        });
    }
    function image(src, ms) {
        return new Promise(function (yes, no) {
            var i = new Image(), id = global.setTimeout(function () { i.onload = i.onerror = null; i.src = ""; no(new Error("time")); }, ms);
            i.onload = function () {
                global.clearTimeout(id);
                if (!i.naturalWidth) { no(new Error("empty")); return; }
                (i.decode ? i.decode() : Promise.resolve()).then(function () { yes(i); }, function () { no(new Error("not a picture")); });       // off the page's own thread
            };
            i.onerror = function () { global.clearTimeout(id); no(new Error("picture")); };
            i.referrerPolicy = "no-referrer";
            i.src = src;
        });
    }
    function ofBlob(b) {
        var u = URL.createObjectURL(b);
        return image(u, PIC_TIME).then(function (i) { i._free = function () { URL.revokeObjectURL(u); i.src = ""; }; return i; }, function (e) { URL.revokeObjectURL(u); throw e; });
    }
    function plain(path) { return image(CDN + path, PIC_TIME).then(function (i) { i._free = function () { i.src = ""; }; return i; }); }

    /* Where it goes: full when the screen cuts an eighth of it at most, else whole, its label beside it, or under the very wide ones */
    function place(item) {
        var r = item.r;
        if (!item.n && r >= 1.56 && r <= 2.02) return { how: "full", w: W + 40, h: H + 22 };
        if (r > 1.88) { var w = Math.round(Math.min(1640, (item.t.length > 62 || item.a.indexOf("\n") > 0 ? 685 : 760) * r)); return { how: "over", w: w, h: Math.round(w / r) }; }
        var b = Math.min(850, 1240 / r);
        return { how: "side", w: Math.round(b * r), h: Math.round(b) };
    }
    function file(item, at) { return item.p && at.w > item.w.w * 1.25 ? item.p : item.w; }
    /* Its picture: kept, else fetched and kept, else shown from the museum */
    function picture(item, id, mine) {
        var at = place(item), path = file(item, at).u;
        return get("pics", item.i).then(function (p) {
            if (p && p.blob) return ofBlob(p.blob).then(function (i) { put("pics", item.i, { item: p.item, room: p.room, blob: p.blob, at: Date.now() }); return i; });
            throw new Error("not kept");
        }).catch(function () {
            if (mine.off) throw new Error("off");
            return bytes(path, mine).then(function (b) { return ofBlob(b).then(function (i) { return smaller(b, i, at).then(function (s) { keepPic(item, id, s); return i; }); }); });
        }).catch(function () {
            if (mine.off) throw new Error("off");
            return plain(path);
        });
    }
    /* A large print (3400 pixels, up to 9 MB) is kept as large as it is shown */
    function smaller(b, i, at) {
        if (b.size < 9e5) return Promise.resolve(b);
        return new Promise(function (yes) {
            var c = document.createElement("canvas"), k = Math.max(at.w / i.naturalWidth, at.h / i.naturalHeight);
            if (k >= 1) { yes(b); return; }
            c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k);
            c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
            c.toBlob(function (s) { c.width = c.height = 0; yes(s || b); }, "image/jpeg", 0.88);
        });
    }

    /* ---------- on the wall ---------- */
    /* The wall: the painting's own tone, dark and soft. Made by drawing only (the tone kept, its light replaced):
       a picture the page may show but not read gives one too. */
    function tone(img) {
        var n = 64, a = document.createElement("canvas"), b = document.createElement("canvas"), x, y;
        a.width = a.height = b.width = b.height = 64;
        x = a.getContext("2d"); y = b.getContext("2d");
        x.drawImage(img, 0, 0, 64, 64);
        while (n > 1) { y.clearRect(0, 0, 64, 64); y.drawImage(a, 0, 0, n, n, 0, 0, n / 2, n / 2); x.clearRect(0, 0, 64, 64); x.drawImage(b, 0, 0, n / 2, n / 2, 0, 0, n / 2, n / 2); n /= 2; }
        b.width = b.height = 2;
        y.fillStyle = "#38383a";
        y.fillRect(0, 0, 2, 2);
        y.globalCompositeOperation = "color";
        y.globalAlpha = 0.62;
        y.drawImage(a, 0, 0, 1, 1, 0, 0, 2, 2);
        a.width = a.height = 0;
        b.className = "mus__wall";
        return b;
    }
    /* A little grain, or a dark wall shows rings on a TV: 256 shades are few for so soft a light */
    var grain = "";
    function grained(e) {
        if (!grain) {
            var c = document.createElement("canvas"), x = c.getContext("2d"), d, i, v;
            c.width = c.height = 128;
            d = x.createImageData(128, 128);
            for (i = 0; i < d.data.length; i += 4) { v = Math.random() < 0.5 ? 0 : 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = Math.floor(Math.random() * (v ? 5 : 14)); }
            x.putImageData(d, 0, 0);
            grain = "url(" + c.toDataURL() + ")";
            c.width = c.height = 0;
        }
        e.style.backgroundImage = grain + "," + LIGHT;
        return e;
    }
    var LIGHT = "radial-gradient(1300px 900px at 50% 34%, rgba(255,244,224,0.13), rgba(0,0,0,0) 70%),linear-gradient(180deg, rgba(0,0,0,0) 60%, rgba(0,0,0,0.34))";
    function label(item) {
        var l = h("mus__label"), who = item.a.split("\n");
        l.appendChild(h("mus__title" + (item.t.length > 90 ? " is-long" : ""), item.t));
        // "Claude Monet (French, 1840-1926)": the name, and the rest under it
        who.forEach(function (w) {
            var m = /^(.+?)\s*\(([^()]+)\)$/.exec(w);
            if (w) l.appendChild(h("mus__who", m ? m[1] : w));
            if (m) l.appendChild(h("mus__life", m[2]));
        });
        if (item.d) l.appendChild(h("mus__when", item.d));
        l.appendChild(h("mus__where", MUSEUM));
        return l;
    }
    function hang(img, item, side) {
        var at = place(item), e = h("mus__one is-" + at.how + (side ? " is-right" : "")), c = document.createElement("canvas"), x, k, sw, sh, mat, z = h("mus__zoom");
        c.width = at.w; c.height = at.h;
        x = c.getContext("2d");
        x.imageSmoothingQuality = "high";
        k = Math.max(at.w / img.naturalWidth, at.h / img.naturalHeight);
        sw = at.w / k; sh = at.h / k;
        x.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, at.w, at.h);
        if (at.how === "full") { z.appendChild(c); e.appendChild(z); e.appendChild(h("mus__shade")); }
        else {
            e.appendChild(tone(img));
            e.appendChild(grained(h("mus__light")));
            mat = h("mus__mat");
            mat.style.width = at.w + "px"; mat.style.height = at.h + "px";
            mat.appendChild(c);
            z.appendChild(mat);
            e.appendChild(z);
            z.style.width = at.w + 44 + "px";
        }
        e._pic = c; e._how = at.how; e._zoom = z;
        e._label = e.appendChild(label(item));
        if (img._free) img._free();
        return e;
    }
    function release(e) {
        if (!e) return;
        if (e.parentNode) e.parentNode.removeChild(e);
        [].forEach.call(e.querySelectorAll("canvas"), function (c) { c.width = c.height = 0; });
    }

    /* ---------- the scene ---------- */
    var up = null;
    function after(s, ms, f) { var id = global.setTimeout(function () { s.timers.splice(s.timers.indexOf(id), 1); if (up === s) f(); }, ms); s.timers.push(id); return id; }
    function every() { return clamp(parseInt(sys.pref("museumEvery"), 10) || 10, 1, 120); }
    function wave(n, size) { var m = n % (2 * size); return m < size ? m : 2 * size - m; }
    function shift(s) { s.move.style.transform = "translate3d(" + (wave(s.n * 3, 36) - 18) + "px," + (wave(s.n * 2 + 7, 20) - 10) + "px,0)"; }

    function show(s, img, item) {
        var old = s.on, e = hang(img, item, s.side = !s.side);
        s.item = item; s.since = 0; s.sideFor = 0;
        s.on = e; s.scale = 0;
        if (s.waits) { s.move.removeChild(s.waits); s.waits = null; }
        s.move.appendChild(e);
        void e.offsetWidth;
        e.classList.add("is-on");
        if (old) { old.classList.add("is-off"); s.old = old; after(s, FADE + 100, function () { release(old); if (s.old === old) s.old = null; }); }
        speak(s);
    }
    /* Over a painting that fills the screen the label comes and goes; on the wall it stays */
    function speak(s) {
        var e = s.on;
        if (!e || e._how !== "full") return;
        e.classList.add("is-named");
        after(s, 25000, function () { e.classList.remove("is-named"); });
    }

    /* The next one, up to three tries; then what is kept here; then, with nothing up, the screen saver without a network */
    function next(s) {
        if (s.busy) return;
        s.busy = true;
        var id = s.room, tries = 0;
        function done(img, item) { if (up !== s) { if (img._free) img._free(); return; } s.busy = false; show(s, img, item); }
        function one(rec) {
            if (up !== s) throw new Error("off");
            var item = rec.items[rec.pos % rec.items.length], skips = 0, family = sys.pref("shelfFamily");
            while (skips++ < rec.items.length && ((family && grown(item)) || (s.item && s.item.i === item.i && rec.items.length > 1))) { rec.pos++; item = rec.items[rec.pos % rec.items.length]; }
            rec.pos = (rec.pos + 1) % rec.items.length;
            put("rooms", id, rec);
            return picture(item, id, s.mine).then(function (i) { done(i, item); }, function (e) { if (up !== s || ++tries >= 3) throw e; return one(rec); });
        }
        open(id).then(one).catch(function () {
            if (up !== s) return null;
            return kept().then(function (all) {
                var here = all.filter(function (p) { return p.room === id; }), l = (here.length > 1 ? here : all).filter(function (p) { return !s.item || p.item.i !== s.item.i; });
                l = l.filter(function (p) { return !sys.pref("shelfFamily") || !grown(p.item); }).sort(function (a, b) { return a.at - b.at; });
                if (!l.length) throw new Error("nothing");
                return ofBlob(l[0].blob).then(function (i) { put("pics", l[0].item.i, { item: l[0].item, room: l[0].room, blob: l[0].blob, at: Date.now() }); done(i, l[0].item); });
            });
        }).catch(function () {
            if (up !== s) return;
            s.busy = false;
            if (!s.on) give(s);                               // one is up: it stays, and the next turn tries again
        });
    }
    function give(s) { var fail = s.fail; if (s.gave) return; s.gave = true; scenes.museum.stop(); if (fail) fail(); }

    function dusk(s) { s.dusk.style.opacity = (APL.nightfall ? APL.nightfall(sys.pref("saverNight")) * 0.52 : 0).toFixed(2); }
    /* Once a minute: a few pixels aside, the evening, and the painting's turn */
    function minute(s) {
        after(s, MIN - Date.now() % MIN + 20, function () { minute(s); });
        if (s.first) { s.first = false; return; }
        s.n++;
        shift(s);
        dusk(s);
        if (!s.on) return;
        s.since++; s.sideFor++;
        if (s.since >= every()) { next(s); return; }
        if (s.on._how === "full") { if (s.since % 5 === 0) speak(s); return; }
        if (s.sideFor < SIDE) return;
        // A long pace: every ten minutes it hangs on the other side
        s.sideFor = 0;
        var e = s.on;
        e.classList.add("is-moving");
        after(s, 1500, function () { s.side = !s.side; e.classList.toggle("is-right", s.side); e.classList.remove("is-moving"); });
    }
    /* Closer by a twentieth over its whole time, in steps too small to see: no animation runs */
    function zoom(s) {
        after(s, 500, function () { zoom(s); });
        if (!s.on) return;
        s.scale = Math.min(1, s.scale + 500 / (every() * MIN));
        s.on._zoom.style.transform = "scale(" + (1 + s.scale * (s.on._how === "full" ? 0.07 : 0.035)).toFixed(5) + ")";
    }

    scenes.museum = {
        bare: true,                                              // its own label, no corner clock (screensaver.js)
        ready: function () { return true; },
        start: function (stage, fail) {
            this.stop();
            var s = up = { el: h("mus"), move: h("mus__move"), dusk: h("mus__dusk"), room: room(), timers: [], n: Math.floor(Math.random() * 40), side: Math.random() < 0.5, first: true,
                           fail: fail, mine: { off: false, cut: null }, on: null, old: null, item: null, scale: 0, since: 0, sideFor: 0 };
            s.el.appendChild(s.move); s.el.appendChild(s.dusk);
            stage.appendChild(s.el);
            shift(s); dusk(s);
            after(s, PATIENCE, function () { if (!s.on) give(s); });        // the answer still comes in behind, for the next time
            // The very first time, or a slow answer: a word after a while, not only black
            after(s, 4000, function () { if (!s.on) { s.waits = h("mus__wait", T("One moment\u2026")); s.move.appendChild(s.waits); } });
            minute(s);
            if (sys.pref("museumZoom") && !(scenes.calm && scenes.calm())) zoom(s);
            next(s);
        },
        stop: function () {
            var s = up;
            up = null;
            if (!s) return;
            s.timers.forEach(global.clearTimeout);
            s.timers = [];
            s.mine.off = true;
            if (s.mine.cut) s.mine.cut();
            release(s.on); release(s.old);
            s.on = s.old = null;
            if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
        }
    };

    /* Chosen in Settings: the room's page and its first picture come now, not in front of an empty wall */
    function prepare() {
        var id = room(), mine = { off: false, patient: true };
        return open(id).then(function (rec) { return picture(rec.items[rec.pos % rec.items.length], id, mine); }).then(function (i) { if (i._free) i._free(); }).catch(function () {});
    }

    /* The wallpaper (museumwall.js): the one after another, among those that fill the screen, as a file. From the room of
       Settings when it has a few of them (portraits don't), else from the landscapes. */
    function wide(id) {
        function full(rec) { return rec.items.filter(function (i) { return place(i).how === "full" && !(sys.pref("shelfFamily") && grown(i)); }); }
        function blob(item, from) {
            return get("pics", item.i).then(function (p) {
                if (p && p.blob) return p.blob;
                var at = place(item);
                return bytes(file(item, at).u, { off: false, patient: true }).then(function (b) {
                    return ofBlob(b).then(function (i) { return smaller(b, i, at).then(function (s) { i._free(); keepPic(item, from, s); return s; }); });
                });
            }).then(function (b) { return { id: item.i, blob: b, title: item.t, who: item.a.split("\n")[0].replace(/\s*\([^()]*\)$/, "") }; });
        }
        var from = room();
        return open(from).then(function (rec) {
            var l = full(rec);
            if (l.length >= 6 || from === "landscapes") return l;
            from = "landscapes";
            return open(from).then(full);
        }).then(function (l) {
            if (!l.length) throw new Error("empty");
            var at = -1, tries = 0;
            l.forEach(function (i, n) { if (i.i === id) at = n; });
            function one() { at = (at + 1) % l.length; return blob(l[at], from).catch(function (e) { if (++tries >= 3) throw e; return one(); }); }
            return one();
        });
    }
    /* False once the helper on this screen is known not to bring them: nothing to make a wallpaper with */
    function readable() { return direct || !relay.said || !!relay.base; }

    APL.museum = { prepare: prepare, wide: wide, readable: readable, now: function (v) { return v ? put("rooms", "wall", v) : get("rooms", "wall"); }, _read: read, _place: place, _kept: kept };
})(window);
