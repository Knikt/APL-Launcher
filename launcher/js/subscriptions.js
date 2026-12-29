/* ============================================================
   subscriptions.js: My Subscriptions (2.1, free): what each streaming
   service costs, and when it was last opened from this screen.

   Settings > Apps > My Subscriptions. The person types what they pay
   (their currency, by the month or by the year); the launcher only says
   what it saw. No price comes from us, nothing is sent, no company is
   judged and no button cancels anything.

   What is counted: one small number per day and app, 60 days, for the
   whole screen (a subscription is the household's, not a profile's),
   beside the day each one was last opened.
     opened from the launcher   system.js noteLaunch, the one door of them all
     opened some other way      what the platform tells: APL Overlay's app in
                                front (Samsung), Android's usage statistics when
                                that access was given. A day already counted is
                                not counted twice.
   Days are the calendar's, by number: a change to summer time or a screen
   that sleeps at midnight moves nothing. Without the date (1970) nothing is
   counted. Counting starts the day of the update, and until 30 days have
   passed the page says "since 29 December".

   apl.subs       { cur, list: { service: { p: price, y: 1 by the year, id: app, n: name } } }, in the copy of the settings
   apl.subs.seen  { since, last: { service: day }, d: { service: { day: times } }, card }, this screen's own (EXPORT_SKIP)
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t;
    if (APL.ccOverlay) return;                                   // the Control Center over the apps opens nothing
    var PAID = "apl.subs", SEEN = "apl.subs.seen", KEEP = 60, WINDOW = 30, MAX = 40, DAY = 86400000;
    /* Services one pays for by the month: offered on the page when they are on this screen. Any other app can be added. */
    var KNOWN = /^(netflix|primevideo|disneyplus|appletv|hbomax|canalplus|paramountplus|crunchyroll|jiohotstar|sonyliv|dazn|beinsports|eurosport|rmcsport|ligue1|mubi|spotify|deezer|applemusic|amazonmusic|tidal|qobuz|geforcenow|boosteroid|shadow|luna)$/;

    function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
    function read(k) { try { return obj(JSON.parse(global.localStorage.getItem(k) || "null")); } catch (e) { return {}; } }

    /* ---------- the days ---------- */
    function clockSet() { return !APL.pin || APL.pin.clockSet(); }
    function dayOf(d) { return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); }
    function today() { return dayOf(new Date()); }
    function dateOf(n) {
        var u = new Date(n * DAY), d = new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), 12);
        try { return d.toLocaleDateString(APL.locale, { day: "numeric", month: "long" }); } catch (e) { return d.toDateString(); }
    }

    /* ---------- what is kept ---------- */
    var seen = clean(read(SEEN)), paid = prices(read(PAID));
    function whole(v) { return typeof v === "number" && isFinite(v) ? Math.floor(v) : NaN; }
    /* Damaged, a service counts as never seen rather than stop the launcher */
    function clean(v) {
        var out = { since: whole(v.since) || 0, last: {}, d: {}, card: obj(v.card) };
        Object.keys(obj(v.last)).forEach(function (k) { if (whole(v.last[k]) > 0) out.last[k] = whole(v.last[k]); });
        Object.keys(obj(v.d)).forEach(function (k) {
            Object.keys(obj(v.d[k])).forEach(function (n) { if (+n > 0 && whole(v.d[k][n]) > 0) (out.d[k] = out.d[k] || {})[n] = whole(v.d[k][n]); });
        });
        return out;
    }
    function prices(v) {
        var out = { cur: /^[A-Z]{3}$/.test(v.cur) ? v.cur : "", card: v.card !== false, list: {} };
        Object.keys(obj(v.list)).forEach(function (k) {
            var x = obj(v.list[k]);
            if (typeof x.p === "number" && x.p > 0 && x.p < 1e8) out.list[k] = { p: x.p, y: x.y ? 1 : 0, id: String(x.id || ""), n: String(x.n || "").slice(0, 60) };
        });
        return out;
    }
    function saveSeen() { sys.save(SEEN, seen); }
    function savePaid() { sys.save(PAID, paid); }

    /* 60 days, today included. Days after today come from a clock that was ahead: they go. */
    function begin() {
        var t = today(), moved = false;
        if (!clockSet()) return false;
        if (!seen.since || seen.since > t) { seen.since = t; moved = true; }
        Object.keys(seen.d).forEach(function (k) {
            Object.keys(seen.d[k]).forEach(function (n) { if (+n > t || +n <= t - KEEP) { delete seen.d[k][n]; moved = true; } });
            if (!Object.keys(seen.d[k]).length) delete seen.d[k];
        });
        Object.keys(seen.last).forEach(function (k) {
            if (seen.last[k] <= t) return;
            var left = Object.keys(seen.d[k] || {}).map(Number).sort(function (a, b) { return b - a; })[0];
            if (left) seen.last[k] = left; else delete seen.last[k];
            moved = true;
        });
        // More apps than any household pays for: the ones not opened for longest go, never one with a price
        var all = Object.keys(seen.last);
        if (all.length > MAX) {
            all.filter(function (k) { return !paid.list[k]; }).sort(function (a, b) { return seen.last[a] - seen.last[b]; }).slice(0, all.length - MAX)
                .forEach(function (k) { delete seen.last[k]; delete seen.d[k]; });
            moved = true;
        }
        if (moved) saveSeen();
        return true;
    }

    /* ---------- the apps ---------- */
    function apps() {
        return ((APL.allApps && APL.allApps()) || []).filter(function (a) { return !a.folder && (!a.virtual || a.web); });
    }
    function keyOf(a) { return a.key || a.id; }
    function appBy(k) {
        var l = apps(), id = (paid.list[k] || {}).id;
        return l.filter(function (a) { return keyOf(a) === k; })[0] || l.filter(function (a) { return a.id === id; })[0] || null;
    }
    function keyFor(id) {
        var a = apps().filter(function (x) { return x.id === id; })[0];
        return a ? keyOf(a) : null;
    }

    /* ---------- counting ---------- */
    var lately = {};                                             // a link that fails, then the app opened as usual: one opening
    function note(id) {
        var k = keyFor(id), t, now = Date.now();
        if (!k || !begin()) return;
        if (now - (lately[k] || 0) < 60000 && now >= lately[k]) return;
        lately[k] = now;
        t = today();
        (seen.d[k] = seen.d[k] || {})[t] = (seen.d[k][t] || 0) + 1;
        seen.last[k] = t;
        saveSeen();
    }
    /* What the platform saw: [[app, "2026-12-29"]]. It only fills the days nothing was counted on. */
    function used(list) {
        var t, moved = false;
        if (!Array.isArray(list) || !list.length || !begin()) return;
        t = today();
        list.slice(0, 200).forEach(function (x) {
            var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec((x && x[1]) || ""), k = m && keyFor(String(x[0])), n;
            if (!k) return;
            n = Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
            if (n > t || n <= t - KEEP || n < seen.since || (seen.d[k] && seen.d[k][n])) return;
            (seen.d[k] = seen.d[k] || {})[n] = 1;
            seen.last[k] = Math.max(seen.last[k] || 0, n);
            moved = true;
        });
        if (moved) saveSeen();
    }
    /* Android's own statistics, a week of them: read now and then, so that no day is missed */
    var looked = 0;
    function look(now) {
        if (!sys.usedApps || (!now && Date.now() - looked < 6 * 3600000)) return;
        looked = Date.now();
        try { used(sys.usedApps()); } catch (e) {}
    }
    function forget() {
        seen = { since: 0, last: {}, d: {}, card: {} };
        lately = {};
        begin();
        saveSeen();
    }

    /* ---------- what it comes to ---------- */
    function times(k) {
        var t = today(), n = 0, d = seen.d[k] || {};
        Object.keys(d).forEach(function (x) { if (+x > t - WINDOW && +x <= t) n += d[x]; });
        return n;
    }
    /* Days without an opening, as far as this screen knows: since the last one, else since the counting started */
    function idle(k) { return clockSet() && seen.since ? today() - (seen.last[k] || seen.since) : 0; }
    function said(k) {
        var n, full, gap;
        if (!begin()) return "";
        gap = idle(k); full = today() - seen.since >= WINDOW;
        if (gap >= WINDOW) return T("Not opened for {n} days", { n: gap });
        n = times(k);
        if (!n) return T("Not opened since {date}", { date: dateOf(seen.since) });
        if (full) return n === 1 ? T("Opened once in 30 days") : T("Opened {n} times in 30 days", { n: n });
        return n === 1 ? T("Opened once since {date}", { date: dateOf(seen.since) }) : T("Opened {n} times since {date}", { n: n, date: dateOf(seen.since) });
    }
    function monthly(x) { return x.y ? x.p / 12 : x.p; }
    function keys() { return Object.keys(paid.list); }
    function sum(list) { return list.reduce(function (n, k) { return n + monthly(paid.list[k]); }, 0); }
    function quiet() { return keys().filter(function (k) { return idle(k) >= WINDOW; }); }
    function nameOf(k) { var a = appBy(k); return a ? a.name : (paid.list[k] || {}).n || k; }

    /* ---------- money ---------- */
    var EURO = "AT BE BG HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES AD MC SM VA ME XK";
    var MONEY = { GB: "GBP", US: "USD", CA: "CAD", AU: "AUD", NZ: "NZD", CH: "CHF", LI: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", IS: "ISK", PL: "PLN", CZ: "CZK", HU: "HUF",
                  RO: "RON", TR: "TRY", UA: "UAH", RS: "RSD", MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN", UY: "UYU", JP: "JPY", KR: "KRW", TW: "TWD",
                  HK: "HKD", SG: "SGD", MY: "MYR", ID: "IDR", TH: "THB", VN: "VND", PH: "PHP", IN: "INR", PK: "PKR", AE: "AED", SA: "SAR", IL: "ILS", EG: "EGP", MA: "MAD",
                  TN: "TND", DZ: "DZD", ZA: "ZAR", NG: "NGN", KE: "KES" };
    var NO_CENTS = /^(JPY|KRW|VND|CLP|ISK|IDR|COP|HUF|TWD|RSD|PKR|NGN)$/;
    function region() { return (APL.live && APL.live.region && APL.live.region()) || ""; }
    function currency() { return paid.cur || (EURO.indexOf(region()) !== -1 && region() ? "EUR" : MONEY[region()] || "USD"); }
    function format(cur, v, bare) {
        var o = { style: "currency", currency: cur }, digits = NO_CENTS.test(cur) && v % 1 === 0 ? 0 : 2, where = [APL.lang + "-" + region(), APL.locale], i;
        o.minimumFractionDigits = bare ? 0 : digits; o.maximumFractionDigits = bare ? 0 : digits;
        // In the country's own way first: a dollar is "$" in Canada, "CA$" elsewhere
        for (i = 0; i < 2; i++) try { return new global.Intl.NumberFormat(where[i], o).format(v); } catch (e) {}
        return v.toFixed(digits) + " " + cur;
    }
    function money(v) { return format(currency(), Math.round(v * 100) / 100); }
    function sign(cur) { return format(cur, 0, true).replace(/[\s\u00a0\u202f0]/g, ""); }
    function comma() { return (1.5).toLocaleString(APL.locale).replace(/\d/g, "") || "."; }
    function priceOf(k) { var x = paid.list[k]; return x ? (x.y ? T("{price} a year", { price: money(x.p) }) : T("{price} a month", { price: money(x.p) })) : ""; }

    /* ---------- the price: the launcher's number pad (pin.js), with an amount instead of dots ---------- */
    var BACK = '<svg viewBox="0 0 24 24" width="42" height="42" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
               '<path d="M9 5.5h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9L3 12z"/><path d="M11.5 9.5l5 5M16.5 9.5l-5 5"/></svg>';
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
    function ask(k, app, done) {
        var had = paid.list[k], text = "", fresh = true, s, dot = comma(), cur = currency();
        if (had) text = String(had.p).replace(/(\.\d)$/, "$10");
        var box = el("div", "pin"), shown = el("div", "price__amount"), hint = el("p", "pin__text", T("Type the price, then choose how often.")), pad = el("div", "pin__keys"), often = el("div", "price__often");
        box.appendChild(el("h2", "fam__title", T("What do you pay for {app}?", { app: app ? app.name : nameOf(k) })));
        [hint, shown, pad, often].forEach(function (e) { box.appendChild(e); });
        function key(c) { var e = el("div", "pin__key", c === "back" ? "" : c === "." ? dot : c); if (c === "back") e.innerHTML = BACK; e._key = c; pad.appendChild(e); return e; }
        var tiles = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", ".", "back"].filter(function (c) { return c !== "." || !NO_CENTS.test(cur); }).map(key);
        var ways = [[0, T("Every Month")], [1, T("Every Year")]].map(function (w) { var e = el("div", "fam__btn", w[1]); e._way = w[0]; often.appendChild(e); return e; });
        function paint() {
            // The amount as it is typed, on the side of the sign this language puts it
            var parts = text.split("."), n = parts[0] ? (+parts[0]).toLocaleString(APL.locale) : "0", one = format(cur, 1, true);
            shown.textContent = one.replace(/\d+/, function () { return n + (parts.length > 1 ? dot + parts[1] : ""); });
            shown.classList.toggle("is-empty", !text);
        }
        function type(c) {
            // The first digit replaces the price that was there, as in any field that is selected
            if (fresh && c !== "back") text = "";
            fresh = false;
            if (c === "back") text = text.slice(0, -1);
            else if (c === ".") { if (text.indexOf(".") === -1) text = (text || "0") + "."; }
            else if (/\.\d\d$/.test(text) || text.replace(/\..*/, "").length > 6 && text.indexOf(".") === -1) { if (APL.sound) APL.sound.edge(); return; }
            else text = text === "0" ? c : text + c;
            paint();
        }
        function keepIt(yearly) {
            var v = Math.round(parseFloat(text) * 100) / 100;
            if (!(v > 0)) { hint.textContent = T("Type the price first."); hint.classList.add("is-bad"); if (APL.sound) APL.sound.edge(); return; }
            var a = app || appBy(k);
            paid.list[k] = { p: v, y: yearly ? 1 : 0, id: a ? a.id : (had && had.id) || "", n: a ? a.name : (had && had.n) || "" };
            if (!paid.cur) paid.cur = cur;                       // a TV that moves to another country keeps its prices' currency
            savePaid();
            s.close(); digits(false);
            if (done) done();
        }
        s = APL.pin.screen("fam--price", {
            crossWeight: 8,                                      // Left and Right stay on their line
            onSelect: function (i, e) { if (e._key) type(e._key); else keepIt(e._way); },
            onKey: function (c) {
                var d = c >= 48 && c <= 57 ? c - 48 : c >= 96 && c <= 105 ? c - 96 : -1;
                if (d < 0) return false;
                if (APL.sound) APL.sound.tick();
                type(String(d));
                return true;
            },
            onBack: function () { s.close(); digits(false); }
        });
        function digits(on) { if (APL.pin.digitKeys) APL.pin.digitKeys(on); }
        s.node.appendChild(box);
        paint();
        s.nav.setTiles(tiles.concat(ways));
        s.nav.focus(0);
        digits(true);
    }

    /* ---------- Settings ---------- */
    function again() { APL.settings.reload("subs"); }
    function listed() { return keys().sort(function (a, b) { return nameOf(a).localeCompare(nameOf(b), APL.locale, { sensitivity: "base" }); }); }
    function total() { var n = keys().length; return n ? n + " · " + T("{price} a month", { price: money(sum(keys())) }) : ""; }
    /* An app opened elsewhere than from the launcher is seen with Android's statistics, or by an APL Overlay recent enough */
    var overlaySees = false;
    function sees() { return !!sys.usedApps || overlaySees; }
    function honest() {
        return sees() ? T("The launcher counts the apps opened on this screen, and keeps it here: nothing is sent. It can't see what is watched on a phone, a computer or another TV.")
            : T("The launcher counts the apps it opens, and keeps it here: nothing is sent. It can't see an app opened by voice or with a button of the remote, nor what is watched on a phone, a computer or another TV.");
    }
    function picture(a) { return a ? (APL.tileOf && APL.tileOf(a)) || a.tile || a.icon || "" : ""; }

    /* One subscription: what is known of it, its price */
    function one(k) {
        var rows = [
            { type: "action", label: T("Price"), next: true, get: function () { return priceOf(k); }, run: function (done) { ask(k, null, function () { done(); }); },
              desc: T("What you pay, in your currency, by the month or by the year.") },
            { type: "info", label: T("Last Opened"), get: function () {
                var g = seen.last[k] ? today() - seen.last[k] : -1;
                return g < 0 ? T("Not since {date}", { date: dateOf(seen.since) }) : g === 0 ? T("Today") : g === 1 ? T("Yesterday") : dateOf(seen.last[k]);
            }, desc: honest() },
            { type: "info", label: today() - seen.since >= WINDOW ? T("In 30 Days") : T("Since {date}", { date: dateOf(seen.since) }), get: function () { return String(times(k)); },
              desc: T("How many times it was opened from this screen.") },
            { type: "action", label: T("Remove From My Subscriptions"), icon: "minus", run: function () {
                delete paid.list[k];
                savePaid();
                APL.settings.back(1);
                again();
            }, desc: T("Forgets its price here. Nothing changes with the service itself.") }
        ];
        return { label: nameOf(k), icon: "card", children: rows };
    }
    function unpaid(all) {
        var got = {};
        return apps().filter(function (a) {
            var k = keyOf(a);
            if (paid.list[k] || got[k] || !(all || KNOWN.test(k) || a.tmdbProvider)) return false;
            return (got[k] = true);
        }).sort(function (a, b) { return a.name.localeCompare(b.name, APL.locale, { sensitivity: "base" }); });
    }
    function add(a, then) {
        return { type: "action", label: a.name, pic: picture(a), sub: function () { return said(keyOf(a)); }, get: function () { return T("Add a Price"); }, next: true,
                 desc: T("Type what you pay for it, and it joins your subscriptions."), run: function () { ask(keyOf(a), a, then); } };
    }
    function rows() {
        return Promise.resolve(APL.overlay && APL.overlay.can ? APL.overlay.can("usedapps") : false).then(function (yes) { overlaySees = !!yes; return list(); }, list);
    }
    function list() {
        var out = [], l = listed(), others;
        look(true);
        begin();
        if (l.length) {
            if (quiet().length) out.push({ type: "info", label: T("Could Be Saved"), get: function () { return T("{price} a month", { price: money(sum(quiet())) }); },
                desc: T("What the subscriptions not opened here for 30 days come to. They may well be watched elsewhere, or kept on purpose.") });
            out.push({ type: "info", label: T("Each Month"), get: function () { return money(sum(keys())); }, desc: T("What you typed, added up. A yearly price counts for a twelfth of it.") });
            out.push({ type: "info", label: T("Each Year"), get: function () { return money(sum(keys()) * 12); }, desc: T("What you typed, added up over a year.") });
            out.push({ type: "section", label: T("My Subscriptions") });
            l.forEach(function (k) {
                var a = appBy(k);
                out.push({ type: "action", label: nameOf(k), pic: picture(a), sub: function () { return a ? said(k) : T("No longer on this screen"); }, get: function () { return priceOf(k); }, next: true,
                           desc: honest(), run: function () { APL.settings.push(one(k)); } });
            });
        }
        others = unpaid(false);
        if (others.length) {
            out.push({ type: "section", label: T("On This Screen") });
            others.forEach(function (a) { out.push(add(a, again)); });
        }
        out.push({ type: "section", label: T("Options") });
        out.push({ type: "action", label: T("Add Another App"), icon: "plus", next: true, desc: T("Any other app of this screen that you pay for."), run: function () {
            var list = unpaid(true).filter(function (a) { return others.indexOf(a) === -1; });
            if (!list.length) { APL.toast(T("Every app of this screen is already here.")); return; }
            APL.settings.push({ label: T("Add Another App"), icon: "card", children: list.map(function (a) { return add(a, function () { APL.settings.back(1); again(); }); }) });
        } });
        out.push({ type: "pick", label: T("Currency"), get: currency, options: currencies(), set: function (v, done) { paid.cur = v; savePaid(); done(); },
                   desc: T("The sign beside your prices. The numbers stay as you typed them.") });
        if (APL.today) out.push({ type: "pick", label: T("Monthly Card in Today View"), options: [[true, T("On")], [false, T("Off")]], get: function () { return paid.card; }, set: function (v, done) { paid.card = v; savePaid(); done(); },
                   desc: T("Once a month at most, for one day, Today View shows a subscription that hasn't been opened here for 30 days.") });
        out.push({ type: "info", label: T("Counting Since"), get: function () { return seen.since ? dateOf(seen.since) : ""; }, desc: honest() });
        out.push({ type: "action", label: T("Forget What Was Counted"), icon: "trash", run: function (done) { forget(); APL.toast(T("Forgotten. Counting starts again today."), true); done(true); },
                   desc: T("The openings kept so far go away, and counting starts again today. Your prices stay.") });
        return Promise.resolve(out);
    }
    function currencies() {
        var all = ["EUR", "USD", "GBP"], now = currency();
        Object.keys(MONEY).forEach(function (c) { if (all.indexOf(MONEY[c]) === -1) all.push(MONEY[c]); });
        all.sort();
        if (all.indexOf(now) === -1) all.unshift(now);
        return all.map(function (c) { var s = sign(c); return [c, s && s !== c ? c + "  " + s : c]; });
    }
    function page() {
        return { type: "dynamic", id: "subs", label: T("My Subscriptions"), icon: "card", get: total, load: rows,
                 desc: T("What you pay for each month, and when each service was last opened here. You type the prices, and nothing leaves this screen.") };
    }

    /* ---------- Today View (today.js) ----------
       The gentle card: one subscription not opened for 30 days, one day a month at most, never to a kids profile. */
    function gentle() {
        var d = new Date(), m = d.getFullYear() + "-" + (d.getMonth() + 1), t, l, c = seen.card, pick;
        if (!paid.card || !keys().length || !begin() || (APL.pin && APL.pin.isKid(sys.profiles.current()))) return null;
        look();
        t = today();
        if (c.m === m) return c.d === t && !c.done && paid.list[c.k] && idle(c.k) >= WINDOW ? told(c.k) : null;
        l = quiet().sort(function (a, b) { return monthly(paid.list[b]) - monthly(paid.list[a]); });
        if (!l.length) return null;
        pick = l.filter(function (k) { return k !== c.k; })[0] || l[0];         // not the same one two months in a row
        seen.card = { m: m, d: t, k: pick };
        saveSeen();
        return told(pick);
    }
    function told(k) { return { name: nameOf(k), said: said(k), price: priceOf(k), pic: picture(appBy(k)) }; }

    /* The first day counts even if no app is opened that day */
    global.setTimeout(function () { begin(); look(); }, 30000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) global.setTimeout(look, 5000); });

    APL.subs = {
        note: note, used: used, page: page, rows: rows, gentle: gentle,
        gentleSeen: function () { if (seen.card.k) { seen.card.done = 1; saveSeen(); } },
        total: function () { return money(sum(keys())); },
        list: function () { return keys().sort(function (a, b) { return monthly(paid.list[b]) - monthly(paid.list[a]); }).map(function (k) { return { name: nameOf(k), price: money(monthly(paid.list[k])) }; }); },
        /* for the tests */
        state: function () { return { seen: seen, paid: paid }; }, said: said, times: times, idle: idle, money: money, forget: forget, ask: ask
    };
})(window);
