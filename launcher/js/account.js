/* ============================================================
   account.js: the APL account on the launcher, and Supporter (2.1).

   One account for APL TV and APL Launcher: whoever is a Supporter in one is a Supporter in the other. The
   server is APL TV's own (nothing was added to it):
     POST /v1/link/start   this screen asks for a code, with a one-time public key made here
     (the phone)           scans the code, signs in on aplsuite.com and says yes
     GET  /v1/link/<id>    the session, and a box only this screen can open: the account's data key and e-mail
     GET  /v1/plan         the plan, signed by the server, good for 7 days without a connection
   No password is ever typed on the TV nor seen by this page.

   What is free in 2.0 stays free: APL.account.need() only guards what came with 2.1.
   The session is a secret: kept out of the settings copy made for the phone (system.js EXPORT_SKIP).
   ES5: the screens' browsers are old.
   ============================================================ */
(function (global) {
    "use strict";

    var APL = global.APL, sys = APL.sys, T = APL.t;
    var SERVER = "https://apl-tv-account.apl-tv.workers.dev", SITE = "https://aplsuite.com";
    var STORE = !!global.APL_STORE;              // a store's package: no price and no address to buy, the stores forbid it
    var ACCOUNT = "apl.account", PLAN = "apl.plan";
    var HOUR = 3600 * 1000, ASK_EVERY = 6 * HOUR, WAIT = 15000;
    // The public half of the key that signs the plans: a plan written by hand in the storage does not pass
    var PLAN_PUB = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEAGG3xSoA2xagdBeQ5SqyHDmMFtmm16zOBNO2ikOnwhC1zNCT8StSkZRyX86bpXPNqnbeeD8muxgNgURyyphkng==";
    var S = global.crypto && global.crypto.subtle;

    function read(k) { try { return JSON.parse(global.localStorage.getItem(k) || "null"); } catch (e) { return null; } }
    function write(k, v) { try { if (v) global.localStorage.setItem(k, JSON.stringify(v)); else global.localStorage.removeItem(k); } catch (e) {} }
    var me = read(ACCOUNT), plan = read(PLAN), planGood = null, asked = 0, listeners = [];
    if (me && typeof me.token !== "string") me = null;
    if (plan && typeof plan.token !== "string") plan = null;
    function fire() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }

    /* ---------- bytes ---------- */
    function toB64(a) {
        a = new Uint8Array(a);
        var s = "";
        for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
        return global.btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    function fromB64(s) {
        s = String(s).replace(/-/g, "+").replace(/_/g, "/");
        while (s.length % 4) s += "=";
        var b = global.atob(s), a = new Uint8Array(b.length);
        for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
        return a;
    }

    /* ---------- the server ---------- */
    function api(path, o) {
        o = o || {};
        return new Promise(function (ok, no) {
            var x = new XMLHttpRequest();
            x.open(o.method || (o.body ? "POST" : "GET"), SERVER + path);
            x.timeout = WAIT;
            x.setRequestHeader("Content-Type", "application/json");
            if (o.token) x.setRequestHeader("Authorization", "Bearer " + o.token);
            x.onload = function () {
                var j = null;
                try { j = JSON.parse(x.responseText); } catch (e) {}
                if (x.status >= 200 && x.status < 300 && j) { ok(j); return; }
                var err = new Error((j && j.error) || "HTTP " + x.status);
                err.status = x.status;
                no(err);
            };
            x.onerror = x.ontimeout = function () { no(new Error("offline")); };
            x.send(o.body ? JSON.stringify(o.body) : null);
        });
    }
    function why(e) {
        var m = e && e.message;
        return m === "slow" ? T("Too many tries. Wait a few minutes.") : m === "crypto" ? T("This screen's software is too old for the account.")
             : m === "expired" ? T("The code is no longer valid. Ask for a new one.") : T("The account can't be reached. Check the connection.");
    }

    /* ---------- the plan ---------- */
    function planBody() {
        try { return plan && JSON.parse(String.fromCharCode.apply(null, fromB64(plan.token.split(".")[0]))); } catch (e) { return null; }
    }
    var pubKey = null;
    function check(token) {
        var p = String(token || "").split("."), said = [];
        if (!S || p.length !== 2) return Promise.resolve(false);
        for (var i = 0; i < p[0].length; i++) said.push(p[0].charCodeAt(i));       // base64url: one byte a letter
        pubKey = pubKey || S.importKey("spki", fromB64(PLAN_PUB), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
        return pubKey.then(function (k) { return S.verify({ name: "ECDSA", hash: "SHA-256" }, k, fromB64(p[1]), new Uint8Array(said)); })
                     .catch(function () { return false; });
    }
    /* "free", "supporter" or "lifetime". A kept plan counts until its check at the start, a few milliseconds later. */
    function now() {
        var b = me && planGood !== false ? planBody() : null, t = Date.now();
        return b && b.e > t && (b.p === "lifetime" || (b.p === "supporter" && b.t > t)) ? { plan: b.p, until: b.t || 0 } : { plan: "free", until: 0 };
    }
    function setPlan(token) {
        var was = now().plan;
        plan = token ? { token: token } : null;
        planGood = token ? true : null;
        write(PLAN, plan);
        if (now().plan !== was) fire();
    }
    function refresh(force) {
        if (!me) return Promise.resolve(now());
        if (!force && Date.now() - asked < ASK_EVERY) return Promise.resolve(now());
        asked = Date.now();
        var token = me.token;
        return api("/v1/plan", { token: token }).then(function (r) {
            if (!me || me.token !== token) return now();                           // signed out meanwhile
            if (!r.token) { setPlan(null); return now(); }
            return check(r.token).then(function (good) { setPlan(good ? r.token : null); return now(); });
        }, function (e) {
            if (e.status === 401 && me && me.token === token) { forget(); return now(); }     // signed out from another screen
            asked = 0;
            throw e;
        });
    }

    /* ---------- in and out ---------- */
    function forget() { me = null; plan = null; planGood = null; write(ACCOUNT, null); write(PLAN, null); fire(); }
    function signOut() {
        var token = me && me.token;
        forget();
        if (token) api("/v1/logout", { body: {}, token: token }).catch(function () {});
    }
    function deviceName() {
        var m = "";
        try { m = sys.product().name || sys.product().model || ""; } catch (e) {}
        return ("APL Launcher" + (m ? " (" + m + ")" : "")).slice(0, 60);
    }
    /* One sign in: shown(info) once with the code, then the promise ends when the phone says yes. */
    function link(shown) {
        var stop = false, timer = 0, pair = null, end = null;
        var done = new Promise(function (ok, no) {
            end = no;
            if (!S || typeof global.TextDecoder !== "function") { no(new Error("crypto")); return; }
            S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]).then(function (k) {
                pair = k;
                return S.exportKey("jwk", k.publicKey);
            }).then(function (j) {
                return api("/v1/link/start", { body: { pub: JSON.stringify({ kty: j.kty, crv: j.crv, x: j.x, y: j.y }), device: deviceName() } });
            }).then(function (r) {
                if (stop) return;
                shown({ code: r.code, url: SITE + "/link?c=" + r.code });
                (function poll() {
                    api("/v1/link/" + r.id).then(function (s) {
                        if (stop) return;
                        if (s.status === "waiting") { timer = setTimeout(poll, 2500); return; }
                        if (s.status !== "done") throw new Error("expired");
                        return openBox(s, pair).then(ok);
                    }).catch(function (e) {
                        if (stop) return;
                        if (e.message === "offline" && Date.now() < r.expires) { timer = setTimeout(poll, 5000); return; }
                        no(e);
                    });
                })();
            }).catch(no);
        });
        return { done: done, cancel: function () { stop = true; clearTimeout(timer); end(new Error("cancelled")); } };
    }
    function openBox(s, pair) {
        return S.importKey("jwk", s.box.epub, { name: "ECDH", namedCurve: "P-256" }, false, []).then(function (pub) {
            return S.deriveKey({ name: "ECDH", public: pub }, pair.privateKey, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
        }).then(function (k) {
            return S.decrypt({ name: "AES-GCM", iv: fromB64(s.box.iv) }, k, fromB64(s.box.ct));
        }).then(function (plain) {
            var key = toB64(plain), mail = "";
            try { var o = JSON.parse(new global.TextDecoder().decode(plain)); if (o && o.k) { key = o.k; mail = String(o.e || ""); } } catch (e) {}
            me = { token: s.token, key: key, mail: mail, at: Date.now() };
            plan = null; planGood = null;
            write(ACCOUNT, me); write(PLAN, null);
            return refresh(true).catch(function () { return now(); });
        }).then(function (p) { fire(); return p; });
    }

    /* ---------- the screens: tvOS's alert, with the code to scan ---------- */
    function el(cls, text) { var e = document.createElement("div"); e.className = cls; if (text) e.textContent = text; return e; }
    function qrNode(url, lines) {
        var n = el("aplalert__qr");
        if (APL.qr) n.appendChild(APL.qr.canvas(url, 360));
        lines.forEach(function (l) { n.appendChild(el(l[0], l[1])); });
        return n;
    }
    function isIn(p) { return p.plan !== "free"; }
    function sayPlan(p) { APL.toast(isIn(p) ? T("Thank you! Supporter is on.") : T("This account is not a Supporter yet.")); }

    function signIn(after) {
        var l = null, over = false;
        APL.toast(T("One moment…"));
        l = link(function (info) {
            APL.alert({
                title: T("Sign in with Your Phone"), message: T("Scan the code with your phone's camera, then sign in. It is the same account as APL TV."),
                node: qrNode(info.url, [["aplalert__qrurl", "aplsuite.com/link"], ["aplalert__code", info.code]]),
                buttons: [{ label: T("Cancel") }],
                onClose: function () { if (over) return; over = true; l.cancel(); if (after) setTimeout(after, 0); }     // Cancel, or Back
            });
        });
        l.done.then(function (p) {
            var here = !over;
            over = true;
            if (here) APL.alert.close();
            APL.toast(isIn(p) ? T("Signed in. Supporter is on.") : T("Signed in."));
            if (after) after();
        }, function (e) {
            if (e.message === "cancelled") return;
            var here = !over;
            over = true;
            if (here && APL.alert.isOpen()) APL.alert.close();
            APL.toast(why(e));
            if (after) after();
        });
    }

    /* With APL TV already signed in on this TV: one yes there, nothing to scan. It is the same sign in as with the phone:
       this screen asks the server for a code and APL TV, in the phone's place, says yes to it. Only the code goes from
       one app to the other (docs/apl-tv-link.md), never a session nor a key. Offered when APL TV says it can. */
    function signInThere(after) {
        var over = false, l = link(function (info) { if (!over) APL.eco.open({ "do": "signin", code: info.code }); });
        function end(said) { if (over) return; over = true; document.removeEventListener("visibilitychange", back); if (said) APL.toast(said); if (after) after(); }
        // back here without a yes: the code is left to expire
        function back() { if (!document.hidden) setTimeout(function () { if (!over && !document.hidden) { l.cancel(); end(); } }, 12000); }
        document.addEventListener("visibilitychange", back);
        APL.toast(T("One moment…"));
        l.done.then(function (p) { end(isIn(p) ? T("Signed in. Supporter is on.") : T("Signed in.")); }, function (e) { end(e.message === "cancelled" ? "" : why(e)); });
    }

    /* what: the feature asked for, or nothing from Settings. after(): called once the question is over. */
    function become(what, after) {
        var ran = false;
        function back() { ran = true; if (after) after(); }
        function again() {
            ran = true;
            APL.toast(T("Checking…"));
            refresh(true).then(function (p) { sayPlan(p); back(); }, function (e) { APL.toast(why(e)); back(); });
        }
        var said = what ? T("{what} comes with Supporter.", { what: what }) + "\n" : "";
        APL.alert({
            title: T("Supporter"),
            message: said + (STORE ? T("Signed in with an APL account that has Supporter, it turns on here by itself.")
                                   : T("One plan for APL Launcher and APL TV. What was free stays free.").replace(/\. (?=[^.]+\.$)/, ".\n")),     // a line each
            node: STORE ? null : qrNode(SITE + "/supporter", [["aplalert__qrurl", "aplsuite.com/supporter"],
                ["aplalert__fine", T("$2.49 a month, $14.99 a year or $29.99 for life, VAT not included")]]),
            buttons: [me ? { label: T("Check Again"), run: again } : { label: T("Sign In"), run: function () { ran = true; signIn(back); } },
                      { label: T("Not Now"), run: back }],
            onClose: function () { setTimeout(function () { if (!ran) back(); }, 0); }              // the remote's Back
        });
    }
    /* Runs it for a Supporter, asks the others */
    function need(what, run, after) { if (isIn(now())) run(); else become(what, after); }

    /* ---------- Settings > Users and Accounts > APL Account ---------- */
    function status() {
        var p = now();
        return !me ? T("Not Signed In") : p.plan === "lifetime" ? T("Supporter for Life") : p.plan === "supporter" ? T("Supporter") : T("Free");
    }
    function rows() {
        var out = [];
        if (!me) {
            if (APL.eco && APL.eco.signsIn && APL.eco.signsIn()) out.push({ type: "action", label: T("Sign In with APL TV"), icon: "person", run: function (done) { signInThere(function () { done(true); }); },
                desc: T("APL TV is already signed in on this TV: say yes there, that's all.") });
            out.push({ type: "action", label: T("Sign In"), icon: "person", run: function (done) { signIn(function () { done(true); }); },
                       desc: T("With your phone: nothing to type on the screen. The same account as APL TV, and Supporter counts in both.") });
        } else {
            out.push({ type: "info", label: T("Account"), get: function () { return me ? me.mail || T("Signed In") : ""; }, desc: T("The same account as APL TV.") });
            out.push({ type: "info", label: T("Supporter"), get: status, desc: T("One plan for APL Launcher and APL TV.") });
        }
        if (!isIn(now())) out.push({ type: "action", label: T("About Supporter"), icon: "sparkle", run: function (done) { become("", function () { done(true); }); },
                                     desc: T("What was free stays free. Supporter adds more, and helps one person keep both apps going.") });
        if (me) {
            out.push({ type: "action", label: T("Check Again"), run: function (done) {
                refresh(true).then(function (p) { sayPlan(p); done(true); }, function (e) { APL.toast(why(e)); });
            }, desc: T("Asks right away if this account is a Supporter. The screen also asks by itself a few times a day.") });
            out.push({ type: "action", label: T("Sign Out"), run: function (done) {
                APL.alert({ title: T("Sign Out?"), message: T("Your settings stay on this screen. What comes with Supporter turns off."),
                            buttons: [{ label: T("Sign Out"), destructive: true, run: function () { signOut(); done(true); } }, { label: T("Cancel") }], focus: 1 });
            }, desc: T("Only on this screen.") });
        }
        return out;
    }

    /* A kept plan is checked at once, then asked to the server, and a few times a day after that */
    if (plan) check(plan.token).then(function (good) { planGood = good; if (!good) setPlan(null); fire(); });
    setTimeout(function () { refresh(true).catch(function () {}); }, 9000);
    setInterval(function () { if (!document.hidden) refresh(false).catch(function () {}); }, HOUR / 2);

    APL.account = {
        signedIn: function () { return !!me; }, mail: function () { return me ? me.mail : ""; }, token: function () { return me ? me.token : ""; },
        dataKey: function () { return me ? me.key : ""; }, supporter: function () { return isIn(now()); }, plan: now, status: status,
        refresh: refresh, signIn: signIn, signOut: signOut, become: become, need: need, rows: rows, STORE: STORE,
        onChange: function (f) { listeners.push(f); },
        api: api, toB64: toB64, fromB64: fromB64                                       // homesync.js: the same server, the same letters
    };
})(window);
