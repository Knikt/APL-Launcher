/* ============================================================
   albumserver.js: the photo servers the Family Album can read (2.1). Immich first; another one is another entry of
   APL.albumServers with the same six questions.

     name                       how it is called
     needs                      what the key must allow, in the server's own words
     addresses(text)            the addresses to try for what was typed
     open({ url, key })         the server at one of them:
       .hello()                 it is that server, it takes the key: { may: the permissions that are missing }
       .albums()                [{ id, name, count, mark }]     mark: changes when the album does
       .list(what, from)        one page of pictures, the newest first: { items: [{ id, shape, added }], next }
                                what: { fav } or { album } or {}, with after: only the ones added since
       .picture(id)             the picture at the size of a screen, a Blob
       .about(id)               { date, place }

   Read-only: nothing here can change anything on the server. Its errors have a code: key, may, offline, timeout,
   certificate, plain (https asked to a server that only has http), moved, gone, http.

   Immich, from its official API description (api.immich.app): the key goes in the header x-api-key, and needs
   asset.read, asset.view and album.read. Its answers don't say that another page may read them, so on Samsung and LG
   the launcher's helper on the screen asks instead (sys.albumBase, webos/service/album.js); Android's page may.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var WAIT = 15000, PAGE = 500;
    var ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

    function fail(code, more) { var e = new Error(code), k; e.code = code; for (k in more) e[k] = more[k]; return e; }

    /* One question. base: the helper's address for this server, null to ask it directly */
    function asker(conn) {
        var base, asking = null;
        function way() {
            if (base !== undefined) return Promise.resolve(base);
            if (!asking) asking = (sys.albumBase ? sys.albumBase(conn.url, conn.key) : Promise.resolve(null)).then(function (b) { base = b; asking = null; return b; },
                                                                                                                 function () { asking = null; throw fail("helper"); });
            return asking;
        }
        function once(path, body, blob) {
            return way().then(function (b) {
                var stop = global.AbortController ? new global.AbortController() : null, timer, o = { method: body ? "POST" : "GET", cache: "no-store", credentials: "omit" };
                if (stop) o.signal = stop.signal;
                // text/plain to the helper: a plain question, sent without the browser asking first whether it may
                if (body) { o.body = JSON.stringify(body); o.headers = { "content-type": b === null ? "application/json" : "text/plain" }; }
                if (b === null) { o.headers = o.headers || {}; o.headers["x-api-key"] = conn.key; }
                return Promise.race([
                    global.fetch((b === null ? conn.url : b) + path, o).then(function (r) {
                        if (r.ok) return blob ? r.blob() : r.json();
                        return r.json().catch(function () { return {}; }).then(function (j) { throw said(r.status, j || {}); });
                    }, function () { throw fail(b === null ? "offline" : "helper"); }),
                    new Promise(function (ok, no) { timer = global.setTimeout(function () { no(fail("timeout")); if (stop) stop.abort(); }, WAIT + (b === null ? 0 : 6000)); })
                ]).then(function (v) { global.clearTimeout(timer); return v; }, function (e) { global.clearTimeout(timer); throw e.code ? e : fail("http"); });
            });
        }
        function said(status, j) {
            var helper = typeof j.error === "string" ? j.error : "";
            if (status === 410 && helper === "closed") return fail("helper");
            if ((status === 502 || status === 504) && helper) return fail(helper === "moved" || helper === "certificate" || helper === "plain" || helper === "timeout" ? helper : "offline", { to: String(j.to || "") });
            if (status === 401) return fail("key");
            if (status === 403) return fail("may");
            return fail(status === 404 || status === 400 ? "gone" : "http", { status: status });
        }
        return function (path, body, blob) {
            return once(path, body, blob).catch(function (e) {
                if (e.code !== "helper") throw e;
                // The helper stopped, or started again since: the address is given to it once more
                base = undefined;
                return once(path, body, blob).catch(function (f) { throw f.code === "helper" ? fail("offline") : f; });
            });
        };
    }

    /* What a picture will look like on a screen: 1 fills it, 2 wide or square, 3 a portrait (two fill the screen),
       4 a narrow one (three do), 0 not known */
    function shape(w, h) {
        var r = w / h;
        return !w || !h ? 0 : r > 1.6 && r < 1.95 ? 1 : r >= 0.95 ? 2 : r >= 0.62 ? 3 : 4;
    }

    var IMMICH = { name: "Immich", needs: ["asset.read", "asset.view", "album.read"] };
    IMMICH.addresses = function (text) {
        var m = /^\s*(https?:\/\/)?([A-Za-z0-9._\-]+|\[[0-9A-Fa-f:]+\])(:[0-9]{1,5})?(\/[^?#\s]*)?([?#]\S*)?\s*$/i.exec(String(text || ""));
        if (!m) return [];
        // The page's own address, or the one of its API, pasted from the browser
        var host = m[2] + (m[3] || ""), path = (m[4] || "").replace(/\/(api|photos|albums|auth|user-settings|explore)(\/.*)?$/i, "").replace(/\/+$/, "");
        if (m[1]) return [m[1].toLowerCase() + host + path].concat(/^http:/i.test(m[1]) ? ["https://" + host + path] : []);
        if (m[3]) return ["http://" + host + path, "https://" + host + path];
        return ["http://" + host + ":2283" + path, "https://" + host + path, "http://" + host + path];           // Immich's own port first
    };
    IMMICH.open = function (conn) {
        var ask = asker(conn), old = false, exif = false;
        function item(a) {
            var x = a.exifInfo || {}, w = Number(a.width) || 0, h = Number(a.height) || 0, k;
            if (!w && Number(x.exifImageWidth)) {
                w = Number(x.exifImageWidth); h = Number(x.exifImageHeight) || 0;
                if (/^[5-8]$/.test(String(x.orientation || ""))) { k = w; w = h; h = k; }          // turned by the camera
            }
            return { id: String(a.id).toLowerCase(), shape: shape(w, h), added: String(a.createdAt || "") };
        }
        function mine(a) {                 // pictures only: a video is skipped, and so is what the owner put away
            return a && ID.test(a.id || "") && a.type === "IMAGE" && !a.isTrashed && !a.isOffline && !a.isArchived && (!a.visibility || a.visibility === "timeline" || a.inAlbum);
        }
        function list(what, from) {
            var q = { size: PAGE, type: "IMAGE" };
            if (what.album) q.albumIds = [what.album];
            else if (!old) q.visibility = "timeline";
            if (what.fav) q.isFavorite = true;
            if (what.after) q.createdAfter = what.after;
            if (exif) q.withExif = true;
            if (from) { if (from.cursor) q.cursor = from.cursor; else q.page = from.page; }
            return ask("/api/search/metadata", q).then(function (r) {
                var a = (r && r.assets) || {}, got = Array.isArray(a.items) ? a.items : [], page = parseInt(a.nextPage, 10);
                if (what.album) got.forEach(function (x) { if (x) x.inAlbum = x.visibility !== "locked" && x.visibility !== "hidden"; });
                // An older server gives no size here: asked for with the rest of what the camera wrote
                if (!exif && got.length && !got.some(function (x) { return x && x.width; })) { exif = true; return list(what, from); }
                return { items: got.filter(mine).map(item), next: a.nextCursor ? { cursor: String(a.nextCursor) } : page > 1 ? { page: page } : null };
            }, function (e) {
                if (e.code === "gone" && !old && q.visibility) { old = true; return list(what, from); }      // it doesn't know the word yet
                throw e;
            });
        }
        return {
            hello: function () {
                return ask("/api/server/ping").then(function (r) {
                    if (!r || r.res !== "pong") throw fail("other");
                    return ask("/api/api-keys/me").then(function (k) {
                        var has = (k && k.permissions) || [];
                        return { may: has.indexOf("all") !== -1 ? [] : IMMICH.needs.filter(function (n) { return has.indexOf(n) === -1; }) };
                    }, function (e) { if (e.code === "gone" || e.code === "may") return { may: [] }; throw e; });      // an older server: tried without knowing
                }, function (e) { throw e.code === "gone" || e.code === "http" ? fail("other") : e; });
            },
            albums: function () {
                return ask("/api/albums").then(function (l) {
                    return (Array.isArray(l) ? l : []).filter(function (a) { return a && ID.test(a.id || ""); }).map(function (a) {
                        return { id: String(a.id).toLowerCase(), name: String(a.albumName || "").slice(0, 80), count: Number(a.assetCount) || 0, mark: (Number(a.assetCount) || 0) + " " + String(a.updatedAt || "").slice(0, 40) };
                    });
                });
            },
            list: list,
            picture: function (id) { return ask("/api/assets/" + id + "/thumbnail?size=preview", null, true); },
            about: function (id) {
                return ask("/api/assets/" + id).then(function (a) {
                    var x = (a && a.exifInfo) || {};
                    return { date: String((a && a.localDateTime) || "").slice(0, 10), place: [x.city || x.state, x.country].filter(Boolean).map(String).join(", ").slice(0, 80) };
                });
            }
        };
    };

    APL.albumServers = { immich: IMMICH };
})(window);
