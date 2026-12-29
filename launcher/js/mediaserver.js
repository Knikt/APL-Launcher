/* ============================================================
   mediaserver.js: Jellyfin or Emby in Up Next (2.0).

   What you were watching on your own server, and the next episodes, among
   everything else in progress (upnext.js). The launcher talks to that server
   alone, on the address the user gives; nothing goes through anybody else.

   Connecting: Settings › Appearance › Top Shelf › Jellyfin or Emby, on the
   phone (js/phone.js): the address, then either the user name and password, or
   nothing more on Jellyfin: the screen shows a Quick Connect code, typed in
   Jellyfin on the phone or a computer. The password is used once and never kept.

   Kept: one connection per profile, "apl.media.conn" { profile: { kind, url,
   token, uid, user, server } }. The token stays on this screen: never in the
   settings copy (system.js EXPORT_SKIP), never logged, never in an address (a
   header only, and no redirection is followed), pictures are asked without it.
   Disconnect gives it back.

   OK on a card opens the app: Jellyfin on Android goes straight to that film or
   episode; its Samsung and LG apps take no such order and open on their Home,
   where Continue Watching is the first row.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys;
    var CONN = "apl.media.conn", LISTS = "apl.wdg.media", DEVICE = "apl.media.device";
    var TICKS = 10000000, WAIT_MS = 8000, NEXT_DAYS = 60, QUICK_MS = 5 * 60000;

    function load(k) { try { return JSON.parse(global.localStorage.getItem(k) || "{}") || {}; } catch (e) { return {}; } }
    function me() { var p = sys.profiles && sys.profiles.current(); return (p && p.id) || "p1"; }
    var conns = load(CONN), lists = load(LISTS);
    function conn() { return conns[me()] || null; }
    function saveConns() { sys.save(CONN, conns); }
    function saveLists() { try { global.localStorage.setItem(LISTS, JSON.stringify(lists)); } catch (e) {} }

    /* ---------- asking the server ---------- */
    function deviceId() {
        var id = "", i, bytes;
        try { id = JSON.parse(global.localStorage.getItem(DEVICE) || '""'); } catch (e) {}
        if (/^apl-[0-9a-f]{24}$/.test(id)) return id;
        id = "apl-";
        try { bytes = global.crypto.getRandomValues(new Uint8Array(12)); } catch (e) { bytes = []; }
        for (i = 0; i < 12; i++) id += ("0" + (bytes[i] !== undefined ? bytes[i] : Math.floor(Math.random() * 256)).toString(16)).slice(-2);
        sys.save(DEVICE, id);
        return id;
    }
    function headers(kind, token) {
        var who = 'MediaBrowser Client="APL Launcher", Device="TV", DeviceId="' + deviceId() + '", Version="' + String(sys.version || "2.0").replace(/[^0-9.]/g, "") + '"' +
                  (token ? ', Token="' + token + '"' : "");
        var h = { accept: "application/json" };
        h[kind === "emby" ? "X-Emby-Authorization" : "Authorization"] = who;
        if (kind === "emby" && token) h["X-Emby-Token"] = token;
        return h;
    }
    function ask(url, opts, ms) {
        var stop = global.AbortController ? new global.AbortController() : null, timer;
        opts = opts || {};
        if (stop) opts.signal = stop.signal;
        opts.cache = "no-store";
        opts.credentials = "omit";
        opts.redirect = "error";                 // sent elsewhere, an old browser would give the token to that other address too
        return Promise.race([
            global.fetch(url, opts).then(function (r) {
                if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
                return r.text().then(function (t) { return t ? JSON.parse(t) : {}; });
            }),
            new Promise(function (ok, no) { timer = global.setTimeout(function () { no(new Error("timeout")); if (stop) stop.abort(); }, ms || WAIT_MS); })
        ]).then(function (v) { global.clearTimeout(timer); return v; }, function (e) { global.clearTimeout(timer); throw e; });
    }
    function get(c, path) { return ask(c.url + path, { headers: headers(c.kind, c.token) }); }
    function post(kind, token, url, body) {
        var h = headers(kind, token);
        if (body) h["content-type"] = "application/json";
        return ask(url, { method: "POST", headers: h, body: body ? JSON.stringify(body) : undefined });
    }
    /* Jellyfin's address of today, then the one every Emby and older Jellyfin has */
    function either(c, now, old, method) {
        function go(path) { return method === "POST" ? post(c.kind, c.token, c.url + path) : get(c, path); }
        if (c.kind === "emby") return go(old);
        return go(now).catch(function (e) { if (e.status === 404 || e.status === 405) return go(old); throw e; });
    }

    /* ---------- the lists ---------- */
    function ageOf(rating) {
        var v = String(rating || "").trim(), age = APL.live && APL.live.minAge ? APL.live.minAge(v) : -1, m;
        // "GB-U", "FR-10": the country, then the rating
        if (age < 0 && (m = /^[A-Za-z]{2}-(.+)$/.exec(v))) age = APL.live && APL.live.minAge ? APL.live.minAge(m[1]) : -1;
        return age;
    }
    function picture(c, id, type, tag, width) {
        return c.url + "/Items/" + encodeURIComponent(id) + "/Images/" + type + "?maxWidth=" + (width || 780) + "&quality=" + (width ? 90 : 85) + "&tag=" + encodeURIComponent(tag);
    }
    /* (2.1) The library's films and series, or the favorites, for the wallpaper (wallposters.js): 400 at most, in no order */
    function wide(fav) {
        var c = conn();
        if (!c || c.lost) return Promise.reject(new Error("no server"));
        var uid = encodeURIComponent(c.uid), q = "recursive=true&includeItemTypes=Movie,Series&imageTypes=Backdrop&enableImageTypes=Backdrop,Logo&imageTypeLimit=1&enableTotalRecordCount=false&sortBy=Random&limit=400" + (fav ? "&isFavorite=true" : "");
        return either(c, "/Items?userId=" + uid + "&" + q, "/Users/" + uid + "/Items?" + q).then(function (r) {
            return (r.Items || []).filter(function (i) { return i && i.Id && i.BackdropImageTags && i.BackdropImageTags[0]; }).map(function (i) {
                var logo = (i.ImageTags || {}).Logo;
                return { title: String(i.Name || "").slice(0, 120), year: i.ProductionYear || "", age: ageOf(i.OfficialRating), image: picture(c, i.Id, "Backdrop/0", i.BackdropImageTags[0], 1920), logo: logo ? picture(c, i.Id, "Logo", logo, 700) : "" };
            });
        });
    }
    /* (2.1) Tonight (tonight.js): films of the library nobody of this user watched yet, with their length; and the names of what was watched */
    function films() {
        var c = conn();
        if (!c || c.lost) return Promise.resolve([]);
        var uid = encodeURIComponent(c.uid), q = "recursive=true&includeItemTypes=Movie&isPlayed=false&imageTypes=Backdrop&enableImageTypes=Backdrop,Logo&imageTypeLimit=1&enableTotalRecordCount=false&fields=Overview&sortBy=Random&limit=120";
        return either(c, "/Items?userId=" + uid + "&" + q, "/Users/" + uid + "/Items?" + q).then(function (r) {
            return (r.Items || []).filter(function (i) { return i && i.Id && Number(i.RunTimeTicks) > 0 && i.BackdropImageTags && i.BackdropImageTags[0]; }).map(function (i) {
                var logo = (i.ImageTags || {}).Logo, tag = i.BackdropImageTags[0];
                return { title: String(i.Name || "").slice(0, 120), year: i.ProductionYear || "", type: "movie", len: Math.round(Number(i.RunTimeTicks) / TICKS / 60), age: ageOf(i.OfficialRating), over: String(i.Overview || "").slice(0, 400),
                         image: picture(c, i.Id, "Backdrop/0", tag, 1920), card: picture(c, i.Id, "Backdrop/0", tag), logo: logo ? picture(c, i.Id, "Logo", logo, 700) : "", media: String(i.Id) };
            });
        });
    }
    function watched() {
        var c = conn();
        if (!c || c.lost) return Promise.resolve([]);
        var uid = encodeURIComponent(c.uid), q = "recursive=true&includeItemTypes=Movie,Series&isPlayed=true&enableImages=false&enableTotalRecordCount=false&limit=1000";
        return either(c, "/Items?userId=" + uid + "&" + q, "/Users/" + uid + "/Items?" + q).then(function (r) { return (r.Items || []).map(function (i) { return String((i && i.Name) || ""); }).filter(Boolean); });
    }
    /* A wide picture first: the title's own, its series', then the still, then the poster */
    function pictures(c, it) {
        var out = [], tags = it.ImageTags || {};
        if (tags.Thumb) out.push(picture(c, it.Id, "Thumb", tags.Thumb));
        if (it.ParentThumbItemId && it.ParentThumbImageTag) out.push(picture(c, it.ParentThumbItemId, "Thumb", it.ParentThumbImageTag));
        if (it.BackdropImageTags && it.BackdropImageTags[0]) out.push(picture(c, it.Id, "Backdrop/0", it.BackdropImageTags[0]));
        if (it.ParentBackdropItemId && it.ParentBackdropImageTags && it.ParentBackdropImageTags[0]) out.push(picture(c, it.ParentBackdropItemId, "Backdrop/0", it.ParentBackdropImageTags[0]));
        if (tags.Primary) out.push(picture(c, it.Id, "Primary", tags.Primary));
        return out.slice(0, 3);
    }
    function toCard(c, it, next) {
        var ep = it.Type === "Episode", data = it.UserData || {}, at = Date.parse(data.LastPlayedDate || "") || 0;
        var pos = (Number(data.PlaybackPositionTicks) || 0) / TICKS, dur = (Number(it.RunTimeTicks) || 0) / TICKS, img = pictures(c, it);
        return { kind: "video", title: String((ep && it.SeriesName) || it.Name || ""), sub: "", image: img[0] || "", images: img,
                 progress: !next && pos > 0 && dur > 0 ? Math.min(1, pos / dur) : undefined, media: String(it.Id),
                 n: { at: next ? 0 : at, len: Math.round(dur / 60) || 0, left: !next && dur > pos ? Math.max(1, Math.round((dur - pos) / 60)) : 0, next: next, ep: ep ? String(it.Name || "") : "",
                      s: ep && it.ParentIndexNumber != null ? +it.ParentIndexNumber : undefined, e: ep && it.IndexNumber != null ? +it.IndexNumber : undefined,
                      type: ep ? "tv" : it.Type === "Movie" ? "movie" : "", year: ep ? "" : it.ProductionYear || "", age: ageOf(it.OfficialRating) } };
    }
    function read(c) {
        var uid = encodeURIComponent(c.uid), more = "&enableImageTypes=Primary,Backdrop,Thumb&imageTypeLimit=1&enableTotalRecordCount=false";
        var since = new Date(Date.now() - NEXT_DAYS * 86400000).toISOString();
        return Promise.all([
            either(c, "/UserItems/Resume?userId=" + uid + "&limit=12&mediaTypes=Video" + more, "/Users/" + uid + "/Items/Resume?Limit=12&MediaTypes=Video&Recursive=true" + more),
            // The next episodes of the last two months: a list of every series ever started is not what comes next
            get(c, "/Shows/NextUp?userId=" + uid + "&limit=6&enableResumable=false&nextUpDateCutoff=" + encodeURIComponent(since) + more).catch(function (e) { if (e.status === 401) throw e; return {}; })
        ]).then(function (r) {
            var mine = (r[0].Items || []).filter(function (i) { return i && i.Id; }).map(function (i) { return toCard(c, i, false); });
            return mine.concat((r[1].Items || []).filter(function (i) { return i && i.Id; }).map(function (i) { return toCard(c, i, true); }));
        });
    }
    function refresh() {
        // A profile that was deleted: its token goes back to the server
        var known = {};
        if (sys.profiles) sys.profiles.list().forEach(function (p) { known[p.id] = 1; });
        Object.keys(conns).forEach(function (id) { if (sys.profiles && !known[id]) forget(id); });
        var c = conn(), who = me();
        if (!c || c.lost) return Promise.resolve();
        return read(c).then(function (cards) {
            if (conns[who] !== c) return;                          // disconnected meanwhile
            lists[who] = cards;
            saveLists();
        }, function (e) {
            // The server no longer knows this screen: said in Settings, and its old list goes
            if (e.status !== 401 || conns[who] !== c) throw e;
            c.lost = true;
            c.token = "";
            delete lists[who];
            saveConns(); saveLists();
        });
    }
    function forget(id) {
        var c = conns[id];
        delete conns[id]; delete lists[id];
        saveConns(); saveLists();
        if (c && !c.lost) post(c.kind, c.token, c.url + "/Sessions/Logout").catch(function () {});
    }

    /* ---------- its app on this screen ---------- */
    function name(c) { c = c || conn(); return c && c.kind === "emby" ? "Emby" : "Jellyfin"; }
    function installed() {
        var c = conn(), re = c && c.kind === "emby" ? /^emby\b/i : /^(jellyfin|moonfin)\b/i;
        return ((APL.allApps && APL.allApps()) || []).filter(function (a) { return !a.virtual && (a.key === (c && c.kind) || re.test(a.name || "")); })[0] || null;
    }
    function app() {
        var a = installed(), kind = conn() && conn().kind === "emby" ? "emby" : "jellyfin";
        return a || { id: "apl.media", name: name(), tile: global.APL_ASSET ? global.APL_ASSET("images/apps/" + kind + "-tile.png") : "images/apps/" + kind + "-tile.png" };
    }
    function play(id) {
        var a = installed();
        if (!a) { APL.toast(APL.t("Install {name} on this screen to play it.", { name: name() })); return; }
        // Jellyfin for Android TV (StartupActivity, extra "ItemId"): that film's or episode's page, Resume in focus
        if (id && APL.platform && APL.platform.name === "android" && /^org\.(jellyfin|moonfin)\.androidtv/.test(a.id)) {
            var u = String(id).replace(/-/g, "").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
            if (sys.profiles) sys.profiles.noteLaunch(a.id);
            APL.platform.launch(a.id, { ItemId: u }).catch(function () { APL.openApp(a); });
            return;
        }
        APL.openApp(a);
    }
    function played(id) {
        var c = conn(), uid, item = encodeURIComponent(id);
        if (!c) return Promise.reject(new Error("no server"));
        uid = encodeURIComponent(c.uid);
        return either(c, "/UserPlayedItems/" + item + "?userId=" + uid, "/Users/" + uid + "/PlayedItems/" + item, "POST").then(function () {
            lists[me()] = (lists[me()] || []).filter(function (x) { return x.media !== String(id); });
            saveLists();
            return refresh().catch(function () {});              // the next episode takes its place
        });
    }

    /* ---------- connecting (js/phone.js) ---------- */
    function candidates(text) {
        var m = /^\s*(https?:\/\/)?([A-Za-z0-9._\-]+|\[[0-9A-Fa-f:]+\])(:[0-9]{1,5})?(\/[^?#\s]*)?/i.exec(String(text || ""));
        if (!m) return [];
        var path = (m[4] || "").replace(/\/web(\/.*)?$/i, "").replace(/\/+$/, ""), host = m[2] + (m[3] || "");
        // http typed for a server that only answers in https: it sends to the other address (ask refuses to follow)
        if (m[1]) return [m[1].toLowerCase() + host + path].concat(/^http:/i.test(m[1]) ? ["https://" + host + path] : []);
        if (m[3]) return ["http://" + host + path, "https://" + host + path];
        return ["http://" + host + ":8096" + path, "https://" + host + path, "http://" + host + path];      // Jellyfin's and Emby's own port first
    }
    function find(text) {
        var list = candidates(text);
        return (function next(i) {
            if (i >= list.length) return Promise.reject(new Error(APL.t("No Jellyfin or Emby server answers at this address.")));
            return ask(list[i] + "/System/Info/Public", { headers: { accept: "application/json" } }, 6000).then(function (r) {
                if (!r || !r.Id || !r.Version) throw new Error("not a server");
                return { url: list[i], kind: /jellyfin/i.test(r.ProductName || "") ? "jellyfin" : "emby", server: String(r.ServerName || "").slice(0, 60) };
            }).catch(function () { return next(i + 1); });
        })(0);
    }
    /* o: { url, user, password }, say(text, code): shown on the screen, alive(): false once the panel is closed */
    function connect(o, say, alive) {
        var who = me();
        say(APL.t("Looking for the server…"));
        return find(o.url).then(function (s) {
            var user = String(o.user || "").trim();
            var signed = user ? password(s, user, String(o.password || "")) : quick(s, say, alive);
            return signed.then(function (r) {
                if (!r || !r.AccessToken || !r.User || !r.User.Id) throw new Error(APL.t("The server refused to sign in."));
                if (conns[who]) forget(who);
                conns[who] = { kind: s.kind, url: s.url, server: s.server, token: String(r.AccessToken), uid: String(r.User.Id), user: String(r.User.Name || "").slice(0, 60) };
                saveConns();
                APL.sys.setPref("upNext", true);                 // the only place these titles show: connecting a server asks for it
                return refresh().catch(function () {}).then(function () {
                    if (APL.upNext) APL.upNext.changed();
                    if (pageDone) pageDone(true);
                    return { name: name(conns[who]), server: s.server || s.url, user: conns[who] ? conns[who].user : "" };
                });
            });
        });
    }
    function password(s, user, pw) {
        return post(s.kind, "", s.url + "/Users/AuthenticateByName", { Username: user, Pw: pw }).catch(function (e) {
            throw new Error(e.status === 401 || e.status === 400 || e.status === 403 ? APL.t("Wrong user name or password.") : APL.t("The server refused to sign in."));
        });
    }
    /* Quick Connect: the server gives a code, the user types it in Jellyfin where they are already signed in */
    function quick(s, say, alive) {
        var no = APL.t("Quick Connect is off on this server: type your user name and password too.");
        if (s.kind === "emby") return Promise.reject(new Error(APL.t("Type your user name and password too.")));
        return post(s.kind, "", s.url + "/QuickConnect/Initiate").catch(function (e) {
            if (e.status === 404 || e.status === 405) return ask(s.url + "/QuickConnect/Initiate", { headers: headers(s.kind) });      // Jellyfin 10.7
            throw e;
        }).catch(function () { throw new Error(no); }).then(function (q) {
            if (!q || !q.Secret || !q.Code) throw new Error(no);
            var until = Date.now() + QUICK_MS;
            say(APL.t("In Jellyfin on your phone or computer: your profile, Quick Connect, then this code:"), String(q.Code).slice(0, 12));
            return new Promise(function (ok, bad) {
                (function look() {
                    global.setTimeout(function () {
                        if (alive && !alive()) { bad(new Error("closed")); return; }
                        if (Date.now() > until) { bad(new Error(APL.t("The code has expired. Send the address again."))); return; }
                        ask(s.url + "/QuickConnect/Connect?secret=" + encodeURIComponent(q.Secret), { headers: headers(s.kind) }).then(function (r) {
                            if (r && r.Authenticated) ok(q.Secret); else look();
                        }, function (e) { if (e.status === 404 || e.status === 401) bad(new Error(APL.t("The code has expired. Send the address again."))); else look(); });
                    }, 3000);
                })();
            });
        }).then(function (secret) { return post(s.kind, "", s.url + "/Users/AuthenticateWithQuickConnect", { Secret: secret }); });
    }

    /* ---------- Settings (settings-tree.js) ---------- */
    var pageDone = null;                     // the page is read again once the phone has connected a server
    function rows() {
        var c = conn(), out = [];
        if (c) {
            out.push({ type: "info", label: APL.t("Server"), get: function () { var x = conn(); return x ? (x.server || x.url) : APL.t("Not connected"); }, desc: c.url });
            out.push({ type: "info", label: APL.t("User"), get: function () { var x = conn(); return x ? (x.lost ? APL.t("Sign in again") : x.user) : ""; },
                       desc: APL.t("What this user was watching joins Up Next. Each profile of the launcher has its own connection.") });
        }
        out.push({ type: "action", label: APL.t("Connect From Your Phone"), icon: "phone", run: function (done) { pageDone = done; if (APL.phone) APL.phone.open({ section: "media", why: APL.t("Scan the code with your phone's camera, on the same network as the screen, then type the address of your server under Jellyfin or Emby.") }); },
                   desc: APL.t("Shows a code: scan it with your phone and type the address of your server there. On Jellyfin, Quick Connect then signs you in without a password.") });
        if (c) out.push({ type: "action", label: APL.t("Disconnect"), icon: "trash", run: function (done) {
            if (!conn()) return;
            forget(me());
            if (APL.upNext) APL.upNext.changed();
            APL.toast(APL.t("Disconnected: nothing of this server is kept on the screen."), true);
            if (done) done(true);
        }, desc: APL.t("Forgets the server and signs this screen out of it.") });
        return Promise.resolve(out);
    }

    APL.mediaServer = {
        cards: function () { return conn() ? lists[me()] || [] : []; },
        refresh: refresh, played: played, play: play, app: app, name: function () { return name(); },
        connect: connect, rows: rows, connected: function () { return !!conn(); }, wide: wide, films: films, watched: watched
    };
})(window);
