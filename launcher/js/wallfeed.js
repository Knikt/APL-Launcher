/* ============================================================
   wallfeed.js: wallpapers that come from somewhere (2.1): the Family Album (familyalbum.js), the backdrops of
   one's own films (wallposters.js), one's own video (wallmotion.js). All three come with Supporter.

   A feed is one line of Settings › Appearance › Top Shelf › Wallpaper:
     name()      its name                      ready()      set up, and the plan has it
     url()       its picture now, "" until it is read      css, the colour behind it meanwhile
     next()      the next picture: a promise, kept once it is there; absent when it never changes
     settled()   the picture before is off the screen: its memory can go
     caption()   { text } or { logo, text } at the bottom left, or null
     ask(then)   says what is missing, or offers Supporter; then() once it is ready
     here()      absent: everywhere; else whether this screen can have it at all
     instead()   the free wallpaper that takes its place while it isn't ready
   wallchange.js gives the pace, genart.js current() what is behind the Home Screen.

   When Supporter ends, the free wallpaper comes back by itself and what was chosen is kept for the day it returns.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var feeds = {}, order = [], cap = null, capFor = "", watching = [];

    function get(id) { return Object.prototype.hasOwnProperty.call(feeds, id) ? feeds[id] : null; }
    /* The wallpaper really behind the Home Screen: a feed that can't show gives way to a free one */
    function real(id) {
        var f = get(id);
        return !f || f.ready() ? id : f.instead();
    }
    function now() { return sys.pref("shelfArt") === "wall" ? get(real(sys.pref("shelfWall"))) : null; }
    function add(id, f) { feeds[id] = f; order.push(id); }
    function list() {
        return order.filter(function (id) { return !feeds[id].here || feeds[id].here(); }).map(function (id) { return { id: id, name: feeds[id].name(), css: feeds[id].css || "#07080c", supporter: true }; });
    }

    /* ---------- the words at the bottom left ----------
       Only over the wallpaper itself: not on a film of the Top Shelf, nor in the grid, nor under a panel (launcher.css) */
    function live() { return !!(APL.wallLive && APL.wallLive()); }
    function drawCaption() {
        var f = live() ? now() : null, c = f && f.caption ? f.caption() : null, key = c ? (c.logo || "") + "|" + (c.text || "") : "";
        if (!cap) {
            if (!c) return;
            cap = document.createElement("div");
            cap.className = "wallcap";
            document.body.insertBefore(cap, document.getElementById("shelfInfo") || null);
        }
        if (key !== capFor) {
            capFor = key;
            if (c) {
                cap.innerHTML = "";
                cap.classList.toggle("is-title", !!c.title);
                words(c, key);
            }
        }
        cap.classList.toggle("is-on", !!c);
    }
    function words(c, key) {
        var s = document.createElement("div"), im;
        s.className = "wallcap__text";
        s.textContent = c.text || "";
        if (!c.logo) { cap.appendChild(s); return; }
        im = document.createElement("img");
        im.className = "wallcap__logo";
        im.alt = c.text || "";
        im.onerror = function () { if (capFor === key) { cap.innerHTML = ""; cap.appendChild(s); } };      // no logo after all: the name
        im.src = c.logo;
        cap.appendChild(im);
    }

    /* What is on the Home Screen has changed: another layer, a panel over it, the grid (launcher.js, and the classes of
       the page, where every panel says it is open) */
    function look() {
        drawCaption();
        watching.forEach(function (f) { try { f(); } catch (e) {} });
    }
    if (!APL.ccOverlay && global.MutationObserver) {
        new global.MutationObserver(look).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
    document.addEventListener("visibilitychange", look);
    /* The plan changed: what was asked for comes back, or gives way */
    if (APL.account) APL.account.onChange(function () {
        if (get(sys.pref("shelfWall")) && sys.pref("shelfArt") === "wall" && APL.restyleArt) APL.restyleArt();
        look();
    });

    /* ---------- a small store of pictures ----------
       IndexedDB, as photos.js: local storage is 5 MB for the whole launcher. "kv": by name. "pics": the last pictures
       of a server, for when it doesn't answer. Every call answers, even on a screen that refuses the database. */
    var DB = "apl-walls", opened = null;
    function database() {
        if (!opened) {
            opened = new Promise(function (resolve, reject) {
                var rq;
                if (!global.indexedDB) { reject(new Error("no database")); return; }
                rq = global.indexedDB.open(DB, 1);
                rq.onupgradeneeded = function () { rq.result.createObjectStore("kv"); rq.result.createObjectStore("pics"); };
                rq.onsuccess = function () {
                    rq.result.onclose = function () { opened = null; };
                    rq.result.onversionchange = function () { try { rq.result.close(); } catch (e) {} opened = null; };
                    resolve(rq.result);
                };
                rq.onerror = rq.onblocked = function () { reject(rq.error || new Error("no database")); };
            });
            opened.catch(function () { opened = null; });
        }
        return opened;
    }
    function run(store, mode, fn) {
        return database().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(store, mode), rq = fn(tx.objectStore(store));
                tx.oncomplete = function () { resolve(rq ? rq.result : undefined); };
                tx.onerror = tx.onabort = function () { reject(tx.error || new Error("not kept")); };
            });
        });
    }
    var keep = {
        get: function (store, key) { return run(store, "readonly", function (s) { return s.get(key); }); },
        put: function (store, key, v) { return run(store, "readwrite", function (s) { return s.put(v, key); }); },
        del: function (store, key) { return run(store, "readwrite", function (s) { return s["delete"](key); }); },
        keys: function (store) { return run(store, "readonly", function (s) { return s.getAllKeys(); }); },
        clear: function (store) { return run(store, "readwrite", function (s) { return s.clear(); }); }
    };

    APL.wallFeeds = { add: add, get: get, real: real, now: now, list: list, live: live, look: look, keep: keep,
                      watch: function (f) { watching.push(f); } };
})(window);
