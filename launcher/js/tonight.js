/* ============================================================
   tonight.js: Tonight (2.1, Supporter). "How long do you have?", then three
   titles that fit in that time, each with its length and the hour it ends.

   Where: Settings > Home Screen > Tonight, a tile on the Home Screen for who
   asks for it, and Search (js/search.js), by its name.

   What it proposes, in this order:
     what is in progress   Up Next's own cards (js/upnext.js: APL TV, Stremio, Nuvio, Plex,
                           Watch Next, Jellyfin or Emby): the time left of it counts, not its
                           whole length. Two of the three at most, so there is something new too.
     the user's server     films of Jellyfin or Emby not watched yet (js/mediaserver.js)
     the services here     films, or series below an hour and a quarter, that the streaming apps
                           of this screen have in this country (TMDB, whose list of who streams
                           what comes from JustWatch: the one of the Top Shelf, js/liveshelf.js)
   Never: a title whose length nobody knows, one that is Not for Me, one watched on the server,
   one already proposed in the last seven days. A kids profile: only a known age that fits it.

   OK opens the title where the app allows it, else the app, and the page says which before.

   Asking TMDB: 20 titles per service and per length, then the length of the few that are looked at
   (12 at most each time, 150 requests a day at most), kept for the day in apl.live.tonight. Nothing
   is read before the question is answered, and nothing runs once the page is closed.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, A = APL.account, T = APL.t;
    if (!A || !APL.upNext || APL.ccOverlay) return;              // the Control Center over the apps opens nothing
    var U = APL.upNext, L = APL.live;

    var ID = "apl.tonight", STORE = "apl.live.tonight", IMG = "https://image.tmdb.org/t/p/";
    var DAY = 86400000, WEEK = 7, AGAIN_MS = 2 * 3600000, WAIT_MS = 8000, ALL_MS = 20000;
    var MAX_SERVICES = 4, MAX_ASKED = 12, MAX_DAY = 150, MAX_NO = 300, EVENING = 240, STEP = 15;
    var TIMES = ["30", "60", "90", "120", "all", "until"];

    function name() { return T("Tonight"); }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
    function today() { var d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); }
    function markOf(title) { return U.mark(U.fold(title)); }

    /* ---------- the lengths ---------- */
    function length(m) {
        m = Math.max(1, Math.round(m));
        return m < 60 ? T("{n} min", { n: m }) : m % 60 ? T("{h} h {n} min", { h: Math.floor(m / 60), n: m % 60 }) : T("{h} h", { h: m / 60 });
    }
    function ends(x) { return T(x.about ? "Ends around {time}" : "Ends at {time}", { time: APL.pin.when(Date.now() + x.len * 60000) }); }
    /* Until an hour: the one chosen last, or the next quarter that is an hour away when that one is past, or too far */
    function untilAt(at) {
        var d = new Date(), now = d.getHours() * 60 + d.getMinutes(), gap = (at - now + 1440) % 1440;
        if (gap >= STEP && gap <= 480) return at;
        return (Math.ceil((now + 60) / STEP) * STEP) % 1440;
    }
    function untilText(at) { var d = new Date(2026, 5, 1, Math.floor(at / 60), at % 60); return T("Until {time}", { time: APL.pin.when(d.getTime()) }); }
    function minutesOf(way, at) {
        if (way !== "until") return way === "all" ? EVENING : +way;
        var d = new Date();
        return (at - d.getHours() * 60 - d.getMinutes() + 1440) % 1440;
    }
    function timeText(way, at) {
        return way === "30" ? T("30 minutes") : way === "60" ? T("1 hour") : way === "90" ? T("1 hour 30 minutes") : way === "120" ? T("2 hours") : way === "all" ? T("All evening") : untilText(at);
    }

    /* ---------- what is kept for the day ----------
       { day, for: country, language and family rule, asks, lists: { key: [[id, title, year, picture]] },
         det: { "movie12": { l, a, g, o, b } }, names: { "title|tv": id }, last: what was proposed } */
    var st = null;
    function about() { return [L.region(), APL.contentLocale || APL.locale, L.under()].join("|"); }
    function kept() {
        if (!st) { try { st = JSON.parse(global.localStorage.getItem(STORE) || "null"); } catch (e) {} }
        var last = st && st.last;
        if (!st || st.day !== today() || st["for"] !== about() || !st.lists || !st.det || !st.names) st = { day: today(), "for": about(), asks: 0, lists: {}, det: {}, names: {}, last: last || null };
        return st;
    }
    function keep() {
        var k = Object.keys(st.det);
        k.slice(0, Math.max(0, k.length - 90)).forEach(function (x) { delete st.det[x]; });
        k = Object.keys(st.lists);
        k.slice(0, Math.max(0, k.length - 24)).forEach(function (x) { delete st.lists[x]; });
        try { global.localStorage.setItem(STORE, JSON.stringify(st)); } catch (e) {}
    }

    /* ---------- asking TMDB ---------- */
    function ask(path, query) {
        var url = APL.tmdbUrl(path, query), s = kept(), stop = global.AbortController ? new global.AbortController() : null, timer;
        if (!url) return Promise.reject(new Error("no way to ask"));
        if (s.asks >= MAX_DAY) return Promise.reject(new Error("enough for today"));
        s.asks++;
        return Promise.race([
            global.fetch(url, stop ? { signal: stop.signal } : {}).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }),
            new Promise(function (ok, no) { timer = global.setTimeout(function () { no(new Error("timeout")); if (stop) stop.abort(); }, WAIT_MS); })
        ]).then(function (v) { global.clearTimeout(timer); return v; }, function (e) { global.clearTimeout(timer); throw e; });
    }
    function lang() { return "language=" + (APL.contentLocale || APL.locale); }
    /* What a service has in this country that lasts between two lengths, the most watched first. The lengths go by steps, so
       two evenings, and two screens through the server, ask the same thing. */
    var STEPS = [20, 30, 45, 60, 75, 90, 105, 120, 150, 180, 240];
    function lasting(app, type, c, page) {
        var most = STEPS.filter(function (s) { return s >= c.m; })[0] || EVENING, least, key, q, kid = c.under === 1 ? 7 : c.kid;       // 1: Google Play's package, for everybody only
        if (type === "tv") { most = Math.min(most, 75); least = most <= 30 ? 15 : most <= 45 ? 20 : 35; }
        else least = most >= 120 ? 80 : most >= 90 ? 60 : 40;
        key = [type, L.providerOf(app), least, most, kid, page].join("|");
        if (kept().lists[key]) return Promise.resolve(st.lists[key]);
        q = [lang(), "watch_region=" + L.region(), "with_watch_providers=" + encodeURIComponent(L.providerOf(app)), "with_watch_monetization_types=" + encodeURIComponent("flatrate|free|ads"),
             "with_runtime.gte=" + least, "with_runtime.lte=" + most, "vote_count.gte=20", "include_adult=false", "sort_by=popularity.desc", "page=" + page];
        // A child: the few titles for that age, instead of asking the age of everybody's favorites one by one
        if (kid && type === "movie") q.push("certification_country=US", "certification.lte=" + (kid === 7 ? "G" : kid === 12 ? "PG" : "PG-13"));
        if (kid && kid < 15) q.push("with_genres=" + encodeURIComponent(type === "tv" ? "16|10751|10762" : "16|10751"));
        return ask("/discover/" + type, q.join("&")).then(function (j) {
            st.lists[key] = (j.results || []).filter(function (r) { return r && r.id && r.backdrop_path && !r.adult && (r.title || r.name); }).map(function (r) {
                return [r.id, String(r.title || r.name).slice(0, 120), String(r.release_date || r.first_air_date || "").slice(0, 4), r.backdrop_path];
            });
            return st.lists[key];
        });
    }
    /* Its real length, its age and its few words: one request, kept for the day. l: 0 when nobody knows. */
    function details(type, id) {
        var k = type + id, part = type === "tv" ? "content_ratings" : "release_dates";
        if (kept().det[k]) return Promise.resolve(st.det[k]);
        return ask("/" + type + "/" + id, lang() + "&append_to_response=" + part).then(function (j) {
            var last = j.last_episode_to_air || {}, len = type === "movie" ? +j.runtime : +(j.episode_run_time || [])[0] || +last.runtime;
            return (st.det[k] = { l: len > 0 ? Math.round(len) : 0, g: L.agesIn(j[part] || {}), o: String(j.overview || "").slice(0, 400), b: j.backdrop_path || "" });
        });
    }
    function logoOf(type, id) {
        var d = st.det[type + id], own = APL.contentLang || APL.lang;
        if (!d || d.i !== undefined) return Promise.resolve(d ? d.i : "");
        return ask("/" + type + "/" + id + "/images", "include_image_language=" + own + ",en").then(function (j) {
            function best(l) { return (j.logos || []).filter(function (x) { return x.iso_639_1 === l && x.file_path && !/\.svg$/i.test(x.file_path); }).sort(function (a, b) { return (b.vote_average || 0) - (a.vote_average || 0); })[0]; }
            var one = best(own) || best("en");
            d.i = one ? one.file_path : "";
            return d.i;
        }, function () { return ""; });
    }
    /* A next episode whose app doesn't say how long it is: the length of that series, by its exact name */
    function lengthOf(title, year, type) {
        var k = U.fold(title) + "|" + type;
        function known(id) { return id ? details(type || "tv", id).then(function (d) { return d.l; }) : 0; }
        if (!type || !APL.tmdbOk()) return Promise.resolve(0);
        if (kept().names[k] !== undefined) return Promise.resolve(known(st.names[k]));
        return ask("/search/multi", lang() + "&query=" + encodeURIComponent(title)).then(function (j) {
            var hit = (j.results || []).filter(function (r) {
                if (r.media_type !== type || !(L.sameName(r.name || r.title, title) || L.sameName(r.original_name || r.original_title, title))) return false;
                return !(year && type === "movie" && Math.abs(parseInt(String(r.release_date || "0"), 10) - year) > 1);
            })[0];
            st.names[k] = hit ? hit.id : 0;
            return known(st.names[k]);
        });
    }

    /* ---------- the choice ---------- */
    var passed = {}, seenOnServer = {}, library = {};          // what Three Others and Not for Me went past since the question; the server's lists, by profile
    // Both come back from a settings file too: anything else than what is written here counts as nothing
    function refused() { var v = sys.pref("tonightNo"); return Array.isArray(v) ? v : []; }
    function shownDays() { var v = sys.pref("tonightShown"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
    function context(m) {
        var no = {}, day = today(), shown = shownDays(), kid = U.kidAge();
        refused().forEach(function (k) { no[k] = 1; });
        // A kids profile whose time is nearly over (screentime.js): not a film that would be cut
        var left = kid && APL.screenTime && APL.screenTime.left ? APL.screenTime.left() / 60 : Infinity;
        return { m: Math.min(m, Math.floor(left)), kid: kid, under: kid ? Math.min(kid + 1, L.under() || 99) : L.under(), no: no, taken: {}, names: {}, fail: 0, any: false,
                 lately: function (k) { return shown[k] !== undefined && day - shown[k] < WEEK && day >= shown[k]; } };
    }
    function free(c, key) { return !c.no[key] && !passed[key] && !c.taken[key]; }
    function chain(list, step) { return list.reduce(function (p, x) { return p.then(function () { return step(x); }); }, Promise.resolve()); }
    function larger(url) {
        return String(url || "").replace(/^(https?:\/\/image\.tmdb\.org\/t\/p\/)w(300|342|500|780)(\/)/, "$1" + (global.APL_HIRES ? "original" : "w1280") + "$3").replace(/([?&]maxWidth=)780\b/, "$11920");
    }

    /* What is in progress and fits: the time left first, else the length known elsewhere */
    function inProgress(c) {
        var out = [], looked = 0, cards = U.cards().filter(function (x) { return x.section === "next"; });
        if (cards.length) c.any = true;
        cards.forEach(function (x) { c.names[markOf(x.title)] = 1; });
        return chain(cards, function (x) {
            var n = x.n || {}, key = markOf(x.title), app = U.appOf(x.app);
            if (out.length >= 3 || !app || !x.image || !free(c, key)) return;
            function add(len, about) {
                len = Math.round(len);
                if (len < 4 || len > c.m) return;
                c.taken[key] = 1;
                out.push({ from: "next", key: key, title: x.title, titled: x.titled, line: x.sub, len: len, about: about, over: "", image: larger(x.image), card: x.image, logo: "", progress: x.progress, app: x.app,
                           direct: !!(x.launch || x.link || (x.media && opensMedia())) });
            }
            if (n.left > 0) return add(n.left, false);
            if (n.len > 0) return add(x.progress ? n.len * (1 - x.progress) : n.len, false);
            if (looked++ >= 4) return;
            return Promise.resolve(lengthOf(n.title || x.title, n.year, n.type)).then(function (len) { if (len) add(x.progress ? len * (1 - x.progress) : len, true); }, function () { c.fail++; });
        }).then(function () { return out; });
    }
    /* Jellyfin on Android opens a title by its number; its Samsung and LG apps, and Emby, open on their Home (mediaserver.js) */
    function opensMedia() {
        var a = APL.mediaServer && APL.mediaServer.connected() && APL.mediaServer.app();
        return !!a && !!APL.platform && APL.platform.name === "android" && /^org\.(jellyfin|moonfin)\.androidtv/.test(a.id);
    }
    function me() { var p = sys.profiles && sys.profiles.current(); return (p && p.id) || ""; }
    /* The server's films, and the names of what was watched there: read once an hour at most */
    function server(c) {
        var M = APL.mediaServer, who = me();
        if (!M || !M.connected()) return Promise.resolve();
        c.any = true;
        if (library[who] && Date.now() - library[who].at < 3600000) return Promise.resolve();
        return Promise.all([M.films(), M.watched().catch(function () { return []; })]).then(function (r) {
            library[who] = { at: Date.now(), films: r[0] };
            seenOnServer[who] = {};
            r[1].forEach(function (n) { seenOnServer[who][markOf(n)] = 1; });
        }, function () { c.fail++; });
    }
    function fits(c, age) { return !c.under || (age >= 0 && age < c.under); }
    function mine(c) {
        var lib = library[me()], app = APL.mediaServer && APL.mediaServer.connected() && APL.mediaServer.app();
        if (!lib || !app) return [];
        return lib.films.filter(function (f) { return f.len >= 20 && f.len <= c.m && (c.m < 120 || f.len >= 60) && (!c.kid || (f.age >= 0 && f.age <= c.kid)); }).map(function (f) {
            return { from: "server", key: markOf(f.title), title: f.title, type: "movie", year: f.year, len: f.len, over: f.over, image: f.image, card: f.card, logo: f.logo, app: app.id, media: f.media, direct: opensMedia() };
        });
    }
    function services() {
        var all = APL.tmdbOk() ? U.apps().filter(function (a) { return !!L.providerOf(a); }) : [], from = all.length > MAX_SERVICES ? today() % all.length : 0;
        return all.slice(from).concat(all.slice(0, from)).slice(0, MAX_SERVICES);      // more than four: others every day
    }
    /* New ones: the server's films and each service in turn. want: how many. */
    function fresh(c, want) {
        var out = [], asked = 0, list = services(), kinds = c.m >= 110 ? ["movie"] : c.m >= 75 ? ["movie", "tv"] : ["tv"], seen = seenOnServer[me()] || {};
        if (list.length) c.any = true;
        function pools(types, page) {
            var jobs = [];
            types.forEach(function (type) {
                list.forEach(function (a) {
                    jobs.push(lasting(a, type, c, page).then(function (r) {
                        return r.map(function (x) { return { from: "service", key: markOf(x[1]), title: x[1], type: type, year: x[2], id: x[0], pic: x[3], app: a.id, direct: false }; });
                    }, function () { c.fail++; return []; }));
                });
            });
            return Promise.all(jobs);
        }
        function turn(all) {                                          // one of each, then another of each
            var q = [], i, k, more = true;
            for (i = 0; more; i++) { more = false; for (k = 0; k < all.length; k++) if (all[k][i]) { q.push(all[k][i]); more = true; } }
            return q.filter(function (x) { return x.key && !seen[x.key] && !c.names[x.key] && !c.lately(x.key); });
        }
        function take(x) { if (out.length < want && free(c, x.key)) { c.taken[x.key] = 1; out.push(x); } }
        function walk(q) {
            if (out.length >= want || !q.length) return Promise.resolve();
            var some = q.splice(0, want - out.length).filter(function (x) { return free(c, x.key); });
            return Promise.all(some.map(function (x) {
                if (x.from === "server") return x;
                if (!st.det[x.type + x.id] && asked++ >= MAX_ASKED) return null;
                return details(x.type, x.id).then(function (d) {
                    if (!d.l || d.l > c.m || !fits(c, d.g)) return null;
                    x.len = d.l; x.about = x.type === "tv"; x.over = d.o;
                    x.image = IMG + (global.APL_HIRES ? "original" : "w1280") + x.pic; x.card = IMG + "w780" + x.pic; x.logo = "";
                    return x;
                }, function () { c.fail++; return null; });
            })).then(function (r) { r.forEach(function (x) { if (x) take(x); }); return walk(q); });
        }
        return pools(kinds, 1).then(function (all) { return walk(turn([mine(c)].concat(all))); }).then(function () {
            if (out.length >= want || !list.length) return;
            // The first page is used up: the next one, and series with a long evening too
            return pools(kinds, 2).then(function (a) { return kinds.length > 1 || kinds[0] === "tv" ? a : pools(["tv"], 1).then(function (b) { return a.concat(b); }); }).then(function (all) { return walk(turn(all)); });
        }).then(function () {
            return Promise.all(out.map(function (x) { return x.from === "service" ? logoOf(x.type, x.id).then(function (p) { x.logo = p ? IMG + "w500" + p : ""; }) : null; }));
        }).then(function () { return out; });
    }
    function wait(ms) { return new Promise(function (ok) { global.setTimeout(ok, ms); }); }

    /* m minutes; stay: the ones that stay on screen; answers { list, why: "" | "none" nothing to look in | "net" | "fit" } */
    function find(m, stay) {
        var c = context(m), want = 3 - stay.length, up = stay.filter(function (x) { return x.from === "next"; }).length;
        stay.forEach(function (x) { c.taken[x.key] = 1; });
        kept();
        var work = Promise.race([Promise.resolve(U.refresh()), wait(3500)]).catch(function () {}).then(function () { return server(c); }).then(function () { return inProgress(c); }).then(function (going) {
            // One that replaces a single title is a new one when there is; else two in progress at most
            var most = stay.length ? 0 : Math.max(0, 2 - up);
            return fresh(c, want - Math.min(most, going.length)).then(function (news) { return going.slice(0, want - news.length).concat(news); });
        });
        return Promise.race([work, wait(ALL_MS).then(function () { c.fail++; return []; })]).then(function (list) {
            keep();
            return { list: list, why: list.length ? "" : c.fail ? "net" : c.any ? "fit" : "none" };
        }, function () { return { list: [], why: "net" }; });
    }
    /* Proposed: not again within a week. What is in progress may come back every evening. */
    function proposed(list) {
        var day = today(), old = shownDays(), now = {};
        Object.keys(old).forEach(function (k) { if (day - old[k] < WEEK && day >= old[k]) now[k] = old[k]; });
        list.forEach(function (x) { if (x.from !== "next") now[x.key] = day; });
        sys.setPref("tonightShown", now);
    }
    /* The same three when it is opened again within two hours with the same time, less what was watched meanwhile */
    function before(way, m) {
        var l = kept().last, up = {};
        if (!l || l.who !== me() || l.way !== way || l.kid !== U.kidAge() || Date.now() - l.at > AGAIN_MS || Date.now() < l.at || !Array.isArray(l.list)) return null;
        U.cards().forEach(function (x) { if (x.section === "next") up[markOf(x.title)] = x.n || {}; });
        var no = refused(), list = l.list.filter(function (x) {
            return x && x.len <= m && no.indexOf(x.key) === -1 && U.appOf(x.app) && (x.from !== "next" || (up[x.key] && (!up[x.key].left || up[x.key].left === x.len)));
        });
        return list.length && list.length === l.list.length ? list : null;
    }
    function remember() { kept().last = { who: me(), way: way, kid: U.kidAge(), at: Date.now(), list: list }; keep(); }

    /* ---------- "How long do you have?" ---------- */
    var way = "120", till = 1380;
    function question() {
        var s, at = untilAt(sys.pref("tonightUntil")), box = el("div", "tnq"), btns = el("div", "fam__btns"), tiles;
        box.appendChild(el("h2", "fam__title", T("How long do you have?")));
        tiles = TIMES.map(function (w) {
            var b = el("div", "fam__btn", timeText(w, at));
            b._way = w;
            if (w === "until") b.classList.add("tnq__until");
            btns.appendChild(b);
            return b;
        });
        box.appendChild(btns);
        s = APL.pin.screen("fam--tonight", {
            onSelect: function (i) {
                way = TIMES[i]; till = at;
                sys.setPref("tonightLast", way);
                if (way === "until") sys.setPref("tonightUntil", at);
                passed = {};
                results();
                s.close();
            },
            // Until: ◀ ▶ a quarter of an hour, between a quarter from now and eight hours
            onKey: function (code) {
                var K = APL.KEY, dir = code === K.LEFT ? -1 : code === K.RIGHT ? 1 : 0, next, d = new Date();
                if (!dir) return false;
                if (s.nav.index !== TIMES.length - 1) { if (APL.sound) APL.sound.edge(); return true; }
                next = (Math.round(at / STEP) * STEP + dir * STEP + 1440) % 1440;
                var gap = (next - d.getHours() * 60 - d.getMinutes() + 1440) % 1440;
                if (gap < STEP || gap > 480) { if (APL.sound) APL.sound.edge(); return true; }
                at = next;
                tiles[TIMES.length - 1].textContent = untilText(at);
                if (APL.sound) APL.sound.tick();
                return true;
            },
            onBack: function () { s.close(); }
        });
        s.node.appendChild(box);
        s.nav.setTiles(tiles);
        var last = TIMES.indexOf(sys.pref("tonightLast")); s.nav.focus(last < 0 ? TIMES.indexOf("120") : last);
    }

    /* ---------- the three ---------- */
    var root, ui = {}, nav, list = [], cards = [], more, change, isOpen = false, busy = false, turn_ = 0, timer = 0, front = 0;
    function build() {
        root = el("section", "tonight");
        ui.bg = [el("div", "tonight__bg"), el("div", "tonight__bg")];
        ui.bg.forEach(function (b) { root.appendChild(b); });
        root.appendChild(el("div", "tonight__shade"));
        ui.top = el("div", "tonight__top"); ui.time = el("span"); ui.clock = el("div", "tonight__clock");
        ui.top.appendChild(el("b", "", name())); ui.top.appendChild(ui.time);
        ui.info = el("div", "tonight__info");
        ui.row = el("div", "tonight__row");
        ui.hint = el("div", "tonight__hint", T("Hold OK: Not for Me"));
        ui.wait = el("div", "tonight__wait");
        more = el("div", "tonight__btn"); more.innerHTML = APL.icon("reset", 34, 2); more.appendChild(el("span", "", T("Three Others")));
        change = el("div", "tonight__btn"); change.innerHTML = APL.icon("timer", 34, 2); change.appendChild(el("span", "", T("Change the Time")));
        ui.side = el("div", "tonight__side"); ui.side.appendChild(more); ui.side.appendChild(change);
        [ui.top, ui.clock, ui.info, ui.row, ui.side, ui.hint, ui.wait].forEach(function (e) { root.appendChild(e); });
        nav = new APL.Nav({
            crossWeight: 6,
            onFocus: function (i, e) { if (e._x) info(e._x); },
            onSelect: function (i, e) {
                e = nav.tiles[i];
                if (e === more) others(); else if (e === change) { close(); question(); } else if (e && e._x && !e._gone) go(e._x);
            },
            canHold: function (i) { return !!(nav.tiles[i] && nav.tiles[i]._x); },
            onLongPress: function (i, e) {
                if (e._gone) return;
                APL.contextMenu.open(e, [{ label: opens(e._x), icon: "play", run: function () { go(e._x); } },
                                         { label: T("Not for Me"), icon: "eyeOff", run: function () { refuse(e); } }]);
            },
            onBack: function () { close(); question(); }
        });
    }
    function css(url) { return "url(\"" + String(url).replace(/"/g, "%22").replace(/[\r\n\\]/g, "") + "\")"; }
    function appOf(x) { return U.appOf(x.app) || { name: "" }; }
    function opens(x) { return T(x.direct ? "Open in {app}" : "Open {app}", { app: appOf(x).name }); }
    function kindOf(x) {
        if (x.from === "next") return x.line;
        return [x.type === "tv" ? T("TV Show") : T("content|Movie"), x.year, x.about ? T("About {length} an episode", { length: length(x.len) }) : length(x.len)].filter(Boolean).join(" · ");
    }
    function picture(url, then) { var i = new global.Image(); i.onload = function () { then(true); }; i.onerror = function () { then(false); }; i.src = url; }
    /* The big picture of the one in focus, once it is there: the two layers cross */
    function wall(x) {
        var url = x.image, mine_ = ++wall.n;
        if (wall.url === url) return;
        picture(url, function (ok) {
            if (mine_ !== wall.n || !isOpen) return;
            wall.url = url;
            front = 1 - front;
            ui.bg[front].style.backgroundImage = css(ok ? url : x.card);
            ui.bg[front].classList.add("is-on");
            ui.bg[1 - front].classList.remove("is-on");
        });
    }
    wall.n = 0;
    function info(x) {
        var logo, app = appOf(x), badge = el("i"), tile = APL.tileOf ? APL.tileOf(app) : app.tile, line = el("div", "tonight__opens");
        wall(x);
        ui.info.innerHTML = "";
        if (x.logo) {
            // The words until the logo is there, and if it never comes
            logo = el("div", "tonight__logo");
            var words = el("div", "tonight__name", x.title);
            ui.info.appendChild(words);
            picture(x.logo, function (ok) { if (ok && words.parentNode) { logo.style.backgroundImage = css(x.logo); words.parentNode.replaceChild(logo, words); } });
        } else if (!x.titled) ui.info.appendChild(el("div", "tonight__name", x.title));
        ui.info.appendChild(el("div", "tonight__meta", kindOf(x)));
        if (x.over) ui.info.appendChild(el("p", "tonight__over", x.over));
        if (tile || app.icon) { badge.style.backgroundImage = css(tile || app.icon); line.appendChild(badge); }
        line.appendChild(el("span", "", x.direct ? T("Opens in {app}", { app: app.name }) : x.from === "next" ? T("Opens {app}", { app: app.name }) : T("Opens {app}: search for it there", { app: app.name })));
        ui.info.appendChild(line);
    }
    function sub(x) { return [length(x.len), ends(x)].join(" · "); }
    function card(x) {
        var e = el("div", "tonight__card"), pic = el("div", "tonight__pic", x.title), bar, fill;
        e._x = x;
        e.appendChild(pic);
        if (x.progress > 0) { bar = el("div", "tonight__bar"); fill = el("i"); fill.style.width = Math.max(2, Math.round(x.progress * 100)) + "%"; bar.appendChild(fill); e.appendChild(bar); }
        e._title = el("div", "tonight__title", x.title);
        e._sub = el("div", "tonight__sub", sub(x));
        picture(APL.artSize ? APL.artSize(x.card, "w780") : x.card, function (ok) { if (ok) { pic.textContent = ""; pic.style.backgroundImage = css(x.card); } });
        return e;
    }
    function draw(focus) {
        ui.row.innerHTML = "";
        cards = list.map(function (x) {
            var cell = el("div", "tonight__cell"), e = card(x);
            cell.appendChild(e); cell.appendChild(e._title); cell.appendChild(e._sub);
            ui.row.appendChild(cell);
            return e;
        });
        root.classList.toggle("is-ready", list.length > 0);
        nav.setTiles(list.length ? cards.concat([more, change]) : []);
        if (list.length) nav.focus(Math.min(focus || 0, cards.length - 1));
    }
    function minutes() { return minutesOf(way, till); }
    /* Looking for titles: answers a number, so that an answer that comes after the page was closed or asked again is dropped */
    function working(on) { busy = on; root.classList.toggle("is-busy", on); return ++turn_; }
    function results() {
        if (!root) build();
        if (isOpen) return;
        if (APL.trailer && APL.trailer.stop) APL.trailer.stop();
        isOpen = true;
        list = []; wall.url = "";
        ui.bg.forEach(function (b) { b.classList.remove("is-on"); b.style.backgroundImage = ""; });
        ui.info.innerHTML = "";
        ui.time.textContent = timeText(way, till);
        document.body.appendChild(root);
        void root.offsetWidth;
        root.classList.add("is-open");
        document.body.classList.add("has-tonight");
        global.setTimeout(function () { if (isOpen) document.body.classList.add("has-tonight-solid"); }, 260);
        draw(0);
        APL.pushNav(nav);
        beat();
        var was = before(way, minutes());
        if (was) { list = was; draw(0); return; }
        search();
    }
    function search() {
        var mine_ = working(true);
        find(minutes(), []).then(function (r) {
            if (!isOpen || mine_ !== turn_) return;
            working(false);
            if (!r.list.length) { sorry(r.why); return; }
            list = r.list;
            proposed(list);
            remember();
            draw(0);
        });
    }
    function others() {
        if (busy) return;
        var was = list, had = passed, next = {};
        Object.keys(passed).forEach(function (k) { next[k] = 1; });
        was.forEach(function (x) { next[x.key] = 1; });
        passed = next;
        var mine_ = working(true);
        find(minutes(), []).then(function (r) {
            if (!isOpen || mine_ !== turn_) return;
            working(false);
            if (!r.list.length) {
                passed = had;
                APL.toast(r.why === "net" ? T("Nothing answers: try again in a moment.") : T("That is all there is for this time. Come back tomorrow, or change the time."), true);
                return;
            }
            list = r.list;
            proposed(list);
            remember();
            draw(0);
        });
    }
    function refuse(e) {
        var x = e._x, i = cards.indexOf(e), no = refused().filter(function (k) { return k !== x.key; });
        if (i < 0 || busy) return;
        no.push(x.key);
        sys.setPref("tonightNo", no.slice(-MAX_NO));
        e._gone = true;
        e.parentNode.classList.add("is-gone");
        var stay = list.filter(function (y) { return y !== x; });
        var mine_ = working(true);
        find(minutes(), stay).then(function (r) {
            if (!isOpen || mine_ !== turn_) return;
            working(false);
            var now = nav.index, button = now - cards.length;      // the light may have moved meanwhile
            if (r.list[0]) stay.splice(i, 0, r.list[0]);
            list = stay;
            if (!list.length) { sorry(r.why || "fit"); return; }
            proposed(list);
            remember();
            draw(now);
            if (button >= 0) nav.focus(cards.length + button);
        });
    }
    function beat() {
        global.clearTimeout(timer);
        if (!isOpen) return;
        ui.clock.textContent = APL.pin.when(Date.now());
        cards.forEach(function (e) { e._sub.textContent = sub(e._x); });
        timer = global.setTimeout(beat, 60000 - Date.now() % 60000 + 50);
    }
    function close() {
        if (!isOpen) return;
        isOpen = false;
        working(false);
        global.clearTimeout(timer);
        root.classList.remove("is-open");
        document.body.classList.remove("has-tonight", "has-tonight-solid");
        APL.popNav(nav);
        global.setTimeout(function () { if (!isOpen && root.parentNode) { root.parentNode.removeChild(root); ui.bg.forEach(function (b) { b.style.backgroundImage = ""; }); ui.row.innerHTML = ""; } }, 300);
    }
    function go(x) {
        var app = U.appOf(x.app), now;
        close();
        if (!app) return;
        if (x.from === "next") {
            now = U.cards().filter(function (c) { return c.section === "next" && c.app === x.app && markOf(c.title) === x.key; })[0];
            if (now) { U.run(now); return; }
        }
        if (x.media) { APL.mediaServer.play(x.media); return; }
        APL.openApp(app);
    }
    /* Nothing to show: why, and what to do about it (tvOS's full-screen notice) */
    function sorry(why) {
        close();
        var b = [];
        if (why === "net") b.push({ label: T("Try Again"), run: results });
        if (why === "none" && APL.mediaServer) b.push({ label: T("Connect Jellyfin or Emby"), run: function () { APL.settings.openPage({ label: T("Jellyfin or Emby"), icon: "tv", load: APL.mediaServer.rows }); } });
        if (why !== "none") b.push({ label: T("Change the Time"), run: question });
        b.push({ label: T(why === "none" ? "OK" : "Close"), run: function () {} });
        APL.pin.sheet({
            title: why === "net" ? T("Nothing Answers") : why === "none" ? T("Nothing to Choose From Yet") : T("Nothing Fits"),
            message: why === "net" ? T("The films and series couldn't be read. Check the screen's connection, then try again.")
                : why === "none" ? T("Tonight looks at what you are watching, at your own Jellyfin or Emby server, and at the streaming apps of this screen. There are none here yet: install one, or connect your server.")
                    : U.kidAge() ? T("Nothing new for this time and this profile's age.") : T("Nothing new for this time. Try a longer one."),
            buttons: b, focus: 0
        });
    }

    /* ---------- where it opens from ---------- */
    function open() { A.need(name(), start, function () { if (A.supporter()) start(); }); }
    function start() { if (!isOpen && !APL.pin.busy()) question(); }
    function app() {
        if (!A.supporter()) return null;
        return { id: ID, name: name(), virtual: true, accent: "#5e5ce6", eyebrow: "", run: open,
                 tileHtml: "<div class=\"vtile vtile--tonight\">" + APL.icon("moon", 92, 1.6) + "</div>", shelfHtml: "<div class=\"brandcard__glyph vtile--tonight\">" + APL.icon("moon", 180, 1.3) + "</div>" };
    }
    function homeTiles() { var a = sys.pref("tonightTile") === true && app(); return a ? [a] : []; }
    var onHome = false;
    function homeAgain() { var now = homeTiles().length > 0; if (now === onHome) return; onHome = now; if (APL.refreshHome) APL.refreshHome(); }
    global.setTimeout(function () { onHome = homeTiles().length > 0; }, 0);
    sys.onPref("tonightTile", function (v) {
        // Hidden once from its own menu: turned on here, it shows again
        var hidden = sys.pref("hiddenApps") || [];
        if (v === true && hidden.indexOf(ID) !== -1) sys.setPref("hiddenApps", hidden.filter(function (x) { return x !== ID; }));
        homeAgain();
    });
    A.onChange(homeAgain);
    if (sys.profiles) sys.profiles.onChange(function () { if (isOpen) close(); homeAgain(); });

    function rows() {
        return [
            { type: "action", label: T("Open Tonight"), icon: "moon", run: open, desc: T("How long do you have? Three titles that fit, with the hour they end.") },
            { type: "toggle", label: T("Tile on the Home Screen"), key: "tonightTile", desc: T("A tile that opens Tonight. It moves and hides like any app. Search finds Tonight by its name, with or without it.") },
            { type: "action", label: T("Not for Me"), get: function () { return String(refused().length); }, run: function (done) {
                sys.setPref("tonightNo", []); APL.toast(T("Forgotten: these titles may be proposed again."), true); done();
            }, desc: T("The titles you said are not for you, in this profile. OK: they may be proposed again.") }
        ];
    }
    function row() {
        return { type: "action", label: name(), icon: "moon", next: true, get: function () { return A.supporter() ? "" : T("Supporter"); },
                 run: function () { A.need(name(), page, function () { if (A.supporter()) page(); }); },
                 desc: T("How long do you have? Three titles that fit in that time: what you are watching first, then films and series of your server and of the apps on this screen. Who streams what comes from TMDB and JustWatch.") };
    }
    function page() { APL.settings.push({ label: name(), icon: "moon", children: rows() }); }

    APL.tonight = { open: open, close: close, isOpen: function () { return isOpen; }, app: app, homeTiles: homeTiles, row: row,
                    find: find, list: function () { return list; }, state: function () { return kept(); } };          // the last three: for the tests
})(window);
